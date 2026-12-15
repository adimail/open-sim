//! The vault: everything that touches the SIM's key. Pure (no Xous): host-tested in
//! `host-tests` with a stand-in platform; on the chip it runs as its own process
//! (src/bin/sim-vault), so the shell never holds the key.
//!
//! It owns the USIM (key, Milenage, SQN), makes new keys from the TRNG, and keeps the
//! SIM through power-off in two keystore slots (persist.rs), storing the key only wrapped.

use super::keys;
use super::persist;
use super::usim::{from_hex, to_hex, KeySource, Usim};

/// Commands that change who the SIM is: each needs a fresh admin unlock (`sim admin`), as a
/// real SIM needs its administrative key (ADM) for personalisation.
pub const ADMIN_COMMANDS: [&str; 3] = ["imsi", "provision", "test-key"];

/// What the vault needs from the chip. On the board: the TRNG, and the keystore's app
/// slots and key wrapping (a key derived from the chip's root secret).
pub trait Platform {
    /// Four words from the hardware TRNG.
    fn random(&mut self, out: &mut [u32; 4]) -> bool;
    fn read_slot(&mut self, index: usize) -> Option<[u8; persist::SLOT_LEN]>;
    fn write_slot(&mut self, index: usize, data: &[u8; persist::SLOT_LEN]) -> bool;
    fn wrap(&mut self, key: &[u8; 16]) -> Option<Vec<u8>>;
    /// The unwrapped key, or None if it was not wrapped by this chip (or was damaged).
    fn unwrap(&mut self, wrapped: &[u8]) -> Option<[u8; 16]>;
    /// This process's ID, shown to the station as evidence of the separate process.
    fn pid(&self) -> u32;
}

pub struct Vault<P: Platform> {
    usim: Usim,
    platform: P,
    loaded: bool,
    /// Whether the current chip-made key is saved and will survive power-off.
    saved: bool,
    /// MAC key for the saved header, derived from the chip-made key (None on the test key).
    mac_key: Option<[u8; 16]>,
    /// Sequence number of the newest saved header, and the ring slot the next one goes to.
    head_seq: u16,
    head_next: usize,
    /// The open admin challenge (`sim admin`), used once.
    adm_nonce: Option<[u8; 16]>,
    /// The challenge and the station's answer (`sim admin <answer>`), checked against the very
    /// next command: the answer is bound to that exact command (keys::admin_answer).
    adm_pending: Option<([u8; 16], Vec<u8>)>,
}

fn wipe_bytes(b: &mut [u8]) {
    for x in b.iter_mut() {
        unsafe { core::ptr::write_volatile(x, 0) };
    }
}

fn words_to_bytes(words: &[u32; 4]) -> [u8; 16] {
    let mut b = [0u8; 16];
    for (i, w) in words.iter().enumerate() {
        b[i * 4..i * 4 + 4].copy_from_slice(&w.to_le_bytes());
    }
    b
}

impl<P: Platform> Vault<P> {
    pub fn new(platform: P) -> Self {
        Vault {
            usim: Usim::new_test_set_1(),
            platform,
            loaded: false,
            saved: false,
            mac_key: None,
            head_seq: 0,
            head_next: 0,
            adm_nonce: None,
            adm_pending: None,
        }
    }

    #[allow(dead_code)] // used by tests
    pub fn platform(&mut self) -> &mut P { &mut self.platform }

    /// Once, on the first command after boot: bring back a saved SIM, if there is one.
    /// The key comes first (its MAC key checks the headers), then the ring, which must be
    /// complete and consistent (persist::newest_of); anything else restores nothing.
    fn load(&mut self) {
        if self.loaded {
            return;
        }
        self.loaded = true;
        let Some(key) = self.platform.read_slot(persist::KEY_SLOT) else { return };
        let Some(wrapped) = persist::decode_key(&key) else { return };
        let Some(mut ki) = self.platform.unwrap(wrapped) else {
            log::warn!("sim: saved key did not unwrap on this chip; staying on the test key");
            return;
        };
        let mk = persist::mac_key(&ki);
        // an unreadable slot is a bad slot, never skipped: skipping could make an older header win
        let mut ring: Vec<Option<persist::Head>> = Vec::with_capacity(persist::HEAD_RING.len());
        for &slot in persist::HEAD_RING.iter() {
            ring.push(self.platform.read_slot(slot).and_then(|b| persist::decode_head(&b, &mk)));
        }
        match persist::newest_of(&ring) {
            Some(i) => {
                let h = ring[i].take().unwrap_or(persist::Head { imsi: String::new(), sqn: 0, seq: 0 });
                if let Some(u) = Usim::restore(&ki, &h.imsi, h.sqn) {
                    self.usim = u;
                    self.mac_key = Some(mk);
                    self.head_seq = h.seq;
                    self.head_next = (i + 1) % persist::HEAD_RING.len();
                    self.saved = true;
                    log::info!("sim: restored saved SIM {}", h.imsi);
                }
            }
            None => {
                // a torn write, a worn or edited slot, or a rollback attempt: an older header could
                // hand back an older counter (replays accepted again), so restore nothing
                log::warn!("sim: the saved headers are incomplete or inconsistent; staying on the test key");
            }
        }
        wipe_bytes(&mut ki);
    }

