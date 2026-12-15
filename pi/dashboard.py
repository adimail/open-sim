"""Open SIM dashboard: a web page served by the Pi.

    python3 dashboard.py [--port /dev/ttyACM0] [--listen 0.0.0.0:5000] [--fake]

Other computers need the password it prints at start (kept in data/access.json): see access.py.
--fake uses a SIMULATED SIM (no board), for building the page; the page says so.
Then open http://<pi-ip>:5000 in the laptop's browser.

The secret key never appears here: only its fingerprint.
"""
import argparse
import os
import platform
import json
import threading
import time
from pathlib import Path

import serial
from flask import Flask, Response, jsonify, redirect, render_template, request, session

from glassbox import steps
from login import Demo
from network import Network
from sim_link import SimLink, SimError, dashboard_port, port_exists, resolve_port, usb_serial_ports
from station import Station, StationError
from trace import decode
from walkthrough import Walkthrough
from bench_setup import Setup, SetupError
import access

HOST_OS = {"Darwin": "macOS"}.get(platform.system(), platform.system())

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
                key=d.get("KEY"), saved=d.get("SAVED") == "yes",
                vault=d.get("VAULT"), shell=d.get("SHELL"))  # process IDs: the key lives apart from the shell


class Board:
    def __init__(self, port: str, fake: bool = False):
        self.fake = fake
        self.port = "simulated" if fake else port
        self.wt = None
        self.station = Station(HERE / "data" / ("subscribers-simulated.json" if fake else "subscribers.json"))
        self.station.port, self.station.simulated = self.port, fake
        self.setup = Setup(HERE / "data" / ("setup-simulated.json" if fake else "setup.json"))
        self.station.plmn = self.setup.plmn
        self.screen = None  # last `sim screen` readback: {state, text, t}
        self.sim_t = None  # when self.sim was last read from the chip
        self.lock = threading.Lock()
        self.net = Network()  # keeps its SQN across reconnects
        self.was_present = True  # set False by an unplug; the next plug-in connects by itself
        self.connecting = False
        self.plug_lock = threading.Lock()  # guards the was_present / connecting check-and-set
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
            self.station.port = self.link.port  # the real port, for the header
        self.sim = parse_info(self.link.info())
        if self.sim.get("key") == "test" and self.sim.get("fp") != self.net.k_fp:
            self.net = Network()  # the chip rebooted and forgot its own key: follow it
        self.demo = Demo(self.link, self.net)
        self.wt = Walkthrough(self.demo)
        self.station.detect(self.demo)  # automatic: whoever is plugged in is read straight away
        self.net = self.demo.net
        self.sim_t = round(time.time() * 1000)
        self._readback()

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
        s.port, s.baudrate, s.timeout, s.write_timeout = resolve_port(self.port), 1000000, 0.2, 2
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
                self.error = f"Dabao not found on {resolve_port(self.port)}. Plug it into a black USB port. ({e})"
                return
            self._close()
            try:
                time.sleep(2)
                self._send_boot()
                time.sleep(6)  # the board re-enumerates as the app
                self._open()
            except Exception:
                self._close()
                self.error = "The Dabao is not answering. Press RESET on the board, wait 5 s, then click Reconnect."

    def _auto_connect(self):
        """After a plug-in: let the board settle 5 s (rushed `boot` can wedge the bootloader),
        then the normal connect, once: it sends `boot` once if needed and reads the SIM."""
        try:
            time.sleep(5)
            self.connect()
        finally:
            self.connecting = False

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

    def _readback(self):
        """Ask the SIM what it put on its own screen (it decides the text; we only read it)."""
        p = self.link.screen().split(None, 2)
        if len(p) >= 2:
            self.screen = dict(state=p[1], text=p[2] if len(p) > 2 and p[1] != "NONE" else "",
                               t=round(time.time() * 1000), ref=self.link.wire_n)

    def port_present(self) -> bool:
        """Connected: is the port we have open still there? (A RESET removes it, and the board may
        come back under another ttyACM number.) Not connected: is a Dabao plugged in? Works for
        COM ports on Windows too."""
        if self.fake:
            return True
        if self.link:
            return port_exists(self.link.port)
        return port_exists(resolve_port(self.port))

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
            self.sim, self.sim_t = dict(self.wt.p["info"]), round(time.time() * 1000)
            return dict(v, wire=self.wire(), screen=self.screen)

    def wt_send(self) -> dict:
        with self.lock:
            if not self.wt or not self.wt.p:
                return dict(error=self.error or "Nothing prepared.", wire=[])
            first = self.wt.p["sent"] is None
            try:
                v = self.wt.send()
                self._readback()
            except (SimError, serial.SerialException, OSError) as e:
                return self._lost(e)
            self.net = self.demo.net  # provision installs a new key
            res = v["result"]
            if first and res:
                if v["name"] == "provision" and res["tone"] == "ok":
                    self.station.after_issue(self.demo, self.net.k_fp)
                else:
                    self.station.record(v["name"], res["tone"], (self.wt.p["sent"] or {}).get("reply", ""))
            if first and res and v["name"] != "provision":
                self.stats[{"ok": "accepted", "blocked": "blocked", "fail": "failed"}[res["tone"]]] += 1
            pan = v["panels"]["sim"]
            self.sim.update(fp=pan["fp"], key="chip" if pan["origin"] == "made inside the chip" else self.sim.get("key"))
            return dict(v, wire=self.wire(), screen=self.screen, station=self.station.view(self.demo))

    # ---- provisioning station ----
    def st_call(self, fn, *args) -> dict:
        with self.lock:
            if not self.demo:
                return dict(error=self.error or "Not connected. Click Reconnect.", wire=[])
            try:
                v = fn(self.demo, *args)
                self._readback()
            except StationError as e:
                return dict(error=str(e), wire=self.wire(), station=self.station.view(self.demo))
            except (SimError, serial.SerialException, OSError) as e:
                return self._lost(e)
            self.net = self.demo.net
            if self.station.sim:
                self.sim, self.sim_t = dict(self.station.sim), round(time.time() * 1000)
            return dict(station=v, wire=self.wire(), screen=self.screen)

    # ---- 00 setup ----
    def setup_call(self, fn, *args) -> dict:
        with self.lock:
            try:
                out = fn(*args) or {}
            except SetupError as e:
                return dict(error=str(e), setup=self.setup.view())
            self.station.plmn = self.setup.plmn
            return dict(out, setup=self.setup.view(), station=self.station.view(self.demo))

    def computer_check(self) -> dict:
        """Any computer: one timed `sim info` from this machine, and what it sees on USB."""
        with self.lock:
            if not self.demo:
                return dict(error=self.error or "No SIM connected: plug in the Dabao, then check again.",
                            setup=self.setup.view())
            try:
                t0 = time.perf_counter()
                reply = self.link.info()
                ms = (time.perf_counter() - t0) * 1000
            except (SimError, serial.SerialException, OSError) as e:
                return dict(self._lost(e), setup=self.setup.view())
            port = self.link.port if self.fake else resolve_port(self.port)
            self.setup.set_computer(dict(os=HOST_OS, python=platform.python_version(), port=port,
                                         ports=usb_serial_ports() or [port], reply=reply[:64], rtt_ms=round(ms, 1),
                                         ok=reply.startswith("IMSI"), simulated=self.fake))
            return dict(setup=self.setup.view(), wire=self.wire())

    def connect_all(self) -> dict:
        """5. Connect: the core test under the lock (it talks to the chip), then each system's
        delivery WITHOUT it (a webhook may take 5 s; the other buttons must not wait), then the
        outcome under the lock again."""
        if not self.setup.ready:
            return dict(error="Finish Setup first (Computer and Network).", setup=self.setup.view())
        n = self.setup.network
        r = self.core_call(self.station.core_test, n["core"], n["op_kind"], n["mcc"], n["mnc"])
        if "error" in r:
            return r
        with self.lock:
            row = self.station.row(r["record"]["imsi"])
            sim, systems = Station.shared(row), [dict(s) for s in self.setup.systems]
        deliveries = [dict(id=s["id"], name=s["name"], kind=s["kind"], delivery=s["delivery"],
                           **self.setup.send(s, sim, "sim.connected", self.fake)) for s in systems]
        with self.lock:
            for d in deliveries:
                self.setup.record(d["id"], {k: d[k] for k in ("ok", "code", "evidence")}, "sim.connected")
            self.station.connected(row, r["checks"], deliveries)
            r.update(deliveries=deliveries, station=self.station.view(self.demo), setup=self.setup.view())
        return r

    def test_system(self, sid: str) -> dict:
        """Setup → Software → Send test: a sample event, sent without the lock."""
        with self.lock:
            try:
                s = dict(self.setup.system(sid))
            except SetupError as e:
                return dict(error=str(e), setup=self.setup.view())
            sample = dict(imsi=self.setup.plmn.ljust(15, "0"), label="Test event", fingerprint="000000",
                          key_origin="sample", result="PASSED 4/4", core="PASSED 2/2", issued="sample", chip_counts="sample")
        r = self.setup.send(s, sample, "test", self.fake)
        with self.lock:
            self.setup.record(sid, r, "test")
            return dict(test=r, setup=self.setup.view())

    def core_call(self, fn, *args) -> dict:
        """Like st_call, for an action that also returns its own result (the record, the checks)."""
        out = {}

        def call(demo, *a):
            out.update(fn(demo, *a))
            return self.station.view(demo)
        r = self.st_call(call, *args)
        if "error" not in r:
            r.update(out)
        return r

    def wire(self) -> list:
        # Called by /api/events and /api/state WITHOUT the lock, while a command thread may be
        # appending to the deque or _close() setting self.link to None: read the link once, and
        # copy the deque in one step (list() of a deque runs under the GIL) before iterating.
        link = self.link
        if link is None:
            return []
        return [dict(w, decode=decode(w["dir"], w["text"])) for w in list(link.wire)]

    def state(self) -> dict:
        present = self.port_present()
        if self.demo and not present and self.lock.acquire(blocking=False):
            try:  # unplugged: say so, don't keep a reassuring "connected"
                self._close()
                self.error = "SIM not present: the Dabao was unplugged. Plug it back in."
                self.screen = None
                self.station.sim = self.station.verify = None  # never show the old SIM as if present
            finally:
                self.lock.release()
        if not self.fake:
            with self.plug_lock:  # two open pages must not both start a connect (and send `boot` twice)
                if not present:
                    self.was_present = False
                elif not self.was_present and not self.connecting:
                    self.was_present = True  # plugged back in: connect once, by itself
                    self.connecting = True
                    threading.Thread(target=self._auto_connect, daemon=True).start()
        return dict(connected=self.demo is not None, connecting=self.connecting, port=self.port,
                    error=None if self.connecting else self.error, simulated=self.fake,
                    port_present=present, screen=self.screen, sim_t=self.sim_t,
                    station=self.station.view(self.demo), setup=self.setup.view(),
                    wire=self.wire(),
                    sim=self.sim, stats=self.stats, net_sqn=self.net.sqn, net_fp=self.net.k_fp, idle_steps=steps(None),
                    last=self.last)


