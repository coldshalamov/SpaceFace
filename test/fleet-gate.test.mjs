import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir, uptime } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

import { createSwarmBootStep } from '../scripts/fleet/gate.mjs';

const criticalIds = ['route', 'player_ship', 'player_control', 'spawn_motion', 'crucible_realm', 'sim_stalled', 'play_interrupted'];

function tempRoot(t) {
  const root = mkdtempSync(join(tmpdir(), 'spaceface fleet gate test '));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function fixture(t) {
  const root = tempRoot(t);
  return (candidateSource) => createSwarmBootStep(root, candidateSource);
}

function copyGameLock(root) {
  const scripts = join(root, 'scripts', 'fleet');
  const lib = join(root, 'scripts', 'lib');
  mkdirSync(scripts, { recursive: true });
  mkdirSync(lib, { recursive: true });
  const entry = join(scripts, 'game-lock.mjs');
  copyFileSync(new URL('../scripts/fleet/game-lock.mjs', import.meta.url), entry);
  for (const name of ['game-lock-win.ps1', 'game-lock-win.cs']) {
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
  const env = { ...process.env, SPACEFACE_OWNER_PLAY_WAIT_MAX_MIN: '0', SF_LOCK_MAX_HOLD_MIN: '0' };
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
$claim = Get-Content -Raw -LiteralPath '.devshots/fleet/game.lock' | ConvertFrom-Json
$limit = [CommitProbe]::JobLimitMiB($claim.nonce)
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

test('the exact npm gate command runs under its existing lock and forwards arguments', async (t) => {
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

function verdictPath(step) {
  const arg = step.args.find((value) => value.startsWith('--out='));
  assert.ok(arg, 'the child gets its own output directory');
  return join(arg.slice('--out='.length), 'verdict.json');
}

function writeVerdict(step, overall, overrides = {}) {
  const results = criticalIds.map((id) => ({ id, status: 'PASS' }));
  writeFileSync(verdictPath(step), JSON.stringify({ meta: { mode: 'swarm' }, overall, results, ...overrides }));
}

test('the next Swarm gate cannot use a prior successful boot', (t) => {
  const createStep = fixture(t);
  const old = createStep();
  writeVerdict(old, 'PASS');
  assert.equal(old.judge({ code: 0, out: '' }), null);

  const candidateSource = '.devshots/source-baselines/working art.json.gz';
  const fresh = createStep(candidateSource);
  assert.ok(fresh.args.includes(`--candidate-source=${candidateSource}`));
  assert.notEqual(verdictPath(fresh), verdictPath(old));
  assert.match(fresh.judge({ code: 4, out: 'HARNESS ENVIRONMENT: assets stale vs HEAD' }), /assets stale/);
  assert.match(fresh.judge({ code: 0, out: '' }), /no readable verdict/);
  assert.match(old.judge({ code: -1, out: 'spawn error: missing npm' }), /missing npm/);
  assert.match(old.judge({ code: 3, out: '' }), /player-truth exited 3/);
});

test('a completed route can miss a noncritical check but every critical row must pass', (t) => {
  const createStep = fixture(t);
  for (const [code, overall, status] of [[1, 'FAIL', 'FAIL'], [2, 'INCOMPLETE', 'UNKNOWN']]) {
    const step = createStep();
    const results = criticalIds.map((id) => ({ id, status: 'PASS' }));
    results.push({ id: 'readability', status });
    writeVerdict(step, overall, { results });
    assert.equal(step.judge({ code, out: '' }), null);

    results.find((row) => row.id === 'player_control').status = status;
    writeVerdict(step, overall, { results });
    assert.match(step.judge({ code, out: '' }), /boot-critical checks not PASS: player_control/);
  }
});

test('zero child exit code does not make a malformed or incomplete boot verdict pass', (t) => {
  const step = fixture(t)();
  writeFileSync(verdictPath(step), '{broken');
  assert.match(step.judge({ code: 0, out: '' }), /no readable verdict/);

  writeVerdict(step, 'PASS', { meta: { mode: 'adventure' } });
  assert.match(step.judge({ code: 0, out: '' }), /invalid Swarm verdict/);

  writeVerdict(step, 'PASS', { results: [] });
  assert.match(step.judge({ code: 0, out: '' }), /boot-critical checks not PASS/);
});

function standaloneFixture(t) {
  const root = tempRoot(t);
  const scripts = join(root, 'scripts', 'fleet');
  mkdirSync(scripts, { recursive: true });
  const gate = join(scripts, 'gate.mjs');
  copyFileSync(new URL('../scripts/fleet/gate.mjs', import.meta.url), gate);
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    scripts: {
      'check:src-syntax': 'node gate-child.cjs syntax-fixture',
      'check:src-imports': 'node gate-child.cjs import-fixture',
      'content:check': 'node gate-child.cjs content-fixture',
      'check:playable': 'node gate-child.cjs adventure-fixture',
      'player-truth': 'node gate-child.cjs swarm-fixture',
      'check:sim': 'node gate-child.cjs sim-fixture',
    },
  }));
  writeFileSync(join(root, 'gate-child.cjs'), `
    const { writeFileSync } = require('node:fs');
    const { join } = require('node:path');
    const [, , step, ...args] = process.argv;
    if (step === 'swarm-fixture') {
      const output = args.find(arg => arg.startsWith('--out=')).slice('--out='.length);
      const results = ${JSON.stringify(criticalIds)}.map(id => ({ id, status: 'PASS' }));
      writeFileSync(join(output, 'verdict.json'), JSON.stringify({ meta: { mode: 'swarm' }, overall: 'PASS', results }));
    }
    console.log(step);
  `);
  const env = { ...process.env };
  delete env.npm_execpath;
  return {
    root,
    run: (...nodeFlags) => spawnSync(process.execPath, [...nodeFlags, gate], {
      cwd: root, env, encoding: 'utf8', timeout: 30000, windowsHide: true,
    }),
    output: name => readFileSync(join(root, '.devshots', 'fleet', name), 'utf8'),
  };
}

test('the standalone gate runs npm scripts without inheriting npm_execpath', (t) => {
  const gate = standaloneFixture(t);
  const child = gate.run();
  assert.equal(child.status, 0, child.error?.message || child.stderr);
  assert.match(gate.output('gate-src-syntax.log'), /syntax-fixture/);
  assert.match(gate.output('gate-import-lint.log'), /import-fixture/);
  assert.match(gate.output('gate-content.log'), /content-fixture/);
  assert.match(gate.output('gate-boot-adventure.log'), /adventure-fixture/);
  assert.match(gate.output('gate-boot-swarm.log'), /swarm-fixture/);
  assert.match(gate.output('gate-sim-47a.log'), /sim-fixture/);
  assert.match(gate.output('gate-last.txt'), /GATE PASS/);
});

test('a synchronous spawn error is recorded as a normal gate failure', (t) => {
  const gate = standaloneFixture(t);
  const preload = join(gate.root, 'spawn-refusal.cjs');
  writeFileSync(preload, [
    "require('node:child_process').spawn = () => { throw new Error('spawn EINVAL (fixture)'); };",
    "require('node:module').syncBuiltinESMExports();",
  ].join('\n'));
  const child = gate.run('--require', preload);
  assert.equal(child.status, 1, child.error?.message || child.stderr);
  assert.match(gate.output('gate-src-syntax.log'), /spawn error: spawn EINVAL \(fixture\)/);
  assert.match(gate.output('gate-last.txt'), /FAIL src-syntax: spawn error: spawn EINVAL \(fixture\)/);
  assert.match(gate.output('gate-last.txt'), /GATE FAIL/);
});
