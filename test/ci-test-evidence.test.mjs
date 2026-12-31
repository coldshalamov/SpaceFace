import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readShards } from '../scripts/ci/failures-report.mjs';
import { failures } from '../scripts/ci/integration.mjs';
import { lookup } from '../scripts/ci/evidence/catalog.mjs';
import { describe } from '../scripts/ci/evidence/report.mjs';
import { look } from '../scripts/ci/look.mjs';

const green = 'test/green.test.mjs', red = 'test/red.test.mjs';
const jsonl = rows => rows.map(row => JSON.stringify(row)).join('\n') + '\n';
function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'sf-ci-evidence-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('an actual runner, shard upload, merge and offline lookup agree even with a failing neighbor', async t => {
  const dir = temporary(t);
  mkdirSync(join(dir, 'test'));
  const git = flag => execFileSync('git', ['rev-parse', flag], { encoding: 'utf8' }).trim();
  const sha = git('HEAD');
  const env = { ...process.env, GIT_DIR: git('--absolute-git-dir'), GITHUB_SHA: sha, GITHUB_JOB: 'test',
    GITHUB_RUN_ID: '31', GITHUB_RUN_ATTEMPT: '2', GITHUB_STEP_SUMMARY: '' };
  delete env.NODE_TEST_CONTEXT;
  const opts = { cwd: dir, env, encoding: 'utf8', timeout: 30000, windowsHide: true };
  const fixture = (file, body) => writeFileSync(join(dir, file), "import test from 'node:test';\n" + body);
  fixture(green, "test('one', () => {}); test('two', () => {});");
  fixture(red, "test('bad', () => { throw Error('collision'); });");
  fixture('test/partial.test.mjs', "test('ok', () => {}); test.skip('later', () => {});");
  fixture('test/empty.test.mjs', "test.todo('later');");
  const script = 'test/script.test.mjs';
  writeFileSync(join(dir, script), "import assert from 'node:assert/strict'; assert.equal(2 + 2, 4);");
  fixture('test/exit.test.mjs', "test('ok', () => {}); process.exitCode = 1;");
  fixture('test/timed.test.mjs', "test('too slow', { timeout: 25 }, () => new Promise(r => setTimeout(r, 500)));");
  const shard = (...args) => spawnSync(process.execPath, ['--test', '--test-force-exit', '--test-concurrency=2',
    '--test-reporter=' + new URL('../scripts/ci/failures-reporter.mjs', import.meta.url).href,
    '--test-reporter-destination=failures-1.jsonl', '--test-reporter=dot', '--test-reporter-destination=stdout',
    '--test-reporter=' + new URL('../scripts/ci/progress-reporter.mjs', import.meta.url).href,
    '--test-reporter-destination=stderr', ...args], opts);
  const run = shard(green, red, 'test/partial.test.mjs', 'test/empty.test.mjs', script, 'test/exit.test.mjs', 'test/timed.test.mjs');
  assert.equal(run.status, 1, run.stderr);
  assert.match(run.stderr, /end test\/green\.test\.mjs/);
  const bytes = readFileSync(join(dir, 'failures-1.jsonl'), 'utf8');
  const end = JSON.parse(bytes.trim().split('\n').at(-1));
  const { unknown, ...confirmed } = end.results;
  assert.deepEqual(confirmed, { sha, run: 31, attempt: 2, shard: 1, passed: { [green]: 2 } }, bytes);
  assert.deepEqual(unknown['test/partial.test.mjs'], { skipped: 1 });
  assert.deepEqual(unknown['test/empty.test.mjs'], { todo: 1 });
  assert.ok(['no_summary', 'empty'].includes(unknown[script]), bytes);
  // The integration gate still consumes precisely the failure lines.
  for (let n = 1; n <= 14; n++) {
    const p = join(dir, 'failures-' + n);
    mkdirSync(p);
    writeFileSync(join(p, 'failures-' + n + '.jsonl'), n === 1 ? bytes : '{"finished":true,"failed":0}\n');
  }
  const gate = failures(dir, 'all-tests');
  assert.equal(gate.length, end.failed);
  assert.ok(gate.some(([file, name]) => file === red && name === 'bad'));
  const artifact = join(dir, '400');
  mkdirSync(artifact);
  const report = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/ci/failures-report.mjs', import.meta.url)),
    '--shards=1', '--out=400/all.jsonl'], opts);
  assert.equal(report.status, 1, 'a new failure still fails the report');
  assert.match(report.stdout, /collision/);
  const sample = { run: 31, runSha: sha, sha, runAttempt: 2, artifactId: 400, artifact: 'failures-all',
    branch: 'master', conclusion: 'failure' };
  writeFileSync(join(dir, 'failures-all-any-31.json'), JSON.stringify(sample));
  const read = file => look([file, '--json', '--offline', '--run=31'], { cache: dir, root: dir, client: {} }).then(JSON.parse);
  const passed = await read(green);
  assert.deepEqual(passed.testResult, { status: 'pass', passed: 2, shard: 1 });
  assert.ok(passed.cached && !JSON.stringify(passed).includes(red));
  assert.equal((await read(red)).testResult.status, 'fail');
  assert.deepEqual((await read('test/missing.test.mjs')).testResult, { status: 'unknown' });
  assert.deepEqual((await read('test/partial.test.mjs')).testResult, { status: 'unknown', shard: 1, reason: '1 skipped' });
  assert.deepEqual((await read('test/empty.test.mjs')).testResult, { status: 'unknown', shard: 1, reason: '1 todo' });
  assert.equal((await read(script)).testResult.status, 'unknown');
  const output = await look([script, '--offline', '--run=31'], { cache: dir, root: dir, client: {} });
  assert.match(output, /UNKNOWN · (File exited cleanly without a per-file test summary|Runner reported zero tests)\. · shard 1/);
  assert.equal((await read('failures')).failures.length, end.failed);
  writeFileSync(join(dir, 'failures-all-any-31.json'), JSON.stringify({ ...sample, run: 32 }));
  await assert.rejects(read(green), /does not match/);
  const filtered = shard('--test-name-pattern=one', green);
  assert.equal(filtered.status, 0, filtered.stderr);
  assert.deepEqual(readShards(dir, 1).completedShards, []);
});

