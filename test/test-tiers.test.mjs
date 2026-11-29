// The tier runner is part of the contract now: a moved test file or a renamed npm script must
// fail loudly instead of silently shrinking the fast/route/reference set.
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { promisify } from 'node:util';

import {
  TIER_NAMES, classifyEntry, packageScripts, parseTierText, readTierFile,
  runEntries, shardEntries, summarize,
} from '../scripts/lib/testTier.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const windows = process.platform === 'win32';
const entry = (command) => ({ command, kind: 'node', line: command });
const TASKKILL = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');

test('tier text ignores comments and blank lines and keeps command quoting', () => {
  const entries = parseTierText(`
    # a comment
    test/a.test.mjs

    npm run check:sim
    node scripts/sf.mjs validate "a b.json"
  `);
  assert.deepEqual(entries, [
    'test/a.test.mjs', 'npm run check:sim', 'node scripts/sf.mjs validate "a b.json"',
  ]);
});

test('a shard is 1-based round-robin and covers every entry exactly once', () => {
  const entries = [0, 1, 2, 3, 4, 5, 6].map((n) => ({ command: String(n) }));
  assert.deepEqual(shardEntries(entries, 1, 3).map((e) => e.command), ['0', '3', '6']);
  assert.deepEqual(shardEntries(entries, 2, 3).map((e) => e.command), ['1', '4']);
  assert.deepEqual(shardEntries(entries, 3, 3).map((e) => e.command), ['2', '5']);
  const all = [1, 2, 3].flatMap((shard) => shardEntries(entries, shard, 3)).map((e) => e.command).sort();
  assert.deepEqual(all, ['0', '1', '2', '3', '4', '5', '6']);
  assert.throws(() => shardEntries(entries, 0, 3), /1\.\.N/);
  assert.throws(() => shardEntries(entries, 4, 3), /1\.\.N/);
});

test('entry classification builds the exact command and rejects drift', () => {
  const scripts = packageScripts(ROOT);
  assert.equal(classifyEntry('test/ship-stats.test.mjs', { root: ROOT, scripts }).command,
    'node --test test/ship-stats.test.mjs');
  assert.equal(classifyEntry('npm run check:sim', { root: ROOT, scripts }).command, 'npm run check:sim');
  assert.equal(classifyEntry('node scripts/sf.mjs validate test/47a.inputs.json', { root: ROOT, scripts }).kind, 'node');
  assert.throws(() => classifyEntry('test/does-not-exist.test.mjs', { root: ROOT, scripts }), /missing test file/);
  assert.throws(() => classifyEntry('npm run check:not-a-real-script', { root: ROOT, scripts }), /unknown npm script/);
  assert.throws(() => classifyEntry('node scripts/not-a-real-script.mjs', { root: ROOT, scripts }), /missing node script/);
});

test('every shipped tier entry resolves — the manifests cannot drift silently', () => {
  const scripts = packageScripts(ROOT);
  for (const tier of TIER_NAMES) {
    const { file, entries } = readTierFile(ROOT, tier);
    assert.ok(entries.length > 0, `${tier} tier is empty (${file})`);
    for (const line of entries) {
      assert.doesNotThrow(() => classifyEntry(line, { root: ROOT, scripts }), `${tier}: ${line}`);
    }
  }
  const fast = readTierFile(ROOT, 'fast').entries;
  assert.equal(new Set(fast).size, fast.length, 'fast tier has no duplicate entries');
  assert.equal(fast.length >= 36, true, 'the measured 36-file core must stay in the fast tier');
});

