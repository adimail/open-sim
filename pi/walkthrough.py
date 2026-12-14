"""Walkthrough: one scenario told as slow, numbered steps for judges and the video.

Two phases, so the viewer sees the network prepare BEFORE anything reaches the chip:
  prepare(name)  reads the SIM's identity and state, builds the challenge (network side)
  send()         delivers it to the chip now, and fills in the remaining steps from the reply

Honest by design: every SIM-side value comes from the chip's real reply (or `sim info`),
and each step says where its values came from ("network", "sim", "device").
The plain key is never shown: only fingerprints.
"""
import os

from network import Network, ProvisionError

SW_OK, SW_MAC_FAIL = 0x9000, 0x9862
SCENARIOS = ("login", "fake", "replay", "wrongkey", "provision")

ATTACKER = {
    "fake": "Rogue base station: no access to the key",
    "replay": "Recorded challenge from an earlier session",
    "wrongkey": "Network provisioned with a different key",
}


def grp(h: str, max_bytes: int = 8) -> str:
    """'23553cbe…' -> '23 55 3C BE …', cut to max_bytes."""
    h = h.upper()
    pairs = [h[i:i + 2] for i in range(0, len(h), 2)]
    s = " ".join(pairs[:max_bytes])
    return s + " …" if len(pairs) > max_bytes else s


def val(label, value, full=None):
    return dict(label=label, value=value, full=full or value)


def step(title, sentence, source, values=(), state="info", arrow=None, active=None):
    return dict(title=title, sentence=sentence, source=source, values=list(values),
                state=state, arrow=arrow, active=active or source)


def arrow(frm, to, label):
    return dict(frm=frm, to=to, label=label)


def imsi_parts(imsi: str) -> str:
    """001010000000001 -> '001 01 0000000001' (country, network, subscriber)."""
    return f"{imsi[:3]} {imsi[3:5]} {imsi[5:]}" if imsi and len(imsi) >= 6 else (imsi or "?")


def parse_info(line: str) -> dict:
    p = line.split()
    d = dict(zip(p[0::2], p[1::2]))
    return dict(imsi=d.get("IMSI"), fp=d.get("KI_FP"), sqn=int(d["SQN"], 16) if "SQN" in d else None,
                key=d.get("KEY"), saved=d.get("SAVED") == "yes",
                vault=d.get("VAULT"), shell=d.get("SHELL"))  # process IDs: the key lives apart from the shell


ORIGIN = {"test": "public 3GPP test key", "chip": "made inside the chip"}


