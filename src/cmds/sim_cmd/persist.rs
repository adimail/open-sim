//! What the SIM keeps through power-off. Pure (no Xous): host-tested in `host-tests`.
//!
//! 32-byte application slots in the keystore's on-chip RRAM (the range the Xous keystore
//! reserves for apps; the dabao console uses relative indices 0..123 for BIO programs, so
//! we sit well clear of it):
//!
//! | slot            | contents                                                         |
//! |-----------------|------------------------------------------------------------------|
//! | KEY (1001)      | length, then Ki **wrapped** by the keystore (AES-256 key wrap    |
//! |                 | under a key derived from the chip's root secret), zero padded    |
//! | HEAD_RING       | 8 slots used in turn: "OSIM", version 2, IMSI (15 digits),       |
//! | (1002..=1009)   | SQN (48-bit), sequence number, MAC                               |
//! | HEAD (1000)     | the old version 1 header (CRC only). Never trusted; only wiped   |
//!
//! The plain key is never written: a copy of the RRAM is useless without this chip.
//! The SQN is kept too, or a power cycle would make old challenges acceptable again.
//!
//! **Wear:** every accepted login moves the SQN, so the header is rewritten often. It goes to
//! the next slot of the ring each time, over the oldest one (8× less wear per slot).
//!
//! **Always a full ring:** a new key fills all 8 slots at once, and each save replaces the
//! oldest, so a good ring is always 8 valid headers with 8 consecutive sequence numbers in
//! ring order. Anything else (an empty, unreadable, edited or out-of-order slot: a torn write,
//! a worn slot, or someone zeroing the newest headers to roll the counter back) restores
//! nothing, and the SIM starts on the public test key. Safe, if harsh: the key is re-issued.
//!
//! **Tamper:** the header carries a MAC under a key derived from the SIM's own key (Ki), which
//! only the vault holds: code elsewhere on the chip cannot write a header with a lower SQN or
//! another IMSI. What a MAC cannot stop is putting back a whole earlier copy of the ring that
//! was saved before (rollback). That needs a hardware monotonic counter: the chip has one-way
//! counters, but our safety rules forbid writing them (they wear out), so this is documented
//! as a known limit, not solved. Version 1 headers (CRC only) are not upgraded for the same
//! reason: anyone can write one.

use super::keys;

/// Version 1 header slot (CRC only): never trusted, only wiped.
pub const HEAD_SLOT: usize = 1000;
pub const KEY_SLOT: usize = 1001;
/// The header ring: one slot per save, in turn.
pub const HEAD_RING: [usize; 8] = [1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009];
pub const SLOT_LEN: usize = 32;
/// What a wiped slot holds.
pub const WIPED: [u8; SLOT_LEN] = [0u8; SLOT_LEN];

const MAGIC: &[u8; 4] = b"OSIM";
const V2: u8 = 2;
/// Domain separation: the MAC key is AES_Ki(this), never Ki itself.
const MAC_LABEL: &[u8; 16] = b"OpenSIM head MAC";

#[derive(Debug, PartialEq)]
pub struct Head {
    pub imsi: String,
    pub sqn: u64,
    /// Which save this was: consecutive around the ring, the newest wins (wraps at 65536).
    pub seq: u16,
}

/// The header MAC key for a SIM key. Kept by the vault while it holds a chip-made key.
pub fn mac_key(ki: &[u8; 16]) -> [u8; 16] { keys::aes_block(ki, MAC_LABEL) }

/// CBC-MAC over exactly 28 bytes (two blocks, fixed length, padded with 80 00 00 00),
/// truncated to 4 bytes.
fn mac(key: &[u8; 16], data: &[u8]) -> [u8; 4] {
    let mut b1 = [0u8; 16];
    b1.copy_from_slice(&data[0..16]);
    let mut x = keys::aes_block(key, &b1);
    let mut b2 = [0u8; 16];
    b2[0..12].copy_from_slice(&data[16..28]);
    b2[12] = 0x80;
    for i in 0..16 {
        x[i] ^= b2[i];
    }
    let t = keys::aes_block(key, &x);
    [t[0], t[1], t[2], t[3]]
}

