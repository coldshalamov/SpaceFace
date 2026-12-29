import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir, uptime } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { fixFor } from '../scripts/fleet/precheck.mjs';
import { OWNER_CASES } from '../scripts/test-kit/ownerCases.mjs';

function tempRoot(t) {
  const root = mkdtempSync(join(tmpdir(), 'spaceface fleet gate test '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function copyGameLock(root) {
  const scripts = join(root, 'scripts', 'fleet');
  const lib = join(root, 'scripts', 'lib');
  mkdirSync(scripts, { recursive: true });
  mkdirSync(lib, { recursive: true });
  const entry = join(scripts, 'game-lock.mjs');
  copyFileSync(new URL('../scripts/fleet/game-lock.mjs', import.meta.url), entry);
  for (const name of ['game-lock-win.ps1', 'game-lock-win.cs', 'host-slots.mjs']) {
    const source = new URL(`../scripts/fleet/${name}`, import.meta.url);
    if (existsSync(source)) copyFileSync(source, join(scripts, name));
  }
  copyFileSync(new URL('../scripts/lib/playerPresence.cjs', import.meta.url), join(lib, 'playerPresence.cjs'));
  copyFileSync(new URL('../scripts/lib/gameLockOwnership.mjs', import.meta.url), join(lib, 'gameLockOwnership.mjs'));
  copyFileSync(new URL('../scripts/lib/headlessSlots.mjs', import.meta.url), join(lib, 'headlessSlots.mjs'));
  return { scripts, entry };
}

test('the game lock still protects a live owner after thirty minutes', (t) => {
  const root = tempRoot(t);
  const { entry } = copyGameLock(root);
  const locks = join(root, '.devshots', 'fleet');
  mkdirSync(locks, { recursive: true });
  const lock = join(locks, 'game.lock');
  const at = Date.now() - Math.min(31 * 60 * 1000, Math.floor(uptime() * 500));
  const label = 'long-running screen capture';
  const status = (pid) => {
    writeFileSync(lock, JSON.stringify({ pid, at, label }));
    const child = spawnSync(process.execPath, [entry, 'status'], { encoding: 'utf8' });
    assert.equal(child.status, 0, child.stderr);
    return child.stdout;
  };
  assert.match(status(process.pid), /held by pid \d+: long-running screen capture/);
  const exited = spawnSync(process.execPath, ['--eval', 'process.exit(0)']);
  assert.equal(exited.status, 0);
  assert.match(status(exited.pid), /stale \(long-running screen capture\)/);
});

function lockFixture(t) {
  const root = tempRoot(t);
  const { scripts, entry } = copyGameLock(root);
  const env = { ...process.env, SPACEFACE_OWNER_PLAY_WAIT_MAX_MIN: '0', SF_LOCK_MAX_HOLD_MIN: '0',
    SF_LOCK_ROOM_WAIT_S: '0' };
  delete env.SPACEFACE_GAME_LOCK_OWNER;
  const run = (...args) => spawn(process.execPath, [entry, 'run', '--', ...args], {
    cwd: root, env, stdio: 'ignore', windowsHide: true,
  });
  return { root, scripts, entry, env, run, lock: join(root, '.devshots', 'fleet', 'game.lock'),
    queue: join(root, '.devshots', 'fleet', 'game-queue') };
}

async function waitForFixture(predicate, description) {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error(`timed out waiting for ${description}`);
}

function waitForChild(child) {
  return new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (code, signal) => resolve({ code, signal }));
  });
}

function processIsAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code !== 'ESRCH') throw error;
    return false;
  }
}

function childHasExited(child) {
  return child.exitCode !== null || child.signalCode !== null;
}

test('a prior-boot lock and ticket cannot retain a recycled live PID', { skip: process.platform !== 'win32' }, async (t) => {
  const f = lockFixture(t);
  mkdirSync(f.queue, { recursive: true });
  const at = Math.floor(Date.now() - uptime() * 1000 - 60_000);
  const oldTicket = join(f.queue, `1${String(at).padStart(14, '0')}-${process.pid}.json`);
  const oldOwner = JSON.stringify({ pid: process.pid, at, label: 'interrupted before restart' });
  writeFileSync(f.lock, oldOwner);
  writeFileSync(oldTicket, oldOwner);
  const status = spawnSync(process.execPath, [f.entry, 'status'], { windowsHide: true, encoding: 'utf8' });
  assert.match(status.stdout, /stale \(interrupted before restart\)/);
  const child = f.run('node', '-e', 'process.exit(0)');
  const done = waitForChild(child);
  try {
    await waitForFixture(() => childHasExited(child), 'reclaim the previous boot lock and ticket');
    assert.equal((await done).code, 0);
    assert.equal(existsSync(oldTicket), false);
    assert.equal(existsSync(f.lock), false);
  } finally {
    if (!childHasExited(child)) child.kill();
    await done;
  }
});

test('Windows game lock retries only its retired scratch directories', { skip: process.platform !== 'win32' }, (t) => {
  const f = lockFixture(t);
  const injection = join(f.root, 'scratch-cleanup.cjs');
  const script = join(f.root, 'scratch.cjs');
  const report = join(f.root, 'scratch-path');
  const fail = join(f.root, 'persist-eperm');
  const fleet = join(f.root, '.devshots', 'fleet');
  writeFileSync(injection, `
    const fs = require('node:fs');
    const { syncBuiltinESMExports } = require('node:module');
    let rejected = false;
    for (const method of ['rmSync', 'rmdirSync']) {
      const remove = fs[method];
      fs[method] = (path, options) => {
        if (fs.existsSync('scratch-path') && path === fs.readFileSync('scratch-path', 'utf8')
            && (!rejected || fs.existsSync('persist-eperm'))) {
          rejected = true;
          throw Object.assign(new Error('injected scratch EPERM'), { code: 'EPERM' });
        }
        return remove(path, options);
      };
    }
    syncBuiltinESMExports();
  `);
  writeFileSync(script, `
    const fs = require('node:fs');
    const scratch = process.env.SPACEFACE_GAME_LOCK_SCRATCH;
    fs.mkdirSync(scratch);
    fs.writeFileSync('scratch-path', scratch);
  `);
  const run = (command) => spawnSync(process.execPath, [
    '--max-old-space-size=64', '--require', injection, f.entry, 'run', '--', 'node', ...command,
  ], { cwd: f.root, env: f.env, encoding: 'utf8', windowsHide: true, timeout: 20000 });
  const runOk = (command) => {
    const result = run(command);
    assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  };

  runOk([script]);
  assert.equal(existsSync(readFileSync(report, 'utf8')), false);

  writeFileSync(fail, '');
  runOk([script]);
  const retired = readFileSync(report, 'utf8');
  assert.equal(existsSync(retired), true);
  assert.equal(existsSync(f.lock), false);
  assert.match(readdirSync(fleet).join(' '), /game-scratch-retry-/);
  const unrelated = join(fleet, 'game-scratch-00000000-0000-0000-0000-000000000000');
  mkdirSync(unrelated);
  runOk(['-e', 'process.exit(0)']);
  assert.equal(existsSync(retired), true);
  unlinkSync(fail);
  runOk(['-e', 'process.exit(0)']);
  assert.equal(existsSync(retired), false);
  assert.equal(readdirSync(fleet).some((name) => name.startsWith('game-scratch-retry-')), false);
  assert.equal(existsSync(unrelated), true);
});

