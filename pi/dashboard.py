"""Open SIM dashboard: a web page served by the Pi.

    python3 dashboard.py [--port /dev/ttyACM0] [--listen 0.0.0.0:5000] [--fake]
--fake uses a SIMULATED SIM (no board), for building the page; the page says so.
Then open http://<pi-ip>:5000 in the laptop's browser.

The secret key never appears here: only its fingerprint.
"""
import argparse
import threading
import time
from pathlib import Path

import serial
from flask import Flask, jsonify, request, send_from_directory

from glassbox import steps
from login import Demo
from network import Network
from sim_link import SimLink, SimError, default_port
from station import Station, StationError
from walkthrough import Walkthrough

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
    def __init__(self, port: str, fake: bool = False):
        self.fake = fake
        self.port = "simulated" if fake else port
        self.wt = None
        self.station = Station(HERE / "data" / ("subscribers-simulated.json" if fake else "subscribers.json"))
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
        if self.fake:
            from fake_sim import FakeLink
            self.link = FakeLink()
        else:
            self.link = SimLink(self.port)
        self.sim = parse_info(self.link.info())
        if self.sim.get("key") == "test" and self.sim.get("fp") != self.net.k_fp:
            self.net = Network()  # the chip rebooted and forgot its own key: follow it
        self.demo = Demo(self.link, self.net)
        self.wt = Walkthrough(self.demo)

    def _close(self):
        if self.link:
            try:
                self.link.close()
            except Exception:
                pass
        self.link = self.demo = self.wt = None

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

    # ---- walkthrough: prepare (network side), then send (to the chip, now) ----
    def _lost(self, e) -> dict:
        self._close()
        self.error = f"Lost the board ({e}). Press RESET on the Dabao, then click Reconnect."
        return dict(error=self.error, wire=[])

    def wt_prepare(self, name: str) -> dict:
        with self.lock:
            if not self.wt:
                return dict(error=self.error or "Not connected. Click Reconnect.", wire=[])
            try:
                v = self.wt.prepare(name)
            except (SimError, serial.SerialException, OSError) as e:
                return self._lost(e)
            except RuntimeError as e:
                return dict(error=str(e), wire=self.wire())
            self.sim = dict(self.wt.p["info"])
            return dict(v, wire=self.wire())

    def wt_send(self) -> dict:
        with self.lock:
            if not self.wt or not self.wt.p:
                return dict(error=self.error or "Nothing prepared.", wire=[])
            first = self.wt.p["sent"] is None
            try:
                v = self.wt.send()
            except (SimError, serial.SerialException, OSError) as e:
                return self._lost(e)
            self.net = self.demo.net  # provision installs a new key
            res = v["result"]
            if first and res:
                if v["name"] == "provision" and res["tone"] == "ok":
                    self.station.after_issue(self.demo, self.net.k_fp)
                else:
                    self.station.record(v["name"], res["tone"])
            if first and res and v["name"] != "provision":
                self.stats[{"ok": "accepted", "blocked": "blocked", "fail": "failed"}[res["tone"]]] += 1
            pan = v["panels"]["sim"]
            self.sim.update(fp=pan["fp"], key="chip" if pan["origin"] == "made inside the chip" else self.sim.get("key"))
            return dict(v, wire=self.wire())

    # ---- provisioning station ----
    def st_call(self, fn, *args) -> dict:
        with self.lock:
            if not self.demo:
                return dict(error=self.error or "Not connected. Click Reconnect.", wire=[])
            try:
                v = fn(self.demo, *args)
            except StationError as e:
                return dict(error=str(e), wire=self.wire(), station=self.station.view(self.demo))
            except (SimError, serial.SerialException, OSError) as e:
                return self._lost(e)
            self.net = self.demo.net
            if self.station.sim:
                self.sim = dict(self.station.sim)
            return dict(station=v, wire=self.wire())

    def wire(self) -> list:
        return list(self.link.wire) if self.link else []

    def state(self) -> dict:
        return dict(connected=self.demo is not None, port=self.port, error=self.error, simulated=self.fake,
                    station=self.station.view(self.demo),
                    wire=self.wire(),
                    sim=self.sim, stats=self.stats, net_sqn=self.net.sqn, net_fp=self.net.k_fp, idle_steps=steps(None),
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

    @app.post("/api/station/detect")
    def st_detect():
        return jsonify(board.st_call(board.station.detect))

    @app.post("/api/station/register")
    def st_register():
        label = (request.get_json(silent=True) or {}).get("label", "")
        return jsonify(board.st_call(board.station.register, label))

    @app.post("/api/station/verify/start")
    def st_verify_start():
        return jsonify(board.st_call(board.station.start_verify))

    @app.post("/api/station/verify/finish")
    def st_verify_finish():
        return jsonify(board.st_call(board.station.finish_verify))

    @app.post("/api/station/retire/<imsi>")
    def st_retire(imsi):
        return jsonify(board.st_call(board.station.retire, imsi))

    @app.post("/api/wt/prepare/<name>")
    def wt_prepare(name):
        return jsonify(board.wt_prepare(name))

    @app.post("/api/wt/send")
    def wt_send():
        return jsonify(board.wt_send())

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
    ap.add_argument("--fake", action="store_true", help="simulated SIM, no board (development only)")
    a = ap.parse_args()
    board = Board(a.port, fake=a.fake)
    board.connect()
    print("connected" if board.demo else f"not connected: {board.error}")
    host, port = a.listen.rsplit(":", 1)
    create_app(board).run(host=host, port=int(port), threaded=True)


if __name__ == "__main__":
    main()
