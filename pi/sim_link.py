"""The 'phone': carries messages between the network and the SIM over USB serial.

Talks the text protocol from NEXT-STEPS.md B1:
  sim info / sim apdu <hex> / sim admin  ->  one reply line (IMSI… / R … / ADM … / OK / ERR …)

IMPORTANT: the chip's USB console freezes if a long line arrives in one burst,
so every command is sent ONE CHARACTER AT A TIME with a short gap (PACE_S).
"""
import glob
import os
import re
import sys
import time
from collections import deque

import serial

PACE_S = 0.002  # gap between characters; 2 ms is proven over 70+ long lines
# Commands that never change the SIM's screen: they don't make the idle home page due again.
QUIET = ("sim info", "sim screen", "sim trace", "sim home", "sim summary")
REPLY_PREFIXES = ("R ", "OK", "ERR", "IMSI ", "PROV ", "S ", "SCREEN ", "T ", "AES ", "ADM ", "sim [")  # "sim [": usage line
# (an unknown command on older firmware): answer at once instead of a 5 s timeout


def usb_serial_ports() -> list:
    """USB serial ports on this computer, on any OS. Bluetooth and built-in serial ports
    have no USB vendor ID, so they are left out (on some laptops COM8 is Bluetooth)."""
    try:
        from serial.tools import list_ports
    except ImportError:
        return []
    return sorted(p.device for p in list_ports.comports() if p.vid is not None)


def default_port() -> str:
    """The usual name (Pi /dev/ttyACM0, Windows team laptop COM8). The dashboard keeps this fixed:
    it runs for hours and the board changes port between bootloader and app mode on Windows."""
    return "COM8" if sys.platform.startswith("win") else "/dev/ttyACM0"


AUTO = "auto"


def dashboard_port() -> str:
    """The dashboard's default. On Linux (the Pi): "auto", looked up again at every open, because
    after a RESET the board can come back as /dev/ttyACM1 while ttyACM0 is still held (seen on the
    board). Elsewhere: the fixed default_port(), as the Windows COM7/COM8 split needs."""
    return AUTO if sys.platform.startswith("linux") else default_port()


def resolve_port(port: str) -> str:
    """"auto" -> the Dabao's port right now, by its USB id. The id differs by mode
    (usb-Baochip_Baochip-1x_... flashing, usb-Baochip_Dabao_... app), so it is looked up at
    every open, never fixed once at start. Any other name is returned as it is."""
    if port != AUTO:
        return port
    ids = sorted(glob.glob("/dev/serial/by-id/usb-Baochip_*"))
    return os.path.realpath(ids[0]) if ids else "/dev/ttyACM0"


def find_port() -> str:
    """For one-shot tools (login.py, boot_chip.py) on any computer: the Dabao found by itself, i.e.
    the only USB modem-type serial port (Linux /dev/ttyACM*, Mac usbmodem, Windows a USB COM port).
    Anything else (none, several, or e.g. a /dev/ttyUSB adapter): default_port(); pass --port to choose."""
    usb = usb_serial_ports()
    if sys.platform.startswith("linux"):
        usb = [p for p in usb if p.startswith("/dev/ttyACM")]
    elif sys.platform == "darwin":
        usb = [p for p in usb if "usbmodem" in p]
    return usb[0] if len(usb) == 1 else default_port()


def port_exists(port: str) -> bool:
    """Is this serial port plugged in? On Windows a COM port is not a file, so os.path.exists
    is always False there: ask the OS's port list instead (other names: still a file check)."""
    if not (sys.platform.startswith("win") and re.fullmatch(r"(\\\\\.\\)?COM\d+", port, re.I)):
        return os.path.exists(port)
    try:
        from serial.tools import list_ports
    except ImportError:
        return True  # can't tell: assume present, the next command will find out
    return any(p.device.upper() == port.upper() for p in list_ports.comports())


class SimError(Exception):
    pass


def parse_trace(line: str) -> dict | None:
    """'T MAC OK SQN_RX 000000000012 SQN_HI 000000000011 RESULT ACCEPT' -> dict."""
    p = line.split()
    if len(p) != 9 or p[0] != "T":
        return None
    d = dict(zip(p[1::2], p[2::2]))
    try:
        return dict(mac_ok=d["MAC"] == "OK", sqn_rx=None if d["SQN_RX"] == "-" else int(d["SQN_RX"], 16),
                    sqn_hi=int(d["SQN_HI"], 16), result=d["RESULT"])
    except (KeyError, ValueError):
        return None


