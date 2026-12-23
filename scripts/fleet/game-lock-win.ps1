# The lock file cannot be replaced while this process is draining its job.
$ErrorActionPreference = 'Stop'
$settings = $env:SPACEFACE_GAME_LOCK_WINDOWS | ConvertFrom-Json
Remove-Item Env:SPACEFACE_GAME_LOCK_WINDOWS
$lease = $null
$code = 1
try {
    if ($settings.probe) {
        Add-Type -Path (Join-Path $PSScriptRoot 'game-lock-win.cs')
        if ([SpaceFaceGameJob]::IsIdle($settings.probe)) { exit 0 }
        exit 2
    }
    if ($settings.path) {
        $lease = [IO.File]::Open($settings.path, 'Open', 'Read', 'Read')
        $reader = [IO.StreamReader]::new($lease, [Text.Encoding]::UTF8, $true, 1024, $true)
        try {
            $claim = $reader.ReadToEnd() | ConvertFrom-Json
        } finally {
            $reader.Dispose()
        }
        if ($claim.pid -ne $settings.owner.pid -or $claim.nonce -ne $settings.owner.nonce) {
            throw 'game-lock ownership changed before starting the Windows job'
        }
    } else {
        # A focused test has its own slot. The kernel job watches the launcher PID.
        $claim = $settings.owner
        if (!$claim.nonce -or $claim.nonce -ne $env:SPACEFACE_TEST_JOB) { throw 'invalid test job' }
    }
    Add-Type -Path (Join-Path $PSScriptRoot 'game-lock-win.cs')
    $code = [SpaceFaceGameJob]::Run(
        $settings.commandLine, $claim.pid, $claim.at, $settings.stopPath, $claim.nonce, $settings.jobPath,
        $settings.commitLimitMiB, [long]$settings.roomWaitMs)
} catch {
    [Console]::Error.WriteLine('[game-lock] ' + $_.Exception.GetBaseException().Message)
} finally {
    if ($lease) { $lease.Dispose() }
}
exit $code
