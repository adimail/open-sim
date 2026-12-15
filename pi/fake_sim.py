"""A SIMULATED SIM, for building the dashboard without the board (`dashboard.py --fake`).

It answers the same text protocol as the chip (src/cmds/sim_cmd/usim.rs), using the
Python Milenage. It is NOT the demo: the dashboard shows a "Simulated SIM" banner
whenever it is used, and nothing recorded with it should be presented as hardware.
"""
import hmac
import os
from collections import deque

from milenage import Milenage
from network import TEST_K, TEST_OP, DEMO_TRANSPORT_KEY, admin_answer, fingerprint, _aes_ecb
from sim_link import SimLink

EF = {0x2FE2: bytes.fromhex("981000000000000000F1"), 0x6F07: bytes.fromhex("080910100000000010")}


def screen_message(args: str, reply: str):
    """Same rule as usim::screen_message on the chip: the OLED text from the SIM's own reply."""
    p = reply.split()
    field = lambda k: p[p.index(k) + 1] if k in p[:-1] else None
    sub = (args.split() or [""])[0]
    if reply.startswith("PROV "):
        return f"NEW KEY {field('KI_FP')} MADE IN CHIP"
    if reply.startswith("R DB08"):
        return "LOGIN OK network verified"
    if reply == "R 9862":
        return "FAKE NETWORK BLOCKED"
    if reply.startswith("R DC0E"):
        return "REPLAY BLOCKED"
    if sub == "detect" and reply.startswith("IMSI "):
        return f"SIM READY KEY {field('KI_FP')}"
    if sub == "imsi" and reply == "OK":
        return f"IMSI SET {args.split()[1][-10:]}"
    if sub == "test-key" and reply == "OK":
        return "TEST KEY ACTIVE"
    if sub == "summary" and reply.startswith("S "):
        return f"TESTED OK:{field('OK')} BLOCKED:{int(field('MAC')) + int(field('REPLAY'))}"
    return None


from station import check_label  # noqa: E402  (same rule as the chip)


