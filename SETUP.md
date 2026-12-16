# Setup

From a bare laptop to the Open SIM bench running on a Dabao. Each step ends with a check; don't move on until it passes. Plan on an hour or two the first time, mostly downloads.

**You need:** a Dabao board, a USB-C data cable, an SSD1306 128x64 I2C OLED with 4 jumper wires, and a Raspberry Pi 4B (optional: a laptop can play the Pi's part).

> **Board safety.** Pins are 3.3 V only. Never unplug the board while a file is copying to it. In the bootloader console, use only `boot`; never run `lockdown`, `ifr`, `boardtype` or `altboot`, and never update boot1.

## 1. Laptop tools

**macOS:** install Rust from https://rustup.rs, run `xcode-select --install`, then install VS Code with the **Baochip** extension.

**Windows:**
1. Rust from https://rustup.rs (defaults are fine).
2. [Microsoft C++ Build Tools](https://aka.ms/vs/17/release/vs_BuildTools.exe) with "Desktop development with C++". Click **Yes** on the admin prompt or the install cancels.
3. Smart App Control must be **off** (Windows Security, App & browser control), or every build fails with `os error 4551`. It can't be turned back on without resetting Windows, so decide first.
4. VS Code with the **Baochip** extension. Restart VS Code after installing Rust.

Then, on both:

```
rustup target add riscv32imac-unknown-none-elf
cargo install xous-tools --version 0.1.2 --locked
```

**Check:** the second command ends with `Installed package xous-tools`.

## 2. Wire the OLED (board unplugged)

| OLED | Dabao |
|---|---|
| VCC | 3.3 V |
| GND | GND |
| SCL | PB11 |
| SDA | PB12 |

On the Dabao, **PROG** is the button nearest the USB connector and **RESET** is the farthest.

## 3. Build and flash

```
git clone https://github.com/adimail/open-sim && cd open-sim
bash tools/build-apps.sh        # Windows: powershell -ExecutionPolicy Bypass -File tools\build-apps.ps1
```

This builds the shell and the `sim-vault` process into one `apps.uf2`. The first build downloads the Xous toolchain and takes 10+ minutes. Build with this script, not the Baochip sidebar's Build button, which leaves out the vault (every `sim` command then answers `ERR no vault process`).

If the toolchain download fails ("aborted"), get `riscv32imac-unknown-xous_<your rustc version>.zip` from https://github.com/betrusted-io/rust/releases and copy its `lib/rustlib/riscv32imac-unknown-xous-elf` folder into `$(rustc --print sysroot)/lib/rustlib/`.

**Flash:** hold PROG while plugging the board in (or press RESET). A drive called `BAOCHIP` appears; it looks empty, which is normal.
- First time on a board: copy `loader.uf2`, then `xous.uf2`, from https://ci.betrusted.io/latest-ci/baochip/dabao/ (they must match xous-core `19bdc467` in `Cargo.toml`).
- Then copy `apps.uf2`.

Start the app by typing `boot` once in a serial monitor on the bootloader port (or press PROG once). A new serial port appears: that's the run-mode port.

**Check** (serial monitor on the run-mode port):

| Type | Expect |
|---|---|
| `sim info` | `IMSI 001010000000001 KI_FP 7d2ed9 … KEY test … VAULT … SHELL …` |
| `sim apdu 00A4000402 6F07` | `R 9000` |
| `say hello` | `hello` on the OLED |

Laptop tests without a board: `cd host-tests && cargo test`.

## 4. Run the bench

The bench is in `pi/` and uses Python 3.11+ with [uv](https://docs.astral.sh/uv/).

**On a laptop**, with the Dabao plugged in and the app running:

```
cd pi && uv sync
uv run python login.py --port <run-mode port> all
uv run python dashboard.py --port <run-mode port>
```

The port is `COM8`-style on Windows and `/dev/cu.usbmodem…` on Mac. Open http://127.0.0.1:5000.

**On a Raspberry Pi:** copy `pi/` to the Pi (e.g. `rsync -a pi/ <user>@<pi-ip>:open-sim-pi/`), plug the Dabao into a black USB 2.0 port, then on the Pi:

```
cd ~/open-sim-pi && python3 -m venv --system-site-packages .venv && .venv/bin/pip install flask pyserial cryptography
bash run_dashboard.sh
```

It boots the Dabao by itself and prints the address (`http://<pi-ip>:5000`).

**Check:** `login.py all` ends with `5/5 as expected`. On the web page, open Setup, then Issue a SIM: Detect, Issue key, Register, Verify. The acceptance test should show PASSED 4/4, with the verdicts on the OLED.

`dashboard.py --fake` runs against a simulated SIM for page work without a board; the page then shows a "Simulated SIM" badge.

## 5. Troubleshooting

| Symptom | Fix |
|---|---|
| `os error 4551` when building | Smart App Control is on (step 1) |
| "Rust not found" in VS Code | Close every VS Code window and reopen |
| `can't find crate for core` | The Xous toolchain isn't installed yet (step 3) |
| `ERR no vault process` | Built with the sidebar button; rebuild with `tools/build-apps` |
| Board stops answering | Its USB console froze on fast input. Press RESET; the dashboard reconnects in about 30 s. The scripts send one character every 2 ms to avoid this, so don't paste long commands quickly into a monitor |
| `boot` doesn't start the app | Press RESET, wait 5 s, send `boot` once |
| Serial port "Access is denied" | Another program (e.g. a serial monitor) has the port open |
| `/dev/ttyACM0` missing on the Pi | Use a data cable and a black USB port |
| First login says "sync failure, resynced" | Normal 3GPP behaviour after the SIM's counter resets |
| OLED blank | Check the wiring in step 2, then `say hello` |
