import assert from 'node:assert/strict';
import test from 'node:test';
import { summarizeSoakStatus } from '../scripts/soak.mjs';

const healthy = {
  fatal: null,
  verdicts: [{ key: 'cdpHeapMB', verdict: 'ok' }],
  consoleErrors: [],
};

test('a recorded console error fails an otherwise healthy soak', () => {
  for (const text of ['worker failed to load a resource', '(empty console error)']) {
    const summary = summarizeSoakStatus({ ...healthy, consoleErrors: [{ text, count: 1 }] });
    assert.deepEqual(summary, { verdict: 'FAIL', exitCode: 1 });
  }
});

test('soak completion still reports clean passes and fatal or growth failures', () => {
  assert.deepEqual(summarizeSoakStatus(healthy), { verdict: 'PASS', exitCode: 0 });
  assert.deepEqual(summarizeSoakStatus({ ...healthy, fatal: { reason: 'browser disconnected', at: 100 } }),
    { verdict: 'FAIL', exitCode: 1 });
  assert.deepEqual(summarizeSoakStatus({ ...healthy, verdicts: [{ key: 'cdpHeapMB', verdict: 'FAIL' }] }),
    { verdict: 'FAIL', exitCode: 1 });
});