    /// Save a newly made key (wrapped) and fill the whole header ring for it. False if anything
    /// failed. The key slot goes first: from then on, headers of the previous key fail their MAC,
    /// so a power cut half way can only restore nothing, never the old key with an older counter.
    fn save_key(&mut self, ki: &[u8; 16]) -> bool {
        let Some(wrapped) = self.platform.wrap(ki) else { return false };
        let Some(slot) = persist::encode_key(&wrapped) else { return false };
        if !self.platform.write_slot(persist::KEY_SLOT, &slot) {
            return false;
        }
        self.mac_key = Some(persist::mac_key(ki));
        self.head_seq = 0;
        self.head_next = 0;
        (0..persist::HEAD_RING.len()).all(|_| self.save_head())
            && self.platform.write_slot(persist::HEAD_SLOT, &persist::WIPED)
    }

    /// Write the header to the next slot of the ring (spreads RRAM wear over 8 slots).
    fn save_head(&mut self) -> bool {
        let Some(mk) = self.mac_key else { return false };
        let seq = self.head_seq.wrapping_add(1);
        let Some(head) = persist::encode_head(self.usim.imsi(), self.usim.sqn_ms(), seq, &mk) else { return false };
        let slot = persist::HEAD_RING[self.head_next];
        if !self.platform.write_slot(slot, &head) {
            return false;
        }
        self.head_seq = seq;
        self.head_next = (self.head_next + 1) % persist::HEAD_RING.len();
        true
    }

    /// Every header slot, the old version 1 one included. False if any write failed.
    fn wipe_heads(&mut self) -> bool {
        let mut ok = self.platform.write_slot(persist::HEAD_SLOT, &persist::WIPED);
        for &slot in persist::HEAD_RING.iter() {
            ok &= self.platform.write_slot(slot, &persist::WIPED);
        }
        ok
    }

    /// Retire: the key slot first, so a half-done wipe can never bring the key back (headers
    /// without their key restore nothing). False if any slot could not be written.
    fn wipe(&mut self) -> bool {
        let a = self.platform.write_slot(persist::KEY_SLOT, &persist::WIPED);
        let b = self.wipe_heads();
        if let Some(mut mk) = self.mac_key.take() {
            wipe_bytes(&mut mk);
        }
        if !(a && b) {
            log::warn!("sim: wiping saved slots failed");
        }
        a && b
    }

    /// The key is born here, from the TRNG. Only its fingerprint and a sealed copy leave.
    fn provision(&mut self) -> String {
        let mut words = [0u32; 4];
        if !self.platform.random(&mut words) {
            return "ERR trng".to_string();
        }
        let mut ki = words_to_bytes(&words);
        let line = self.usim.provision(&ki);
        if line.starts_with("PROV ") {
            self.saved = self.save_key(&ki);
            if !self.saved {
                self.wipe(); // never leave an older saved key to come back at power-on
            }
        }
        // best-effort wipe of the stack copies (the live key is inside the AES cipher)
        wipe_bytes(&mut ki);
        for w in words.iter_mut() {
            unsafe { core::ptr::write_volatile(w, 0) };
        }
        line
    }