test('default and explicit Windows commit caps reach a command descendant', { skip: process.platform !== 'win32' }, (t) => {
  const f = lockFixture(t);
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const probe = join(f.root, 'commit.ps1');
  writeFileSync(probe, `
param([switch]$DefaultOnly)
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class CommitProbe {
    [StructLayout(LayoutKind.Sequential)]
    private struct BasicLimits {
        public long ProcessTime, JobTime;
        public uint Flags;
        public UIntPtr MinWorkingSet, MaxWorkingSet;
        public uint ActiveProcessLimit;
        public UIntPtr Affinity;
        public uint PriorityClass, SchedulingClass;
    }
    [StructLayout(LayoutKind.Sequential)]
    private struct Limits {
        public BasicLimits Basic;
        public ulong ReadOps, WriteOps, OtherOps, ReadBytes, WriteBytes, OtherBytes;
        public UIntPtr ProcessMemory, JobMemory, PeakProcessMemory, PeakJobMemory;
    }
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool QueryInformationJobObject(IntPtr job, int infoClass, out Limits limits, int size, IntPtr length);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr OpenJobObject(uint access, bool inherit, string name);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool IsProcessInJob(IntPtr process, IntPtr job, out bool belongs);
    [DllImport("kernel32.dll")]
    private static extern IntPtr GetCurrentProcess();
    [DllImport("kernel32.dll")]
    private static extern bool CloseHandle(IntPtr handle);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern IntPtr VirtualAlloc(IntPtr address, UIntPtr size, uint allocationType, uint protection);
    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool VirtualFree(IntPtr address, UIntPtr size, uint freeType);
    public static ulong JobLimitMiB(string nonce) {
        IntPtr job = OpenJobObject(4, false, "Local\\\\SpaceFaceGameJob-" + nonce);
        if (job == IntPtr.Zero)
            throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        try {
            bool belongs;
            Limits limits;
            if (!IsProcessInJob(GetCurrentProcess(), job, out belongs) || !belongs)
                throw new InvalidOperationException("Descendant escaped the game-lock job");
            if (!QueryInformationJobObject(job, 9, out limits, Marshal.SizeOf(typeof(Limits)), IntPtr.Zero))
                throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
            return (limits.Basic.Flags & 0x0200) == 0 ? 0 : limits.JobMemory.ToUInt64() / (1024UL * 1024UL);
        } finally { CloseHandle(job); }
    }
    public static bool Commit(uint mebibytes) {
        IntPtr memory = VirtualAlloc(IntPtr.Zero, new UIntPtr(mebibytes * 1024 * 1024), 0x3000, 0x04);
        if (memory == IntPtr.Zero) return false;
        if (!VirtualFree(memory, UIntPtr.Zero, 0x8000)) throw new Exception("release test allocation");
        return true;
    }
}
'@
if (-not [CommitProbe]::Commit(4)) { throw 'small commit unexpectedly refused' }
$nonce = if (Test-Path -LiteralPath '.devshots/fleet/game.lock') {
    (Get-Content -Raw -LiteralPath '.devshots/fleet/game.lock' | ConvertFrom-Json).nonce
} else { $env:SPACEFACE_TEST_JOB }
$limit = [CommitProbe]::JobLimitMiB($nonce)
Write-Output "kernel commit limit $limit MiB"
if ($DefaultOnly) { exit 0 }
if ([CommitProbe]::Commit(416)) { throw 'large commit escaped the job limit' }
Write-Output '4 MiB allowed, 416 MiB denied'
`);
  const relay = join(f.root, 'commit-relay.cjs');
  writeFileSync(relay, `
    const { execFileSync } = require('node:child_process');
    execFileSync(process.argv[2], ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
      '-File', ...process.argv.slice(3)], { stdio: 'inherit', windowsHide: true, timeout: 20000 });
  `);
  const args = [f.entry, 'run', '--', process.execPath, relay, powershell, probe];
  const defaultEnv = { ...f.env };
  delete defaultEnv.SF_LOCK_MAX_COMMIT_MIB;
  const spawnOptions = { cwd: f.root, encoding: 'utf8', windowsHide: true, timeout: 30000 };
  const defaultRun = spawnSync(process.execPath, [...args, '-DefaultOnly'], { ...spawnOptions, env: defaultEnv });
  assert.equal(defaultRun.status, 0, defaultRun.error?.message ?? defaultRun.stderr);
  const defaultLimitMiB = Number(/kernel commit limit (\d+) MiB/.exec(defaultRun.stdout)?.[1]);
  assert.ok(defaultLimitMiB >= 1024 && defaultLimitMiB <= 8192, defaultRun.stdout);
  assert.match(defaultRun.stderr, new RegExp(`Windows job commit limit ${defaultLimitMiB} MiB`));
  assert.equal(existsSync(f.lock), false);
  const result = spawnSync(process.execPath, args, { ...spawnOptions,
    env: { ...f.env, SF_LOCK_MAX_COMMIT_MIB: '384' } });
  assert.equal(result.status, 0, result.error?.message ?? result.stderr);
  assert.match(result.stdout, /kernel commit limit 384 MiB/);
  assert.match(result.stdout, /4 MiB allowed, 416 MiB denied/);
  assert.equal(existsSync(f.lock), false);

  // A test worker used to bypass the Windows job entirely. Probe native
  // commit in its descendant without allocating a large JS object.
  const spec = join(f.root, 'native-budget.test.cjs');
  writeFileSync(spec, `
    if (require('node:fs').existsSync('.devshots/fleet/game.lock')) throw Error('test took the game lock');
    require('node:child_process').execFileSync(${JSON.stringify(powershell)}, [
      '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', ${JSON.stringify(probe)}
    ], { stdio: 'inherit', windowsHide: true, timeout: 20000 });
  `);
  const testEnv = { ...f.env, SF_LOCK_MAX_COMMIT_MIB: '384' };
  delete testEnv.NODE_TEST_CONTEXT;
  delete testEnv.SPACEFACE_TEST_JOB;
  const testRun = spawnSync(process.execPath, [f.entry, 'run', '--', process.execPath, '--test', spec],
    { ...spawnOptions, env: testEnv });
  assert.equal(testRun.status, 0, testRun.stderr + testRun.stdout);
  assert.match(testRun.stdout, /kernel commit limit 384 MiB/);
  assert.match(testRun.stdout, /4 MiB allowed, 416 MiB denied/);
});

for (const mode of ['forced wrapper death', 'forced guardian death', 'normal command exit', 'host pressure']) {
  test(`Windows game lock contains detached descendants after ${mode}`, { skip: process.platform !== 'win32' }, async (t) => {
    const f = lockFixture(t);
    const pressure = join(f.root, 'pressure-sentinel');
    if (mode === 'host pressure') {
      // Inject a sample only in the disposable guardian. Do not fill the real drive or commit.
      const file = join(f.scripts, 'game-lock-win.cs');
      const anchor = '        ulong commit = AvailableCommitMiB(memory);';
      const source = readFileSync(file, 'utf8');
      assert.ok(source.includes(anchor));
      writeFileSync(file, source.replace(anchor,
        '        if (File.Exists("pressure-sentinel")) return "fixture low headroom";\n' + anchor));
    }
    const ready = join(f.root, 'detached-ready');
    const started = join(f.root, 'tree-started.json');
    const release = join(f.root, 'release-command');
    const expired = join(f.root, 'detached-expired');
    const report = join(f.root, 'contender-overlap.json');
    const claimReport = join(f.root, 'claim-overlap.json');
    const childScript = join(f.root, 'tree.cjs');
    writeFileSync(childScript, `
      const { spawn } = require('node:child_process');
      const fs = require('node:fs');
      const { join } = require('node:path');
      const [ready, started, release, expired] = process.argv.slice(2);
      const scratch = process.env.SPACEFACE_GAME_LOCK_SCRATCH;
      fs.mkdirSync(scratch);
      fs.writeFileSync(join(scratch, 'test-cache'), 'disposable');
      const code = \`
        const { writeFileSync } = require('node:fs');
        const [ready, expired] = process.argv.slice(1);
        setTimeout(() => { writeFileSync(expired, ''); process.exit(0); }, 4000);
        writeFileSync(ready, '');
      \`;
      const descendant = spawn(process.execPath, ['-e', code, ready, expired], {
        detached: true, stdio: 'ignore', windowsHide: true,
      });
      descendant.unref();
      const poll = setInterval(() => {
        if (!fs.existsSync(ready)) return;
        clearInterval(poll);
        fs.writeFileSync(started + '.tmp', JSON.stringify({
          pids: [process.pid, descendant.pid], guardian: process.ppid, scratch,
        }));
        fs.renameSync(started + '.tmp', started);
      }, 15);
      setInterval(() => { if (fs.existsSync(release)) process.exit(23); }, 15);
      setTimeout(() => process.exit(0), 4000);
    `);
    const wrapper = f.run('node', childScript, ready, started, release, expired);
    const done = waitForChild(wrapper);
    let pids = [];
    let contender;
    let contenderDone;
    try {
      await waitForFixture(() => existsSync(started) || wrapper.exitCode !== null, 'detached tree startup');
      assert.equal(existsSync(started), true);
      const tree = JSON.parse(readFileSync(started, 'utf8'));
      pids = tree.pids;
      assert.ok(pids.every(processIsAlive));
      assert.equal(existsSync(join(tree.scratch, 'test-cache')), true);
      if (mode === 'forced wrapper death') {
        assert.equal(wrapper.kill('SIGKILL'), true);
        await done;
      } else if (mode === 'forced guardian death') {
        assert.ok(Number.isInteger(tree.guardian) && tree.guardian > 0);
        assert.ok(![process.pid, wrapper.pid, ...pids].includes(tree.guardian),
          'the fixture command must report a separate native guardian as its parent');
        assert.equal(process.kill(tree.guardian, 'SIGKILL'), true);
      } else if (mode === 'host pressure') {
        writeFileSync(pressure, '');
        await waitForFixture(() => childHasExited(wrapper), 'host-pressure cleanup');
        assert.equal((await done).code, 75);
        unlinkSync(pressure);
      } else {
        writeFileSync(release, '');
        await waitForFixture(() => childHasExited(wrapper), 'normal command cleanup');
        assert.equal((await done).code, 23);
      }
      const check = `
        const [report, ...pids] = process.argv.slice(1);
        const processIsAlive = ${processIsAlive.toString()};
        require('node:fs').writeFileSync(report, JSON.stringify(pids.map(Number).filter(processIsAlive)));
      `;
      const command = ['node', '-e', check, report, ...pids.map(String)];
      if (mode === 'forced guardian death') {
        const preload = join(f.root, 'watch-claim.mjs');
        writeFileSync(preload, `
          import fs from 'node:fs';
          import { syncBuiltinESMExports } from 'node:module';
          const [lock, report, pids] = ${JSON.stringify([f.lock, claimReport, pids])};
          const processIsAlive = ${processIsAlive.toString()};
          const link = fs.linkSync;
          fs.linkSync = (source, target) => {
            link(source, target);
            if (target === lock) fs.writeFileSync(report, JSON.stringify(pids.filter(processIsAlive)));
          };
          syncBuiltinESMExports();
        `);
        contender = spawn(process.execPath, ['--import', pathToFileURL(preload).href, f.entry, 'run', '--', ...command], {
          cwd: f.root, env: f.env, stdio: 'ignore', windowsHide: true,
        });
      } else {
        contender = f.run(...command);
      }
      contenderDone = waitForChild(contender);
      await waitForFixture(() => childHasExited(contender), 'independent command to finish');
      assert.equal((await contenderDone).code, 0);
      if (mode === 'forced guardian death') {
        assert.deepEqual(JSON.parse(readFileSync(claimReport, 'utf8')), [],
          'the contender must acquire the lock only after the prior command tree has exited');
      }
      assert.deepEqual(JSON.parse(readFileSync(report, 'utf8')), [],
        'an independent command must start only after the prior command tree has exited');
      assert.equal(existsSync(expired), false, 'cleanup must end the detached process before its fallback timer');
      await waitForFixture(() => childHasExited(wrapper), 'prior wrapper to finish');
      await done;
      assert.equal(existsSync(f.lock), false);
      assert.equal(existsSync(tree.scratch), false, 'retire test files after the owned tree is gone');
    } finally {
      if (wrapper.exitCode === null && !wrapper.killed) wrapper.kill();
      if (contender && contender.exitCode === null && !contender.killed) contender.kill();
      await Promise.allSettled([done, contenderDone].filter(Boolean));
      await waitForFixture(() => !pids.some(processIsAlive), 'fixture tree to exit');
    }
  });
}

