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

Built for the CrossBar Dabao Open Hardware hackathon. Background and motivation: [docs/opensim.md](docs/opensim.md). Where it fits in robotics, logistics, IoT and healthcare: [docs/applications.md](docs/applications.md). New to the terms? [docs/glossary.md](docs/glossary.md).

---

## The provisioning station

The Pi runs the tool our user would actually use: a **bench for issuing Open SIMs**. Four stations, in order:

| # | Station | What happens | The SIM's own OLED |
|---|---|---|---|
| 1 | **Detect** | The station reads the SIM: IMSI, key fingerprint, key origin | `SIM READY KEY 7d2ed9` |
| 2 | **Issue key** | The chip makes its own key from its TRNG; the station receives only the sealed copy and checks the fingerprint | `NEW KEY 3f9a1c MADE IN CHIP` |
| 3 | **Register** | The station writes the next subscriber number into the SIM (`…0002`, `…0003`) and adds it to the subscriber list with a label | `IMSI SET 0000000002` |
| 4 | **Verify** | Acceptance test on the chip: a genuine login must pass; a fake base station, a replayed challenge and a wrong-key network must be refused. Each check plays step by step. | each verdict, then the chip's own count: `TESTED OK:1 BLOCKED:3` |

- **The Subscribers tab** lists every SIM issued: label, IMSI, fingerprint, test result, the SIM's own counts. **No keys are stored**, only fingerprints; keys live in the SIM's RAM and the station's memory.
- **The OLED text is written by the chip**, from what the chip itself just did. The station can't make the SIM claim it passed.
- **Retire** wipes the key on the SIM (back to the public test key), ready for the next card.
- **Connecting to a real private network:** a core such as Open5GS needs IMSI + K + OPc for each subscriber. The station holds all three after unsealing; loading them into the core is the next step. We don't export plain keys from the station.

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
| **New key from chip** | The chip makes its own key; the network installs it from a sealed copy, then logs in with it | `PROV KI_FP <fp> SEALED <…>`, then `DB 08 …` | `NEW KEY made in chip` |

**The secret key is never shown or sent in the clear.** The dashboard shows only its fingerprint (`7d2ed9` for the test key).

---

## Key lifecycle: born in the chip, never shown

A private network needs to give each SIM a secret key and keep a copy in its authentication centre (the server that checks logins). Usually a SIM factory makes the keys and sends the operator an encrypted file. Open SIM lets **the SIM make its own key**:

```
 1. BORN     sim provision    The chip's hardware random generator (TRNG) makes a fresh 128-bit key.
                              It stays in the chip: saved only wrapped by the chip's own key.
 2. SEALED   PROV KI_FP 1a2b3c SEALED 9F…   The key leaves only encrypted with the operator's
                              transport key (AES), plus its fingerprint. Never in the clear.
 3. INSTALLED                 The network unseals it, checks the fingerprint matches, and keeps it
                              in its authentication centre.
 4. PROVEN                    A login with the new key succeeds; the old key is now refused.
 5. RETIRED  sim test-key     The saved copy is wiped and the SIM is blank again. Until then it
                              survives power-off (key, IMSI and replay counter).
```

| Rule | How |
|---|---|
| The key is made where it's used | Hardware TRNG on the Baochip, not on a PC |
| The plain key never crosses the wire | Only `AES(transport key, Ki)` leaves, one block, like a SIM factory's output file |
| The fingerprint reveals nothing | It's a **key check value**: the first 3 bytes of `AES(Ki, 000…0)`, the way banks and hardware security modules identify keys. (The old `first 4 … last 4` hex showed 32 bits of the key.) |
| A broken random generator is caught | An all-same output (e.g. all `00`) is refused: `ERR trng stuck` |

Run it: dashboard **New key from chip**, or `python3 login.py provision` (and `testkey` to go back).

The dashboard also shows **"Inside the SIM"**: the five steps of each authentication (challenge → unmask SQN → is this our network? → is the challenge new? → answer), with the step that stopped an attack marked in red.

---

## How it works

