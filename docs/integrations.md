# Compatibility demo (about 45 s of the video)

**Say:** "Open SIM follows the 3GPP standard. It runs from a Pi or a laptop, other software can follow it through a web API, and it accepted challenges from an independent network core, Osmocom."

| # | Shot | Shows |
|---|---|---|
| 1 | **Another computer.** Move the Dabao from the Pi to a laptop and log in from there | The SIM is a plain USB device: no drivers, same code on Linux, Windows and Mac |
| 2 | **Other software.** A separate program follows the bench live through its web API | Inventory, factory or IoT systems can plug in. Fingerprints only, never keys |
| 3 | **An independent network core.** The challenge comes from **Osmocom**, not from our code, and the chip accepts it | An independent 3GPP implementation and our chip agree. Osmocom is the open-source mobile core behind OsmoHLR |

## 1. Another computer
1. On the bench, **Retire** the SIM first. A chip-made key is held only by the bench that issued it, so a different computer would be refused with `98 62`. On the test key, any computer can log in.
2. Unplug the Dabao from the Pi and plug it into the laptop. It starts in bootloader mode.
3. On the laptop, in `pi/` (needs `pyserial`; `uv sync` installs it):
   ```
   python boot_chip.py
   python login.py all
   ```
   Both find the Dabao by themselves: it is the only USB serial port. Bluetooth ports are ignored. If there are several, pass `--port COMx`.
4. Expect **5/5**, with `LOGIN OK` and `REPLAY BLOCKED` on the OLED. Film the laptop screen and the OLED.

## 2. Other software
On the laptop, next to the bench page:
```
python api_client.py --url http://192.168.137.195:5000 --watch
```
Then on the bench: **Issue key**, **Register**, **Verify**, **Retire**. The client prints one line for each step:
```
New key issued in the chip: fingerprint 2e65fe
Registered 'Line 3 sensor' (IMSI 001010000000002, key 2e65fe)
Acceptance test PASSED 4/4: 'Line 3 sensor' (IMSI 001010000000002, key 2e65fe)
```
For the raw API, run `curl http://192.168.137.195:5000/api/v1/subscribers`. The client uses only the Python standard library, and the API is read-only: `/api/v1/sim` and `/api/v1/subscribers`.

## 3. An independent network core (Osmocom)
On the Pi, once (it needs internet through the laptop's connection sharing):
```
sudo apt install libosmocore-utils
cd ~/open-sim-pi && python3 login.py --network osmocom all
```
The log shows the exact `osmo-auc-gen` command that built each challenge (the key appears only as its fingerprint), then `the chip's RES = Osmocom osmo-auc-gen's expected XRES …`, and **5/5**. Film the terminal and the OLED showing `LOGIN OK`.

Already proven without the board: our Milenage reproduces Osmocom's own published `osmo-auc-gen` test outputs (`test_offline.TestOsmocom`).

**Say:**
> "Open SIM uses the same authentication as 4G and 5G networks: an independent network core (Osmocom) issued the challenges, and our chip's answers matched exactly. Once the SIM contacts work and the operator loads the key into its core, a private 4G/5G network could accept it. That is our next step."

**Proven on the real board, 15 Dec:** `login.py --network osmocom all` gave **5/5**; the chip's RES `e6a719007ee83a86` = Osmocom's expected XRES.

### On the Bench: 00 Setup, then 05 Connect
**Setup** (the first screen on a new bench, then the header pill, e.g. `OsmoHLR · 001 01 · 2 systems`) is done once per bench:

| Part | What it does |
|---|---|
| 1. Computer | One timed `sim info` from this machine: OS, Python, the SIM's port, USB ports seen, round trip, PASS, plus the one-line command for that OS |
| 2. Network | The core (Osmocom OsmoHLR; Open5GS and free5GC shown as next/later), **MCC · MNC** (the IMSI prefix that Register writes), OPc or OP |
| 3. Software (optional) | Systems that get each SIM's data: **pull** (`/api/v1/…`) or **webhook push**, signed `X-OpenSIM-Signature: sha256=HMAC(secret, body)`. You tick the fields; a key can't be ticked. "Send test" sends a sample event |

**05 Connect** (per SIM, after Verify) hands the SIM to everything in Setup:
- **Sealed record** `opensim-<IMSI>.json`: K and OPc only sealed with the transport key; the station keeps no copy.
- **Core test**: opens the record as the core does and logs in to the chip. A new core starts at SQN 0, so the SIM answers `DC 0E`, the core resyncs, then it's accepted (RES = XRES). Its challenge, replayed, is refused.
- **Systems**: each gets the SIM's chosen fields (webhook: HTTP code shown; pull: ready at the API).
- **Import**: `python3 core_import.py opensim-<IMSI>.json --vty 127.0.0.1:4258` on the OsmoHLR machine sends it to OsmoHLR's console over a local socket (`--dry-run` shows the commands with keys hidden).

Demo receiver for the software side: `python3 webhook_receiver.py --secret <secret shown once in Setup>` prints each signed event and refuses a bad signature.

Code: `pi/bench_setup.py`, `pi/core.py`, `pi/core_import.py`, `pi/webhook_receiver.py`; tests `TestConnectCore`, `TestSetupAndConnect`. **Not yet run against a live OsmoHLR**, and the demo transport key is public: say "the record format and import are ready; loading into a live core is the next step".

## Claims to avoid
- "Works on any 4G/5G network" or "works with Jio / Airtel / any operator": public operators accept only SIMs they issue, with their own keys. Say **"private 4G/5G networks, next step"**.
- "Works in a phone": that needs the SIM-card contacts (ISO 7816 via BIO). It's a stretch goal.
- "Integrated with Open5GS / Osmocom": say **"compatible with"**. Loading subscribers into a core is the next step.
- Never film with `--fake` or the "SIMULATED SIM" banner.

## Rehearse without the board
```
python login.py --fake all                    # simulated SIM: 5/5
python dashboard.py --fake                    # bench with a simulated SIM, then run api_client.py --watch against it
```
Osmocom mode needs Linux (the Pi); on Windows it says how to install the tool.
