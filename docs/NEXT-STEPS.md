# NEXT-STEPS.md: Open SIM, from `trng key` to the full demo

*Written Sun 13 Dec 2026. Deadline: **Tue 15 Dec, 9 pm ET (Wed 16 Dec, 7:30 am IST)**.*

**For Claude Code on the team laptop:** read this file together with `CLAUDE.md` (safety rules, short answers, plain language) and `PROGRESS.md`. Work through the phases **in order**. After each phase, update `PROGRESS.md` and tell the user in **2–3 short lines** what works and what's next. Ask before installing anything.

---

## 0. Status on 13 Dec
- ✅ Laptop builds and flashes. App: `D:\Dabao\open-sim-app`.
  - Bootloader port: **COM7**, drive **F:\\**.
  - Run-mode port: **COM8**.
- ✅ `trng key`, `trng toy`, `trng pump` work on the chip. Host tests pass (4/4).
- ✅ Daily loop:
  1. Edit the code.
  2. Press **RESET** (the button farthest from USB).
  3. Baochip sidebar > **Build / Flash / Monitor**.
- ⚠️ Keep the xous-core version at `19bdc467` in `Cargo.toml`. It must match the kernel on the board.

**Parts we have:**
- Dabao + USB cable
- **Raspberry Pi 4B**, already booted, connected by LAN cable
- **Jumper wires**
- **A screen that already works**, with code for it in the repo
- Breadboard
- ESP32

---

## Phase 0: Raspberry Pi 4B quick check (do this FIRST, ~30 min)
**Setup:** Pi 4B, already booted. A **LAN cable goes straight from the laptop to the Pi**. There is no router. The laptop **shares its Wi-Fi internet** with the Pi, because the Pi needs internet for `apt install`.

**One-time setup on the laptop (Windows Internet Connection Sharing):**
1. Plug the cable into the laptop's LAN port and the Pi's LAN port.
2. Press **Win + R**, type `ncpa.cpl`, then right-click **Wi-Fi** > **Properties** > **Sharing**.
3. Tick **"Allow other network users to connect through this computer's Internet connection"** and choose **Ethernet**. Click OK. This may need admin rights.
4. Unplug the cable and plug it back in. The Pi gets a `192.168.137.x` address, with internet.
5. On the Pi, check the internet: `ping -c 3 8.8.8.8`.

If sharing isn't allowed on this laptop, SSH still works without it: Windows and the Pi talk using automatic addresses (`169.254.x.x` or IPv6) through `raspberrypi.local`. In that case:
- The Pi gets **no internet**, so install packages over the Pi's own Wi-Fi or a phone hotspot.
- Or copy the files over with `scp`.

Go **one step at a time**: after each step, ask the user for the result before moving on.

| # | Do this | Command (run on the laptop unless it says Pi) | OK if… |
|---|---|---|---|
| 1 | Check the Pi is on | Look for the green LED blinking and the red LED on | LEDs are on |
| 2 | Find the Pi on the network | `ping raspberrypi.local` | Replies come back. If not, run `arp -a` on the laptop, look for a `192.168.137.x` address, then `ping <ip>` |
| 3 | Log in | `ssh <user>@raspberrypi.local` (ask the user for the username/hostname set at install; the user types the password themselves) | A `$` prompt on the Pi |
| 4 | Check the Pi OS | **Pi:** `cat /etc/os-release; uname -m; python3 --version` | Raspberry Pi OS, `aarch64`, Python 3.x |
| 5 | Install the basics | **Pi:** `sudo apt update && sudo apt install -y python3-serial python3-flask python3-cryptography` (ask before running) | Finishes without errors |
| 6 | Plug the Dabao into a Pi USB port (run mode, no button) | **Pi:** `ls /dev/ttyACM*` | `/dev/ttyACM0` appears |
| 7 | Permission to use the port | **Pi:** `sudo usermod -aG dialout $USER`, then log out and back in | `groups` shows `dialout` |
| 8 | **First link test:** the Pi talks to the chip | **Pi:** `python3 -c "import serial,time;s=serial.Serial('/dev/ttyACM0',115200,timeout=2);s.write(b'trng key\r\n');time.sleep(1);print(s.read(2000).decode(errors='ignore'))"` | Prints `Ki (demo only): …` |
| 9 | Screen test | Use the repo's screen code (Phase A) to show "Hello Open SIM" | Text appears on the screen |

