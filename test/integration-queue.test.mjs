import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve as pathResolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import { acquireIntegrationLock, assessJobs, compare, evidence, failures, inspect, nextAction, releaseIntegrationLock, screenHistory, selectRuns, statusText, verifyCensus, verifyReviewedMerges, workflowRevisions } from '../scripts/ci/integration.mjs';
import { createHash } from 'node:crypto';

// Named tips make the exact ancestry explicit. Import all commits in one process.
function historyFixture(t, commits) {
  const dir = mkdtempSync(join(tmpdir(), 'sf-screen-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
  const options = { cwd: dir, env, encoding: 'utf8', windowsHide: true };
  const git = (...args) => execFileSync('git', args, options).trim();
  git('init', '-q', '--bare', '--template=');
  const input = [['base', [], 'start.txt', 'base'], ...commits].flatMap(([id, parents, path, text]) => [
    'commit refs/heads/' + id, 'committer Queue Test <queue@example.invalid> 1700000000 +0000',
    'data ' + id.length, id,
    ...parents.map((name, i) => (i ? 'merge ' : 'from ') + 'refs/heads/' + name),
    ...(path ? ['M 100644 inline ' + path, 'data ' + Buffer.byteLength(text), text] : []),
    '',
  ]).join('\n');
  execFileSync('git', ['-c', 'core.hooksPath=' + join(dir, 'no-hooks'), 'fast-import', '--quiet'], { ...options, input });
  return {
    git,
    screen: tip => screenHistory('base..' + tip, dir, git),
    workflows: tip => workflowRevisions('base..' + tip, git('rev-list', '--merges', 'base..' + tip), git),
  };
}

const fakeCredential = 'gh' + 'p_' + '0'.repeat(25);

test('history screening checks all cold commits, no warm commits and only the new tail', t => {
  const { screen } = historyFixture(t, [
    ['one', ['base'], 'a.txt', 'one'],
    ['two', ['one'], 'a.txt', 'two'],
    ['three', ['two'], 'b.txt', 'three'],
  ]);
  assert.equal(screen('two'), 2);
  assert.equal(screen('two'), 0);
  assert.equal(screen('three'), 1);
  assert.equal(screen('three'), 0);
});

test('a warm history still blocks a new private path', t => {
  const { screen } = historyFixture(t, [
    ['clean', ['base'], 'safe.txt', 'clean'],
    ['private', ['clean'], 'nested/.env.local', 'placeholder'],
  ]);
  assert.equal(screen('clean'), 1);
  assert.throws(() => screen('private'), /Review private paths/);
});

test('a credential removed before the tip blocks the whole batch without caching its clean prefix', t => {
  const { screen } = historyFixture(t, [
    ['prefix', ['base'], 'safe.txt', 'one'],
    ['introduced', ['prefix'], 'sample.txt', fakeCredential],
    ['removed', ['introduced'], 'sample.txt', 'clean'],
    ['tip', ['removed'], 'safe.txt', 'two'],
  ]);
  assert.throws(() => screen('tip'), /Review possible credentials/);
  assert.equal(screen('prefix'), 1, 'even the clean first commit must be screened again');
  assert.throws(() => screen('tip'), /Review possible credentials/);
});

test('a merge-only credential is caught even when both parents are already screened', t => {
  const { screen } = historyFixture(t, [
    ['topic', ['base'], 'topic.txt', 'topic'],
    ['main', ['base'], 'main.txt', 'main'],
    ['joined', ['main', 'topic'], 'resolution.txt', fakeCredential],
  ]);
  assert.equal(screen('topic'), 1);
  assert.equal(screen('main'), 1);
  assert.throws(() => screen('joined'), /Review possible credentials/);
});

test('discarding a side workflow still requires review of that commit, not the unchanged join', t => {
  const { git, workflows } = historyFixture(t, [
    ['topic', ['base'], '.github/workflows/check.yml', 'name: topic'],
    ['main', ['base'], 'main.txt', 'main'],
    ['joined', ['main', 'topic']],
  ]);
  assert.equal(workflows('joined'), git('rev-parse', 'topic'));
});

test('a workflow introduced only by the merge requires review of the merge itself', t => {
  const { git, workflows } = historyFixture(t, [
    ['topic', ['base'], 'topic.txt', 'topic'],
    ['main', ['base'], 'main.txt', 'main'],
    ['joined', ['main', 'topic'], '.github/workflows/check.yml', 'name: joined'],
  ]);
  assert.equal(workflows('joined'), git('rev-parse', 'joined'));
});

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

test('a live integration owner keeps its marker and a dead owner can be replaced', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sf-integration-lock-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { path: marker } = acquireIntegrationLock(dir, { pid: 41, token: 'live' });
  assert.equal(acquireIntegrationLock(dir, { pid: 42, token: 'blocked', isAlive: pid => pid === 41 }), null);
  assert.equal(JSON.parse(readFileSync(marker, 'utf8')).token, 'live');

  const lock = acquireIntegrationLock(dir, { pid: 42, token: 'new', isAlive: () => false });
  assert.equal(existsSync(marker), false);
  assert.equal(JSON.parse(readFileSync(lock.path, 'utf8')).token, 'new');
  releaseIntegrationLock(lock);
  assert.equal(existsSync(lock.path), false);
});

test('an old owner cannot release a replacement marker and only one live owner wins', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sf-integration-lock-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const first = acquireIntegrationLock(dir, { pid: 51, token: 'first', isAlive: () => false });
  assert.ok(first);
  assert.equal(acquireIntegrationLock(dir, { pid: 52, token: 'second', isAlive: () => true }), null);
  releaseIntegrationLock({ path: first.path, token: 'wrong' });
  assert.equal(JSON.parse(readFileSync(first.path, 'utf8')).token, 'first');
  releaseIntegrationLock(first);
  assert.equal(existsSync(first.path), false);
});

