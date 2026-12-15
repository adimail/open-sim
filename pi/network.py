"""The mobile network's authentication centre (AuC), played by the Pi.

It knows the subscriber's key (like a real operator does), builds challenges
(RAND + AUTN), checks the SIM's answer (RES) and handles resync (AUTS).

Key lifecycle: after `sim provision` the chip sends its new key only SEALED with the
operator's transport key. `Network.from_provision()` unseals it, checks the fingerprint,
and keeps the key in memory only, as an operator's authentication centre would.
"""
import os

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

from milenage import Milenage

# 3GPP TS 35.208 Test Set 1: public test values, the same ones the chip uses.
TEST_K = bytes.fromhex("465b5ce8b199b49faa5f0a2ee238a6bc")
TEST_OP = bytes.fromhex("cdc202d5123e20f62b6d676ac72cb318")
AMF = bytes.fromhex("8000")  # "separation bit" set, as for 4G

# DEMO transport key, same as DEMO_TRANSPORT_KEY in src/cmds/sim_cmd/keys.rs.
# Public in this repo, so it protects nothing here; a real operator keeps its own secret.
DEMO_TRANSPORT_KEY = b"OpenSIM-demo-KT1"


def _aes_ecb(key: bytes, block: bytes, decrypt=False) -> bytes:
    c = Cipher(algorithms.AES(key), modes.ECB())
    op = c.decryptor() if decrypt else c.encryptor()
    return op.update(block) + op.finalize()


def fingerprint(key: bytes) -> str:
    """Key check value: first 3 bytes of AES_K(0^16), as 6 hex. Reveals no key bits."""
    return _aes_ecb(key, bytes(16))[:3].hex()


def admin_answer(challenge: bytes, command: str, transport_key: bytes = DEMO_TRANSPORT_KEY) -> bytes:
    """The answer that unlocks ONE admin command on the chip (keys::admin_answer in keys.rs):
    CBC-MAC under the transport key over the challenge (command length folded into its last
    byte) and then the exact command text, padded 80 00…. Bound to that command only."""
    cmd = command.encode()
    if len(cmd) > 255 or len(challenge) != 16:
        raise ValueError("command too long or bad challenge")
    first = bytearray(challenge)
    first[15] ^= len(cmd)
    x = _aes_ecb(transport_key, bytes(first))
    padded = cmd + b"\x80" + bytes((-(len(cmd) + 1)) % 16)
    for i in range(0, len(padded), 16):
        x = _aes_ecb(transport_key, bytes(a ^ b for a, b in zip(x, padded[i:i + 16])))
    return x


def seal(block: bytes, transport_key: bytes = DEMO_TRANSPORT_KEY) -> bytes:
    """AES_KT(block): one 16-byte value (a key or OPc) sealed for the operator, as the chip seals Ki."""
    return _aes_ecb(transport_key, block)


def open_sealed(sealed: bytes, transport_key: bytes = DEMO_TRANSPORT_KEY) -> bytes:
    return _aes_ecb(transport_key, sealed, decrypt=True)


class ProvisionError(Exception):
    pass


def unseal(line: str, transport_key: bytes = DEMO_TRANSPORT_KEY) -> bytes:
    """'PROV KI_FP <fp> SEALED <32 hex>' -> the SIM's new key, after checking its fingerprint."""
    p = line.split()
    if len(p) != 5 or p[0] != "PROV" or p[1] != "KI_FP" or p[3] != "SEALED":
        raise ProvisionError(f"unexpected provision reply: {line!r}")
    sealed = bytes.fromhex(p[4])
    if len(sealed) != 16:
        raise ProvisionError("sealed key must be 16 bytes")
    ki = _aes_ecb(transport_key, sealed, decrypt=True)
    if fingerprint(ki) != p[2]:
        raise ProvisionError("fingerprint mismatch: wrong transport key or damaged reply")
    return ki


def sqn_bytes(n: int) -> bytes:
    return n.to_bytes(6, "big")


class Challenge:
    def __init__(self, rand, autn, sqn, xres, ck, ik):
        self.rand, self.autn, self.sqn = rand, autn, sqn
        self.xres, self.ck, self.ik = xres, ck, ik

    def apdu(self) -> str:
        """AUTHENTICATE command, 3G context: 00 88 00 81 22 10 RAND 10 AUTN."""
        return "0088008122" + "10" + self.rand.hex() + "10" + self.autn.hex()


class Network:
    def __init__(self, k: bytes = TEST_K, op: bytes = TEST_OP, sqn: int = 0, opc: bytes = None):
        self.m = Milenage(k, opc=opc) if opc is not None else Milenage(k, op=op)
        self.k_fp = fingerprint(k)
        self.op = None if opc is not None else op  # public operator constant (unknown if built from OPc)
        self.sealed_k = seal(k)  # the only form in which K may leave the station (see core.py)
        self.sqn = sqn  # last SQN we used for this subscriber

    @classmethod
    def from_provision(cls, line: str) -> "Network":
        """Install the key the SIM just made (new subscriber key: SQN starts again at 0)."""
        return cls(k=unseal(line))

    def challenge(self, sqn: int = None, rand: bytes = None) -> Challenge:
        """New challenge with the next SQN (or a given one)."""
        if sqn is None:
            self.sqn += 1
            sqn = self.sqn
        rand = rand or os.urandom(16)
        s = sqn_bytes(sqn)
        res, ck, ik, ak = self.m.f2345(rand)
        mac_a, _ = self.m.f1(rand, s, AMF)
        autn = bytes(a ^ b for a, b in zip(s, ak)) + AMF + mac_a
        return Challenge(rand, autn, sqn, res, ck, ik)

    def check_res(self, ch: Challenge, res: bytes) -> bool:
        return res == ch.xres

    def read_auts(self, rand: bytes, auts: bytes):
        """Verify AUTS (the SIM's resync token). Returns the SIM's SQN, or None if forged."""
        if len(auts) != 14:
            return None
        ak_star = self.m.f5star(rand)
        sqn_ms = bytes(a ^ b for a, b in zip(auts[:6], ak_star))
        _, mac_s = self.m.f1(rand, sqn_ms, bytes(2))  # AMF = 0000 for resync
        if mac_s != auts[6:]:
            return None
        return int.from_bytes(sqn_ms, "big")

    def resync(self, rand: bytes, auts: bytes):
        """SIM said 'sync failure'. Verify AUTS and adopt the SIM's SQN."""
        n = self.read_auts(rand, auts)
        if n is not None:
            self.sqn = n
        return n
