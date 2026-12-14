# Windows bridge: let the Mac develop on the Pi

**For Claude Code running on the Windows team laptop.** The user says something like
"set up the Windows bridge" → follow this file top to bottom. Answer short (see `CLAUDE.md` §1).

```
Mac --Wi-Fi--> THIS Windows laptop --LAN cable--> Pi (192.168.137.195) --USB--> Dabao
```
This laptop is only a **relay**. Code is written on the Mac and pushed to the Pi from there
(`tools/pi.sh` on the Mac). Here we only turn on the Windows SSH server and check the Pi is reachable.

## Rules
- All of `CLAUDE.md` §4 still applies. Never touch the Pi's `~/Dynaura`, `dynaura-bridge` or `.env`.
- You can't click the UAC (admin) prompt: **tell the user to click "Yes"** when it appears.
- Don't change Smart App Control, Windows Firewall profiles or network settings beyond what the script does.

## Steps

**1. Get the latest repo**
```
git pull
```
Check that `tools\win-ssh-server.ps1` exists.

**2. Check the Pi is reachable on the cable**
```
ping -n 1 192.168.137.195
```
If no reply: the LAN cable must be in, Internet Connection Sharing on, and the Pi booted (wait 1 min). Then run
`powershell -ExecutionPolicy Bypass -File tools\find-pi.ps1`. If the Pi has a **new IP**, tell the user;
they pass it on to the Mac (edit `PI_IP` in `tools/pi.sh`).

**3. Run the bridge script as admin.** Tell the user first: *"A Windows admin prompt will pop up, click Yes. It installs
the built-in OpenSSH server (~10 MB)."* Then run (one line):
```
powershell -Command "Start-Process powershell -Verb RunAs -Wait -ArgumentList '-ExecutionPolicy Bypass -File \"%CD%\tools\win-ssh-server.ps1\"'"
```
(In PowerShell instead of cmd, replace `%CD%` with `$PWD`.) It opens a separate window and waits until it finishes (~1–3 min).

**4. Read the result**
```
type tools\win-bridge-result.txt
```
Expect `SSHD=Running` and `PI_REACHABLE=True`. If the file is missing, the user clicked "No" or the window
showed an error: ask what it said.

**5. Verify the SSH server answers**
```
ssh -o StrictHostKeyChecking=no %USERNAME%@localhost "echo WIN-SSH-OK"
```
The user types their **Windows/Microsoft account password** (not the PIN). Expect `WIN-SSH-OK`.

**6. Tell the user (exactly this, filled in)**
> Windows is ready. On the Mac, in the repo folder, run:
> `tools/pi.sh setup <WIN_IP> <WIN_USER>` then `tools/pi.sh check`
> Keep both laptops on the same Wi‑Fi and keep this laptop awake (lid open, no sleep).

## Keep it working
- **Don't let the laptop sleep** while the Mac is working: Settings → System → Power → Screen and sleep → *Never* when plugged in.
  Tell the user; don't change it yourself without asking.
- The SSH server starts with Windows automatically. After a reboot just check `ping 192.168.137.195` again.
- **Wi‑Fi IP changed?** (new network, hotspot) → run `ipconfig`, give the user the new Wi‑Fi IPv4 address;
  they re-run `tools/pi.sh setup <new-ip> <user>` on the Mac.
- **Mac can't reach this laptop** but everything above is OK → the Wi‑Fi blocks devices talking to each other.
  Put both laptops on a phone hotspot and repeat the step above.

## Undo (after the hackathon)
In admin PowerShell: `Stop-Service sshd; Set-Service sshd -StartupType Disabled`
