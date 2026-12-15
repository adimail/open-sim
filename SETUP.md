# SETUP.md: from zero to the full Open SIM demo

Follow the parts **in order**. Each part ends with a **✅ check**; do not move on until it passes.
About **1–2 hours** the first time (mostly downloads). Total download ≈ 6 GB (Windows) or ≈ 2 GB (Mac).

| Part | What | Needed for |
|---|---|---|
| 1 | Laptop tools (Rust, compiler, VS Code) | building the chip code |
| 2 | Wire the OLED to the Dabao | the SIM's own screen |
| 3 | Build and flash the chip | putting the SIM on the Dabao |
| 4 | Connect the Raspberry Pi to the laptop | the Pi plays phone + network |
| 5 | Put the code on the Pi | |
| 6 | Run the demo | the bench and the scenarios |
| 7 | When something goes wrong | |

> ⚠️ **We have ONE board. Read these before touching it.**
> - Never type `lockdown`, `ifr`, `boardtype` or `altboot` in the board's bootloader console. Only `boot` is needed.
> - Never unplug the board while files are copying to it.
> - Never connect **5 V** to the Dabao's pins: **3.3 V only**.
> - Never update boot1, write RRCAR / the IFR, or write one-way counters.

---

## Part 1: Laptop tools

### Windows
1. **Rust:** download and run `rustup-init.exe` from https://rustup.rs (accept the defaults). Then, in a new terminal:
   ```
   rustup target add riscv32imac-unknown-none-elf
   ```
2. **Microsoft C++ Build Tools** (≈ 3–6 GB): run https://aka.ms/vs/17/release/vs_BuildTools.exe, tick **"Desktop development with C++"**, Install.
   - A Windows **"allow this app to make changes?"** pop-up appears: click **Yes**. If you miss it, the install silently cancels.
3. **Turn OFF Smart App Control:** Windows Security > App & browser control > Smart App Control > **Off**.
   - If it is on, every build fails with `os error 4551`.
   - ⚠️ It can't be turned back on without resetting Windows. Decide before you turn it off: with it on, the chip code can't be built on this laptop.