/// HEAD (v2): MAGIC(4) VERSION(1) IMSI(15) SQN(6, big-endian) SEQ(2) MAC(4) = 32 bytes.
pub fn encode_head(imsi: &str, sqn: u64, seq: u16, mac_key: &[u8; 16]) -> Option<[u8; SLOT_LEN]> {
    if imsi.len() != 15 || !imsi.bytes().all(|b| b.is_ascii_digit()) || sqn >= 1 << 48 {
        return None;
    }
    let mut b = [0u8; SLOT_LEN];
    b[0..4].copy_from_slice(MAGIC);
    b[4] = V2;
    b[5..20].copy_from_slice(imsi.as_bytes());
    b[20..26].copy_from_slice(&sqn.to_be_bytes()[2..8]);
    b[26..28].copy_from_slice(&seq.to_be_bytes());
    let m = mac(mac_key, &b[..28]);
    b[28..32].copy_from_slice(&m);
    Some(b)
}

/// A v2 header, if its MAC checks out under this SIM's key.
pub fn decode_head(b: &[u8; SLOT_LEN], mac_key: &[u8; 16]) -> Option<Head> {
    if &b[0..4] != MAGIC || b[4] != V2 || !keys::ct_eq(&mac(mac_key, &b[..28]), &b[28..32]) {
        return None;
    }
    let imsi = core::str::from_utf8(&b[5..20]).ok()?;
    if !imsi.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let mut sqn = [0u8; 8];
    sqn[2..8].copy_from_slice(&b[20..26]);
    Some(Head { imsi: imsi.to_string(), sqn: u64::from_be_bytes(sqn), seq: u16::from_be_bytes([b[26], b[27]]) })
}

/// `a` is a later save than `b` (sequence numbers wrap; the ring only ever holds 8 apart).
pub fn newer(a: u16, b: u16) -> bool { a != b && a.wrapping_sub(b) < 0x8000 }

/// The newest header of a complete, consistent ring, and its index; None for anything else.
/// `ring[i]` is slot HEAD_RING[i], already decoded (None = empty, unreadable or bad MAC).
/// Consistent = all 8 present, and walking back from the newest one slot at a time, the
/// sequence number goes down by exactly 1 each step.
pub fn newest_of(ring: &[Option<Head>]) -> Option<usize> {
    let n = HEAD_RING.len();
    if ring.len() != n || ring.iter().any(|h| h.is_none()) {
        return None;
    }
    let seq = |i: usize| ring[i].as_ref().map(|h| h.seq).unwrap_or(0);
    let top = (0..n).find(|&i| (0..n).all(|j| j == i || newer(seq(i), seq(j))))?;
    for k in 1..n {
        if seq((top + n - k) % n) != seq(top).wrapping_sub(k as u16) {
            return None;
        }
    }
    Some(top)
}

/// KEY slot: LEN(1) then the wrapped key, zero padded. AES key wrap of a 16-byte key is 24 bytes.
pub fn encode_key(wrapped: &[u8]) -> Option<[u8; SLOT_LEN]> {
    if wrapped.is_empty() || wrapped.len() > SLOT_LEN - 1 {
        return None;
    }
    let mut b = [0u8; SLOT_LEN];
    b[0] = wrapped.len() as u8;
    b[1..1 + wrapped.len()].copy_from_slice(wrapped);
    Some(b)
}

pub fn decode_key(b: &[u8; SLOT_LEN]) -> Option<&[u8]> {
    let n = b[0] as usize;
    if n == 0 || n > SLOT_LEN - 1 {
        return None;
    }
    Some(&b[1..1 + n])
}

#[cfg(test)]
mod tests {
    use super::*;

    const K: [u8; 16] = [7u8; 16];