**Notes:**
- If `raspberrypi.local` doesn't work on Windows, use the IP address from `arp -a` (`192.168.137.x`).
- The dashboard will then be at `http://<pi-ip>:5000` in the laptop's browser, over the same cable.
- Powering the Dabao from the Pi's USB port is fine. **Never** connect 5 V to the Dabao's **pins**.
- If step 8 prints nothing, press Enter once, retry, and check the Dabao is in **run mode** (plugged in without pressing PROG).
- Once step 8 works, the whole USB link is proven. Write it in `PROGRESS.md`.

---

## Phase A: review the team repo (do this FIRST, ~20 min)
Repo: https://github.com/adimail/open-sim (private; it should already be cloned on this laptop, otherwise ask the user).

1. List the structure, and read the README and any existing code.
2. Find and note down:
   - **Screen code:**
     - Which screen it is (model/driver, e.g. SSD1306 OLED, ST7735/ILI9341 TFT, HDMI)
     - What it connects to (the Pi or the Dabao)
     - Which pins/bus it uses (I²C, SPI)
     - How to draw text on it
   - **GUI / dashboard code:** framework (Tkinter, Flask, web), how it talks to the board (serial port, commands), what it expects back.
   - **Any Pi scripts**, any chip code (Rust), and anything about Milenage, APDUs or SIM files.
3. **Write `REPO-REVIEW.md`** with a table of each file, what it does, and whether to keep, change or drop it for our plan.
4. Adjust Phases B–F below to **reuse** what exists rather than rewrite it, and tell the user what changed.

---

## The planned demo

```
 [Laptop browser] ──LAN───► [Raspberry Pi] ──USB cable──► [Dabao = the SIM]
   dashboard page             "phone + network"             key + Milenage inside the chip
                              + screen shows ✅ / ❌
```

- **The Pi** plays the phone and the mobile network. It sends a challenge (RAND + AUTN).
- **The Dabao** checks the network is genuine and answers (RES). **The secret key never leaves the chip.**
- **Attack buttons:**
  - **Fake network** (wrong MAC): the SIM refuses ❌
  - **Replay** (old SQN): the SIM refuses ❌
  - **Wrong key**: the network rejects ❌
- **Main link = USB cable from the Pi to the Dabao**, which shows up on the Pi as `/dev/ttyACM0`. **No jumper wires are needed for the main demo.**
- Powering the Dabao from the Pi's **USB port is fine**. The "no 5 V" rule is about the Dabao's **pins**.
- **Jumper wires** are only for the bonus Phase F (the real ISO 7816 SIM wire).

---

## Phase B: SIM inside the chip (Dabao, Rust): Sun night to Mon morning
Add a new console command **`sim`** in the app (`src/cmds/sim_cmd.rs`, registered in `src/cmds.rs` the same way as `trng`).

Put all logic in **pure Rust files with no Xous dependencies**, like `simkey.rs`, so it's tested on the laptop with `cargo test` in `D:\Dabao\host-tests` **before** flashing.

### B1. Text protocol between the Pi and the chip (one line in, one line out)

| Pi sends | Chip replies |
|---|---|
| `sim info` | `IMSI 001010000000001 KI_FP <first4>…<last4> SQN <12 hex>` |
| `sim apdu <hex>` | `R <response hex incl. status word>`, e.g. `R 9000` |
| `sim admin` | `ADM CHALLENGE <hex>`, then `sim admin <MAC_KT(challenge, command)>` replies `OK`; unlocks that one command (imsi, provision or test-key). `sim reset-sqn` was removed |

**Rules:**
- Output must be **exactly one line** starting with `R ` or `OK`, so the Pi can parse it.
- No secrets in the output: **only the Ki fingerprint**.

### B2. SIM files (READ-ONLY, in code)
| File | ID | Content (hex) |
|---|---|---|
| MF (root) | `3F00` | (none) |
| EF_ICCID | `2FE2` | `98 10 00 00 00 00 00 00 00 F1` (test ICCID 8901000000000000001F) |
| EF_IMSI | `6F07` | `08 09 10 10 00 00 00 00 10` (= IMSI 001010000000001) |