4. **VS Code** (https://code.visualstudio.com), then the **Baochip** extension (search "Baochip", publisher `baochip`).
5. **Close every VS Code window and reopen it**, so it sees Rust (otherwise: "Rust not found").

### macOS
1. Rust from https://rustup.rs, then `rustup target add riscv32imac-unknown-none-elf`.
2. `xcode-select --install` (provides the linker).
3. VS Code + the **Baochip** extension.

### ✅ Check
```
cargo install xous-tools --version 0.1.2 --locked
```
Must end with `Installed package xous-tools`.
- `link.exe not found`: step 2 (Build Tools) is missing.
- `Access is denied (os error 5)` or `os error 4551`: Smart App Control or a company security policy blocks builds.
- `transfer too slow` / `ECONNRESET`: the network is unreliable. Retry, or use a phone hotspot.

---

## Part 2: Wire the OLED to the Dabao (board unplugged)

| OLED pin | Dabao pin |
|---|---|
| **VCC** | **3.3 V** (never 5 V) |
| **GND** | GND |
| **SCL** | **PB11** |
| **SDA** | **PB12** |

The screen is a 0.96" **SSD1306, 128×64, I2C** (address 0x3C or 0x3D). Use the breadboard and jumper wires.

**Buttons on the Dabao:** **PROG** = nearest the USB connector. **RESET** = farthest from it.

---

## Part 3: Build and flash the chip

### 3.1 Get the code
```
git clone https://github.com/adimail/open-sim
```
Open the `open-sim` folder in VS Code.

### 3.2 Point the Baochip extension at the board
In the **Baochip sidebar** > **Setup**:
1. **Select hardware target**: `dabao`.
2. Plug the Dabao in while **holding PROG**. A drive called **BAOCHIP** appears (it looks empty: normal). On Windows it's named "Bao Semi USB update vdisk".
3. **Set bootloader mode serial port**: the port that appeared (Windows: Device Manager > Ports > "USB Serial Device (COMx)"; Mac: `/dev/cu.usbmodem…`).
4. **Set baochip location**: the BAOCHIP drive (e.g. `F:\` or `/Volumes/BAOCHIP`).
5. The **run mode** port is set in 3.4, once the app is running.

### 3.3 Build
Baochip sidebar > **Build** once (it installs the toolchain). Say **Yes** to its prompts. Then build the real image, which holds **two programs** (the console, and the vault process that holds the SIM's key):
- Mac / Linux: `bash tools/build-apps.sh`
- Windows: `powershell -ExecutionPolicy Bypass -File tools\build-apps.ps1`

The sidebar's Build alone packs only the console: the SIM then answers `ERR no vault process`. The first build is slow (10+ min): it downloads the **Xous toolchain** (the compiler for the board's operating system).

**If it says "Failed to install Xous target: aborted"** (the download broke), install it by hand:
1. Run `rustc --version` and note the version, e.g. `1.100.1`.
2. From https://github.com/betrusted-io/rust/releases download `riscv32imac-unknown-xous_<that version>.zip` (≈ 48 MB).
3. Unzip it. Copy its folder `lib/rustlib/riscv32imac-unknown-xous-elf` into the folder printed by `rustc --print sysroot`, under `lib/rustlib/`.
4. Build again.

✅ The build ends with `Created app UF2 at apps.uf2`.

### 3.4 Flash
Board in bootloader mode (BAOCHIP drive visible: press **RESET**, or hold **PROG** while plugging in).

- **First time on this board:** the board needs the Xous kernel too. Download `loader.uf2` and `xous.uf2` from https://ci.betrusted.io/latest-ci/baochip/dabao/. They must match the xous-core version in `Cargo.toml` (`19bdc467`). Copy **`loader.uf2`, then `xous.uf2`, then `apps.uf2`** onto the BAOCHIP drive.
  - Our team board already has the kernel: skip this.
- **Every other time:** copy only **`apps.uf2`** (or Baochip sidebar > **Flash device**).

Then start the app: Baochip sidebar > **Monitor** on the bootloader port and type `boot`, or press **PROG** once. The BAOCHIP drive disappears and a new serial port appears: that's the **run mode** port. Set it in Setup > **Set run mode serial port**.

### ✅ Check (Baochip sidebar > Monitor, on the run-mode port)
| Type | Expect |
|---|---|
| `sim info` | `IMSI 001010000000001 KI_FP 7d2ed9 SQN 000000000000 KEY test` |
| `sim apdu 00A4000402 6F07` | `R 9000` |
| `sim apdu 00B0000009` | `R 080910100000000010 9000` |
| `say hello` | `hello` appears on the OLED |
| `trng key` (3 times) | 32 hex characters, different every time |

**Optional laptop tests** (no board needed): `cd host-tests` then `cargo test`, which should end with `test result: ok`.

---

## Part 4: Connect the Raspberry Pi to the laptop

The Pi talks to the laptop over a **LAN cable**, and borrows the laptop's Wi-Fi for internet.

### 4.1 The Pi itself
- **Our team Pi** is ready: Raspberry Pi 4B, user **`dynaura`**. Skip to 4.2.
- **A fresh Pi:** flash **Raspberry Pi OS (64-bit)** with **Raspberry Pi Imager**. In the Imager's settings: set a **username + password**, and **enable SSH**. Boot it once with a monitor or Wi-Fi, then:
  ```
  sudo apt update && sudo apt install -y python3-serial python3-cryptography python3-venv
  sudo usermod -aG dialout $USER
  ```
  Log out and back in (this gives permission to use the USB serial port).

### 4.2 Share the laptop's internet with the Pi

**Windows:**
1. Connect the laptop and the Pi with a LAN cable.
2. `Win + R`, type `ncpa.cpl`, then right-click **Wi-Fi** > **Properties** > **Sharing**.
3. Tick **"Allow other network users to connect…"**, choose the **Ethernet** adapter that shows *Up*, click **OK** (and **Yes** on the pop-up).
4. Unplug the cable from the Pi, wait 5 s, plug it back in.

**Mac:** System Settings > General > Sharing > **Internet Sharing**: share **Wi-Fi** to your **Ethernet** (USB-C adapter) port, turn it on.

### 4.3 Find the Pi
- **Windows:** in the `open-sim` folder:
  ```
  powershell -ExecutionPolicy Bypass -File tools\find-pi.ps1
  ```
  It prints something like `192.168.137.195  d8-3a-dd-…  <- Raspberry Pi`.
- **Mac:** `arp -a | grep -i -E "d8:3a:dd|dc:a6:32|e4:5f:01|2c:cf:67|b8:27:eb"`.
- `raspberrypi.local` usually does **not** work over a shared cable; use the address.

### 4.4 Log in without typing the password every time
**Windows** (type the Pi's password once; prints `KEY-ADDED-OK`):
```
powershell -ExecutionPolicy Bypass -File tools\pi-add-key.ps1 -User dynaura -PiIp 192.168.137.195
```
**Mac:** `ssh-copy-id dynaura@<pi-ip>`.

### ✅ Check
```
ssh dynaura@192.168.137.195 "hostname; ping -c 1 8.8.8.8 | tail -1"
```
Prints the Pi's name and a ping time (= the Pi has internet).

> ⚠️ Our team Pi also runs an older, unrelated project called **Dynaura** (`~/Dynaura`). Don't touch it.

---

## Part 5: Put the code on the Pi

From the `open-sim` folder on the laptop (prints `SYNC-OK`):
- **Windows:**
  ```
  powershell -ExecutionPolicy Bypass -File tools\pi-sync.ps1 -User dynaura -PiIp 192.168.137.195
  ```
- **Mac:** `rsync -a --exclude __pycache__ pi/ dynaura@<pi-ip>:open-sim-pi/`

Then install Flask (the web-page library, ≈ 1 MB) in a private environment on the Pi; no admin password needed:
```
ssh dynaura@192.168.137.195 "cd open-sim-pi && python3 -m venv --system-site-packages .venv && .venv/bin/pip install -q flask"
```

**Plug the Dabao into the Pi:** one of the **black** USB ports (USB 2.0), with the OLED still wired. No button needed.

### ✅ Check
```
ssh dynaura@192.168.137.195 "cd open-sim-pi && python3 -m unittest test_offline && ls /dev/ttyACM0"
```
Must print `OK` and `/dev/ttyACM0`.

**Updating the Pi later:** `git pull`, run the same sync command again, then restart the dashboard (Part 6).

---

## Part 6: Run the demo

### Dashboard (what the judges see)
```
ssh dynaura@192.168.137.195 "bash ~/open-sim-pi/run_dashboard.sh"
```
It prints `connected` and the address. Open **http://192.168.137.195:5000** in the laptop's browser and click **Run full demo**.

You'll see:
- **Verdict card:** LOGIN OK (green) · REPLAY BLOCKED / FAKE NETWORK BLOCKED / WRONG KEY BLOCKED (amber).
- **Inside the SIM:** the 5 steps; the step that stopped an attack is red.
- **Wire log** in plain English, and the **OLED** on the Dabao showing the same verdict.

The dashboard starts the Dabao by itself (the board powers up in flashing mode; the dashboard sends `boot`).
**After the Pi reboots**, run `run_dashboard.sh` again.

### Command-line version
```
ssh dynaura@192.168.137.195 "cd open-sim-pi && python3 login.py all"
```
✅ Ends with `5/5 as expected`.

### Without a Pi (laptop only)
The Python side uses [uv](https://docs.astral.sh/uv/): `pi/pyproject.toml` lists the libraries (flask, cryptography, pyserial). One time, in `pi/`:
```
uv sync
```
Dabao plugged into the laptop, app running:
```
uv run python login.py --port COM8 all
uv run python dashboard.py --port COM8
```
(Mac: `--port /dev/cu.usbmodem…`, the run-mode port.) Then open http://127.0.0.1:5000.

**No board at all** (building the page): `uv run python dashboard.py --fake` uses a simulated SIM. The page shows an amber "Simulated SIM" banner: never record the video in this mode.

Tests without a board: `uv run python -m unittest test_offline`.

### Shutting the Pi down
Before pulling its power (protects the SD card):
```
ssh -t dynaura@192.168.137.195 "sudo shutdown -h now"
```
Wait until the green light stops blinking.

---

## Part 7: When something goes wrong

| Symptom | Cause | Fix |
|---|---|---|
| `os error 4551` during build | Smart App Control is on | Part 1, step 3 |
| "Rust not found" in VS Code | VS Code opened before Rust was installed | Close **all** VS Code windows, reopen |
| "Failed to install Xous target: aborted" | Download broke | Install by hand: Part 3.3 |
| `can't find crate for core` | Xous toolchain not installed yet | Wait for the extension's download, or Part 3.3 |
| Board stops answering, or `no reply … (frozen? press RESET)` | The board's USB console froze: it can't take fast bursts of text. Our scripts send one character every 2 ms to avoid this; don't paste many long commands quickly into the Monitor | Press **RESET** on the Dabao, then **Reconnect** in the dashboard (or `python3 boot_chip.py`) |
| `boot` doesn't start the app | Sent too early or repeatedly | RESET, wait 5 s, send `boot` **once** |
| Serial port "Access is denied" | Another program (e.g. the VS Code Monitor) has the port open | Close the Monitor / stop the other program |
| Pi not found | Sharing off, cable out, or Pi still booting | Wait 1 min; re-check Part 4.2; run `find-pi.ps1` |
| `/dev/ttyACM0` missing on the Pi | Dabao not plugged in, or charge-only cable | Use a **data** USB cable, black port |
| Dashboard page doesn't load | Dashboard not running (e.g. after a Pi reboot) | `run_dashboard.sh` again |
| First login says "sync failure → resynced" | The SIM's counter reset on reboot | Normal 3GPP behaviour, not a bug |
| OLED blank | Wiring or address | Check Part 2; `say hello` in the Monitor; `i2cdetect` lists devices |

---

## File guide
| | |
|---|---|
| `README.md` | Project overview, proof, limitations |
| `PROGRESS.md` | State of the project: done, left, known issues (video script: `docs/video.md`) |
| `CLAUDE.md` | Rules for Claude Code (read by the AI assistant) |
| `docs/opensim.md` | The premise: the case for an open SIM |
| `docs/dev.md` | The Baochip board workflow in detail |
| `tools/find-pi.ps1` | Finds the Pi's address (Windows) |
| `tools/pi-add-key.ps1` | Password-free SSH to the Pi (Windows) |
| `tools/pi-sync.ps1` | Copies `pi/` to the Pi (Windows) |