test('an urgent waiter cannot replace a stale lock while another waiter owns recovery', async (t) => {
  const f = lockFixture(t);
  const waiting = join(f.root, 'recovering');
  const resume = join(f.root, 'resume-recovery');
  const contenderState = join(f.root, 'contender-state');
  const release = join(f.root, 'release-command');
  const dead = spawnSync(process.execPath, ['-e', 'process.exit(0)'], { windowsHide: true });
  assert.equal(dead.status, 0);
  mkdirSync(f.queue, { recursive: true });
  writeFileSync(f.lock, JSON.stringify({ pid: dead.pid, at: Date.now(), label: 'stale fixture' }));

  const preload = join(f.root, 'acquire-race.mjs');
  writeFileSync(preload, `
    import fs from 'node:fs';
    import childProcess from 'node:child_process';
    import { syncBuiltinESMExports } from 'node:module';
    const [lock, waiting, resume, contenderState, release] = ${JSON.stringify([f.lock, waiting, resume, contenderState, release])};
    const write = fs.writeFileSync;
    const remove = fs.unlinkSync;
    if (process.env.SF_LOCK_URGENT === '1') {
      const publish = (state) => {
        if (fs.existsSync(contenderState)) return;
        write(contenderState + '.tmp', state);
        fs.renameSync(contenderState + '.tmp', contenderState);
      };
      const delay = globalThis.setTimeout;
      const spawn = childProcess.spawn;
      globalThis.setTimeout = (callback, ms, ...args) => {
        if (ms !== 2000) return delay(callback, ms, ...args);
        publish('queued');
        const poll = () => {
          if (fs.existsSync(release)) callback(...args);
          else delay(poll, 20);
        };
        return delay(poll, ms);
      };
      childProcess.spawn = (...args) => {
        publish('started');
        return spawn(...args);
      };
    } else {
      let first = true;
      const pauseOnMutation = (path) => {
        if (!first || path !== lock) return;
        first = false;
        write(waiting, '');
        const deadline = Date.now() + 12000;
        const signal = new Int32Array(new SharedArrayBuffer(4));
        while (!fs.existsSync(resume)) {
          if (Date.now() > deadline) throw new Error('test did not resume stale lock recovery');
          Atomics.wait(signal, 0, 0, 20);
        }
      };
      fs.unlinkSync = (path, ...args) => { pauseOnMutation(path); return remove(path, ...args); };
      fs.writeFileSync = (path, ...args) => { pauseOnMutation(path); return write(path, ...args); };
    }
    syncBuiltinESMExports();
  `);
  const command = join(f.root, 'held.cjs');
  writeFileSync(command, `
    const fs = require('node:fs');
    const [started, release] = process.argv.slice(2);
    fs.writeFileSync(started, '');
    const timer = setInterval(() => {
      if (fs.existsSync(release)) clearInterval(timer);
    }, 20);
    setTimeout(() => process.exit(0), 15000).unref();
  `);
  const wrappers = [];
  function start(urgent) {
    const started = join(f.root, urgent ? 'urgent-started' : 'first-started');
    const child = spawn(process.execPath, ['--import', pathToFileURL(preload).href, f.entry, 'run', '--',
      'node', command, started, release], {
      cwd: f.root, env: { ...f.env, SF_LOCK_URGENT: urgent ? '1' : '0', SF_LOCK_MAX_HOLD_MIN: '0' },
      stdio: 'ignore', windowsHide: true,
    });
    const wrapper = { child, started, done: waitForChild(child) };
    wrappers.push(wrapper);
    return wrapper;
  }
  try {
    const first = start(false);
    await waitForFixture(() => existsSync(waiting), 'first waiter at stale lock mutation');
    const urgent = start(true);
    await waitForFixture(() => existsSync(contenderState), 'urgent waiter to attempt acquisition');
    assert.equal(readFileSync(contenderState, 'utf8'), 'queued', 'urgent waiter must not steal the lock during recovery');
    writeFileSync(resume, '');
    await waitForFixture(() => existsSync(first.started), 'first claimant to start');
    assert.equal(JSON.parse(readFileSync(f.lock, 'utf8')).pid, first.child.pid);
    assert.equal(existsSync(urgent.started), false);
    writeFileSync(release, '');
    assert.equal((await first.done).code, 0);
    assert.equal((await urgent.done).code, 0);
    assert.equal(existsSync(urgent.started), true);
    assert.equal(existsSync(f.lock), false);
  } finally {
    writeFileSync(resume, '');
    writeFileSync(release, '');
    await Promise.allSettled(wrappers.map((wrapper) => wrapper.done));
  }
});

for (const mode of ['timeout', 'cancel']) {
  test(`Windows game lock keeps ownership through ${mode} of a child tree`, { skip: process.platform !== 'win32' }, async (t) => {
    const f = lockFixture(t);
    const started = join(f.root, 'tree-started.json');
    const release = join(f.root, 'release-tree');
    const childScript = join(f.root, 'tree.cjs');
    writeFileSync(childScript, `
      const { spawn } = require('node:child_process');
      const { existsSync, renameSync, writeFileSync } = require('node:fs');
      const release = ${JSON.stringify(release)};
      const watchRelease = "setInterval(() => { if (require('node:fs').existsSync(process.argv[1])) process.exit(0); }, 20)";
      const descendant = spawn(process.execPath, ['-e', watchRelease + '; setTimeout(() => process.exit(0), 15000)', release], {
        detached: true, stdio: 'ignore', windowsHide: true,
      });
      descendant.unref();
      descendant.once('spawn', () => {
        const started = ${JSON.stringify(started)};
        writeFileSync(started + '.tmp', JSON.stringify([process.pid, descendant.pid]));
        renameSync(started + '.tmp', started);
      });
      setInterval(() => { if (existsSync(release)) process.exit(0); }, 20);
      setTimeout(() => process.exit(0), 15000);
    `);
    const preload = join(f.root, 'interrupt.mjs');
    writeFileSync(preload, `
      import { existsSync } from 'node:fs';
      const [mode, started] = ${JSON.stringify([mode, started])};
      if (mode !== 'timeout') {
        const watch = setInterval(() => {
          if (!existsSync(started)) return;
          clearInterval(watch);
          process.emit('SIGINT');
        }, 20);
        watch.unref();
      }
    `);
    const outsider = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 12000)'], {
      detached: true, stdio: 'ignore', windowsHide: true,
    });
    const outsiderDone = waitForChild(outsider);
    const wrapper = spawn(process.execPath, ['--import', pathToFileURL(preload).href, f.entry, 'run', '--', 'node', childScript], {
      cwd: f.root, env: { ...f.env, SF_LOCK_MAX_HOLD_MIN: mode === 'timeout' ? '0.08' : '0' },
      stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true,
    });
    let stderr = '';
    wrapper.stderr.setEncoding('utf8').on('data', (text) => { stderr += text; });
    const done = waitForChild(wrapper);
    let pids = [];
    try {
      await waitForFixture(() => existsSync(started) || wrapper.exitCode !== null, 'command tree startup');
      assert.equal(existsSync(started), true, stderr);
      pids = JSON.parse(readFileSync(started, 'utf8'));
      await waitForFixture(() => childHasExited(wrapper), `${mode} cleanup`);
      assert.equal((await done).code, mode === 'timeout' ? 124 : 1, stderr);
      assert.deepEqual(pids.filter(processIsAlive), [], 'the wrapper must wait for the whole tree to exit');
      assert.equal(processIsAlive(outsider.pid), true, 'cleanup must leave unrelated processes running');
      assert.equal(existsSync(f.lock), false);
    } finally {
      writeFileSync(release, '');
      if (wrapper.exitCode === null && !wrapper.killed) wrapper.kill();
      if (outsider.exitCode === null && !outsider.killed) outsider.kill();
      await Promise.allSettled([done, outsiderDone]);
      await waitForFixture(() => !pids.some(processIsAlive), 'fixture tree to exit');
    }
  });
}

