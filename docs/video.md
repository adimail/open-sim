# Video script (about 4 min)

Everything here is **proven on the real board** (see `PROGRESS.md`). Film the **OLED** in every chip shot: it shows the SIM's own verdict, which the Pi cannot fake.
Professional tone: no emojis, no cartoon icons. Never film `--fake` or the "SIMULATED SIM" banner.

| Time | Show | Say |
|---|---|---|
| 0:00–0:20 | Whole bench in one shot: Pi, Dabao + OLED, laptop. Point at each | "This is Open SIM: a SIM's authentication running on open silicon, the Baochip-1x. **The Raspberry Pi stands in for the phone and the mobile network**, and talks to the chip over USB. The SIM contacts, so a real modem can use it, are our next step." |
| 0:20–0:40 | A normal SIM card; then the Baochip RTL / IRIS slide | "Every SIM guards one secret key inside a chip nobody outside the vendor can inspect. This chip's design is published, down to the circuit source." |
| 0:40–1:20 | Bench: **Detect**, then **Issue new key**, OLED close-up; then `sim info` showing `VAULT 9 SHELL 8` | "The new part is how the key is handled. The chip **generates it** with its hardware random generator, keeps it only in its own **MMU-isolated vault process**, and sends it out only **sealed**. The station sees only a fingerprint." |
| 1:20–1:50 | Bench: **Register → Verify**; OLED close-up on `FAKE NETWORK BLOCKED` | "Like every SIM under 3GPP, it refuses a fake base station and a replayed challenge. That part is the standard, and we follow it. The verdict is on the chip's own screen, so the Pi can't fake it." |
| 1:50–2:15 | Press **RESET**; bench reconnects; same key and counter | "Power it off: it comes back as the same subscriber. The key is stored only **wrapped by the chip's keystore**." |
| 2:15–2:45 | Terminal: `login.py --network osmocom all` gives **5/5**; OLED `LOGIN OK` | "Here the challenges come from **Osmocom**, an independent open-source mobile core. Five out of five, and our chip's answer matches Osmocom's exactly." |
| 2:45–3:05 | Serial monitor: `sim aes-check` | "The cryptography runs on the chip's AES hardware. Here the vault times the CPU's AES instructions against software AES: both give the same answer, and the hardware is many times faster." (Read the real `x…` number off the screen.) |
| 3:05–3:35 | README "Limitations" | "There are limits. This board is in developer mode, so anyone holding it can reflash it and read the key. The fix is operator-signed firmware plus `lockdown`. The transport key is a demo constant, and our replay check is simplified." |
| 3:35–4:00 | Repo page | "Next: the ISO 7816 contacts on the chip's BIO cores, so a private 4G/5G network can use it. Every line of code, and the chip itself, is open to inspection." |

## Say carefully
- Say "**runs a SIM's authentication on open silicon**", never "the Dabao is a mobile SIM card" (a modem can't use it yet).
- Fake-network and replay refusal are **the standard** (every SIM does them). The new part is the key handling: generated in the chip, held in an MMU-isolated vault, wrapped by the keystore.
- "**Compatible with** Osmocom", not "integrated with".
- "**Private** 4G/5G networks, next step", never "any 4G/5G network" or a public operator.
- "Works in a phone" is **not** true yet: it needs the ISO 7816 SIM contacts.

## Before filming
1. Dashboard running (`bash ~/open-sim-pi/run_dashboard.sh`), page open, Dabao on the Pi.
2. If the chip is on the test key, the Bench starts at **Issue new key**, which is where the video begins.
3. For the Osmocom shot: `run_dashboard.sh stop` first, then start it again after.
4. For the AES shot: the board needs the firmware with `sim aes-check` (flash the new `apps.uf2`). Type it in a serial monitor, or stop the dashboard and use `sim_link.py`.
