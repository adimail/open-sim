//! The Open SIM vault: its own Xous process, holding the SIM's key.
//!
//! Xous gives every process its own address space (enforced by the MMU), so the key,
//! Milenage and the TRNG output used to make a new key live only here. The shell
//! (src/main.rs) lends one page per `sim …` command and gets the one-line reply back;
//! it never sees the key. The vault accepts a single connection: the shell's.
//!
//! The SIM logic itself is in the pure, host-tested modules shared with the shell's tree.

#[path = "../../cmds/sim_cmd/aes_check.rs"]
mod aes_check;
#[path = "../../cmds/sim_cmd/keys.rs"]
mod keys;
#[path = "../../cmds/sim_cmd/milenage.rs"]
mod milenage;
#[path = "../../cmds/sim_cmd/persist.rs"]
mod persist;
#[path = "../../cmds/sim_cmd/screen.rs"]
#[allow(dead_code)] // usim.rs re-exports it; the vault never draws (the shell owns the OLED)
mod screen;
#[path = "../../cmds/sim_cmd/usim.rs"]
mod usim;
#[path = "../../cmds/sim_cmd/vault.rs"]
mod vault;
#[path = "../../cmds/sim_cmd/vault_api.rs"]
mod vault_api;

use bao1x_hal_service::trng::Trng;

/// The chip under the vault: hardware TRNG, and the keystore's app slots and key wrapping
/// (AES key wrap under a key derived from the chip's root secret).
struct Chip {
    trng: Trng,
    keystore: keystore::Keystore,
}

impl vault::Platform for Chip {
    fn random(&mut self, out: &mut [u32; 4]) -> bool {
        match self.trng.fill_buf(out) {
            Ok(()) => true,
            Err(e) => {
                log::error!("trng fill_buf failed: {:?}", e);
                false
            }
        }
    }

    fn read_slot(&mut self, index: usize) -> Option<[u8; persist::SLOT_LEN]> {
        self.keystore.read_app_key(index).ok()
    }

    fn write_slot(&mut self, index: usize, data: &[u8; persist::SLOT_LEN]) -> bool {
        self.keystore.write_app_key(index, data).is_ok()
    }

    fn wrap(&mut self, key: &[u8; 16]) -> Option<Vec<u8>> { self.keystore.wrap_key(key).ok() }

    fn unwrap(&mut self, wrapped: &[u8]) -> Option<[u8; 16]> {
        let mut v = self.keystore.unwrap_key(wrapped, 16).ok()?;
        let k: Option<[u8; 16]> = v.get(..16).and_then(|s| s.try_into().ok());
        for b in v.iter_mut() {
            unsafe { core::ptr::write_volatile(b, 0) };
        }
        k
    }

    fn pid(&self) -> u32 { xous::process::id() as u32 }
}

fn main() -> ! {
    log_server::init_wait().unwrap();
    log::set_max_level(log::LevelFilter::Info);
    log::info!("sim vault: my PID is {}", xous::process::id());

    let xns = xous_names::XousNames::new().unwrap();
    // Set up the TRNG and keystore BEFORE registering the name. If either hangs (e.g. no
    // keystore server in the kernel image), the shell never finds the vault and answers
    // `ERR no vault process` after 0.5 s, instead of blocking on a lend that is never
    // received and freezing the whole console until RESET.
    let chip = Chip {
        trng: Trng::new(&xns).expect("no TRNG"),
        keystore: keystore::Keystore::new_key(&xns, "opensim-ki"),
    };
    log::info!("sim vault: TRNG and keystore ready");
    // one connection only: the shell's. Nothing else can ever reach the key.
    let sid = xns.register_name(vault_api::SERVER_NAME, Some(1)).expect("can't register the vault");
    let mut vault = vault::Vault::new(chip);

    loop {
        let mut msg = match xous::receive_message(sid) {
            Ok(m) => m,
            Err(e) => {
                log::error!("sim vault: receive failed: {:?}", e);
                continue;
            }
        };
        if msg.body.id() != vault_api::OP_COMMAND {
            continue;
        }
        if let Some(mem) = msg.body.memory_message_mut() {
            let page = unsafe { mem.buf.as_slice_mut::<u8>() };
            let reply = match vault_api::get(page) {
                Some(args) => {
                    let args = args.to_string();
                    vault.handle(&args)
                }
                None => "ERR bad request".to_string(),
            };
            if !vault_api::put(page, &reply) {
                vault_api::put(page, "ERR reply too long");
            }
        }
        // dropping the envelope returns the page to the shell
    }
}
