# Kill runaway node processes before they take the host down (two host crashes on 2026-11-29: a test file under a
# fleet lane grew to 88 GB private). Kills by PID only, never by name match; prints one line per kill.
#   powershell -NoProfile -File scripts/fleet/runaway-watchdog.ps1 [-LimitGB 12] [-EverySec 10]
param([int]$LimitGB = 12, [int]$EverySec = 10)
$limit = [int64]$LimitGB * 1GB
while ($true) {
  $procs = Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue
  foreach ($p in $procs) {
    if ([int64]$p.PrivatePageCount -gt $limit) {
      $mb = [int]($p.PrivatePageCount / 1MB)
      $cmd = if ($p.CommandLine) { $p.CommandLine.Substring([Math]::Max(0, $p.CommandLine.Length - 160)) } else { '' }
      try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop; Write-Output ("KILLED runaway node pid {0} at {1} MB: ...{2}" -f $p.ProcessId, $mb, $cmd) }
      catch { Write-Output ("FAILED to kill pid {0} at {1} MB: {2}" -f $p.ProcessId, $mb, $_) }
    }
  }
  $free = [int]((Get-CimInstance Win32_OperatingSystem).FreePhysicalMemory / 1KB)
  if ($free -lt 2500) { Write-Output ("LOW MEMORY free={0} MB" -f $free) }
  Start-Sleep -Seconds $EverySec
}
