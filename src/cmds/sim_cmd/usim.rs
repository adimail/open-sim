//! A tiny USIM (the SIM application on a 3G/4G card), plus the one-line text
//! protocol the Pi uses. Pure: no Xous/hardware deps, unit-tested on the laptop.
//!
//! Protocol (NEXT-STEPS.md B1), one line in, one line out:
//!   `sim info`         -> `IMSI <imsi> KI_FP <kcv 6 hex> SQN <12 hex> KEY <test|chip>`
//!   `sim apdu <hex>`   -> `R <data hex> <SW>` or `R <SW>` (hex is uppercase, spaces in input ok)
//!   `sim reset-sqn`    -> `OK`
//!   `sim provision`    -> `PROV KI_FP <kcv> SEALED <32 hex>` (the TRNG words come from sim_cmd.rs)
//!   `sim test-key`     -> `OK` (back to the public Test Set 1 key, IMSI and counters)
//!   `sim detect`       -> same line as `sim info`; also tells the OLED "SIM READY"
//!   `sim imsi <15 digits>` -> `OK`: the station writes the subscriber number (RAM only)
//!   `sim summary`      -> `S OK <n> MAC <n> REPLAY <n>`: the SIM's own counts since the current key
//!   `sim screen`       -> `SCREEN <DRAWN|NOPANEL|NONE> <text>`: what the SIM last put on its OLED
//!                         (handled in sim_cmd.rs, which owns the screen; formatted by `screen_reply`)
//!   bad input          -> `ERR <reason>`
//!
//! At boot the key is the public 3GPP TS 35.208 Test Set 1 value. `sim provision` replaces
//! it with a key the chip makes itself; the key leaves the chip only sealed for the operator.
//! Nothing is stored: key and SQN live in RAM and reset on reboot. No ReRAM, keystore or counters.

use super::keys;
use super::milenage::Milenage;

// ---- demo keys: 3GPP TS 35.208 Test Set 1 (public test values, not a real SIM) ----
const TEST_K: [u8; 16] = [
    0x46, 0x5b, 0x5c, 0xe8, 0xb1, 0x99, 0xb4, 0x9f, 0xaa, 0x5f, 0x0a, 0x2e, 0xe2, 0x38, 0xa6, 0xbc,
];
const TEST_OP: [u8; 16] = [
    0xcd, 0xc2, 0x02, 0xd5, 0x12, 0x3e, 0x20, 0xf6, 0x2b, 0x6d, 0x67, 0x6a, 0xc7, 0x2c, 0xb3, 0x18,
];

// ---- files (READ-ONLY, in code) ----
pub const IMSI: &str = "001010000000001";
pub const FID_MF: u16 = 0x3F00;
pub const FID_ICCID: u16 = 0x2FE2;
pub const FID_IMSI: u16 = 0x6F07;
/// ICCID 8901000000000000001F, nibble-swapped.
pub const EF_ICCID: [u8; 10] = [0x98, 0x10, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0xF1];
/// Length 8, then IMSI 001010000000001 (parity nibble 9, digits nibble-swapped).
pub const EF_IMSI: [u8; 9] = [0x08, 0x09, 0x10, 0x10, 0x00, 0x00, 0x00, 0x00, 0x10];

/// EF_IMSI for a 15-digit IMSI (3GPP TS 31.102): length 8, then the first digit with the
/// odd-length parity nibble 9, then the other 14 digits nibble-swapped. None if not 15 digits.
pub fn imsi_to_ef(imsi: &str) -> Option<[u8; 9]> {
    let d: Vec<u8> = imsi.bytes().map(|c| c.wrapping_sub(b'0')).collect();
    if d.len() != 15 || d.iter().any(|&x| x > 9) {
        return None;
    }
    let mut ef = [0u8; 9];
    ef[0] = 0x08;
    ef[1] = (d[0] << 4) | 0x09;
    for i in 0..7 {
        ef[2 + i] = (d[2 + 2 * i] << 4) | d[1 + 2 * i];
    }
    Some(ef)
}

// ---- status words ----
pub const SW_OK: u16 = 0x9000;
pub const SW_WRONG_LENGTH: u16 = 0x6700;
pub const SW_MAC_FAIL: u16 = 0x9862; // authentication error: fake network
pub const SW_NO_EF: u16 = 0x6986; // command not allowed: no file selected
pub const SW_NOT_FOUND: u16 = 0x6A82;
pub const SW_WRONG_P1P2: u16 = 0x6A86;
pub const SW_OFFSET: u16 = 0x6B00;
pub const SW_INS: u16 = 0x6D00; // unknown command
pub const SW_CLA: u16 = 0x6E00;

const HEX: &[u8; 16] = b"0123456789ABCDEF";

pub const USAGE: &str = "sim [info|detect|apdu <hex>|reset-sqn|provision|test-key|imsi <15 digits>|summary|screen|trace]";

pub fn to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push(HEX[(b >> 4) as usize] as char);
        s.push(HEX[(b & 0x0f) as usize] as char);
    }
    s
}

