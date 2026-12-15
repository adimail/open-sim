"""A stand-in for "your software": receives the bench's webhook events and checks their signature.

    python3 webhook_receiver.py --secret <the secret Setup showed>       # listens on :8090
    Then in Setup → Software, add a webhook system with address  http://<this computer>:8090/opensim

Every event is JSON (fields chosen in Setup, never a key), signed in the header
X-OpenSIM-Signature: sha256=HMAC-SHA256(secret, body). A wrong or missing signature is refused (401).
"""
import argparse
import hmac
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

from bench_setup import sign


def make_handler(secret: str, log=print):
    class Handler(BaseHTTPRequestHandler):
        def answer(self, code: int, why: str = ""):
            self.send_response(code)
            self.end_headers()
            if why:
                log(why)

        def do_POST(self):
            try:
                n = int(self.headers.get("Content-Length") or 0)
                if not 0 <= n <= 1 << 20:
                    raise ValueError
            except ValueError:
                return self.answer(400, "REFUSED: bad Content-Length")
            body = self.rfile.read(n)
            given = self.headers.get("X-OpenSIM-Signature") or ""
            if not (secret and hmac.compare_digest(given.encode(), sign(secret, body).encode())):
                return self.answer(401, "REFUSED: bad or missing signature")
            try:
                ev = json.loads(body)
                if not isinstance(ev, dict):
                    raise ValueError
            except ValueError:
                return self.answer(400, "REFUSED: signed, but not a JSON event")
            log(f"{ev.get('event')}  {json.dumps(ev.get('sim'), ensure_ascii=False)}")
            self.send_response(200)
            self.end_headers()

        def log_message(self, *a):  # quiet: the line above is the log
            pass
    return Handler


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--secret", required=True)
    ap.add_argument("--listen", default="0.0.0.0:8090")
    a = ap.parse_args()
    host, port = a.listen.rsplit(":", 1)
    print(f"Waiting for Open SIM events on {a.listen} (signature checked) …")
    HTTPServer((host, int(port)), make_handler(a.secret)).serve_forever()


if __name__ == "__main__":
    main()
