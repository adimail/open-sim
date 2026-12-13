# UPGRADE.md: make the demo credible, paced and understandable, and add SIM profiles

*Written Mon 14 Dec 2026. Deadline: **Wed 16 Dec, 7:30 am IST**. **Code freeze: Tue 15 Dec, 2 pm IST**; after that, only the video and the submission.*

**For Claude Code on the team laptop:**
- Read `CLAUDE.md` (safety rules, pacing) and `PROGRESS.md` first.
- Work in the **priority order** of §7.
- Chip logic goes in **pure files** (like `usim.rs`), tested in `host-tests` **before** flashing.
- After each item: run the tests, update `PROGRESS.md`, and report in 2–3 lines.

**Design direction: professional, not playful.**
- **No emojis or cartoon icons anywhere in the UI, OLED text or video captions.**
- Use clean line icons (inline SVG, single colour), product-style typography and restrained colour.
- The tone is a **network-operator console or a security product demo**, not a teaching toy.

---

## 0. The problem (team feedback)
The demo **works**, but it **doesn't look credible** to a non-specialist:
1. **Too fast:** 5 scenarios complete in about 8 seconds.
2. **Too small:** 12 px hex, five dense step cards and an unread log.
3. **No narrative:** the viewer doesn't see who sends what to whom, what algorithm is used, what role the secret key plays, or why the SIM refused.
4. **No proof of hardware:** it could pass for a pre-recorded web page.
5. **"Customisable SIM" is only a claim:** nothing shows how an organisation would customise it.

## 1. Objective
After 3 minutes, a judge without telecom knowledge can explain:
- The network issues a challenge, and the SIM answers with a key that never leaves the chip.
- The SIM refused a forged network and a replayed challenge.
- An organisation can choose a predefined SIM profile and inspect exactly what changed in the code.
- It's the physical chip: disconnecting it stops the service.

---

