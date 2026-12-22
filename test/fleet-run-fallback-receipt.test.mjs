import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFallbackReceipt } from '../scripts/fleet/fallback-receipt.mjs';
import { packetTextForJob } from '../plans/first-hour/fh2-status.mjs';

function git(cwd, args, envExtra = {}) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', ...envExtra } }).trim();
}

function makeRepo(t, dated = null) {
  const dir = mkdtempSync(join(tmpdir(), 'fleet-fallback-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.email', 'fleet-test@example.com']);
  git(dir, ['config', 'user.name', 'Fleet Test']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  writeFileSync(join(dir, 'a.txt'), 'base\n');
  git(dir, ['add', 'a.txt']);
  const env = dated ? { GIT_AUTHOR_DATE: dated, GIT_COMMITTER_DATE: dated } : {};
  git(dir, ['commit', '-q', '-m', 'base commit'], env);
  const runDir = join(dir, 'run-out');
  mkdirSync(runDir, { recursive: true });
  return { dir, runDir, head: git(dir, ['rev-parse', 'HEAD']) };
}

test('timed-out run with a commit and a dirty file leaves a runner receipt naming both', (t) => {
  const { dir, runDir } = makeRepo(t, '2026-01-01T00:00:00Z');
  // Agent output: 70 lines, the last carrying ANSI colour codes.
  const logLines = Array.from({ length: 70 }, (_, i) => `agent line ${i}`);
  logLines[69] = '\u001b[31magent final red-tail\u001b[0m';
  writeFileSync(join(runDir, 'run.log'), logLines.join('\n') + '\n');
  // Work done during the run: one commit, one uncommitted edit.
  writeFileSync(join(dir, 'b.txt'), 'committed during run\n');
  git(dir, ['add', 'b.txt']);
  git(dir, ['commit', '-q', '-m', 'during-run commit subject'], { GIT_AUTHOR_DATE: '2026-01-02T00:00:00Z', GIT_COMMITTER_DATE: '2026-01-02T00:00:00Z' });
  writeFileSync(join(dir, 'a.txt'), 'base\ndirty edit\n');

  const r = writeFallbackReceipt({ runDir, packetId: 'CX-test-packet', reason: { code: 124 }, startedAt: new Date('2026-01-01T12:00:00Z'), repo: dir });
  assert.equal(r.written, true);
  const text = readFileSync(join(runDir, 'RECEIPT.md'), 'utf8');
  assert.ok(text.startsWith('# Receipt CX-test-packet (runner-written)'), text);
  assert.match(text, /^Result: TIMED OUT$/m);
  assert.match(text, /during-run commit subject/);
  assert.doesNotMatch(text, /base commit/);
  assert.match(text, /a\.txt/, 'dirty file is named');
  assert.match(text, /a\.txt\s*\|/, 'diff stat line for the dirty file');
  assert.match(text, /agent final red-tail/);
  assert.equal(text.includes('\u001b['), false, 'ANSI stripped from the log tail');
  assert.doesNotMatch(text, /agent line 0\n/, 'only the last ~60 log lines are kept');
  assert.match(text, /The agent did not write a receipt; the edits above are still in the working tree and are NOT reverted; a lead should finish or commit them\./);
});

test('head-before snapshot: commits since the run start, labelled crash code', (t) => {
  const { dir, runDir, head } = makeRepo(t);
  writeFileSync(join(dir, 'c.txt'), 'x\n');
  git(dir, ['add', 'c.txt']);
  git(dir, ['commit', '-q', '-m', 'failover-era commit']);
  const r = writeFallbackReceipt({ runDir, packetId: 'CX-test-2', reason: { code: 75, note: 'Rate-limited; handed to next seat.' }, startedAt: new Date(), headBefore: head, repo: dir });
  assert.equal(r.written, true);
  const text = readFileSync(join(runDir, 'RECEIPT.md'), 'utf8');
  assert.match(text, /^Result: CRASHED code 75$/m);
  assert.match(text, /failover-era commit/);
  assert.doesNotMatch(text, /base commit/);
  assert.match(text, /Rate-limited; handed to next seat\./);
});

test('a real DONE receipt is left untouched', (t) => {
  const { dir, runDir } = makeRepo(t);
  const real = '# Receipt CX-test\nResult: DONE\nreal work, all of it\n';
  writeFileSync(join(runDir, 'RECEIPT.md'), real);
  const r = writeFallbackReceipt({ runDir, packetId: 'CX-test', reason: { code: 1 }, startedAt: new Date(), repo: dir });
  assert.equal(r.written, false);
  assert.equal(readFileSync(join(runDir, 'RECEIPT.md'), 'utf8'), real);
});

test('a PARTIAL skeleton receipt is left untouched', (t) => {
  const { dir, runDir } = makeRepo(t);
  const real = '# Receipt CX-test\nResult: PARTIAL\nfound so far: x\n';
  writeFileSync(join(runDir, 'RECEIPT.md'), real);
  const r = writeFallbackReceipt({ runDir, packetId: 'CX-test', reason: { code: 124 }, startedAt: new Date(), repo: dir });
  assert.equal(r.written, false);
  assert.equal(readFileSync(join(runDir, 'RECEIPT.md'), 'utf8'), real);
});

// STRUCT-7: when no packet file exists, run.mjs generates it from the job row (via
// packetTextForJob in fh2-status.mjs) and then applies its unchanged header gate. These
// cases pin that gate's own regexes against the generated text without launching a worker,
// so the fallback receipt behaviour above stays the only runner-written output.
function runnerGate(text) {
  const m = /Budget:\**\s*([0-9]+(?:\.[0-9]+)?)\s*(hours?|hrs?|minutes?|mins?|h|m)?\b/i.exec(text);
  const budgetMin = m ? (m[2] && /^h/i.test(m[2]) ? Number(m[1]) * 60 : Number(m[1])) : null;
  const has = (label) => new RegExp(`^\\s*(?:[-*]\\s*)?\\**${label}\\**\\s*:`, 'im').test(text);
  const readOnly = /read-only/i.test(text);
  const missing = ['Budget', ...(readOnly ? [] : ['Changes', 'Number'])].filter((l) => !has(l));
  return { budgetMin, missing };
}

test('a row-generated packet passes the runner header gate at the row budget', () => {
  const text = packetTextForJob({
    id: 'STRUCT-7', title: 'Fleet packets are generated from rows',
    design: 'Generate the packet from the row.',
    files: ['plans/first-hour/fh2-status.mjs', 'scripts/fleet/run.mjs'],
    check: 'node --test test/fleet-run-fallback-receipt.test.mjs', budgetMin: 90, dependsOn: ['GATE-19'],
  }, { packetId: 'FND-STRUCT-7' });
  assert.deepEqual(runnerGate(text), { budgetMin: 90, missing: [] });
});

test('a generated packet without a row budget falls back to the runner default of 90', () => {
  const text = packetTextForJob({
    id: 'fh2-brief-only', title: 'brief only job', brief: 'briefs/only.md', files: ['src/only.js'],
  }, { readBrief: () => 'Brief body text.' });
  assert.deepEqual(runnerGate(text), { budgetMin: 90, missing: [] });
  assert.match(text, /Brief body text\./);
});

test('an existing hand-written packet is unaffected: generation only fills a missing file', () => {
  // The runner reads an existing packet as today (no regeneration), so a packet whose
  // budget differs from any row keeps its own budget.
  const existing = '# X-1 · hand written\n\nBudget: 2 hours\nChanges: src/x.js\nNumber: tests pass\n';
  assert.deepEqual(runnerGate(existing), { budgetMin: 120, missing: [] });
  assert.doesNotMatch(packetTextForJob({ id: 'X-1', title: 't', files: ['src/x.js'], budgetMin: 30 }), /2 hours/);
});

test('a receipt with no final Result line is replaced by the runner receipt', (t) => {
  const { dir, runDir } = makeRepo(t);
  writeFileSync(join(runDir, 'RECEIPT.md'), '# Receipt CX-test\nResult: in progress\nnotes\n');
  const r = writeFallbackReceipt({ runDir, packetId: 'CX-test', reason: { code: 1 }, startedAt: new Date(), repo: dir });
  assert.equal(r.written, true);
  const text = readFileSync(join(runDir, 'RECEIPT.md'), 'utf8');
  assert.match(text, /\(runner-written\)/);
  assert.match(text, /^Result: CRASHED code 1$/m);
  assert.doesNotMatch(text, /Result: in progress/);
});

// STRUCT-7 round 2: the generation branch in run.mjs mirrors the fh2-status --packet guard —
// no packet is generated for a landed or absorbed (terminal) row, while a claimed-not-landed
// row still generates — and a deferred admission unlinks a packet it generated, so a relaunch
// regenerates from the possibly amended row instead of reading a stale file as hand-written.
// Round 3: a superseded row refuses generation on both routes, and the packet write is
// exclusive ('wx') so a launch that loses the generation race never truncates or unlinks
// a packet it did not create.
// These run the real runner as a subprocess in a copied fixture repo, the actual dispatch
// route. FLEET_MAX_ACTIVE=0 forces the admission deferral before any backend spawns, so the
// "generated packet" stderr line is the generation witness and no worker ever launches.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RUNNER_MODULES = [
  'scripts/fleet/run.mjs',
  'scripts/fleet/zcode-policy.mjs',
  'scripts/fleet/host-admission.mjs',
  'scripts/fleet/fallback-receipt.mjs',
  'scripts/fleet/run-policy.mjs',
  'scripts/lib/gameLockOwnership.mjs',
  'scripts/lib/landingDeletes.mjs',
  'plans/first-hour/fh2-status.mjs',
];

function runnerFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'fleet-runner-gen-'));
  // Retries: the runner exits the moment it closes its admission helper's stdin, and that
  // PowerShell (cwd inside this folder) takes a moment longer to go, so Windows says EPERM.
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  const write = (rel, text) => {
    const p = join(dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, text);
  };
  for (const rel of RUNNER_MODULES) {
    const dest = join(dir, rel);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(ROOT, rel), dest);
  }
  const jobs = [
    { id: 'struct-open', title: 'Open row', files: ['src/open.js'], check: 'node --test open', budgetMin: 30 },
    { id: 'struct-absorbed', absorbedInto: 'struct-open', title: 'Absorbed row', files: ['src/absorbed.js'], check: 'node --test absorbed', budgetMin: 30 },
    { id: 'struct-superseded', supersededBy: 'struct-open', title: 'Superseded row', files: ['src/superseded.js'], check: 'node --test superseded', budgetMin: 30 },
    { id: 'struct-landed', title: 'Landed row', files: ['src/landed.js'], check: 'node --test landed', budgetMin: 30, deletes: ['src/gone.js'] },
    { id: 'struct-claimed', title: 'Claimed row', files: ['src/claimed.js'], check: 'node --test claimed', budgetMin: 30, deletes: ['src/still.js'] },
  ];
  write('plans/first-hour/fh2-jobs.json', JSON.stringify({ briefs: jobs }, null, 2) + '\n');
  write('src/still.js', 'export const still = 1;\n');
  write('src/keep.js', 'export const keep = 1;\n');
  mkdirSync(join(dir, 'design', 'program', 'fleet', 'packets'), { recursive: true });
  git(dir, ['init', '-q']);
  git(dir, ['config', 'user.email', 'fleet-test@example.com']);
  git(dir, ['config', 'user.name', 'Fleet Test']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
  git(dir, ['add', '-A']);
  const dated = (day) => ({ GIT_AUTHOR_DATE: `2026-12-0${day}T00:00:00Z`, GIT_COMMITTER_DATE: `2026-12-0${day}T00:00:00Z` });
  git(dir, ['commit', '-q', '-m', 'base'], dated(1));
  // Tagged like a landed receipt, but its delete still exists at HEAD: claimed, not landed.
  write('src/keep.js', 'export const keep = 2;\n');
  git(dir, ['add', 'src/keep.js']);
  git(dir, ['commit', '-q', '-m', 'Claim it [fh2:struct-claimed]'], dated(2));
  // Tagged and its delete (src/gone.js) never existed at HEAD: landed.
  write('src/keep.js', 'export const keep = 3;\n');
  git(dir, ['add', 'src/keep.js']);
  git(dir, ['commit', '-q', '-m', 'Land it [fh2:struct-landed]'], dated(3));
  const run = (packetId) => {
    const r = spawnSync(process.execPath, [join(dir, 'scripts', 'fleet', 'run.mjs'), packetId, 'deepseek'], {
      cwd: dir, encoding: 'utf8', timeout: 120000,
      env: { ...process.env, NODE_OPTIONS: '', SPACEFACE_NO_HOST_GUARD: '1', FLEET_MAX_ACTIVE: '0' },
    });
    return {
      status: r.status, stderr: String(r.stderr || ''),
      packet: join(dir, 'design', 'program', 'fleet', 'packets', `${packetId}.md`),
    };
  };
  return { dir, run };
}

