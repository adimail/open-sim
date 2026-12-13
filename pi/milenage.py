"""3GPP TS 35.206 Milenage, network side (same maths as the chip's milenage.rs).

Uses AES-128 from the `cryptography` package (on the Pi: python3-cryptography).
"""
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes


def _xor(a: bytes, b: bytes) -> bytes:
    return bytes(x ^ y for x, y in zip(a, b))


def _rot(x: bytes, r: int) -> bytes:
    """Cyclic rotate left by r bytes."""
    return x[r:] + x[:r]


def _c(last: int) -> bytes:
    return bytes(15) + bytes([last])


class Milenage:
    def __init__(self, k: bytes, op: bytes = None, opc: bytes = None):
        if len(k) != 16:
            raise ValueError("K must be 16 bytes")
        self._enc = Cipher(algorithms.AES(k), modes.ECB()).encryptor()
        if opc is None:
            if op is None:
                raise ValueError("need OP or OPc")
            opc = _xor(self._aes(op), op)
        self.opc = opc

    def _aes(self, block: bytes) -> bytes:
        return self._enc.update(block)

    def _temp(self, rand: bytes) -> bytes:
        return self._aes(_xor(rand, self.opc))

    def f1(self, rand: bytes, sqn: bytes, amf: bytes):
        """Returns (MAC-A, MAC-S)."""
        temp = self._temp(rand)
        in1 = sqn + amf + sqn + amf
        out1 = _xor(self._aes(_xor(temp, _rot(_xor(in1, self.opc), 8))), self.opc)
        return out1[:8], out1[8:]

    def _out(self, temp: bytes, r: int, c_last: int) -> bytes:
        return _xor(self._aes(_xor(_rot(_xor(temp, self.opc), r), _c(c_last))), self.opc)

    def f2345(self, rand: bytes):
        """Returns (RES, CK, IK, AK)."""
        temp = self._temp(rand)
        out2 = self._out(temp, 0, 0x01)
        return out2[8:16], self._out(temp, 4, 0x02), self._out(temp, 8, 0x04), out2[0:6]

    def f5star(self, rand: bytes) -> bytes:
        return self._out(self._temp(rand), 12, 0x08)[:6]
