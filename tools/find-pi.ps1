# Finds the Raspberry Pi on the laptop's shared Ethernet network (Windows Internet Connection Sharing).
# Run:  powershell -ExecutionPolicy Bypass -File tools\find-pi.ps1
$tasks = 2..254 | ForEach-Object { [System.Net.NetworkInformation.Ping]::new().SendPingAsync("192.168.137.$_", 800) }
[Threading.Tasks.Task]::WaitAll($tasks)
$found = $tasks | Where-Object { $_.Result.Status -eq "Success" } | ForEach-Object { $_.Result.Address.ToString() }
if (-not $found) { "No device answered on 192.168.137.x. Is the cable in, sharing on, and the Pi booted (wait 1 min)?"; exit 1 }
foreach ($ip in $found) {
    $mac = (arp -a $ip | Select-String $ip | ForEach-Object { ($_ -split '\s+')[2] })
    $piPrefixes = "b8-27-eb", "dc-a6-32", "e4-5f-01", "d8-3a-dd", "2c-cf-67", "28-cd-c1"
    $tag = if ($piPrefixes | Where-Object { $mac -like "$_*" }) { "  <- Raspberry Pi" } else { "" }
    "$ip  $mac$tag"
}
