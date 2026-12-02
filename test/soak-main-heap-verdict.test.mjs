import assert from 'node:assert/strict';
import test from 'node:test';
import { growthVerdict, nextSoakSampleAt, summarizeSoakStatus, sustainedMainHeapVerdict } from '../scripts/soak.mjs';

const minute = 60_000;
const MB = 1048576;
const at = (elapsedMinutes, megabytes) => ({ wallMs: elapsedMinutes * minute, cdpHeapBytes: megabytes * MB });
const minutes = [10, 45, 80, 119.5];
const series = (slope) => [at(0, 50), at(9, 250), ...minutes.map(m => at(m, 300 + (m - 10) * slope))];
const status = (heapVerdict) => summarizeSoakStatus({ fatal: null, verdicts: [heapVerdict], consoleErrors: [] });

test('a full soak fails above the post-warm-up main heap limit', () => {
  const leaky = sustainedMainHeapVerdict(series(0.625), 120);
  assert.equal(leaky.slopeMBPerMin, 0.625);
  assert.deepEqual(status(leaky), { verdict: 'FAIL', exitCode: 1 });
});

test('heap growth during warm-up does not count and the limit is inclusive', () => {
  const atLimit = sustainedMainHeapVerdict(series(0.5), 120);
  assert.equal(atLimit.slopeMBPerMin, 0.5);
  assert.deepEqual(status(atLimit), { verdict: 'PASS', exitCode: 0 });
  assert.equal(sustainedMainHeapVerdict(series(0.625), 10), null);
});

test('a full soak rejects missing or prematurely stopped CDP heap data', () => {
  const missing = minutes.map(m => ({ wallMs: m * minute, heapMB: 200 }));
  const truncated = [10, 20, 30, 40].map(m => at(m, 200));
  const lateStart = [10.6, 45, 80, 119.5].map(m => at(m, 200));
  const almostComplete = [10, 45, 80, 119.49].map(m => at(m, 200));
  for (const rows of [missing, truncated, lateStart, almostComplete]) {
    const result = sustainedMainHeapVerdict(rows, 120);
    assert.match(result.detail, /CDP main heap samples/);
    assert.deepEqual(status(result), { verdict: 'FAIL', exitCode: 1 });
  }
});

test('sampling follows 30-second wall slots and skips missed slots after a long beat', () => {
  const start = 200_000;
  assert.equal(nextSoakSampleAt(start, start), start + 30_000);
  assert.equal(nextSoakSampleAt(start, start + 30_100), start + 60_000);
  assert.equal(nextSoakSampleAt(start, start + 87_000), start + 90_000);
});

test('growth uses the first three and most recent sixty elapsed minutes with irregular samples', () => {
  const data = [[0, 90], [0.5, 95], [1, 100], [2.5, 105], [3, 900], [60, 800],
    [61, 161], [72, 172], [90, 190], [105, 205], [120, 220]];
  const verdict = growthVerdict(data.map(([time, heapMB]) => ({ wallMs: time * minute, heapMB })),
    'heapMB', { ceilingAbs: 2 });
  assert.equal(verdict.first, 97.5);
  assert.equal(verdict.verdict, 'ok (watch)');
  assert.match(verdict.detail, /slope \+1\.000\/min over 5 samples/);
});
