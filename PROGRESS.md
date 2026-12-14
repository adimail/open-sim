# Open SIM: Progress

*Updated: Mon 14 Dec 2026. Deadline: **Tue 15 Dec, 9 pm ET (Wed 16 Dec, 7:30 am IST)**.*

## 1. Where we are
**The full demo works.** Raspberry Pi → USB → Dabao: read identity, log in, and 3 attacks blocked (5/5). The SIM shows its verdict on its own OLED, and the web dashboard shows every step. **Left: the video and the submission (Phase E).**

| Phase | What | Status |
|---|---|---|
| 0 | Laptop + Pi set up | ✅ |
| A | Team repo reviewed: OLED code merged | ✅ |
| B | SIM inside the chip: files, APDUs, Milenage, replay check, OLED verdict | ✅ proven on the chip |
| C | Pi = phone + network (Python) | ✅ 5/5 from the Pi |
| D | Web dashboard | ✅ http://192.168.137.195:5000 |
| **E** | **README, video, submission** | ⏳ README done; **video next** |
| F | Real ISO 7816 SIM wire (bonus) | ⏭ only if time is left |

---

## 2. Run the demo (2 minutes)
1. Pi on, LAN cable to the laptop (Internet Connection Sharing on), Dabao + OLED in a **black USB port** on the Pi.
2. On the Pi: `bash ~/open-sim-pi/run_dashboard.sh`. It boots the Dabao by itself.
3. Laptop browser: **http://192.168.137.195:5000** → **Run full demo**.
4. If anything freezes: **RESET** on the Dabao, then **Reconnect** on the page.

Command-line version on the Pi: `cd ~/open-sim-pi && python3 boot_chip.py && python3 login.py all`.

---

## 3. What exists

### Chip (`src/`)
| Item | Status |
|---|---|
| `trng key`: fresh 128-bit key from the hardware TRNG | ✅ 3 different keys, fingerprints correct |
| `trng toy <n>`: teaching demo, not crypto | ✅ |
| `sim` command: Milenage (hardware AES), SIM files, SELECT / READ BINARY / AUTHENTICATE, MAC check, SQN replay check, AUTS resync | ✅ |
| OLED verdicts: `LOGIN OK` / `REPLAY BLOCKED` / `FAKE NETWORK BLOCKED` | ✅ (OLED opened once, reused) |
| Template fix: `destroy_server` in `unsafe` (`src/shell.rs`) | ✅ |

**Protocol** (one line in, one line out):
| Send | Reply |
|---|---|
| `sim info` | `IMSI 001010000000001 KI_FP 7d2ed9 SQN <12 hex> KEY test` |
| `sim apdu <hex>` (spaces allowed) | `R <data> <SW>` or `R <SW>`, uppercase hex |
| `sim reset-sqn` | `OK` |
| `sim provision` | `PROV KI_FP <6 hex> SEALED <32 hex>` (new key from the TRNG; ⏳ not yet tested on the board) |
| `sim test-key` | `OK` |
| bad hex | `ERR bad hex` |

| APDU | Result |
|---|---|
| SELECT `00A4000402 6F07` → READ `00B0000009` | `R 9000` → `R 080910100000000010 9000` |
| SELECT `2FE2` → READ `00B000000A` | `R 981000000000000000F1 9000` |
| AUTHENTICATE `0088008122 10<RAND> 10<AUTN>`, good | `R DB08<RES>10<CK>10<IK> 9000` |
| wrong MAC (fake network / wrong key) | `R 9862` |
| old SQN (replay) | `R DC0E<AUTS> 9000` |
| other errors | `6700` length, `6986` no file selected, `6A82` not found, `6A86` P1/P2, `6B00` offset, `6D00` unknown INS, `6E00` class |

Keys: public 3GPP Test Set 1 K/OP. SQN in RAM (resets on reboot; the network resyncs). Nothing written to ReRAM, key store or counters.

### Pi (`pi/`, deployed at `~/open-sim-pi`)
| File | Does |
|---|---|
| `milenage.py`, `network.py` | Operator's authentication centre: challenges with fresh SQN, RES check, AUTS resync |
| `sim_link.py` | The "phone": serial to the chip, **paced 1 char / 2 ms** |
| `login.py` | Scenarios `identity`, `login`, `replay`, `fake`, `wrongkey`, `all` |
| `glassbox.py` | "Inside the SIM": the 5 steps, pass/fail from the chip's real reply |
| `dashboard.py`, `static/index.html`, `run_dashboard.sh` | Web dashboard (Flask in `.venv`) |
| `boot_chip.py` | Sends `boot` once |
| `test_offline.py` | 11 tests, no board |