/// Parse hex, ignoring spaces. None if odd length or a non-hex character.
pub fn from_hex(s: &str) -> Option<Vec<u8>> {
    let digits: Vec<u8> = s.bytes().filter(|c| !c.is_ascii_whitespace()).collect();
    if digits.len() % 2 != 0 {
        return None;
    }
    let val = |c: u8| (c as char).to_digit(16).map(|d| d as u8);
    digits.chunks(2).map(|p| Some(val(p[0])? << 4 | val(p[1])?)).collect()
}

/// Where the SIM's current key came from.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum KeySource {
    /// Public 3GPP Test Set 1 key, compiled in (the boot default).
    Test,
    /// Made inside the chip by `sim provision` (hardware TRNG), RAM only.
    Chip,
}

fn sqn_to_bytes(v: u64) -> [u8; 6] {
    let b = v.to_be_bytes();
    let mut o = [0u8; 6];
    o.copy_from_slice(&b[2..8]);
    o
}

fn sqn_from_bytes(b: &[u8; 6]) -> u64 {
    let mut o = [0u8; 8];
    o[2..8].copy_from_slice(b);
    u64::from_be_bytes(o)
}

/// Compare without stopping at the first difference.
fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// What the SIM itself decided about the last challenge (`sim trace`). Only verdicts and
/// counters: never XMAC, AK, CK or IK, which would help an attacker forge a challenge.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Trace {
    pub mac_ok: bool,
    /// The SQN the challenge carried; only meaningful once the MAC matched.
    pub sqn_rx: Option<u64>,
    /// The highest SQN the SIM had accepted before this challenge.
    pub sqn_hi: u64,
    pub result: Verdict,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Verdict {
    Accept,
    Fake,
    Replay,
}

pub fn trace_line(t: Option<Trace>) -> String {
    let Some(t) = t else { return "T NONE".to_string() };
    let rx = t.sqn_rx.map(|n| to_hex(&sqn_to_bytes(n))).unwrap_or_else(|| "-".to_string());
    let result = match t.result {
        Verdict::Accept => "ACCEPT",
        Verdict::Fake => "FAKE",
        Verdict::Replay => "REPLAY",
    };
    format!(
        "T MAC {} SQN_RX {} SQN_HI {} RESULT {}",
        if t.mac_ok { "OK" } else { "BAD" },
        rx,
        to_hex(&sqn_to_bytes(t.sqn_hi)),
        result
    )
}

pub struct Usim {
    mil: Milenage,
    ki_fp: String,
    key_source: KeySource,
    imsi: String,
    ef_imsi: [u8; 9],
    /// The SIM's own counts since the current key: accepted, refused for MAC, refused as replay.
    n_ok: u32,
    n_mac: u32,
    n_replay: u32,
    selected: Option<u16>,
    /// Highest SQN accepted so far (48-bit). Saved with a chip-made key (`persist.rs`).
    sqn_ms: u64,
    /// The SIM's own record of its last challenge check (`sim trace`). RAM only.
    last: Option<Trace>,
}

impl Usim {
    pub fn new_test_set_1() -> Self {
        Usim {
            mil: Milenage::with_op(&TEST_K, &TEST_OP),
            ki_fp: keys::fingerprint(&TEST_K),
            key_source: KeySource::Test,
            imsi: IMSI.to_string(),
            ef_imsi: EF_IMSI,
            n_ok: 0,
            n_mac: 0,
            n_replay: 0,
            selected: None,
            sqn_ms: 0,
            last: None,
        }
    }

    pub fn sqn_ms(&self) -> u64 { self.sqn_ms }

    pub fn reset_sqn(&mut self) { self.sqn_ms = 0; }

    #[allow(dead_code)] // used by tests
    pub fn key_source(&self) -> KeySource { self.key_source }

    pub fn info(&self) -> String {
        let src = match self.key_source {
            KeySource::Test => "test",
            KeySource::Chip => "chip",
        };
        format!("IMSI {} KI_FP {} SQN {} KEY {}", self.imsi, self.ki_fp, to_hex(&sqn_to_bytes(self.sqn_ms)), src)
    }

    pub fn summary(&self) -> String {
        format!("S OK {} MAC {} REPLAY {}", self.n_ok, self.n_mac, self.n_replay)
    }

    /// Install a key the chip just made (`ki` from the hardware TRNG) and hand it to the
    /// operator sealed with the transport key. The plain key is never printed.
    /// A new subscriber key starts a new SQN history, so SQN goes back to 0.
    pub fn provision(&mut self, ki: &[u8; 16]) -> String {
        if keys::looks_stuck(ki) {
            return "ERR trng stuck".to_string();
        }
        self.mil = Milenage::with_op(ki, &TEST_OP);
        self.ki_fp = keys::fingerprint(ki);
        self.key_source = KeySource::Chip;
        self.sqn_ms = 0;
        self.selected = None;
        self.n_ok = 0;
        self.n_mac = 0;
        self.n_replay = 0;
        self.last = None;
        let sealed = keys::seal(&keys::DEMO_TRANSPORT_KEY, ki);
        format!("PROV KI_FP {} SEALED {}", self.ki_fp, to_hex(&sealed))
    }

    /// Rebuild a SIM from what it saved before power-off (see `persist.rs`): its chip-made
    /// key, its IMSI and its replay counter. The session counts start again from 0.
    pub fn restore(ki: &[u8; 16], imsi: &str, sqn: u64) -> Option<Usim> {
        let ef_imsi = imsi_to_ef(imsi)?;
        let mut u = Usim::new_test_set_1();
        u.mil = Milenage::with_op(ki, &TEST_OP);
        u.ki_fp = keys::fingerprint(ki);
        u.key_source = KeySource::Chip;
        u.imsi = imsi.to_string();
        u.ef_imsi = ef_imsi;
        u.sqn_ms = sqn;
        Some(u)
    }

