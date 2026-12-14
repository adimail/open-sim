#!/usr/bin/env bash
# Build the chip firmware: two Xous programs packed into one apps.uf2.
#   baochip    the shell (console, OLED, `sim` command forwarding)
#   sim-vault  the SIM itself, in its own process: the key never enters the shell
# Run from the repo root. Copy the resulting apps.uf2 to the BAOCHIP drive.
set -euo pipefail
cd "$(dirname "$0")/.."
T=riscv32imac-unknown-xous-elf
cargo build --release --target $T -p baochip --features board-dabao --features bao1x --features utralib/bao1x "$@"
xous-app-uf2 --elf target/$T/release/baochip --elf target/$T/release/sim-vault
ls -l apps.uf2
