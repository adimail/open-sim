"""Start the Dabao app: the board powers up in bootloader (flashing) mode;
this sends `boot` ONCE, the same as pressing PROG.

usage: python3 boot_chip.py [--port /dev/ttyACM0]
Only sends `boot`. Never sends any other bootloader command.
"""
import argparse
import time

import serial

from sim_link import find_port as default_port  # found by itself: the bootloader port on a laptop


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", default=default_port())
    a = ap.parse_args()
    time.sleep(5)  # let a freshly plugged board settle: rushed retries can wedge the bootloader
    s = serial.Serial()
    s.port, s.baudrate, s.timeout, s.write_timeout = a.port, 1000000, 0.2, 2
    s.dtr = s.rts = False
    s.open()
    with s:
        time.sleep(0.25)
        s.write(b"\r\n")
        s.write(b"boot\r\n")
        s.flush()
        time.sleep(0.2)
    print(f"sent 'boot' on {a.port}; the app's console appears in a few seconds")


if __name__ == "__main__":
    main()