### B3. APDUs (3G-style, simplified: send the full response directly, no `61xx` / GET RESPONSE)
| Command | APDU | Response |
|---|---|---|
| SELECT | `00 A4 00 04 02 <FID>` | `9000`, or `6A82` (not found) |
| READ BINARY | `00 B0 00 00 <Le>` | `<data> 9000`, or `6986` (no file selected) |
| AUTHENTICATE | `00 88 00 81 22 10 <RAND 16B> 10 <AUTN 16B>` | see B5 |
| Anything else | | `6D00` (unknown command) |

### B4. Milenage (3GPP TS 35.206), pure Rust, with the `aes` crate (already a dependency of the app)
- `OPc = AES_K(OP) ⊕ OP`
- `TEMP = AES_K(RAND ⊕ OPc)`
- `OUT_i = AES_K( rot(TEMP ⊕ OPc, r_i) ⊕ c_i ) ⊕ OPc` for i = 2..5. Here `rot` is a **left** cyclic shift, and `c_i` is all zero except its last byte:

  | i | r (bytes) | c (last byte) | Gives |
  |---|---|---|---|
  | 2 | 0 | 0x01 | AK = OUT2[0..6], **RES = OUT2[8..16]** |
  | 3 | 4 | 0x02 | **CK** = OUT3 |
  | 4 | 8 | 0x04 | **IK** = OUT4 |
  | 5 | 12 | 0x08 | AK\* = OUT5[0..6] (resync) |
- f1: `IN1 = SQN‖AMF‖SQN‖AMF`, `OUT1 = AES_K( TEMP ⊕ rot(IN1 ⊕ OPc, 8 bytes) ) ⊕ OPc`, with c1 = 0. Then **MAC-A = OUT1[0..8]** and MAC-S = OUT1[8..16].

**Test Set 1 (TS 35.208).** Host tests must match. **Double-check these values against the spec PDF**:
```
K    465b5ce8b199b49faa5f0a2ee238a6bc
RAND 23553cbe9637a89d218ae64dae47bf35
SQN  ff9bb4d0b607     AMF  b9b9
OP   cdc202d5123e20f62b6d676ac72cb318
OPc  cd63cb71954a9f4e48a5994e37a02baf
f1   4a9ffac354dfafb3   (MAC-A)
f1*  01cfaf9ec4e871e9   (MAC-S)
f2   a54211d5e3ba50bf   (RES)
f3   b40ba9a3c58b2a05bbf0d987b21bf8cb (CK)
f4   f769bcd751044604127672711c6d3441 (IK)
f5   aa689c648370       (AK)
f5*  451e8beca43b       (AK*)
```

### B5. AUTHENTICATE logic
1. `AUTN = (SQN ⊕ AK) ‖ AMF ‖ MAC-A`. Compute AK with f5, recover SQN, and recompute MAC-A with f1.
2. If **MAC is wrong**, it's a fake network: reply **`9862`**.
3. If **SQN ≤ last accepted SQN**, it's a replay: reply **`DC 0E <AUTS 14B> 9000`**, where:
   - `AUTS = (SQN_ms ⊕ AK*) ‖ MAC-S`
   - MAC-S is computed with f1\* over SQN_ms and **AMF = 0000**
4. Otherwise, accept: save the SQN, then reply **`DB 08 <RES> 10 <CK> 10 <IK> 9000`**.

### B6. Keys for the demo
- Start with the **3GPP Test Set 1 K/OP** above, so we can check against the spec.
- Later, add `sim provision`: a new Ki from the TRNG, **kept in RAM only**. Print **only the fingerprint**. Share the Ki with the Pi **once**, over the cable, for the demo, and state this in the video.
- SQN is kept **in RAM**: it resets on reboot, which is fine for a demo.
- ❌ **Do NOT** use one-way counters or write ReRAM/keystore for this. That's out of scope and risky with one board.
- **Superseded (15 Dec):** the SIM now survives power-off in **2 keystore app slots** (`persist.rs`, slots 1000/1001), the key stored only wrapped. Checked against xous-core `19bdc467` before flashing: they sit in the keystore's Application range (384–1920, reserved for user apps), and the keystore refuses any other index, so boot keys, IFR and counters stay unreachable. Proven on the board. One-way counters are still **never** used.

