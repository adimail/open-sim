<a href="https://adimail.github.io/open-sim/">
  <img src="docs/assets/header.jpg" alt="Open SIM: the SIM you can check. Open code, open key handling, and a chip whose design is public." width="100%">
</a>

<p align="center">
  <b>Open SIM</b>: a SIM's 3GPP authentication, running as Rust firmware on open silicon. Support for the SIM contacts comes next.
</p>

<p align="center">
  <a href="https://adimail.github.io/open-sim/"><img alt="Website" src="https://img.shields.io/badge/website-adimail.github.io%2Fopen--sim-0d0d0d?style=flat-square"></a>
  <a href="https://github.com/betrusted-io/xous-core/blob/main/README-baochip.md"><img alt="Chip: Baochip-1x" src="https://img.shields.io/badge/chip-Baochip--1x%20(Dabao)-a6f23a?style=flat-square&labelColor=0d0d0d"></a>
  <img alt="RISC-V" src="https://img.shields.io/badge/RISC--V-RV32IMAC%20·%20350%20MHz-283272?style=flat-square">
  <a href="https://github.com/betrusted-io/xous-core"><img alt="OS: Xous" src="https://img.shields.io/badge/OS-Xous%20microkernel-6d3fd6?style=flat-square"></a>
  <img alt="Rust" src="https://img.shields.io/badge/firmware-Rust-b7410e?style=flat-square&logo=rust&logoColor=white">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-0d0d0d?style=flat-square"></a>
  <br>
  <img alt="3GPP Milenage" src="https://img.shields.io/badge/3GPP-TS%2035.206%20Milenage-d0359b?style=flat-square">
  <img alt="Test Set 1" src="https://img.shields.io/badge/TS%2035.208%20Test%20Set%201-exact%20match-2e7d32?style=flat-square">
  <img alt="Osmocom" src="https://img.shields.io/badge/Osmocom%20challenges-5%2F5-2e7d32?style=flat-square">
  <img alt="Raspberry Pi" src="https://img.shields.io/badge/bench-Raspberry%20Pi%204B-c51a4a?style=flat-square&logo=raspberrypi&logoColor=white">
</p>

<p align="center">
  <a href="https://adimail.github.io/open-sim/"><b>Website</b></a> ·
  <a href="https://adimail.github.io/open-sim/how-it-works/"><b>How it works</b></a> ·
  <a href="docs/assets/open-sim-demo.mp4"><b>Demo video</b></a> ·
  <a href="SETUP.md"><b>Setup guide</b></a> ·
  <a href="docs/firmware-context.md"><b>Firmware reference</b></a> ·
  <a href="docs/glossary.md"><b>Glossary</b></a> ·
  <a href="docs/applications.md"><b>Applications</b></a>
</p>

---

Every phone proves who it is with a secret key locked inside a SIM, and nobody outside a few vendors can check the chip that holds that key. **Open SIM runs a SIM's authentication on the Baochip-1x**, a chip whose design is published down to the RTL (its circuit source code). Today a Raspberry Pi plays the phone and the network and talks to the chip over USB; a modem can't use it yet, because the SIM contacts (ISO 7816) are the next step.