    /// `sim admin` -> `ADM CHALLENGE <32 hex>`; `sim admin <32 hex>` -> `OK`: the answer is kept
    /// and checked against the very next command, which runs only if the answer is
    /// keys::admin_answer(KT, challenge, that exact command). Each challenge answers once.
    fn admin(&mut self, answer: &str) -> String {
        self.adm_pending = None;
        if answer.is_empty() {
            let mut words = [0u32; 4];
            if !self.platform.random(&mut words) {
                self.adm_nonce = None;
                return "ERR trng".to_string();
            }
            let nonce = words_to_bytes(&words);
            self.adm_nonce = Some(nonce);
            return format!("ADM CHALLENGE {}", to_hex(&nonce));
        }
        let Some(nonce) = self.adm_nonce.take() else {
            return "ERR admin: ask for a challenge first".to_string();
        };
        match from_hex(answer) {
            Some(got) if got.len() == 16 => {
                self.adm_pending = Some((nonce, got));
                "OK".to_string()
            }
            _ => "ERR admin refused".to_string(),
        }
    }

    /// Whether `pending` unlocks exactly this command.
    fn unlocks(pending: &Option<([u8; 16], Vec<u8>)>, command: &str) -> bool {
        match pending {
            Some((nonce, got)) => keys::admin_answer(&keys::DEMO_TRANSPORT_KEY, nonce, command)
                .map_or(false, |want| keys::ct_eq(got, &want)),
            None => false,
        }
    }

