import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { createInterface } from 'node:readline';

const GiB = 1024 ** 3;
const STARTUP_MS = 30_000;

export function fleetMemoryPressure(memory, workers, now = Date.now()) {
  // Count children that have been admitted but may not yet show their startup peak in the sample.
  const starting = 1 + workers.filter(worker => now - (worker.startingAt ?? worker.at) < STARTUP_MS).length;
  // Owner 12-10: builders queued on this gate most of the day while the machine had RAM to spare. A builder CLI is
  // ~0.5 GiB; the big pagefile carries commit. Keep only a real floor so the machine never starves.
  const ramNeeded = (2 + 0.5 * starting) * GiB;
  const commitNeeded = (6 + starting) * GiB;
  if (memory.ram >= ramNeeded && memory.commit >= commitNeeded) return null;
  const gib = bytes => (bytes / GiB).toFixed(1);
  return `Windows memory headroom is ${gib(memory.ram)} GiB RAM and ${gib(memory.commit)} GiB commit`
    + `; this launch needs ${gib(ramNeeded)} GiB RAM and ${gib(commitNeeded)} GiB commit with pending starts.`;
}

// Keep the snapshot and local reservation in one short Windows mutex transaction. The OS drops
// the mutex if its owner exits, including after interruption or a reboot.
const memoryCommand = `
$ErrorActionPreference = 'Stop'
$mutex = [System.Threading.Mutex]::new($false, $env:SPACEFACE_FLEET_ADMISSION_MUTEX)
$held = $false
try {
  try { $held = $mutex.WaitOne(15000) }
  catch [System.Threading.AbandonedMutexException] { $held = $true }
  if (-not $held) { exit 4 }
  $memory = Get-CimInstance Win32_PerfRawData_PerfOS_Memory -Property AvailableBytes,CommitLimit,CommittedBytes -OperationTimeoutSec 12
  $commit = [Math]::Max(0L, [long]$memory.CommitLimit - [long]$memory.CommittedBytes)
  [Console]::WriteLine('{0},{1}', $memory.AvailableBytes, $commit)
  [Console]::Out.Flush()
  # The runner closes stdin after publishing its reservation or deciding to defer.
  [void][Console]::ReadLine()
} finally {
  if ($held) { $mutex.ReleaseMutex() }
  $mutex.Dispose()
}
`;

function memorySnapshot(child, timeoutMs) {
  return new Promise((resolve, reject) => {
    const lines = createInterface({ input: child.stdout });
    const finish = (error, memory) => {
      clearTimeout(timer);
      lines.close();
      if (error) reject(error);
      else resolve(memory);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(new Error('timed out checking Windows memory headroom'));
    }, timeoutMs);
    child.once('error', error => finish(error));
    child.once('close', code => finish(new Error(code === 4
      ? 'another worker is reserving fleet headroom'
      : 'could not read Windows memory headroom')));
    lines.once('line', line => {
      const fields = /^(\d+),(\d+)$/.exec(line);
      if (!fields) {
        finish(new Error('invalid Windows memory headroom sample'));
        return;
      }
      finish(null, { ram: Number(fields[1]), commit: Number(fields[2]) });
    });
  });
}

// evaluate is synchronous. Publish the active marker before returning from it.
export async function withFleetHostAdmission(fleetDir, evaluate, timeoutMs = 20_000) {
  if (process.platform !== 'win32') return evaluate(null);
  const tag = createHash('sha256').update(fleetDir.toLowerCase()).digest('hex').slice(0, 24);
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const child = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', memoryCommand], {
    env: { ...process.env, SPACEFACE_FLEET_ADMISSION_MUTEX: `Global\\SpaceFaceFleet-${tag}` },
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  child.stdin.on('error', () => { /* a failed helper has already closed its pipe */ });
  try {
    const memory = await memorySnapshot(child, Math.min(20_000, timeoutMs)).catch(error => error.message);
    return typeof memory === 'string' ? memory : evaluate(memory);
  } finally {
    child.stdin.end();
  }
}
