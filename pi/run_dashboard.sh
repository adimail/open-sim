#!/bin/bash
# (Re)start the Open SIM dashboard in the background.  Usage: bash ~/open-sim-pi/run_dashboard.sh [stop]
cd "$(dirname "$0")"
pkill -f "[.]venv/bin/python dashboard.py" && sleep 1
[ "$1" = "stop" ] && { echo "stopped"; exit 0; }
setsid nohup .venv/bin/python dashboard.py > dashboard.log 2>&1 < /dev/null &
for i in $(seq 1 40); do
  sleep 1
  if grep -q "Running on http://1" dashboard.log 2>/dev/null; then
    head -1 dashboard.log
    echo "dashboard: http://$(hostname -I | awk '{print $1}'):5000"
    exit 0
  fi
done
echo "dashboard did not start; see dashboard.log"; tail -5 dashboard.log; exit 1