test('a nested lock fails promptly and an independent contender remains queued until the outer command exits', async (t) => {
  const f = lockFixture(t);
  const nestedReport = join(f.root, 'nested.json');
  const outerRelease = join(f.root, 'release-outer');
  const contenderStarted = join(f.root, 'contender-started');
  const childScript = join(f.root, 'outer.cjs');
  writeFileSync(childScript, `
    const { spawnSync } = require('node:child_process');
    const { existsSync, readFileSync, writeFileSync } = require('node:fs');
    const [entry, report, lock, release] = process.argv.slice(2);
    const nested = spawnSync(process.execPath, [entry, 'run', '--', process.execPath, '-e', 'process.exit(0)'],
      { encoding: 'utf8', timeout: 2500, windowsHide: true });
    writeFileSync(report, JSON.stringify({ code: nested.status, stderr: nested.stderr,
      timedOut: nested.error?.code === 'ETIMEDOUT', owner: JSON.parse(readFileSync(lock, 'utf8')).pid }));
    const timer = setInterval(() => { if (existsSync(release)) { clearInterval(timer); process.exit(0); } }, 20);
  `);
  const outer = f.run(process.execPath, childScript, f.entry, nestedReport, f.lock, outerRelease);
  const outerDone = waitForChild(outer);
  let contender;
  let contenderDone;
  try {
    await waitForFixture(() => existsSync(nestedReport), 'nested lock result');
    const nested = JSON.parse(readFileSync(nestedReport, 'utf8'));
    assert.notEqual(nested.code, 0);
    assert.equal(nested.timedOut, false, 'the nested request is rejected without waiting for its parent');
    assert.match(nested.stderr, /nested.*game.lock|game.lock.*nested/i);
    assert.equal(nested.owner, outer.pid, 'the inner request did not remove or replace its owner');
    assert.equal(JSON.parse(readFileSync(f.lock, 'utf8')).pid, outer.pid);

    contender = f.run(process.execPath, '-e', `require('node:fs').writeFileSync(process.argv[1], 'started')`, contenderStarted);
    contenderDone = waitForChild(contender);
    await waitForFixture(() => existsSync(f.queue) && readdirSync(f.queue).some(name => name.endsWith(`-${contender.pid}.json`)),
      'independent contender ticket');
    assert.equal(existsSync(contenderStarted), false, 'independent work cannot overlap the outer command');
    assert.equal(JSON.parse(readFileSync(f.lock, 'utf8')).pid, outer.pid);
    writeFileSync(outerRelease, 'go');
    assert.equal((await outerDone).code, 0);
    assert.equal((await contenderDone).code, 0);
    assert.equal(existsSync(contenderStarted), true);
    assert.equal(existsSync(f.lock), false);
  } finally {
    if (!existsSync(outerRelease)) writeFileSync(outerRelease, 'go');
    if (outer.exitCode === null && !outer.killed) outer.kill();
    if (contender && contender.exitCode === null && !contender.killed) contender.kill();
    await Promise.allSettled([outerDone, contenderDone].filter(Boolean));
  }
});

test('the legacy nested npm gate command runs under its existing lock and forwards arguments', async (t) => {
  const f = lockFixture(t);
  const gateStarted = join(f.root, 'gate-started.json');
  const gateRelease = join(f.root, 'release-gate');
  writeFileSync(join(f.root, 'package.json'), JSON.stringify({ scripts: {
    gate: 'node scripts/fleet/game-lock.mjs run -- node scripts/fleet/gate.mjs',
  } }));
  writeFileSync(join(f.scripts, 'gate.mjs'), `
    import { existsSync, readFileSync, writeFileSync } from 'node:fs';
    const [marker, lock, release] = ${JSON.stringify([gateStarted, f.lock, gateRelease])};
    writeFileSync(marker, JSON.stringify({ args: process.argv.slice(2), owner: JSON.parse(readFileSync(lock, 'utf8')).pid }));
    const timer = setInterval(() => { if (existsSync(release)) { clearInterval(timer); process.exit(0); } }, 20);
  `);
  const outer = f.run('npm', 'run', 'gate', '--', '--quick');
  const done = waitForChild(outer);
  try {
    await waitForFixture(() => existsSync(gateStarted), 'gate under outer lock');
    const started = JSON.parse(readFileSync(gateStarted, 'utf8'));
    assert.deepEqual(started.args, ['--quick']);
    assert.equal(started.owner, outer.pid);
    assert.equal(JSON.parse(readFileSync(f.lock, 'utf8')).pid, outer.pid);
    writeFileSync(gateRelease, 'go');
    assert.equal((await done).code, 0);
    assert.equal(existsSync(f.lock), false);
  } finally {
    if (!existsSync(gateRelease)) writeFileSync(gateRelease, 'go');
    if (outer.exitCode === null && !outer.killed) outer.kill();
    await Promise.allSettled([done]);
  }
});

test('npm gate lifecycle hooks are not bypassed by the nested-lock shortcut', async (t) => {
  const f = lockFixture(t);
  const hook = join(f.root, 'hook-ran');
  const gate = join(f.root, 'gate-ran');
  f.env.npm_config_ignore_scripts = 'false';
  writeFileSync(join(f.root, 'package.json'), JSON.stringify({ scripts: {
    pregate: 'node pregate.cjs',
    gate: 'node scripts/fleet/game-lock.mjs run -- node scripts/fleet/gate.mjs',
  } }));
  writeFileSync(join(f.root, 'pregate.cjs'), `require('node:fs').writeFileSync(${JSON.stringify(hook)}, 'yes');`);
  writeFileSync(join(f.scripts, 'gate.mjs'), `import { writeFileSync } from 'node:fs'; writeFileSync(${JSON.stringify(gate)}, 'yes');`);
  const outer = f.run('npm', 'run', 'gate');
  try {
    const result = await waitForChild(outer);
    assert.notEqual(result.code, 0, 'a nested gate with hooks is rejected, not silently bypassed');
    assert.equal(existsSync(hook), true, 'npm ran its declared lifecycle hook');
    assert.equal(existsSync(gate), false, 'the nested gate body never ran without its own lock');
    assert.equal(existsSync(f.lock), false);
  } finally {
    if (outer.exitCode === null && !outer.killed) outer.kill();
  }
});