    pub fn imsi(&self) -> &str { &self.imsi }

    /// Forget the chip-made key and go back to the public Test Set 1 key.
    pub fn use_test_key(&mut self) { *self = Usim::new_test_set_1(); }

    /// Handle the text after the `sim` verb. Always returns exactly one line.
    pub fn handle_command(&mut self, args: &str) -> String {
        let args = args.trim();
        let (sub, rest) = match args.find(' ') {
            Some(i) => (&args[..i], args[i + 1..].trim()),
            None => (args, ""),
        };
        match sub {
            "info" | "detect" => self.info(),
            "summary" => self.summary(),
            "trace" => trace_line(self.last),
            "imsi" => match imsi_to_ef(rest) {
                Some(ef) => {
                    self.imsi = rest.to_string();
                    self.ef_imsi = ef;
                    self.selected = None;
                    "OK".to_string()
                }
                None => "ERR imsi must be 15 digits".to_string(),
            },
            "reset-sqn" => {
                self.reset_sqn();
                "OK".to_string()
            }
            "test-key" => {
                self.use_test_key();
                "OK".to_string()
            }
            // needs the hardware TRNG, so sim_cmd.rs handles it and calls `provision`
            "provision" => "ERR provision needs the TRNG".to_string(),
            "apdu" => match from_hex(rest) {
                Some(apdu) if !apdu.is_empty() => format_response(&self.apdu(&apdu)),
                _ => "ERR bad hex".to_string(),
            },
            _ => USAGE.to_string(),
        }
    }

    /// Process one command APDU. Returns response data followed by the 2-byte status word.
    pub fn apdu(&mut self, a: &[u8]) -> Vec<u8> {
        if a.len() < 4 {
            return sw(SW_WRONG_LENGTH);
        }
        let (cla, ins, p1, p2) = (a[0], a[1], a[2], a[3]);
        if cla != 0x00 {
            return sw(SW_CLA);
        }
        match ins {
            0xA4 => self.select(p1, p2, &a[4..]),
            0xB0 => self.read_binary(p1, p2, &a[4..]),
            0x88 => self.authenticate(p1, p2, &a[4..]),
            _ => sw(SW_INS),
        }
    }

    /// SELECT by file ID: `00 A4 00 04 02 <FID>`.
    fn select(&mut self, p1: u8, _p2: u8, body: &[u8]) -> Vec<u8> {
        if p1 != 0x00 {
            return sw(SW_WRONG_P1P2);
        }
        // Lc=02, 2-byte FID, optional Le
        if body.len() < 3 || body[0] != 0x02 || body.len() > 4 {
            return sw(SW_WRONG_LENGTH);
        }
        let fid = u16::from_be_bytes([body[1], body[2]]);
        match fid {
            FID_MF | FID_ICCID | FID_IMSI => {
                self.selected = Some(fid);
                sw(SW_OK)
            }
            _ => sw(SW_NOT_FOUND),
        }
    }

    /// READ BINARY: `00 B0 <offset hi> <offset lo> <Le>`.
    fn read_binary(&mut self, p1: u8, p2: u8, body: &[u8]) -> Vec<u8> {
        let data: &[u8] = match self.selected {
            Some(FID_ICCID) => &EF_ICCID,
            Some(FID_IMSI) => &self.ef_imsi,
            _ => return sw(SW_NO_EF), // nothing selected, or MF (a folder, not a file)
        };
        if p1 & 0x80 != 0 {
            return sw(SW_WRONG_P1P2); // short-file-ID read: not supported
        }
        let offset = ((p1 as usize) << 8) | p2 as usize;
        if offset >= data.len() {
            return sw(SW_OFFSET);
        }
        let le = match body.first() {
            None | Some(0) => 256, // Le absent or 00 = "up to 256"
            Some(&n) => n as usize,
        };
        let end = data.len().min(offset + le);
        let mut out = data[offset..end].to_vec();
        out.extend_from_slice(&SW_OK.to_be_bytes());
        out
    }

    /// AUTHENTICATE (3G context): `00 88 00 81 22 10 <RAND 16> 10 <AUTN 16> [Le]`.
    fn authenticate(&mut self, p1: u8, p2: u8, body: &[u8]) -> Vec<u8> {
        if p1 != 0x00 || p2 != 0x81 {
            return sw(SW_WRONG_P1P2);
        }
        if !(body.len() == 35 || body.len() == 36) || body[0] != 0x22 || body[1] != 0x10 || body[18] != 0x10
        {
            return sw(SW_WRONG_LENGTH);
        }
        let mut rand = [0u8; 16];
        let mut autn = [0u8; 16];
        rand.copy_from_slice(&body[2..18]);
        autn.copy_from_slice(&body[19..35]);
        self.check_challenge(&rand, &autn)
    }