## 2. New UI: two views on the same page
A segmented control at the top right: **Walkthrough** (the default, for judges and the video) and **Console** (today's dashboard, kept as it is).

### 2.1 Walkthrough layout (1920×1080, readable on a projector)
```
┌──────────────────────────────────────────────────────────────────────────────┐
│  OPEN SIM            Algorithm: [ Illustrative | Milenage ]   Profile: [Standard ▾]   Walkthrough | Console │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│   NETWORK                      DEVICE                       SIM                 │
│   Authentication centre        Raspberry Pi 4B              Baochip-1x (Dabao)  │
│   Holds key  465b…a6bc         Status: No service           Holds key 465b…a6bc │
│        ────────────────  RAND 23 55 3C BE …  ────────────────►                 │
│                                                                              │
├──────────────────────────────────────────────────────────────────────────────┤
│  Step 5 of 7 · Network authentication                                        │
│  The SIM recomputes the network's signature with its own key.                │
│  Received MAC  4A 9F FA C3 …        SIM verdict  MATCH                       │
├──────────────────────────────────────────────────────────────────────────────┤
│  Back    Next    Auto-play [Slow ▾]              Wire: > sim apdu 0088…  < R DB08… 9000 │
└──────────────────────────────────────────────────────────────────────────────┘
```

**Walkthrough rules:**
- **Typography:**
  - Step title **28–32 px** semibold.
  - Explanation **20 px**.
  - Values **18–20 px** monospace.
  - Nothing below 16 px.
- **Each step:** one title, one sentence, and at most two values.
  - Group hex in byte pairs (`23 55 3C BE …`) and shorten it to 8 bytes; hovering or clicking shows the full value.
- **Three panels: Network, Device, SIM.**
  - Each has a neutral line icon (tower, device, chip) and a two-line subtitle saying what it physically is.
  - The active panel gets an accent border.
  - The message travels between panels as a **thin animated line with a label** (about 1.2 s CSS transition).
- **Pacing:**
  - Steps advance only on **Next**, unless Auto-play is on.
  - Auto-play: Slow 5 s/step (the default for the video), Normal 3 s, Fast 1.5 s.
- **Device status line** in the Device panel: `No service`, then `Registered · Open SIM · LTE` after a successful login, or `Authentication rejected by SIM` after an attack.
- **Key display:** **fingerprint only** (`465b…a6bc`) on the Network and SIM panels, with the note *"Shared secret. Never transmitted."*
- **Wire strip** (bottom bar, monospace): the **exact line sent to the chip and the exact reply**, appearing as it arrives. This shows the page is driven by live hardware.
- **Colour:**
  - Green: accepted.
  - Amber: attack blocked as designed.
  - Red: unexpected result.
  - Neutral greys for everything else.
  - Keep today's dark palette.

### 2.2 Login sequence (Milenage)
| # | Title | Sentence | Values | Source |
|---|---|---|---|---|
| 1 | Identity | The device reads the subscriber identity from the SIM. | IMSI `001 01 0000000001` (country · network · subscriber) | **Chip** (SELECT + READ BINARY) |
| 2 | Challenge | The network generates a random challenge and the next sequence number. | RAND, SQN = 12 | Network (Pi) |
| 3 | Network signature | The network signs the challenge with the shared key. | AUTN = concealed SQN ‖ AMF ‖ MAC | Network (Pi) |
| 4 | Delivery | The device forwards the challenge to the SIM. | `sim apdu 0088…` | **Sent to the chip now** |
| 5 | Network authentication | The SIM recomputes the signature with its own key. | Received MAC · SIM verdict MATCH / NO MATCH | **Chip** (`sim trace`, §3.2) |
| 6 | Freshness | The SIM rejects any sequence number it has already seen. | Received 12 · highest accepted 11 → fresh | **Chip** |
| 7 | Response | The SIM returns its answer, and the network compares it with its own. | RES (SIM) = XRES (network) → registered | Chip reply + network check |

### 2.3 Attack sequences
Same layout. A fourth panel labelled **Attacker** replaces the Network panel, in an amber outline.

| Attack | Attacker panel label | Stops at | Sentence |
|---|---|---|---|
| Forged network (fake base station) | Rogue base station: no access to the key | Step 5: NO MATCH | "Without the key, the network signature cannot be produced. The SIM does not respond." |
| Replay | Recorded challenge from an earlier session | Step 6: SQN 12 ≤ 12 | "Previously used challenge. The SIM accepts each sequence number only once." |
| Wrong key | Network provisioned with a different key | Step 5: NO MATCH | "A different key yields a different signature. Rejected." |

Each ends on a full-width result bar: **"Rejected by the SIM · status 98 62"** (or `DC` resynchronisation for replay). On camera, cut to the OLED.

### 2.4 Illustrative algorithm first, then Milenage
The **Algorithm** control at the top: **Illustrative | Milenage**. The video starts with Illustrative.

**Illustrative uses the chip's existing `trng toy <n>` command**, so it's still computed on the chip. Show it as a formula panel: `response = (challenge × K + 1000) mod 10 000`, with K concealed.

1. The network issues challenge `12345`.
2. The SIM returns `2105`.
3. The network computes `2105` independently → match.
4. **Mismatch case:** a network using K = 7 expects `7415`; the SIM returned `2105` → rejected.

Then switch to **Milenage**, with the caption: *"Production SIMs use the same principle with a 128-bit key and AES (3GPP TS 35.206 Milenage)."*

**Milenage diagram** (simple block diagram): `K + RAND → AES → f1 (MAC) · f2 (RES) · f3/f4 (session keys) · f5 (SQN mask)`. The block for the current step is highlighted.

### 2.5 Hardware verification panel (bottom right of Walkthrough)
- **Disconnect test:**
  1. The dashboard detects the missing port within 2 s.
  2. The Device status shows `SIM not present · No service`.
  3. Reconnect → **Reconnect** → registration succeeds again.
  4. **Record this in the video.**
- **Custom challenge:**
  - An input where a judge enters any RAND, or edits **one hex digit of the AUTN**, then sends it.
  - The chip rejects it with `98 62`.
  - It's interactive, so it can't have been pre-recorded.
- **Counters** read back from the chip (`sim info`, `sim log`): accepted logins, rejected attempts.

### 2.6 Console view (today's page) small fixes
- Add the raw wire log: the exact strings sent and received.
- Change the "Run full demo" interval from 1.5 s to **4 s**, so the OLED is readable.
- Remove any emoji or icon glyphs (`✓ ⛨ ✕`); use text labels or SVG.

---

## 3. Chip changes (Rust, `src/cmds/sim_cmd/`)
- **RAM only:** nothing goes to ReRAM, the key store or the one-way counters (CLAUDE.md §4).
- Every reply stays **exactly one line**.

### 3.1 OLED sequence
AUTHENTICATE shows **three screens** in sequence, with ~1.2 s between them:

1. `CHALLENGE RECEIVED`
2. `NETWORK VERIFIED` or `NETWORK INVALID`
3. `REGISTERED` / `REPLAY REJECTED` / `NETWORK REJECTED`

Implementation:
- Use the Xous ticktimer `sleep_ms` in `sim_cmd.rs`, not in `usim.rs`.
- Enable it with `sim story on|off` (default **off**), so `login.py all` and the stress tests stay fast.
- Raise `sim_link.py`'s AUTHENTICATE timeout to **6 s**.
- Words must be ASCII and ≤ 10 characters (extend the existing test).
- Open the OLED **once** (existing rule).

### 3.2 `sim trace`: the chip reports its own checks
After each AUTHENTICATE, store a small RAM trace. `sim trace` returns one line:
```
T MAC OK  SQN_RX 000000000012 SQN_HI 000000000011 RESULT ACCEPT
T MAC BAD SQN_RX -            SQN_HI 000000000011 RESULT FAKE
T MAC OK  SQN_RX 000000000012 SQN_HI 000000000012 RESULT REPLAY
T PROFILE PIN_REQUIRED                             RESULT LOCKED
```
- **Never include XMAC, AK, CK or IK.** XMAC would act as an oracle for forging valid challenges. Report only OK/BAD.
- `glassbox.py` builds steps 5 and 6 **from this trace**, not from Pi-side inference.

### 3.3 SIM profiles: predefined customisations an organisation could order
A new pure module, **`src/cmds/sim_cmd/profiles.rs`**:
```rust
pub struct Profile {
    pub name: &'static str,      // "standard", "operator", "enterprise", "iot"
    pub label: &'static str,     // "Standard", "Private operator", ...
    pub op: [u8; 16],            // operator variant constant (OP)
    pub pin: Option<[u8; 4]>,    // PIN required before authentication
    pub max_logins: Option<u16>, // authentication quota (prepaid / IoT plan)
    pub audit: bool,             // on-SIM event log
}
```

| Profile | UI label | Change | Typical customer | Demonstration |
|---|---|---|---|---|
| `standard` | Standard | None (current behaviour) | Any | The 7-step login |
| `operator` | Private operator | A different **OP** constant (a demo value, not any real operator's) | Mobile operators, private LTE/5G networks | Network with the standard OP → rejected; with the operator's OP → accepted |
| `enterprise` | Enterprise | **PIN required** (demo PIN `1234`) + **audit log** | Banks, government, regulated enterprises | Login before PIN → `69 82`; wrong PIN → "2 attempts remaining"; correct PIN → accepted; the log lists every event |
| `iot` | IoT quota | **Max 3 authentications** + audit log | Fleet trackers, smart meters | 3 accepted, the 4th → `69 85`; quota meter 3/3 |

**New chip commands** (each returns one line):

| Send | Reply |
|---|---|
| `sim profile` | `P standard PIN off LIMIT -/- OP cdc2…b318 AUDIT off` |
| `sim profile iot` | `OK` (resets PIN attempts and the quota; **keeps** SQN). Unknown name → `ERR unknown profile` |
| `sim log` | `L 4 OK:12;REPLAY:12;FAKE:-;LIMIT:15` (the last 8 events, oldest first) |

**New APDUs** (ISO 7816-4 status words):

| APDU | Meaning | Replies |
|---|---|---|
| `00 20 00 01 08 <PIN as ASCII, padded with FF>` | VERIFY PIN | `9000` · `63C2` / `63C1` (attempts left) · `6983` (blocked after 3) |
| AUTHENTICATE without a verified PIN | | `6982` (security status not satisfied) |
| AUTHENTICATE after the quota is used | | `6985` (conditions of use not satisfied) |

**OLED messages:** `PIN REQUIRED`, `PIN VERIFIED`, `PIN BLOCKED`, `QUOTA USED`, `OPERATOR MISMATCH`, with each word ≤ 10 characters.

**Pi:** `pi/profiles.py` mirrors the four profiles: name, label, OP, PIN, quota, one-sentence description, source path. `Network(op=...)` per profile.

### 3.4 Profile inspector: showing what changed
Selecting a profile opens a side panel:
1. **A one-sentence description**, e.g. "Requires PIN verification before network authentication."
2. **The exact source**: the `Profile` entry in `profiles.rs` and the check in `usim.rs`.
   - Serve them from a copy of the source on the Pi (`pi/static/src/`, copied when deploying), syntax-highlighted.
   - Link to the line on GitHub.
3. **Apply to SIM** sends `sim profile <name>`, with no reflashing. That profile's controls then appear: PIN entry, quota meter, operator selector.
4. **Footnote:** "In production, operators change SIM configuration over the air with their own keys (GlobalPlatform SCP80). Here the switch is open for evaluation."

### 3.5 Host tests (must pass before flashing)
- [ ] Every profile switches with `OK`; an unknown name gives `ERR`.
- [ ] `operator`: standard-OP challenge → `9862`; operator-OP challenge → `DB08…`.
- [ ] `enterprise`: AUTHENTICATE before VERIFY → `6982`. Wrong PIN → `63C2`, `63C1`, then `6983`. Correct PIN → `9000`, then `DB08`.
- [ ] `iot`: 3 × `DB08`, the 4th → `6985`. Switching profile resets the quota.
- [ ] `sim trace` lines exactly as specified, **with no XMAC/AK/CK/IK**.
- [ ] `sim log` capped at 8 entries, one line, oldest first.
- [ ] All OLED words ASCII and ≤ 10 characters.
- [ ] The existing 17 tests still pass (`standard` = current behaviour).

---

## 4. Pi / backend changes (`pi/`)
| File | Change |
|---|---|
| `sim_link.py` | `trace()`, `profile(name)`, `log()` helpers. Per-command timeout (6 s for AUTHENTICATE in story mode). **Keep the 2 ms/char pacing.** |
| `login.py` | `illustrative()` scenario (uses `trng toy <n>`); PIN, quota and operator scenarios; each scenario returns `trace` |
| `glassbox.py` | Builds the 7 steps (§2.2) from real data (IMSI, challenge, raw reply, `sim trace`). Labels each value "from SIM" or "from network". |
| `profiles.py` (new) | The 4 profiles, mirroring the chip |
| `dashboard.py` | Endpoints: `GET /api/profiles` · `POST /api/profile/<name>` · `POST /api/walkthrough/<scenario>/prepare` (network-side steps, no chip) · `POST /api/walkthrough/<scenario>/send` (chip call + trace) · `POST /api/pin` · `POST /api/custom` (**validate the hex and lengths before sending**) · `GET /api/log` |
| `dashboard.py` | **Port watcher:** poll every 1 s; mark disconnected and show "SIM not present" when the port disappears |
| `static/index.html` | Walkthrough (§2), profile inspector (§3.4), hardware verification panel (§2.5). Plain HTML/CSS/JS with inline SVG icons; no external libraries or fonts (the Pi may be offline). |
| `test_offline.py` | The Python profile logic matches Rust for the operator OP; illustrative maths: 12345 → 2105 |

---

## 5. Physical setup
- **Labels** in clean printed type on both boards: "Network + device: Raspberry Pi 4B" and "SIM: Baochip-1x (Dabao), open silicon". Place a commercial SIM card next to the Dabao for scale and comparison.
- **OLED close-up** with a second camera, shown picture-in-picture in the video.
- **Narration:** "The USB link stands in for the SIM's contact pads."
- **Browser:** full screen (F11), zoom 125%.

---

## 6. Video script (about 4 min)
| Time | Show | Say |
|---|---|---|
| 0:00–0:25 | A commercial SIM card | "Every phone authenticates with a secret key held in a chip that nobody outside the vendor can inspect." |
| 0:25–0:45 | Dabao + OLED | "Open SIM runs the SIM function on the Baochip, whose design is published." |
| 0:45–1:25 | Illustrative algorithm, 4 steps, Slow | "The principle: a challenge, a shared secret, and a response both sides can verify." |
| 1:25–2:10 | Milenage, 7 steps, Slow, OLED close-up | "The same flow with 3GPP Milenage on the chip's hardware AES." |
| 2:10–2:45 | Rogue base station + replay; OLED shows the rejection | "A forged network is rejected at the signature; a recorded challenge is rejected as stale." |
| 2:45–3:25 | Profiles: Enterprise (PIN), IoT quota, with the source inspector | "Organisations can specify SIM behaviour and verify the exact code that implements it." |
| 3:25–3:45 | Disconnect test | "And it runs on the chip: disconnect it and service stops." |
| 3:45–4:10 | README: chip-features table, test vectors, limitations | "It matches the official 3GPP test vectors. The code and the silicon are open to inspection." |

---

## 7. Priorities and timeline
| # | Item | Target |
|---|---|---|
| **P0** | Walkthrough UI (§2.1–2.3) using **existing** chip commands | **Mon night** |
| **P0** | Illustrative algorithm on the chip (§2.4) | Mon night |
| **P0** | Disconnect detection + wire strip (§2.5) | Mon night |
| **P1** | `sim trace` (§3.2) + glassbox driven by the chip | Tue morning |
| **P1** | `enterprise` + `iot` profiles, `sim log`, profile inspector (§3.3–3.4) | Tue morning |
| **P2** | `operator` profile | Tue, before 1 pm |
| **P2** | OLED sequence (§3.1) | Only if P0–P1 are done |
| **P2** | Custom challenge input (§2.5) | Only if time is left |
| **Freeze** | **Code freeze: Tue 2 pm IST** | |
| **E** | Video (§6), README features table, public repo, submission | **Tue 2 pm → 9 pm IST** |

**Rule:** if a P1/P2 item doesn't work on the chip by its target time, drop it and keep the last working build. Re-run `login.py all` (5/5) after every flash.

---

## 8. Done checklist
- [ ] Walkthrough: illustrative (4 steps) and Milenage (7 steps) on the chip, readable from 3 m; no emojis.
- [ ] 3 attack sequences, each ending in a clear rejection with its status word.
- [ ] At least 2 profiles working on the chip, with the source inspector and their controls.
- [ ] The disconnect test works on camera.
- [ ] `host-tests` and `pi/test_offline.py` all pass; `login.py all` 5/5.
- [ ] No full key in the UI or logs (fingerprints only); no XMAC in the trace.
- [ ] `PROGRESS.md` and `README.md` (features table, profiles, limitations) updated; repo public.
- [ ] Video recorded and linked; submitted before Wed 16 Dec, 7:30 am IST.
