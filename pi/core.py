"""Connect a verified SIM to a network core: a sealed subscriber record, and proof that it works.

A core's subscriber database (OsmoHLR, Open5GS, free5GC…) needs, per SIM: IMSI, the key K,
the operator value OPc (or OP), the algorithm (Milenage) and AMF. K must never leave this
station in plain text, so the record carries K and OPc only SEALED with the operator's
transport key (AES-128, one block each: the same sealing the chip uses for `sim provision`).
On the core's machine, core_import.py opens the record and pushes it straight into the core.

The test opens the record exactly as the core side does (from the record alone, not from the
station's memory) and logs in to the chip with it. A core that has never seen this SIM starts
its counter at 0, so the SIM first answers "sync failure" and the core resynchronises, as a
real core does. Then the core's own challenge is replayed, and the SIM must refuse it.
"""
import time

from login import SW_OK, Demo
from milenage import Milenage
from network import (AMF, DEMO_TRANSPORT_KEY, Network, fingerprint, open_sealed, seal)

FORMAT = "open-sim/core-record/1"
CORES = {
    "osmocom": dict(name="Osmocom OsmoHLR", ready=True,
                    note="Pushed into OsmoHLR over its admin console (VTY, port 4258)."),
    "open5gs": dict(name="Open5GS", ready=False, note="Next: write the record into Open5GS's subscriber database."),
    "free5gc": dict(name="free5GC", ready=False, note="Later."),
}
OP_KINDS = ("opc", "op")


class CoreError(Exception):
    pass


def make_record(net: Network, imsi: str, label: str, core: str, op_kind: str, mcc: str = None, mnc: str = None) -> dict:
    """The subscriber record for `core`. Contains no plain key: K and OPc/OP are sealed."""
    if core not in CORES or not CORES[core]["ready"]:
        raise CoreError(f"{CORES.get(core, {}).get('name', core)} is not supported yet.")
    if op_kind not in OP_KINDS:
        raise CoreError("Choose OPc or OP.")
    if op_kind == "op" and net.op is None:
        raise CoreError("This key was set up from OPc; export OPc.")
    value = net.m.opc if op_kind == "opc" else net.op
    mcc = mcc or imsi[:3]
    mnc = mnc or imsi[3:5]
    if not imsi.startswith(mcc + mnc):
        raise CoreError(f"IMSI {imsi} is not on network {mcc} {mnc}: register the SIM again after changing the network.")
    return dict(format=FORMAT, core=core, imsi=imsi, mcc=mcc, mnc=mnc, label=label,
                algorithm="milenage", amf=AMF.hex(), op_kind=op_kind,
                k_sealed=net.sealed_k.hex(), op_sealed=seal(value).hex(),
                kcv=net.k_fp, sealed_with=dict(transport_key="demo (public in this repo)",
                                               kcv=fingerprint(DEMO_TRANSPORT_KEY)),
                created=time.strftime("%Y-%m-%d %H:%M:%S"))


def open_record(rec: dict, transport_key: bytes = DEMO_TRANSPORT_KEY):
    """What the core side does: unseal K and OPc/OP, and check K against the fingerprint.
    Returns (k, opc). Raises CoreError on a wrong transport key or a damaged record."""
    if rec.get("format") != FORMAT:
        raise CoreError(f"not an Open SIM core record (format {rec.get('format')!r})")
    try:
        k = open_sealed(bytes.fromhex(rec["k_sealed"]), transport_key)
        v = open_sealed(bytes.fromhex(rec["op_sealed"]), transport_key)
    except (KeyError, ValueError) as e:
        raise CoreError(f"damaged record ({e})")
    if fingerprint(k) != rec.get("kcv"):
        raise CoreError("the record does not open to the SIM's key: wrong transport key, or damaged")
    opc = v if rec.get("op_kind") == "opc" else Milenage(k, op=v).opc
    return k, opc


def test_record(demo, rec: dict) -> list:
    """Log in to the chip as the core would, from the record alone; then replay its challenge."""
    k, opc = open_record(rec)
    core = Network(k=k, opc=opc)  # a new core: its counter for this SIM starts at 0
    d = Demo(demo.link, core)
    r = d.login()
    a = d.auth or {}
    resynced = any("resynced" in x for x in r["log"])
    first = dict(name="first", label="First login from the core", ok=r["ok"],
                 expected="accepted · DB 08 (after one resync)",
                 evidence=(f"DC 0E → resync to SQN {core.sqn - 1} → " if resynced else "")
                 + (f"RES {a.get('res')} = XRES" if r["ok"] else r["verdict"]))
    replay = dict(name="replay", label="The core's challenge, replayed", ok=False,
                  expected="refused · DC 0E", evidence="not run")
    if r["ok"] and d.last:
        data, sw = d._auth([], d.last)
        replay.update(ok=sw == SW_OK and data[:2] == b"\xdc\x0e",
                      evidence="DC 0E · sync failure" if data[:2] == b"\xdc\x0e" else f"{sw:04X}")
    demo.net.sqn = max(demo.net.sqn, core.sqn)  # the station's own network must stay ahead too
    return [first, replay]