    /// AUTN = (SQN xor AK) ‖ AMF ‖ MAC-A.
    fn check_challenge(&mut self, rand: &[u8; 16], autn: &[u8; 16]) -> Vec<u8> {
        let v = self.mil.f2345(rand);
        let mut sqn = [0u8; 6];
        for i in 0..6 {
            sqn[i] = autn[i] ^ v.ak[i];
        }
        let amf = [autn[6], autn[7]];
        let (xmac, _) = self.mil.f1(rand, &sqn, &amf);

        // 1. Is the network genuine?
        let sqn_hi = self.sqn_ms;
        if !ct_eq(&xmac, &autn[8..16]) {
            self.n_mac += 1;
            self.last = Some(Trace { mac_ok: false, sqn_rx: None, sqn_hi, result: Verdict::Fake });
            return sw(SW_MAC_FAIL);
        }
        let sqn_rx = Some(sqn_from_bytes(&sqn));

        // 2. Is the challenge fresh? If not: sync failure, with AUTS so the network can resync.
        if sqn_from_bytes(&sqn) <= self.sqn_ms {
            self.n_replay += 1;
            self.last = Some(Trace { mac_ok: true, sqn_rx, sqn_hi, result: Verdict::Replay });
            let sqn_ms = sqn_to_bytes(self.sqn_ms);
            let ak_star = self.mil.f5star(rand);
            let (_, mac_s) = self.mil.f1(rand, &sqn_ms, &[0x00, 0x00]);
            let mut out = vec![0xDC, 0x0E];
            for i in 0..6 {
                out.push(sqn_ms[i] ^ ak_star[i]);
            }
            out.extend_from_slice(&mac_s);
            out.extend_from_slice(&SW_OK.to_be_bytes());
            return out;
        }

        // 3. Accept: remember SQN, answer RES, CK, IK.
        self.sqn_ms = sqn_from_bytes(&sqn);
        self.n_ok += 1;
        self.last = Some(Trace { mac_ok: true, sqn_rx, sqn_hi, result: Verdict::Accept });
        let mut out = vec![0xDB, 0x08];
        out.extend_from_slice(&v.res);
        out.push(0x10);
        out.extend_from_slice(&v.ck);
        out.push(0x10);
        out.extend_from_slice(&v.ik);
        out.extend_from_slice(&SW_OK.to_be_bytes());
        out
    }
}

fn sw(code: u16) -> Vec<u8> { code.to_be_bytes().to_vec() }

/// What the SIM's own OLED should say after a command, built only from what the SIM itself
/// just did (its reply). The Pi can't choose the text. ASCII only; the big font fits
/// 4 lines of 10 characters. None = leave the screen alone (e.g. SELECT / READ BINARY / info).
pub fn screen_message(args: &str, reply: &str) -> Option<String> {
    let args = args.trim();
    let sub = args.split_whitespace().next().unwrap_or("");
    let field = |name: &str| -> Option<&str> {
        let mut it = reply.split_whitespace();
        while let Some(w) = it.next() {
            if w == name {
                return it.next();
            }
        }
        None
    };
    if reply.starts_with("PROV ") {
        return Some(format!("NEW KEY {} MADE IN CHIP", field("KI_FP")?));
    }
    if reply.starts_with("R DB08") {
        return Some("LOGIN OK network verified".to_string());
    }
    if reply == "R 9862" {
        return Some("FAKE NETWORK BLOCKED".to_string());
    }
    if reply.starts_with("R DC0E") {
        return Some("REPLAY BLOCKED".to_string());
    }
    match (sub, reply) {
        ("detect", r) if r.starts_with("IMSI ") => Some(format!("SIM READY KEY {}", field("KI_FP")?)),
        ("imsi", "OK") => {
            let imsi = args.split_whitespace().nth(1)?;
            Some(format!("IMSI SET {}", &imsi[imsi.len().saturating_sub(10)..]))
        }
        ("test-key", "OK") => Some("TEST KEY ACTIVE".to_string()),
        ("summary", r) if r.starts_with("S ") => {
            let blocked: u32 = field("MAC")?.parse::<u32>().ok()? + field("REPLAY")?.parse::<u32>().ok()?;
            Some(format!("TESTED OK:{} BLOCKED:{}", field("OK")?, blocked))
        }
        _ => None,
    }
}

/// Reply to `sim screen`: the text the SIM last chose for its OLED, and whether the panel
/// acknowledged it (DRAWN) or no screen answered on I2C (NOPANEL). NONE before the first message.
pub fn screen_reply(text: Option<&str>, drawn: bool) -> String {
    match text {
        None => "SCREEN NONE -".to_string(),
        Some(t) => format!("SCREEN {} {}", if drawn { "DRAWN" } else { "NOPANEL" }, t),
    }
}

