"""Another system using the SIM bench: only the Python standard library, so it runs on any computer.

    python api_client.py --url http://192.168.137.195:5000 --password <station password>
    python api_client.py --url http://192.168.137.195:5000 --watch   # live: one line per change

It stands in for whatever an operator already runs (inventory, factory system, IoT platform)
and reads only the read-only /api/v1 endpoints: fingerprints, never keys.
"""
import argparse
import http.client
import json
import os
import time
import urllib.error
import urllib.request

# Unreachable, cut off mid-reply, not JSON (ValueError), or not the v1 shape (KeyError, TypeError)
ERRORS = (urllib.error.URLError, OSError, http.client.HTTPException, ValueError, KeyError, TypeError)


PASSWORD = None  # the station's password (--password or OPENSIM_PASSWORD), sent as a bearer token


def get(url: str, path: str) -> dict:
    req = urllib.request.Request(url.rstrip("/") + path)
    if PASSWORD:
        req.add_header("Authorization", f"Bearer {PASSWORD}")
    with urllib.request.urlopen(req, timeout=5) as r:
        return json.load(r)


def snapshot(url: str) -> dict:
    return dict(sim=get(url, "/api/v1/sim"), subscribers=get(url, "/api/v1/subscribers")["subscribers"])


def sim_line(s: dict) -> str:
    if not s["present"]:
        return "no SIM on the bench"
    who = f"'{s['label']}'" if s.get("label") else "not registered"
    origin = "made in the chip" if s["key_origin"] == "chip" else "public test key"
    return f"IMSI {s['imsi']}  key {s['fingerprint']} ({origin})  {who}"


def changes(old: dict, new: dict) -> list:
    """What happened between two snapshots, as plain sentences."""
    out = []
    a, b = old["sim"], new["sim"]
    if a["present"] != b["present"]:
        out.append(f"SIM plugged in: {sim_line(b)}" if b["present"] else "SIM removed from the bench")
    elif b["present"] and a["fingerprint"] != b["fingerprint"]:
        out.append(f"New key issued in the chip: fingerprint {b['fingerprint']}"
                   if b["key_origin"] == "chip" else f"SIM back on the public test key {b['fingerprint']}")
    before = {r["imsi"] + r["fingerprint"]: r for r in old["subscribers"]}
    for r in new["subscribers"]:
        p = before.get(r["imsi"] + r["fingerprint"])
        name = f"'{r['label']}' (IMSI {r['imsi']}, key {r['fingerprint']})"
        if p is None:
            out.append(f"Registered {name}")
            continue
        if r["label"] != p["label"]:
            out.append(f"Relabelled IMSI {r['imsi']}: '{p['label']}' -> '{r['label']}'")
        if r["result"] != p["result"] and r["result"]:
            out.append(f"Acceptance test {r['result']}: {name}")
        if r["status"] != p["status"] and r["status"] == "retired":
            out.append(f"Retired {name}")
    return out


def show(snap: dict):
    print("SIM on the bench: " + sim_line(snap["sim"]))
    subs = snap["subscribers"]
    print(f"\n{len(subs)} subscriber(s) issued:")
    for r in subs:
        print(f"  {r['imsi']}  {r['fingerprint']}  {r['status']:<8} {(r['result'] or 'not tested'):<14} {r['label']}")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://127.0.0.1:5000", help="the bench, e.g. http://192.168.137.195:5000")
    ap.add_argument("--watch", action="store_true", help="keep running and print each change")
    ap.add_argument("--password", default=os.environ.get("OPENSIM_PASSWORD"),
                    help="the station's password (printed when it starts); or set OPENSIM_PASSWORD")
    a = ap.parse_args()
    global PASSWORD
    PASSWORD = a.password
    try:
        snap = snapshot(a.url)
    except ERRORS as e:
        raise SystemExit(f"Can't reach the bench at {a.url}: {e}")
    if snap["sim"].get("simulated"):
        print("(this bench runs a SIMULATED SIM)")
    show(snap)
    if not a.watch:
        return
    print(f"\nWatching {a.url} for changes (Ctrl+C to stop)...")
    try:
        while True:
            time.sleep(1)
            try:
                new = snapshot(a.url)
            except ERRORS:
                continue  # the bench restarting, or a half-sent reply: try again next second
            for line in changes(snap, new):
                print(f"{time.strftime('%H:%M:%S')}  {line}")
            snap = new
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