### B7. Testing Phase B
1. **Host:** `cargo test`. All Milenage test-set values must match, plus tests for: SELECT/READ, wrong MAC gives `9862`, replay gives `DC…`, a good challenge gives `DB…`.
2. **Chip:** flash, then in the Monitor run:
   ```
   sim info
   sim apdu 00A4000402 6F07
   sim apdu 00B0000009
   ```
   The second command should give `R 9000`. The third should give `R 080910100000000010 9000`.

---

## Phase C: the Pi becomes the "phone + network" (Python): Mon
On the Pi (Raspberry Pi OS):
```
sudo apt install python3-pip
pip install pyserial cryptography flask
```

1. **`network.py`**, the Python Milenage:
   - Same algorithm as B4, using `cryptography`'s AES.
   - **Must pass the same Test Set 1** (unit test).
   - Builds RAND (random) and AUTN for a given SQN.
2. **`sim_link.py`**: opens `/dev/ttyACM0`, sends `sim apdu …`, reads the `R …` line, and returns the bytes plus the status word.
   - The console may echo commands or print log lines: **ignore every line that doesn't start with `R ` or `OK`**.
3. **`login.py`**, one full login:
   1. SELECT and READ the IMSI.
   2. Build the challenge with SQN+1 and send AUTHENTICATE.
   3. Compare the SIM's RES with the expected RES.
   4. Print ✅/❌.
4. **Attacks:**
   - **fake**: flip one bit of MAC-A, expect `9862`
   - **replay**: resend the last challenge, expect `DC` (sync failure)
   - **wrongkey**: the network uses a different K, so RES does not match ❌

**Before the Pi:** write and test all of this on the laptop first, against **COM8**. The same code works on the Pi with `/dev/ttyACM0`.

---

## Phase D: screen + dashboard: Mon evening
- **Screen:** reuse the repo's screen code from Phase A. Show:
  - "Login ✅ / ❌"
  - "Fake network blocked"
  - "Replay blocked"
  - The Ki **fingerprint only**
- **Dashboard (Flask on the Pi, `http://<pi-ip>:5000` in the laptop browser).** Reuse the team's existing GUI if Phase A found one.
  - **Buttons:** Read identity · Log in · Fake network · Replay · Wrong key
  - **Wire log in plain English**, e.g. `Network → SIM: "prove it's you" (RAND …)`, `SIM → Network: answer RES …`
  - **Never show the Ki**: fingerprint only.

---

## Phase E: submission: Tue (start by 12:00 IST)
1. **3–4 minute video:**
   1. The problem (nobody outside the vendor can inspect a SIM)
   2. The open chip
   3. The live login
   4. The 3 attacks blocked
   5. Everything is open to inspection
2. **README:**
   - Architecture diagram and how to reproduce
   - Test-vector proof
   - Limitations: developer-mode board, keys in RAM, USB instead of the real SIM wire
   - Credits/prior art: onomondo-uicc, SIMtrace2, esp32-euicc
3. Make sure the repo builds from a clean clone.

---

## Phase F (BONUS, only if C–E are done): the real SIM wire with jumper wires
- ISO 7816: the Pi gives **CLK** (GPIO4 GPCLK0), **RST** (a GPIO) and **I/O** (UART TX/RX on one wire with a 10 kΩ pull-up to 3.3 V); a 1 kΩ resistor on TX.
- Connect **GND to GND**, with **3.3 V only**. **Never** connect the Pi's 5 V to the Dabao's pins.
- The Dabao side needs BIO code (BIO is the chip's pin coprocessor). This is difficult: skip it if there is no time. The USB demo is a complete project without it.

---

## Team split (suggested; confirm with the user)
| Person | Owns |
|---|---|
| 1 | Phase B: chip Rust (Milenage, APDUs, `sim` command) |
| 2 | Phase C: Pi Python (network, link, attacks), Milenage test vectors |
| 3 | Phases A + D: repo review, screen, dashboard, then the video and README |

**Shared contract:** the text protocol in **B1** and the APDUs in **B3**. Agree on them first, then everyone can work in parallel. Person 2/3 can use a **fake Dabao** Python script that speaks the same protocol until the chip is ready.

## Safety (from CLAUDE.md §4; one board only)
- ❌ Never update boot1.
- ❌ Never run `lockdown`, `ifr`, `boardtype` or `altboot`.
- ❌ Never write RRCAR, the IFR or one-way counters.
- ❌ Never unplug while flashing.
- ❌ No 5 V on the Dabao's pins.
- ❌ Never print or show the real Ki outside `trng key`.
