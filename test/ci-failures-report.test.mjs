// The all-tests run on GitHub must not lose results quietly: the reporter may not throw on any
// thrown value, and a shard that did not finish is named.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import failures from '../scripts/ci/failures-reporter.mjs';
import { readShards, summarize } from '../scripts/ci/failures-report.mjs';
import { SLOW_SHARDS, SLOW_TESTS, allTests, shardFiles } from '../scripts/ci/test-lanes.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const jsonLines = (text) => text.split('\n').filter(Boolean).map((line) => JSON.parse(line));

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'ci-report-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('short failure messages keep both values and bound multiline output', async () => {
  const error = { message: 'wrong hull\n+ actual - expected\n\n+ 27\n- 93\n' + 'extra'.repeat(2000) };
  const event = { type: 'test:complete', data: { file: 'a.test.mjs', details: { passed: false, error } } };
  const [line] = await Array.fromAsync(failures([event]));
  assert.equal(JSON.parse(line).message, 'wrong hull | + 27 | - 93');
  error.message = '[fresh] ' + 'path/'.repeat(65) + '\nnode:internal/modules/run_main:123\ntriggerUncaughtException(\n^\nError: missing model';
  const [crash] = await Array.fromAsync(failures([event]));
  assert.match(JSON.parse(crash).message, /Error: missing model/);
});

test('the reporter records a failure whatever was thrown, then says it finished', async () => {
  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  const bare = Object.create(null);
  const thrown = [
    { toString: null },
    { message: { toString: 1, valueOf: 1 } },
    bare,
    { message: bare },
    { get message() { throw new Error('no'); } },
    { get cause() { throw new Error('no'); } },
    revoked.proxy,
    Symbol('a symbol'),
  ];
  async function* events() {
    for (const [i, error] of thrown.entries()) {
      yield { type: 'test:complete', data: { file: join(root, 'test/x.test.mjs'), name: `case ${i}`, details: { passed: false, error } } };
    }
  }
  const out = [];
  for await (const line of failures(events())) out.push(JSON.parse(line));
  assert.deepEqual(out.pop(), { finished: true, failed: thrown.length });
  assert.deepEqual(out.map((row) => row.name), thrown.map((_, i) => `case ${i}`));
  assert.ok(out.every((row) => row.file.endsWith('test/x.test.mjs') && typeof row.message === 'string'));
});

test('a thrown value with no text form no longer ends the run', (t) => {
  const dir = tempDir(t);
  writeFileSync(join(dir, 'a.test.mjs'), "import { test } from 'node:test';\n"
    + "test('unprintable', () => { throw { toString: null }; });\n");
  writeFileSync(join(dir, 'b.test.mjs'), "import { test } from 'node:test';\n"
    + "test('runs afterwards', () => { console.log('fixture noise'); throw new Error('after'); });\n");
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const reporter = (name) => `--test-reporter=${new URL(`../scripts/ci/${name}`, import.meta.url).href}`;
  // CI and local reporters must not lose the last failure on force-exit.
  const run = spawnSync(process.execPath, ['--test', '--test-concurrency=1', '--test-force-exit',
    reporter('failures-reporter.mjs'), '--test-reporter-destination=list.jsonl',
    '--test-reporter=dot', '--test-reporter-destination=stdout',
    reporter('progress-reporter.mjs'), '--test-reporter-destination=stderr',
    reporter('../test-kit/brief.mjs'), '--test-reporter-destination=brief.txt',
    'a.test.mjs', 'b.test.mjs'], { cwd: dir, env, encoding: 'utf8', timeout: 60000 });
  assert.equal(run.status, 1, run.stderr);
  const brief = readFileSync(join(dir, 'brief.txt'), 'utf8');
  assert.match(brief, /FAIL a\.test\.mjs.*unprintable/);
  assert.match(brief, /FAIL b\.test\.mjs.*runs afterwards\s+after/);
  assert.doesNotMatch(brief, /fixture noise/);
  const rows = jsonLines(readFileSync(join(dir, 'list.jsonl'), 'utf8'));
  assert.deepEqual(rows.map((row) => row.name ?? row), ['unprintable', 'runs afterwards', { finished: true, failed: 2 }]);
  for (const line of ['start a.test.mjs', 'end a.test.mjs', 'start b.test.mjs', 'end b.test.mjs']) {
    assert.ok(run.stderr.includes(line), `${line} missing from:\n${run.stderr}`);
  }
});