test('a slow dead-owner check cannot steal a new winner’s lock', t => {
  const dir = mkdtempSync(join(tmpdir(), 'sf-integration-race-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = acquireIntegrationLock(dir, { pid: 41 });
  let winner;
  const slow = acquireIntegrationLock(dir, { pid: 42, isAlive(pid) {
    if (pid !== 41) return true;
    releaseIntegrationLock(old);
    winner = acquireIntegrationLock(dir, { pid: 43 });
    return false;
  } });
  assert.ok(winner);
  assert.equal(slow, null);
  assert.equal(JSON.parse(readFileSync(winner.path, 'utf8')).pid, 43);
  releaseIntegrationLock(winner);
});

test('two integration processes contending for one marker produce one winner and one busy skip', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'sf-integration-lock-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const worker = join(dir, 'worker.mjs');
  const integration = JSON.stringify(pathToFileURL(pathResolve('scripts/ci/integration.mjs')).href);
  writeFileSync(worker, `
    import { acquireIntegrationLock, releaseIntegrationLock } from ${integration};
    const lock = acquireIntegrationLock(process.argv[2]);
    process.stdout.write(lock ? 'won' : 'busy');
    if (lock) setTimeout(() => { releaseIntegrationLock(lock); process.exit(0); }, 500);
  `);
  const run = () => new Promise((done, reject) => {
    const child = spawn(process.execPath, [worker, dir], { cwd: pathResolve('..'), windowsHide: true });
    let output = '', error = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { error += chunk; });
    child.once('error', reject);
    child.once('close', code => code === 0 ? done(output.trim()) : reject(Error(error || `worker exited ${code}`)));
  });
  assert.deepEqual((await Promise.all([run(), run()])).sort(), ['busy', 'won']);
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

function evidenceCache(t) {
  const root = mkdtempSync(join(tmpdir(), 'sf-evidence-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('a transient job or log read retries only that request and keeps the actual failed case', t => {
  const cache = evidenceCache(t);
  const row = { databaseId: 41, attempt: 2, workflowName: 'check', conclusion: 'failure' };
  const at = '2026-01-01T10:00:00Z';
  const step = { name: 'Validate Orchard worker Continue', startedAt: at, completedAt: at, conclusion: 'failure' };
  let views = 0, logs = 0, downloads = 0;
  const result = evidence(cache, row, (...args) => {
    if (args[0] === 'api') {
      assert.deepEqual(args, ['api', 'repos/coldshalamov/SpaceFace/actions/jobs/73/logs', '--allow-escape-sequences']);
      if (!logs++) throw Error('gh: Bad Gateway (HTTP 502)');
      return ['not ok 1 - lost pose', '# fail 1', '# cancelled 0'].map(line => at + ' ' + line).join('\n');
    }
    if (args[1] === 'view') {
      assert.deepEqual(args, ['run', 'view', '41', '--json', 'jobs']);
      if (!views++) throw Object.assign(Error('spawnSync gh'), { code: 'ETIMEDOUT' });
      return JSON.stringify({ jobs: [{ databaseId: 73, name: 'static', conclusion: 'failure', steps: [step] }] });
    }
    assert.deepEqual(args.slice(0, -1), ['run', 'download', '41', '--pattern', 'check-report-*', '--dir']);
    downloads++;
    for (const [group, total] of Object.entries({ static: 3, sim: 4, browser: 8, feel: 1 })) {
      for (let index = 1; index <= total; index++) {
        const dir = join(args.at(-1), 'check-report-' + group + (total > 1 ? '-' + index : ''), 'run');
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, 'report.json'), JSON.stringify({ group, shard: { index, total },
          commandCount: 1, results: [{ ok: true }], failingCount: 0 }));
      }
    }
  });
  assert.deepEqual([views, logs, downloads], [2, 2, 1]);
  assert.deepEqual(result, { cases: [], extra: [['check', 'static', step.name, 'lost pose']] });
  assert.deepEqual(evidence(cache, row, () => assert.fail('already cached')), result);
});

test('unavailable reads stop at two and access errors never retry or cache a result', t => {
  const cache = evidenceCache(t);
  const row = { databaseId: 42, attempt: 1, workflowName: 'all-tests', conclusion: 'success' };
  for (const [failure, limit] of [
    ['{"jobs":[]}', 2], ['', 2], [Error('connection reset by peer'), 2],
    [Object.assign(Error('Command failed: gh run view'), { status: 1, stdout: '', stderr: '' }), 2],
    [Error('Bad credentials (HTTP 401)'), 1], [Error('HTTP 403'), 1], [Error('HTTP 429'), 1],
    [Error('secondary rate limit (HTTP 503)'), 1], [Object.assign(Error('timeout'), { status: 4 }), 1],
    [Error('invalid flag'), 1],
  ]) {
    let requests = 0;
    assert.throws(() => evidence(cache, row, () => {
      requests++;
      if (failure instanceof Error) throw failure;
      return failure;
    }), failure instanceof Error ? failure : /No jobs/);
    assert.equal(requests, limit, String(failure));
    assert.deepEqual(readdirSync(cache), []);
  }
});

test('partial downloads cannot complete one another or populate the evidence cache', t => {
  const cache = evidenceCache(t), dirs = [];
  const row = { databaseId: 43, attempt: 1, workflowName: 'all-tests', conclusion: 'success' };
  assert.throws(() => evidence(cache, row, (...args) => {
    if (args[1] === 'view') return '{"jobs":[{"conclusion":"success"}]}';
    const dir = args.at(-1);
    dirs.push(dir);
    for (let i = 1; i <= 14; i++) {
      if ((i === 1) !== (dirs.length === 1)) continue;
      mkdirSync(join(dir, 'failures-' + i));
      writeFileSync(join(dir, 'failures-' + i, 'failures-' + i + '.jsonl'), '{"finished":true,"failed":0}');
    }
    if (dirs.length === 1) throw Error('unexpected EOF');
  }), /ENOENT.*failures-1[\\/]/);
  assert.equal(new Set(dirs).size, 2);
  assert.ok(dirs.every(dir => !existsSync(dir)));
  assert.deepEqual(readdirSync(cache), []);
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
