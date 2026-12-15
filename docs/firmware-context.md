# Open SIM: firmware, chip and architecture

A reference for anyone (or any agent) picking up the Open SIM firmware later. It describes
the chip code, the hardware it runs on, how the pieces talk, and what is proven. Snapshot
of `master` at commit `d6a722f` (15 Dec 2026). The firmware and Pi code live on `master`;
paths below are relative to that branch.

---

## 1. What Open SIM is

Open SIM runs a SIM's authentication on an open-design chip. The **Dabao** board (the **Baochip-1x**
microcontroller) runs the SIM side: it holds the subscriber's secret key, runs the 3GPP
**Milenage** authentication on the CPU's AES instructions (RISC-V Zkn), refuses fake networks and replayed
challenges, and shows its own verdict on an OLED wired to the chip. A **Raspberry Pi 4B**
plays the phone and the network's authentication centre, over USB: a modem can't use the
board until the ISO 7816 SIM contacts are done (next step).

**Built for:** operators of private 4G/5G networks (factories, ports, campuses, labs,
hospitals) who issue their own SIMs but must otherwise trust a closed chip.

**The claim:** every layer a SIM depends on (code, key handling, chip design) can be
inspected. We do not claim that the chip is unhackable.

---

## 2. Hardware

| Part | Detail |
|---|---|
| Chip | **Baochip-1x**: RISC-V at 350 MHz, MMU, 4 BIO pin coprocessors (700 MHz), 4 MiB ReRAM, 2 MiB SRAM, TRNG, AES instructions (RISC-V Zkn), keystore, one-way counters. Design published down to the RTL; package designed for IRIS infrared inspection |
| Board | **Dabao**. Pins are **3.3 V only** |
| Buttons | **PROG** is nearest the USB connector; **RESET** is farthest |
| Screen | SSD1306 128×64 OLED on I2C: SCL **PB11**, SDA **PB12**, 3.3 V, GND. Address 0x3C or 0x3D (probed) |
| Host | Raspberry Pi 4B (Debian 13), Dabao on a **USB 2.0 (black)** port, seen as `/dev/ttyACM0` |

### Board modes

| | Bootloader mode | Run mode |
|---|---|---|
| What runs | Bootloader; accepts new code | Xous kernel + the apps |
| Shows up as | `BAOCHIP` USB drive (looks empty: normal) + serial console | Serial console only |
| Enter | Power-up default, or RESET | `boot` in the bootloader console, or one PROG press |

Ports differ by computer: Windows COM7 (bootloader) / COM8 (run); Mac `/dev/cu.usbmodem…`;
Pi `/dev/ttyACM0` in both modes.

### Safety rules (we have one board)

- Never update **boot1**.
- Never run `lockdown`, `ifr`, `boardtype`, `altboot` (or `self_destruct`) in the
  bootloader console. Only `boot` and read-only commands.
- Never write **RRCAR**, the **IFR** or **one-way counters** (they wear out after ~10,000 writes).
- Never unplug while files are copying to the drive.
- Never connect 5 V to the Dabao's pins.
- Never store or show the real Ki in the clear. Show only its fingerprint (KCV).

### Rules learned on the board

1. **Pace input to the chip:** one character every ~2 ms. The Xous USB console at this
   revision freezes when long lines arrive in one burst (died after 7–13 long lines).
   A frozen board needs RESET, then `boot`.
2. **Send `boot` once,** about 5 s after the bootloader port appears. Rapid retries can wedge
   the bootloader console; then RESET.

Also: the OLED is opened **once** per boot and reused. Every `Oled::new()` opens an I2C
connection that is never closed; repeated opens froze the console.

---

## 3. Software stack on the chip

- **OS:** Xous, a Rust microkernel. Every process has its own MMU-enforced address space;
  processes talk by message passing, and services are found through the name server (xns).
