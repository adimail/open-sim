"""One full SIM login, plus the three attacks, with a plain-English wire log.

usage:  python login.py [--port COM8|/dev/ttyACM0] [identity|login|replay|fake|wrongkey|all|provision|testkey]

`provision` = key lifecycle: the chip makes its own key, the network installs it from
the sealed copy, then a login proves both sides hold the same key. `testkey` undoes it.

Each scenario returns a dict {ok, title, verdict, log:[...]} so the dashboard can reuse it.
"""
import argparse
import os

from network import Network, Challenge, fingerprint, ProvisionError
from sim_link import SimLink

SW_OK, SW_MAC_FAIL = 0x9000, 0x9862
FID_IMSI = "6F07"


def decode_imsi(ef: bytes) -> str:
    """EF_IMSI: length byte, then nibble-swapped digits; first nibble is parity."""
    digits = "".join(f"{b & 0x0F:x}{b >> 4:x}" for b in ef[1:1 + ef[0]])
    return digits[1:].rstrip("f")


def _short(b: bytes) -> str:
    h = b.hex()
    return h if len(h) <= 16 else f"{h[:8]}…{h[-4:]}"


class Demo:
    def __init__(self, link: SimLink, net: Network):
        self.link, self.net = link, net
        self.last: Challenge = None
        self.auth = None  # details of the last AUTHENTICATE, for the dashboard

    def _auth(self, log, ch: Challenge, label="Network → SIM", key_known=True):
        log.append(f'{label}: "prove it\'s you" RAND {_short(ch.rand)}, AUTN {_short(ch.autn)} (SQN {ch.sqn})')
        data, sw = self.link.apdu(ch.apdu())
        self.auth = dict(rand=ch.rand.hex(), autn=ch.autn.hex(), sqn=ch.sqn, sw=f"{sw:04X}",
                         key_known=key_known, highest=None, res=None, auts=None)
        if sw == SW_OK and data[:2] == b"\xdb\x08":
            self.auth["res"] = data[2:10].hex()
        elif sw == SW_OK and data[:2] == b"\xdc\x0e":
            self.auth["auts"] = data[2:16].hex()
            self.auth["highest"] = self.net.read_auts(ch.rand, data[2:16])
        return data, sw

    def identity(self):
        log = ["Phone → SIM: open the IMSI file (SELECT 6F07)"]
        _, sw = self.link.apdu("00A4000402" + FID_IMSI)
        if sw != SW_OK:
            return dict(ok=False, title="Read identity", verdict=f"SELECT failed {sw:04X}", log=log)
        data, sw = self.link.apdu("00B0000009")
        imsi = decode_imsi(data) if sw == SW_OK else "?"
        log.append(f"SIM → Phone: IMSI {imsi}")
        log.append("SIM info: " + self.link.info())
        return dict(ok=sw == SW_OK, title="Read identity", verdict=f"IMSI {imsi}", log=log, imsi=imsi)

    def _built_by(self, log):
        """When another implementation (e.g. Osmocom) built the challenge, say so, with its command."""
        if getattr(self.net, "last_command", None):
            log.append(f"Network: challenge built by {self.net.engine}")
            log.append(f"  $ {self.net.last_command}")

    def login(self, _retry=True):
        log = []
        ch = self.net.challenge()
        self._built_by(log)
        data, sw = self._auth(log, ch)
        if sw == SW_OK and data[:2] == b"\xdb\x08":
            res = data[2:10]
            log.append(f"SIM → Network: answer RES {res.hex()}")
            if self.net.check_res(ch, res):
                self.last = ch
                if getattr(self.net, "last_command", None):
                    log.append(f"Network: the chip's RES = {self.net.engine.split(' (')[0]}'s expected XRES {ch.xres.hex()}")
                log.append(f"Network: RES matches → login OK (session keys CK {_short(ch.ck)}, IK {_short(ch.ik)})")
                return dict(ok=True, title="Log in", verdict="LOGIN OK", log=log)
            log.append("Network: RES does NOT match → rejected")
            return dict(ok=False, title="Log in", verdict="RES mismatch", log=log)
        if sw == SW_OK and data[:2] == b"\xdc\x0e" and _retry:
            n = self.net.resync(ch.rand, data[2:16])
            log.append(f"SIM → Network: sync failure; SIM's last SQN is {n} (AUTS {'genuine' if n is not None else 'FORGED'})")
            if n is None:
                return dict(ok=False, title="Log in", verdict="bad AUTS", log=log)
            again = self.login(_retry=False)
            again["log"] = log + ["Network: resynced, trying again"] + again["log"]
            return again
        log.append(f"SIM → Network: refused ({sw:04X})")
        return dict(ok=False, title="Log in", verdict=f"refused {sw:04X}", log=log)

    def replay(self):
        """Attacker resends the last good challenge it recorded."""
        log = []
        if self.last is None:
            first = self.login()
            log += ["(first a genuine login, so there is something to record)"] + first["log"]
            if not first["ok"]:
                log.append("The genuine login failed, so there is no challenge to replay")
                return dict(ok=False, title="Replay attack", verdict="NOTHING TO REPLAY", log=log)
        log.append("Attacker: replays the recorded challenge")
        data, sw = self._auth(log, self.last, label="Attacker → SIM")
        blocked = sw == SW_OK and data[:2] == b"\xdc\x0e"
        log.append("SIM → Attacker: " + ("sync failure: old SQN, challenge refused" if blocked else f"{data.hex()} {sw:04X}"))
        return dict(ok=blocked, title="Replay attack", verdict="REPLAY BLOCKED" if blocked else "NOT BLOCKED", log=log)

    def fake(self):
        """Fake base station: right format, but forged MAC (it doesn't know the key)."""
        log = ["Fake network: builds a challenge but has to guess the MAC"]
        ch = self.net.challenge()
        self._built_by(log)
        self.net.sqn -= 1  # the fake one doesn't consume the real network's SQN
        autn = bytearray(ch.autn)
        autn[15] ^= 0x01
        ch.autn = bytes(autn)
        data, sw = self._auth(log, ch, label="Fake network → SIM")
        blocked = sw == SW_MAC_FAIL
        log.append("SIM → Fake network: " + ("MAC wrong → refused (9862)" if blocked else f"{sw:04X}"))
        return dict(ok=blocked, title="Fake network", verdict="FAKE NETWORK BLOCKED" if blocked else "NOT BLOCKED", log=log)

    def provision(self):
        """Key lifecycle: born in the chip, sealed for the operator, proven by a login."""
        old_fp = self.net.k_fp
        if getattr(self.net, "test_key_only", False):  # checked BEFORE the chip makes a key
            return dict(ok=False, title="New key", verdict="NOT WITH THIS NETWORK", log=[
                f"{self.net.engine} works with the public test key only: it takes the key on its "
                "command line, where other programs could read a chip-made key. Use --network ours."])
        log = ["Network → SIM: make a new subscriber key (sim provision)"]
        line = self.link.provision()
        if not line.startswith("PROV "):
            log.append(f"SIM: {line}")
            return dict(ok=False, title="New key", verdict="PROVISION FAILED", log=log)
        p = line.split()
        log.append(f"SIM: new key made by the chip's hardware random generator, fingerprint {p[2]}")
        log.append(f"SIM → Network: key SEALED for the operator {_short(bytes.fromhex(p[4]))} (the plain key is never sent)")
        try:
            net = Network.from_provision(line)
        except ProvisionError as e:
            log.append(f"Network: {e}")
            return dict(ok=False, title="New key", verdict="UNSEAL FAILED", log=log)
        self.net, self.last = net, None
        log.append(f"Network: unsealed with its transport key, fingerprint {net.k_fp} matches → key installed")
        log.append(f"Old key {old_fp} is now retired")
        first = self.login()
        log += first["log"]
        ok = first["ok"]
        return dict(ok=ok, title="New key", verdict="NEW KEY ACTIVE" if ok else "LOGIN FAILED", log=log, fp=net.k_fp)

    def testkey(self):
        """Back to the public 3GPP Test Set 1 key (also what a reboot does)."""
        reply = self.link.test_key()
        fresh = getattr(self.net, "fresh", None)  # same kind of network (ours or Osmocom), on the test key
        self.net, self.last = (fresh() if fresh else Network()), None
        log = [f"SIM: {reply}: back to the public test key {self.net.k_fp}"]
        return dict(ok=reply == "OK", title="Test key", verdict="TEST KEY ACTIVE", log=log)

    def wrongkey(self):
        """A network (or cloned-SIM operator) with the wrong key: the SIM refuses it."""
        bad_k = os.urandom(16)
        bad = Network(k=bad_k, sqn=self.net.sqn)
        log = [f"Impostor network with key {fingerprint(bad_k)} (real key {self.net.k_fp})"]
        data, sw = self._auth(log, bad.challenge(), label="Impostor → SIM", key_known=False)
        blocked = sw == SW_MAC_FAIL
        log.append("SIM → Impostor: " + ("key doesn't match → refused (9862)" if blocked else f"{sw:04X}"))
        return dict(ok=blocked, title="Wrong key", verdict="WRONG KEY BLOCKED" if blocked else "NOT BLOCKED", log=log)