class Walkthrough:
    """Holds the scenario in progress between prepare() and send()."""

    def __init__(self, demo):
        self.demo = demo  # login.Demo: link, net, last
        self.p = None

    # ---------------------------------------------------------------- prepare
    def prepare(self, name: str) -> dict:
        if name not in SCENARIOS:
            raise ValueError(f"unknown scenario {name}")
        d = self.demo
        notes = []
        if name == "replay" and d.last is None:
            first = d.login()  # a real, genuine login, so the attacker has something to record
            if not first["ok"]:
                raise RuntimeError("could not record a genuine login first: " + first["verdict"])
            notes.append("A genuine login just ran, so the attacker had something to record.")
        info = parse_info(d.link.info())
        p = dict(name=name, info=info, notes=notes, sent=None, refs=dict(info=d.link.wire_n))
        if name == "provision":
            p["send_at"] = 1
        else:
            p["imsi"] = self._read_imsi()
            p["refs"]["id"] = d.link.wire_n
            p["send_at"] = 3
            if name == "login":
                p["issuer"], p["ch"] = d.net, d.net.challenge()
            elif name == "fake":
                ch = d.net.challenge()
                d.net.sqn -= 1  # the fake one doesn't consume the real network's SQN
                autn = bytearray(ch.autn)
                autn[15] ^= 0x01  # it has to guess the MAC: one bit wrong is enough
                ch.autn = bytes(autn)
                p["issuer"], p["ch"] = d.net, ch
            elif name == "wrongkey":
                bad = Network(k=os.urandom(16), sqn=d.net.sqn)
                p["issuer"], p["ch"] = bad, bad.challenge()
            elif name == "replay":
                p["issuer"], p["ch"] = d.net, d.last
        self.p = p
        return self.view()

    def _read_imsi(self) -> str:
        from login import decode_imsi
        _, sw = self.demo.link.apdu("00A40004026F07")
        if sw != SW_OK:
            return "?"
        data, sw = self.demo.link.apdu("00B0000009")
        return decode_imsi(data) if sw == SW_OK else "?"

    # ---------------------------------------------------------------- send
    def send(self) -> dict:
        if not self.p:
            raise RuntimeError("nothing prepared")
        if self.p["sent"] is not None:
            return self.view()  # idempotent: Back then Next doesn't resend
        p, d = self.p, self.demo
        if p["name"] == "provision":
            line = d.link.provision()
            p["refs"]["send"] = d.link.wire_n
            r = dict(line=line, old_fp=d.net.k_fp)
            try:
                d.net = Network.from_provision(line)
                d.last = None
                r.update(ok=True, fp=d.net.k_fp, sealed=line.split()[4])
            except (ProvisionError, IndexError) as e:
                r.update(ok=False, error=str(e))
            p["sent"] = r
            return self.view()

        ch = p["ch"]
        data, sw = d.link.apdu(ch.apdu())
        r = dict(sw=sw, resynced=None)
        if p["name"] == "login" and sw == SW_OK and data[:2] == b"\xdc\x0e":
            # The SIM's counter is ahead of ours (e.g. it accepted logins from another network
            # session). Standard 3GPP resync: adopt its SQN from AUTS, then a fresh challenge.
            n = d.net.resync(ch.rand, data[2:16])
            r["resynced"] = n
            if n is not None:
                p["info"]["sqn"] = n
                ch = p["ch"] = d.net.challenge()
                data, sw = d.link.apdu(ch.apdu())
                r["sw"] = sw
        p["refs"]["send"] = d.link.wire_n
        r["reply"] = next((w["text"] for w in reversed(d.link.wire) if w["dir"] == "<"), "")
        r["trace"] = d.link.trace()  # the SIM's own record of what it checked
        p["refs"]["trace"] = d.link.wire_n
        if sw == SW_OK and data[:2] == b"\xdb\x08":
            r["res"] = data[2:10].hex()
            r["res_ok"] = p["issuer"].check_res(ch, data[2:10])
            if p["name"] == "login" and r["res_ok"]:
                d.last = ch
        elif sw == SW_OK and data[:2] == b"\xdc\x0e":
            r["auts"] = data[2:16].hex()
            r["highest"] = d.net.read_auts(ch.rand, data[2:16])
        p["sent"] = r
        return self.view()

    # ---------------------------------------------------------------- view
    def view(self) -> dict:
        p = self.p
        steps = self._provision_steps() if p["name"] == "provision" else self._auth_steps()
        # which protocol-trace line each step's values came from (None = computed by the network)
        refs = p["refs"]
        send = refs.get("send")
        where = {"Identity": refs.get("id"), "Current key": refs.get("info"),
                 "Delivery": send - 1 if send else None, "Key is born": send, "Sealed for the operator": send,
                 "Network authentication": refs.get("trace") or send, "Freshness": refs.get("trace") or send,
                 "Response": send}
        for st in steps:
            st["ref"] = where.get(st["title"]) if st["state"] not in ("pending", "skip") else None
        return dict(name=p["name"], steps=steps, send_at=p["send_at"], sent=p["sent"] is not None,
                    result=self._result(), panels=self._panels(), notes=p["notes"], reply_ref=send)

    def _panels(self) -> dict:
        p, d = self.p, self.demo
        info = p["info"]
        sim_fp, sim_key = info["fp"], info["key"]
        if p["name"] == "provision" and p["sent"] and p["sent"].get("ok"):
            sim_fp, sim_key = p["sent"]["fp"], "chip"
        attacker = p["name"] in ATTACKER
        if attacker and p["name"] == "wrongkey":
            net_fp = p["issuer"].k_fp
        elif attacker and p["name"] == "fake":
            net_fp = "none"
        else:
            net_fp = d.net.k_fp
        return dict(
            network=dict(attacker=attacker, title="Attacker" if attacker else "Private network",
                         sub=ATTACKER.get(p["name"], "Authentication centre (HSS / UDM)"), fp=net_fp),
            device=dict(title="Device", sub="Raspberry Pi 4B: modem and phone", status=self._device_status()),
            sim=dict(title="SIM", sub="Baochip-1x on the Dabao board", fp=sim_fp,
                     origin=ORIGIN.get(sim_key, sim_key or "?")),
        )

    def _device_status(self) -> str:
        p = self.p
        r = p["sent"]
        if r is None:
            return "Connecting…" if p["name"] != "provision" else "Provisioning"
        if p["name"] == "provision":
            return "New key installed" if r.get("ok") else "Provisioning failed"
        if r.get("res_ok"):
            return "Registered · Open SIM · LTE"
        return "Authentication rejected by SIM"

    def _result(self):
        p = self.p
        r = p["sent"]
        if r is None:
            return None
        if p["name"] == "provision":
            if r.get("ok"):
                return dict(tone="ok", text=f"New key active · fingerprint {r['fp']}",
                            detail="Born in the chip. Only its fingerprint and a sealed copy left it.")
            return dict(tone="fail", text="Provisioning failed", detail=r.get("error") or r.get("line", ""))
        sw = r["sw"]
        expect_block = p["name"] != "login"
        if r.get("res_ok"):
            tone = "fail" if expect_block else "ok"
            return dict(tone=tone, text="Registered on the network",
                        detail="The SIM proved its identity; the key never left the chip.")
        if "auts" in r:
            return dict(tone="blocked" if expect_block else "fail", text="Rejected by the SIM · resynchronisation (DC)",
                        detail="This challenge was already used. The SIM accepts each sequence number only once.")
        if sw == SW_MAC_FAIL:
            return dict(tone="blocked" if expect_block else "fail", text="Rejected by the SIM · status 98 62",
                        detail="Without the key, the network signature cannot be produced. The SIM does not respond.")
        return dict(tone="fail", text=f"Unexpected status {sw:04X}", detail="See the wire strip.")

    def _auth_steps(self) -> list:
        p = self.p
        ch, info, r = p["ch"], p["info"], p["sent"]
        attacker = p["name"] in ATTACKER
        who = "attacker" if attacker else "network"
        sender = "The attacker" if attacker else "The network"
        autn = ch.autn.hex()
        s = []
        s.append(step("Identity", "The device reads the subscriber identity from the SIM.", "sim",
                      [val("IMSI", imsi_parts(p["imsi"]), "country 001 · network 01 · subscriber 0000000001")],
                      arrow=arrow("sim", "device", "IMSI")))
        if p["name"] == "replay":
            s.append(step("Challenge", "The attacker reuses a challenge it recorded from an earlier, genuine login.",
                          who, [val("RAND", grp(ch.rand.hex()), ch.rand.hex().upper()),
                                val("SQN", f"{ch.sqn} (already used)")], active="network"))
        else:
            s.append(step("Challenge", f"{sender} generates a random challenge and the next sequence number.",
                          who, [val("RAND", grp(ch.rand.hex()), ch.rand.hex().upper()), val("SQN", str(ch.sqn))],
                          active="network"))
        if p["name"] == "fake":
            sig = "The rogue station has no key, so it has to guess the signature."
        elif p["name"] == "wrongkey":
            sig = "This network signs with a different key than the SIM's."
        elif p["name"] == "replay":
            sig = "The recorded signature is genuine: it was made by the real network."
        else:
            sig = "The network signs the challenge with the shared key."
        s.append(step("Network signature", sig, who,
                      [val("AUTN", f"{grp(autn[:12], 6)} | {grp(autn[12:16], 2)} | {grp(autn[16:])}",
                           "concealed SQN | AMF | MAC = " + autn.upper()),
                       val("MAC", grp(autn[16:]), autn[16:].upper())], active="network"))
        apdu = "sim apdu " + ch.apdu().upper()
        s.append(step("Delivery", "The device forwards the challenge to the SIM, now.", "device",
                      [val("Sent", apdu[:30] + "…", apdu)],
                      state="info" if r else "pending", arrow=arrow("network", "sim", "RAND + AUTN")))
        if r is None:
            s += [step(t, "Waiting for the SIM.", "sim", state="pending") for t in
                  ("Network authentication", "Freshness", "Response")]
            return s

        t = r.get("trace")  # the SIM's own verdicts (`sim trace`); None on older firmware
        mac_fail = (not t["mac_ok"]) if t else r["sw"] == SW_MAC_FAIL
        said = val("Reported by", "the SIM itself (sim trace)" if t else "the station, from the reply")
        if r.get("resynced") is not None:
            s[-1]["values"].append(val("Resync", f"SIM was at SQN {r['resynced']}; network caught up and resent"))
        s.append(step("Network authentication", "The SIM recomputes the signature with its own key.", "sim",
                      [val("Received MAC", grp(ch.autn.hex()[16:]), ch.autn.hex()[16:].upper()),
                       val("SIM verdict", "NO MATCH" if mac_fail else "MATCH"), said],
                      state="block" if mac_fail else "pass"))
        if mac_fail:
            s.append(step("Freshness", "Not reached: the SIM stopped at the signature.", "sim", state="skip"))
            s.append(step("Response", "The SIM refuses. Nothing is stored; its counter is unchanged.", "sim",
                          [val("Status", "98 62 · authentication error")], state="block",
                          arrow=arrow("sim", "network", "98 62")))
            return s
        hi = t["sqn_hi"] if t else info["sqn"]
        got = t["sqn_rx"] if t and t["sqn_rx"] is not None else ch.sqn
        if "auts" in r:
            hi = t["sqn_hi"] if t else r.get("highest", hi)
            s.append(step("Freshness", "The SIM rejects any sequence number it has already seen.", "sim",
                          [val("Received", str(got)), val("Highest accepted", f"{hi} · stale"), said],
                          state="block"))
            s.append(step("Response", "The SIM refuses and sends a resynchronisation token instead of an answer.",
                          "sim", [val("AUTS", grp(r["auts"]), r["auts"].upper())], state="block",
                          arrow=arrow("sim", "network", "DC · resync")))
            return s
        s.append(step("Freshness", "The SIM rejects any sequence number it has already seen.", "sim",
                      [val("Received", str(got)), val("Highest accepted", f"{hi} · fresh"), said],
                      state="pass"))
        ok = r.get("res_ok")
        s.append(step("Response", "The SIM returns its answer; the network compares it with its own.", "sim",
                      [val("RES (SIM)", grp(r["res"]), r["res"].upper()),
                       val("Network", "RES = XRES · registered" if ok else "RES ≠ XRES · rejected")],
                      state="pass" if ok else "fail", arrow=arrow("sim", "network", "RES")))
        return s

    def _provision_steps(self) -> list:
        p = self.p
        info, r = p["info"], p["sent"]
        s = [step("Current key", "The SIM starts with the key it has now. Only its fingerprint is ever shown.",
                  "sim", [val("Fingerprint", info["fp"] or "?"), val("Origin", ORIGIN.get(info["key"], "?"))])]
        if r is None:
            s.append(step("Key is born", "The network asks the SIM to make a new key, now.", "network",
                          [val("Command", "sim provision")], state="pending",
                          arrow=arrow("network", "sim", "make a new key")))
            s += [step(t, "Waiting for the SIM.", "sim", state="pending") for t in
                  ("Sealed for the operator", "Unsealed by the network", "Key installed")]
            return s
        if not r.get("ok"):
            s.append(step("Key is born", "The SIM could not make a key.", "sim",
                          [val("Reply", r.get("line", "?"))], state="fail"))
            return s
        s.append(step("Key is born", "The chip's hardware random generator makes 128 fresh bits. "
                      "They become the new key; the chip saves it only wrapped by its own secret.", "sim",
                      [val("New fingerprint", r["fp"]), val("Plain key", "never leaves the chip")], state="pass",
                      arrow=arrow("network", "sim", "make a new key")))
        sealed = r["sealed"]
        s.append(step("Sealed for the operator", "Only an encrypted copy leaves, readable only with the "
                      "operator's transport key.", "sim",
                      [val("Sealed key", grp(sealed), sealed.upper()), val("Encryption", "AES-128, transport key")],
                      arrow=arrow("sim", "network", "sealed key")))
        s.append(step("Unsealed by the network", "The network decrypts it and checks the fingerprint matches.",
                      "network", [val("Network computes", r["fp"]), val("SIM said", f"{r['fp']} · MATCH")],
                      state="pass"))
        s.append(step("Key installed", "Both sides now share a key that nobody has seen in the clear. "
                      "Log in next to prove it.", "network",
                      [val("Retired", r["old_fp"]), val("Active", r["fp"])], state="pass"))
        return s
