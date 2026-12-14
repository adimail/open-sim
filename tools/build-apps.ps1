# Build the chip firmware on Windows: two Xous programs packed into one apps.uf2.
#   baochip    the shell (console, OLED, `sim` command forwarding)
#   sim-vault  the SIM itself, in its own process: the key never enters the shell
# Run from the repo root:  powershell -ExecutionPolicy Bypass -File tools\build-apps.ps1
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
$T = "riscv32imac-unknown-xous-elf"
cargo build --release --target $T -p baochip --features board-dabao --features bao1x --features utralib/bao1x
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
xous-app-uf2 --elf "target/$T/release/baochip" --elf "target/$T/release/sim-vault"
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
Get-Item apps.uf2
