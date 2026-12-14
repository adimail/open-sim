#!/usr/bin/env bash
# Work on the Mac, run on the Pi (which hangs off the Windows laptop's LAN cable).
#   Mac --Wi-Fi--> Windows laptop --LAN--> Pi --USB--> Dabao
#
#   tools/pi.sh setup <win-ip> <win-user>   one time: SSH config + Pi key
#   tools/pi.sh check                       can we reach Windows, Pi, Dabao?
#   tools/pi.sh sync                        copy pi/ to the Pi
#   tools/pi.sh test [all|login|fake|...]   sync + run login.py on the Pi
#   tools/pi.sh dashboard                   sync + start dashboard, open http://localhost:5050
#   tools/pi.sh stop                        stop the dashboard
#   tools/pi.sh shell                       terminal on the Pi
#   tools/pi.sh run "<command>"             run any command in ~/open-sim-pi
set -euo pipefail

HOST=opensim-pi
DIR=open-sim-pi
PI_IP=192.168.137.195
LOCAL_PORT=5050   # not 5000: macOS AirPlay Receiver uses 5000
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY='$( [ -x .venv/bin/python ] && echo .venv/bin/python || echo python3 )'

sync() {
  COPYFILE_DISABLE=1 tar -C "$ROOT/pi" --no-mac-metadata \
    --exclude __pycache__ --exclude .venv --exclude dashboard.log -cf - . |
    ssh "$HOST" "mkdir -p $DIR && tar -C $DIR --warning=no-unknown-keyword -xf - \
      && sed -i 's/\r\$//' $DIR/*.sh && chmod +x $DIR/*.sh && echo SYNC-OK"
}

case "${1:-help}" in
  setup)
    WIN_IP="${2:?usage: tools/pi.sh setup <win-ip> <win-user>}"
    WIN_USER="${3:?usage: tools/pi.sh setup <win-ip> <win-user>}"
    mkdir -p ~/.ssh && chmod 700 ~/.ssh && touch ~/.ssh/config && chmod 600 ~/.ssh/config
    sed -i '' '/^# >>> open-sim/,/^# <<< open-sim/d' ~/.ssh/config
    cat >> ~/.ssh/config <<EOF
# >>> open-sim (written by tools/pi.sh setup)
Host win
  HostName $WIN_IP
  User "$WIN_USER"
  ControlMaster auto
  ControlPath ~/.ssh/cm-%C
  ControlPersist 8h

Host $HOST
  HostName $PI_IP
  User dynaura
  ProxyJump win
  ControlMaster auto
  ControlPath ~/.ssh/cm-%C
  ControlPersist 8h
# <<< open-sim
EOF
    echo "SSH config written. Now: Windows password, then Pi password (once)."
    ssh-copy-id "$HOST"
    echo "SETUP-OK. Next: tools/pi.sh check"
    ;;
  check)
    ssh win "echo WINDOWS-OK"
    ssh "$HOST" "echo PI-OK; ls /dev/ttyACM* 2>/dev/null && echo DABAO-ON-USB || echo 'Dabao NOT seen on Pi USB'"
    ;;
  sync) sync ;;
  test)
    sync
    ssh -t "$HOST" "cd $DIR && bash run_dashboard.sh stop >/dev/null 2>&1; $PY login.py ${2:-all}"
    ;;
  dashboard)
    sync
    ssh "$HOST" "bash $DIR/run_dashboard.sh"
    echo "Open http://localhost:$LOCAL_PORT  (Ctrl+C here closes the tunnel; dashboard keeps running)"
    ssh -N -L "$LOCAL_PORT:localhost:5000" "$HOST"
    ;;
  stop) ssh "$HOST" "bash $DIR/run_dashboard.sh stop" ;;
  shell) ssh -t "$HOST" "cd $DIR; exec bash -l" ;;
  run) shift; ssh -t "$HOST" "cd $DIR && $*" ;;
  *) sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//' ;;
esac
