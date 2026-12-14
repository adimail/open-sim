"""The mobile network's authentication centre (AuC), played by the Pi.

It knows the subscriber's key (like a real operator does), builds challenges
(RAND + AUTN), checks the SIM's answer (RES) and handles resync (AUTS).
"""
import os

from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

from milenage import Milenage

# 3GPP TS 35.208 Test Set 1: public test values, the same ones the chip uses.
TEST_K = bytes.fromhex("465b5ce8b199b49faa5f0a2ee238a6bc")
TEST_OP = bytes.fromhex("cdc202d5123e20f62b6d676ac72cb318")
AMF = bytes.fromhex("8000")  # "separation bit" set, as for 4G


def _aes_ecb(key: bytes, block: bytes, decrypt=False) -> bytes:
    c = Cipher(algorithms.AES(key), modes.ECB())
    op = c.decryptor() if decrypt else c.encryptor()
    return op.update(block) + op.finalize()


def fingerprint(key: bytes) -> str:
    """Key check value: first 3 bytes of AES_K(0^16), as 6 hex. Reveals no key bits."""
    return _aes_ecb(key, bytes(16))[:3].hex()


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
    def __init__(self, k: bytes = TEST_K, op: bytes = TEST_OP, sqn: int = 0):
        self.m = Milenage(k, op=op)
        self.k_fp = fingerprint(k)
        self.sqn = sqn  # last SQN we used for this subscriber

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
