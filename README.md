# Open SIM

**An inspectable SIM for private 4G/5G networks: code, keys and chip design anyone can check.**

Every phone proves who it is to a mobile network with a secret key locked inside a SIM, and nobody outside a few manufacturers can check the chips that hold those keys. Open SIM runs the SIM's job on the **Baochip-1x** (Dabao board), a microcontroller whose design is published down to the RTL. It does real 3GPP authentication (Milenage), refuses fake networks and replayed challenges, and shows its own verdict on its own screen.

## Who it's for

**Organisations that run their own private 4G/5G network**: factories, ports, mines, campuses, hospitals and research labs. They already run open-source network cores (for example Open5GS or srsRAN) and issue their own SIMs with their own keys. But the chip that holds those keys is still a closed box from a SIM vendor.

Open SIM gives them a SIM they can audit end to end:

| A private-network operator asks | Open SIM answers |
|---|---|
| "What code touches our subscriber keys?" | All of it is in this repo (Rust, about 650 lines for the SIM logic) |
| "Does the chip do what its design says?" | The Baochip-1x design is published down to the RTL (the chip's circuit source) |
| "Will it refuse a fake base station?" | Yes: forged challenges are refused on the chip, and its own screen says so |
| "Can we customise it for our network?" | Yes: change the code, rebuild, reflash. No vendor in the loop |

Other groups benefit too (telecom security researchers, IoT makers, high-assurance users), but the private-network operator is who we design for.

Built for the CrossBar Dabao Open Hardware hackathon. Background and motivation: [docs/opensim.md](docs/opensim.md).

---

## What the demo shows

```
 Laptop browser ──LAN──► Raspberry Pi 4B ──USB──► Dabao (Baochip-1x) = the SIM
   dashboard               "device + private        key + Milenage inside the chip
                            network's auth centre"
                                                    OLED shows the SIM's own verdict
```

| Scenario | What happens | SIM's answer | On the SIM's OLED |
|---|---|---|---|
| **Read identity** | Phone reads the IMSI file `6F07` | `08 09 10 10 00 00 00 00 10` → IMSI 001010000000001 | |
| **Log in** | Network sends RAND + AUTN; the SIM checks the network is genuine, then answers RES | `DB 08 <RES> 10 <CK> 10 <IK>` | `LOGIN OK` |
| **Replay attack** | A recorded challenge is sent again | `DC 0E <AUTS>`: sync failure | `REPLAY BLOCKED` |
| **Fake network** | MAC in AUTN is forged | `98 62`: authentication error | `FAKE NETWORK BLOCKED` |
| **Wrong key** | An impostor network without the SIM's key | `98 62` | `FAKE NETWORK BLOCKED` |

**The secret key never leaves the chip.** The dashboard shows only its fingerprint (`465b…a6bc`).

The dashboard also shows **"Inside the SIM"**: the five steps of each authentication (challenge → unmask SQN → is this our network? → is the challenge new? → answer), with the step that stopped an attack marked in red.

---

## How it works

**On the chip** (`src/cmds/sim_cmd/`, Rust on the Xous OS):
- `milenage.rs`: 3GPP TS 35.206 Milenage (f1, f1\*, f2–f5, f5\*), using the Baochip's **hardware AES**.
- `usim.rs`: a small USIM: read-only files (MF `3F00`, EF_ICCID `2FE2`, EF_IMSI `6F07`), APDUs SELECT `A4` / READ BINARY `B0` / AUTHENTICATE `88`, MAC check, SQN replay check, AUTS resync.
- `sim_cmd.rs`: the `sim` console command, and the verdict on the OLED (`oled.rs`, SSD1306 128×64 on I2C, PB11/PB12).
- `trng_cmd.rs`: `trng key` makes a fresh 128-bit key from the chip's hardware random-number generator.

**On the Pi** (`pi/`, Python):
- `network.py` + `milenage.py`: the operator's authentication centre: builds challenges with a fresh SQN, checks RES, verifies resync tokens.
- `sim_link.py`: the "phone": sends commands to the chip over USB serial.
- `login.py`: the five scenarios (also a command-line tool).
- `dashboard.py` + `static/index.html`: the web dashboard (Flask).

**Text protocol** (one line in, one line out):

| Send | Reply |
|---|---|
| `sim info` | `IMSI 001010000000001 KI_FP 465b…a6bc SQN 000000000003` |
| `sim apdu <hex>` | `R <data> <SW>` or `R <SW>` (uppercase hex) |
| `sim reset-sqn` | `OK` |
| bad input | `ERR bad hex` |

---

## Proof: official 3GPP test vectors

Both implementations (chip Rust and Pi Python) reproduce **3GPP TS 35.208 Test Set 1** exactly:

| | Value |
|---|---|
| K / OP | `465b5ce8b199b49faa5f0a2ee238a6bc` / `cdc202d5123e20f62b6d676ac72cb318` |
| OPc | `cd63cb71954a9f4e48a5994e37a02baf` |
| f1 (MAC-A) / f1\* (MAC-S) | `4a9ffac354dfafb3` / `01cfaf9ec4e871e9` |
| f2 (RES) | `a54211d5e3ba50bf` |
| f3 (CK) / f4 (IK) | `b40ba9a3c58b2a05bbf0d987b21bf8cb` / `f769bcd751044604127672711c6d3441` |
| f5 (AK) / f5\* (AK\*) | `aa689c648370` / `451e8beca43b` |

- **On the real chip** with its hardware AES, this challenge returns exactly `DB08 A54211D5E3BA50BF 10 B40BA9A3…F8CB 10 F769BCD7…3441`.
- **Laptop tests:** `cd host-tests && cargo test`: 17/17 (the chip's own source files, compiled for the laptop).
- **Python tests:** `cd pi && python3 -m unittest test_offline`: 11/11, including "Python AUTN = Rust AUTN".
- **Stress:** 10 rounds of login + replay + fake on the chip, all correct, 30 OLED updates.

---

## Reproduce it

**Step-by-step guide with checks and troubleshooting: [SETUP.md](SETUP.md).** Short version:

### 1. Build and flash the chip
Follow [docs/dev.md](docs/dev.md) to set up Rust, the Xous toolchain and the Baochip VS Code extension, then:
1. Baochip sidebar → **Build**.
2. Hold **PROG** (button nearest USB) while plugging in → `BAOCHIP` drive appears.
3. **First time:** copy `loader.uf2`, `xous.uf2` (from `https://ci.betrusted.io/latest-ci/baochip/dabao/`, matching xous-core rev `19bdc467` in `Cargo.toml`) and `apps.uf2`. **After that:** only `apps.uf2`.
4. Start the app: type `boot` in the bootloader console, or press PROG.

Try it in the Monitor: `sim info`, `sim apdu 00A4000402 6F07`, `sim apdu 00B0000009`.

### 2. Run the Pi side
```
# on the Pi (Raspberry Pi OS, Python 3)
cd pi
python3 -m venv --system-site-packages .venv && .venv/bin/pip install flask   # pyserial + cryptography come from the OS
python3 boot_chip.py          # board powers up in flashing mode; this sends `boot` once
python3 login.py all          # command-line demo: 5/5 expected
bash run_dashboard.sh         # dashboard on http://<pi-ip>:5000
```
Plug the Dabao into a **black (USB 2.0)** port. It appears as `/dev/ttyACM0`.

### 3. Without a Pi
Everything in `pi/` also runs on a laptop: `python login.py --port COM8 all` (Windows) or `--port /dev/cu.usbmodem…` (Mac).

---

## Honest limits

- **Developer-mode board.** Keys are the **public 3GPP test values**, compiled into the app. Production would provision a fresh key from the TRNG into the Baochip's key store.
- **RAM only.** SQN resets when the chip restarts (the network resyncs automatically). Nothing is written to ReRAM, the key store or one-way counters.
- **USB, not the SIM wire.** The Pi talks to the SIM over USB serial with the **same APDUs** a phone sends over the ISO 7816 contacts. Driving the real SIM wire with the chip's BIO pin-processors is the next step.
- **The demo network knows the key.** Like a real operator's authentication centre, the Pi holds a copy of K to build challenges. In real life that copy lives in the operator's data centre, not in the phone.
- **USB console pacing.** The Xous USB console at this revision freezes if long lines arrive in one burst, so `sim_link.py` sends one character every 2 ms.

---

## Repository layout

```
src/                 chip app (Rust, Xous)
  cmds/sim_cmd/      milenage.rs, usim.rs: the SIM
  cmds/sim_cmd.rs    `sim` command + OLED verdict
  cmds/trng_cmd/     simkey.rs: `trng key`
  cmds/oled.rs, say.rs   SSD1306 screen driver, `say <text>`
host-tests/          laptop tests for the chip's pure modules (cargo test)
pi/                  network, phone link, scenarios, dashboard (Python)
docs/                opensim.md (premise), dev.md (board workflow), NEXT-STEPS.md (plan)
tools/               find-pi.ps1, pi-add-key.ps1, pi-sync.ps1 (Windows helpers for the Pi)
SETUP.md             full setup: laptop, OLED, flashing, Pi, demo, troubleshooting
CLAUDE.md            instructions for Claude Code (safety rules!)
PROGRESS.md          where the project stands
```

## Safety (one board only)
Never update boot1; never run `lockdown`, `ifr`, `boardtype` or `altboot`; never write RRCAR, the IFR or one-way counters; never unplug while flashing; no 5 V on the Dabao's pins (3.3 V only).

## Prior art and credits
- [onomondo-uicc](https://github.com/onomondo/onomondo-uicc): open-source SIM (UICC) implementation
- [SIMtrace2](https://osmocom.org/projects/simtrace2): Osmocom SIM-card protocol tracer
- esp32-euicc: eUICC experiments on the ESP32
- [Xous](https://github.com/betrusted-io/xous-core) and the Baochip-1x by bunnie / CrossBar
- 3GPP TS 35.206 (Milenage), TS 35.207 / 35.208 (test data), TS 31.102 (USIM), TS 33.102 (3G security)
