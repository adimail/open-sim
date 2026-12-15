"""Import an Open SIM core record into a network core. Runs on the core's machine.

    python3 core_import.py opensim-001010000000002.json --dry-run          # show what it would do
    python3 core_import.py opensim-001010000000002.json                     # push into OsmoHLR
    python3 core_import.py RECORD.json --kt-file transport.key --vty 127.0.0.1:4258

The record carries K and OPc only sealed. This opens them with the transport key, checks K
against the record's fingerprint, and sends them straight to OsmoHLR's admin console (VTY)
over a local socket: never on a command line, never to the screen or a file. --dry-run
prints the commands with K and OPc replaced by their fingerprints.

Status: the OsmoHLR commands follow its VTY reference ("subscriber imsi … update aud3g
milenage k … opc …"); not yet run against a live OsmoHLR.
"""
import argparse
import json
import re
import socket
import sys

from core import CORES, CoreError, open_record
from network import DEMO_TRANSPORT_KEY, fingerprint


def read_kt(raw: bytes) -> bytes:
    """The transport key file: 32 hex characters (spaces/newline around them are fine), or the
    16 raw bytes exactly. Raw bytes are never stripped: a key byte can look like a space or newline."""
    text = raw.strip()
    if len(text) == 32 and re.fullmatch(rb"[0-9a-fA-F]{32}", text):
        return bytes.fromhex(text.decode())
    if len(raw) == 16:
        return raw
    raise CoreError("the transport key file must hold 32 hex characters or exactly 16 raw bytes")


def osmohlr_lines(rec: dict, k: bytes, opc: bytes, show_keys: bool = True) -> list:
    imsi = rec["imsi"]
    if not re.fullmatch(r"\d{6,15}", imsi):
        raise CoreError(f"bad IMSI {imsi!r}")
    kk = k.hex() if show_keys else f"<K kcv {fingerprint(k)}>"
    oo = opc.hex() if show_keys else f"<OPc kcv {fingerprint(opc)}>"
    return ["enable", f"subscriber imsi {imsi} create",
            f"subscriber imsi {imsi} update aud3g milenage k {kk} opc {oo}"]


class Vty:
    """Minimal client for an Osmocom VTY (telnet-style text console)."""

    def __init__(self, host: str, port: int, timeout: float = 5.0):
        self.s = socket.create_connection((host, port), timeout=timeout)
        self.read()  # banner + first prompt

    def read(self) -> str:
        buf = b""
        while not buf.rstrip().endswith((b">", b"#")):  # the prompt: "OsmoHLR>" or "OsmoHLR#"
            chunk = self.s.recv(4096)
            if not chunk:
                raise CoreError("the core closed the connection")
            buf += chunk.replace(b"\xff\xfb\x01", b"").replace(b"\xff\xfb\x03", b"")  # telnet options
        return buf.decode(errors="replace")

    def cmd(self, line: str) -> str:
        self.s.sendall(line.encode() + b"\r\n")
        return self.read()

    def close(self):
        self.s.close()


def push_osmohlr(rec: dict, k: bytes, opc: bytes, host: str, port: int) -> list:
    """Send the record to OsmoHLR. Returns a log without any key."""
    log = []
    vty = Vty(host, port)
    try:
        for line, shown in zip(osmohlr_lines(rec, k, opc), osmohlr_lines(rec, k, opc, show_keys=False)):
            out = vty.cmd(line)
            errors = [x.strip() for x in out.splitlines() if x.strip().startswith("%")]
            if errors and not (" create" in line and any("exist" in e.lower() for e in errors)):
                raise CoreError(f"OsmoHLR refused `{shown}`: {errors[0]}")
            log.append(shown + ("   (already there)" if errors else ""))
    finally:
        vty.close()
    return log


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("record")
    ap.add_argument("--kt-file", help="the operator's 16-byte transport key (raw or 32 hex); default: the public demo key")
    ap.add_argument("--vty", default="127.0.0.1:4258", help="OsmoHLR VTY address (default 127.0.0.1:4258)")
    ap.add_argument("--dry-run", action="store_true", help="check the record and print the commands, keys hidden")
    a = ap.parse_args(argv)
    try:
        with open(a.record, encoding="utf-8") as f:
            rec = json.load(f)
        kt = DEMO_TRANSPORT_KEY
        if a.kt_file:
            with open(a.kt_file, "rb") as f:
                kt = read_kt(f.read())
        else:
            print("Warning: using the public demo transport key. A real operator uses its own (--kt-file).")
        k, opc = open_record(rec, kt)
        print(f"Record for IMSI {rec['imsi']} ({rec.get('label', '')}): opens to key {fingerprint(k)} = record's {rec['kcv']}")
        if rec["core"] != "osmocom":
            raise CoreError(f"{CORES.get(rec['core'], {}).get('name', rec['core'])} import is not supported yet")
        if a.dry_run:
            print("Would send to OsmoHLR VTY " + a.vty + ":")
            for x in osmohlr_lines(rec, k, opc, show_keys=False):
                print("  " + x)
            return 0
        host, port = a.vty.rsplit(":", 1)
        for x in push_osmohlr(rec, k, opc, host, int(port)):
            print("  OsmoHLR> " + x)
        print(f"Done: subscriber {rec['imsi']} is in OsmoHLR.")
        return 0
    except (OSError, ValueError, KeyError, CoreError) as e:
        print(f"Error: {e}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
