# Copies this laptop's SSH public key to the Raspberry Pi, so later logins need no password.
# Run from PowerShell:  powershell -ExecutionPolicy Bypass -File D:\Dabao\tools\pi-add-key.ps1
$pi = "dynaura@192.168.137.195"
$remote = "mkdir -p .ssh && chmod 700 .ssh && cat >> .ssh/authorized_keys && chmod 600 .ssh/authorized_keys && echo KEY-ADDED-OK"
Get-Content "$env:USERPROFILE\.ssh\id_ed25519.pub" | ssh $pi $remote
