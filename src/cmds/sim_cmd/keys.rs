//! Key fingerprint for the SIM key (Ki).
//! Pure: no Xous/hardware deps, only the `aes` crate (hardware AES on the chip),
//! so it is unit-tested on the laptop.
//!
//! - **Fingerprint = key check value (KCV)**: the first 3 bytes of AES_K(0^16).
//!   It identifies a key without revealing any of its bits (banks and HSMs use the same trick).

use aes::Aes128;
use aes::cipher::{BlockEncrypt, KeyInit, generic_array::GenericArray};

fn aes(key: &[u8; 16], block: &[u8; 16]) -> [u8; 16] {
    let c = Aes128::new(GenericArray::from_slice(key));
    let mut b = GenericArray::clone_from_slice(block);
    c.encrypt_block(&mut b);
    let mut out = [0u8; 16];
    out.copy_from_slice(&b);
    out
}

/// Key check value: first 3 bytes of AES_K(000…0).
pub fn kcv(key: &[u8; 16]) -> [u8; 3] {
    let e = aes(key, &[0u8; 16]);
    [e[0], e[1], e[2]]
}

/// Fingerprint shown everywhere: the KCV as 6 lowercase hex characters.
pub fn fingerprint(key: &[u8; 16]) -> String {
    let k = kcv(key);
    format!("{:02x}{:02x}{:02x}", k[0], k[1], k[2])
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_K: [u8; 16] = [
        0x46, 0x5b, 0x5c, 0xe8, 0xb1, 0x99, 0xb4, 0x9f, 0xaa, 0x5f, 0x0a, 0x2e, 0xe2, 0x38, 0xa6, 0xbc,
    ];

    #[test]
    fn fingerprint_is_kcv_and_reveals_no_key_bytes() {
        let fp = fingerprint(&TEST_K);
        assert_eq!(fp.len(), 6);
        assert!(!"465b5ce8b199b49faa5f0a2ee238a6bc".contains(&fp));
        // FIPS-197 / NIST AES-128 known answer: key 000102…0f, plaintext 00112233…ff
        let k: [u8; 16] = core::array::from_fn(|i| i as u8);
        let p: [u8; 16] = core::array::from_fn(|i| (i as u8) * 0x11);
        assert_eq!(
            aes(&k, &p),
            [0x69, 0xc4, 0xe0, 0xd8, 0x6a, 0x7b, 0x04, 0x30, 0xd8, 0xcd, 0xb7, 0x80, 0x70, 0xb4, 0xc5, 0x5a]
        );
    }

}