function landingFixture(t) {
  const root = tempRoot(t);
  const { scripts } = copyGameLock(root);
  const write = (path, bytes) => writeFileSync(join(root, path), bytes);
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=Gate Test', '-c', 'user.email=gate@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', '-c', 'core.hooksPath=hooks', ...args,
  ], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  git('init', '--quiet', '--template=');
  for (const dir of ['test', 'build', 'electron', 'src', 'styles', 'design/program/engine/replays', 'vendor/rapier3d-compat',
    'assets/wreck-court', 'assets/cooked', 'assets/ships/render-packages', 'assets/ships/release/render-packages/ship',
    'assets/ships/release/render-packages/_shared/images', 'assets/ui/generated/title', 'assets/ui/brand',
    'assets/background/env', 'assets/ships/parts', 'tools/blender/forge/pickups',
    'docs', 'scripts/engine']) mkdirSync(join(root, dir), { recursive: true });
  for (const file of ['scripts/fleet/gate.mjs', 'scripts/release-candidate.mjs', 'scripts/lib/landingDeletes.mjs',
    'scripts/lib/playerJourney.mjs', 'scripts/test-kit/ownerCases.mjs', 'scripts/engine/replayFingerprint.mjs']) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    copyFileSync(new URL('../' + file, import.meta.url), join(root, file));
  }
  // Exercise the real byte verifier and release lock without copying their asset graph.
  for (const file of ['scripts/lib/releasePackaging.mjs', 'scripts/deploy-web.mjs']) {
    write(file, `export * from ${JSON.stringify(new URL('../' + file, import.meta.url).href)};`);
  }
  const gate = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).scripts.gate;
  write('package.json', JSON.stringify({ scripts: { gate } }));
  write('package-lock.json', '{}');
  write('electron/main.cjs', '// committed launcher');
  write('src/revision', 'committed');
  write('src/game.js', 'version one');
  for (const path of ['styles/kit.css', 'index.html', 'design/program/engine/fixture', 'vendor/fflate.module.js',
    'vendor/rapier3d-compat/rapier.mjs', 'assets/wreck-court/variants.json', 'assets/large.bin',
    'docs/MODULE_MAP.md', 'docs/EVENT_ROUTING.md', 'docs/SYSTEM_REGISTRY.md', 'SAVE_SCHEMA.md',
    'assets/cooked/level.json', 'assets/ships/render-packages/pilots.json', 'assets/ships/render-packages/flight-static-v3.json',
    'assets/ships/release/release_manifest.json', 'assets/ships/release/render-packages/ship/render.glb',
    'assets/ships/release/render-packages/_shared/images/hull.ktx2',
    'assets/ui/generated/title/hangar-x3.webp', 'assets/ui/brand/punk-mark.webp',
    'assets/ships/release/render-packages/ship/render-package.json', 'server.js', 'vercel.json', 'unrelated',
    'assets/background/foundry-props.bin',
    'assets/background/foundry-light-bake.bin', 'assets/background/foundry-light-bake.json',
    'assets/background/env/deep_space_2k.hdr', 'assets/background/env/deep_space_2k.f16.bin',
    'assets/background/env/deep_space_2k.cube.bin', 'assets/background/env/deep_space_2k.cube.json',
    'assets/background/env/deep_space_2k.f16.json', 'assets/ships/parts/parts_manifest.json',
    'tools/blender/forge/pickups/pickup_kit.py', 'tools/blender/forge/forge.py']) write(path, 'fixture');
  write('scripts/fresh.mjs', `
    import { readFileSync } from 'node:fs';
    if (process.argv[2] !== '--check' || readFileSync('docs/MODULE_MAP.md', 'utf8') !== 'fixture') process.exit(11);
    const delayMs = Number(process.env.GATE_FIXTURE_PRODUCTS_DELAY_MS || 0);
    if (delayMs > 0) await new Promise(resolveDelay => setTimeout(resolveDelay, delayMs));
    readFileSync('assets/ships/release/render-packages/ship/render-package.json');
    readFileSync('assets/ships/release/render-packages/ship/render.glb');
    readFileSync('assets/ships/release/render-packages/_shared/images/hull.ktx2');
    readFileSync('assets/ui/generated/title/hangar-x3.webp');
    readFileSync('assets/ui/brand/punk-mark.webp');
    readFileSync('assets/background/foundry-props.bin');
    readFileSync('assets/background/env/deep_space_2k.cube.bin');
    readFileSync('assets/background/env/deep_space_2k.cube.json');
    console.log('[fresh] fixture OK');
  `);
  write('scripts/engine/check-arch.mjs', "if (!process.argv[2].startsWith('--export-commit=')) process.exit(12);");
  write('scripts/check-src-reachability.mjs', "if (!process.argv[2].startsWith('--commit=')) process.exit(13);");
  // Record the process itself, even if a future lock wrapper never invokes the probe.
  const lock = 'scripts/fleet/game-lock.mjs';
  write(lock, readFileSync(join(root, lock), 'utf8') + `
    import { writeFileSync as markLock } from 'node:fs';
    markLock(process.env.FIXTURE_ROOT + '/lock-spawned', 'yes');
  `);
  write('test/47a.telemetry.save-v27.expected.json', JSON.stringify({
    seed: 47, sourceInputTape: 'test/47a.inputs.json', sourceScenarioContract: 'src/data/scenarios/47a.scenario.json',
    acceptanceCriteria: { authoritativeHash: 'c'.repeat(64), authoritativeHashByReloadAt: { 600: 'd'.repeat(64) } },
  }));
  // sim-47a owns adv-47a; the lockset stage judges the manifest ids it does
  // not own, whole. With no sf-sim entry or expected files the fixture
  // fingerprint stays incomplete, so the lockset always runs the stub instead
  // of reusing a record. The lock golden pins the main hash sim-47a compares
  // independently of the envelope's reload hash.
  write('design/program/engine/replays/manifest.json', JSON.stringify({
    schema: 'spaceface.behaviourLock.manifest.v1', replays: [
      { id: 'adv-47a', kind: 'sf-sim-47a', seed: 47, ticks: 720, reloadAt: 600,
        inputs: 'test/47a.inputs.json', golden: 'test/47a.telemetry.save-v27.expected.json' },
      { id: 'fixture-other' },
    ],
  }));
  write('design/program/engine/replays/adv-47a.expected.json', JSON.stringify({
    schema: 'spaceface.behaviourLock.expected.v3', id: 'adv-47a', final: { sha256: 'a'.repeat(64) },
  }));
  const files = [
    'save-mid-flight-read-only', 'drill-charge-save', 'run-reset-production-coverage',
    'input-ring', 'tether-presented-pointer-worker', 'worker-pause-input-lifecycle',
    'frame-clock-traces', 'hud-marker-canvas', 'opening-waypoint-ownership', 'behaviour-lock-floors',
    'sim-worker-graph-no-bare-imports', 'retail-frame-recorder', 'ui-css-sidecars',
    'reference-append-only-safety', 'replay-fingerprint',
  ];
  for (const file of files) write('test/' + file + '.test.mjs', `
    import test from 'node:test';
    import assert from 'node:assert/strict';
    import { readFileSync, existsSync } from 'node:fs';
    test('${file}', () => {
      assert.equal(readFileSync('src/revision', 'utf8'), 'committed');
      assert.equal(existsSync('unrelated'), false);
      assert.equal(existsSync('assets/large.bin'), process.env.FIXTURE_DEPTH === 'release');
      assert.equal(existsSync('assets/wreck-court/variants.json'), true);
      assert.equal(existsSync('build/web'), false);
      assert.equal(process.env.SPACEFACE_GAME_LOCK_OWNER, undefined);
    });
  `);
  // The landing cases stage runs focused owner cases selected by changed paths.
  // This fixture only needs executable headless placeholders for them.
  for (const item of OWNER_CASES) {
    if (!item.path || !item.focus || existsSync(join(root, item.path))) continue;
    write(item.path, `import test from 'node:test';\ntest(${JSON.stringify(item.id + ' fixture stub')}, () => {});\n`);
  }
  // Replay ownership is the behaviour-lock command (GATE-8): the gate runs
  // this stub as `check --only=<ids> --json` (sim-47a: adv-47a alone; lockset:
  // every other manifest id) and judges the summary document whole. Modes
  // keep the old quick-stub contract: fail exits 17, drift answers both
  // wrong hashes, reload-drift answers only the reload hash wrong, move
  // commits during the --only run.
  write('scripts/engine/behaviour-lock.mjs', `
    import { execFileSync } from 'node:child_process';
    import { readFileSync } from 'node:fs';
    import assert from 'node:assert/strict';
    assert.equal(readFileSync('src/revision', 'utf8'), 'committed');
    assert.equal(process.env.SPACEFACE_GAME_LOCK_OWNER, undefined);
    const mode = process.env.GATE_FIXTURE;
    if (mode === 'fail') process.exit(17);
    const onlyArg = process.argv.find((arg) => arg.startsWith('--only='));
    assert.ok(process.argv.includes('--jobs=1'));
    if (mode === 'move' && onlyArg === '--only=adv-47a') execFileSync('git', ['-c', 'user.name=Gate Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=hooks', 'commit', '--quiet', '--allow-empty', '-m', 'Concurrent commit'],
      { cwd: process.env.FIXTURE_ROOT });
    let ids = ['adv-47a'];
    try {
      ids = JSON.parse(readFileSync('design/program/engine/replays/manifest.json', 'utf8')).replays.map((spec) => spec.id);
    } catch { /* fall back to the known fixture id */ }
    if (onlyArg) ids = onlyArg.slice('--only='.length).split(',').map((id) => id.trim()).filter(Boolean);
    const mainSha256 = (mode === 'drift' ? 'b' : 'a').repeat(64);
    const reloadSha256 = (mode === 'drift' || mode === 'reload-drift' ? 'b' : 'd').repeat(64);
    console.log(JSON.stringify({
      schema: 'spaceface.behaviourLock.summary.v1', mode: 'check', ok: true, failures: 0, warnings: 0,
      replays: ids.map((id) => ({ id, ok: true, line: 'PASS ' + id, sha256: mainSha256, mainSha256, reloadSha256 })),
    }));
  `);
  write('scripts/build-bundle.mjs', `
    import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
    import { digestTree, RELEASE_BUILD_RECEIPT, RELEASE_RECEIPT_FILE } from './lib/releasePackaging.mjs';
    if (process.env.SPACEFACE_GAME_LOCK_OWNER || process.env.GATE_FIXTURE === 'reuse') process.exit(19);
    mkdirSync('build/web', { recursive: true });
    writeFileSync('build/web/index.html', readFileSync('src/revision'));
    writeFileSync('build/web/game.js', readFileSync('src/game.js'));
    const { digest } = await digestTree('build/web');
    writeFileSync('build/web/' + RELEASE_RECEIPT_FILE, JSON.stringify({ schema: RELEASE_BUILD_RECEIPT, output: { digest } }));
  `);
  for (const file of ['check-asset-reachability', 'report-web-bundle-reachability']) {
    write('scripts/' + file + '.mjs', `
      import { readFileSync } from 'node:fs';
      if (readFileSync('build/web/index.html', 'utf8') !== 'committed') process.exit(1);
    `);
  }
  write('scripts/probe-player-build.mjs', `
    import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
    import { join } from 'node:path';
    import assert from 'node:assert/strict';
    import { inheritedOwnerHoldsLock, GAME_LOCK_PATH } from './lib/gameLockOwnership.mjs';
    import { PLAYER_JOURNEY_ROWS } from './lib/playerJourney.mjs';
    assert.ok(inheritedOwnerHoldsLock());
    assert.equal(process.env.SPACEFACE_EVIDENCE_HARDWARE_GPU, '1');
    assert.ok(process.argv.includes('--chromium-hardware'));
    assert.equal(GAME_LOCK_PATH, join(process.env.FIXTURE_ROOT, '.devshots', 'fleet', 'game.lock'));
    const webRoot = process.argv[2].slice('--root='.length);
    assert.equal(readFileSync(join(webRoot, 'index.html'), 'utf8'), 'committed');
    const dir = join('.devshots/play-route', process.argv[3].slice('--label='.length));
    mkdirSync(dir, { recursive: true });
    const rows = [...PLAYER_JOURNEY_ROWS];
    if (process.env.GATE_FIXTURE === 'partial') rows.pop();
    writeFileSync(join(dir, 'report.json'), JSON.stringify({
      ok: true, scope: 'player-route', webRoot, sourceRoot: false, chromiumHardware: true, chromiumSoftware: false,
      results: rows.map(name => ({ name, pass: true })),
    }));
  `);
  git('add', '--', 'scripts', 'test', 'electron', 'package.json', 'package-lock.json', 'src', 'styles',
    'index.html', 'design', 'docs', 'SAVE_SCHEMA.md', 'vendor', 'assets', 'tools', 'server.js', 'vercel.json', 'unrelated');
  git('commit', '--quiet', '-m', 'Landing fixture');
  const commit = git('rev-parse', 'HEAD');
  write('build/player-release.json', 'keep Play pinned');
  write('src/revision', 'dirty');
  write('scripts/release-candidate.mjs', 'throw Error("dirty export helper")');
  write('scripts/build-bundle.mjs', 'throw Error("dirty build")');
  write('scripts/probe-player-build.mjs', 'throw Error("dirty probe")');
  write('scripts/lib/releasePackaging.mjs', 'throw Error("dirty packaging")');
  write('test/47a.telemetry.save-v27.expected.json', '{}');
  write('test/input-ring.test.mjs', 'throw Error("dirty test")');
  const out = join(root, '.devshots', 'fleet');
  const receipt = id => join(out, 'gate', 'green', id + '.json');
  function run(mode, expected = 1, depth = 'landing', extra = [], extraEnv = {}) {
    const env = { ...process.env, GATE_FIXTURE: mode, FIXTURE_ROOT: root, SPACEFACE_OWNER_PLAY_WAIT_MAX_MIN: '0',
      FIXTURE_DEPTH: depth, CI: String(mode === 'ci'), ...extraEnv };
    delete env.npm_execpath;
    delete env.SPACEFACE_GAME_LOCK_OWNER;
    delete env.NODE_TEST_CONTEXT;
    const options = [...(depth === 'release' ? ['--release'] : []), ...extra];
    const npmArgs = ['run', 'gate', ...(options.length ? ['--', ...options] : [])];
    const npm = process.platform === 'win32' ? ['cmd.exe', ['/d', '/c', 'npm', ...npmArgs]] : ['npm', npmArgs];
    const entry = join(scripts, 'gate.mjs');
    const direct = mode === 'overrun'
      ? ['--input-type=module', '-e', `import { runGate } from './scripts/fleet/gate.mjs';
        process.exitCode = await runGate({ limits: { contracts: 1 } });`]
      : [entry, ...options];
    const [command, args] = mode === 'clean' ? npm : [process.execPath, direct];
    const child = spawnSync(command, args, {
      env, cwd: root, encoding: 'utf8', timeout: 60_000, windowsHide: true,
    });
    assert.equal(readFileSync(join(root, 'build/player-release.json'), 'utf8'), 'keep Play pinned');
    assert.equal(child.status, expected, child.error?.message || child.stdout + child.stderr);
    const summary = readFileSync(join(out, 'gate-last.txt'), 'utf8');
    assert.match(summary, expected === 0 ? /GATE PASS/ : /GATE FAIL/);
    return summary;
  }
  return { run, commit, git, write, receipt, root };
}

