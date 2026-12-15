//! Key lifecycle helpers: fingerprint and sealing of the SIM key (Ki).
//! Pure: no Xous/hardware deps, only the `aes` crate (hardware AES on the chip),
//! so it is unit-tested on the laptop.
//!
//! - **Fingerprint = key check value (KCV)**: the first 3 bytes of AES_K(0^16).
//!   It identifies a key without revealing any of its bits (banks and HSMs use the same trick).
//! - **Sealing**: a fresh Ki leaves the chip only encrypted with the operator's
//!   *transport key* (KT), the way SIM factories hand keys to operators in an encrypted
//!   "output file". Only the operator's authentication centre can unseal it.

use aes::Aes128;
use aes::cipher::{BlockEncrypt, KeyInit, generic_array::GenericArray};

/// DEMO transport key, shared by the SIM build and the demo network (`pi/network.py`).
/// It is public in this repo, so it protects nothing here; a real deployment would load
/// the operator's own KT into the chip's key store at personalisation.
pub const DEMO_TRANSPORT_KEY: [u8; 16] = [
    0x4f, 0x70, 0x65, 0x6e, 0x53, 0x49, 0x4d, 0x2d, 0x64, 0x65, 0x6d, 0x6f, 0x2d, 0x4b, 0x54, 0x31,
]; // ASCII "OpenSIM-demo-KT1"

fn aes(key: &[u8; 16], block: &[u8; 16]) -> [u8; 16] {
    let c = Aes128::new(GenericArray::from_slice(key));
    let mut b = GenericArray::clone_from_slice(block);
    c.encrypt_block(&mut b);
    let mut out = [0u8; 16];
    out.copy_from_slice(&b);
    out
}

/// One AES-128 block: for the admin challenge (vault.rs) and the saved header's MAC (persist.rs).
pub fn aes_block(key: &[u8; 16], block: &[u8; 16]) -> [u8; 16] { aes(key, block) }

/// The answer to an admin challenge, bound to the one command it unlocks:
/// CBC-MAC under the transport key over (challenge with the command's length folded into its
/// last byte) then the command, padded 80 00…. The length in the first block makes it prefix-free,
/// so one answer can't be stretched to another command. None if the command is over 255 bytes.
pub fn admin_answer(kt: &[u8; 16], challenge: &[u8; 16], command: &str) -> Option<[u8; 16]> {
    let cmd = command.as_bytes();
    if cmd.len() > 255 {
        return None;
    }
    let mut first = *challenge;
    first[15] ^= cmd.len() as u8;
    let mut x = aes(kt, &first);
    let mut padded = cmd.to_vec();
    padded.push(0x80);
    while padded.len() % 16 != 0 {
        padded.push(0);
    }
    for chunk in padded.chunks(16) {
        for i in 0..16 {
            x[i] ^= chunk[i];
        }
        x = aes(kt, &x);
    }
    Some(x)
}

/// Compare without stopping at the first difference.
pub fn ct_eq(a: &[u8], b: &[u8]) -> bool {
    a.len() == b.len() && a.iter().zip(b).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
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

/// Seal Ki for the operator: AES_KT(Ki) (one block, as in SIM output files).
pub fn seal(transport_key: &[u8; 16], ki: &[u8; 16]) -> [u8; 16] { aes(transport_key, ki) }

/// All bytes identical (e.g. all 00 / all ff) = broken TRNG: refuse to use it as a key.
pub fn looks_stuck(ki: &[u8; 16]) -> bool { ki.iter().all(|&b| b == ki[0]) }

#[cfg(test)]
mod tests {
    use super::*;

    const TEST_K: [u8; 16] = [
        0x46, 0x5b, 0x5c, 0xe8, 0xb1, 0x99, 0xb4, 0x9f, 0xaa, 0x5f, 0x0a, 0x2e, 0xe2, 0x38, 0xa6, 0xbc,
    ];

    #[test]
    fn transport_key_is_the_documented_ascii() {
        assert_eq!(&DEMO_TRANSPORT_KEY, b"OpenSIM-demo-KT1");
    }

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

    #[test]
    fn seal_is_aes_under_transport_key() {
        let sealed = seal(&DEMO_TRANSPORT_KEY, &TEST_K);
        assert_ne!(sealed, TEST_K);
        assert_eq!(sealed, aes(&DEMO_TRANSPORT_KEY, &TEST_K));
    }

    #[test]
    fn stuck_detection() {
        assert!(looks_stuck(&[0u8; 16]));
        assert!(looks_stuck(&[0xffu8; 16]));
        assert!(!looks_stuck(&TEST_K));
    }

    #[test]
    fn admin_answer_matches_the_station() {
        // the same vectors as pi/test_offline.py: chip and station must compute the same answer
        let n: [u8; 16] = core::array::from_fn(|i| i as u8);
        let hx = |a: [u8; 16]| a.iter().map(|b| format!("{b:02x}")).collect::<String>();
        let kt = DEMO_TRANSPORT_KEY;
        assert_eq!(hx(admin_answer(&kt, &n, "provision").unwrap()), "54ab421fc23727ca28dbf1d6d23c3020");
        assert_eq!(hx(admin_answer(&kt, &n, "imsi 001010000000002").unwrap()), "e22caa2ca9c8b6a80306c69991156103");
        assert_eq!(hx(admin_answer(&kt, &n, "test-key").unwrap()), "3477e4fde7588ff5d4835198adbe7f78");
        assert!(admin_answer(&kt, &n, &"x".repeat(256)).is_none());
    }
}
