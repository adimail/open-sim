"""Who may use the station: a password for every page and API call from another computer.

The station listens on the network (the laptop reaches the Pi over a cable), so without this
anyone on the same network could issue, retire or wipe a SIM. On first start a random password
is made and kept in data/access.json (git-ignored); set OPENSIM_PASSWORD to choose your own.

- Browsers log in once at /login and get a signed, HttpOnly, SameSite=Strict session cookie.
- Other systems (api_client.py, an inventory, an MES) send `Authorization: Bearer <password>`.
- The station's own screen (localhost) needs no login: whoever sits at it already has the board.
"""
import hmac
import json
import os
import secrets
import time
from pathlib import Path

LOCAL = {"127.0.0.1", "::1", "::ffff:127.0.0.1"}
LOCAL_NAMES = {"localhost", "127.0.0.1", "::1"}


def host_name(host: str) -> str:
    """'localhost:5000' -> 'localhost', '[::1]:5000' -> '::1'."""
    host = (host or "").strip().lower()
    if host.startswith("["):
        return host[1:host.find("]")] if "]" in host else host
    return host.split(":")[0]


def is_local(remote_addr: str, host: str) -> bool:
    """The station's own screen: the request comes from this computer AND the page was opened as
    localhost. Both, or a web page from another site could use DNS rebinding (its name pointed at
    127.0.0.1) to act on the station from a browser on this computer, without the password."""
    return remote_addr in LOCAL and host_name(host) in LOCAL_NAMES
MAX_FAILS, WINDOW_S = 8, 300  # per address: 8 wrong passwords in 5 minutes, then wait


def new_password() -> str:
    return "-".join(secrets.token_hex(2) for _ in range(4))  # e.g. 3fa2-91c0-7d4e-0b18 (64 bits)


def load(data_dir: Path) -> dict:
    """{"password", "secret"}: from data/access.json, made on first start. OPENSIM_PASSWORD wins."""
    f = data_dir / "access.json"
    d = {}
    if f.exists():
        try:
            d = json.loads(f.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            d = {}
    if not d.get("password") or not d.get("secret"):
        d = dict(password=d.get("password") or new_password(), secret=d.get("secret") or secrets.token_hex(32))
        data_dir.mkdir(parents=True, exist_ok=True)
        f.write_text(json.dumps(d, indent=1), encoding="utf-8")
        try:
            os.chmod(f, 0o600)
        except OSError:
            pass
    env = os.environ.get("OPENSIM_PASSWORD", "").strip()
    if env:
        d = dict(d, password=env)
    return d


def same(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode(), b.encode())


class Gate:
    """Counts wrong passwords per address so the password can't be guessed by brute force."""

    def __init__(self, password: str):
        self.password = password
        self.fails = {}

    def locked(self, addr: str) -> bool:
        now = time.time()
        recent = [t for t in self.fails.get(addr, []) if now - t < WINDOW_S]
        self.fails[addr] = recent
        return len(recent) >= MAX_FAILS

    def check(self, addr: str, given: str) -> bool:
        if self.locked(addr):
            return False
        if same(given or "", self.password):
            self.fails.pop(addr, None)
            return True
        self.fails.setdefault(addr, []).append(time.time())
        return False