test('landing checks the committed headless export without building or spawning game-lock', t => {
  const f = landingFixture(t);
  f.run('clean', 0);
  const result = JSON.parse(readFileSync(f.receipt(f.commit)));
  assert.equal(result.commit, f.commit);
  assert.equal(result.parent, null);
  assert.equal(result.base, null);
  assert.equal(result.steps.find(step => step.name === 'sim-47a').sha256, 'a'.repeat(64));
  assert.equal(result.steps.find(step => step.name === 'sim-47a').mainSha256, 'a'.repeat(64));
  assert.equal(result.steps.find(step => step.name === 'sim-47a').reloadSha256, 'd'.repeat(64));
  assert.equal(result.depth, 'landing');
  assert.deepEqual(result.required, ['resolve', 'products', 'contracts', 'cases', 'sim-47a', 'lockset', 'deletes']);
  assert.equal(result.steps.find(step => step.name === 'lockset').outcome, 'passed');
  assert.equal(result.steps.find(step => step.name === 'lockset').reused, false,
    'the fixture fingerprint is incomplete, so the lockset runs instead of reusing a record');
  assert.equal(result.steps.find(step => step.name === 'lockset').replays, 1,
    'the lockset judges only the replay sim-47a does not own (fixture-other), never adv-47a twice');
  assert.ok(!existsSync(join(f.root, 'lock-spawned')));
  assert.ok(!existsSync(join(f.root, 'build/gate-cache')));
  assert.equal(result.releaseDigest, undefined);
  assert.match(result.gateDigest, /^[a-f0-9]{64}$/);
  assert.match(result.lockDigest, /^[a-f0-9]{64}$/);
  assert.equal(result.host.node, process.version);

  f.write('electron/main.cjs', '// new launcher');
  f.git('commit', '--quiet', '-m', 'Update launcher', '--', 'electron/main.cjs');
  f.run('next', 0);
  const next = JSON.parse(readFileSync(f.receipt(f.git('rev-parse', 'HEAD'))));
  assert.equal(next.parent, f.commit);
  assert.equal(next.base, f.commit);
  assert.equal(next.steps[0].paths, 1);
  assert.notEqual(next.gateDigest, result.gateDigest);

  f.write('docs/MODULE_MAP.md', 'stale');
  f.git('commit', '--quiet', '-m', 'Stale module map', '--', 'docs/MODULE_MAP.md');
  assert.match(f.run('stale'), /FAIL products: Generated products: .*exited with 11/);
  assert.ok(!existsSync(f.receipt(f.git('rev-parse', 'HEAD'))));
});

test('a green from the empty products slot still bounds the whole first batch', t => {
  const f = landingFixture(t);
  const path = 'scripts/fleet/gate.mjs';
  const gate = f.git('show', f.commit + ':' + path) + '\n';
  f.write(path, gate.replace('check: checkSource', 'check: null'));
  f.git('commit', '--quiet', '-m', 'Earlier gate', '--', path);
  const earlier = f.git('rev-parse', 'HEAD');
  f.run('before', 0);
  f.git('commit', '--quiet', '--allow-empty', '-m', 'First batch member');
  f.write(path, gate);
  f.git('commit', '--quiet', '-m', 'Enable products', '--', path);
  f.run('after', 0);
  const current = f.git('rev-parse', 'HEAD');
  const { checksum, ...record } = JSON.parse(readFileSync(f.receipt(current)));
  assert.equal(record.steps.find(step => step.name === 'deletes').range, earlier + '..' + current);
  // A previous receipt is judged by its own stages (GATE-3G), so a tamper that drops
  // an always-present stage must fail even when the checksum is recomputed.
  record.required = record.required.filter(name => name !== 'deletes');
  record.steps = record.steps.filter(step => step.name !== 'deletes');
  record.checksum = createHash('sha256').update(JSON.stringify(record)).digest('hex');
  writeFileSync(f.receipt(current), JSON.stringify(record));
  f.git('commit', '--quiet', '--allow-empty', '-m', 'Next batch');
  assert.match(f.run('incomplete'), /FAIL resolve: Incomplete gate result/);
});

test('a candidate that fills an empty stage slot resolves against an older green receipt that lacks it (GATE-3G)', t => {
  const f = landingFixture(t);
  // The lockset stage is filled now (GATE-9), so the older gate is rebuilt by
  // emptying its slot again; judgement still comes from the older receipt.
  const gatePath = 'scripts/fleet/gate.mjs';
  const source = readFileSync(join(f.root, gatePath), 'utf8');
  const emptied = source.replace('check: lockset', 'check: null');
  assert.notEqual(emptied, source, 'the fixture gate carries the filled lockset stage to empty');
  f.write(gatePath, emptied);
  f.git('commit', '--quiet', '-m', 'Earlier gate without lockset', '--', gatePath);
  const earlier = f.git('rev-parse', 'HEAD');
  f.run('before', 0);
  const before = JSON.parse(readFileSync(f.receipt(earlier)));
  assert.ok(!before.required.includes('lockset'), 'the earlier gate wrote a receipt without lockset');
  f.write(gatePath, source);
  f.git('commit', '--quiet', '-m', 'Fill the lockset stage', '--', gatePath);
  const summary = f.run('filled', 0);
  assert.match(summary, /GATE PASS/);
  const next = JSON.parse(readFileSync(f.receipt(f.git('rev-parse', 'HEAD'))));
  assert.equal(next.base, earlier, 'the older receipt without lockset is still a valid green base');
  assert.ok(next.required.includes('lockset'));
  assert.equal(next.steps.find(step => step.name === 'lockset').outcome, 'passed');
});

