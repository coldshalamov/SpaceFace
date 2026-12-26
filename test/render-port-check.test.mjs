import test from 'node:test';
import assert from 'node:assert/strict';
import { select, narrow } from '../scripts/engine/render-port/check.mjs';

test('the first batch uses one file per job plus explicit tests, even with shared coverage', () => {
  const testFile = 'test/frame-truth.test.mjs';
  assert.deepEqual(select(['A0', 'A0', 'A1'], ['src/core/renderTable.js', testFile, 'test/extra.test.mjs']),
    [testFile, 'test/render-table-history.test.mjs', 'test/extra.test.mjs']);
  assert.deepEqual(select([], [testFile]), [testFile]);
  assert.deepEqual(select(['A0', 'R6'], [], true),
    [testFile, 'test/input-latency-witness.test.mjs', 'test/gpu-timer-attribution.test.mjs']);
});

test('a misspelled job, external file or empty batch cannot pass', () => {
  for (const name of ['A13', 'toString', 'R10']) assert.throws(() => select([name], []), /Unknown/);
  for (const name of ['src/../else.js', '--test', 'outside.js']) assert.throws(() => select(['A2'], [name]), /owned/);
  assert.throws(() => select([], ['src/core/renderTable.js']), /Choose/);
});

test('a red batch narrows to adjacent snapshots within six isolated runs', () => {
  const commits = Array.from({length: 17}, (_, i) => i);
  for (const firstRed of commits.slice(1)) {
    const probes = [];
    const range = narrow(commits, rev => {
      probes.push(rev);
      return rev < firstRed ? 'pass' : 'same';
    });
    assert.deepEqual(range, [firstRed - 1, firstRed]);
    assert.ok(probes.length <= 6);
  }
});

test('no attribution for a stale baseline, a flaky endpoint or a different failure', () => {
  const snapshots = ['old', 'mid', 'new'];
  for (const results of [['same'], ['pass','pass'], ['pass','same','unknown']]) {
    assert.equal(narrow(snapshots, () => results.shift()), null);
  }
  assert.equal(narrow(Array(18), () => assert.fail('range too long')), null);
});
