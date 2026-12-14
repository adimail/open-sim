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

from network import Network
from walkthrough import parse_info

MCC_MNC = "00101"  # the official test network: country 001, network 01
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

    # ---------------------------------------------------------------- storage (no keys)
    def _save(self):
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.rows, indent=1))
        tmp.replace(self.path)

    def row(self, imsi: str):
        return next((r for r in self.rows if r["imsi"] == imsi), None)

    def next_imsi(self) -> str:
        used = [int(r["imsi"][5:]) for r in self.rows if r["imsi"].startswith(MCC_MNC)]
        return MCC_MNC + str(max(used + [1]) + 1).zfill(10)  # …0001 is the public test SIM

    # ---------------------------------------------------------------- 1. detect
    def detect(self, demo) -> dict:
        self.sim = parse_info(demo.link.detect())
        if self.sim.get("key") == "test" and self.sim.get("fp") != demo.net.k_fp:
            demo.net = Network()  # the chip rebooted and is back on the public test key
            demo.last = None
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
        label = " ".join((label or "").split())[:40]
        if not label:
            raise StationError("Give the SIM a label first, e.g. 'Line 3 sensor'.")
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

    # ---------------------------------------------------------------- retire
    def retire(self, demo, imsi: str) -> dict:
        r = self.row(imsi)
        if not r:
            raise StationError(f"No subscriber {imsi}.")
        r["status"] = "retired"
        self._save()
        if self.sim and self.sim.get("imsi") == imsi and demo:
            demo.link.test_key()  # wipe the key on the chip: back to the public test SIM
            demo.net, demo.last = Network(), None
            self.sim = parse_info(demo.link.info())
            self.verify = None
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
        v = None
        if self.verify is not None:
            res = self.verify
            v = dict(done=self.verify_done,
                     checks=[dict(name=c, label=CHECK_LABEL[c], tone=res.get(c),
                                  ok=(res[c] == EXPECT[c]) if c in res else None) for c in CHECKS])
        return dict(sim=sim, stage=stage, verify=v, rows=list(reversed(self.rows)), next_imsi=self.next_imsi())