/// `R <data> <SW>`, or `R <SW>` when there is no data.
pub fn format_response(resp: &[u8]) -> String {
    let n = resp.len();
    if n <= 2 {
        format!("R {}", to_hex(resp))
    } else {
        format!("R {} {}", to_hex(&resp[..n - 2]), to_hex(&resp[n - 2..]))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn hx(s: &str) -> Vec<u8> { from_hex(s).unwrap() }

    /// Network side, built from Milenage directly: AUTN for a given SQN.
    fn make_autn(m: &Milenage, rand: &[u8; 16], sqn: u64, amf: [u8; 2]) -> [u8; 16] {
        let sqn_b = sqn_to_bytes(sqn);
        let v = m.f2345(rand);
        let (mac_a, _) = m.f1(rand, &sqn_b, &amf);
        let mut autn = [0u8; 16];
        for i in 0..6 {
            autn[i] = sqn_b[i] ^ v.ak[i];
        }
        autn[6..8].copy_from_slice(&amf);
        autn[8..16].copy_from_slice(&mac_a);
        autn
    }

    fn auth_apdu(rand: &[u8; 16], autn: &[u8; 16]) -> String {
        format!("00880081 22 10{} 10{}", to_hex(rand), to_hex(autn))
    }

    const RAND1: &str = "23553cbe9637a89d218ae64dae47bf35";

    #[test]
    fn select_and_read_imsi() {
        let mut s = Usim::new_test_set_1();
        assert_eq!(s.handle_command("apdu 00A4000402 6F07"), "R 9000");
        assert_eq!(s.handle_command("apdu 00B0000009"), "R 080910100000000010 9000");
    }

    #[test]
    fn select_and_read_iccid() {
        let mut s = Usim::new_test_set_1();
        assert_eq!(s.handle_command("apdu 00A40004022FE2"), "R 9000");
        assert_eq!(s.handle_command("apdu 00B000000A"), "R 981000000000000000F1 9000");
        // offset read: last 2 bytes
        assert_eq!(s.handle_command("apdu 00B0000802"), "R 00F1 9000");
    }

    #[test]
    fn errors() {
        let mut s = Usim::new_test_set_1();
        assert_eq!(s.handle_command("apdu 00B0000009"), "R 6986"); // nothing selected
        assert_eq!(s.handle_command("apdu 00A40004021234"), "R 6A82"); // unknown file
        assert_eq!(s.handle_command("apdu 00A40004023F00"), "R 9000"); // MF selects...
        assert_eq!(s.handle_command("apdu 00B0000009"), "R 6986"); // ...but is a folder
        assert_eq!(s.handle_command("apdu 00CA000000"), "R 6D00"); // unknown INS
        assert_eq!(s.handle_command("apdu A0A40004026F07"), "R 6E00"); // wrong class
        assert_eq!(s.handle_command("apdu 00A4"), "R 6700"); // too short
        assert_eq!(s.handle_command("apdu 0G"), "ERR bad hex");
        assert_eq!(s.handle_command("apdu 123"), "ERR bad hex");
        assert_eq!(s.handle_command("apdu"), "ERR bad hex");
        assert_eq!(s.handle_command("foo"), USAGE);
    }

    #[test]
    fn info_line() {
        let s = Usim::new_test_set_1();
        let fp = keys::fingerprint(&TEST_K);
        assert_eq!(s.info(), format!("IMSI 001010000000001 KI_FP {} SQN 000000000000 KEY test", fp));
    }

    /// The key lifecycle: the chip makes a key, only its fingerprint and the sealed copy
    /// leave, the operator unseals it and can log the SIM in; the old key no longer works.
    #[test]
    fn provision_lifecycle() {
        use aes::Aes128;
        use aes::cipher::{BlockDecrypt, KeyInit, generic_array::GenericArray};

        let mut s = Usim::new_test_set_1();
        let ki: [u8; 16] = core::array::from_fn(|i| (i as u8).wrapping_mul(37).wrapping_add(5));
        let line = s.handle_command("provision");
        assert_eq!(line, "ERR provision needs the TRNG"); // the text path alone can't make a key
        let line = s.provision(&ki);

        // format, and the plain key is nowhere in the reply
        let p: Vec<&str> = line.split(' ').collect();
        assert_eq!((p.len(), p[0], p[1], p[3]), (5, "PROV", "KI_FP", "SEALED"));
        assert_eq!(p[2], keys::fingerprint(&ki));
        assert!(!line.to_uppercase().contains(&to_hex(&ki)));
        assert_eq!(s.key_source(), KeySource::Chip);
        assert!(s.info().ends_with("SQN 000000000000 KEY chip"));
        assert_eq!(screen_message("provision", &line), Some(format!("NEW KEY {} MADE IN CHIP", p[2])));

        // operator side: unseal with the transport key, check the fingerprint
        let sealed: [u8; 16] = from_hex(p[4]).unwrap().try_into().unwrap();
        let mut b = GenericArray::clone_from_slice(&sealed);
        Aes128::new(GenericArray::from_slice(&keys::DEMO_TRANSPORT_KEY)).decrypt_block(&mut b);
        let unsealed: [u8; 16] = b.into();
        assert_eq!(unsealed, ki);
        assert_eq!(keys::fingerprint(&unsealed), p[2]);

        // the operator's new key logs in; the old test key is now a fake network
        let rand: [u8; 16] = hx(RAND1).try_into().unwrap();
        let new_net = Milenage::with_op(&unsealed, &TEST_OP);
        let ok = make_autn(&new_net, &rand, 1, [0x80, 0x00]);
        assert!(s.handle_command(&format!("apdu {}", auth_apdu(&rand, &ok))).starts_with("R DB08"));
        let old_net = Milenage::with_op(&TEST_K, &TEST_OP);
        let old = make_autn(&old_net, &rand, 2, [0x80, 0x00]);
        assert_eq!(s.handle_command(&format!("apdu {}", auth_apdu(&rand, &old))), "R 9862");

        // a stuck TRNG is refused and changes nothing
        assert_eq!(s.provision(&[0u8; 16]), "ERR trng stuck");
        assert_eq!(s.key_source(), KeySource::Chip);

        // back to the test key
        assert_eq!(s.handle_command("test-key"), "OK");
        assert_eq!(s.key_source(), KeySource::Test);
        let again = make_autn(&old_net, &rand, 1, [0x80, 0x00]);
        assert!(s.handle_command(&format!("apdu {}", auth_apdu(&rand, &again))).starts_with("R DB08"));
    }

    /// Power-off: a SIM rebuilt from its saved key, IMSI and SQN behaves exactly like the
    /// original, including refusing a challenge it accepted before the power cycle.
    #[test]
    fn restore_after_power_off() {
        let ki: [u8; 16] = core::array::from_fn(|i| (i as u8).wrapping_mul(53).wrapping_add(9));
        let mut s = Usim::new_test_set_1();
        s.provision(&ki);
        assert_eq!(s.handle_command("imsi 001010000000007"), "OK");
        let net = Milenage::with_op(&ki, &TEST_OP);
        let rand: [u8; 16] = hx(RAND1).try_into().unwrap();
        let used = format!("apdu {}", auth_apdu(&rand, &make_autn(&net, &rand, 9, [0x80, 0x00])));
        assert!(s.handle_command(&used).starts_with("R DB08"));

        let mut r = Usim::restore(&ki, s.imsi(), s.sqn_ms()).unwrap();
        assert_eq!(r.info(), s.info());
        assert_eq!(r.key_source(), KeySource::Chip);
        assert!(r.handle_command(&used).starts_with("R DC0E"), "replay accepted after restore");
        let fresh = format!("apdu {}", auth_apdu(&rand, &make_autn(&net, &rand, 10, [0x80, 0x00])));
        assert!(r.handle_command(&fresh).starts_with("R DB08"));
        assert_eq!(r.handle_command("apdu 00A4000402 6F07"), "R 9000");
        assert_eq!(r.handle_command("apdu 00B0000009"), format!("R {} 9000", to_hex(&imsi_to_ef("001010000000007").unwrap())));
        assert!(Usim::restore(&ki, "12345", 0).is_none());
    }

    /// `sim trace`: the SIM's own record of each check, with nothing secret in it.
    #[test]
    fn trace_reports_the_sims_own_checks() {
        let mut s = Usim::new_test_set_1();
        assert_eq!(s.handle_command("trace"), "T NONE");
        let m = Milenage::with_op(&TEST_K, &TEST_OP);
        let rand: [u8; 16] = hx(RAND1).try_into().unwrap();

        // genuine login: MAC OK, SQN 0x12 is above the highest (0), accepted
        let good = format!("apdu {}", auth_apdu(&rand, &make_autn(&m, &rand, 0x12, [0x80, 0x00])));
        assert!(s.handle_command(&good).starts_with("R DB08"));
        assert_eq!(s.handle_command("trace"), "T MAC OK SQN_RX 000000000012 SQN_HI 000000000000 RESULT ACCEPT");

        // the same challenge again: MAC still OK (it is genuine), but SQN is not fresh
        assert!(s.handle_command(&good).starts_with("R DC0E"));
        assert_eq!(s.handle_command("trace"), "T MAC OK SQN_RX 000000000012 SQN_HI 000000000012 RESULT REPLAY");

        // a fake network: the MAC fails, so the SQN it carries means nothing and is not reported
        let mut bad = make_autn(&m, &rand, 0x13, [0x80, 0x00]);
        bad[15] ^= 1;
        assert_eq!(s.handle_command(&format!("apdu {}", auth_apdu(&rand, &bad))), "R 9862");
        assert_eq!(s.handle_command("trace"), "T MAC BAD SQN_RX - SQN_HI 000000000012 RESULT FAKE");

        // reading the trace changes nothing, and other commands don't touch it
        assert_eq!(s.handle_command("trace"), "T MAC BAD SQN_RX - SQN_HI 000000000012 RESULT FAKE");
        s.handle_command("apdu 00A4000402 6F07");
        assert!(s.handle_command("trace").ends_with("RESULT FAKE"));
        assert_eq!(screen_message("trace", &s.handle_command("trace")), None);

        // a new key starts a new history
        let ki: [u8; 16] = core::array::from_fn(|i| i as u8 ^ 0x5A);
        s.provision(&ki);
        assert_eq!(s.handle_command("trace"), "T NONE");
    }

    /// The trace must never carry key-derived values: only OK/BAD, SQNs and the verdict.
    #[test]
    fn trace_carries_nothing_secret() {
        let mut s = Usim::new_test_set_1();
        let m = Milenage::with_op(&TEST_K, &TEST_OP);
        let rand: [u8; 16] = hx(RAND1).try_into().unwrap();
        let mut autn = make_autn(&m, &rand, 7, [0x80, 0x00]);
        autn[8] ^= 0xFF;
        s.handle_command(&format!("apdu {}", auth_apdu(&rand, &autn)));
        let line = s.handle_command("trace");
        let mut real = autn;
        real[8] ^= 0xFF;
        let v = m.f2345(&rand);
        for secret in [to_hex(&real[8..16]), to_hex(&v.ak), to_hex(&v.ck), to_hex(&v.ik), to_hex(&v.res)] {
            assert!(!line.contains(&secret), "{secret} leaked in {line}");
        }
        assert_eq!(line.split_whitespace().count(), 9);
    }

    /// Test Set 1 challenge end to end: SIM answers with the spec's RES, CK, IK.
    #[test]
    fn good_login_test_set_1() {
        let mut s = Usim::new_test_set_1();
        let m = Milenage::with_op(&TEST_K, &TEST_OP);
        let rand: [u8; 16] = hx(RAND1).try_into().unwrap();
        let autn = make_autn(&m, &rand, 0xff9bb4d0b607, [0xb9, 0xb9]);
        let r = s.handle_command(&format!("apdu {}", auth_apdu(&rand, &autn)));
        assert_eq!(
            r,
            "R DB08A54211D5E3BA50BF10B40BA9A3C58B2A05BBF0D987B21BF8CB10F769BCD751044604127672711C6D3441 9000"
        );
        assert_eq!(s.sqn_ms(), 0xff9bb4d0b607);
    }

    #[test]
    fn fake_network_rejected() {
        let mut s = Usim::new_test_set_1();
        let m = Milenage::with_op(&TEST_K, &TEST_OP);
        let rand: [u8; 16] = hx(RAND1).try_into().unwrap();
        let mut autn = make_autn(&m, &rand, 1, [0x80, 0x00]);
        autn[15] ^= 0x01; // flip one MAC bit
        assert_eq!(s.handle_command(&format!("apdu {}", auth_apdu(&rand, &autn))), "R 9862");
        assert_eq!(s.sqn_ms(), 0, "a rejected challenge must not move SQN");
    }

    #[test]
    fn wrong_key_network_rejected() {
        let mut s = Usim::new_test_set_1();
        let mut other_k = TEST_K;
        other_k[0] ^= 0xff;
        let m = Milenage::with_op(&other_k, &TEST_OP);
        let rand: [u8; 16] = hx(RAND1).try_into().unwrap();
        let autn = make_autn(&m, &rand, 1, [0x80, 0x00]);
        assert_eq!(s.handle_command(&format!("apdu {}", auth_apdu(&rand, &autn))), "R 9862");
    }

    #[test]
    fn replay_gives_sync_failure_with_valid_auts() {
        let mut s = Usim::new_test_set_1();
        let m = Milenage::with_op(&TEST_K, &TEST_OP);
        let rand: [u8; 16] = hx(RAND1).try_into().unwrap();
        let autn = make_autn(&m, &rand, 5, [0x80, 0x00]);
        let cmd = format!("apdu {}", auth_apdu(&rand, &autn));
        assert!(s.handle_command(&cmd).starts_with("R DB08"));
        // same challenge again
        let r = s.handle_command(&cmd);
        assert!(r.starts_with("R DC0E") && r.ends_with(" 9000"), "{}", r);
        // network side checks AUTS: SQN_ms = (AUTS[0..6] xor AK*), MAC-S over AMF 0000
        let resp = from_hex(&r[2..]).unwrap();
        let auts = &resp[2..16];
        let ak_star = m.f5star(&rand);
        let mut sqn_ms = [0u8; 6];
        for i in 0..6 {
            sqn_ms[i] = auts[i] ^ ak_star[i];
        }
        assert_eq!(sqn_from_bytes(&sqn_ms), 5);
        assert_eq!(&auts[6..14], &m.f1(&rand, &sqn_ms, &[0, 0]).1);
        // older SQN is also refused; newer is accepted
        let old = make_autn(&m, &rand, 4, [0x80, 0x00]);
        assert!(s.handle_command(&format!("apdu {}", auth_apdu(&rand, &old))).starts_with("R DC0E"));
        let new = make_autn(&m, &rand, 6, [0x80, 0x00]);
        assert!(s.handle_command(&format!("apdu {}", auth_apdu(&rand, &new))).starts_with("R DB08"));
    }

    #[test]
    fn reset_sqn() {
        let mut s = Usim::new_test_set_1();
        let m = Milenage::with_op(&TEST_K, &TEST_OP);
        let rand: [u8; 16] = hx(RAND1).try_into().unwrap();
        let cmd = format!("apdu {}", auth_apdu(&rand, &make_autn(&m, &rand, 3, [0x80, 0x00])));
        assert!(s.handle_command(&cmd).starts_with("R DB08"));
        assert_eq!(s.handle_command("reset-sqn"), "OK");
        assert!(s.handle_command(&cmd).starts_with("R DB08"));
    }

    #[test]
    fn screen_messages() {
        let m = |a: &str, r: &str| screen_message(a, r);
        assert_eq!(m("apdu 0088", "R DB08A542 9000").as_deref(), Some("LOGIN OK network verified"));
        assert_eq!(m("apdu 0088", "R 9862").as_deref(), Some("FAKE NETWORK BLOCKED"));
        assert_eq!(m("apdu 0088", "R DC0E1234 9000").as_deref(), Some("REPLAY BLOCKED"));
        assert_eq!(m("apdu 00A4", "R 9000"), None);
        assert_eq!(m("apdu 00B0", "R 080910100000000010 9000"), None);
        assert_eq!(m("info", "IMSI 001010000000001 KI_FP 7d2ed9 SQN 000000000000 KEY test"), None);
        assert_eq!(
            m("detect", "IMSI 001010000000001 KI_FP 7d2ed9 SQN 000000000000 KEY test").as_deref(),
            Some("SIM READY KEY 7d2ed9")
        );
        assert_eq!(m("imsi 001010000000002", "OK").as_deref(), Some("IMSI SET 0000000002"));
        assert_eq!(m("imsi 12", "ERR imsi must be 15 digits"), None);
        assert_eq!(m("test-key", "OK").as_deref(), Some("TEST KEY ACTIVE"));
        assert_eq!(m("reset-sqn", "OK"), None);
        assert_eq!(m("summary", "S OK 1 MAC 2 REPLAY 1").as_deref(), Some("TESTED OK:1 BLOCKED:3"));
        assert_eq!(m("provision", "PROV KI_FP 3f9a1c SEALED 00").as_deref(), Some("NEW KEY 3f9a1c MADE IN CHIP"));
        // every message fits the big font: ASCII, no word longer than one 10-character line, 4 lines max
        for msg in [
            "LOGIN OK network verified",
            "FAKE NETWORK BLOCKED",
            "REPLAY BLOCKED",
            "SIM READY KEY 7d2ed9",
            "IMSI SET 0000000002",
            "TEST KEY ACTIVE",
            "TESTED OK:99 BLOCKED:99",
            "NEW KEY 3f9a1c MADE IN CHIP",
        ] {
            assert!(msg.is_ascii());
            assert!(msg.split(' ').all(|w| w.len() <= 10), "{}", msg);
            assert!(wrap10(msg) <= 4, "{} needs {} lines", msg, wrap10(msg));
        }
    }

    /// Lines the OLED's big font needs (same greedy wrap as oled.rs, 10 characters a line).
    fn wrap10(text: &str) -> usize {
        let (mut lines, mut len) = (0, 0);
        for w in text.split(' ') {
            if len == 0 {
                lines += 1;
                len = w.len();
            } else if len + 1 + w.len() <= 10 {
                len += 1 + w.len();
            } else {
                lines += 1;
                len = w.len();
            }
        }
        lines
    }

    #[test]
    fn screen_readback() {
        assert_eq!(screen_reply(None, false), "SCREEN NONE -");
        assert_eq!(screen_reply(Some("REPLAY BLOCKED"), true), "SCREEN DRAWN REPLAY BLOCKED");
        assert_eq!(screen_reply(Some("REPLAY BLOCKED"), false), "SCREEN NOPANEL REPLAY BLOCKED");
        // reading the screen back must not change it
        assert_eq!(screen_message("screen", "SCREEN DRAWN REPLAY BLOCKED"), None);
    }

    #[test]
    fn station_commands_imsi_detect_summary() {
        let mut s = Usim::new_test_set_1();
        assert_eq!(imsi_to_ef(IMSI), Some(EF_IMSI));
        assert_eq!(s.handle_command("imsi 00101000000002"), "ERR imsi must be 15 digits");
        assert_eq!(s.handle_command("imsi 00101000000000x"), "ERR imsi must be 15 digits");
        assert_eq!(s.handle_command("imsi 001010000000002"), "OK");
        assert!(s.handle_command("detect").starts_with("IMSI 001010000000002 KI_FP "));
        assert_eq!(s.handle_command("apdu 00A4000402 6F07"), "R 9000");
        assert_eq!(s.handle_command("apdu 00B0000009"), "R 080910100000000020 9000");

        // counts: one accepted, one forged, one replay
        let m = Milenage::with_op(&TEST_K, &TEST_OP);
        let rand: [u8; 16] = hx(RAND1).try_into().unwrap();
        let good = format!("apdu {}", auth_apdu(&rand, &make_autn(&m, &rand, 1, [0x80, 0x00])));
        assert!(s.handle_command(&good).starts_with("R DB08"));
        assert!(s.handle_command(&good).starts_with("R DC0E"));
        let mut bad = make_autn(&m, &rand, 2, [0x80, 0x00]);
        bad[15] ^= 1;
        assert_eq!(s.handle_command(&format!("apdu {}", auth_apdu(&rand, &bad))), "R 9862");
        assert_eq!(s.handle_command("summary"), "S OK 1 MAC 1 REPLAY 1");

        // a new key starts new counts but keeps the IMSI; test-key resets everything
        s.provision(&[7u8; 15].iter().chain([9u8].iter()).copied().collect::<Vec<u8>>().try_into().unwrap());
        assert_eq!(s.handle_command("summary"), "S OK 0 MAC 0 REPLAY 0");
        assert!(s.info().starts_with("IMSI 001010000000002 "));
        assert_eq!(s.handle_command("test-key"), "OK");
        assert!(s.info().starts_with("IMSI 001010000000001 "));
    }

    #[test]
    fn hex_helpers() {
        assert_eq!(to_hex(&[0x00, 0x0f, 0xa5]), "000FA5");
        assert_eq!(from_hex("00 0f A5"), Some(vec![0x00, 0x0f, 0xa5]));
        assert_eq!(format_response(&[0x90, 0x00]), "R 9000");
        assert_eq!(format_response(&[0x01, 0x90, 0x00]), "R 01 9000");
    }
}
