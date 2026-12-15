"""Bench setup: where this bench issues SIMs to. Done once, remembered across restarts.

  Computer  which machine and USB port the SIM is on, checked with one timed `sim info`
  Network   the operator's core, its network code (MCC + MNC: the IMSI prefix), OPc or OP
  Software  other systems that get each SIM's data: by pulling the read-only API, or by a
            webhook the station sends (signed with HMAC-SHA256, a secret per system)

Saved to disk: these settings and each webhook's secret. Never a SIM key: the software side
can't even select one (FIELDS has no key), and the core gets keys only sealed (core.py).
"""
import hashlib
import hmac
import json
import re
import secrets
import time
import urllib.error
import urllib.request
from pathlib import Path

from core import CORES

FIELDS = {  # what a software system may receive about a SIM. There is no key here, on purpose.
    "imsi": "IMSI", "label": "Label", "fingerprint": "Key fingerprint (KCV)", "key_origin": "Key origin",
    "result": "Acceptance test", "core": "Core result", "issued": "Issued", "chip_counts": "SIM's own counts",
}
KINDS = ("Inventory", "Factory MES", "IoT platform", "Device management", "Other")
DELIVERY = ("pull", "webhook")


class SetupError(Exception):
    pass


def payload(sim: dict, fields: list, event: str, simulated: bool) -> dict:
    """The JSON a software system receives: the chosen fields only."""
    return dict(api="open-sim/v1", event=event, simulated=simulated, sent=time.strftime("%Y-%m-%dT%H:%M:%S"),
                sim={f: sim.get(f) for f in fields if f in FIELDS})


def sign(secret: str, body: bytes) -> str:
    return "sha256=" + hmac.new(secret.encode(), body, hashlib.sha256).hexdigest()


def post_webhook(url: str, secret: str, data: dict, timeout: float = 5.0) -> dict:
    """Send one event. Returns {ok, code, evidence}; never raises for network errors."""
    body = json.dumps(data).encode()
    req = urllib.request.Request(url, data=body, method="POST", headers={
        "Content-Type": "application/json", "User-Agent": "open-sim-bench", "X-OpenSIM-Signature": sign(secret, body)})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return dict(ok=200 <= r.status < 300, code=r.status, evidence=f"HTTP {r.status}")
    except urllib.error.HTTPError as e:
        e.close()
        return dict(ok=False, code=e.code, evidence=f"HTTP {e.code}")
    except (urllib.error.URLError, OSError, ValueError) as e:
        return dict(ok=False, code=None, evidence=f"not reached: {getattr(e, 'reason', e)}")


class Setup:
    def __init__(self, path: Path):
        self.path = Path(path)
        d = json.loads(self.path.read_text()) if self.path.exists() else {}
        self.computer = d.get("computer")  # {os, port, ports, reply, rtt_ms, ok, checked}
        self.network = d.get("network") or dict(core="osmocom", mcc="001", mnc="01", op_kind="opc", saved=None)
        self.systems = d.get("systems") or []  # [{id, name, kind, delivery, url, fields, secret, last}]

    def _save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(dict(computer=self.computer, network=self.network, systems=self.systems), indent=1))
        tmp.replace(self.path)

    @property
    def plmn(self) -> str:
        return self.network["mcc"] + self.network["mnc"]

    # ---------------------------------------------------------------- computer
    def set_computer(self, result: dict):
        self.computer = dict(result, checked=time.strftime("%Y-%m-%d %H:%M"))
        self._save()

    # ---------------------------------------------------------------- network
    def set_network(self, core: str, mcc: str, mnc: str, op_kind: str):
        if core not in CORES or not CORES[core]["ready"]:
            raise SetupError(f"{CORES.get(core, {}).get('name', core)} is not supported yet.")
        if not re.fullmatch(r"\d{3}", mcc or ""):
            raise SetupError("MCC (country code) is 3 digits, e.g. 001 for test networks.")
        if not re.fullmatch(r"\d{2,3}", mnc or ""):
            raise SetupError("MNC (network code) is 2 or 3 digits, e.g. 01.")
        if op_kind not in ("opc", "op"):
            raise SetupError("Choose OPc or OP.")
        self.network = dict(core=core, mcc=mcc, mnc=mnc, op_kind=op_kind, saved=time.strftime("%Y-%m-%d %H:%M"))
        self._save()

    # ---------------------------------------------------------------- software
    def add_system(self, name: str, kind: str, delivery: str, url: str, fields: list) -> dict:
        name = " ".join((name or "").split())[:40]
        if not name:
            raise SetupError("Give the system a name, e.g. 'Plant inventory'.")
        if kind not in KINDS:
            raise SetupError("Choose what kind of system it is.")
        if delivery not in DELIVERY:
            raise SetupError("Choose pull or webhook.")
        fields = [f for f in FIELDS if f in (fields or [])]
        if not fields:
            raise SetupError("Choose at least one field to share.")
        url = (url or "").strip()
        if delivery == "webhook" and not re.match(r"https?://[^\s/]+", url):
            raise SetupError("A webhook needs an http:// or https:// address.")
        s = dict(id=secrets.token_hex(4), name=name, kind=kind, delivery=delivery,
                 url=url if delivery == "webhook" else "", fields=fields,
                 secret=secrets.token_hex(16) if delivery == "webhook" else "", last=None)
        self.systems.append(s)
        self._save()
        return s

    def system(self, sid: str) -> dict:
        s = next((x for x in self.systems if x["id"] == sid), None)
        if not s:
            raise SetupError("No such system.")
        return s

    def remove_system(self, sid: str):
        self.systems.remove(self.system(sid))
        self._save()

    @staticmethod
    def send(s: dict, sim: dict, event: str, simulated: bool) -> dict:
        """One SIM's data to one system; touches nothing shared, so it runs without the station's
        lock (a webhook may take up to 5 s). Pull: nothing is sent, the system reads the API."""
        if s["delivery"] == "pull":
            return dict(ok=True, code=None, evidence="ready at /api/v1/subscribers")
        return post_webhook(s["url"], s["secret"], payload(sim, s["fields"], event, simulated))

    def record(self, sid: str, r: dict, event: str):
        """Remember a delivery's result on its system (if it still exists)."""
        s = next((x for x in self.systems if x["id"] == sid), None)
        if s is not None:
            s["last"] = dict(r, event=event, at=time.strftime("%Y-%m-%d %H:%M"))
            self._save()

    def deliver(self, s: dict, sim: dict, event: str, simulated: bool) -> dict:
        """send + record, in one go (for callers that hold no lock)."""
        r = self.send(s, sim, event, simulated)
        self.record(s["id"], r, event)
        return r

    # ---------------------------------------------------------------- view (no secrets)
    @property
    def ready(self) -> bool:
        """Computer checked and network saved: the bench may issue SIMs (the network code is part of each IMSI)."""
        return bool(self.computer and self.computer.get("ok")) and bool(self.network.get("saved"))

    def view(self) -> dict:
        systems = [dict({k: v for k, v in s.items() if k != "secret"},
                        secret_fp=hashlib.sha256(s["secret"].encode()).hexdigest()[:6] if s["secret"] else "")
                   for s in self.systems]
        return dict(computer=self.computer, network=self.network, systems=systems, fields=FIELDS, kinds=list(KINDS), ready=self.ready,
                    cores=[dict(id=k, name=v["name"], ready=v["ready"]) for k, v in CORES.items()],
                    done=dict(computer=bool(self.computer and self.computer.get("ok")),
                              network=bool(self.network.get("saved")), software=bool(self.systems)))