test('generation refuses an absorbed row: exit 2 and no packet file', (t) => {
  const { run } = runnerFixture(t);
  const r = run('struct-absorbed');
  assert.equal(r.status, 2, r.stderr);
  assert.equal(existsSync(r.packet), false);
  assert.doesNotMatch(r.stderr, /generated packet/);
});

test('generation refuses a landed row: exit 2 and no packet file', (t) => {
  const { run } = runnerFixture(t);
  const r = run('struct-landed');
  assert.equal(r.status, 2, r.stderr);
  assert.equal(existsSync(r.packet), false);
  assert.doesNotMatch(r.stderr, /generated packet/);
});

test('a claimed-not-landed row still generates (deferred exit 4, generation logged)', (t) => {
  const { run } = runnerFixture(t);
  const r = run('struct-claimed');
  assert.equal(r.status, 4, r.stderr);
  assert.match(r.stderr, /generated packet struct-claimed\.md from its job row/);
});

test('a deferred first launch unlinks the packet it generated', (t) => {
  const { run } = runnerFixture(t);
  const r = run('struct-open');
  assert.equal(r.status, 4, r.stderr);
  assert.match(r.stderr, /generated packet struct-open\.md from its job row/);
  assert.equal(existsSync(r.packet), false, 'deferred launch leaves no generated packet behind');
});