test('a products step that exceeds its own deadline fails naming that step; precheck says the machine was busy, never --tighten (GATE-3G)', t => {
  assert.equal(fixFor({ 2: 'Generated products: exceeded the available time limit (see x)' }),
    'the machine was busy: rerun precheck');
  assert.equal(fixFor({ 2: 'products exceeded its time limit (see x)' },
    'check-arch FAIL [largeFiles] src/x.js: count 10 exceeds ratchet 9'), 'the machine was busy: rerun precheck');
  assert.match(fixFor({ 2: 'Architecture: node exited with 1 (see x)' },
    'check-arch FAIL [largeFiles] src/x.js: count 10 exceeds ratchet 9'), /--tighten/);
  assert.doesNotMatch(fixFor({ 2: 'Architecture: node exited with 1 (see x)' },
    'check-arch: scripts/engine/ratchets.json missing'), /--tighten/);
  const f = landingFixture(t);
  copyFileSync(new URL('../scripts/fleet/precheck.mjs', import.meta.url),
    join(f.root, 'scripts/fleet/precheck.mjs'));
  const gatePath = 'scripts/fleet/gate.mjs';
  const source = readFileSync(join(f.root, gatePath), 'utf8');
  const anchor = 'generated: 150_000';
  assert.ok(source.includes(anchor), 'fixture gate carries the generated products deadline');
  f.write(gatePath, source.replace(anchor, 'generated: 250'));
  f.git('commit', '--quiet', '-m', 'Short generated products deadline', '--', gatePath);
  const slow = { GATE_FIXTURE_PRODUCTS_DELAY_MS: '1000' };
  const summary = f.run('slow', 1, 'landing', [], slow);
  assert.match(summary, /FAIL products: Generated products: exceeded the available time limit/);
  assert.ok(!existsSync(f.receipt(f.git('rev-parse', 'HEAD'))));
  const pre = spawnSync(process.execPath,
    [join(f.root, 'scripts/fleet/precheck.mjs'), '--commit=HEAD'],
    { cwd: f.root, env: { ...process.env, ...slow }, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  assert.notEqual(pre.status, 0, pre.stdout + pre.stderr);
  assert.match(pre.stdout, /\[precheck\] FAIL/);
  assert.match(pre.stdout, /Fix: the machine was busy: rerun precheck/);
  assert.doesNotMatch(pre.stdout, /--tighten/);
});

test('check-arch --export-commit reads file contents from the commit, not a dirty file in the tree (GATE-3G)', async (t) => {
  const root = tempRoot(t);
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=Gate Test', '-c', 'user.email=gate@example.invalid',
    '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args,
  ], { cwd: root, encoding: 'utf8', windowsHide: true }).trim();
  git('init', '--quiet', '--template=');
  mkdirSync(join(root, 'src'), { recursive: true });
  const lines = n => Array.from({ length: n }, (_, i) => `// line ${i + 1}`).join('\n') + '\n';
  writeFileSync(join(root, 'src', 'big.js'), lines(4000));
  git('add', '--', 'src/big.js');
  git('commit', '--quiet', '-m', 'Committed giant');
  const commit = git('rev-parse', 'HEAD');
  writeFileSync(join(root, 'src', 'big.js'), lines(4700));
  const { collectCurrent, evaluateRatchets } = await import('../scripts/engine/check-arch.mjs');
  const ratchet = { rows: { largeFiles: { kind: 'count', counts: { 'src/big.js': 4000 } } } };
  const current = collectCurrent(ratchet, { root, commit, exportFiles: new Set(['src/big.js']) });
  assert.deepEqual(current.rows.largeFiles.counts, { 'src/big.js': 4000 },
    'the committed bytes are measured, never the 4700-line dirty file on disk');
  assert.equal(evaluateRatchets(current, ratchet).ok, true);
});

test('release verifies the bytes, reuses a test-only commit and rebuilds after a src change', t => {
  const f = landingFixture(t);
  f.run('clean', 0, 'release');
  const read = () => JSON.parse(readFileSync(f.receipt(f.git('rev-parse', 'HEAD'))));
  const first = read();
  assert.equal(first.depth, 'release');
  assert.ok(existsSync(join(f.root, 'lock-spawned')));
  assert.match(first.releaseDigest, /^[a-f0-9]{64}$/);
  assert.ok(first.steps.every(step => step.commit === first.commit));
  f.write('test/fixture.txt', 'only a test changed');
  f.git('add', '--', 'test/fixture.txt');
  f.git('commit', '--quiet', '-m', 'Test only', '--', 'test/fixture.txt');
  assert.match(f.run('reuse', 0, 'release'), /verified cache/);
  const reused = read();
  assert.equal(reused.base, first.commit);
  assert.equal(reused.releaseDigest, first.releaseDigest);
  f.write('src/game.js', 'version two');
  f.git('commit', '--quiet', '-m', 'Game change', '--', 'src/game.js');
  f.run('next', 0, 'release');
  const next = read();
  assert.equal(next.steps.find(step => step.name === 'retail').reused, false);
  assert.notEqual(next.releaseDigest, first.releaseDigest);
  // A tampered cached byte is a cache miss, not a gate failure: the release
  // stage rebuilds from the same committed tree and passes with the same digest.
  f.write('build/gate-cache/web/index.html', 'unverified bytes');
  f.run('next', 0, 'release');
  const rebuilt = read();
  assert.equal(rebuilt.steps.find(step => step.name === 'retail').reused, false);
  assert.equal(rebuilt.releaseDigest, next.releaseDigest);
  assert.ok(existsSync(f.receipt(next.commit)), 'the rebuilt rerun is green');
  // A corrupted cached receipt (its checksum no longer matches) also rebuilds.
  const cached = JSON.parse(readFileSync(join(f.root, 'build/gate-cache/bundle.json'), 'utf8'));
  cached.releaseDigest = 'b'.repeat(64);
  writeFileSync(join(f.root, 'build/gate-cache/bundle.json'), JSON.stringify(cached));
  f.run('next', 0, 'release');
  assert.equal(read().steps.find(step => step.name === 'retail').reused, false);
  assert.equal(read().releaseDigest, next.releaseDigest);
  assert.match(f.run('reuse', 0, 'release'), /verified cache/, 'the rebuilt cache verifies');
  // .gitattributes is part of the cache key: git archive applies its eol rules
  // to the exported bytes, so an attribute-only change misses the cache.
  f.write('.gitattributes', '# cache key v1\n');
  f.git('add', '--', '.gitattributes');
  f.git('commit', '--quiet', '-m', 'Attributes one', '--', '.gitattributes');
  f.run('next', 0, 'release');
  assert.equal(read().steps.find(step => step.name === 'retail').reused, false);
  f.write('.gitattributes', '# cache key v2\n');
  f.git('commit', '--quiet', '-m', 'Attributes two', '--', '.gitattributes');
  f.run('next', 0, 'release');
  assert.equal(read().steps.find(step => step.name === 'retail').reused, false);
  assert.match(f.run('reuse', 0, 'release'), /verified cache/);
  assert.ok(existsSync(f.receipt(f.commit)), 'prior green ancestor survives');
});

test('a release receipt cannot omit landing checks even with a matching required list and checksum', t => {
  const f = landingFixture(t);
  f.run('clean', 0, 'release');
  const { checksum, ...record } = JSON.parse(readFileSync(f.receipt(f.commit)));
  record.steps = record.steps.slice(record.required.indexOf('retail'));
  record.required = record.steps.map(step => step.name);
  record.checksum = createHash('sha256').update(JSON.stringify(record)).digest('hex');
  writeFileSync(f.receipt(f.commit), JSON.stringify(record));
  f.git('commit', '--quiet', '--allow-empty', '-m', 'Next candidate');
  assert.match(f.run('base'), /FAIL resolve: Incomplete gate result/);
});

test('a stage overrun names the stage and cannot write a pass', t => {
  const f = landingFixture(t);
  assert.match(f.run('overrun'), /FAIL contracts: .*time limit/);
  assert.ok(!existsSync(f.receipt(f.commit)));
});

test('a working-tree gate.mjs with an extra stage cannot fail a candidate whose exported gate.mjs has no such stage (GATE-3D)', t => {
  const f = landingFixture(t);
  f.run('clean', 0);
  const before = JSON.parse(readFileSync(f.receipt(f.commit)));
  // Mid-edit working tree only (never committed): the launcher lists an 'extra' stage the
  // candidate's exported gate.mjs does not have. One definition per candidate: finalize
  // must judge by the exported module, so this run still passes with the same required list.
  const path = 'scripts/fleet/gate.mjs';
  const workingTree = readFileSync(join(f.root, path), 'utf8');
  const anchor = "check: deletesStage },";
  assert.ok(workingTree.includes(anchor), 'fixture gate.mjs carries the deletes stage anchor');
  f.write(path, workingTree.replace(anchor, `${anchor}\n  extra:            { depth: 'landing', ms: 1000, check: async () => ({}) },`));
  assert.match(f.run('dirtyextra', 0), /GATE PASS/);
  const after = JSON.parse(readFileSync(f.receipt(f.commit)));
  assert.deepEqual(after.required, before.required, 'the working-tree stage list did not change what the candidate had to pass');
  assert.ok(!after.steps.some(step => step.name === 'extra'), 'the extra working-tree stage never ran');
});