class FakeSim:
    def __init__(self):
        self.screen = None
        self.label = None  # `sim label`: screen only, not saved (sim_cmd.rs)
        self.saved = None  # what the chip keeps through power-off: key, IMSI, SQN (persist.rs)
        self.adm_nonce, self.adm_pending = None, None  # the admin gate (vault.rs)
        self.use_key(TEST_K, "test")

    def power_cycle(self):
        """Unplug and plug back in: RAM is gone, the saved SIM (if any) comes back."""
        self.screen = None
        self.label = None
        self.adm_nonce, self.adm_pending = None, None
        self.use_key(TEST_K, "test")
        if self.saved:
            self.use_key(self.saved["k"], "chip")
            self._set_imsi(self.saved["imsi"])
            self.sqn_ms = self.saved["sqn"]

    def use_key(self, k: bytes, src: str):
        self.k, self.m, self.fp, self.src = k, Milenage(k, op=TEST_OP), fingerprint(k), src
        self.sqn_ms, self.selected = 0, None
        self.counts = dict(OK=0, MAC=0, REPLAY=0)
        self.last = None  # (mac, sqn_rx, sqn_hi, result): `sim trace`
        if src == "test":
            self.imsi, self.ef_imsi = "001010000000001", EF[0x6F07]

    def _set_imsi(self, d: str):
        n = [int(x) for x in d]
        self.imsi = d
        self.ef_imsi = bytes([8, (n[0] << 4) | 9] + [(n[2 + 2 * i] << 4) | n[1 + 2 * i] for i in range(7)])
        self.selected = None

    def handle(self, line: str) -> str:
        if line.strip() == "sim screen":
            return f"SCREEN DRAWN {self.screen}" if self.screen else "SCREEN NONE -"
        words = line.split(None, 2)
        if words[1:2] == ["label"]:  # the shell's own command (sim_cmd.rs): same rule as screen.rs
            try:
                self.label = check_label(words[2] if len(words) > 2 else "")
            except ValueError as e:
                return f"ERR label: {e}"
            self.screen = f"LABEL {self.imsi[-10:]} {self.label}"
            return "OK"
        if line.strip() == "sim home":
            c = self.counts
            self.screen = (f"HOME {self.imsi} {self.fp} {self.src} {'yes' if self.saved else 'no'} "
                           f"{c['OK']} {c['MAC'] + c['REPLAY']}" + (f" {self.label}" if self.label else ""))
            return "OK"
        reply = self._handle(line)
        if self.saved and self.src == "chip":  # keep the saved copy current (new IMSI, accepted login)
            self.saved.update(imsi=self.imsi, sqn=self.sqn_ms)
        msg = screen_message(line.split(None, 1)[1] if " " in line else "", reply)
        if msg:
            self.screen = msg
        return reply

    def _handle(self, line: str) -> str:
        parts = line.split(None, 2)
        if len(parts) < 2 or parts[0] != "sim":
            return "ERR unknown"
        sub, rest = parts[1], (parts[2] if len(parts) > 2 else "")
        if sub == "admin":  # same rule as vault.rs: an answer for ONE exact admin command
            self.adm_pending = None
            if not rest.strip():
                self.adm_nonce = os.urandom(16)
                return "ADM CHALLENGE " + self.adm_nonce.hex().upper()
            nonce, self.adm_nonce = self.adm_nonce, None
            if nonce is None:
                return "ERR admin: ask for a challenge first"
            try:
                got = bytes.fromhex(rest.strip())
            except ValueError:
                got = b""
            if len(got) != 16:
                return "ERR admin refused"
            self.adm_pending = (nonce, got)
            return "OK"
        pending, self.adm_pending = self.adm_pending, None  # for the very next command only
        if sub in ("imsi", "provision", "test-key"):
            if pending is None:
                return "ERR admin required"
            command = line.strip()[len("sim"):].strip()
            if not hmac.compare_digest(pending[1], admin_answer(pending[0], command)):
                return "ERR admin refused"
        if sub in ("info", "detect"):
            return (f"IMSI {self.imsi} KI_FP {self.fp} SQN {self.sqn_ms:012X} KEY {self.src} "
                    f"SAVED {'yes' if self.saved else 'no'}")
        if sub == "trace":
            if not self.last:
                return "T NONE"
            mac, rx, hi, res = self.last
            return f"T MAC {mac} SQN_RX {'-' if rx is None else f'{rx:012X}'} SQN_HI {hi:012X} RESULT {res}"
        if sub == "summary":
            c = self.counts
            return f"S OK {c['OK']} MAC {c['MAC']} REPLAY {c['REPLAY']}"
        if sub == "imsi":
            d = rest.strip()
            if len(d) != 15 or not d.isdigit():
                return "ERR imsi must be 15 digits"
            self._set_imsi(d)
            return "OK"
        if sub == "test-key":
            self.label = None
            self.use_key(TEST_K, "test")
            self.saved = None  # retire wipes the saved slots
            return "OK"
        if sub == "provision":
            ki = os.urandom(16)
            self.label = None
            self.use_key(ki, "chip")  # keeps the IMSI, like the chip
            self.saved = dict(k=ki, imsi=self.imsi, sqn=0)
            return f"PROV KI_FP {self.fp} SEALED {_aes_ecb(DEMO_TRANSPORT_KEY, ki).hex().upper()}"
        if sub == "apdu":
            try:
                a = bytes.fromhex(rest.replace(" ", ""))
            except ValueError:
                return "ERR bad hex"
            r = self.apdu(a)
            return f"R {r[:-2].hex().upper()} {r[-2:].hex().upper()}" if len(r) > 2 else f"R {r.hex().upper()}"
        return "sim [info|detect|apdu <hex>|admin [<answer>]|provision|test-key|imsi <15 digits>|summary|screen|trace|label <text>|home]"

    def apdu(self, a: bytes) -> bytes:
        if len(a) < 4:
            return bytes.fromhex("6700")
        ins = a[1]
        if ins == 0xA4:
            fid = int.from_bytes(a[5:7], "big")
            if fid in EF or fid == 0x3F00:
                self.selected = fid
                return bytes.fromhex("9000")
            return bytes.fromhex("6A82")
        if ins == 0xB0:
            if self.selected not in EF:
                return bytes.fromhex("6986")
            data = self.ef_imsi if self.selected == 0x6F07 else EF[self.selected]
            return data + bytes.fromhex("9000")
        if ins == 0x88:
            rand, autn = a[6:22], a[23:39]
            res, ck, ik, ak = self.m.f2345(rand)
            sqn = bytes(x ^ y for x, y in zip(autn[:6], ak))
            xmac, _ = self.m.f1(rand, sqn, autn[6:8])
            hi = self.sqn_ms
            if xmac != autn[8:16]:
                self.counts["MAC"] += 1
                self.last = ("BAD", None, hi, "FAKE")
                return bytes.fromhex("9862")
            n = int.from_bytes(sqn, "big")
            if n <= self.sqn_ms:
                self.counts["REPLAY"] += 1
                self.last = ("OK", n, hi, "REPLAY")
                ms = self.sqn_ms.to_bytes(6, "big")
                ak_star = self.m.f5star(rand)
                _, mac_s = self.m.f1(rand, ms, bytes(2))
                return b"\xdc\x0e" + bytes(x ^ y for x, y in zip(ms, ak_star)) + mac_s + bytes.fromhex("9000")
            self.sqn_ms = n
            self.counts["OK"] += 1
            self.last = ("OK", n, hi, "ACCEPT")
            return b"\xdb\x08" + res + b"\x10" + ck + b"\x10" + ik + bytes.fromhex("9000")
        return bytes.fromhex("6D00")


class FakeLink(SimLink):
    """Same interface as SimLink (info, apdu, provision, wire…), no serial port."""

    simulated = True

    def __init__(self, port: str = "simulated"):
        self.port, self.timeout = port, 5.0
        self.sim = FakeSim()
        self.wire, self.wire_n = deque(maxlen=40), 0

    def close(self):
        pass

    def command(self, line: str) -> str:
        import time
        self._record(">", line)
        t0 = time.perf_counter()
        reply = self.sim.handle(line)
        ms = round((time.perf_counter() - t0) * 1000, 2)
        self._record("<", reply, ms, ms)
        return reply
