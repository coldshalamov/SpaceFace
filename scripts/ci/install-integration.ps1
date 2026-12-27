# Install under the current interactive account. No credentials or elevated rights.
$ErrorActionPreference = 'Stop'
$root = (git -C $PSScriptRoot rev-parse --show-toplevel)
if (!$root -or $LASTEXITCODE) { throw 'Run from a SpaceFace checkout' }
Set-Location -LiteralPath $root
$state = Join-Path (git rev-parse --path-format=absolute --git-common-dir) 'integration'
$runner = Join-Path $state 'runner.mjs'
$source = 'scripts/ci/integration.mjs'
git diff --quiet HEAD -- $source
if ($LASTEXITCODE -or !(git ls-files -- $source)) { throw 'Commit the reviewed runner before installation' }
$node = (Get-Command node.exe).Source
New-Item -ItemType Directory -Force -Path $state | Out-Null
Copy-Item -LiteralPath $source -Destination $runner
& $node --check $runner
if ($LASTEXITCODE) { throw 'Invalid runner' }
$task = 'SpaceFace checked integration'
$command = "& '$($node.Replace("'","''"))' '$($runner.Replace("'","''"))' --tick; exit `$LASTEXITCODE"
$action = New-ScheduledTaskAction -Execute 'powershell.exe' -WorkingDirectory $root -Argument (
  '-NoProfile -NonInteractive -WindowStyle Hidden -Command "' + $command + '"')
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 10)
$settings = New-ScheduledTaskSettingsSet -Hidden -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 12)
$principal = New-ScheduledTaskPrincipal -UserId ([Security.Principal.WindowsIdentity]::GetCurrent().Name) -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName $task -Action $action -Principal $principal -Trigger $trigger -Settings $settings -Force | Out-Null
# Surface holds to builders at the next path commit, without a network call or a blocking hook.
$hook = Join-Path (Split-Path -Parent $state) 'hooks/post-commit'
if (!(Test-Path -LiteralPath $hook) -and !(git config --get core.hooksPath)) {
  $notice = @'
#!/bin/sh
s="$(git rev-parse --git-common-dir)/integration/status.txt"
if test -f "$s" && grep -Eq ' (Held:|hold \||Previous batch:)|^Previous batch:' "$s"; then
  echo 'SpaceFace integration needs attention. Fix any failures you own.' >&2
  head -n 6 "$s" >&2
fi
exit 0
'@
  [IO.File]::WriteAllText($hook, $notice.Replace("`r", '') + "`n")
}
Get-ScheduledTaskInfo -TaskName $task | Select-Object NextRunTime
