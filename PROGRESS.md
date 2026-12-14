# Open SIM: Progress

*Updated: Mon 14 Dec 2026. Deadline: Tue 15 Dec, 9 pm ET (Wed 16 Dec, 7:30 am IST).*

## Done
- SIM on the chip: files, APDUs, Milenage on hardware AES (matches 3GPP Test Set 1), fake-network and replay refusal, OLED verdict. Tested on the board, 5/5.
- Key fingerprint is a key check value (`7d2ed9`). Key lifecycle: `sim provision`, `sim test-key`. Host-tested, firmware builds. Not yet on the board.
- Station commands on the chip: `sim detect`, `sim imsi`, `sim summary`, and OLED text for each action. Host-tested, firmware builds. Not yet on the board.
- Provisioning station (Pi), redesigned as "Bench 001": paper/carbon instrument style, IBM Plex fonts (offline), live OLED readback from the chip (`sim screen`), live sequence diagram with chip response times, protocol trace with timings and plain decode, printable acceptance certificate, Subscribers list (no keys), unplug detection. Tested with the simulated SIM only; not yet on the board or reviewed in a browser.
- SIM survives power-off: key (wrapped by the chip's keystore), IMSI and replay counter in two RRAM app slots; retire wipes them. Host-tested, firmware builds. Not yet on the board.
- Detect is automatic: the station reads the SIM on connect, forgets it on unplug, and reconnects by itself once when it is plugged back in (5 s settle, `boot` sent once). Tested with the simulated SIM only.
- `sim trace`: the SIM reports its own checks (MAC OK/BAD, SQN received vs highest, verdict); the station's diagram uses them and falls back to the reply on older firmware. Host-tested, firmware builds. Not yet on the board.
- Key in its own Xous process: the vault (`sim-vault`) holds the key, Milenage, new keys and the saved slots; the shell lends it one page per command and never holds the key; one connection only. `apps.uf2` now packs two programs (`tools/build-apps.sh`). Host-tested, firmware builds. Not yet on the board.
- README: target user, provisioning station, key lifecycle, why the Baochip-1x.

- "Works with what you already run", 3 video shots, see `docs/integrations.md`: any computer (Dabao port found by itself on any OS; Windows unplug check fixed), any software (read-only `/api/v1` + `api_client.py --watch`, no keys), any standard core (`login.py --network osmocom`: challenges from Osmocom's `osmo-auc-gen`; our Milenage matches Osmocom's published test outputs). Tested with the simulated SIM; Osmocom on the Pi and the real board still to do.

Tests: host 41/41, Python 51/51 (`uv run python -m unittest test_offline`).

## Left (in order)
1. On the board: flash `apps.uf2`, run the bench end to end (Detect, Issue, Register, Verify), check the OLED at each step; unplug and replug, check the SIM is still the same subscriber.
2. Review the new UI in a browser; fix what looks off. Next.
3. SIM profiles: enterprise, iot, operator.
4. Video, public repo, submission.
