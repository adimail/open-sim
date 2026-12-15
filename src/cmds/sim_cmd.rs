//! `sim` console command: the shell's side of the Open SIM.
//!
//! The SIM itself (its key, Milenage, new keys from the TRNG, the saved slots) runs in a
//! separate Xous process, the vault (src/bin/sim-vault). Each process has its own MMU-
//! enforced address space, so the key never exists in this one. This file only forwards
//! each `sim …` line to the vault, and shows the SIM's verdict on its own OLED.
//!
//! The OLED shows one still card per SIM event (display.rs), drawn here, once, when the SIM
//! answers. No thread and no animation: I2C traffic while the next command is arriving
//! garbles the USB console (both live in this process).

pub(crate) mod display;
mod screen;
mod vault_api;

use std::time::Duration;

use super::oled::Oled;
use crate::{CommonEnv, ShellCmdApi};

pub struct SimCmd {
    /// Connection to the vault process. The vault accepts only one: ours.
    vault: Option<xous::CID>,
    /// One page, lent to the vault for each command (arguments in, reply out).
    page: Option<xous::MemoryRange>,
    /// Opened once and reused: every `Oled::new()` opens a new I2C server
    /// connection that is never closed, and repeated opens froze the console.
    oled: Option<Oled>,
    oled_tried: bool,
    /// The cards and this session's timeline.
    ui: display::Ui,
    /// What the SIM last chose to show, and whether the panel acknowledged it (`sim screen`).
    last_screen: Option<String>,
    screen_drawn: bool,
}

impl SimCmd {
    pub fn new() -> Self {
        let mut s = SimCmd {
            vault: None,
            page: None,
            oled: None,
            oled_tried: false,
            ui: display::Ui::new(),
            last_screen: None,
            screen_drawn: false,
        };
        // Connect at start-up, so the shell takes the vault's single connection first.
        s.connect(Duration::from_secs(3));
        s
    }

    /// Draw the card for the SIM's message. True if the panel acknowledged every byte.
    fn show(&mut self, msg: &str) -> bool {
        if !self.oled_tried {
            self.oled_tried = true; // probe the bus only once per boot
            self.oled = Oled::new();
            if self.oled.is_none() {
                log::warn!("no OLED found at 0x3C/0x3D");
            }
        }
        let frame = self.ui.show(msg);
        if let Some(oled) = self.oled.as_mut() {
            oled.resync(); // the whole card each time (`say` may have drawn over the panel)
            if oled.draw(&frame) {
                return true;
            }
            log::warn!("OLED stopped responding");
        }
        false
    }

    /// Find the vault on the name server, retrying for up to `wait` (it starts in parallel).
    fn connect(&mut self, wait: Duration) -> bool {
        if self.vault.is_some() {
            return true;
        }
        let Ok(xns) = xous_names::XousNames::new() else { return false };
        let step = Duration::from_millis(100);
        let mut waited = Duration::ZERO;
        loop {
            if let Ok(cid) = xns.request_connection(vault_api::SERVER_NAME) {
                self.vault = Some(cid);
                log::info!("sim: connected to the vault");
                return true;
            }
            if waited >= wait {
                log::warn!("sim: no vault process (flash the apps.uf2 that contains sim-vault)");
                return false;
            }
            std::thread::sleep(step);
            waited += step;
        }
    }

    /// Send one `sim …` line to the vault and return its one-line reply.
    fn ask_vault(&mut self, args: &str) -> String {
        if !self.connect(Duration::from_millis(500)) {
            return "ERR no vault process".to_string();
        }
        if self.page.is_none() {
            match xous::map_memory(None, None, vault_api::PAGE, xous::MemoryFlags::R | xous::MemoryFlags::W) {
                Ok(p) => self.page = Some(p),
                Err(e) => {
                    log::error!("sim: no memory for the vault page: {:?}", e);
                    return "ERR no memory".to_string();
                }
            }
        }
        let cid = self.vault.unwrap();
        let mut page = self.page.unwrap();
        let buf = unsafe { page.as_slice_mut::<u8>() };
        if !vault_api::put(buf, args) {
            return "ERR command too long".to_string();
        }
        let msg = xous::Message::new_lend_mut(vault_api::OP_COMMAND, page, None, None);
        if let Err(e) = xous::send_message(cid, msg) {
            log::error!("sim: vault did not answer: {:?}", e);
            self.vault = None;
            return "ERR vault did not answer".to_string();
        }
        let buf = unsafe { page.as_slice::<u8>() };
        vault_api::get(buf).map(str::to_string).unwrap_or_else(|| "ERR bad reply from vault".to_string())
    }
}

impl<'a> ShellCmdApi<'a> for SimCmd {
    cmd_api!(sim);

    fn process(&mut self, args: String, _env: &mut CommonEnv) -> Result<Option<String>, xous::Error> {
        let args = args.trim();
        if args == "screen" {
            return Ok(Some(screen::screen_reply(self.last_screen.as_deref(), self.screen_drawn)));
        }
        let mut reply = self.ask_vault(args);
        if reply.starts_with("IMSI ") {
            // evidence for the station: the key lives in another process than this shell
            reply.push_str(&format!(" SHELL {}", xous::process::id()));
        }
        // The SIM shows its own verdict, so the Pi cannot fake it.
        // No screen attached: skip silently, the reply must stay exactly one line for the Pi.
        if let Some(msg) = screen::screen_message(args, &reply) {
            self.screen_drawn = self.show(&msg);
            self.last_screen = Some(msg);
        }
        Ok(Some(reply))
    }
}
