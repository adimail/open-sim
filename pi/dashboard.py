"""Open SIM dashboard: a web page served by the Pi.

    python3 dashboard.py [--port /dev/ttyACM0] [--listen 0.0.0.0:5000]
Then open http://<pi-ip>:5000 in the laptop's browser.

The secret key never appears here: only its fingerprint.
"""
import argparse
import threading
import time
from pathlib import Path

import serial
from flask import Flask, jsonify, send_from_directory

from glassbox import steps
from login import Demo
from network import Network
from sim_link import SimLink, SimError, default_port

HERE = Path(__file__).resolve().parent

SCENARIOS = {
    # name: (tone when it went as expected, one-sentence explanation)
    "identity": ("ok", "The phone read the subscriber number from the SIM's IMSI file."),
    "login": ("ok", "The SIM checked the network is genuine, then proved who it is. The key never left the chip."),
    "replay": ("blocked", "An old, recorded challenge was sent again. The SIM refused it and asked to resync."),
    "fake": ("blocked", "A fake network forged the challenge's MAC. The SIM refused to answer."),
    "wrongkey": ("blocked", "This network does not hold the SIM's key, so it cannot prove itself. The SIM refused."),
    "provision": ("ok", "The chip made a new key with its own random generator. Only a fingerprint and a sealed copy for the operator left the chip."),
    "testkey": ("ok", "The SIM is back on the public 3GPP test key."),
}
NO_STEPS = {"identity", "testkey"}


def parse_info(line: str) -> dict:
    """'IMSI 0010… KI_FP 1a2b3c SQN 00000000000A KEY test' -> dict."""
    p = line.split()
    d = dict(zip(p[0::2], p[1::2]))
    return dict(imsi=d.get("IMSI"), fp=d.get("KI_FP"), sqn=int(d["SQN"], 16) if "SQN" in d else None,
                key=d.get("KEY"))


class Board:
    def __init__(self, port: str):
        self.port = port
        self.lock = threading.Lock()
        self.net = Network()  # keeps its SQN across reconnects
        self.link = None
        self.demo = None
        self.error = None
        self.sim = {}
        self.stats = dict(accepted=0, blocked=0, failed=0)
        self.last = None

    # ---- connection ----
    def _open(self):
        self.link = SimLink(self.port)
        self.sim = parse_info(self.link.info())
        if self.sim.get("key") == "test" and self.sim.get("fp") != self.net.k_fp:
            self.net = Network()  # the chip rebooted and forgot its own key: follow it
        self.demo = Demo(self.link, self.net)

    def _close(self):
        if self.link:
            try:
                self.link.close()
            except Exception:
                pass
        self.link = self.demo = None

    def _send_boot(self):
        """Board is in bootloader mode: send `boot` once (same as pressing PROG). Nothing else."""
        s = serial.Serial()
        s.port, s.baudrate, s.timeout, s.write_timeout = self.port, 1000000, 0.2, 2
        s.dtr = s.rts = False
        s.open()
        with s:
            time.sleep(0.25)
            s.write(b"\r\nboot\r\n")
            s.flush()
            time.sleep(0.2)

    def connect(self):
        with self.lock:
            self._close()
            self.error = None
            try:
                self._open()
                return
            except SimError:
                pass  # no app reply: probably still in bootloader mode
            except (serial.SerialException, OSError) as e:
                self.error = f"Dabao not found on {self.port}. Plug it into a black USB port. ({e})"
                return
            self._close()
            try:
                time.sleep(2)
                self._send_boot()
                time.sleep(6)  # the board re-enumerates as the app
                self._open()
            except Exception:
                self._close()
                self.error = "The Dabao is not answering. Press RESET on the board, wait 5 s, then click Connect."

    # ---- scenarios ----
    def run(self, name: str) -> dict:
        with self.lock:
            if not self.demo:
                return dict(error=self.error or "Not connected. Click Connect.")
            self.demo.auth = None
            try:
                r = getattr(self.demo, name)()
                self.net = self.demo.net  # provision / testkey install a new key
                self.sim = parse_info(self.link.info())
            except (SimError, serial.SerialException, OSError) as e:
                self._close()
                self.error = f"Lost the board ({e}). Press RESET on the Dabao, then click Connect."
                return dict(error=self.error)
            tone, detail = SCENARIOS[name]
            if not r["ok"]:
                tone, detail = "fail", "Unexpected result: see the wire log."
            self.stats[{"ok": "accepted", "blocked": "blocked", "fail": "failed"}[tone]] += name not in NO_STEPS
            r.update(name=name, tone=tone, detail=detail, steps=steps(self.demo.auth) if name not in NO_STEPS else None)
            self.last = r
            return r

    def state(self) -> dict:
        return dict(connected=self.demo is not None, port=self.port, error=self.error,
                    sim=self.sim, stats=self.stats, net_sqn=self.net.sqn, idle_steps=steps(None),
                    last=self.last)


def create_app(board: Board) -> Flask:
    app = Flask(__name__, static_folder=None)

    @app.get("/")
    def index():
        return send_from_directory(HERE / "static", "index.html")

    @app.get("/api/state")
    def state():
        return jsonify(board.state())

    @app.post("/api/connect")
    def connect():
        board.connect()
        return jsonify(board.state())

    @app.post("/api/run/<name>")
    def run(name):
        if name not in SCENARIOS:
            return jsonify(error=f"unknown scenario {name}"), 404
        return jsonify(board.run(name))

    return app


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", default=default_port())
    ap.add_argument("--listen", default="0.0.0.0:5000")
    a = ap.parse_args()
    board = Board(a.port)
    board.connect()
    print("connected" if board.demo else f"not connected: {board.error}")
    host, port = a.listen.rsplit(":", 1)
    create_app(board).run(host=host, port=int(port), threaded=True)


if __name__ == "__main__":
    main()
