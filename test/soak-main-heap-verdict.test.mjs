import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeSoakStatus, sustainedMainHeapVerdict } from '../scripts/soak.mjs';

const minute = 60_000;
const MB = 1048576;
const at = (elapsedMinutes, megabytes) => ({ wallMs: elapsedMinutes * minute, cdpHeapBytes: megabytes * MB });
const minutes = [10, 45, 80, 119];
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
  for (const rows of [missing, truncated]) {
    const result = sustainedMainHeapVerdict(rows, 120);
    assert.match(result.detail, /CDP main heap samples/);
    assert.deepEqual(status(result), { verdict: 'FAIL', exitCode: 1 });
  }
});
