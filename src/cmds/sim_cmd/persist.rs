//! What the SIM keeps through power-off. Pure (no Xous): host-tested in `host-tests`.
//!
//! Two 32-byte application slots in the keystore's on-chip RRAM (the range the Xous
//! keystore reserves for apps; the dabao console uses relative indices 0..123 for BIO
//! programs, so we sit well clear of it):
//!
//! | slot  | contents                                                                |
//! |-------|-------------------------------------------------------------------------|
//! | HEAD  | "OSIM", version, IMSI (15 ASCII digits), SQN (48-bit), CRC-32           |
//! | KEY   | length, then Ki **wrapped** by the keystore (AES-256 key wrap under a   |
//! |       | key derived from the chip's root secret), zero padded                   |
//!
//! The plain key is never written: a copy of the RRAM is useless without this chip.
//! The SQN is kept too, or a power cycle would make old challenges acceptable again.

pub const HEAD_SLOT: usize = 1000;
pub const KEY_SLOT: usize = 1001;
pub const SLOT_LEN: usize = 32;
/// What a wiped slot holds.
pub const WIPED: [u8; SLOT_LEN] = [0u8; SLOT_LEN];

const MAGIC: &[u8; 4] = b"OSIM";
const VERSION: u8 = 1;

#[derive(Debug, PartialEq)]
pub struct Head {
    pub imsi: String,
    pub sqn: u64,
}

/// HEAD slot: MAGIC(4) VERSION(1) IMSI(15) SQN(6, big-endian) reserved(2) CRC-32(4) = 32 bytes.
pub fn encode_head(imsi: &str, sqn: u64) -> Option<[u8; SLOT_LEN]> {
    if imsi.len() != 15 || !imsi.bytes().all(|b| b.is_ascii_digit()) || sqn >= 1 << 48 {
        return None;
    }
    let mut b = [0u8; SLOT_LEN];
    b[0..4].copy_from_slice(MAGIC);
    b[4] = VERSION;
    b[5..20].copy_from_slice(imsi.as_bytes());
    b[20..26].copy_from_slice(&sqn.to_be_bytes()[2..8]);
    let crc = crc32(&b[..28]);
    b[28..32].copy_from_slice(&crc.to_be_bytes());
    Some(b)
}

pub fn decode_head(b: &[u8; SLOT_LEN]) -> Option<Head> {
    if &b[0..4] != MAGIC || b[4] != VERSION {
        return None;
    }
    if crc32(&b[..28]).to_be_bytes() != b[28..32] {
        return None;
    }
    let imsi = core::str::from_utf8(&b[5..20]).ok()?;
    if !imsi.bytes().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let mut sqn = [0u8; 8];
    sqn[2..8].copy_from_slice(&b[20..26]);
    Some(Head { imsi: imsi.to_string(), sqn: u64::from_be_bytes(sqn) })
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

/// CRC-32 (IEEE 802.3), bitwise: small, and only run on 28 bytes.
fn crc32(data: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &byte in data {
        crc ^= byte as u32;
        for _ in 0..8 {
            crc = if crc & 1 != 0 { (crc >> 1) ^ 0xEDB8_8320 } else { crc >> 1 };
        }
    }
    !crc
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crc_matches_the_standard_check_value() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
    }

    #[test]
    fn head_round_trip() {
        let b = encode_head("001010000000002", 0x0000_1234_5678).unwrap();
        assert_eq!(decode_head(&b), Some(Head { imsi: "001010000000002".into(), sqn: 0x1234_5678 }));
        assert_eq!(decode_head(&encode_head("001010000000002", (1 << 48) - 1).unwrap()).unwrap().sqn, (1 << 48) - 1);
    }

    #[test]
    fn head_rejects_bad_input_and_damage() {
        assert!(encode_head("00101", 0).is_none());
        assert!(encode_head("00101000000000x", 0).is_none());
        assert!(encode_head("001010000000002", 1 << 48).is_none());
        let good = encode_head("001010000000002", 7).unwrap();
        for i in 0..SLOT_LEN {
            let mut bad = good;
            bad[i] ^= 0x01;
            assert!(decode_head(&bad).is_none(), "flipped byte {i} accepted");
        }
        assert!(decode_head(&WIPED).is_none());
        assert!(decode_head(&[0xFF; SLOT_LEN]).is_none()); // erased RRAM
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
