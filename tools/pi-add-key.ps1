# Copies this laptop's SSH public key to the Raspberry Pi, so later logins need no password.
# Run from PowerShell (type the Pi's password once):
#   powershell -ExecutionPolicy Bypass -File tools\pi-add-key.ps1
#   powershell -ExecutionPolicy Bypass -File tools\pi-add-key.ps1 -User myname -PiIp 192.168.137.42
param(
    [string]$User = "dynaura",
    [string]$PiIp = "192.168.137.195"
)
$key = "$env:USERPROFILE\.ssh\id_ed25519.pub"
if (-not (Test-Path $key)) { ssh-keygen -t ed25519 -N '""' -f "$env:USERPROFILE\.ssh\id_ed25519" }
$remote = "mkdir -p .ssh && chmod 700 .ssh && cat >> .ssh/authorized_keys && chmod 600 .ssh/authorized_keys && echo KEY-ADDED-OK"
Get-Content $key | ssh "$User@$PiIp" $remote