test('generation refuses a superseded row: exit 2 and no packet file', (t) => {
  const { run } = runnerFixture(t);
  const r = run('struct-superseded');
  assert.equal(r.status, 2, r.stderr);
  assert.equal(existsSync(r.packet), false);
  assert.doesNotMatch(r.stderr, /generated packet/);
});

test('a deferred launch leaves a hand-written packet byte-identical', (t) => {
  const { dir, run } = runnerFixture(t);
  const text = '# struct-open · hand written\n\nBudget: 45 minutes\nChanges: src/open.js\nNumber: node --test open\n\nHand-written body.\n';
  const packetPath = join(dir, 'design', 'program', 'fleet', 'packets', 'struct-open.md');
  writeFileSync(packetPath, text);
  const r = run('struct-open');
  assert.equal(r.status, 4, r.stderr);
  assert.doesNotMatch(r.stderr, /generated packet/);
  assert.equal(readFileSync(packetPath, 'utf8'), text, 'hand-written packet is intact byte-identical after a deferred launch');
});

// STRUCT-7 round 4: the deferred unlink runs seconds after generation (admission waits
// on a host mutex), so the generatedHere flag alone no longer proves ownership of the
// packet bytes. A hand edit in that window owns the file, and a duplicate launch on
// another backend that reserved successfully still needs its worker to read the packet.
test('a deferred launch keeps its generated packet while a duplicate on another backend holds it live', (t) => {
  const { dir, run } = runnerFixture(t);
  const packetId = 'struct-open';
  const activeDir = join(dir, '.devshots', 'fleet', 'active');
  mkdirSync(activeDir, { recursive: true });
  writeFileSync(join(activeDir, `${packetId}.ember11.json`), JSON.stringify({ pid: process.pid, at: Date.now(), startingAt: Date.now() }));
  const r = run(packetId);
  assert.equal(r.status, 4, r.stderr);
  assert.match(r.stderr, /generated packet struct-open\.md from its job row/);
  assert.equal(existsSync(r.packet), true, 'packet reserved by a live duplicate survives');
  assert.equal(readFileSync(r.packet, 'utf8'), packetTextForJob({
    id: 'struct-open', title: 'Open row', files: ['src/open.js'], check: 'node --test open', budgetMin: 30,
  }, { packetId }), 'packet bytes are still the generated bytes');
});

