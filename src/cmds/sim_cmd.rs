//! `sim` console command: the Open SIM. All logic is in the pure modules below
//! (host-tested in D:\Dabao\host-tests); this file only connects them to the shell
//! and to the SIM's own OLED screen.

mod keys;
mod milenage;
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
}

impl SimCmd {
    pub fn new() -> Self { SimCmd {
            usim: usim::Usim::new_test_set_1(),
            oled: None,
            oled_tried: false,
            last_screen: None,
            screen_drawn: false,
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

impl<'a> ShellCmdApi<'a> for SimCmd {
    cmd_api!(sim);

    fn process(&mut self, args: String, env: &mut CommonEnv) -> Result<Option<String>, xous::Error> {
        if args.trim() == "screen" {
            return Ok(Some(usim::screen_reply(self.last_screen.as_deref(), self.screen_drawn)));
        }
        let reply = if args.trim() == "provision" {
            // The key is born here, from the chip's hardware TRNG, and stays in RAM.
            // Only its fingerprint and a sealed copy (for the operator) are printed.
            let mut words = [0u32; 4];
            match env.trng.fill_buf(&mut words) {
                Ok(()) => {
                    let mut ki = [0u8; 16];
                    for (i, w) in words.iter().enumerate() {
                        ki[i * 4..i * 4 + 4].copy_from_slice(&w.to_le_bytes());
                    }
                    let line = self.usim.provision(&ki);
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
            self.usim.handle_command(&args)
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