def create_app(board: Board, acc: dict | None = None) -> Flask:
    """acc = {"password", "secret"} from access.load(): every page and API call from another
    computer then needs the password. None turns the login off (tests only; main() always sets it)."""
    app = Flask(__name__)  # pages from templates/, CSS, JS and fonts from static/
    gate = access.Gate(acc["password"]) if acc else None
    if acc:
        app.secret_key = acc["secret"]
        app.config.update(SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE="Strict")

    def allowed() -> bool:
        if gate is None or access.is_local(request.remote_addr, request.host) or session.get("ok"):
            return True
        auth = request.headers.get("Authorization", "")
        return auth.startswith("Bearer ") and gate.check(request.remote_addr or "?", auth[7:].strip())

    @app.before_request
    def login_required():
        """No one on the network can issue, retire or wipe a SIM without the password."""
        if request.path.startswith("/static/") or request.path in ("/login", "/logout") or allowed():
            return None
        if request.path.startswith("/api/"):
            return jsonify(error="Log in first: this station needs its password."), 401
        return redirect("/login")

    @app.route("/login", methods=["GET", "POST"])
    def login():
        if gate is None:
            return redirect("/")
        if request.method == "GET":
            return render_template("login.html", error=None)
        addr = request.remote_addr or "?"
        if gate.locked(addr):
            return render_template("login.html", error="Too many wrong passwords. Wait 5 minutes."), 429
        if gate.check(addr, request.form.get("password", "")):
            session.clear()
            session["ok"] = True
            return redirect("/")
        time.sleep(0.4)  # slows guessing a little more
        return render_template("login.html", error="Wrong password."), 401

    @app.get("/logout")
    def logout():
        session.clear()
        return redirect("/login" if gate else "/")

    @app.before_request
    def json_posts_only():
        """Every action (issue, retire, send to the chip…) must come as JSON, as bench.js sends it.
        A page on another site can make the browser POST a plain form here, but not JSON without
        a CORS check we never grant: so it can't, e.g., retire the SIM and wipe its key."""
        if request.path == "/login":
            return None  # the login form itself (a session cookie, SameSite=Strict)
        if request.method == "POST" and not request.is_json:
            return jsonify(error="POST requests must be JSON (Content-Type: application/json)"), 415

    @app.get("/")
    def index():
        return render_template("bench.html")

    @app.get("/api/state")
    def state():
        return jsonify(board.state())

    @app.get("/api/events")
    def events():
        """One open connection per page. The station checks every 0.5 s (no chip traffic, just its
        own state and whether the USB port is still there) and pushes only when something changed."""
        def stream():
            last, quiet = None, 0
            while True:
                now = json.dumps(board.state(), default=str)
                if now != last:
                    last, quiet = now, 0
                    yield f"data: {now}\n\n"
                else:
                    quiet += 1
                    if quiet >= 30:  # a comment every 15 s keeps the connection open
                        quiet = 0
                        yield ": still here\n\n"
                time.sleep(0.5)
        return Response(stream(), mimetype="text/event-stream", headers={"Cache-Control": "no-cache"})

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
        if not board.setup.ready:  # the IMSI is built from the network chosen in Setup
            return jsonify(error="Finish Setup first (Computer and Network): the network code becomes part of this SIM's number.",
                           setup=board.setup.view())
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

    # ---- 5. connect to a network core: the record carries the key only sealed (core.py)
    def _net():
        n = board.setup.network
        return n["core"], n["op_kind"], n["mcc"], n["mnc"]

    @app.post("/api/core/record")
    def core_record():
        return jsonify(board.core_call(board.station.core_record, *_net()))

    @app.post("/api/deliver/run")
    def deliver_run():
        return jsonify(board.connect_all())

    # ---- 00 setup: computer, network, software (bench_setup.py)
    @app.post("/api/setup/computer/check")
    def setup_computer():
        return jsonify(board.computer_check())

    @app.post("/api/setup/network")
    def setup_network():
        b = request.get_json(silent=True) or {}
        return jsonify(board.setup_call(board.setup.set_network, str(b.get("core", "")), str(b.get("mcc", "")),
                                        str(b.get("mnc", "")), str(b.get("op_kind", ""))))

    @app.post("/api/setup/systems")
    def setup_add_system():
        b = request.get_json(silent=True) or {}
        f = b.get("fields") if isinstance(b.get("fields"), list) else []

        def add():
            s = board.setup.add_system(str(b.get("name", "")), str(b.get("kind", "")), str(b.get("delivery", "")),
                                       str(b.get("url", "")), [str(x) for x in f])
            return dict(secret=s["secret"], added=s["id"])  # the webhook secret is shown once, here
        return jsonify(board.setup_call(add))

    @app.post("/api/setup/systems/<sid>/delete")
    def setup_remove_system(sid):
        return jsonify(board.setup_call(board.setup.remove_system, sid))

    @app.post("/api/setup/systems/<sid>/test")
    def setup_test_system(sid):
        return jsonify(board.test_system(sid))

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

    # ---- integration API v1: small, stable, read-only JSON for other systems (see api_client.py).
    # Fingerprints only: no key, sealed or plain, is ever served here.
    @app.get("/api/v1/sim")
    def v1_sim():
        present = board.demo is not None and board.port_present()
        s = board.sim if present else {}
        reg = board.station.row(s["imsi"]) if s.get("imsi") else None
        if reg and reg["fp"] != s.get("fp"):
            reg = None  # same number, different key: not that subscriber any more
        return jsonify(api="open-sim/v1", simulated=board.fake, present=present,
                       imsi=s.get("imsi"), fingerprint=s.get("fp"), key_origin=s.get("key"),
                       saved=s.get("saved"), sqn=s.get("sqn"),
                       label=reg["label"] if reg else None, status=reg["status"] if reg else None)

    @app.get("/api/v1/subscribers")
    def v1_subscribers():
        rows = [dict(imsi=r["imsi"], label=r["label"], fingerprint=r["fp"], status=r["status"],
                     result=r.get("result"), issued=r.get("issued"), checked=r.get("checked"))
                for r in list(board.station.rows)]
        return jsonify(api="open-sim/v1", simulated=board.fake, subscribers=rows)

    return app


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", default=dashboard_port())
    ap.add_argument("--listen", default="0.0.0.0:5000")
    ap.add_argument("--fake", action="store_true", help="simulated SIM, no board (development only)")
    a = ap.parse_args()
    board = Board(a.port, fake=a.fake)
    board.connect()
    print("connected" if board.demo else f"not connected: {board.error}")
    host, port = a.listen.rsplit(":", 1)
    acc = access.load(HERE / "data")
    print(f"Dashboard password (for other computers; set OPENSIM_PASSWORD to choose one): {acc['password']}")
    create_app(board, acc).run(host=host, port=int(port), threaded=True)


if __name__ == "__main__":
    main()
