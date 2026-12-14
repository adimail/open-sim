"""Challenges built by Osmocom, not by us.

`osmo-auc-gen` is the authentication tool of libosmocore, the library under the Osmocom
open-source mobile core (OsmoHLR). Here it replaces our own Milenage on the network side:
it builds RAND + AUTN and the expected answer (XRES), and the SIM must accept the challenge
and give exactly that answer. If it does, an independent implementation of the 3GPP standard
and our chip agree, which is what any standard network core needs.

    On the Pi (Debian):  sudo apt install libosmocore-utils
    Then:                python3 login.py --network osmocom all

The key is passed to osmo-auc-gen on its command line (that's how the tool works), so it is
visible to other programs on this computer while it runs. So this mode accepts ONLY the public
test key, and `login.py --network osmocom provision` is refused before the chip makes a key.
Logs never show the key, only its fingerprint.
"""
import os
import re
import shutil
import subprocess

from network import AMF, TEST_K, TEST_OP, Challenge, Network, fingerprint

TOOL = "osmo-auc-gen"
INSTALL_HINT = "install it on the Pi with: sudo apt install libosmocore-utils"


class OsmocomError(Exception):
    pass


def parse_output(text: str) -> dict:
    """osmo-auc-gen's 'LABEL:<tab>value' lines -> {label: value} (RAND, AUTN, IK, CK, RES, SQN...)."""
    return dict(re.findall(r"^([A-Za-z.]+):\t(\S+)$", text, re.M))


def run_tool(args: list) -> str:
    if not shutil.which(TOOL):
        raise OsmocomError(f"{TOOL} not found: {INSTALL_HINT}")
    try:
        p = subprocess.run([TOOL] + args, capture_output=True, text=True, timeout=10)
    except subprocess.TimeoutExpired:
        raise OsmocomError(f"{TOOL} did not answer within 10 s")
    except OSError as e:
        raise OsmocomError(f"{TOOL} could not start: {e}")
    if p.returncode != 0:
        raise OsmocomError(f"{TOOL} failed ({p.returncode}): {p.stderr.strip() or p.stdout.strip()}")
    return p.stdout


class OsmoNetwork(Network):
    """Same interface as network.Network; only the challenge comes from osmo-auc-gen.
    (Resync after a 'sync failure' still uses network.Network: it only reads the SIM's SQN.)"""

    engine = "Osmocom osmo-auc-gen (libosmocore)"
    test_key_only = True  # see below: login.py refuses `provision` with this network

    def __init__(self, k: bytes = TEST_K, op: bytes = TEST_OP, sqn: int = 0, runner=run_tool):
        if k != TEST_K:
            # osmo-auc-gen takes K on its command line, readable by any program on this computer
            # (ps, /proc). Fine for the public test key; never for a real or chip-made key.
            raise OsmocomError("Osmocom mode uses the public test key only: the tool takes the key "
                               "on its command line, where other programs could read it")
        super().__init__(k=k, op=op, sqn=sqn)
        self._k, self._op, self._run = k, op, runner
        self.last_command = None  # for the log, with the key replaced by its fingerprint

    def fresh(self) -> "OsmoNetwork":
        """The same Osmocom network, back on the test key with a new SQN history (after `sim test-key`)."""
        return OsmoNetwork(runner=self._run)

    def challenge(self, sqn: int = None, rand: bytes = None) -> Challenge:
        if sqn is None:
            self.sqn += 1
            sqn = self.sqn
        rand = rand or os.urandom(16)
        args = ["-3", "-a", "milenage", "-k", self._k.hex(), "-O", self._op.hex(),
                "-f", AMF.hex(), "-s", str(sqn), "-r", rand.hex()]
        out = parse_output(self._run(args))
        self.last_command = " ".join([TOOL] + args).replace(self._k.hex(), f"<K fp {fingerprint(self._k)}>")
        try:
            got = {k: bytes.fromhex(out[k]) for k in ("RAND", "AUTN", "RES", "CK", "IK")}
            used_sqn = int(out["SQN"])
        except (KeyError, ValueError) as e:
            raise OsmocomError(f"unexpected {TOOL} output (missing {e})")
        if got["RAND"] != rand or used_sqn != sqn:
            raise OsmocomError(f"{TOOL} used RAND/SQN {out['RAND']}/{used_sqn}, asked {rand.hex()}/{sqn}")
        return Challenge(rand, got["AUTN"], sqn, got["RES"], got["CK"], got["IK"])
