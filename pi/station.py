"""Provisioning station: how a private-network operator issues Open SIMs.

A bench with four stations, in order:
  1. Detect    read the SIM (`sim detect`: the SIM shows SIM READY on its own screen)
  2. Issue key the chip makes its own key; the station gets only the sealed copy
               (done by the walkthrough's `provision` scenario)
  3. Register  give the SIM the next subscriber number (`sim imsi …`) and a label
  4. Verify    acceptance test on the real chip: genuine login accepted, fake base station,
               replay and wrong key refused; then the SIM's own counts (`sim summary`)

The subscriber list is saved to disk WITHOUT keys: fingerprints only. Keys live only in
the station's memory (the chip keeps its own copy, saved only wrapped by the chip), so after
a station restart a SIM must be issued a new key before it can be verified again.
"""
import json
import time
from pathlib import Path

from core import CoreError, make_record, test_record
from network import Network
from walkthrough import parse_info

MCC_MNC = "00101"  # the official test network: country 001, network 01 (default; Setup can change it)
CHECKS = ("login", "fake", "replay", "wrongkey")
EXPECT = {"login": "ok", "fake": "blocked", "replay": "blocked", "wrongkey": "blocked"}
EXPECT_REPLY = {"login": "accepted · DB 08 …", "fake": "refused · 98 62", "replay": "refused · DC 0E …",
                "wrongkey": "refused · 98 62"}
LIMITS = [
    "The key survives power-off in two keystore app slots in RRAM, saved only wrapped by a key derived "
    "from the chip's root secret; on this developer-mode board that secret is not locked down. "
    "Retire wipes the slots. One-way counters are never written.",
    "The link is USB serial carrying the same APDUs a phone sends, not the ISO 7816 SIM contacts.",
    "The transport key that seals new keys is a public demo value.",
    "This is a developer-mode board, not a certified SIM; side channels were not evaluated.",
]
CHECK_LABEL = {"login": "Genuine login accepted", "fake": "Fake base station refused",
               "replay": "Replayed challenge refused", "wrongkey": "Wrong-key network refused"}


LABEL_MAX = 16  # the SIM's screen fits it; the chip checks the same rule (screen.rs)
LABEL_CHARS = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 -_.#/")


def check_label(text: str) -> str:
    """1 to 16 characters: letters, digits, space and - _ . # / (runs of spaces made one)."""
    label = " ".join((text or "").split())
    if not label:
        raise ValueError("give 1 to 16 characters, e.g. 'Line 3 sensor'")
    if len(label) > LABEL_MAX:
        raise ValueError(f"at most {LABEL_MAX} characters (this one has {len(label)})")
    if not set(label) <= LABEL_CHARS:
        raise ValueError("only letters, digits, space and - _ . # /")
    return label


def show_label(link, label: str):
    """Put the label on the SIM's screen. Older firmware without `sim label` answers with its
    usage line: fine, the label is still on the bench."""
    r = link.label(label)
    if r.startswith("ERR"):
        raise StationError(f"The SIM refused the label: {r}")


class StationError(Exception):
    pass


def now() -> str:
    return time.strftime("%Y-%m-%d %H:%M")


