# Open SIM: Progress

*Updated: Tue 15 Dec 2026, 00:30 IST. Deadline: Tue 15 Dec, 9 pm ET (**Wed 16 Dec, 7:30 am IST**).*

## Where we are
**Everything is built and proven on the real board.** Left: **the video**, then submission.

## Proven on the real board (Mon 14 – Tue 15 Dec)
| Feature | Result on the board |
|---|---|
| SIM on the chip: files, APDUs, Milenage on hardware AES, OLED verdict | ✅ matches 3GPP Test Set 1 exactly |
| Full demo, public test key (`login.py all`) | ✅ 5/5 |
| Key in its own Xous process (`sim-vault`), shell never holds it | ✅ `VAULT 9 SHELL 8` |
| Chip-made key (`sim provision`): TRNG key, sealed for the operator, login with it | ✅ |
| **SIM survives power-off**: key (wrapped by the chip's keystore), IMSI, SQN | ✅ same key + SQN after RESET, twice |
| `sim trace` (the SIM's own checks), `sim screen` (OLED readback) | ✅ |
| Bench 001 end to end: Detect → Issue → Register → Verify | ✅ **PASSED 4/4** ("Devang", key `982d6b`) |
| Dashboard reconnects by itself after RESET | ✅ ~30 s, no clicks (board came back as `ttyACM1`: fixed) |
| **Osmocom**: challenges from `osmo-auc-gen`, chip answers | ✅ 5/5, chip RES = Osmocom's XRES exactly |
| Read-only integration API `/api/v1/sim`, `/api/v1/subscribers` | ✅ fingerprints only |
| Review fixes (Om, 15 Dec): retired key never returns; old counter never returns; bench thread safety; JSON-only POSTs | ✅ flashed: 5/5, Osmocom 5/5, `sim test-key now` + RESET → test key, retired key gone |

**Safety check of the RRAM writes** (done before flashing): slots 1000/1001 sit in the keystore's **Application** range (384–1920), which Xous reserves for user apps. The keystore refuses any other index, so boot keys, IFR and one-way counters can't be reached. One RRAM write per accepted login.

Tests: host **44/44**, Python **65/65** (on the Pi).

## Run the demo
1. Pi on, LAN cable to the laptop (Internet Connection Sharing on), Dabao + OLED in a **black USB port** on the Pi.
2. On the Pi: `bash ~/open-sim-pi/run_dashboard.sh`. It boots the Dabao by itself.
3. Browser: **http://192.168.137.195:5000** → Bench: Issue new key → Register → Verify.
   (The station keeps issued keys in memory only: after a dashboard restart, issue a new key.)
4. Osmocom shot: stop the dashboard (`run_dashboard.sh stop`), then
   `cd ~/open-sim-pi && python3 login.py --network osmocom all`, then start the dashboard again.
5. Frozen board: **RESET**, wait ~30 s; the dashboard reconnects by itself.

Rollback firmware (laptop): `D:\Dabao\firmware-backup\apps-KNOWN-GOOD-demo-5of5.uf2` (pre-vault, test key, RAM only).

## Left (in order)
1. **Video, 3–4 min** (script: README + `docs/integrations.md` for the 45 s "works with what you already run" part). Film the OLED in every shot.
2. **Submission:** public repo, video link in the README, clean-clone check (`host-tests`: `cargo test`; `bash tools/build-apps.sh`).
3. Only if time is left: SIM profiles (enterprise, iot, operator); ISO 7816 SIM contacts via BIO.

## Don't claim in the video
- "Works in a phone": needs the ISO 7816 contacts (not done).
- "Integrated with Osmocom": say **"compatible with"**: Osmocom builds the challenges; subscribers aren't loaded into an Osmocom core.
- Never film with `--fake` or the "SIMULATED SIM" banner.
