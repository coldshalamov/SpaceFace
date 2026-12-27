import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { assessJobs, compare, failures, nextAction, selectRuns, statusText, verifyCensus } from '../scripts/ci/integration.mjs';
import { createHash } from 'node:crypto';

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
