# Host guard (owner 12-13: "don't overload and crash the computer"). One instance per machine (named mutex).
# Every few seconds it reads Windows memory and the node processes, and acts BEFORE the page file is hammered:
#   - any node.exe above -RunawayGB private bytes is killed (a runaway test; 12-06 one reached 80 GB);
#   - when available RAM < -FloorGB or commit headroom < -CommitFloorGB, the largest heavy node child
#     (tests, sim checks, benches, probes) is killed, one per tick, until headroom returns.
# Agent CLIs (Claude, Codex, OpenCode, muse) and the game itself are never touched. Kills are by PID only.
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/fleet/host-guard.ps1
# Log: .devshots/fleet/host-guard.log
param([double]$RunawayGB = 6, [double]$FloorGB = 2.5, [double]$CommitFloorGB = 5, [double]$WarnGB = 4, [int]$EverySec = 3)
$ErrorActionPreference = 'Continue'
$mutex = [System.Threading.Mutex]::new($false, 'Local\SpaceFaceHostGuard')
try { if (-not $mutex.WaitOne(0)) { Write-Output 'host-guard: already running'; exit 0 } }
catch [System.Threading.AbandonedMutexException] { }
$repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$logDir = Join-Path $repo '.devshots\fleet'
New-Item -ItemType Directory -Force $logDir | Out-Null
$log = Join-Path $logDir 'host-guard.log'
function Write-GuardLog([string]$m) { $line = '{0} {1}' -f (Get-Date -Format 'MM-dd HH:mm:ss'), $m; Add-Content -Path $log -Value $line; Write-Output $line }
$protect = '(?i)(@openai[\\/]codex|codex\.exe|opencode|muse|claude|host-guard|electron|game-lock\.mjs\s+run)'
$heavy = '(?i)(--test|sf-sim|behaviour-lock|bench-|check-sim|check:sim|own-tree|probe-|ui-bench|world-stills|playwright|vitest)'
Write-GuardLog ("start pid={0} runaway={1}GB floor={2}GB commitFloor={3}GB" -f $PID, $RunawayGB, $FloorGB, $CommitFloorGB)
$lastWarn = [datetime]::MinValue
while ($true) {
  try {
    $mem = Get-CimInstance Win32_PerfRawData_PerfOS_Memory -Property AvailableBytes, CommitLimit, CommittedBytes -OperationTimeoutSec 10
    # A timed-out or empty read is not "zero memory": on 12-13 two such reads shed healthy replay checks. Skip the tick.
    if ($null -eq $mem -or [double]$mem.CommitLimit -le 0 -or [double]$mem.AvailableBytes -le 0) {
      if (((Get-Date) - $lastWarn).TotalSeconds -gt 60) { $lastWarn = Get-Date; Write-GuardLog 'memory read failed; skipping this sample' }
      Start-Sleep -Seconds $EverySec; continue
    }
    $availGB = [double]$mem.AvailableBytes / 1GB
    $commitGB = ([double]$mem.CommitLimit - [double]$mem.CommittedBytes) / 1GB
    $nodes = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -Property ProcessId, PrivatePageCount, CommandLine -OperationTimeoutSec 10)
    foreach ($p in $nodes) {
      $gb = [double]$p.PrivatePageCount / 1GB
      $cl = [string]$p.CommandLine
      if ($gb -gt $RunawayGB -and $cl -notmatch $protect) {
        try { Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop; Write-GuardLog ("KILLED runaway node pid {0} at {1:N1} GB: {2}" -f $p.ProcessId, $gb, $cl.Substring([Math]::Max(0, $cl.Length - 200))) }
        catch { Write-GuardLog ("FAILED kill pid {0}: {1}" -f $p.ProcessId, $_) }
      }
    }
    if ($availGB -lt $FloorGB -or $commitGB -lt $CommitFloorGB) {
      $victim = $nodes | Where-Object { [string]$_.CommandLine -match $heavy -and [string]$_.CommandLine -notmatch $protect -and $_.PrivatePageCount -gt 500MB } |
        Sort-Object PrivatePageCount -Descending | Select-Object -First 1
      if ($victim) {
        $cl = [string]$victim.CommandLine
        try { Stop-Process -Id $victim.ProcessId -Force -ErrorAction Stop; Write-GuardLog ("SHED heavy node pid {0} at {1:N1} GB (avail {2:N1} GB, commit headroom {3:N1} GB): {4}" -f $victim.ProcessId, ($victim.PrivatePageCount / 1GB), $availGB, $commitGB, $cl.Substring([Math]::Max(0, $cl.Length - 200))) }
        catch { Write-GuardLog ("FAILED shed pid {0}: {1}" -f $victim.ProcessId, $_) }
      } else {
        Write-GuardLog ("LOW avail {0:N1} GB commit headroom {1:N1} GB, no heavy node to shed" -f $availGB, $commitGB)
      }
    } elseif ($availGB -lt $WarnGB -and ((Get-Date) - $lastWarn).TotalSeconds -gt 60) {
      $lastWarn = Get-Date
      Write-GuardLog ("warn avail {0:N1} GB commit headroom {1:N1} GB" -f $availGB, $commitGB)
    }
  } catch { Write-GuardLog ("error: {0}" -f $_) }
  Start-Sleep -Seconds $EverySec
}
