import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { assessJobs, compare, failures, inspect, nextAction, selectRuns, statusText, verifyCensus, verifyReviewedMerges } from '../scripts/ci/integration.mjs';
import { createHash } from 'node:crypto';

test('only reviewed merge objects can reach the integration branch, including nested merges', () => {
  const a = '1'.repeat(40), b = '2'.repeat(40);
  verifyReviewedMerges('');
  verifyReviewedMerges(a, b + '\r\n' + a + '\r\n');
  assert.throws(() => verifyReviewedMerges(a), /Review merge/);
  assert.throws(() => verifyReviewedMerges(a, a.slice(0, 10)), /Review merge/);
  assert.throws(() => verifyReviewedMerges(a + '\n' + b, a), new RegExp(b));
});

test('verify exact committed model bytes, including the final line ending', () => {
  const pin = createHash('sha256').update('{}\n').digest('hex');
  const reader = json => file => file.endsWith('.js') ? "const CENSUS_SHA256 = '" + pin + "';" : json;
  verifyCensus(reader('{}\n'));
  assert.throws(() => verifyCensus(reader('{}')), /matching/);
});

test('a busy checkout can advance without replacing the commit under test', () => {
  const refs = { local: 'c', master: 'a', staged: 'b' };
  assert.equal(nextAction({ ...refs, status: 'pending' }), 'wait');
  assert.equal(nextAction({ ...refs, status: 'clean' }), 'promote');
  assert.equal(nextAction({ ...refs, status: 'blocked', local: 'b' }), 'hold');
  assert.equal(nextAction({ ...refs, status: 'blocked' }), 'stage');
  assert.equal(nextAction({ ...refs, master: 'b' }), 'stage');
  assert.equal(nextAction({ ...refs, master: 'c' }), 'current');
});

test('a new run cannot erase a blocked batch while repairs are in flight', () => {
  const problems = '\nPrevious batch: check 42\nstatic check-controls';
  const previous = 'timestamp Testing a' + problems + '\n';
  const waiting = 'wait | master b | candidate c';
  assert.equal(statusText(waiting, previous), waiting + problems);
  assert.equal(statusText(waiting, statusText(waiting, previous)), waiting + problems);
  assert.equal(statusText('Published c', previous), 'Published c');
  assert.equal(statusText('hold | failed 43', previous), 'hold | failed 43');
});

test('a manual run, another branch or an old green SHA cannot approve this push', () => {
  const run = { event: 'push', workflowName: 'boot', headBranch: 'trial', headSha: 'head', databaseId: 1, status: 'completed', conclusion: 'success' };
  const pending = { ...run, status: 'in_progress', databaseId: 2 };
  const rows = selectRuns([run, pending, { ...run, databaseId: 3, headBranch: 'master' },
    { ...run, databaseId: 4, event: 'workflow_dispatch' }, { ...run, databaseId: 5, headSha: 'old' }], 'trial', 'head');
  assert.equal(rows.find(x => x.workflowName === 'boot'), pending);
  assert.equal(rows.filter(x => x.status === 'missing').length, 5);
});

test('changed reasons, duplicate occurrences and new failed steps stay visible even if total failures fall', () => {
  const before = { cases: [['f','A','expected 1'], ['f','B','wrong'], ['f','C','wrong']], extra: [] };
  const job = { name: 'static (1)', conclusion: 'failure', steps: [
    { name: 'Run static check group (shard 1 of 3)', conclusion: 'failure' },
    { name: 'Validate Orchard worker Continue', conclusion: 'failure',
      startedAt: '2026-01-01T10:00:00Z', completedAt: '2026-01-01T10:00:01Z' }] };
  const log = ['not ok 1 - old', '# fail 1', '# cancelled 0'].map(line => '2026-01-01T10:00:00Z ' + line).join('\n');
  const extra = assessJobs('check', [job], () => log);
  const now = { cases: [['f','A','expected 1'], ['f','A','expected 1'], ['f','B','missing']], extra };
  assert.deepEqual(compare(before, now), [['check','static (1)','Validate Orchard worker Continue','old'], now.cases[1], now.cases[2]]);
  assert.throws(() => assessJobs('check', [job], () => ''), /Incomplete/);
  assert.throws(() => assessJobs('check', [{ ...job, steps: [{ name: 'Install', conclusion: 'failure' }] }]), /Unexpected/);
  assert.deepEqual(compare(before, { cases: before.cases.slice(0,1), extra: [] }), []);
  assert.throws(() => assessJobs('endurance', [{ ...job, conclusion: 'cancelled' }]), /Incomplete/);
});

