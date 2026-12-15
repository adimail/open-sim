"""Prove the SIM's AES runs on the chip's AES instructions: sends `sim aes-check` once.

Run (dashboard stopped, board booted):  python3 aes_check.py   [--port COM8]
The vault times 20,000 AES blocks on the CPU's AES instructions (aes::zkn::Aes128)
against software AES (aes::soft::Aes128Soft), checks FIPS-197, that both agree, and
3GPP Test Set 1's RES. The OLED shows "AES ON CHIP x… FASTER".
"""
import argparse

from sim_link import SimLink


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--port", default=None)
    a = ap.parse_args()
    with SimLink(a.port, timeout=30.0) as sim:
        reply = sim.command("sim aes-check")
    for part in reply.split(" | "):
        print(part)
    ok = "FAIL" not in reply and "aes::zkn::" in reply
    print("\nRESULT:", "hardware AES instructions in use, answers match" if ok else "CHECK FAILED")


if __name__ == "__main__":
    main()
