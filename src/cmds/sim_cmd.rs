//! `sim` console command: the shell's side of the Open SIM.
//!
//! The SIM itself (its key, Milenage, new keys from the TRNG, the saved slots) runs in a
//! separate Xous process, the vault (src/bin/sim-vault). Each process has its own MMU-
//! enforced address space, so the key never exists in this one. This file only forwards
//! each `sim …` line to the vault, and shows the SIM's verdict on its own OLED.
//!
//! The OLED has its own thread (display.rs draws the pictures): the stag at power-up, a card
//! for each thing the SIM does, and the SIM's own facts in turn when nothing is happening.

pub(crate) mod display;
mod screen;
mod vault_api;

use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use super::oled::Oled;
use crate::{CommonEnv, ShellCmdApi};

pub struct SimCmd {
    /// Connection to the vault process. The vault accepts only one: ours.
    vault: Option<xous::CID>,
    /// One page, lent to the vault for each command (arguments in, reply out).
    page: Option<xous::MemoryRange>,
    /// The OLED and what it shows, shared with the screen thread.
    panel: Arc<Mutex<Panel>>,
    /// The screen's clock starts here.
    start: Instant,
    /// What the SIM last chose to show, and whether the panel acknowledged it (`sim screen`).
    last_screen: Option<String>,
    screen_drawn: bool,
}

/// The OLED and the pictures for it.
struct Panel {
    /// Opened once and reused: every `Oled::new()` opens a new I2C server
    /// connection that is never closed, and repeated opens froze the console.
    oled: Option<Oled>,
    ui: display::Ui,
    /// The picture the panel last acknowledged.
    shown: Option<display::Frame>,
}

/// How often the screen thread looks for a new picture. A still picture sends nothing.
const TICK: Duration = Duration::from_millis(50);

fn lock(p: &Mutex<Panel>) -> MutexGuard<'_, Panel> { p.lock().unwrap_or_else(|e| e.into_inner()) }

fn ms(start: Instant) -> u64 { start.elapsed().as_millis() as u64 }

/// The screen thread: finds the OLED, plays the power-up, then keeps the picture current.
fn screen_thread(panel: Arc<Mutex<Panel>>, start: Instant) {
    // The I2C service starts alongside the shell: wait for it (Oled::new would panic without it).
    let Ok(xns) = xous_names::XousNames::new() else { return };
    let mut tries = 0;
    while xns.request_connection(bao1x_api::SERVER_NAME_BAO1X_I2C).is_err() {
        tries += 1;
        if tries > 100 {
            log::warn!("sim: no I2C service, so no OLED");
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let Some(oled) = Oled::new() else {
        log::warn!("no OLED found at 0x3C/0x3D");
        return;
    };
    {
        let mut p = lock(&panel);
        p.oled = Some(oled);
        p.ui.power_up(ms(start));
    }
    let (mut fails, mut still) = (0u32, 0u32);
    loop {
        std::thread::sleep(TICK);
        let mut p = lock(&panel);
        let frame = p.ui.frame(ms(start));
        if p.shown.as_ref() == Some(&frame) {
            // once every ~10 s of a still picture, send it all again (`say` may have drawn over it)
            still += 1;
            if still >= 200 {
                still = 0;
                p.shown = None;
                if let Some(o) = p.oled.as_mut() {
                    o.resync();
                }
            }
            continue;
        }
        still = 0;
        if p.oled.as_mut().map_or(false, |o| o.draw(&frame)) {
            p.shown = Some(frame);
            fails = 0;
        } else {
            p.shown = None;
            drop(p);
            if fails == 0 {
                log::warn!("OLED stopped responding");
            }
            fails += 1;
            std::thread::sleep(Duration::from_millis(250 * fails.min(20) as u64)); // back off
        }
    }
}

impl SimCmd {
    pub fn new() -> Self {
        let start = Instant::now();
        let panel = Arc::new(Mutex::new(Panel { oled: None, ui: display::Ui::new(0), shown: None }));
        let mut s =
            SimCmd { vault: None, page: None, panel: panel.clone(), start, last_screen: None, screen_drawn: false };
        // Connect at start-up, so the shell takes the vault's single connection first.
        if s.connect(Duration::from_secs(3)) {
            // what the SIM says about itself, for the screen's idle pages (read-only)
            let info = s.ask_vault("info");
            if info.starts_with("IMSI ") {
                let info = format!("{} SHELL {}", info, xous::process::id());
                lock(&s.panel).ui.command("info", &info, None, ms(start));
            }
        }
        std::thread::spawn(move || screen_thread(panel, start));
        s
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
        let msg = screen::screen_message(args, &reply);
        let now = ms(self.start);
        let mut p = lock(&self.panel);
        p.ui.command(args, &reply, msg.as_deref(), now);
        if let Some(msg) = msg {
            // draw the card now, so `sim screen` says whether the panel really took it
            let frame = p.ui.frame(now);
            let drawn = p.oled.as_mut().map_or(false, |o| o.draw(&frame));
            p.shown = if drawn { Some(frame) } else { None };
            self.screen_drawn = drawn;
            self.last_screen = Some(msg);
        }
        drop(p);
        Ok(Some(reply))
    }
}
