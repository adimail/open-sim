# Video script (about 4 min)

Everything here is **proven on the real board** (see `PROGRESS.md`). Film the **OLED** in every chip shot: it's the SIM's own verdict, which the Pi can't fake.
Professional tone: no emojis, no cartoon icons. Never film `--fake` or the "SIMULATED SIM" banner.

| Time | Show | Say |
|---|---|---|
| 0:00–0:25 | A normal SIM card, then a robot / tracker / meter photo | "Every phone, robot, tracker and meter proves who it is with a secret key, inside a chip nobody outside the vendor can inspect." |
| 0:25–0:45 | Dabao + OLED on the breadboard, Pi, laptop | "Open SIM runs the SIM on the Baochip-1x, a chip whose design is published. The Raspberry Pi plays the phone and the network." |
| 0:45–1:30 | Bench: **Detect → Issue new key**, OLED close-up | "The key is born inside the chip, from its hardware random generator. Only a fingerprint and a sealed copy leave. The key lives in its own isolated process." |
| 1:30–2:15 | Bench: **Register → Verify**; sequence diagram; OLED | "Acceptance test on the real chip: a genuine login is accepted. A fake base station, a replayed challenge and a wrong-key network are all refused, and the SIM says so on its own screen." |
| 2:15–2:40 | Press **RESET**; the bench reconnects; same key and counter | "Power it off: it comes back as the same subscriber, with the same replay counter. The key is stored only wrapped by the chip's own secret." |
| 2:40–3:10 | Terminal: `login.py --network osmocom all`; OLED `LOGIN OK` | "Here the challenges come from Osmocom, an independent open-source mobile core. Our chip's answer matches Osmocom's exactly: it speaks the same authentication as 4G and 5G networks." |
| 3:10–3:25 | `api_client.py --watch` next to the bench | "Other systems follow the bench through a read-only API: fingerprints only, never keys." |
| 3:25–3:50 | README: Test Set 1 table, "What this means for 4G and 5G", `docs/applications.md` | "It matches the official 3GPP test vectors. Next: the SIM contacts, so a private 4G/5G network can use it, starting with factories that already run their own." |
| 3:50–4:00 | Repo page | "Every line of code, and the chip itself, is open to inspection." |

## Say carefully
- "**Compatible with** Osmocom", not "integrated with".
- "**Private** 4G/5G networks, next step", never "any 4G/5G network" or a public operator.
- "Works in a phone" is **not** true yet: it needs the ISO 7816 SIM contacts.

## Before filming
1. Dashboard running (`bash ~/open-sim-pi/run_dashboard.sh`), page open, Dabao on the Pi.
2. If the chip is on the test key, the Bench starts at **Issue new key**: that's the story.
3. For the Osmocom shot: `run_dashboard.sh stop` first, then start it again after.