test('a hand edit made after generation survives a deferred launch byte-identical', async (t) => {
  const { dir } = runnerFixture(t);
  const packetId = 'struct-open';
  const packetPath = join(dir, 'design', 'program', 'fleet', 'packets', `${packetId}.md`);
  const fleetDir = join(dir, '.devshots', 'fleet');
  const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
  const closeOf = (child) => new Promise((resolveClose) => child.once('close', (code) => resolveClose(code)));
  const raceTimeout = (promise, ms) => {
    let timer;
    const timed = new Promise((resolveTimed) => { timer = setTimeout(() => resolveTimed('timeout'), ms); });
    return Promise.race([promise, timed]).finally(() => clearTimeout(timer));
  };
  const killNow = (child) => { try { if (child && child.exitCode === null) child.kill(); } catch { /* already gone */ } };
  const settle = async (child, done, ms) => {
    if (!child || !done || child.exitCode !== null) return;
    await raceTimeout(done, ms);
    killNow(child);
    await raceTimeout(done, 5000);
  };
  let holder = null;
  let holderDone = null;
  let runner = null;
  let runnerDone = null;
  let stderr = '';
  try {
    if (process.platform === 'win32') {
      // Hold the admission mutex host-admission.mjs serialises on, so the runner blocks
      // after generating its packet and before the deferred unlink: the production race
      // window (admission is seconds-scale there), held open deterministically here.
      const tag = createHash('sha256').update(fleetDir.toLowerCase()).digest('hex').slice(0, 24);
      const holderCmd = [
        "$ErrorActionPreference = 'Stop'",
        '$mutex = [System.Threading.Mutex]::new($false, $env:SPACEFACE_FLEET_ADMISSION_MUTEX)',
        '$held = $false',
        'try {',
        '  try { $held = $mutex.WaitOne(15000) } catch [System.Threading.AbandonedMutexException] { $held = $true }',
        "  if (-not $held) { exit 4 }",
        "  [Console]::WriteLine('HELD')",
        '  [Console]::Out.Flush()',
        '  [void][Console]::ReadLine()',
        '} finally {',
        '  if ($held) { $mutex.ReleaseMutex() }',
        '  $mutex.Dispose()',
        '}',
      ].join('\n');
      const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
      holder = spawn(powershell, ['-NoProfile', '-NonInteractive', '-Command', holderCmd], {
        cwd: dir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, SPACEFACE_FLEET_ADMISSION_MUTEX: `Global\\SpaceFaceFleet-${tag}` },
      });
      holderDone = closeOf(holder);
      holder.on('error', () => { /* surfaced by the HELD wait below */ });
      holder.stdin.on('error', () => { /* released below */ });
      let heldText = '';
      holder.stdout.on('data', (chunk) => { heldText += String(chunk); });
      const heldDeadline = Date.now() + 30000;
      while (!heldText.includes('HELD')) {
        if (holder.exitCode !== null) throw new Error(`mutex holder exited ${holder.exitCode} before holding admission`);
        if (Date.now() > heldDeadline) throw new Error('mutex holder never reported HELD');
        await sleep(10);
      }
    }
    runner = spawn(process.execPath, [join(dir, 'scripts', 'fleet', 'run.mjs'), packetId, 'deepseek'], {
      cwd: dir, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, NODE_OPTIONS: '', SPACEFACE_NO_HOST_GUARD: '1', FLEET_MAX_ACTIVE: '0' },
    });
    runnerDone = closeOf(runner);
    runner.on('error', () => { /* surfaced by the exit wait below */ });
    runner.stderr.on('data', (chunk) => { stderr += String(chunk); });
    runner.stdout.on('data', () => { /* the deferral writes only to stderr */ });
    const deadline = Date.now() + 30000;
    while (!existsSync(packetPath)) {
      if (runner.exitCode !== null) throw new Error(`runner exited ${runner.exitCode} before generating a packet: ${stderr}`);
      if (Date.now() > deadline) throw new Error(`generated packet never appeared: ${stderr}`);
      await sleep(10);
    }
    const edited = readFileSync(packetPath, 'utf8') + '\nEdited by hand after generation.\n';
    writeFileSync(packetPath, edited);
    assert.equal(runner.exitCode, null, 'runner deferred before the hand edit landed');
    if (holder) {
      try { holder.stdin.end(); } catch { /* already gone */ }
      await settle(holder, holderDone, 10000);
    }
    let code = await raceTimeout(runnerDone, 60000);
    if (code === 'timeout') { killNow(runner); code = await runnerDone; }
    assert.equal(code, 4, stderr);
    assert.match(stderr, /generated packet struct-open\.md from its job row/);
    assert.equal(existsSync(packetPath), true, 'hand-edited packet must survive the deferred launch');
    assert.equal(readFileSync(packetPath, 'utf8'), edited, 'packet stays byte-identical to the hand edit');
  } finally {
    await settle(runner, runnerDone, 5000);
    if (holder) {
      try { holder.stdin.end(); } catch { /* already gone */ }
      await settle(holder, holderDone, 5000);
    }
  }
});