---

## 4. Test evidence
| Test | Result |
|---|---|
| `host-tests`: `cargo test` (chip code on the laptop) | ✅ 22/22 (incl. key lifecycle), incl. **all** TS 35.208 Test Set 1 values |
| `pi/test_offline.py` (laptop + Pi) | ⏳ 14/14 written (3 new key-lifecycle tests not yet run: Mac lacks `cryptography`); was 11/11, incl. Python AUTN = Rust AUTN |
| Test Set 1 challenge **on the chip** (hardware AES) | ✅ exact RES / CK / IK |
| Stress on the chip: 10 × (login, replay, fake), paced | ✅ all 30 correct, 30 OLED updates, no freeze |
| `login.py all`: laptop → chip, and Pi → chip | ✅ 5/5 both |
| Dashboard API, all 5 scenarios | ✅ |

---

## 5. Known issues
| Issue | Workaround |
|---|---|
| Xous USB console freezes on burst input | `sim_link.py` paces 2 ms/char. Frozen → RESET → `boot` |
| Rapid `boot` retries wedge the bootloader console | Send `boot` once, ~5 s after the port appears |
| Each `Oled::new()` leaks an I2C connection | `sim` reuses one; don't loop `say` |
| Dashboard doesn't auto-start after a Pi reboot | Run `bash ~/open-sim-pi/run_dashboard.sh` |
| Teammate's `gui.rs` (native Mac app) needs `lab` + `open_sim` crates not in this repo | Ideas reused in the web dashboard; file not changed |
| First login after a restart shows "sync failure → resynced" | Normal 3GPP behaviour, not a bug |

---

## 6. Hardware and access
| Item | Value |
|---|---|
| Dabao ports (Windows team laptop) | bootloader COM7 / drive F:, run COM8 |
| Dabao on the Pi | `/dev/ttyACM0`, black USB 2.0 port |
| Kernel on the board | xous-core `19bdc467` (keep `Cargo.toml` on this rev) |
| OLED | SSD1306 128×64, SCL PB11, SDA PB12, 3.3 V |
| Pi | 4B, Debian 13, user `dynaura`, **192.168.137.195** over LAN + Internet Connection Sharing |
| Pi also runs | unrelated project "Dynaura": leave it alone |

**Parts:** Dabao + USB cable, Raspberry Pi 4B, OLED, breadboard, jumper wires, ESP32 (unused).

---

## 7. Phase E: what's left

### Video (3–4 min): suggested script
| Time | Show | Say |
|---|---|---|
| 0:00–0:30 | A phone SIM card | "Every phone proves who it is with a secret key on a chip nobody can inspect. Gemalto keys were stolen in 2015; Simjacker spied through SIMs in 2019." |
| 0:30–1:00 | Dabao + OLED, `docs/opensim.md` | "Open SIM runs the SIM's job on the Baochip, a chip whose design is published down to the transistors." |
| 1:00–1:45 | Dashboard: **Log in**, OLED shows `LOGIN OK` | "The network sends a challenge. The SIM checks the network is genuine, then answers. The key never leaves the chip: only its fingerprint is shown." |
| 1:45–2:45 | **Replay**, **Fake network**, **Wrong key**; point at the red step | "A replayed challenge: refused at step 4. A fake base station: refused at step 3. The SIM's own screen says so; the Pi can't fake it." |
| 2:45–3:15 | Test Set 1 table in the README, `cargo test` | "It matches the official 3GPP test vectors exactly, on the chip's hardware AES." |
| 3:15–3:45 | README "Honest limits" | "Test keys, RAM-only counters, USB instead of the SIM wire: here's what's next. Everything is open: inspect it yourself." |

### Submission checklist
- [ ] Push this repo (see the push list in the chat / commit below).
- [ ] Record the video; link it in the README.
- [ ] Check the repo builds from a clean clone (`host-tests`: `cargo test`; Baochip Build).
- [ ] Submit before **Wed 16 Dec, 7:30 am IST**.

### Bonus (only if everything above is done)
- `sim provision`: fresh key from the TRNG, RAM only, fingerprint only.
- ISO 7816 SIM wire via BIO (hard).

## 8. Suggested team split for the last day
| Person | Owns |
|---|---|
| 1 | Video: record the dashboard + OLED, edit to 3–4 min |
| 2 | Clean-clone check, README polish, submission form |
| 3 | Rehearse the live demo; bonus `sim provision` only if 1 + 2 are done |