It follows the 3GPP standard (Milenage on the CPU's AES instructions), so like every SIM it refuses **fake networks** and **replayed** challenges. **The new part is how the key is handled:** it is **generated in the chip** by the hardware random generator, held only in an **MMU-isolated vault process**, stored only **wrapped by the chip's keystore**, and sent out only in sealed form. The SIM draws its own verdict on an OLED wired to the chip.

**Built for** operators of **private 4G/5G networks** (factories, ports, campuses, hospitals, labs) who issue their own SIMs but must still trust a closed chip.

## At a glance

|                      | What we show                                                                                                                                                               | Proof                                                                    |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **Works**            | A Raspberry Pi bench issues, registers and tests a SIM running on the Dabao board, end to end                                                                             | 5/5 scenarios on the board; bench run **PASSED 4/4**; survives power-off |
| **New**              | Key handling (the authentication checks are standard on every SIM). The key is **generated in the chip**, kept in an **MMU-isolated vault**, **wrapped by the keystore**, and sent out only sealed. Every layer can be inspected: firmware, OS and silicon | Key made in the chip, sealed, installed, then a successful login         |
| **Open**             | All source here: chip firmware (Rust) and bench (Python). Anyone with a Dabao board can reproduce it                                                                | [Reproduce it](#reproduce-it), [SETUP.md](SETUP.md)                      |
| **Uses the silicon** | AES instructions, TRNG, MMU + Xous processes, keystore, RRAM, I2C, USB, all on one chip. BIO drives the real SIM wire next; IRIS lets anyone check the die                       | [The whole chip, mapped](#the-whole-chip-mapped)                         |

---

## The hardware

<table>
  <tr>
    <td width="50%"><img src="docs/assets/hardware/bench.jpg" alt="The bench: a Raspberry Pi 4B wired over USB to the Dabao board on a breadboard, with the SSD1306 OLED beside it"></td>
    <td width="50%"><img src="docs/assets/hardware/dabao.jpg" alt="The Dabao board close up: the Baochip-1x, its PROG and RESET buttons and the USB-C connector"></td>
  </tr>
  <tr>
    <td><b>The bench.</b> The Raspberry Pi plays the phone and the network and talks to the Dabao over USB. The OLED on the right is wired to the chip's I2C pins.</td>
    <td><b>The Dabao.</b> The Baochip-1x runs the SIM: Xous, the shell, and the vault process that holds the key.</td>
  </tr>
  <tr>
    <td><img src="docs/assets/hardware/dabao-oled.jpg" alt="The OLED showing KEY MADE: a new key born in this chip, with its fingerprint"></td>
    <td><img src="docs/assets/hardware/oled-blocked.jpg" alt="The OLED showing BLOCKED: a replayed login refused by the SIM"></td>
  </tr>
  <tr>
    <td><b>Key made.</b> The SIM's own screen after <code>sim provision</code>: a new key from the chip's random generator, shown only by its fingerprint.</td>
    <td><b>Blocked.</b> The SIM refusing a replayed login during the Osmocom run. The verdict comes from the chip, not the Pi.</td>
  </tr>
</table>

## See it

<table>
  <tr>
    <td width="50%"><img src="docs/assets/screenshots/setup.jpg" alt="Setup: choose the network core (Osmocom OsmoHLR), MCC and MNC, and whether the core stores OPc or OP"></td>
    <td width="50%"><img src="docs/assets/screenshots/bench-issue-key.jpg" alt="Issue key: a new key made in the chip; only its fingerprint and a sealed copy leave the chip"></td>
  </tr>
  <tr>
    <td><b>Setup.</b> Done once per bench: confirm the link to the board, then choose the network core and its country and network codes.</td>
    <td><b>Issue key.</b> The chip's TRNG makes a fresh 128-bit key. Only its fingerprint (<code>5d73ae</code>) and a sealed copy leave the chip; the network unseals it and checks the fingerprint matches.</td>
  </tr>
  <tr>
    <td><img src="docs/assets/screenshots/bench-verify.jpg" alt="Verify: acceptance test passed 4/4, the exchange decoded step by step, and the test certificate"></td>
    <td><img src="docs/assets/screenshots/bench-connect.jpg" alt="Connect: a sealed record for the network core, then the core logs in to the chip"></td>
  </tr>
  <tr>
    <td><b>Verify.</b> The SIM accepts its own network and refuses a fake base station, a replay and a wrong-key network. Every step of the exchange is decoded, and the result becomes a certificate.</td>
    <td><b>Connect.</b> The station builds a sealed record for the network core (Osmocom OsmoHLR here). The core gets the key only sealed, then logs in to the chip itself.</td>
  </tr>
</table>

---

## Choice of chip: the Baochip-1x

A SIM exists to protect one secret key. With a commercial SIM you take the vendor's word that the chip does that. The Baochip-1x is the first chip we could find where **each thing a trustworthy SIM depends on is open and on one die**:

| A trustworthy SIM needs…                              | Commercial SIM chip | Typical open MCU (ESP32, RP2040, STM32)       | **Baochip-1x**                                                  |
| ----------------------------------------------------- | ------------------- | --------------------------------------------- | --------------------------------------------------------------- |
| A hardware design you can read                        | Secret, under NDA   | Closed silicon                                | **RTL published**                                               |
| A way to check the chip in your hand _is_ that design | Not possible        | Not possible                                  | Package made for **IRIS** infrared die inspection               |
| An OS that keeps the key away from parsing code       | Closed JavaCard OS  | No process isolation (no MMU, at most an MPU) | **MMU + Xous**: one process per service                         |
| A real random source for keys                         | Black box           | Varies, often undocumented                    | On-chip **TRNG**                                                |
| Fast, standard crypto                                 | Black box           | Varies                                        | **AES instructions** in the CPU (RISC-V Zkn)                    |
| Key storage tied to _this_ chip                       | Black box           | External flash, readable                      | **Keystore** + **RRAM**, keys wrapped by the chip's root secret |
| Exact pin timing for the SIM wire (ISO 7816)          | Fixed UART          | Bit-bang or PIO                               | **BIO**: 4 programmable I/O cores at 700 MHz                    |

We do not claim the SIM is unhackable. We claim that **every layer a SIM depends on can be inspected**, and we know of no other SIM that runs on a chip like this.

---

## Architecture

### The big picture

<p align="center"><img src="docs/assets/big-picture.png" alt="The big picture: a private 4G/5G operator's authentication centre challenges the subscriber device, the Baochip-1x SIM answers only if the network is genuine and the challenge is fresh, and refuses fake base stations" width="100%"></p>

The network sends a challenge, the device passes it to the SIM as a standard APDU, and the SIM answers only if every check passes. A fake base station gets refused on the chip, and the verdict appears on the chip's own screen.

### The system as built

<p align="center"><img src="docs/assets/project-architecture.png" alt="Open SIM architecture: operator laptop, Raspberry Pi bench, Dabao with shell and sim-vault processes on Xous, AES, TRNG, keystore, RRAM, I2C OLED" width="100%"></p>

Each part connects to the next over a single link:

| Part                   | Plays the role of                                   | Runs                                                                               |
| ---------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------------- |
| **Dabao (Baochip-1x)** | **The SIM**                                         | Rust firmware on Xous: two processes, `baochip` (shell) and `sim-vault` (the SIM)  |
| **Raspberry Pi 4B**    | **The phone + the network's authentication centre** | Python: Milenage, challenges, the 4-step provisioning bench, web UI, read-only API |
| **Laptop browser**     | **The operator**                                    | The bench page at `http://<pi>:5000`                                               |

The Pi talks to the chip over **USB serial** with the **same APDUs** (smart-card commands) a phone sends over SIM contacts.

### Inside the chip

<p align="center"><img src="docs/assets/inside-the-chip.png" alt="Inside the Baochip-1x: shell process and vault process separated by the MMU with a single connection, keystore RRAM slots 1000 and 1001, the OLED verdict, and the chip blocks the SIM relies on" width="100%"></p>

The key is held only in the vault process, behind the MMU. The shell holds the only connection to it, lends it one 4 KiB page per command, and never sees the key. What survives power-off is stored only wrapped by a key derived from the chip's own root secret.

#### The whole chip, mapped

| Baochip-1x block                    | What Open SIM uses it for                                                            | Where                    | Status                           |
| ----------------------------------- | ------------------------------------------------------------------------------------ | ------------------------ | -------------------------------- |
| **RISC-V core** (RV32IMAC, 350 MHz) | Runs the SIM: files, APDUs, AUTHENTICATE                                             | `usim.rs`                | On the board                     |
| **AES instructions** (RISC-V Zkn)   | Milenage f1–f5\*, key fingerprint (KCV), sealing new keys                            | `milenage.rs`, `keys.rs` | On the board (`sim aes-check`)   |
| **TRNG** | Every new SIM key (`sim provision`); stuck-output check | `vault.rs`, `keys.rs` | On the board |
| **MMU + Xous**                      | Key lives only in `sim-vault`; the shell never sees it; vault accepts one connection | `src/bin/sim-vault/`     | On the board (`VAULT 9 SHELL 8`) |
| **Keystore**                        | Wraps the key under a key derived from the chip's root secret                        | `persist.rs`             | On the board                     |
| **RRAM** (4 MiB)                    | Wrapped key, IMSI and replay counter survive power-off (app slots 1000/1001)         | `persist.rs`             | On the board                     |
| **I2C** (PB11/PB12)                 | SSD1306 OLED: the SIM's own verdict, written by the chip                             | `oled.rs`, `screen.rs`   | On the board                     |
| **USB 2.0**                         | CDC serial link to the Pi; UF2 flashing                                              | `usb-bao1x`              | On the board                     |
| **BIO** (4 × 700 MHz I/O cores)     | The real ISO 7816 SIM wire, so a modem can use it                                    | planned                  | Next                             |
| **IRIS-ready package**              | Anyone can image the die and compare it with the RTL                                 | hardware property        | By design                        |

---

## Firmware overview

```
 USB serial  ──►  shell process (baochip)          ──lend 1 page──►  sim-vault process  (= the SIM)
 "sim apdu …"     console · `sim` command · OLED      (Xous IPC)        USIM files + APDUs
                  never holds the key           ◄──reply in page──     Milenage on AES instructions
                  draws the verdict on the OLED                         MAC + SQN checks, AUTS
                                                                        TRNG → new key · keystore → RRAM
```

The SIM logic is kept separate from the hardware. Every SIM file in `src/cmds/sim_cmd/` is plain Rust with no Xous dependency; only the vault process touches the TRNG, keystore and RRAM.

| File                                                                                      | Job                                                                                                                                         |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| [`milenage.rs`](src/cmds/sim_cmd/milenage.rs)                                             | 3GPP TS 35.206 Milenage: f1, f1\*, f2–f5, f5\*                                                                                              |
| [`usim.rs`](src/cmds/sim_cmd/usim.rs)                                                     | SIM files (MF `3F00`, ICCID `2FE2`, IMSI `6F07`), SELECT / READ BINARY / AUTHENTICATE, constant-time MAC check, replay check, text protocol |
| [`keys.rs`](src/cmds/sim_cmd/keys.rs)                                                     | Key fingerprint (KCV) and sealing a chip-made key for the operator                                                                          |
| [`persist.rs`](src/cmds/sim_cmd/persist.rs)                                               | What survives power-off: never the plain key                                                                                                |
| [`vault.rs`](src/cmds/sim_cmd/vault.rs) · [`vault_api.rs`](src/cmds/sim_cmd/vault_api.rs) | The vault's logic, and the one-page shell ↔ vault format                                                                                    |
| [`sim-vault/main.rs`](src/bin/sim-vault/main.rs)                                          | The vault process on real hardware: TRNG, keystore, message loop                                                                            |
| [`screen.rs`](src/cmds/sim_cmd/screen.rs) · [`sim_cmd.rs`](src/cmds/sim_cmd.rs)           | OLED text built only from the SIM's own reply                                                                                               |

## Security checks and key handling

<p align="center"><img src="docs/assets/security.png" alt="Security: every AUTHENTICATE runs Milenage on hardware AES, checks MAC-A in constant time and the sequence number for freshness; refuses with 98 62 or DC 0E plus AUTS; key lifecycle born, sealed, installed, proven, retired" width="100%"></p>

| Check, in order | If it fails | The SIM replies | Its OLED says |
|---|---|---|---|
| **Is this our network?** MAC-A recomputed with the CPU's AES instructions, compared in constant time | Fake base station, or a network without the key | `98 62` | `FAKE NETWORK BLOCKED` |
| **Is the challenge new?** SQN must be strictly higher than the last accepted one (simplified, see below) | Recorded challenge played again | `DC 0E` + AUTS (resync token) | `REPLAY BLOCKED` |
| Both pass | | `DB 08` RES + CK + IK, new SQN saved | `LOGIN OK` |

**Every SIM** performs these checks under 3GPP TS 33.102. We implement them as the standard specifies; we did not invent them. One simplification: our replay check keeps **one** counter and accepts only a strictly higher SQN. Real SIMs keep the array of recent SQNs from TS 33.102 Annex C, so challenges that arrive slightly out of order are still accepted.

### Key lifecycle

| Step             | Command                          | What happens                                                      |
| ---------------- | -------------------------------- | ----------------------------------------------------------------- |
| 1. **Born**      | `sim provision`                  | The TRNG makes a fresh 128-bit key, inside `sim-vault` only       |
| 2. **Sealed**    | reply `PROV KI_FP 6a3244 SEALED 9F…` | Only `AES(transport key, Ki)` + fingerprint leave the chip        |
| 3. **Installed** | bench                            | The network unseals it and checks the fingerprint                 |
| 4. **Proven**    | acceptance test                  | Login with the new key passes; the old key is refused             |
| 5. **Kept**      | power-off                        | Key wrapped by the keystore in RRAM, with IMSI and replay counter |
| 6. **Retired**   | `sim test-key`                   | Slots wiped; back to the public test key                          |

**Transport key.** The key that seals a new Ki (`OpenSIM-demo-KT1`) is a **demo constant**, compiled into both the firmware and the Pi, and public in this repo: anyone who reads the repo can unseal. In a real deployment the operator and the SIM issuer agree a transport key per batch out of band (as SIM factories do today with encrypted output files), or the chip and the operator derive it with a key agreement (ECDH), so it never ships in source.

The bench and dashboard show only the **fingerprint** (key check value: first 3 bytes of `AES(Ki, 0)`), which reveals no key bits.

---

## Proof

| Check                                                              | Result                                                           |
| ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| **3GPP TS 35.208 Test Set 1** on the chip's AES instructions       | Exact: `DB08 A54211D5E3BA50BF 10 B40BA9A3…F8CB 10 F769BCD7…3441` |
| **Independent core: Osmocom** `osmo-auc-gen` builds the challenges | 5/5 on the board, chip RES = Osmocom XRES (`e6a719007ee83a86`)   |
| Demo scenarios on the board (`login.py all`)                       | 5/5                                                              |
| Bench end to end: Detect, Issue, Register, Verify                  | PASSED 4/4                                                       |
| Power-off: same key + counter after RESET                          | Same, twice                                                      |
| **Hardware AES really used:** `sim aes-check` runs in the vault, times 20,000 AES blocks on the CPU's AES instructions (`aes::zkn::Aes128`) vs the software AES (`aes::soft::Aes128Soft`) | See below |

`sim aes-check` (on the board) replies with one line: which AES type the vault's Milenage is built on, the time for 20,000 blocks on each, the speed-up, the FIPS-197 known answer, that both give the same output, and Test Set 1's RES. On a laptop the same `aes::Aes128` is software AES; on the chip the `bao1x` build picks `aes::zkn::Aes128`, which runs on RISC-V Zkn AES instructions.

4G and 5G networks use the same login algorithm (Milenage), so the same SIM logic serves both.

---

## Reproduce it

**You need:** a Dabao board · a Raspberry Pi 4B (or any laptop) · an SSD1306 128×64 I2C OLED (optional) · 4 jumper wires · a USB cable.

Full step-by-step guide with checks and fixes: **[SETUP.md](SETUP.md)**.

**1 · Wire the OLED** (3.3 V only): SCL to `PB11`, SDA to `PB12`, VCC to `3.3V`, GND to `GND`.

**2 · Build the firmware** (Rust + the Xous target, see [SETUP.md](SETUP.md)):

```sh
bash tools/build-apps.sh          # Windows: powershell -ExecutionPolicy Bypass -File tools\build-apps.ps1
```

It builds **both** programs (`baochip` + `sim-vault`) into one `apps.uf2`.

**3 · Flash:** press RESET (or hold PROG while plugging in). When the `BAOCHIP` drive appears, copy `apps.uf2` to it, then type `boot` in the bootloader console.
First time only: also copy `loader.uf2` + `xous.uf2` from [ci.betrusted.io/latest-ci/baochip/dabao](https://ci.betrusted.io/latest-ci/baochip/dabao/) matching xous-core rev `19bdc467`.

**4 · Check the chip** in a serial monitor:

```text
sim info                  → IMSI 001010000000001 KI_FP 7d2ed9 SQN … KEY test … VAULT 9 SHELL 8
sim apdu 00A4000402 6F07  → R 9000
sim apdu 00B0000009       → R 080910100000000010 9000
```

**5 · Run the network + bench** (Pi or laptop, Python 3.11+, [uv](https://docs.astral.sh/uv/)):

```sh
cd pi && uv sync
uv run python boot_chip.py        # sends `boot` once if the board is in bootloader mode
uv run python login.py all        # 5 scenarios → 5/5
bash run_dashboard.sh             # bench on http://<pi-ip>:5000
```

On a laptop add `--port COM8` (Windows) or `--port /dev/cu.usbmodem…` (Mac). On the Pi use a black USB 2.0 port.

---

## Usage

<details open>
<summary><b>On the chip</b>: the <code>sim</code> command (one line in, one line out)</summary>

| Send                             | Reply                                                                               |
| -------------------------------- | ----------------------------------------------------------------------------------- |
| `sim info`                       | `IMSI … KI_FP <fp> SQN … KEY test\|chip SAVED … VAULT <pid> SHELL <pid>`            |
| `sim apdu <hex>`                 | `R [data] <SW>`, e.g. `R DB08… 9000`, `R 9862`, `R DC0E…`                           |
| `sim provision`                  | `PROV KI_FP <fp> SEALED <32 hex>`: new key from the TRNG                            |
| `sim imsi <15 digits>`           | `OK`: write the subscriber number (admin)                                           |
| `sim aes-check`                  | `AES HW aes::zkn::Aes128 … ms \| SW aes::soft::Aes128Soft … ms \| x… \| FIPS197 ok \| SAME ok \| TS1 RES … ok` |
| `sim summary`                    | `S OK <n> MAC <n> REPLAY <n>`: the SIM's own counts                                 |
| `sim trace`                      | `T MAC OK\|BAD … RESULT ACCEPT\|FAKE\|REPLAY`: what the SIM checked (verdicts only) |
| `sim detect` · `sim screen`      | Show `SIM READY` · read back the OLED text                                          |
| `sim admin` · `sim admin <answer>` | `ADM CHALLENGE <32 hex>` · `OK`; the next command (`imsi`, `provision` or `test-key`) runs only if the answer is a MAC under the transport key over the challenge and **that exact command** |
| `sim test-key`                   | Retire the key (admin)                                                              |

</details>

<details>
<summary><b>On the Pi</b>: scenarios, Osmocom and the API</summary>

```sh
uv run python login.py identity|login|replay|fake|wrongkey|all    # one scenario or all five
uv run python login.py provision                                  # chip makes a key, network installs it, logs in
uv run python login.py --network osmocom all                      # challenges from Osmocom's osmo-auc-gen
curl http://<pi>:5000/api/v1/sim          # identity + fingerprint
curl http://<pi>:5000/api/v1/subscribers  # issued SIMs, fingerprints only
```

</details>

---

## Repository

```
src/
  cmds/sim_cmd/        the SIM's pure logic: milenage, usim, keys, persist, vault, screen
  cmds/sim_cmd.rs      `sim` command (shell side) + OLED verdict
  cmds/oled.rs         SSD1306 driver over I2C
  bin/sim-vault/       the vault: the SIM in its own Xous process
pi/                    network, phone link, bench, dashboard (Python, uv)
tools/                 build-apps.sh / .ps1, Pi helpers
docs/                  firmware reference, setup, glossary, applications, integrations
```

## Limitations

- **USB only, for now.** The Pi stands in for the phone and the network, sending the same APDUs a phone sends, over USB serial. A modem can't use it today. Driving the ISO 7816 contacts with BIO is the next step.
- **Anyone holding our board can read the key today.** Our Dabao runs in **developer mode**: it accepts any image signed with Baochip's public developer key. So whoever holds the board can reflash it with their own developer image, which gets the same keystore and app slots, and read the keys. **The fix** (not done on our only board): the operator signs the firmware with its **own keys**, gets a `boot1` signed by Baochip and countersigned by itself, so the chip's "collateral" keys (which the key derivation must use) survive only for that firmware, and runs **`lockdown`** to revoke the developer key. Then only operator-signed firmware boots, and any other image finds the keys erased. Baochip's security model: [README-baochip.md](https://github.com/betrusted-io/xous-core/blob/main/README-baochip.md#security-model).
- **Demo transport key.** Public in this repo (see [key lifecycle](#key-lifecycle)).
- **Simplified replay check.** One counter, strictly higher SQN; not the full TS 33.102 Annex C array.
- **One CPU.** The MMU separates the key from other software, not from physical attacks or the kernel.
- **Private networks only.** Public operators accept only SIMs they issue.

## Board safety

We have one board, so: never update boot1; never run `lockdown`, `ifr`, `boardtype` or `altboot`; never write RRCAR, the IFR or one-way counters; never unplug while flashing; **3.3 V only** on the pins. Pace input to the Xous console (~2 ms per character; `pi/sim_link.py` does this).

## Credits

Built for the **CrossBar Dabao Open Hardware hackathon**, on the [Baochip-1x](https://github.com/betrusted-io/xous-core/blob/main/README-baochip.md) and [Xous](https://github.com/betrusted-io/xous-core) by bunnie and the betrusted team. Prior art: [onomondo-uicc](https://github.com/onomondo/onomondo-uicc), [SIMtrace2](https://osmocom.org/projects/simtrace2), esp32-euicc. Specs: 3GPP TS 35.206 / 35.207 / 35.208 (Milenage), TS 31.102 (USIM), TS 33.102 (3G security).

## License

[MIT](LICENSE). Firmware, bench and docs are free to use, change and share.