**On the chip** (`src/cmds/sim_cmd/`, Rust on the Xous OS):
- `milenage.rs`: 3GPP TS 35.206 Milenage (f1, f1\*, f2–f5, f5\*), using the Baochip's **hardware AES**.
- `keys.rs`: key check value (fingerprint) and sealing of a new key for the operator.
- `persist.rs`: what the SIM keeps through power-off (two 32-byte keystore app slots: IMSI + replay counter, and the wrapped key).
- `usim.rs`: a small USIM: read-only files (MF `3F00`, EF_ICCID `2FE2`, EF_IMSI `6F07`), APDUs SELECT `A4` / READ BINARY `B0` / AUTHENTICATE `88`, MAC check, SQN replay check, AUTS resync.
- `sim_cmd.rs`: the shell side of the `sim` command: it forwards each line to the vault process and draws the verdict on the OLED (`oled.rs`, SSD1306 128×64 on I2C, PB11/PB12).
- `src/bin/sim-vault/`: the vault, the SIM's own Xous process. `vault.rs` (its logic, host-tested), `vault_api.rs` (one lent page per command).
- Build both into one `apps.uf2`: `bash tools/build-apps.sh` (Windows: `tools\build-apps.ps1`).
- `sim_cmd.rs` also runs `sim provision`: 128 bits from the chip's hardware TRNG become the SIM's new key.

**On the Pi** (`pi/`, Python):
- `network.py` + `milenage.py`: the operator's authentication centre: builds challenges with a fresh SQN, checks RES, verifies resync tokens.
- `sim_link.py`: the "phone": sends commands to the chip over USB serial.
- `login.py`: the five scenarios (also a command-line tool).
- `dashboard.py`: the web dashboard (Flask). Page in `templates/` (Jinja: `base.html`, `bench.html`, one partial per panel), styles and script in `static/css/bench.css` and `static/js/bench.js`.

**Text protocol** (one line in, one line out):

| Send | Reply |
|---|---|
| `sim info` | `IMSI 001010000000001 KI_FP 7d2ed9 SQN 000000000003 KEY test SAVED no VAULT 2 SHELL 1` (`KEY chip` after `sim provision`; `VAULT`/`SHELL` are the process IDs holding the key and running the console) |
| `sim apdu <hex>` | `R <data> <SW>` or `R <SW>` (uppercase hex) |
| `sim reset-sqn` | `OK` |
| `sim provision` | `PROV KI_FP <6 hex> SEALED <32 hex>`: new key from the TRNG, sealed for the operator |
| `sim test-key` | `OK`: back to the public test key, IMSI and counts |
| `sim detect` | same as `sim info`; the SIM shows `SIM READY` on its screen |
| `sim imsi <15 digits>` | `OK`: the station writes the subscriber number (saved with a chip-made key) |
| `sim summary` | `S OK <n> MAC <n> REPLAY <n>`: the SIM's own counts since its current key |
| `sim trace` | `T MAC OK\|BAD SQN_RX <hex>\|- SQN_HI <hex> RESULT ACCEPT\|FAKE\|REPLAY`: what the SIM itself checked in the last challenge. Verdicts and counters only, never XMAC, AK, CK or IK. The station's diagram shows these instead of guessing them. |
| bad input | `ERR bad hex` |

---

## Why the Baochip-1x

A SIM's whole job is to guard one secret. On a commercial SIM you trust the vendor's word about the chip doing that. The Baochip-1x lets you check instead:

| What a trustworthy SIM needs | Commercial SIM chip | Baochip-1x |
|---|---|---|
| Know what the hardware does | Secret design, under NDA | **Design published down to the RTL** (the chip's circuit source code) |
| Check the chip you hold is that design | Not possible | Package built for **IRIS** infrared inspection of the silicon |
| Know what software touches the key | Closed operating system and applet | **Xous**, an open Rust microkernel, plus this repo |
| A real random source to make keys | Inside the black box | On-chip **TRNG**, readable by our code |
| Fast, standard crypto | Inside the black box | On-chip **AES** engine |
| Keep the key away from code that parses outside messages | Vendor's claim | **MMU** (memory protection) with one process per Xous server |
| Speak the SIM wire's exact timing | Fixed hardware | **BIO**: four small I/O processors at 700 MHz, programmable |

**Features we use today, and what's next**

| Chip feature | Used for | Status |
|---|---|---|
| AES engine | Milenage (all 3GPP functions), key fingerprint, sealing new keys | ✅ on the board |
| TRNG | Every new SIM key (`sim provision`) | ✅ code done, host-tested; on-board check pending |
| Xous OS (Rust, MMU) | The SIM runs as a Rust app on an open microkernel | ✅ on the board |
| I2C + OLED | The SIM's own verdict screen: the Pi can't fake what it says | ✅ on the board |
| MMU key isolation | The SIM runs in its own Xous process (`sim-vault`): key, Milenage, new keys from the TRNG, saved slots. The shell only lends it a page per command and never holds the key; the vault accepts a single connection. `sim info` names both process IDs | ✅ code done, host-tested; on-board check pending |
| ReRAM + keystore | Keep the key, IMSI and anti-replay counter through power-off; the key is stored only wrapped (AES key wrap under a key derived from the chip's root secret) | ✅ code done, host-tested; on-board check pending |
| BIO | The real ISO 7816 SIM wire in place of USB | ⏭ stretch |

The point isn't that this chip is unhackable. It's that **every layer a SIM depends on can be inspected**: no other SIM we know of runs on a chip like that.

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
- **Laptop tests:** `cd host-tests && cargo test`: 41/41 (the chip's own source files, compiled for the laptop), including the full key lifecycle and the station commands.
- **Python tests:** `cd pi && uv run python -m unittest test_offline`: 61/61, including "Python AUTN = Rust AUTN", unsealing a chip-made key and the whole provisioning bench.
- **Stress:** 10 rounds of login + replay + fake on the chip, all correct, 30 OLED updates.
- **An independent network core agrees:** with challenges built by **Osmocom**'s `osmo-auc-gen` (libosmocore, the open-source mobile core behind OsmoHLR), the real chip passed **5/5**, and its answer matched Osmocom's expected answer exactly (RES `e6a719007ee83a86` = XRES). See [docs/integrations.md](docs/integrations.md).

### What this means for 4G and 5G

Open SIM speaks **the same authentication as 4G and 5G networks**: an independent network core (Osmocom) issued the challenges, and our chip's answers matched exactly. With the SIM contacts and the operator loading its key, a **private** 4G/5G network could accept it. That's our next step.

| | Status |
|---|---|
| Same login maths as 4G/5G (Milenage, 3GPP TS 35.206) | ✅ proven: Test Set 1 and Osmocom |
| A standard core accepts its answers | ✅ proven: chip RES = Osmocom XRES |
| SIM contacts, so a phone or modem can talk to it (ISO 7816 via BIO) | ⏭ next step |
| Full USIM file set a phone reads at start-up | ⏭ next step |
| Operator loads IMSI + K + OPc into its core (e.g. Open5GS) | ⏭ next step (the station already holds them after unsealing) |
| 5G subscriber-ID hiding (SUCI) | ⏭ optional for private networks |

It will **not** work on public operators' networks: they accept only SIMs they issue, with their own keys.

Where this leads (robotics, logistics, IoT, healthcare) and what each field still needs: [docs/applications.md](docs/applications.md).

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

- **Developer-mode board.** At boot the key is the **public 3GPP test value**. `sim provision` replaces it with a key the chip makes itself.
- **Demo transport key.** The key that seals a new SIM key (`OpenSIM-demo-KT1`) is public in this repo, so here it protects nothing. A real operator would load its own transport key into the chip's key store, or use a key exchange.
- **Saved in app slots, not hardware key slots.** The key survives power-off in two of the keystore's application slots in RRAM, wrapped by the chip. On a developer-mode board the chip's root secret is not locked down, so this protects less than on a sealed chip. One-way counters are never written. Session counts (accepted, refused) start again at 0 after power-off.
- **One board.** Every "new SIM" on the bench is the same Dabao, retired and issued again.
- **Two processes, one CPU.** The key is in its own process, kept apart by the MMU. That protects it from the other software on the chip; it does not protect against physical attacks on the chip, and the kernel can still see every process.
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
docs/                opensim.md (premise), glossary.md (terms), video.md (script), applications.md (fields + gaps), integrations.md (Osmocom, API), dev.md (board workflow), NEXT-STEPS.md (plan)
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
