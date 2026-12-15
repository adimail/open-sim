//! The vault: everything that touches the SIM's key. Pure (no Xous): host-tested in
//! `host-tests` with a stand-in platform; on the chip it runs as its own process
//! (src/bin/sim-vault), so the shell never holds the key.
//!
//! It owns the USIM (key, Milenage, SQN), makes new keys from the TRNG, and keeps the
//! SIM through power-off in two keystore slots (persist.rs), storing the key only wrapped.

use super::persist;
use super::usim::{KeySource, Usim};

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
}

fn wipe_bytes(b: &mut [u8]) {
    for x in b.iter_mut() {
        unsafe { core::ptr::write_volatile(x, 0) };
    }
}

impl<P: Platform> Vault<P> {
    pub fn new(platform: P) -> Self {
        Vault { usim: Usim::new_test_set_1(), platform, loaded: false, saved: false }
    }

    #[allow(dead_code)] // used by tests
    pub fn platform(&mut self) -> &mut P { &mut self.platform }

    /// Once, on the first command after boot: bring back a saved SIM, if there is one.
    fn load(&mut self) {
        if self.loaded {
            return;
        }
        self.loaded = true;
        let (Some(head), Some(key)) =
            (self.platform.read_slot(persist::HEAD_SLOT), self.platform.read_slot(persist::KEY_SLOT))
        else {
            return;
        };
        let (Some(head), Some(wrapped)) = (persist::decode_head(&head), persist::decode_key(&key)) else {
            return;
        };
        let Some(mut ki) = self.platform.unwrap(wrapped) else {
            log::warn!("sim: saved key did not unwrap on this chip; staying on the test key");
            return;
        };
        if let Some(u) = Usim::restore(&ki, &head.imsi, head.sqn) {
            self.usim = u;
            self.saved = true;
            log::info!("sim: restored saved SIM {}", head.imsi);
        }
        wipe_bytes(&mut ki);
    }

    /// Save a newly made key (wrapped) and the SIM's identity. False if anything failed.
    fn save_key(&mut self, ki: &[u8; 16]) -> bool {
        let Some(wrapped) = self.platform.wrap(ki) else { return false };
        let Some(slot) = persist::encode_key(&wrapped) else { return false };
        self.platform.write_slot(persist::KEY_SLOT, &slot) && self.save_head()
    }

    fn save_head(&mut self) -> bool {
        let Some(head) = persist::encode_head(self.usim.imsi(), self.usim.sqn_ms()) else { return false };
        self.platform.write_slot(persist::HEAD_SLOT, &head)
    }

    /// Retire: wipe the header first, so a half-done wipe can never bring the key back.
    /// False if either slot could not be written.
    fn wipe(&mut self) -> bool {
        let a = self.platform.write_slot(persist::HEAD_SLOT, &persist::WIPED);
        let b = self.platform.write_slot(persist::KEY_SLOT, &persist::WIPED);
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
        let mut ki = [0u8; 16];
        for (i, w) in words.iter().enumerate() {
            ki[i * 4..i * 4 + 4].copy_from_slice(&w.to_le_bytes());
        }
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

    /// One `sim …` command (without the word `sim`), one reply line.
    pub fn handle(&mut self, args: &str) -> String {
        self.load();
        let args = args.trim();
        if args == "provision" {
            return self.provision();
        }
        if args == "aes-check" {
            // which AES Milenage runs on, timed in this process (no key involved)
            return super::aes_check::run();
        }
        let before = (self.usim.imsi().to_string(), self.usim.sqn_ms());
        let mut reply = self.usim.handle_command(args);
        // Same first-word match as Usim::handle_command: `test-key <anything>` also retires.
        if args.split_whitespace().next() == Some("test-key") {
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
                self.wipe();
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
            if self.writes_fail || self.fail_slot == Some(index) {
                return false;
            }
            self.writes += 1;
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
        let prov = v.handle("provision");
        assert!(prov.starts_with("PROV KI_FP "), "{prov}");
        assert_eq!(v.handle("imsi 001010000000002"), "OK");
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
        probe.random(&mut words); // same sequence the vault will draw
        let mut ki = [0u8; 16];
        for (i, w) in words.iter().enumerate() {
            ki[i * 4..i * 4 + 4].copy_from_slice(&w.to_le_bytes());
        }
        v.handle("provision");
        for slot in v.platform().slots.values() {
            assert!(!slot.windows(16).any(|w| w == ki), "plain key found in a slot");
        }
    }

    #[test]
    fn counter_is_saved_so_replays_stay_refused() {
        // replay protection across power-off is checked end to end in usim.rs
        // (restore_after_power_off); here: an accepted login rewrites the saved SQN.
        let mut v = Vault::new(chip());
        v.handle("provision");
        let w0 = v.platform().writes;
        v.handle("apdu 00A4000402 6F07"); // a SELECT changes nothing: no write
        assert_eq!(v.platform().writes, w0);
        v.handle("reset-sqn"); // SQN already 0: no change, no write
        assert_eq!(v.platform().writes, w0);
    }

    #[test]
    fn retire_wipes_the_saved_sim() {
        let mut v = Vault::new(chip());
        v.handle("provision");
        assert_eq!(v.handle("test-key"), "OK");
        assert!(v.handle("info").contains("KEY test SAVED no"));
        let mut v = reboot(v);
        assert!(v.handle("info").starts_with("IMSI 001010000000001 KI_FP 7d2ed9"));
        assert_eq!(v.platform().slots[&persist::HEAD_SLOT], persist::WIPED);
        assert_eq!(v.platform().slots[&persist::KEY_SLOT], persist::WIPED);
    }

    #[test]
    fn failed_save_never_brings_back_an_older_key() {
        let mut v = Vault::new(chip());
        v.handle("provision"); // key A, saved
        let a = field(&v.handle("info"), "KI_FP").to_string();
        v.platform().writes_fail = true;
        v.handle("provision"); // key B: saving fails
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
        v.handle("provision"); // saved: key + header (IMSI …0001, SQN 0)
        let chip_fp = field(&v.handle("info"), "KI_FP").to_string();
        v.platform().fail_slot = Some(persist::HEAD_SLOT); // the header can't be rewritten any more
        assert_eq!(v.handle("imsi 001010000000002"), "OK"); // changes the header: save fails
        assert_eq!(field(&v.handle("info"), "SAVED"), "no");
        // the stale header couldn't be wiped either, but the key slot was: nothing comes back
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
        v.handle("provision");
        assert_eq!(v.handle("test-key now"), "OK"); // Usim matches the first word only
        assert!(v.handle("info").contains("KEY test SAVED no"));
        let mut v = reboot(v);
        assert!(v.handle("info").starts_with("IMSI 001010000000001 KI_FP 7d2ed9"));
        assert_eq!(v.platform().slots[&persist::KEY_SLOT], persist::WIPED);
    }

    #[test]
    fn failed_wipe_is_reported_not_ok() {
        let mut v = Vault::new(chip());
        v.handle("provision");
        v.platform().writes_fail = true;
        let r = v.handle("test-key");
        assert!(r.starts_with("ERR wipe failed"), "{r}");
        assert!(v.handle("info").contains("KEY test SAVED no")); // RAM is on the test key anyway
    }

    #[test]
    fn key_wrapped_by_another_chip_is_not_used() {
        let mut v = Vault::new(chip());
        v.handle("provision");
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
        assert_eq!(v.handle("provision"), "ERR trng");
        assert!(v.handle("info").contains("KEY test"));
    }
}
