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
}

impl SimCmd {
    pub fn new() -> Self { SimCmd { usim: usim::Usim::new_test_set_1(), oled: None, oled_tried: false } }

    fn show(&mut self, msg: &str) {
        if !self.oled_tried {
            self.oled_tried = true; // probe the bus only once per boot
            self.oled = Oled::new();
            if self.oled.is_none() {
                log::warn!("no OLED found at 0x3C/0x3D");
            }
        }
        if let Some(oled) = self.oled.as_mut() {
            if !oled.show_text(msg) {
                log::warn!("OLED stopped responding");
            }
        }
    }
}

impl<'a> ShellCmdApi<'a> for SimCmd {
    cmd_api!(sim);

    fn process(&mut self, args: String, _env: &mut CommonEnv) -> Result<Option<String>, xous::Error> {
        let reply = self.usim.handle_command(&args);
        // The SIM shows its own verdict, so the Pi cannot fake it.
        // No screen attached: skip silently, the reply must stay exactly one line for the Pi.
        if let Some(msg) = usim::screen_message(&reply) {
            self.show(msg);
        }
        Ok(Some(reply))
    }
}