    fn head(seq: u16) -> Option<Head> { Some(Head { imsi: "001010000000002".into(), sqn: 1, seq }) }

    #[test]
    fn head_round_trip() {
        let mk = mac_key(&K);
        let b = encode_head("001010000000002", 0x0000_1234_5678, 41, &mk).unwrap();
        assert_eq!(decode_head(&b, &mk), Some(Head { imsi: "001010000000002".into(), sqn: 0x1234_5678, seq: 41 }));
        let top = encode_head("001010000000002", (1 << 48) - 1, 0, &mk).unwrap();
        assert_eq!(decode_head(&top, &mk).unwrap().sqn, (1 << 48) - 1);
    }

    #[test]
    fn head_rejects_bad_input_and_damage() {
        let mk = mac_key(&K);
        assert!(encode_head("00101", 0, 0, &mk).is_none());
        assert!(encode_head("00101000000000x", 0, 0, &mk).is_none());
        assert!(encode_head("001010000000002", 1 << 48, 0, &mk).is_none());
        let good = encode_head("001010000000002", 7, 3, &mk).unwrap();
        for i in 0..SLOT_LEN {
            let mut bad = good;
            bad[i] ^= 0x01;
            assert!(decode_head(&bad, &mk).is_none(), "flipped byte {i} accepted");
        }
        assert!(decode_head(&WIPED, &mk).is_none());
        assert!(decode_head(&[0xFF; SLOT_LEN], &mk).is_none()); // erased RRAM
    }

    #[test]
    fn header_cannot_be_forged_without_the_sim_key() {
        let mk = mac_key(&K);
        let forged = encode_head("001010000000002", 0, 9, &mac_key(&[9u8; 16])).unwrap();
        assert!(decode_head(&forged, &mk).is_none());
        assert_ne!(mk, K, "the MAC key is derived, not Ki itself");
    }

    #[test]
    fn sequence_numbers_wrap() {
        assert!(newer(1, 0));
        assert!(newer(0, 65535));
        assert!(!newer(5, 5));
        assert!(!newer(3, 4));
    }

    #[test]
    fn only_a_full_consecutive_ring_counts() {
        // slots hold 9 10 11 12 5 6 7 8: the newest (12) is at index 3
        let ring: Vec<Option<Head>> = [9, 10, 11, 12, 5, 6, 7, 8].iter().map(|&s| head(s)).collect();
        assert_eq!(newest_of(&ring), Some(3));
        // wrapping sequence numbers
        let ring: Vec<Option<Head>> = [65534, 65535, 0, 1, 2, 3, 4, 5].iter().map(|&s| head(s)).collect();
        assert_eq!(newest_of(&ring), Some(7));
        // the newest slot zeroed (a rollback attempt): refused
        let mut ring: Vec<Option<Head>> = [9, 10, 11, 12, 5, 6, 7, 8].iter().map(|&s| head(s)).collect();
        ring[3] = None;
        assert_eq!(newest_of(&ring), None);
        // an older genuine header copied over a newer one: refused
        let ring: Vec<Option<Head>> = [9, 10, 3, 12, 5, 6, 7, 8].iter().map(|&s| head(s)).collect();
        assert_eq!(newest_of(&ring), None);
        // out of ring order: refused
        let ring: Vec<Option<Head>> = [10, 9, 11, 12, 5, 6, 7, 8].iter().map(|&s| head(s)).collect();
        assert_eq!(newest_of(&ring), None);
    }

    #[test]
    fn key_round_trip_and_limits() {
        let w = [0xA5u8; 24];
        assert_eq!(decode_key(&encode_key(&w).unwrap()), Some(&w[..]));
        assert!(encode_key(&[]).is_none());
        assert!(encode_key(&[0u8; 32]).is_none());
        assert!(decode_key(&WIPED).is_none());
        assert!(decode_key(&[0xFF; SLOT_LEN]).is_none());
    }
}