test('the report names every shard that did not finish, and fails for it', (t) => {
  const dir = tempDir(t);
  const failure = JSON.stringify({ file: 'test/red.test.mjs', name: 'red', message: 'no' });
  writeFileSync(join(dir, 'failures-1.jsonl'), '{"finished":true,"failed":0}\n');
  // Shard 2's machine died (no list). Shard 3 stopped part way, in the middle of a line.
  writeFileSync(join(dir, 'failures-3.jsonl'), `${failure}\n{"file":"test/half`);

  const read = readShards(dir, 3);
  assert.deepEqual(read.unfinished.map((u) => u.shard), [2, 3]);
  assert.deepEqual(read.failures.map((row) => row.file), ['test/red.test.mjs']);
  assert.match(summarize(read, 3).text, /2 of 3 shards did not finish: 2, 3/);

  writeFileSync(join(dir, 'known.json'), '{}');
  const cli = (shards) => spawnSync(process.execPath, [join(root, 'scripts/ci/failures-report.mjs'),
    `--shards=${shards}`, `--dir=${dir}`, `--out=${join(dir, 'all.jsonl')}`, `--known=${join(dir, 'known.json')}`],
  { encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } });
  assert.equal(cli(1).status, 0, 'one finished shard with no failures passes');
  assert.equal(cli(3).status, 1);
  assert.deepEqual(jsonLines(readFileSync(join(dir, 'all.jsonl'), 'utf8')), [JSON.parse(failure)]);

  writeFileSync(join(dir, 'failures-2.jsonl'), '{"finished":true,"failed":0}\n');
  writeFileSync(join(dir, 'failures-3.jsonl'), '{"finished":true,"failed":0}\n');
  assert.equal(cli(3).status, 0);
});

test('a known failure is shown with its reason and only a new one fails the report', () => {
  const known = {
    'test/old.test.mjs': { owner: 'flight', reason: 'the turn is too wide', tests: ['turns', 'case', 'case'] },
  };
  const row = (file, name, message = 'no') => ({ file, name, message });
  const report = (failures, unfinished = []) => summarize({ failures, unfinished }, 14, known);
  const old = [row('test/old.test.mjs', 'turns', 'hull 41'), row('test/old.test.mjs', 'case'), row('test/old.test.mjs', 'case')];

  const same = report(old);
  assert.equal(same.ok, true);
  assert.match(same.text, /0 new failing tests/);
  assert.match(same.text, /3 known failing tests in 1 files\n- test\/old\.test\.mjs \(flight\): the turn is too wide\n {2}- turns: hull 41/);

  // Another test in the same file, the whole file crashing, or one more case of a listed name.
  for (const extra of [row('test/old.test.mjs', 'lands'), row('test/old.test.mjs', 'test/old.test.mjs'), row('test/old.test.mjs', 'case'), row('test/b.test.mjs', 'turns')]) {
    const worse = report([...old, extra]);
    assert.equal(worse.ok, false);
    assert.match(worse.text, new RegExp(`1 new failing tests in 1 files\\n- ${extra.file}\\n {2}- ${extra.name}: no`));
  }

  const better = report(old.slice(1));
  assert.equal(better.ok, true, 'a repaired test is not a failure');
  assert.match(better.text, /1 known failures did not fail.*\n- test\/old\.test\.mjs: turns/);

  const cut = report(old.slice(1), [{ shard: 3, why: 'no list' }]);
  assert.equal(cut.ok, false);
  assert.doesNotMatch(cut.text, /did not fail/, 'a missing shard proves nothing about its tests');
});

test('every known failure has a reason, an owner and a test file that exists', () => {
  const known = JSON.parse(readFileSync(join(root, 'scripts/ci/known-failures.json'), 'utf8'));
  for (const [file, { owner, reason, tests, ...rest }] of Object.entries(known)) {
    assert.ok(existsSync(join(root, file)), `${file} is gone: take it off the list`);
    assert.ok(owner && reason && tests.length, `${file} needs an owner, a reason and its test names`);
    assert.deepEqual(rest, {}, file);
  }
});

test('the workflow runs as many shards as its report expects', () => {
  const yml = readFileSync(join(root, '.github/workflows/all-tests.yml'), 'utf8');
  const matrix = yml.match(/shard: \[([\d, ]+)\]/)[1].split(',').map(Number);
  assert.deepEqual(matrix, matrix.map((_, i) => i + 1));
  assert.equal(Number(yml.match(/test-lanes\.mjs --shard=\$\{\{ matrix\.shard \}\}\/(\d+)/)[1]), matrix.length);
  assert.equal(Number(yml.match(/failures-report\.mjs --shards=(\d+)/)[1]), matrix.length);
  // Only the slow lane gets the long limit.
  assert.equal(Number(yml.match(/matrix\.shard > (\d+) && 600000/)[1]), matrix.length - SLOW_SHARDS);
});

test('the shards together run every test file once, with the long ones in the slow lane', () => {
  const files = [...SLOW_TESTS, ...Array.from({ length: 100 }, (_, i) => `test/quick-${i}.test.mjs`)];
  const shards = Array.from({ length: 14 }, (_, i) => shardFiles(i + 1, 14, files));
  assert.deepEqual(shards.flat().sort(), [...files].sort());
  assert.ok(shards.every((list) => list.length), 'an empty shard would run whatever node finds');
  assert.deepEqual(shards.slice(-SLOW_SHARDS).flat().sort(), [...SLOW_TESTS].sort());
  const renamed = [...files.slice(1), 'test/renamed.test.mjs'];
  assert.deepEqual(Array.from({ length: 14 }, (_, i) => shardFiles(i + 1, 14, renamed)).flat().sort(), [...renamed].sort(),
    'a renamed slow test costs no other test its run');
  assert.throws(() => shardFiles(15, 14, files), /--shard/);
  const all = allTests();
  assert.deepEqual(SLOW_TESTS.filter((file) => !all.includes(file)), [], 'take these off SLOW_TESTS, they are gone');
});
