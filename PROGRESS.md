# Open SIM: Progress

*Updated: Mon 14 Dec 2026. Deadline: Tue 15 Dec, 9 pm ET (Wed 16 Dec, 7:30 am IST).*

## Done
- SIM on the chip: files, APDUs, Milenage on hardware AES (matches 3GPP Test Set 1), fake-network and replay refusal, OLED verdict. Tested on the board, 5/5.
- Key fingerprint is a key check value (`7d2ed9`). Key lifecycle: `sim provision`, `sim test-key`. Host-tested, firmware builds. Not yet on the board.
- Station commands on the chip: `sim detect`, `sim imsi`, `sim summary`, and OLED text for each action. Host-tested, firmware builds. Not yet on the board.
- Provisioning station (Pi): Bench (Detect, Issue key, Register, Verify with step player and wire strip), Subscribers list (no keys), Console. Tested with the simulated SIM only (`dashboard.py --fake`); not yet on the board or seen in a browser by the team.
- README: target user, provisioning station, key lifecycle, why the Baochip-1x.

Tests: host 23/23, Python 24/24 (`uv run python -m unittest test_offline`).

## Left (in order)
1. On the board: flash `apps.uf2`, run the bench end to end (Detect, Issue, Register, Verify), check the OLED at each step.
2. Unplug detection ("SIM not present"). Next.
3. `sim trace` (the chip reports its own checks).
4. Key in its own Xous server (MMU isolation).
5. SIM profiles: enterprise, iot, operator.
6. Video, public repo, submission.
