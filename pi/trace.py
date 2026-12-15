"""Decode protocol-trace lines into plain English, like a logic analyser's protocol decoder.

Only describes what the bytes are; it never adds information the line doesn't contain.
"""

SW = {
    "9000": "OK",
    "9862": "authentication error: network signature (MAC) wrong",
    "6700": "wrong length",
    "6986": "no file selected",
    "6A82": "file not found",
    "6A86": "wrong parameters",
    "6B00": "offset out of range",
    "6D00": "unknown instruction",
    "6E00": "wrong class",
}
FILES = {"6F07": "IMSI", "2FE2": "ICCID", "3F00": "root (MF)"}
COMMANDS = {
    "info": "read identity, key fingerprint, counter",
    "detect": "detect: identity, and SIM READY on its screen",
    "provision": "make a new key inside the chip (TRNG)",
    "test-key": "back to the public 3GPP test key",
    "summary": "ask for the SIM's own counts",
    "screen": "read back what the SIM's screen shows",
    "trace": "ask the SIM what it checked in the last challenge",
}


def decode(direction: str, text: str) -> str:
    t = text.strip()
    if direction == ">":
        p = t.split(None, 2)
        if len(p) < 2 or p[0] != "sim":
            return ""
        if p[1] == "admin":
            return "admin unlock: answer the challenge (one command)" if len(p) > 2 else "admin unlock: ask for a challenge"
        if p[1] == "imsi":
            return "write subscriber number " + (p[2] if len(p) > 2 else "")
        if p[1] != "apdu":
            return COMMANDS.get(p[1], "")
        apdu = (p[2] if len(p) > 2 else "").replace(" ", "").upper()
        ins = apdu[2:4]
        if ins == "A4":
            fid = apdu[10:14]
            return f"SELECT file {fid} ({FILES.get(fid, '?')})"
        if ins == "B0":
            return "READ BINARY: read the selected file"
        if ins == "88":
            return "AUTHENTICATE: challenge RAND + network signature AUTN"
        return "APDU"
    # replies
    if t.startswith("R "):
        parts = t[2:].split()
        sw = parts[-1]
        data = parts[0] if len(parts) == 2 else ""
        if data.startswith("DB08"):
            return "accepted: answer RES + session keys CK, IK"
        if data.startswith("DC0E"):
            return "refused: challenge already used; resync token AUTS"
        if data:
            return f"{len(data) // 2} bytes, {SW.get(sw, 'status ' + sw)}"
        return SW.get(sw, "status " + sw)
    if t.startswith("IMSI "):
        return "identity, key fingerprint, highest accepted counter"
    if t.startswith("ADM CHALLENGE"):
        return "challenge: answer with it encrypted under the operator's transport key"
    if t.startswith("PROV "):
        return "new key: fingerprint + sealed copy (never the key)"
    if t == "T NONE":
        return "no challenge checked yet"
    if t.startswith("T "):
        from sim_link import parse_trace
        tr = parse_trace(t)
        if not tr:
            return ""
        if not tr["mac_ok"]:
            return f"SIM: signature wrong, fake network (highest accepted {tr['sqn_hi']})"
        verdict = {"ACCEPT": "fresh, accepted", "REPLAY": "already used, refused"}.get(tr["result"], tr["result"])
        return f"SIM: signature right; counter {tr['sqn_rx']} vs highest {tr['sqn_hi']}: {verdict}"
    if t.startswith("sim ["):
        return "unknown command on this firmware"
    if t.startswith("S "):
        return "the SIM's own counts since its current key"
    if t.startswith("SCREEN "):
        state = t.split()[1] if len(t.split()) > 1 else ""
        return {"DRAWN": "on its screen now", "NOPANEL": "chosen, but no screen answered",
                "NONE": "nothing shown yet"}.get(state, "")
    if t == "OK":
        return "done"
    if t.startswith("ERR"):
        return "error"
    return ""