test('incomplete, duplicate and mismatched evidence never confirms a test file', t => {
  const dir = temporary(t), sha = 'a'.repeat(40);
  const sample = { dir, sha, runSha: sha, run: 31, runAttempt: 2 };
  const item = { run: 31, attempt: 2, sha, shard: 1, passed: { [green]: 1 } };
  const end = { finished: true, failed: 0, results: item };
  for (const invalid of [[], [{ finished: true, failed: 0 }], [end, end], [{ ...end, failed: 2 }],
    [{ ...end, results: { ...item, shard: 2 } }], [end, {}]]) {
    writeFileSync(join(dir, 'failures-1.jsonl'), jsonl(invalid));
    assert.deepEqual(readShards(dir, 1).completedShards, []);
  }
  const result = (index, rows = []) => {
    writeFileSync(join(dir, 'all.jsonl'), jsonl([...rows, { completedShards: index, failed: rows.length }]));
    return describe(lookup(green), sample).testResult;
  };
  const status = (...args) => result(...args).status;
  const partial = { ...item, passed: {}, unknown: { [green]: { cancelled: 2 } } };
  assert.deepEqual(result([partial]), { status: 'unknown', shard: 1, reason: '2 cancelled' });
  assert.deepEqual(result([{ ...partial, attempt: 1 }]), { status: 'unknown' });
  assert.deepEqual(result([{ ...item, unknown: partial.unknown }]), { status: 'unknown' });
  assert.deepEqual(result([item, { ...partial, shard: 2 }]), { status: 'unknown' });
  assert.deepEqual(result([partial], [{ file: green, name: 'late failure' }]), { status: 'fail' });
  for (const update of [{ run: 10 }, { attempt: 1 }, { sha: 'b'.repeat(40) }, { passed: { [green]: 0 } }]) {
    assert.equal(status([{ ...item, ...update }]), 'unknown');
  }
  assert.equal(status([item, item]), 'unknown');
  assert.equal(status([item], [{ file: green, name: 'late failure' }]), 'fail');
});
