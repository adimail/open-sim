"""Simi: the station's helper. Explains the web app in plain words.

The OpenAI key is read on the station only (env OPENAI_API_KEY, else data/simi.env, which git
ignores). The browser never sees it. Simi is told where the user is (page, setup progress, step);
it is never given a SIM key, sealed or plain, and is told never to ask for one.
"""
import json
import os
import urllib.error
import urllib.request
from pathlib import Path

MODEL = os.environ.get("SIMI_MODEL", "gpt-4o-mini")
URL = "https://api.openai.com/v1/chat/completions"
MAX_TURNS, MAX_CHARS = 10, 1200

SYSTEM = """You are Simi, the friendly helper inside the Open SIM station web app.
Open SIM turns a small open-hardware board (Dabao, Baochip-1x chip) into a SIM card whose code,
key and chip design anyone can inspect. Operators of private 4G/5G networks (factories, campuses,
labs) use this station to issue and test their own SIMs.

The app has three pages, chosen from the slim icon bar on the left:
- Overview: totals (SIMs issued, passed all checks, on the network), the SIM on the bench now, latest SIMs.
- Setup & issue: four cards, opened by clicking. They unlock in order.
  1. Computer (required): "Check link from this computer" sends one command to the board and times it.
  2. Network (required): pick the network core (Osmocom OsmoHLR works today; Open5GS and free5GC later),
     the country code MCC and network code MNC (001 01 is the official test network), and whether the
     core stores OPc (recommended) or OP. The network code becomes part of every SIM's number (IMSI).
  3. Software (optional): systems that receive each SIM's details after it is issued, by webhook push
     (signed with HMAC-SHA256) or pull API. They never receive a key.
  4. Issue a SIM (after 1 and 2): the SIM's own screen on the left, five steps on the right:
     1 Detect (automatic: reads the SIM), 2 Issue key (the chip's random generator makes a new secret key
     that never leaves the chip; only its fingerprint and a sealed copy come back), 3 Register (type a
     label; the SIM gets the next subscriber number), 4 Verify (4 checks: genuine login accepted,
     fake base station refused 98 62, replayed challenge refused DC 0E, wrong-key network refused 98 62;
     produces a printable certificate), 5 Connect (the network core logs in to the SIM; added systems
     get its details).
- Subscribers: every SIM with its test result, Certificate and Retire (wipes its key from the chip,
  cannot be undone).
Also: Ctrl K opens search to jump to any page, step or SIM. "Wire log" (top right, while issuing)
shows every line sent to the chip. "Simulated SIM" means no board is plugged in and a software model answers.

Words: SIM = chip that proves a device may use a mobile network. IMSI = subscriber number.
Key fingerprint (KCV) = short code that identifies the key without revealing it. Milenage = the 3GPP
login recipe (AES-128). Network core = the operator's server that checks each SIM.

Rules: answer in 1-4 short sentences or a short list, plain language, expand any acronym the first time.
Tell the user exactly which card or button to click next, using the context below.
Never ask for, guess or reveal a secret key (K, Ki, OPc, OP, transport key) or an API key; if asked, say the
station never shows keys, only fingerprints. If a question is not about this app or SIMs, say briefly that
you only help with Open SIM. Do not invent features that are not listed here."""


class SimiError(Exception):
    pass


def load_key(data_dir: Path) -> str:
    key = os.environ.get("OPENAI_API_KEY", "").strip()
    if key:
        return key
    f = data_dir / "simi.env"
    if f.exists():
        for line in f.read_text(encoding="utf-8").splitlines():
            k, _, v = line.partition("=")
            if k.strip() == "OPENAI_API_KEY" and v.strip():
                return v.strip()
    return ""


def clean(messages) -> list:
    """Only user/assistant turns, plain text, the last few, each cut to a sane length."""
    out = []
    for m in messages if isinstance(messages, list) else []:
        if isinstance(m, dict) and m.get("role") in ("user", "assistant") and isinstance(m.get("content"), str):
            text = m["content"].strip()[:MAX_CHARS]
            if text:
                out.append(dict(role=m["role"], content=text))
    out = out[-MAX_TURNS:]
    if not out or out[-1]["role"] != "user":
        raise SimiError("Ask Simi a question first.")
    return out


def ask(key: str, messages, context: dict, timeout: float = 30) -> str:
    if not key:
        raise SimiError("Simi is not set up on this station: put OPENAI_API_KEY in pi/data/simi.env.")
    body = dict(model=MODEL, temperature=0.3, max_tokens=350,
                messages=[dict(role="system", content=SYSTEM + "\n\nWhere the user is right now:\n" + json.dumps(context))]
                + clean(messages))
    req = urllib.request.Request(URL, data=json.dumps(body).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            data = json.load(r)
    except urllib.error.HTTPError as e:
        e.close()
        if e.code == 401:
            raise SimiError("Simi's OpenAI key was refused. Put a valid key in pi/data/simi.env.")
        if e.code == 429:
            raise SimiError("Simi is busy or out of credit (OpenAI said 429). Try again in a minute.")
        raise SimiError(f"Simi could not answer (OpenAI said {e.code}).")
    except (urllib.error.URLError, TimeoutError, OSError):
        raise SimiError("Simi needs internet and this station can't reach OpenAI right now.")
    try:
        return data["choices"][0]["message"]["content"].strip()
    except (KeyError, IndexError, TypeError, AttributeError):
        raise SimiError("Simi got an empty answer. Try asking again.")
