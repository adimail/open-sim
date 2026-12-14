//! `sim` console command: the Open SIM. All logic is in the pure modules below
//! (host-tested in D:\Dabao\host-tests); this file only connects them to the shell
//! and to the SIM's own OLED screen.

mod keys;
mod milenage;
mod persist;
mod usim;

use super::oled::Oled;
use crate::{CommonEnv, ShellCmdApi};

pub struct SimCmd {
    usim: usim::Usim,
    /// Opened once and reused: every `Oled::new()` opens a new I2C server
    /// connection that is never closed, and repeated opens froze the console.
    oled: Option<Oled>,
    oled_tried: bool,
    /// What the SIM last chose to show, and whether the panel acknowledged it (`sim screen`).
    last_screen: Option<String>,
    screen_drawn: bool,
    /// The keystore: app slots in on-chip RRAM, and wrapping under the chip's root secret.
    /// Connected on the first command (not at shell start-up), then reused.
    #[cfg(feature = "board-dabao")]
    store: Option<keystore::Keystore>,
    loaded: bool,
    /// Whether the current chip-made key is saved and will survive power-off.
    saved: bool,
}

impl SimCmd {
    pub fn new() -> Self { SimCmd {
            usim: usim::Usim::new_test_set_1(),
            oled: None,
            oled_tried: false,
            last_screen: None,
            screen_drawn: false,
            #[cfg(feature = "board-dabao")]
            store: None,
            loaded: false,
            saved: false,
        } }

    /// Draw on the OLED. True if the panel acknowledged every byte.
    fn show(&mut self, msg: &str) -> bool {
        if !self.oled_tried {
            self.oled_tried = true; // probe the bus only once per boot
            self.oled = Oled::new();
            if self.oled.is_none() {
                log::warn!("no OLED found at 0x3C/0x3D");
            }
        }
        if let Some(oled) = self.oled.as_mut() {
            if oled.show_text(msg) {
                return true;
            }
            log::warn!("OLED stopped responding");
        }
        false
    }
}

/// Power-off survival: the SIM's key, IMSI and replay counter in two keystore app slots.
/// The slot format is in `persist.rs`; the key is only ever stored wrapped by the chip.
#[cfg(feature = "board-dabao")]
impl SimCmd {
    fn store(&mut self) -> &keystore::Keystore {
        self.store.get_or_insert_with(|| {
            let xns = xous_names::XousNames::new().unwrap();
            keystore::Keystore::new_key(&xns, "opensim-ki")
        })
    }

    /// Once, on the first command after boot: bring back a saved SIM, if there is one.
    fn load(&mut self) {
        if self.loaded {
            return;
        }
        self.loaded = true;
        let (head, key) = {
            let ks = self.store();
            (ks.read_app_key(persist::HEAD_SLOT), ks.read_app_key(persist::KEY_SLOT))
        };
        let (Ok(head), Ok(key)) = (head, key) else { return };
        let (Some(head), Some(wrapped)) = (persist::decode_head(&head), persist::decode_key(&key)) else { return };
        match self.store().unwrap_key(wrapped, 16) {
            Ok(mut ki) if ki.len() == 16 => {
                let k: [u8; 16] = ki[..].try_into().unwrap();
                if let Some(u) = usim::Usim::restore(&k, &head.imsi, head.sqn) {
                    self.usim = u;
                    self.saved = true;
                    log::info!("sim: restored saved SIM {}", head.imsi);
                }
                for b in ki.iter_mut() {
                    unsafe { core::ptr::write_volatile(b, 0) };
                }
            }
            _ => log::warn!("sim: saved key did not unwrap on this chip; staying on the test key"),
        }
    }

    /// Save a newly made key (wrapped) and the SIM's identity. False if anything failed.
    fn save_key(&mut self, ki: &[u8; 16]) -> bool {
        let Ok(wrapped) = self.store().wrap_key(ki) else { return false };
        let Some(slot) = persist::encode_key(&wrapped) else { return false };
        self.store().write_app_key(persist::KEY_SLOT, &slot).is_ok() && self.save_head()
    }

    fn save_head(&mut self) -> bool {
        let Some(head) = persist::encode_head(self.usim.imsi(), self.usim.sqn_ms()) else { return false };
        self.store().write_app_key(persist::HEAD_SLOT, &head).is_ok()
    }

    /// Retire: wipe the header first, so a half-done wipe can never bring the key back.
    fn wipe(&mut self) {
        let a = self.store().write_app_key(persist::HEAD_SLOT, &persist::WIPED);
        let b = self.store().write_app_key(persist::KEY_SLOT, &persist::WIPED);
        if a.is_err() || b.is_err() {
            log::warn!("sim: wiping saved slots failed");
        }
    }
}

#[cfg(not(feature = "board-dabao"))]
impl SimCmd {
    fn load(&mut self) { self.loaded = true; }
    fn save_key(&mut self, _ki: &[u8; 16]) -> bool { false }
    fn save_head(&mut self) -> bool { false }
    fn wipe(&mut self) {}
}

impl<'a> ShellCmdApi<'a> for SimCmd {
    cmd_api!(sim);

    fn process(&mut self, args: String, env: &mut CommonEnv) -> Result<Option<String>, xous::Error> {
        if args.trim() == "screen" {
            return Ok(Some(usim::screen_reply(self.last_screen.as_deref(), self.screen_drawn)));
        }
        self.load();
        let before = (self.usim.imsi().to_string(), self.usim.sqn_ms());
        let reply = if args.trim() == "provision" {
            // The key is born here, from the chip's hardware TRNG. It is saved only wrapped by the chip.
            // Only its fingerprint and a sealed copy (for the operator) are printed.
            let mut words = [0u32; 4];
            match env.trng.fill_buf(&mut words) {
                Ok(()) => {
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
                    for b in ki.iter_mut() {
                        unsafe { core::ptr::write_volatile(b, 0) };
                    }
                    for w in words.iter_mut() {
                        unsafe { core::ptr::write_volatile(w, 0) };
                    }
                    line
                }
                Err(e) => {
                    log::error!("trng fill_buf failed: {:?}", e);
                    "ERR trng".to_string()
                }
            }
        } else {
            let mut reply = self.usim.handle_command(&args);
            if args.trim() == "test-key" {
                self.wipe();
                self.saved = false;
            } else if self.saved && (self.usim.imsi(), self.usim.sqn_ms()) != (before.0.as_str(), before.1) {
                // new IMSI, or an accepted login moved the replay counter: keep the copy current
                self.saved = self.save_head();
            }
            if reply.starts_with("IMSI ") {
                reply.push_str(if self.saved { " SAVED yes" } else { " SAVED no" });
            }
            reply
        };
        // The SIM shows its own verdict, so the Pi cannot fake it.
        // No screen attached: skip silently, the reply must stay exactly one line for the Pi.
        if let Some(msg) = usim::screen_message(&args, &reply) {
            self.screen_drawn = self.show(&msg);
            self.last_screen = Some(msg);
        }
        Ok(Some(reply))
    }
}
