# The lock file cannot be replaced while this process is draining its job.
$ErrorActionPreference = 'Stop'
# Compile the guard once per version of its source, not once per run: every test run paid for a C# compiler.
function Import-GameJob {
    $source = Join-Path $PSScriptRoot 'game-lock-win.cs'
    try {
        $sha = [Security.Cryptography.SHA256]::Create()
        $hash = [BitConverter]::ToString($sha.ComputeHash([IO.File]::ReadAllBytes($source))).Replace('-', '').Substring(0, 16)
        $dir = Join-Path $PSScriptRoot '..\..\.devshots\fleet\lock-bin'
        $dll = Join-Path $dir "game-lock-$hash.dll"
        if (!(Test-Path -LiteralPath $dll)) {
            [void](New-Item -ItemType Directory -Force -Path $dir)
            $fresh = Join-Path $dir "$hash-$PID.dll"
            Add-Type -Path $source -OutputAssembly $fresh -OutputType Library
            # Two runs can build it at the same moment. The first name wins and both are the same code.
            try { [IO.File]::Move($fresh, $dll) } catch { [IO.File]::Delete($fresh) }
        }
        # Load the bytes, so a newer version can delete this file while a run is using it.
        [void][Reflection.Assembly]::Load([IO.File]::ReadAllBytes($dll))
        [void][SpaceFaceGameJob]
    } catch {
        Add-Type -Path $source
    }
}
$settings = $env:SPACEFACE_GAME_LOCK_WINDOWS | ConvertFrom-Json
Remove-Item Env:SPACEFACE_GAME_LOCK_WINDOWS
$lease = $null
$code = 1
try {
    if ($settings.probe) {
        Import-GameJob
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
    Import-GameJob
    $code = [SpaceFaceGameJob]::Run(
        $settings.commandLine, $claim.pid, $claim.at, $settings.stopPath, $claim.nonce, $settings.jobPath,
        $settings.commitLimitMiB, [long]$settings.roomWaitMs)
} catch {
    [Console]::Error.WriteLine('[game-lock] ' + $_.Exception.GetBaseException().Message)
} finally {
    if ($lease) { $lease.Dispose() }
}
exit $code
