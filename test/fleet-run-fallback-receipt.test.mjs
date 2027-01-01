import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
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

// Exercise the real launch path without calling a provider.
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const RUNNER_MODULES = [
  'scripts/fleet/run.mjs',
  'scripts/fleet/zcode-policy.mjs',
  'scripts/fleet/host-admission.mjs',
  'scripts/fleet/fallback-receipt.mjs',
  'scripts/fleet/run-policy.mjs',
  'scripts/fleet/seat-accounts.mjs',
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
  const run = (packetId, ...args) => {
    const r = spawnSync(process.execPath, [join(dir, 'scripts', 'fleet', 'run.mjs'), packetId, 'deepseek', ...args], {
      cwd: dir, encoding: 'utf8', timeout: 120000,
      env: { ...process.env, NODE_OPTIONS: '', SPACEFACE_NO_HOST_GUARD: '1', FLEET_MAX_ACTIVE: '0' },
    });
    return {
      status: r.status, stderr: String(r.stderr || ''), stdout: r.stdout,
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

test('a deferred launch never publishes a generated packet', (t) => {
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

test('preview reads the latest job without reserving a worker or shadowing the job', (t) => {
  const { dir, run } = runnerFixture(t);
  const first = run('struct-open', '--preview');
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /Open row/);
  assert.match(first.stderr, /limit 30 minutes/);
  assert.equal(existsSync(first.packet), false);
  const jobs = join(dir, 'plans/first-hour/fh2-jobs.json');
  writeFileSync(jobs, readFileSync(jobs, 'utf8').replace('Open row', 'Changed outcome'));
  const second = run('struct-open', '--preview', '--timeout-min=7');
  assert.match(second.stdout, /Changed outcome/);
  assert.match(second.stderr, /limit 7 minutes/);
  assert.match(second.stdout, /Budget: 7 minutes/);
  assert.equal(existsSync(join(dir, '.devshots/fleet/active')), false);
});

test('a row marked for Claude is refused on the OpenCode seats and can still be read', (t) => {
  const { dir, run } = runnerFixture(t);
  const jobs = join(dir, 'plans/first-hour/fh2-jobs.json');
  const plan = JSON.parse(readFileSync(jobs, 'utf8'));
  plan.briefs.find((b) => b.id === 'struct-open').craft = { level: 'claude' };
  writeFileSync(jobs, JSON.stringify(plan));
  writeFileSync(join(dir, 'design/program/fleet/packets/struct-open.md'), 'An old packet.');
  const r = run('struct-open');
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /marked claude, so deepseek may not build it/);
  assert.match(run('struct-open', '--preview').stdout, /Open row/, 'the row wins over an old packet file');
});

test('handwritten tasks accept plain language and keep the earlier deadline', (t) => {
  const { dir, run } = runnerFixture(t);
  const path = join(dir, 'design/program/fleet/packets/task.md');
  writeFileSync(path, 'Fix the menu focus bug.');
  assert.equal(run('task').status, 4, 'reaches host admission without a template');
  writeFileSync(path, '**Budget:** 0.5 hours\nFix the menu focus bug.');
  assert.match(run('task', '--preview', '--timeout-min=60').stderr, /limit 30 minutes/);
  assert.equal(run('task', '--timeout-min=NaN').status, 2);
  writeFileSync(path, '  ');
  assert.equal(run('task').status, 2);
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