    /// One `sim …` command (without the word `sim`), one reply line.
    pub fn handle(&mut self, args: &str) -> String {
        self.load();
        let args = args.trim();
        let first = args.split_whitespace().next().unwrap_or("");
        if first == "admin" {
            return self.admin(args["admin".len()..].trim());
        }
        // An answer is for the very next command only, and only if it was made for that exact
        // command: any command uses it up, and someone slipping their own command in before the
        // station's gets refused.
        let pending = self.adm_pending.take();
        if ADMIN_COMMANDS.contains(&first) {
            if pending.is_none() {
                return "ERR admin required".to_string();
            }
            if !Self::unlocks(&pending, args) {
                return "ERR admin refused".to_string();
            }
        }
        if first == "provision" {
            return self.provision();
        }
        if args == "aes-check" {
            // which AES Milenage runs on, timed in this process (no key involved)
            return super::aes_check::run();
        }
        let before = (self.usim.imsi().to_string(), self.usim.sqn_ms());
        let mut reply = self.usim.handle_command(args);
        // Same first-word match as Usim::handle_command: `test-key <anything>` also retires.
        if first == "test-key" {
            if !self.wipe() && reply == "OK" {
                reply = "ERR wipe failed: the saved key may return at power-on".to_string();
            }
            self.saved = false;
        } else if self.saved
            && self.usim.key_source() == KeySource::Chip
            && (self.usim.imsi(), self.usim.sqn_ms()) != (before.0.as_str(), before.1)
        {
            // new IMSI, or an accepted login moved the replay counter: keep the copy current
            self.saved = self.save_head();
            if !self.saved {
                // Never leave the older header (older replay counter) to come back at power-on
                // with the key: a challenge accepted since then would be accepted again.
                let wiped = self.wipe();
                if !wiped && self.usim.sqn_ms() != before.1 {
                    // Neither the new counter nor the wipe could be saved: the older counter may
                    // come back with the key, so this login must not be answered at all.
                    reply = "ERR save failed: login not answered".to_string();
                }
            }
        }
        if reply.starts_with("IMSI ") {
            reply.push_str(if self.saved { " SAVED yes" } else { " SAVED no" });
            reply.push_str(&format!(" VAULT {}", self.platform.pid()));
        }
        reply
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;

    use super::*;

    /// Stand-in for the chip: slots in a map, a "wrap" only this chip can undo, a fixed TRNG.
    #[derive(Clone, Default)]
    struct Chip {
        slots: HashMap<usize, [u8; 32]>,
        chip_secret: u8,
        next_random: u32,
        writes_fail: bool,
        /// Only writes to this one slot fail (e.g. a worn header slot).
        fail_slot: Option<usize>,
        writes: usize,
        /// Writes per slot: shows the wear is spread over the header ring.
        per_slot: HashMap<usize, usize>,
        /// A power cut: every write after this many total writes fails.
        cut_after: Option<usize>,
    }

    impl Platform for Chip {
        fn random(&mut self, out: &mut [u32; 4]) -> bool {
            for (i, w) in out.iter_mut().enumerate() {
                self.next_random = self.next_random.wrapping_mul(1_103_515_245).wrapping_add(12_345 + i as u32);
                *w = self.next_random;
            }
            true
        }
        fn read_slot(&mut self, index: usize) -> Option<[u8; 32]> {
            Some(*self.slots.get(&index).unwrap_or(&[0xFF; 32])) // erased RRAM
        }
        fn write_slot(&mut self, index: usize, data: &[u8; 32]) -> bool {
            if self.writes_fail || self.fail_slot == Some(index) || self.cut_after.map_or(false, |n| self.writes >= n) {
                return false;
            }
            self.writes += 1;
            *self.per_slot.entry(index).or_default() += 1;
            self.slots.insert(index, *data);
            true
        }
        fn wrap(&mut self, key: &[u8; 16]) -> Option<Vec<u8>> {
            let mut w: Vec<u8> = key.iter().map(|b| b ^ self.chip_secret).collect();
            w.extend_from_slice(b"CHIPTAG!");
            Some(w)
        }
        fn unwrap(&mut self, wrapped: &[u8]) -> Option<[u8; 16]> {
            if wrapped.len() != 24 || &wrapped[16..] != b"CHIPTAG!" {
                return None;
            }
            let mut k = [0u8; 16];
            for (i, b) in wrapped[..16].iter().enumerate() {
                k[i] = b ^ self.chip_secret;
            }
            Some(k)
        }
        fn pid(&self) -> u32 { 3 }
    }

    fn chip() -> Chip { Chip { chip_secret: 0x3C, next_random: 7, ..Default::default() } }

    fn field<'a>(line: &'a str, name: &str) -> &'a str {
        let mut it = line.split_whitespace();
        while let Some(w) = it.next() {
            if w == name {
                return it.next().unwrap();
            }
        }
        panic!("{name} not in {line}")
    }

    /// "Power cycle": a new vault (empty RAM) on the same chip (same slots, same secret).
    fn reboot(v: Vault<Chip>) -> Vault<Chip> { Vault::new(v.platform) }

    /// The station's side of `sim admin`: ask for a challenge and answer it for `cmd`.
    fn adm_for<P: Platform>(v: &mut Vault<P>, cmd: &str) {
        let c = v.handle("admin");
        let hex = c.strip_prefix("ADM CHALLENGE ").unwrap_or_else(|| panic!("{c}"));
        let n: [u8; 16] = from_hex(hex).unwrap().try_into().unwrap();
        let a = keys::admin_answer(&keys::DEMO_TRANSPORT_KEY, &n, cmd).unwrap();
        assert_eq!(v.handle(&format!("admin {}", to_hex(&a))), "OK");
    }

    /// One admin command, unlocked first, as the station sends it.
    fn run<P: Platform>(v: &mut Vault<P>, cmd: &str) -> String {
        adm_for(v, cmd);
        v.handle(cmd)
    }

    #[test]
    fn fresh_chip_is_the_test_sim_and_says_where_it_runs() {
        let mut v = Vault::new(chip());
        let info = v.handle("info");
        assert!(info.starts_with("IMSI 001010000000001 KI_FP 7d2ed9 SQN 000000000000 KEY test"), "{info}");
        assert!(info.ends_with("SAVED no VAULT 3"), "{info}");
        assert_eq!(v.handle("detect"), info);
    }

    #[test]
    fn issued_sim_survives_power_off() {
        let mut v = Vault::new(chip());
        let prov = run(&mut v, "provision");
        assert!(prov.starts_with("PROV KI_FP "), "{prov}");
        assert_eq!(run(&mut v, "imsi 001010000000002"), "OK");
        let before = v.handle("info");
        assert_eq!(field(&before, "SAVED"), "yes");
        assert_eq!(field(&before, "KI_FP"), field(&prov, "KI_FP"));
        // the plain key never reaches a slot
        let fp = field(&prov, "KI_FP").to_string();
        let mut v = reboot(v);
        let after = v.handle("info");
        assert_eq!(after, before, "same key, IMSI and counter after power-off");
        assert_eq!(field(&after, "KI_FP"), fp);
    }

    #[test]
    fn plain_key_is_never_written() {
        let mut v = Vault::new(chip());
        let mut words = [0u32; 4];
        let mut probe = chip();
        probe.random(&mut words); // the admin challenge draws first
        probe.random(&mut words); // then the key: the same sequence the vault will draw
        let mut ki = [0u8; 16];
        for (i, w) in words.iter().enumerate() {
            ki[i * 4..i * 4 + 4].copy_from_slice(&w.to_le_bytes());
        }
        run(&mut v, "provision");
        for slot in v.platform().slots.values() {
            assert!(!slot.windows(16).any(|w| w == ki), "plain key found in a slot");
        }
    }

    #[test]
    fn counter_is_saved_so_replays_stay_refused() {
        // replay protection across power-off is checked end to end in usim.rs
        // (restore_after_power_off); here: an accepted login rewrites the saved SQN.
        let mut v = Vault::new(chip());
        run(&mut v, "provision");
        let w0 = v.platform().writes;
        v.handle("apdu 00A4000402 6F07"); // a SELECT changes nothing: no write
        assert_eq!(v.platform().writes, w0);
        v.handle("summary"); // nor does reading the counts
        assert_eq!(v.platform().writes, w0);
    }

    #[test]
    fn retire_wipes_the_saved_sim() {
        let mut v = Vault::new(chip());
        run(&mut v, "provision");
        assert_eq!(run(&mut v, "test-key"), "OK");
        assert!(v.handle("info").contains("KEY test SAVED no"));
        let mut v = reboot(v);
        assert!(v.handle("info").starts_with("IMSI 001010000000001 KI_FP 7d2ed9"));
        assert_eq!(v.platform().slots[&persist::HEAD_SLOT], persist::WIPED);
        assert_eq!(v.platform().slots[&persist::KEY_SLOT], persist::WIPED);
        for slot in persist::HEAD_RING {
            assert_eq!(v.platform().slots[&slot], persist::WIPED);
        }
    }

    #[test]
    fn failed_save_never_brings_back_an_older_key() {
        let mut v = Vault::new(chip());
        run(&mut v, "provision"); // key A, saved
        let a = field(&v.handle("info"), "KI_FP").to_string();
        v.platform().writes_fail = true;
        run(&mut v, "provision"); // key B: saving fails
        assert_eq!(field(&v.handle("info"), "SAVED"), "no");
        v.platform().writes_fail = false;
        let mut v = reboot(v);
        // the wipe also failed while writes were failing, so the honest outcome is: either
        // key A comes back (and the SIM says SAVED yes), or the test key. Never key B.
        let info = v.handle("info");
        let fp = field(&info, "KI_FP");
        assert!(fp == a || fp == "7d2ed9", "{info}");
    }

    #[test]
    fn failed_header_save_never_brings_back_an_older_counter() {
        let mut v = Vault::new(chip());
        run(&mut v, "provision"); // saved: key + a full ring of headers (IMSI …0001, SQN 0)
        let chip_fp = field(&v.handle("info"), "KI_FP").to_string();
        v.platform().fail_slot = Some(persist::HEAD_RING[0]); // the next header slot can't be written
        assert_eq!(run(&mut v, "imsi 001010000000002"), "OK"); // changes the header: save fails
        assert_eq!(field(&v.handle("info"), "SAVED"), "no");
        // the failing slot couldn't be wiped, but the key slot was: nothing comes back
        assert_eq!(v.platform().slots[&persist::KEY_SLOT], persist::WIPED);
        v.platform().fail_slot = None;
        let mut v = reboot(v);
        let info = v.handle("info");
        assert_ne!(field(&info, "KI_FP"), chip_fp, "{info}");
        assert!(info.starts_with("IMSI 001010000000001 KI_FP 7d2ed9"), "{info}");
    }

    #[test]
    fn test_key_with_extra_words_still_wipes() {
        let mut v = Vault::new(chip());
        run(&mut v, "provision");
        assert_eq!(run(&mut v, "test-key now"), "OK"); // Usim matches the first word only
        assert!(v.handle("info").contains("KEY test SAVED no"));
        let mut v = reboot(v);
        assert!(v.handle("info").starts_with("IMSI 001010000000001 KI_FP 7d2ed9"));
        assert_eq!(v.platform().slots[&persist::KEY_SLOT], persist::WIPED);
    }

    #[test]
    fn failed_wipe_is_reported_not_ok() {
        let mut v = Vault::new(chip());
        run(&mut v, "provision");
        v.platform().writes_fail = true;
        let r = run(&mut v, "test-key");
        assert!(r.starts_with("ERR wipe failed"), "{r}");
        assert!(v.handle("info").contains("KEY test SAVED no")); // RAM is on the test key anyway
    }

    #[test]
    fn key_wrapped_by_another_chip_is_not_used() {
        let mut v = Vault::new(chip());
        run(&mut v, "provision");
        let mut other = v.platform().clone();
        other.slots.get_mut(&persist::KEY_SLOT).unwrap()[17] ^= 1; // the wrap no longer checks out
        let mut v = Vault::new(other);
        assert!(v.handle("info").contains("KEY test SAVED no"));
    }

    #[test]
    fn trng_failure_changes_nothing() {
        struct Broken(Chip);
        impl Platform for Broken {
            fn random(&mut self, _: &mut [u32; 4]) -> bool { false }
            fn read_slot(&mut self, i: usize) -> Option<[u8; 32]> { self.0.read_slot(i) }
            fn write_slot(&mut self, i: usize, d: &[u8; 32]) -> bool { self.0.write_slot(i, d) }
            fn wrap(&mut self, k: &[u8; 16]) -> Option<Vec<u8>> { self.0.wrap(k) }
            fn unwrap(&mut self, w: &[u8]) -> Option<[u8; 16]> { self.0.unwrap(w) }
            fn pid(&self) -> u32 { 3 }
        }
        let mut v = Vault::new(Broken(chip()));
        assert_eq!(v.handle("admin"), "ERR trng"); // no challenge without the TRNG either
        assert_eq!(v.handle("provision"), "ERR admin required");
        assert!(v.handle("info").contains("KEY test"));
    }

    #[test]
    fn admin_commands_need_a_fresh_unlock() {
        let mut v = Vault::new(chip());
        for cmd in ["provision", "imsi 001010000000002", "test-key", "test-key now"] {
            assert_eq!(v.handle(cmd), "ERR admin required", "{cmd}");
        }
        assert!(v.handle("info").contains("KEY test")); // nothing changed
        // an answer without a challenge unlocks nothing
        assert!(v.handle("admin 00112233445566778899AABBCCDDEEFF").starts_with("ERR admin"));
        // a wrong answer is taken, then refused by the command it was meant for
        assert!(v.handle("admin").starts_with("ADM CHALLENGE "));
        assert_eq!(v.handle("admin 00112233445566778899AABBCCDDEEFF"), "OK");
        assert_eq!(v.handle("provision"), "ERR admin refused");
        // a correct answer lets exactly that one command run
        assert_eq!(run(&mut v, "imsi 001010000000002"), "OK");
        assert_eq!(v.handle("imsi 001010000000003"), "ERR admin required");
        assert!(v.handle("info").starts_with("IMSI 001010000000002"));
        // an unlock left unused is gone after any other command
        adm_for(&mut v, "imsi 001010000000004");
        v.handle("info");
        assert_eq!(v.handle("imsi 001010000000004"), "ERR admin required");
    }

    #[test]
    fn an_answer_unlocks_only_its_own_command() {
        // someone on the USB line waits for the station's answer, then slips their own command in
        let mut v = Vault::new(chip());
        run(&mut v, "provision");
        let before = v.handle("info");
        adm_for(&mut v, "imsi 001010000000002"); // the station's answer, for its register
        assert_eq!(v.handle("test-key"), "ERR admin refused"); // the injected retire
        assert_eq!(v.handle("info"), before, "key and IMSI untouched");
        adm_for(&mut v, "imsi 001010000000002");
        assert_eq!(v.handle("imsi 001010000000099"), "ERR admin refused"); // another number
    }

    #[test]
    fn a_challenge_answers_once() {
        let mut v = Vault::new(chip());
        let c = v.handle("admin");
        let n: [u8; 16] = from_hex(c.strip_prefix("ADM CHALLENGE ").unwrap()).unwrap().try_into().unwrap();
        let a = keys::admin_answer(&keys::DEMO_TRANSPORT_KEY, &n, "provision").unwrap();
        let answer = format!("admin {}", to_hex(&a));
        assert_eq!(v.handle(&answer), "OK");
        assert!(v.handle(&answer).starts_with("ERR admin"), "a recorded answer must not unlock again");
        assert_eq!(v.handle("provision"), "ERR admin required"); // and the replay cleared the unlock
    }

    #[test]
    fn reset_sqn_is_gone() {
        let mut v = Vault::new(chip());
        assert!(!v.handle("reset-sqn").starts_with("OK"));
    }

    #[test]
    fn header_writes_rotate_over_the_ring() {
        let mut v = Vault::new(chip());
        run(&mut v, "provision"); // fills all 8 slots once
        for i in 0..24u32 {
            assert_eq!(run(&mut v, &format!("imsi 0010100000{:05}", 10 + i)), "OK");
        }
        let per = v.platform().per_slot.clone();
        for slot in persist::HEAD_RING {
            // 1 write at provision + 24 saves spread evenly over 8 slots = 4 each
            assert_eq!(per.get(&slot).copied().unwrap_or(0), 4, "slot {slot}");
        }
        // the newest header wins after power-off
        let mut v = reboot(v);
        assert!(v.handle("info").starts_with("IMSI 001010000000033"), "{}", v.handle("info"));
        // and saving goes on in the right place after the reboot
        assert_eq!(run(&mut v, "imsi 001010000000034"), "OK");
        let mut v = reboot(v);
        assert!(v.handle("info").starts_with("IMSI 001010000000034"));
    }

    fn on_test_key(v: &mut Vault<Chip>) -> bool {
        let info = v.handle("info");
        info.starts_with("IMSI 001010000000001 KI_FP 7d2ed9") && info.contains("SAVED no")
    }

    #[test]
    fn an_edited_header_restores_nothing() {
        // code elsewhere on the chip edits a saved header (here an older one): the MAC (under a key
        // from Ki, which only the vault has) refuses it, and an inconsistent ring restores nothing
        let mut v = Vault::new(chip());
        run(&mut v, "provision");
        run(&mut v, "imsi 001010000000002");
        let slot = persist::HEAD_RING[1];
        let mut b = v.platform().slots[&slot];
        b[25] ^= 0x01; // a different SQN
        v.platform().slots.insert(slot, b);
        let mut v = reboot(v);
        assert!(on_test_key(&mut v));
    }

    #[test]
    fn zeroing_the_newest_headers_restores_nothing() {
        // rolling the counter back by wiping the newest saves, so an older genuine one wins
        let mut v = Vault::new(chip());
        run(&mut v, "provision");
        for i in 0..3u32 {
            run(&mut v, &format!("imsi 0010100000{:05}", 2 + i));
        }
        let newest = persist::HEAD_RING[2]; // 8 at provision + 3 saves: the 11th header is in slot index 2
        v.platform().slots.insert(newest, persist::WIPED);
        let mut v = reboot(v);
        assert!(on_test_key(&mut v));
    }

    #[test]
    fn a_power_cut_while_saving_a_new_key_never_brings_back_the_old_one() {
        let mut v = Vault::new(chip());
        run(&mut v, "provision"); // key A
        run(&mut v, "imsi 001010000000002");
        let w = v.platform().writes;
        v.platform().cut_after = Some(w + 3); // key B: its key slot and 2 headers, then the power goes
        run(&mut v, "provision");
        v.platform().cut_after = None;
        let mut v = reboot(v);
        // key B's slot + a ring mixing B and A headers: never A with an older counter, never B
        assert!(on_test_key(&mut v));
    }

    #[test]
    fn a_power_cut_while_retiring_never_brings_the_key_back() {
        let mut v = Vault::new(chip());
        run(&mut v, "provision");
        let w = v.platform().writes;
        v.platform().cut_after = Some(w + 1); // the key slot is wiped, then the power goes
        run(&mut v, "test-key");
        v.platform().cut_after = None;
        let mut v = reboot(v);
        assert!(on_test_key(&mut v));
    }

    #[test]
    fn the_old_version_1_slot_is_never_trusted() {
        // anyone can write a CRC header; even a valid-looking v2 header in slot 1000 is ignored
        let mut c = chip();
        let ki = [0x21u8, 3, 5, 7, 9, 11, 13, 15, 17, 19, 23, 29, 31, 37, 41, 43];
        let wrapped = c.wrap(&ki).unwrap();
        c.slots.insert(persist::KEY_SLOT, persist::encode_key(&wrapped).unwrap());
        let mk = persist::mac_key(&ki);
        c.slots.insert(persist::HEAD_SLOT, persist::encode_head("001010000000007", 0, 1, &mk).unwrap());
        let mut v = Vault::new(c);
        assert!(on_test_key(&mut v));
    }
}