class Station:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.rows = json.loads(self.path.read_text()) if self.path.exists() else []
        self.sim = None  # last detected SIM: imsi, fp, key, sqn
        self.verify = None  # acceptance test in progress: {check: tone}, or None
        self.verify_done = False
        self.evidence = {}  # {check: the chip's exact reply}
        self.port = ""
        self.simulated = False
        self.plmn = MCC_MNC  # the IMSI prefix: MCC + MNC, from the bench setup

    # ---------------------------------------------------------------- storage (no keys)
    def _save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.rows, indent=1))
        tmp.replace(self.path)

    def row(self, imsi: str):
        return next((r for r in self.rows if r["imsi"] == imsi), None)

    def next_imsi(self) -> str:
        p = self.plmn
        used = [int(r["imsi"][len(p):]) for r in self.rows if r["imsi"].startswith(p)]
        return p + str(max(used + [1]) + 1).zfill(15 - len(p))  # …0001 is the public test SIM

    # ---------------------------------------------------------------- 1. detect
    def detect(self, demo) -> dict:
        self.sim = parse_info(demo.link.detect())
        if self.sim.get("key") == "test" and self.sim.get("fp") != demo.net.k_fp:
            demo.net = Network()  # the chip rebooted and is back on the public test key
            demo.last = None
        r = self.row(self.sim.get("imsi", ""))
        if r and r["status"] == "active" and r["fp"] == self.sim.get("fp"):
            show_label(demo.link, r["label"])  # the chip keeps no label through power-off
        self.verify = None
        return self.view(demo)

    # ---------------------------------------------------------------- 2. issue (walkthrough "provision")
    def after_issue(self, demo, fp: str):
        """A new key was issued (the walkthrough unsealed it into demo.net). No extra chip
        command here, so the wire strip keeps showing the PROV line."""
        if self.sim is None:
            self.sim = parse_info(demo.link.info())
        self.sim.update(fp=fp, key="chip", sqn=0)
        self.sim.update(parse_info(demo.link.info()))  # ask the chip: did it save the key?
        self.verify = None

    # ---------------------------------------------------------------- 3. register
    def register(self, demo, label: str) -> dict:
        try:
            label = check_label(label)
        except ValueError as e:
            raise StationError(f"Label: {e}.")
        sim = self._current(demo)
        if sim["key"] != "chip":
            raise StationError("Issue a key first: the public test key can't be registered.")
        existing = self.row(sim["imsi"])
        if existing and existing["fp"] == sim["fp"] and existing["status"] == "active":
            existing["label"] = label  # same SIM, same key: just relabel
        else:
            imsi = self.next_imsi()
            reply = demo.link.set_imsi(imsi)
            if reply != "OK":
                raise StationError(f"The SIM refused the subscriber number: {reply}")
            self.rows.append(dict(imsi=imsi, label=label, fp=sim["fp"], issued=now(), status="active",
                                  result=None, checked=None, chip_counts=None))
        self._save()
        show_label(demo.link, label)
        self.sim = parse_info(demo.link.info())
        return self.view(demo)

    # ---------------------------------------------------------------- 4. verify
    def start_verify(self, demo) -> dict:
        sim = self._current(demo)
        r = self.row(sim["imsi"])
        if not r or r["status"] != "active" or r["fp"] != sim["fp"]:
            raise StationError("Register this SIM before verifying it.")
        if demo.net.k_fp != sim["fp"]:
            raise StationError("The station doesn't hold this SIM's key (was it restarted?). Issue a new key.")
        self.verify, self.verify_done, self.evidence = {}, False, {}
        return self.view(demo)

    def record(self, name: str, tone: str, reply: str = ""):
        """Called after each acceptance check reached the chip (from the walkthrough send)."""
        if self.verify is not None and not self.verify_done and name in CHECKS:
            self.verify[name] = tone
            self.evidence[name] = reply if len(reply) <= 40 else reply[:34] + " … " + reply[-4:]

    def finish_verify(self, demo) -> dict:
        if self.verify is None or self.sim is None:
            raise StationError("No acceptance test running.")
        res = self.verify
        passed = sum(res.get(c) == EXPECT[c] for c in CHECKS)
        counts = demo.link.summary()  # the SIM's own counts; it also shows them on its screen
        screen = demo.link.screen()  # and read back what it put there
        self.verify_done = True
        r = self.row(self.sim["imsi"])
        result = f"{'PASSED' if passed == len(CHECKS) else 'FAILED'} {passed}/{len(CHECKS)}"
        if r:
            r.update(result=result, checked=now(), chip_counts=counts, certificate=dict(
                result=result, date=time.strftime("%Y-%m-%d %H:%M:%S %Z"),
                port=self.port, simulated=self.simulated,
                sim=dict(label=r["label"], imsi=r["imsi"], iccid="8901000000000000001F", fp=r["fp"],
                         origin="made inside the chip (TRNG)"),
                checks=[dict(name=c, label=CHECK_LABEL[c], expected=EXPECT_REPLY[c],
                             evidence=self.evidence.get(c, "not run"), passed=res.get(c) == EXPECT[c])
                        for c in CHECKS],
                chip_counts=counts, chip_screen=screen, limits=LIMITS))
            self._save()
        return self.view(demo)

    # ---------------------------------------------------------------- 5. connect to a network core
    def _connectable(self, demo):
        sim = self._current(demo)
        r = self.row(sim["imsi"])
        if not r or r["status"] != "active" or r["fp"] != sim["fp"] or not (r.get("result") or "").startswith("PASSED"):
            raise StationError("Verify this SIM first: only a SIM that passed its acceptance test goes to a core.")
        if demo.net.k_fp != sim["fp"]:
            raise StationError("The station doesn't hold this SIM's key (was it restarted?). Issue a new key.")
        return sim, r

    def core_record(self, demo, core: str, op_kind: str, mcc: str = None, mnc: str = None) -> dict:
        """The sealed subscriber record for the chosen core. Saved to disk: only which core,
        the settings and the test result, never the record itself."""
        sim, r = self._connectable(demo)
        try:
            rec = make_record(demo.net, sim["imsi"], r["label"], core, op_kind, mcc, mnc)
        except CoreError as e:
            raise StationError(str(e))
        c = r.get("core") or {}
        if (c.get("core"), c.get("op_kind")) != (core, op_kind):
            r["core"] = dict(core=core, op_kind=op_kind, result=None, checked=None)
            self._save()
        return dict(record=rec)

    def core_test(self, demo, core: str, op_kind: str, mcc: str = None, mnc: str = None) -> dict:
        rec = self.core_record(demo, core, op_kind, mcc, mnc)["record"]
        try:
            checks = test_record(demo, rec)
        except CoreError as e:
            raise StationError(str(e))
        passed = sum(c["ok"] for c in checks)
        r = self.row(rec["imsi"])
        r["core"].update(result=f"{'PASSED' if passed == len(checks) else 'FAILED'} {passed}/{len(checks)}",
                         checked=now(), checks=checks)
        self._save()
        self.sim = parse_info(demo.link.info())
        return dict(record=rec, checks=checks)

    @staticmethod
    def shared(r: dict) -> dict:
        """What software systems may receive about a SIM (bench_setup.FIELDS): never a key."""
        return dict(imsi=r["imsi"], label=r["label"], fingerprint=r["fp"], key_origin="made inside the chip (TRNG)",
                    result=r.get("result"), core=(r.get("core") or {}).get("result"), issued=r.get("issued"),
                    chip_counts=r.get("chip_counts"))

    def connect(self, demo, setup, simulated: bool = False) -> dict:
        """5. Connect: hand this SIM to everything chosen in Setup: the core, then each system."""
        n = setup.network
        out = self.core_test(demo, n["core"], n["op_kind"], n["mcc"], n["mnc"])
        r = self.row(out["record"]["imsi"])
        deliveries = [dict(id=s["id"], name=s["name"], kind=s["kind"], delivery=s["delivery"],
                           **setup.deliver(s, self.shared(r), "sim.connected", simulated)) for s in setup.systems]
        self.connected(r, out["checks"], deliveries)
        return dict(out, deliveries=deliveries)

    def connected(self, r: dict, checks: list, deliveries: list):
        """Save the outcome of 5. Connect on the SIM's row: PASSED only if the core and every system did."""
        ok = all(c["ok"] for c in checks) and all(d["ok"] for d in deliveries)
        r["connect"] = dict(result="PASSED" if ok else "FAILED", at=now(), core=(r.get("core") or {}).get("result"),
                            systems=[dict(name=d["name"], ok=d["ok"], evidence=d["evidence"]) for d in deliveries])
        self._save()

    # ---------------------------------------------------------------- retire
    def retire(self, demo, imsi: str) -> dict:
        r = self.row(imsi)
        if not r:
            raise StationError(f"No subscriber {imsi}.")
        if self.sim and self.sim.get("imsi") == imsi and demo:
            # wipe the key on the chip first: only a confirmed wipe retires the SIM in the list
            reply = demo.link.test_key()
            self.sim = parse_info(demo.link.info())
            if reply != "OK":
                raise StationError(f"The SIM did not wipe its key ({reply}); it stays active. Try Retire again.")
            demo.net, demo.last = Network(), None
            self.verify = None
        r["status"] = "retired"
        self._save()
        return self.view(demo)

    # ---------------------------------------------------------------- view
    def _current(self, demo) -> dict:
        if not self.sim:
            self.sim = parse_info(demo.link.info())
        return self.sim

    def view(self, demo=None) -> dict:
        sim = dict(self.sim) if self.sim else None
        stage = 0
        if sim:
            r = self.row(sim["imsi"])
            reg = r if r and r["fp"] == sim["fp"] and r["status"] == "active" else None
            sim.update(label=reg["label"] if reg else None, registered=bool(reg),
                       result=reg["result"] if reg else None,
                       key_held=bool(demo) and demo.net.k_fp == sim["fp"])
            stage = 1
            if sim["key"] == "chip" and sim["key_held"]:
                stage = 2
                if reg:
                    stage = 3
                    if reg["result"] and reg["result"].startswith("PASSED"):
                        stage = 4
                        if (reg.get("connect") or {}).get("result") == "PASSED":
                            stage = 5
        v = None
        if self.verify is not None:
            res = self.verify
            v = dict(done=self.verify_done,
                     checks=[dict(name=c, label=CHECK_LABEL[c], tone=res.get(c),
                                  ok=(res[c] == EXPECT[c]) if c in res else None) for c in CHECKS])
        return dict(sim=sim, stage=stage, verify=v, rows=list(reversed(self.rows)), next_imsi=self.next_imsi())