class SimLink:
    def __init__(self, port: str = None, timeout: float = 5.0):
        self.port = resolve_port(port or default_port())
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
        self.wire = deque(maxlen=40)  # exact lines sent (">") and received ("<"), for the wire strip
        self.wire_n = 0  # total lines ever recorded, so the page can tell what is new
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
            # read(1) returns as soon as a byte arrives; then take whatever else is waiting.
            # (read(4096) would sit out the full 50 ms timeout on every reply.)
            chunk = self.s.read(1)
            if chunk:
                chunk += self.s.read(self.s.in_waiting)
            self._buf += chunk
        line, self._buf = self._buf.split(b"\n", 1)
        return line.decode("utf-8", "replace").strip("\r ")

    # When the chip last got a command, and whether its screen changed since the home page.
    last_t = 0.0
    home_due = False

    def _record(self, direction: str, text: str, rtt_ms=None, resp_ms=None):
        """One line of the protocol trace: wall-clock time, and for replies two measurements:
        rtt  = first character sent -> reply received (includes our 2 ms/char sending pace)
        resp = last character sent -> reply received (the chip's work plus USB, no pacing)"""
        if direction == ">":
            self.last_t = time.monotonic()
            if text not in QUIET:
                self.home_due = True  # something may have changed the SIM's screen
        self.wire_n += 1
        self.wire.append(dict(n=self.wire_n, dir=direction, text=text, t=round(time.time() * 1000),
                              rtt=rtt_ms, resp=resp_ms))

    def command(self, line: str) -> str:
        """Send one command, return the one reply line (ignores echo and log lines)."""
        self._buf = b""
        self._record(">", line)
        t0 = time.perf_counter()
        self._send(line)
        t_sent = time.perf_counter()
        deadline = time.time() + self.timeout
        while True:
            got = self._read_line(deadline)
            if got is None:
                raise SimError(f"no reply to {line!r} within {self.timeout}s (frozen? press RESET)")
            if got.startswith(REPLY_PREFIXES):
                t1 = time.perf_counter()
                self._record("<", got, round((t1 - t0) * 1000, 2), round((t1 - t_sent) * 1000, 2))
                return got

    # ---- protocol ----
    def info(self) -> str:
        return self.command("sim info")

    def admin(self, command: str) -> bool:
        """Unlock ONE admin command (imsi, provision, test-key), as a real SIM asks for its
        administrative key: the chip sends a random challenge, the station answers with a MAC
        under the operator's transport key over the challenge and this exact `command`
        (network.admin_answer), so the unlock can't be used for any other command. False on
        older firmware without the gate, or if the SIM refused: then the command itself answers
        `ERR admin …`, which the caller reports. A refusal is an answer, not a lost link."""
        from network import admin_answer
        c = self.command("sim admin")
        if not c.startswith("ADM CHALLENGE "):
            return False
        try:
            answer = admin_answer(bytes.fromhex(c.split()[2]), command)
        except (IndexError, ValueError):
            return False
        return self.command("sim admin " + answer.hex().upper()) == "OK"

    def provision(self) -> str:
        """Chip makes a new key: 'PROV KI_FP <fp> SEALED <hex>' (never the plain key)."""
        self.admin("provision")
        return self.command("sim provision")

    def test_key(self) -> str:
        self.admin("test-key")
        return self.command("sim test-key")

    def detect(self) -> str:
        """Like info(), and the SIM shows 'SIM READY KEY <fp>' on its own screen."""
        return self.command("sim detect")

    def set_imsi(self, imsi: str) -> str:
        self.admin("imsi " + imsi)
        return self.command("sim imsi " + imsi)

    def label(self, text: str) -> str:
        """Show the subscriber label on the SIM's screen (1-16 plain characters; the chip checks)."""
        return self.command("sim label " + text)

    def home(self) -> str:
        """The idle page: the SIM draws its own facts (label, number, key, counts) once."""
        r = self.command("sim home")
        self.home_due = False  # also on older firmware (usage line): don't ask again and again
        return r

    def screen(self) -> str:
        """'SCREEN <DRAWN|NOPANEL|NONE> <text>': what the SIM last put on its own OLED."""
        return self.command("sim screen")

    def trace(self) -> dict | None:
        """The SIM's own record of its last challenge check ('T MAC OK SQN_RX … SQN_HI … RESULT …').
        None on firmware without `sim trace`, or before any challenge."""
        return parse_trace(self.command("sim trace"))

    def summary(self) -> str:
        """'S OK <n> MAC <n> REPLAY <n>': the SIM's own counts since its current key."""
        return self.command("sim summary")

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