def show(r):
    print(f"\n== {r['title']} ==")
    for line in r["log"]:
        print("  " + line)
    print(f"  => {'✅' if r['ok'] else '❌'} {r['verdict']}")


def open_link(a):
    """The SIM: the simulated one (--fake), or the Dabao on --port / found by itself on any OS."""
    if a.fake:
        from fake_sim import FakeLink
        return FakeLink()
    import serial
    from sim_link import find_port, usb_serial_ports
    port = a.port or find_port()
    try:
        return SimLink(port)
    except serial.SerialException as e:
        found = ", ".join(usb_serial_ports()) or "none"
        raise SystemExit(f"Can't open the Dabao on {port} ({e}).\nUSB serial ports on this computer: {found}. "
                         f"Plug the Dabao in (data cable), or pass --port.")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", help="serial port; default: the only USB serial port on this computer")
    ap.add_argument("--network", choices=["ours", "osmocom"], default="ours",
                    help="who builds the challenges: our network.py, or Osmocom's osmo-auc-gen")
    ap.add_argument("--fake", action="store_true", help="simulated SIM, no board (development only)")
    ap.add_argument("scenario", nargs="?", default="all",
                    choices=["identity", "login", "replay", "fake", "wrongkey", "all", "provision", "testkey"])
    a = ap.parse_args()
    if a.network == "osmocom":
        from osmocom import OsmoNetwork, OsmocomError
        net = OsmoNetwork()
    else:
        OsmocomError = ()  # nothing extra to catch
        net = Network()
    with open_link(a) as link:
        print(f"SIM: {'SIMULATED (no board)' if a.fake else link.port}  ·  "
              f"challenges built by: {getattr(net, 'engine', 'Open SIM network.py')}")
        d = Demo(link, net)
        names = ["identity", "login", "replay", "fake", "wrongkey"] if a.scenario == "all" else [a.scenario]
        try:
            results = [getattr(d, n)() for n in names]
        except OsmocomError as e:
            raise SystemExit(f"Osmocom: {e}")
        for r in results:
            show(r)
        print(f"\n{sum(r['ok'] for r in results)}/{len(results)} as expected")


if __name__ == "__main__":
    main()