test('a failing entry makes the summary red and a passing entry does not', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sf-tier-'));
  try {
    writeFileSync(join(root, 'package.json'), JSON.stringify({ scripts: {} }));
    const pass = await runEntries([entry('node -e "process.exit(0)"')], { root, json: true, timeoutMs: 10_000 });
    assert.equal(summarize(pass).ok, true);
    assert.equal(summarize(pass).passed, 1);

    const fail = await runEntries([entry('node -e "process.exit(3)"')], { root, json: true, timeoutMs: 10_000 });
    const summary = summarize(fail);
    assert.equal(summary.ok, false);
    assert.equal(summary.failed, 1);
    assert.equal(summary.failures[0].code, 3);
    assert.equal(summary.failures[0].command, 'node -e "process.exit(3)"');
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('a noisy failed entry retains bounded tails from both pipes and prints both endings', async () => {
  const root = mkdtempSync(join(tmpdir(), 'sf-tier-output-'));
  try {
    writeFileSync(join(root, 'noisy.cjs'), `
      for (const [stream, name] of [[process.stdout, 'stdout'], [process.stderr, 'stderr']]) {
        stream.write(name + ' beginning\\n' + ('early ' + 'x'.repeat(256) + '\\n').repeat(128));
        stream.write(('late ' + '.'.repeat(16) + '\\n').repeat(50));
        stream.write(name + ' ending ✓\\n');
      }
      process.exitCode = 9;
    `);
    const logs = [];
    const [result] = await runEntries([entry('node noisy.cjs')], {
      root, timeoutMs: 10_000, log: (line) => logs.push(line),
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, 9);
    assert.equal(result.timedOut, false);
    for (const pipe of ['stdout', 'stderr']) {
      assert.ok(Buffer.byteLength(result[pipe]) <= 16 * 1024);
      assert.doesNotMatch(result[pipe], /beginning/);
      assert.ok(result[pipe].endsWith(`${pipe} ending ✓\n`), JSON.stringify(result[pipe].slice(-96)));
    }
    const start = logs.indexOf('  --- failure tail ---');
    const end = logs.indexOf('  --- end failure tail ---');
    const tail = logs.slice(start + 1, end);
    assert.equal(tail.length, 40);
    assert.ok(tail.includes('  stdout ending ✓'));
    assert.ok(tail.includes('  stderr ending ✓'));
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('Windows tier waits for descendant cleanup before running the next entry', { skip: !windows }, async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'sf-tier-tree-'));
  const execFile = childProcess.execFile;
  let cleanupFinished = false;
  let cleanupFinishedAtNextEntry;
  t.mock.method(childProcess, 'execFile', (file, args, options, callback) => {
    assert.equal(file, TASKKILL);
    return execFile(file, args, options, (error, stdout, stderr) => {
      setTimeout(() => {
        cleanupFinished = !error;
        callback(error, stdout, stderr);
      }, 250);
    });
  });
  syncBuiltinESMExports();
  try {
    writeFileSync(join(root, 'linger.cjs'), `
      const { spawn } = require('node:child_process');
      const { writeFileSync } = require('node:fs');
      const grandchild = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 7000)'], {
        stdio: 'ignore', windowsHide: true,
      });
      writeFileSync('pids.json', JSON.stringify([process.pid, grandchild.pid]));
      setTimeout(() => {}, 7000);
    `);
    const results = await runEntries([entry('node linger.cjs'), entry('exit /b 0')], {
      root, json: true, timeoutMs: 3_000,
      log: (line) => {
        if (line === 'run exit /b 0') cleanupFinishedAtNextEntry = cleanupFinished;
      },
    });
    assert.equal(results[0].timedOut, true);
    assert.equal(results[0].cleanupError, undefined, results[0].cleanupError);
    assert.equal(cleanupFinishedAtNextEntry, true);
    assert.equal(results[1].ok, true, results[1].stderr);
    for (const pid of JSON.parse(readFileSync(join(root, 'pids.json'), 'utf8'))) {
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
    }
  } finally {
    t.mock.restoreAll();
    syncBuiltinESMExports();
    rmSync(root, { recursive: true, force: true });
  }
});

for (const interrupted of [false, true]) {
  test(`Windows ${interrupted ? 'interruption' : 'timeout'} stops the tier when tree cleanup fails`, {
    skip: !windows,
  }, async (t) => {
    const spawn = childProcess.spawn;
    const execFile = childProcess.execFile;
    let pid;
    t.mock.method(childProcess, 'spawn', (...args) => {
      const child = spawn(...args);
      child.once('spawn', () => {
        pid = child.pid;
        if (interrupted) process.emit('SIGINT', 'SIGINT');
      });
      return child;
    });
    t.mock.method(childProcess, 'execFile', (file, args, options, callback) => {
      assert.equal(file, TASKKILL);
      assert.deepEqual(args, ['/PID', String(pid), '/T', '/F']);
      queueMicrotask(() => callback(new Error('simulated taskkill failure')));
    });
    syncBuiltinESMExports();
    try {
      const logs = [];
      const results = await runEntries([
        entry('node -e "setTimeout(() => {}, 7000)"'), entry('exit /b 0'),
      ], { json: true, timeoutMs: interrupted ? 10_000 : 400, log: (line) => logs.push(line) });
      assert.equal(logs.length, 1);
      assert.equal(results.length, 1);
      const summary = summarize(results);
      assert.equal(summary.ok, false);
      assert.equal(summary.failures[0].timedOut, !interrupted);
      assert.equal(summary.failures[0].interruptedBy, interrupted ? 'SIGINT' : undefined);
      assert.match(summary.failures[0].cleanupError, /simulated taskkill failure/);
    } finally {
      t.mock.restoreAll();
      syncBuiltinESMExports();
      if (pid) await promisify(execFile)(TASKKILL, ['/PID', String(pid), '/T', '/F'], {
        windowsHide: true, timeout: 10_000,
      });
    }
  });
}

test('the reference tier names the append-only tool, not a hand edit', () => {
  const reference = readTierFile(ROOT, 'reference').entries.join('\n');
  assert.doesNotMatch(reference, /\.expected\.json\s*$/m, 'a tier entry must not edit a golden');
  assert.ok(existsSync(join(ROOT, 'scripts/reference.mjs')));
  assert.match(reference, /check:sim/);
});
