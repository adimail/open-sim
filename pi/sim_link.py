"""The 'phone': carries messages between the network and the SIM over USB serial.

Talks the text protocol from NEXT-STEPS.md B1:
  sim info / sim apdu <hex> / sim reset-sqn  ->  one reply line (IMSI… / R … / OK / ERR …)

IMPORTANT: the chip's USB console freezes if a long line arrives in one burst,
so every command is sent ONE CHARACTER AT A TIME with a short gap (PACE_S).
"""
import sys
import time

import serial

PACE_S = 0.002  # gap between characters; 2 ms is proven over 70+ long lines
REPLY_PREFIXES = ("R ", "OK", "ERR", "IMSI ", "PROV ")


def default_port() -> str:
    return "COM8" if sys.platform.startswith("win") else "/dev/ttyACM0"


class SimError(Exception):
    pass


class SimLink:
    def __init__(self, port: str = None, timeout: float = 5.0):
        self.port = port or default_port()
        self.timeout = timeout
        s = serial.Serial()
        s.port = self.port
        s.baudrate = 1000000  # ignored by USB serial, kept for clarity
        s.timeout = 0.05
        s.write_timeout = 2
        s.dtr = False  # don't toggle control lines: they can reset some boards
        s.rts = False
        s.open()
        self.s = s
        self._buf = b""
        time.sleep(0.25)
        self._send("")  # finish any half-typed line on the chip
        self._drain(0.5)

    def close(self):
        self.s.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()

    # ---- low level ----
    def _send(self, line: str):
        for ch in (line + "\r\n").encode():
            self.s.write(bytes([ch]))
            self.s.flush()
            time.sleep(PACE_S)

    def _drain(self, secs: float):
        end = time.time() + secs
        while time.time() < end:
            self.s.read(4096)
        self._buf = b""

    def _read_line(self, deadline: float):
        while b"\n" not in self._buf:
            if time.time() > deadline:
                return None
            self._buf += self.s.read(4096)
        line, self._buf = self._buf.split(b"\n", 1)
        return line.decode("utf-8", "replace").strip("\r ")

    def command(self, line: str) -> str:
        """Send one command, return the one reply line (ignores echo and log lines)."""
        self._buf = b""
        self._send(line)
        deadline = time.time() + self.timeout
        while True:
            got = self._read_line(deadline)
            if got is None:
                raise SimError(f"no reply to {line!r} within {self.timeout}s (frozen? press RESET)")
            if got.startswith(REPLY_PREFIXES):
                return got

    # ---- protocol ----
    def info(self) -> str:
        return self.command("sim info")

    def reset_sqn(self) -> str:
        return self.command("sim reset-sqn")

    def provision(self) -> str:
        """Chip makes a new key: 'PROV KI_FP <fp> SEALED <hex>' (never the plain key)."""
        return self.command("sim provision")

    def test_key(self) -> str:
        return self.command("sim test-key")

    def apdu(self, apdu_hex: str):
        """Returns (data bytes, status word as int)."""
        reply = self.command("sim apdu " + apdu_hex)
        return parse_r(reply)


def parse_r(reply: str):
    """'R <data> <SW>' or 'R <SW>'  ->  (data, sw)."""
    if not reply.startswith("R "):
        raise SimError(f"unexpected reply: {reply!r}")
    parts = reply[2:].split()
    if len(parts) == 1:
        data, sw = b"", parts[0]
    elif len(parts) == 2:
        data, sw = bytes.fromhex(parts[0]), parts[1]
    else:
        raise SimError(f"bad R line: {reply!r}")
    return data, int(sw, 16)
