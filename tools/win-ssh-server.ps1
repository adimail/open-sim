# Turns this Windows laptop into a bridge: the Mac logs in here over Wi-Fi and hops on to the Pi.
# Run ONCE, in PowerShell opened "as Administrator", from the repo folder:
#   powershell -ExecutionPolicy Bypass -File tools\win-ssh-server.ps1
#Requires -RunAsAdministrator

Write-Host "1/4 Installing the OpenSSH server (built into Windows, ~10 MB)..."
Add-WindowsCapability -Online -Name OpenSSH.Server~~~~0.0.1.0 | Out-Null

Write-Host "2/4 Starting it, and making it start with Windows..."
Set-Service sshd -StartupType Automatic
Start-Service sshd

Write-Host "3/4 Allowing SSH (port 22) through the firewall..."
$rule = Get-NetFirewallRule -Name OpenSSH-Server-In-TCP -ErrorAction SilentlyContinue
if ($rule) { Set-NetFirewallRule -Name OpenSSH-Server-In-TCP -Enabled True -Profile Any }
else { New-NetFirewallRule -Name OpenSSH-Server-In-TCP -DisplayName "OpenSSH Server (sshd)" -Enabled True -Direction Inbound -Protocol TCP -Action Allow -LocalPort 22 -Profile Any | Out-Null }

Write-Host "4/4 Checking the Pi is reachable on the LAN cable..."
$piOk = Test-Connection 192.168.137.195 -Count 1 -Quiet

$ip = (Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias "Wi-Fi*" -ErrorAction SilentlyContinue | Select-Object -First 1).IPAddress
$user = $env:USERNAME
Write-Host ""
Write-Host "==================== GIVE THESE TO THE MAC ===================="
Write-Host "  Windows Wi-Fi IP : $ip"
Write-Host "  Windows username : $user"
Write-Host "  Password         : your Windows/Microsoft account password (NOT the PIN)"
Write-Host "  Pi reachable     : $piOk"
Write-Host "  On the Mac run   : tools/pi.sh setup $ip $user"
Write-Host "==============================================================="

# Same summary to a file, so Claude Code (which can't see this admin window) can read it.
@"
WIN_IP=$ip
WIN_USER=$user
PI_REACHABLE=$piOk
SSHD=$((Get-Service sshd).Status)
MAC_COMMAND=tools/pi.sh setup $ip $user
"@ | Set-Content -Encoding ascii (Join-Path $PSScriptRoot "win-bridge-result.txt")
