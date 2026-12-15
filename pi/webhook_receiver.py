"""A stand-in for "your software": receives the bench's webhook events and checks their signature.

    python3 webhook_receiver.py --secret <the secret Setup showed>       # listens on :8090
    Then in Setup → Software, add a webhook system with address  http://<this computer>:8090/opensim

Every event is JSON (fields chosen in Setup, never a key), signed in the header
X-OpenSIM-Signature: sha256=HMAC-SHA256(secret, body). A wrong or missing signature is refused (401).
"""
import argparse
import json
from http.server import BaseHTTPRequestHandler, HTTPServer

from bench_setup import sign


def make_handler(secret: str, log=print):
    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):
            body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            good = secret and self.headers.get("X-OpenSIM-Signature") == sign(secret, body)
            if not good:
                self.send_response(401)
                self.end_headers()
                log("REFUSED: bad or missing signature")
                return
            ev = json.loads(body)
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
