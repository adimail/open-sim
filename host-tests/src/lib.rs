//! Host tests: compiles the app's pure modules straight from its source tree,
//! so there is only one copy of the code. Run: `cargo test` inside host-tests/.

#[path = "../../src/cmds/trng_cmd/simkey.rs"]
pub mod simkey;

#[path = "../../src/cmds/sim_cmd/aes_check.rs"]
pub mod aes_check;

#[path = "../../src/cmds/sim_cmd/keys.rs"]
pub mod keys;

#[path = "../../src/cmds/sim_cmd/milenage.rs"]
pub mod milenage;

#[path = "../../src/cmds/sim_cmd/persist.rs"]
pub mod persist;

#[path = "../../src/cmds/sim_cmd/screen.rs"]
pub mod screen;

#[path = "../../src/cmds/sim_cmd/vault_api.rs"]
pub mod vault_api;

#[path = "../../src/cmds/sim_cmd/usim.rs"]
pub mod usim;

#[path = "../../src/cmds/sim_cmd/vault.rs"]
pub mod vault;

#[path = "../../src/cmds/sim_cmd/display.rs"]
pub mod display;