test('fh2-status --packet refuses a superseded row: exit 1 and no packet file', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'fh2-packet-superseded-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const packetsDir = join(dir, 'packets');
  const jobsPath = join(dir, 'fh2-jobs.json');
  const jobs = [
    { id: 'TEST-OPEN', title: 'successor row', design: 'Build the successor.', files: ['src/open.js'], check: 'node --test open', budgetMin: 30 },
    { id: 'TEST-SUPER', supersededBy: 'TEST-OPEN', title: 'superseded row', design: 'Build the superseded.', files: ['src/super.js'], check: 'node --test super', budgetMin: 30 },
  ];
  writeFileSync(jobsPath, JSON.stringify({ assignments: [], briefs: jobs }, null, 2));
  const script = join(ROOT, 'plans', 'first-hour', 'fh2-status.mjs');
  const r = spawnSync(process.execPath,
    [script, `--jobs=${jobsPath}`, `--packets-dir=${packetsDir}`, '--packet=TEST-SUPER'],
    { cwd: ROOT, encoding: 'utf8', windowsHide: true, timeout: 120000 });
  assert.equal(r.status, 1, String(r.stdout || '') + String(r.stderr || ''));
  assert.equal(existsSync(join(packetsDir, 'TEST-SUPER.md')), false);
});