- **Kernel revision:** xous-core **`19bdc467`** (`19bdc46729c7c8ebe8842d3573f9146632ad0a5a`).
  Every xous-core dependency in `Cargo.toml` is pinned to that rev, and it must match the
  `loader.uf2` + `xous.uf2` on the board (images: https://ci.betrusted.io/latest-ci/baochip/dabao/).
- **Target:** `riscv32imac-unknown-xous-elf` (`.cargo/config.toml`). The Xous add-on target
  comes from github.com/betrusted-io/rust/releases and must match the exact rustc version
  (CI uses Rust **1.100.1**, xous-tools **0.1.2**).
- **Crate:** `baochip`, two binaries packed into one `apps.uf2`:

| Binary | Source | Role |
|---|---|---|
| `baochip` | `src/main.rs` | The shell: USB serial console, command dispatch, OLED, forwards `sim …` to the vault |
| `sim-vault` | `src/bin/sim-vault/main.rs` | The SIM itself, in its own process: key, Milenage, TRNG, keystore slots |

Key dependencies: `bao1x-hal`, `bao1x-hal-service` (TRNG, HAL), `bao1x-api` (I2C),
`keystore` (RRAM app slots + key wrapping), `aes` (AES instructions, `aes::zkn::Aes128`, with feature `bao1x`),
`usb-bao1x` (USB serial console), `bio-lib`, `xous-names`, `ticktimer`, `log-server`.
`getrandom` is patched to the xous-core rev.

---

## 4. Architecture

```
 Network side (Pi, Python)          USB serial (text, paced 2 ms/char)        Dabao (Baochip-1x, Xous)
 ┌───────────────────────┐          ┌────────────────────────────┐          ┌──────────────────────────────────────┐
 │ network.py  AuC       │  RAND,   │ sim_link.py  "the phone"   │ sim apdu │ shell process (baochip)              │
 │  Milenage, SQN, AUTS  │──AUTN──► │  one line out, one line in │ ───────► │  console, `sim` cmd, OLED driver     │
 │ osmocom.py  (alt AuC) │          │  ignores non-reply lines   │          │        │ lend 1 page (4 KiB)          │
 │ station.py  bench     │ ◄─RES─── │                            │ ◄─────── │        ▼                             │
 │ login.py    scenarios │          └────────────────────────────┘  R …    │ vault process (sim-vault)            │
 └───────────────────────┘                                                  │  Usim: files, APDUs, AUTHENTICATE    │
                                                                            │  Milenage on AES instructions        │
                                                                            │  TRNG → new Ki; keystore slots       │
                                                                            └──────────────────────────────────────┘
                                                                              OLED shows the SIM's own verdict
```

### Process isolation (the vault)

- The key exists **only in the vault process**. The shell never holds it; the MMU keeps
  the vault's memory private.
- The vault registers the name `_Open SIM vault_` with **a connection limit of 1**. The shell
  connects at start-up (retrying up to 3 s), so it takes that single connection and no other
  process can ever reach the SIM.
- One IPC op, `OP_COMMAND = 0`: a **mutable lend of one 4096-byte page**. Format
  (`vault_api.rs`): 2-byte little-endian length, then UTF-8 text. The shell writes the
  `sim …` arguments, the vault overwrites the same page with its one-line reply.
- The vault sets up the TRNG and keystore **before** registering its name. If either hangs,
  the shell never finds the vault and answers `ERR no vault process` after 0.5 s, instead of
  blocking forever on a lend that is never received.
- `sim info` ends with `VAULT <pid> SHELL <pid>` as evidence of the two processes
  (on the board: `VAULT 9 SHELL 8`).
- Building with only the shell (e.g. the VS Code sidebar's Build) gives `ERR no vault process`
  on every `sim` command. Use `tools/build-apps.sh`.

### Pure modules (the testing rule)

All SIM logic lives in files with **no Xous dependencies**, compiled both into the firmware
and, via `#[path]`, into `host-tests/` on the laptop. Write and test logic there before
flashing.

| File (`src/cmds/sim_cmd/`) | Pure | Runs in | What |
|---|---|---|---|
| `milenage.rs` | ✅ | vault | 3GPP TS 35.206 f1, f1\*, f2–f5, f5\* |
| `keys.rs` | ✅ | vault | Key check value (fingerprint), sealing, stuck-TRNG check, demo transport key |
| `usim.rs` | ✅ | vault | Files, APDUs, AUTHENTICATE, text protocol, counters, trace |
| `persist.rs` | ✅ | vault | Slot layout for what survives power-off |
| `vault.rs` | ✅ | vault | Owns the `Usim`; provisioning, load/save/wipe via a `Platform` trait |
| `vault_api.rs` | ✅ | both | Page format between the shell and the vault |
| `screen.rs` | ✅ | shell | OLED text, built only from the SIM's own reply |
| `display.rs` | ✅ | shell | OLED pictures: power-up stag, a card per SIM event, idle pages of the SIM's own facts |
| `../sim_cmd.rs` | ✗ | shell | `sim` command: forwards to the vault; screen thread draws the OLED |
| `src/bin/sim-vault/main.rs` | ✗ | vault | `Platform` impl on real hardware + message loop |

`vault::Platform` is the interface between the logic and the hardware: `random` (4 TRNG words),
`read_slot` / `write_slot` (32-byte keystore app slots), `wrap` / `unwrap` (keystore key
wrapping), `pid`. On the chip it is backed by `bao1x_hal_service::trng::Trng` and
`keystore::Keystore::new_key(&xns, "opensim-ki")`; in tests by an in-memory stand-in.

### Other shell commands

`src/cmds.rs` registers: `echo`, `ver`, `oled`, `say <text>`, `test`, `trng` (`trng key`,
`trng toy`, `trng pump`; helpers in `trng_cmd/simkey.rs`), `sim`, `usb`, `i2cdetect`,
`ws2812`, `touch`, and `aes` tests behind the `aestests` feature. `trng key` prints a raw
128-bit key **for the demo only**, and its old `first4…last4` fingerprint leaks 32 key bits.
The real SIM path uses the KCV.

---

## 5. The SIM (`usim.rs`)

### Identity and files (read-only, in code)

| File | FID | Content |
|---|---|---|
| MF (root folder) | `3F00` | none |
| EF_ICCID | `2FE2` | `98 10 00 00 00 00 00 00 00 F1` (ICCID 8901000000000000001F, nibble-swapped) |
| EF_IMSI | `6F07` | `08 09 10 10 00 00 00 00 10` = IMSI **001010000000001** (MCC/MNC 001/01, the test network) |

`sim imsi <15 digits>` rewrites EF_IMSI (`imsi_to_ef`: length 8, first digit with parity
nibble 9, the rest nibble-swapped, per 3GPP TS 31.102).

### APDUs (CLA must be `00`, else `6E00`)

| Command | APDU | Replies |
|---|---|---|
| SELECT | `00 A4 00 04 02 <FID> [Le]` | `9000`; `6A82` not found; `6A86` bad P1; `6700` bad length |
| READ BINARY | `00 B0 <off hi> <off lo> [Le]` | `<data> 9000`; `6986` nothing / MF selected; `6B00` bad offset; `6A86` SFI read |
| AUTHENTICATE (3G) | `00 88 00 81 22 10 <RAND 16> 10 <AUTN 16> [Le]` | see below |
| anything else | | `6D00` |

Simplification: the full response is returned directly (no `61xx` / GET RESPONSE).

### AUTHENTICATE logic

`AUTN = (SQN ⊕ AK) ‖ AMF ‖ MAC-A`.

1. Compute RES, CK, IK and AK with `f2345(RAND)`. Unmask SQN = AUTN[0..6] ⊕ AK.
2. Recompute XMAC = f1(RAND, SQN, AMF). Compare to AUTN[8..16] in **constant time**.
   If they differ, reply **`98 62`** (fake network or wrong key); counts as `MAC`.
3. If SQN ≤ the highest accepted SQN, it is a replay: reply **`DC 0E <AUTS 14> 90 00`**, where
   `AUTS = (SQN_ms ⊕ AK*) ‖ MAC-S` and MAC-S = f1\*(RAND, SQN_ms, AMF = `0000`).
   Counts as `REPLAY`.
4. Otherwise accept: store SQN, reply **`DB 08 <RES 8> 10 <CK 16> 10 <IK 16> 90 00`**.
   Counts as `OK`.

The SIM keeps a `Trace` of the last check (MAC ok, SQN received, previous SQN high, verdict).
It holds verdicts and counters only, **never** XMAC, AK, CK or IK.

### Milenage (`milenage.rs`)

- `OPc = AES_K(OP) ⊕ OP`; `TEMP = AES_K(RAND ⊕ OPc)`.
- `OUT_i = AES_K(rot(TEMP ⊕ OPc, r_i) ⊕ c_i) ⊕ OPc`, where rot is a left byte rotation and c_i
  is all zero but its last byte.

| i | r (bytes) | c | Gives |
|---|---|---|---|
| 1 | 8 | 0x00 | on `IN1 = SQN‖AMF‖SQN‖AMF` with TEMP added: MAC-A = OUT1[0..8], MAC-S = OUT1[8..16] |
| 2 | 0 | 0x01 | AK = OUT2[0..6], RES = OUT2[8..16] |
| 3 | 4 | 0x02 | CK |
| 4 | 8 | 0x04 | IK |
| 5 | 12 | 0x08 | AK\* = OUT5[0..6] |

The `aes` crate uses the CPU's AES instructions (RISC-V Zkn, `aes::zkn::Aes128`) on the board
and software AES on the host. `sim aes-check` (`aes_check.rs`, runs in the vault) proves it on the
board: it names the type, times 20,000 blocks on it against `aes::soft::Aes128Soft`, and checks
FIPS-197, that both agree, and Test Set 1's RES.
**OP** is the public Test Set 1 value for both the test key and chip-made keys.

### Keys

| | Value |
|---|---|
| Boot default K | 3GPP TS 35.208 Test Set 1: `465b5ce8b199b49faa5f0a2ee238a6bc` (public) |
| OP / OPc | `cdc202d5123e20f62b6d676ac72cb318` / `cd63cb71954a9f4e48a5994e37a02baf` |
| Test key fingerprint | **`7d2ed9`** |
| Fingerprint (KCV) | First 3 bytes of `AES_K(0^16)`, 6 lowercase hex. Reveals no key bits |
| Demo transport key KT | ASCII `OpenSIM-demo-KT1`, public in the repo, so it protects nothing here |
| Sealing | `AES_KT(Ki)`, one block, like a SIM factory's output file |

---

## 6. Key lifecycle

```
 1. BORN       sim provision   4 TRNG words → 128-bit Ki inside the vault. All-same bytes → `ERR trng stuck`
 2. SEALED     PROV KI_FP <fp> SEALED <32 hex>   only AES_KT(Ki) + fingerprint leave the chip
 3. INSTALLED  network unseals it, checks the fingerprint, keeps Ki in memory only
 4. PROVEN     a login with the new key succeeds; the old key is refused
 5. RETIRED    sim test-key    saved slots wiped, back to the public test key
```

Provisioning resets SQN to 0, clears the selected file, the counts and the trace, and
marks the key source `chip`. Stack copies of Ki and the TRNG words are wiped with volatile
writes (best effort; the live key sits inside the AES cipher state).

### Persistence (`persist.rs`, proven on the board)

Two 32-byte **application slots** in the keystore's on-chip RRAM:

| Slot | Layout |
|---|---|
| **1000** HEAD | `"OSIM"`(4) · version 1 (1) · IMSI 15 ASCII digits (15) · SQN 48-bit big-endian (6) · reserved (2) · CRC-32 IEEE (4) |
| **1001** KEY | length (1) · Ki **wrapped** by the keystore (AES key wrap under a key derived from the chip's root secret; 24 bytes for a 16-byte key) · zero padding |

- The plain key is never written; a copy of the RRAM is useless without this chip.
- SQN is saved too. Otherwise a power cycle would make old challenges acceptable again.
- Slots 1000/1001 sit in the keystore's **Application range (384–1920)**, reserved for user apps.
  The keystore refuses other indices, so boot keys, the IFR and counters are unreachable.
  The dabao console uses relative indices 0..123 for BIO programs, well clear.
- Only chip-made keys are saved. The header is rewritten when the IMSI changes or an
  accepted login moves SQN: **one RRAM write per accepted login**. SELECT, READ and no-op
  commands write nothing.
- **Load:** once, on the first command after boot. If both slots decode, the CRC checks out
  and the key unwraps on *this* chip, the SIM is restored (session counts start at 0).
  Anything else falls back to the test key.
- **Failure rules (all host-tested):**
  - Retire wipes the header first, so a half-done wipe can never bring the key back.
  - If saving a new key fails, the slots are wiped, so an older key never returns at power-on.
  - If saving the header fails, both are wiped, so an older SQN never returns with the key.
  - A failed wipe reports `ERR wipe failed: the saved key may return at power-on`, never `OK`.
  - `test-key <anything>` still wipes (matching is on the first word).
- `sim info` reports `SAVED yes|no`.

---

## 7. Text protocol (Pi and chip)

One line in, exactly one line out, uppercase hex. The Pi ignores lines that are not replies
(echo, logs).

| Send | Reply |
|---|---|
| `sim info` | `IMSI 001010000000001 KI_FP 7d2ed9 SQN 000000000003 KEY test SAVED no VAULT 2 SHELL 1` |
| `sim detect` | same as `info`; OLED shows `SIM READY KEY <fp>` |
| `sim apdu <hex>` | `R <data> <SW>` or `R <SW>`; spaces in the hex are allowed |
| `sim admin` | `ADM CHALLENGE <32 hex>`: a fresh random challenge from the TRNG |
| `sim admin <32 hex>` | `OK`: the answer is kept for the **very next** command, which runs only if the answer is `keys::admin_answer(KT, challenge, that exact command)` (CBC-MAC under the transport key). A wrong answer or a different command gets `ERR admin refused`. Each challenge answers once |
| `sim provision` | admin. `PROV KI_FP <6 hex> SEALED <32 hex>`, or `ERR trng` / `ERR trng stuck`; without the unlock `ERR admin required` |
| `sim test-key` | admin. `OK` (retire: public test key, wiped slots) |
| `sim imsi <15 digits>` | admin. `OK` or `ERR imsi must be 15 digits` |
| `sim summary` | `S OK <n> MAC <n> REPLAY <n>` (since the current key) |
| `sim trace` | `T MAC OK\|BAD SQN_RX <hex>\|- SQN_HI <hex> RESULT ACCEPT\|FAKE\|REPLAY`, or `T NONE` |
| `sim screen` | `SCREEN DRAWN\|NOPANEL <text>` or `SCREEN NONE -` (answered by the shell) |
| `sim aes-check` | `AES HW … \| SW … \| x… \| FIPS197 ok \| SAME ok \| TS1 RES … ok` (see section 5) |
| errors | `ERR bad hex`, `ERR no vault process`, `ERR vault did not answer`, `ERR command too long`, usage line |

`sim reset-sqn` was removed: it let anyone on USB turn replay protection off, permanently. The saved
header now rotates over 8 RRAM slots (1002–1009) and carries a MAC under a key derived from Ki
(`persist.rs`). The ring is always full (8 consecutive saves); anything else restores nothing.
A version 1 header (slot 1000, CRC only) is never trusted: after flashing this firmware, a SIM saved
by the old firmware starts on the test key and needs a new key once.

The transport key is the public demo key, so today the admin unlock guards against mistakes and
casual misuse, not against someone who reads this repo. A real operator loads its own KT.

### The SIM's own screen (`screen.rs`, `display.rs`)

The OLED text is derived **only from the SIM's reply**, so the host cannot make the SIM claim
a result. `display.rs` draws each message as a card (stage name, icon, one large word, one line
of detail) with a timeline of the session's steps. At power-up the screen shows the Open SIM stag;
after 10 s with no event it cycles through the SIM's own facts (subscriber number, key
fingerprint, counts, vault process, AES speed-up). A screen thread in `sim_cmd.rs` draws the
pictures and sends only the rows that changed.

| Reply | OLED |
|---|---|
| `R DB08…` | `LOGIN OK network verified` |
| `R 9862` | `FAKE NETWORK BLOCKED` |
| `R DC0E…` | `REPLAY BLOCKED` |
| `PROV …` | `NEW KEY <fp> MADE IN CHIP` |
| `detect` | `SIM READY KEY <fp>` |
| `imsi` OK | `IMSI SET <last 10 digits>` |
| `test-key` OK | `TEST KEY ACTIVE` |
| `summary` | `TESTED OK:<n> BLOCKED:<mac+replay>` |

With no panel attached, drawing is skipped silently; the reply stays one line.

---

## 8. The network side (Pi, `pi/`, Python)

| Module | Role |
|---|---|
| `milenage.py` | Same algorithm as `milenage.rs`, AES from `cryptography` |
| `network.py` | The authentication centre (AuC/HSS/UDM). Holds K, builds RAND + AUTN with a fresh SQN, AMF `8000` (separation bit, as for 4G), checks RES, verifies AUTS. `unseal()` opens a `PROV` line with the transport key and checks the fingerprint; the key stays in memory only |
| `osmocom.py` | Alternative AuC: challenges and XRES from Osmocom's `osmo-auc-gen` (libosmocore). Test key only, because the tool takes the key on its command line |
| `sim_link.py` | The "phone": USB serial, **2 ms per character** (`PACE_S = 0.002`), finds the Dabao by USB id on any OS, parses `R …` / `T …` |
| `login.py` | Scenarios: `identity`, `login`, `replay`, `fake`, `wrongkey`, `all`, `provision`, `testkey`; `--network osmocom`, `--fake` |
| `station.py` | Provisioning bench: Detect, Issue key, Register, Verify (acceptance: 1 genuine login, then fake base station, replay and wrong key all refused). Subscriber list on disk **without keys**, fingerprints only |
| `glassbox.py`, `walkthrough.py`, `trace.py` | Step-by-step views of one AUTHENTICATE; each step's pass/fail comes from the chip's real reply |
| `boot_chip.py` | Sends `boot` once; never any other bootloader command |
| `fake_sim.py` | Simulated SIM speaking the same protocol, for development only. Never present its output as hardware |
| `api_client.py` | Example consumer of the read-only API (`/api/v1/sim`, `/api/v1/subscribers`, fingerprints only) |

The Pi holds a copy of K, as a real operator's authentication centre does. In a real deployment
that copy is kept in the operator's data centre, not in the phone.

---

## 9. Build, flash, test

```
bash tools/build-apps.sh            # Mac/Linux/Pi; Windows: powershell -ExecutionPolicy Bypass -File tools\build-apps.ps1
```
This runs `cargo build --release --target riscv32imac-unknown-xous-elf -p baochip --features board-dabao --features bao1x --features utralib/bao1x`,
then `xous-app-uf2 --elf …/baochip --elf …/sim-vault`, which writes `apps.uf2`.

**Flash:** in bootloader mode, copy **only `apps.uf2`** to the `BAOCHIP` drive (on macOS `cp -X`,
because the drive can't store extended attributes), then type `boot`. First time on a board, also copy
`loader.uf2` + `xous.uf2` matching rev `19bdc467`.

**Chip checks** (run-mode console):

| Type | Expect |
|---|---|
| `sim info` | `IMSI 001010000000001 KI_FP 7d2ed9 SQN … KEY test …` |
| `sim apdu 00A4000402 6F07` | `R 9000` |
| `sim apdu 00B0000009` | `R 080910100000000010 9000` |
| `trng key` ×3 | 32 hex, all different |

**Tests:**
- `cd host-tests && cargo test`: **63** tests on the chip's own source files
  (usim, vault, persist, keys, display, simkey, milenage, aes_check, vault_api). Examples:
  `cargo run --example gen_auth -- <sqn> [fake]` prints AUTHENTICATE APDUs;
  `--example kcv` prints the test key's fingerprint.
- `cd pi && uv run python -m unittest test_offline`: **101** tests, including
  "Python AUTN = Rust AUTN", unsealing a chip-made key, Osmocom's published outputs,
  and the whole bench.
- Whole system: `python3 login.py all` gives **5/5**.

**CI:** `.github/workflows/firmware-release.yml` runs only on a `v*` tag or by hand. It runs
the host tests, builds `apps.uf2` + SHA-256, and publishes a GitHub Release on tags.
Releases carry the demo test key only.

---

## 10. Proven on the real board (14–15 Dec 2026)

| What | Result |
|---|---|
| Milenage on AES instructions vs 3GPP TS 35.208 Test Set 1 | exact: `DB08 A54211D5E3BA50BF 10 B40BA9A3…F8CB 10 F769BCD7…3441` |
| Full scenario run (`login.py all`) | 5/5 |
| Key in its own process | `VAULT 9 SHELL 8` |
| Chip-made key: made by the TRNG, sealed, then used to log in | ✅ |
| Survives power-off (wrapped key, IMSI, SQN) | same key + SQN after RESET, twice |
| `sim trace`, `sim screen` | ✅ |
| Bench end to end: Detect, Issue, Register, Verify | PASSED 4/4 |
| Osmocom `osmo-auc-gen` challenges | 5/5; chip RES `e6a719007ee83a86` = Osmocom XRES |
| Stress: 10 rounds of login + replay + fake | all correct, 30 OLED updates |
| Retire, then RESET | test key back; retired key never returns |

Test Set 1 reference values: f1 `4a9ffac354dfafb3`, f1\* `01cfaf9ec4e871e9`,
f2 `a54211d5e3ba50bf`, f3 `b40ba9a3c58b2a05bbf0d987b21bf8cb`,
f4 `f769bcd751044604127672711c6d3441`, f5 `aa689c648370`, f5\* `451e8beca43b`
(RAND `23553cbe9637a89d218ae64dae47bf35`, SQN `ff9bb4d0b607`, AMF `b9b9`).

---

## 11. Limitations

- **Developer-mode board.** The chip's root secret is not locked down, so wrapped storage
  protects less than on a sealed chip. One-way counters are never written.
- **Demo transport key** is public; a real operator would load its own KT into the keystore
  or use a key exchange.
- **OP is the public test value** for every key.
- **USB only.** The same APDUs a phone sends over ISO 7816, carried over USB serial.
- **Two processes, one CPU.** The MMU protects the key from other software on the chip, not
  from physical attacks, and the kernel can see every process. The chip's AES has only basic
  side-channel protection.
- **Session counts** (OK, MAC, REPLAY) are RAM only and reset at power-off.
- **Not every block of the chip is open:** CrossBar states some third-party blocks are closed.
- **Public operators' networks** will not accept it: they only accept SIMs they issue.
- Only the files and commands above exist; this is not a full USIM.

---

## 12. Next steps

| Item | Notes |
|---|---|
| **ISO 7816 SIM contacts via BIO** | The real SIM wire, so a modem or phone can use it. Plan: host gives CLK (Pi GPIO4 GPCLK0), RST (GPIO) and I/O (UART TX/RX on one wire, 10 kΩ pull-up to 3.3 V, 1 kΩ on TX); GND to GND, 3.3 V only. The Dabao side needs BIO code |
| **Full USIM file set** a modem reads at start-up | ~1–2 days |
| **Load IMSI + K + OPc into a core** (Open5GS) | The station already holds them after unsealing; plain keys are never exported |
| Operator's own transport key in the keystore | Replace the demo KT |
| 5G SUCI (subscriber-ID hiding) | Optional for private networks |
| Remote SIM management (GSMA SGP.32), IoT SAFE-style signing, low-power sleep | Per-field needs |
| Tamper-proof audit log on one-way counters | Needs a spare board (counters wear out) |
| SIM profiles (enterprise, IoT, operator) | Stretch |

---

## 13. Standards and prior art

- 3GPP TS 35.206 (Milenage), TS 35.207 / 35.208 (test data), TS 31.102 (USIM),
  TS 33.102 (3G security); ISO/IEC 7816-3, ETSI TS 102 221.
- Xous: https://github.com/betrusted-io/xous-core (`README-baochip.md`: flashing and security model).
- Prior art: onomondo-uicc, SIMtrace2 (Osmocom), esp32-euicc, sysmoISIM, Onomondo SoftSIM,
  SIMulator, TROPIC01, OpenTitan. None runs a SIM's logic and key on a chip whose design is
  published.

On `master`, see also `README.md`, `SETUP.md` (step-by-step setup and troubleshooting),
`CLAUDE.md` (agent rules), `PROGRESS.md`, and `docs/` (`opensim.md`, `glossary.md`,
`applications.md`, `integrations.md`, `dev.md`, `NEXT-STEPS.md`).
