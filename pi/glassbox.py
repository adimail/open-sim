"""'Inside the SIM': the 5 steps of one AUTHENTICATE, for the dashboard.

Honest by design: each step's pass/fail comes from the chip's real reply
(DB08 = accepted, 9862 = MAC wrong, DC0E = old SQN); the values shown are
what was sent, or what the SIM sent back.
"""

STEPS = [
    ("Challenge arrives", "RAND (random) and AUTN = SQN⊕AK ‖ AMF ‖ MAC"),
    ("Unmask the sequence number", "AK = f5(K, RAND), then SQN = (SQN⊕AK) ⊕ AK"),
    ("Is this our network?", "MAC must equal f1(K, SQN, RAND, AMF)"),
    ("Is the challenge new?", "SQN must be higher than any accepted before"),
    ("Answer", "RES = f2, CK = f3, IK = f4, or refuse"),
]


def _grp(h: str) -> str:
    return " ".join(h[i:i + 2] for i in range(0, len(h), 2)).upper()


def steps(auth):
    """auth: Demo.auth dict, or None. Returns a list of 5 step dicts."""
    out = [dict(n=i + 1, title=t, what=w, state="idle", badge="", vals=[]) for i, (t, w) in enumerate(STEPS)]
    if not auth:
        return out

    def put(i, state, badge, vals=()):
        out[i].update(state=state, badge=badge, vals=[list(v) for v in vals])

    autn = auth["autn"]
    put(0, "info", "received", [("RAND", _grp(auth["rand"])),
                                ("AUTN", f"{_grp(autn[:12])} | {_grp(autn[12:16])} | {_grp(autn[16:])}")])
    if auth["key_known"]:
        put(1, "info", "done", [("SQN", str(auth["sqn"]))])
    else:
        put(1, "info", "done", [("SQN", "garbage: wrong key gives the wrong AK")])

    sw = auth["sw"]
    if auth["res"]:
        put(2, "pass", "genuine")
        put(3, "pass", "fresh", [("SQN", f"{auth['sqn']} is new")])
        put(4, "pass", "accepted", [("RES", _grp(auth["res"])), ("CK, IK", "derived; stay in the SIM / phone")])
    elif auth["auts"]:
        put(2, "pass", "genuine")
        hi = auth["highest"]
        put(3, "fail", "replay", [("SQN received", str(auth["sqn"])),
                                   ("Highest seen", str(hi) if hi is not None else "?")])
        put(4, "fail", "refused + resync", [("AUTS", _grp(auth["auts"]))])
    elif sw == "9862":
        put(2, "fail", "forged", [("Result", "MAC does not match")])
        put(3, "skip", "skipped")
        put(4, "fail", "refused", [("Status", "98 62 authentication error"), ("Stored", "nothing, SQN unchanged")])
    else:
        put(4, "fail", f"status {sw}")
    return out
