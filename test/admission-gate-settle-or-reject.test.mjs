// The settle-or-reject contract for hard admission gates (design call 2026-12-06 21:55):
// a gate whose source errors must reject, and a gate whose source never settles must reject when
// the sim lane dies. The veil must never hang on a dead source. Gates live on the render's
// LoadSession, so each test uses its own fresh render object.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  registerHardAdmissionGate,
  failPendingHardAdmissionGates,
  pendingHardAdmissionGates,
  takeHardAdmissionGateFailure,
} from '../src/render/pipelineReadiness.js';

test('a hard gate over a source that errors rejects within one tick', async () => {
  const render = {};
  const sourceError = new Error('source worker died');
  registerHardAdmissionGate(render, 'test:dead-source', Promise.reject(sourceError), { fatal: true }).catch(() => {});
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(pendingHardAdmissionGates(render), 0, 'a rejected source settles its gate within one tick');
  const failure = takeHardAdmissionGateFailure(render);
  assert.ok(failure, 'the rejection is recorded as a gate failure the veil can show');
  assert.equal(failure.error, sourceError);
});

test('a hard gate over a source that never settles is rejected when the lane dies', () => {
  const render = {};
  registerHardAdmissionGate(render, 'test:hung-source', new Promise(() => {}));
  registerHardAdmissionGate(render, 'test:hung-source-2', new Promise(() => {}));
  assert.equal(pendingHardAdmissionGates(render), 2, 'both gates pend while their sources never settle');
  const failed = failPendingHardAdmissionGates(render, new Error('simulation lane failed: worker error'));
  assert.equal(failed, 2, 'every pending gate settles when the lane dies');
  assert.equal(pendingHardAdmissionGates(render), 0, 'no gate is left waiting on the dead lane');
  const failure = takeHardAdmissionGateFailure(render);
  assert.ok(failure && failure.fatal === true, 'the lane death is a fatal gate failure');
  assert.match(String(failure.error && failure.error.message), /simulation lane failed/,
    'the veil receives the lane death as the failure reason');
  assert.equal(failPendingHardAdmissionGates(render, 'again'), 0, 'a second lane-death notice finds nothing left to fail');
});

test('a render with no session yet fails nothing and does not throw', () => {
  assert.equal(failPendingHardAdmissionGates(null, 'no render'), 0);
});
