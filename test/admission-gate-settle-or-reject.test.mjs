// The settle-or-reject contract for hard admission gates (design call 2026-12-06 21:55):
// a gate whose source errors must reject — the veil must never hang on a dead source.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  registerHardAdmissionGate,
  failPendingHardAdmissionGates,
  pendingHardAdmissionGates,
  takeHardAdmissionGateFailure,
  clearHardAdmissionGatesForTests,
} from '../src/render/pipelineReadiness.js';

test('a hard gate over a source that errors rejects within one tick', async () => {
  clearHardAdmissionGatesForTests();
  const sourceError = new Error('source worker died');
  registerHardAdmissionGate('test:dead-source', Promise.reject(sourceError), { fatal: true }).catch(() => {});
  await Promise.resolve();
  assert.equal(pendingHardAdmissionGates(), 0, 'a rejected source settles its gate within one microtask tick');
  const failure = takeHardAdmissionGateFailure();
  assert.ok(failure, 'the rejection is recorded as a gate failure the veil can show');
  assert.equal(failure.error, sourceError);
});

test('a hard gate over a source that never settles is rejected when the lane dies', async () => {
  clearHardAdmissionGatesForTests();
  registerHardAdmissionGate('test:hung-source', new Promise(() => {}));
  registerHardAdmissionGate('test:hung-source-2', new Promise(() => {}));
  assert.equal(pendingHardAdmissionGates(), 2, 'both gates pend while their sources never settle');
  const failed = failPendingHardAdmissionGates(new Error('simulation lane failed: worker error'));
  assert.equal(failed, 2, 'every pending gate settles when the lane dies');
  assert.equal(pendingHardAdmissionGates(), 0, 'no gate is left waiting on the dead lane');
  const failure = takeHardAdmissionGateFailure();
  assert.ok(failure && /simulation lane failed/.test(String(failure.error && failure.error.message)),
    'the veil receives the lane death as the fatal gate failure reason');
});
