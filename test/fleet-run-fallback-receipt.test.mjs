import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