test('--until=products stops after products, writes no green receipt and keeps an earlier one (GATE-3E)', t => {
  const f = landingFixture(t);
  const summary = f.run('until', 0, 'landing', ['--until=products']);
  assert.match(summary, /PASS resolve/);
  assert.match(summary, /PASS products/);
  assert.doesNotMatch(summary, /PASS contracts|PASS sim-47a|PASS lockset|PASS deletes/);
  assert.match(summary, /GATE PASS .*--until=products/);
  assert.ok(!existsSync(f.receipt(f.commit)), 'a partial run is not a green landing receipt');
  // A full pass first, then a partial rerun: the partial run must not retire the receipt.
  f.run('clean', 0);
  const before = readFileSync(f.receipt(f.commit));
  f.run('until', 0, 'landing', ['--until=products']);
  assert.deepEqual(readFileSync(f.receipt(f.commit)), before);
  const bad = spawnSync(process.execPath, [join(f.root, 'scripts/fleet/gate.mjs'), '--until=nope'],
    { cwd: f.root, encoding: 'utf8', windowsHide: true });
  assert.equal(bad.status, 2, bad.stdout + bad.stderr);
  assert.match(bad.stderr, /Invalid --until stage/);
});

test('precheck is the gate up to products: passes clean, FAILs with a fix line on a stale product, never SKIPs (GATE-3E)', (t) => {
  const f = landingFixture(t);
  // The wrapper runs from the working tree in the fixture root; the gate it launches
  // bootstraps from HEAD's own committed gate.mjs and exports HEAD, exactly as live.
  copyFileSync(new URL('../scripts/fleet/precheck.mjs', import.meta.url),
    join(f.root, 'scripts/fleet/precheck.mjs'));
  const runPrecheck = () => spawnSync(process.execPath,
    [join(f.root, 'scripts/fleet/precheck.mjs'), '--commit=HEAD'],
    { cwd: f.root, encoding: 'utf8', windowsHide: true, timeout: 120_000 });
  const good = runPrecheck();
  assert.equal(good.status, 0, good.stdout + good.stderr);
  assert.match(good.stdout, /\[precheck\] PASS/);
  assert.match(good.stdout, /PASS products/);
  assert.match(good.stdout, /\[fresh\] fixture OK/, 'precheck prints product lines from its own run log');
  assert.doesNotMatch(good.stdout, /SKIP/, 'every product is checked in the export, none skipped');
  const runDirs = readdirSync(join(f.root, '.devshots/fleet/gate-runs'));
  assert.equal(runDirs.length, 1, 'the gate writes its logs into one per-run directory');
  const runDir = join(f.root, '.devshots/fleet/gate-runs', runDirs[0]);
  assert.match(runDirs[0], new RegExp(`^${f.commit.slice(0, 12)}-\\d+$`));
  assert.ok(existsSync(join(runDir, 'products.log')), 'products log lives in the run directory');
  const runRecord = JSON.parse(readFileSync(join(runDir, 'run.json'), 'utf8'));
  assert.equal(runRecord.commit, f.commit);
  assert.equal(runRecord.productsPassed, true);
  assert.equal(runRecord.verdict, 'PASS');
  assert.ok(!existsSync(join(f.root, '.devshots/fleet/gate-products.log')), 'the shared products log path is gone');
  assert.match(readFileSync(join(f.root, '.devshots/fleet/gate-last.txt'), 'utf8'),
    /run-dir: \.devshots\/fleet\/gate-runs\//);

  // A leftover shared log from some other run must never be read by precheck.
  f.write('.devshots/fleet/gate-products.log', '[fresh] OTHER-RUN-STALE\n');
  f.write('docs/MODULE_MAP.md', 'stale');
  f.git('commit', '--quiet', '-m', 'Stale product', '--', 'docs/MODULE_MAP.md');
  const stale = runPrecheck();
  assert.notEqual(stale.status, 0, 'a stale product at the commit fails the precheck');
  assert.match(stale.stdout, /FAIL products/);
  assert.match(stale.stdout, /Fix: .*generate/);
  assert.doesNotMatch(stale.stdout, /SKIP/);
  assert.doesNotMatch(stale.stdout, /OTHER-RUN-STALE/, 'precheck never reads the shared gate-products.log path');
});

test('two concurrent prechecks started 5 s apart at the same commit wait their turn and reuse the passing products verdict (GATE-3F)', async (t) => {
  const f = landingFixture(t);
  copyFileSync(new URL('../scripts/fleet/precheck.mjs', import.meta.url),
    join(f.root, 'scripts/fleet/precheck.mjs'));
  const env = { ...process.env, GATE_FIXTURE_PRODUCTS_DELAY_MS: '8000' };
  const children = [];
  t.after(() => {
    for (const child of children) {
      if (child.exitCode === null && !child.killed) child.kill();
    }
  });
  const startPrecheck = () => {
    const child = spawn(process.execPath,
      [join(f.root, 'scripts/fleet/precheck.mjs'), '--commit=HEAD'],
      { cwd: f.root, env, windowsHide: true });
    children.push(child);
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8').on('data', (chunk) => { stdout += chunk; });
    child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
    const done = new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('close', (code) => resolve({ code, stdout, stderr }));
    });
    return { child, done };
  };
  const startedAt = Date.now();
  const first = startPrecheck();
  const lockOwner = join(f.root, 'build', 'web.__build.lock', 'owner.json');
  await waitForFixture(() => existsSync(lockOwner), 'first precheck to hold the build lock');
  const remaining = Math.max(0, 5000 - (Date.now() - startedAt));
  await new Promise((resolveDelay) => setTimeout(resolveDelay, remaining));
  const second = startPrecheck();
  const [firstResult, secondResult] = await Promise.all([first.done, second.done]);
  assert.equal(firstResult.code, 0, firstResult.stdout + firstResult.stderr);
  assert.equal(secondResult.code, 0, secondResult.stdout + secondResult.stderr);
  assert.match(firstResult.stdout, /\[fresh\] fixture OK/);
  assert.match(secondResult.stdout, /waiting for gate run pid \d+/);
  assert.match(secondResult.stdout, /reusing passing products verdict from gate run/);
  assert.match(secondResult.stdout, /PASS products/);
  assert.match(secondResult.stdout, /\[fresh\] fixture OK/);
  assert.match(secondResult.stdout, /\[precheck\] PASS/);
  assert.doesNotMatch(secondResult.stdout, /SKIP|FAIL/);
  const runDirs = readdirSync(join(f.root, '.devshots/fleet/gate-runs'));
  assert.equal(runDirs.length, 1, 'the second precheck reused the first run instead of exporting again');
  assert.equal(existsSync(join(f.root, '.devshots/fleet/gate-products.log')), false);
});

test('CI=true writes an artifact without creating or retiring a green record', t => {
  const f = landingFixture(t);
  f.run('ci', 0);
  assert.ok(!existsSync(f.receipt(f.commit)));
  const artifact = join(f.root, '.devshots/fleet/gate/artifacts', f.commit + '.json');
  assert.equal(JSON.parse(readFileSync(artifact)).verdict, 'PASS');
  f.run('clean', 0);
  const before = readFileSync(f.receipt(f.commit));
  f.run('ci', 0);
  assert.deepEqual(readFileSync(f.receipt(f.commit)), before);
});

test('the deletes stage checks every tagged commit since the green base, not only the tip', t => {
  const f = landingFixture(t);
  f.run('clean', 0);
  mkdirSync(join(f.root, 'plans', 'first-hour'), { recursive: true });
  mkdirSync(join(f.root, 'src'), { recursive: true });
  f.write('plans/first-hour/fh2-jobs.json', JSON.stringify({
    assignments: [],
    briefs: [{ id: 'fh2-base-widget', title: 'base widget', deletes: ['src/still-here.js'] }],
  }, null, 2));
  f.write('src/still-here.js', 'export const still = 1;\n');
  f.git('add', '--', 'plans/first-hour/fh2-jobs.json', 'src/still-here.js');
  f.git('commit', '--quiet', '-m', 'Claim the widget [fh2:fh2-base-widget]', '--',
    'plans/first-hour/fh2-jobs.json', 'src/still-here.js');
  f.write('src/follow-up.js', 'export const followUp = 1;\n');
  f.git('add', '--', 'src/follow-up.js');
  f.git('commit', '--quiet', '-m', 'Follow-up after the claim', '--', 'src/follow-up.js');
  const red = f.run('base');
  assert.match(red, /FAIL deletes: .*deletions survive: src\/still-here\.js/);
  assert.match(red, /finish the deletes/);
  assert.match(red, /correct the job row/);
  assert.match(red, /withdraw the claim with a commit whose subject starts with "Revert" and carries the same tag/);
  assert.ok(!existsSync(f.receipt(f.git('rev-parse', 'HEAD'))), 'a candidate with a surviving deletion is not green');
});

test('failed child, replay drift and incomplete report cannot certify a landing; a moving HEAD certifies the checked commit only', t => {
  const f = landingFixture(t);
  assert.match(f.run('fail'), /FAIL sim-47a: .*exited with 17.*last completed: cases/);
  assert.match(f.run('drift'), /FAIL sim-47a: 47-A main expected a{64}, got b{64}/);
  assert.match(f.run('reload-drift'), /FAIL sim-47a: 47-A reload expected d{64}, got b{64}/);
  assert.match(f.run('partial', 1, 'release'), /FAIL player-bundle: Missing or duplicate player check ADVENTURE_CONTROL/);
  // Other agents commit while the gate runs. Every check reads the exported tree of the resolved
  // commit, so that commit is certified and the newer HEAD is not.
  assert.match(f.run('move', 0), /GATE PASS/);
  assert.notEqual(f.git('rev-parse', 'HEAD'), f.commit);
  assert.ok(existsSync(f.receipt(f.commit)));
  assert.ok(!existsSync(f.receipt(f.git('rev-parse', 'HEAD'))));
});
