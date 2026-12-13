//! Pure helpers for `trng key` and `trng toy`. No Xous/hardware deps: unit-testable on the host.
pub const KI_LEN: usize = 16;
const HEX: &[u8; 16] = b"0123456789abcdef";

pub fn words_to_ki(words: &[u32; 4]) -> [u8; KI_LEN] {
    let mut ki = [0u8; KI_LEN];
    for (i, w) in words.iter().enumerate() {
        ki[i * 4..i * 4 + 4].copy_from_slice(&w.to_le_bytes());
    }
    ki
}

pub fn to_hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push(HEX[(b >> 4) as usize] as char);
        s.push(HEX[(b & 0x0f) as usize] as char);
    }
    s
}

pub fn fingerprint(hex: &str) -> String {
    if hex.len() <= 8 { return hex.to_string(); }
    format!("{}…{}", &hex[..4], &hex[hex.len() - 4..])
}

pub fn ki_line(ki: &[u8; KI_LEN]) -> String {
    let hex = to_hex(ki);
    format!("Ki (demo only): {}   fingerprint: {}", hex, fingerprint(&hex))
}

/// All bytes identical (e.g. all 00 / all ff) = broken TRNG.
pub fn looks_stuck(ki: &[u8; KI_LEN]) -> bool { ki.iter().all(|&b| b == ki[0]) }

/// Teaching toy only, NOT crypto: answer = (challenge * 9 + 1000) % 10000.
pub const TOY_KEY: u64 = 9;
pub fn toy_answer(challenge: u64) -> u64 { (challenge.wrapping_mul(TOY_KEY) + 1000) % 10000 }

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn hex_keeps_leading_zeros() { assert_eq!(to_hex(&[0x00, 0x0f, 0xa5, 0xff]), "000fa5ff"); }
    #[test] fn words_are_little_endian() {
        let ki = words_to_ki(&[0x0302_0100, 0x0706_0504, 0x0b0a_0908, 0x0f0e_0d0c]);
        assert_eq!(to_hex(&ki), "000102030405060708090a0b0c0d0e0f");
        assert_eq!(fingerprint(&to_hex(&ki)), "0001…0e0f");
    }
    #[test] fn stuck_detection() { assert!(looks_stuck(&[0u8; 16])); let mut k = [0u8; 16]; k[5] = 1; assert!(!looks_stuck(&k)); }
    #[test] fn toy_values() { assert_eq!(toy_answer(1234), 2106); assert_eq!(toy_answer(0), 1000); assert_eq!(toy_answer(9999), 991); }
}
