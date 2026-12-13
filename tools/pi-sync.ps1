# Copies the repo's pi/ folder to ~/open-sim-pi on the Raspberry Pi (first time and every update).
# Run from the repo folder:
#   powershell -ExecutionPolicy Bypass -File tools\pi-sync.ps1
#   powershell -ExecutionPolicy Bypass -File tools\pi-sync.ps1 -User myname -PiIp 192.168.137.42
param(
    [string]$User = "dynaura",
    [string]$PiIp = "192.168.137.195"
)
$src = Join-Path $PSScriptRoot "..\pi"
$dest = "$User@${PiIp}:open-sim-pi"
ssh "$User@$PiIp" "mkdir -p open-sim-pi/static"
$files = Get-ChildItem $src -File | Where-Object { $_.Extension -in ".py", ".sh" } | ForEach-Object { $_.FullName }
scp -q $files "$dest/"
scp -q (Join-Path $src "static\index.html") "$dest/static/"
# Windows checkouts may give the shell script Windows line endings; the Pi needs Linux ones.
ssh "$User@$PiIp" "sed -i 's/\r$//' open-sim-pi/*.sh && chmod +x open-sim-pi/*.sh && ls open-sim-pi open-sim-pi/static && echo SYNC-OK"