test('standalone physics and Continue suites use distinct test windows in one job log', () => {
  const steps = ['Validate planar physics and attachment residency', 'Validate native restore transactions',
    'Validate Orchard worker Continue', 'Validate Ceres physical workfleet and Continue']
    .map((name, i) => ({ name, conclusion: 'failure', startedAt: `2026-01-01T10:0${i}:00Z`,
      completedAt: `2026-01-01T10:0${i}:02Z` }));
  const log = steps.flatMap((s, i) => ['not ok 1 - route ' + i, '# fail 1', '# cancelled 0']
    .map(line => s.startedAt + ' ' + line)).join('\n');
  let reads = 0;
  const result = assessJobs('check', [{ name: 'static', conclusion: 'failure', steps }], () => { reads++; return log; });
  assert.equal(reads, 1);
  assert.deepEqual(result, steps.map((s, i) => ['check', 'static', s.name, 'route ' + i]));
});

test('missing evidence holds publication and still directs builders to the other failures', () => {
  const rows = ['check', 'all-tests'].map((workflowName, databaseId) =>
    ({ workflowName, databaseId, status: 'completed', conclusion: 'failure' }));
  const issues = inspect('', rows.map(r => ({ ...r, baseline: true })), rows, (_, row) => {
    if (row.workflowName === 'check') throw Error('missing report');
    return { cases: row.baseline ? [] : [['test/flight.mjs', 'case', 'wrong']], extra: [] };
  });
  assert.deepEqual(issues, ['Could not verify check 0: missing report', 'all-tests 1: 1 differences\ntest/flight.mjs']);
});

test('two commands sharing a timestamp never borrow a failure or the next TAP footer', () => {
  const at = '2026-01-01T10:00:00Z';
  const step = { name: 'Validate Orchard worker Continue', conclusion: 'failure', startedAt: at, completedAt: at };
  const jobs = [{ name: 'static', steps: [step], conclusion: 'failure' }];
  const log = ['not ok 35 - native', '# fail 1', '# cancelled 0', '##[group]Run node --test orchard',
    'not ok 1 - orchard', '# fail 1', '# cancelled 0', '##[group]Run npm run check:ceres-workfleet',
    'not ok 2 - ceres', '# fail 1', '# cancelled 0'].map(s => at + ' ' + s).join('\n');
  assert.deepEqual(assessJobs('check', jobs, () => log), [['check', 'static', step.name, 'orchard']]);
  assert.throws(() => assessJobs('check', jobs, () => log.replace('orchard\n' + at + ' # fail 1', 'orchard')), /Incomplete/);
});

test('a lost or truncated shard cannot turn an incomplete run green', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sf-integration-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  function shard(i, data) {
    const child = join(dir, 'failures-' + i);
    mkdirSync(child, { recursive: true });
    writeFileSync(join(child, 'failures-' + i + '.jsonl'), JSON.stringify(data) + '\n');
  }
  const done = { finished: true, failed: 0 };
  for (let i = 1; i < 14; i++) shard(i, done);
  assert.throws(() => failures(dir, 'all-tests'), /ENOENT/);
  shard(14, { file: 'x' });
  assert.throws(() => failures(dir, 'all-tests'), /Incomplete/);
  shard(14, { ...done, failed: 1 });
  assert.throws(() => failures(dir, 'all-tests'), /Incomplete/);
  shard(14, done);
  assert.deepEqual(failures(dir, 'all-tests'), []);
});

test('endurance compares legacy and current campaign reports with their own visual indexes', t => {
  const root = mkdtempSync(join(tmpdir(), 'sf-endurance-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const current = readFileSync(new URL('../.github/workflows/endurance.yml', import.meta.url), 'utf8');
  const legacy = current.replace(/^.*group: campaign, shard: 6\/6.*$/m, '').replaceAll('/6 }', '/5 }');
  const soak = 'check-save-growth-dock-trade';
  function report(n, group, index, id, ok = true) {
    const offset = group === 'campaign' ? 0 : n;
    const dir = join(root, String(n), 'endurance-' + group + '-' + (offset + index - 1), 'run');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'report.json'), JSON.stringify({
      group, shard: { index, total: group === 'campaign' ? n : 2 },
      results: [{ id, ok, reason: 'failed' }], commandCount: 1, failingCount: ok ? 0 : 1,
    }));
  }
  const read = (n, source) => failures(join(root, String(n)), 'endurance', source);
  for (const n of [5, 6]) {
    for (let i = 1; i <= 5; i++) report(n, 'campaign', i, 'pilot-' + i);
    report(n, 'visual', 1, 'flight');
    report(n, 'visual', 2, 'ship', false);
  }
  const visual = ['visual', 'ship', 'failed', ''];
  assert.deepEqual(read(5, legacy), [visual]);
  assert.throws(() => read(5, current), /Incomplete/);
  assert.throws(() => read(6, current), /ENOENT/);
  report(6, 'campaign', 6, 'pilot-1');
  assert.throws(() => read(6, current), /Missing or duplicate/);
  report(6, 'campaign', 6, soak, false);
  assert.deepEqual(read(6, current), [['campaign', soak, 'failed', ''], visual]);
  report(6, 'campaign', 1, soak);
  assert.throws(() => read(6, current), /Missing or duplicate/);
  assert.throws(() => read(6, current.replace('shard: 6/6', 'shard: 6/7')), /Unrecognized/);
});
