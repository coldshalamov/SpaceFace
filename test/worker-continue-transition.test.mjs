import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { installWorkerContinueTransition } from '../src/runtime/workerContinueTransition.js';

test('tagged Continue finalizes once, after its native restore commits', () => {
  const bus = createBus();
  const guard = createRunTransitionGuard();
  const finalized = [];
  const failures = [];
  const workerContinue = installWorkerContinueTransition(bus, {
    workerActive: () => true,
    isCurrent: guard.isCurrent,
    finalize: (payload, token) => finalized.push({ payload, token }),
  });
  installGameStartRecovery(bus, { workerContinue, failRestore: payload => failures.push(payload) });
  const previous = guard.begin('load');
  workerContinue.track(previous);
  const current = guard.begin('load');
  workerContinue.track(current);
  const commit = { slot: 'quick', continueAdmission: current.generation, restoredMotion: { tick: 30 } };
  bus.emit('save:loaded', commit);
  bus.emit('save:loaded', { slot: 'quick' });
  bus.emit('save:error', { slot: 'quick', reason: 'load_failed', continueAdmission: previous.generation });
  bus.emit('save:error', { slot: 'quick', reason: 'write_failed' });
  bus.emit('save:restoreCommitted', { ...commit, continueAdmission: previous.generation });
  assert.deepEqual(finalized, []);
  bus.emit('save:restoreCommitted', commit);
  bus.emit('save:restoreCommitted', commit);
  bus.emit('save:loaded', { slot: 'quick' });
  assert.deepEqual(finalized, [{ payload: commit, token: current }]);
  assert.deepEqual(failures, []);
});

test('untagged worker imports finalize at commit even after a successful tagged Continue', () => {
  const bus = createBus();
  const guard = createRunTransitionGuard();
  const finalized = [];
  let workerActive = false;
  const workerContinue = installWorkerContinueTransition(bus, {
    workerActive: () => workerActive,
    isCurrent: guard.isCurrent,
    finalize: (payload, token) => finalized.push({ payload, token }),
  });
  const imported = { slot: '1', restoredMotion: { tick: 80 } };
  bus.emit('save:restoreCommitted', imported);
  assert.deepEqual(finalized, [], 'main-lane saves have their own finalizer');
  workerActive = true;
  const token = guard.begin('load');
  workerContinue.track(token);
  const quick = { slot: 'quick', continueAdmission: token.generation, restoredMotion: { tick: 30 } };
  bus.emit('save:restoreCommitted', imported);
  assert.deepEqual(finalized, []);
  bus.emit('save:restoreCommitted', quick);
  assert.equal(guard.isCurrent(token), true);
  bus.emit('save:loaded', imported);
  assert.deepEqual(finalized, [{ payload: quick, token }]);
  bus.emit('save:restoreCommitted', imported);
  assert.deepEqual(finalized, [{ payload: quick, token }, { payload: imported, token: undefined }]);
});

test('a failure retires its pending Continue before a reentrant route can start', () => {
  const bus = createBus();
  const guard = createRunTransitionGuard();
  const finalized = [];
  const failures = [];
  const workerContinue = installWorkerContinueTransition(bus, {
    workerActive: () => true,
    isCurrent: guard.isCurrent,
    finalize: (payload, token) => finalized.push({ payload, token }),
  });
  installGameStartRecovery(bus, {
    workerContinue,
    failRestore(payload, token) {
      failures.push({ payload, token });
      bus.emit('save:restoreCommitted', payload);
      guard.begin('exit-to-menu');
    },
  });
  const current = guard.begin('load');
  workerContinue.track(current);
  const fault = { slot: 'quick', continueAdmission: current.generation, reason: 'load_failed', error: 'native owner superseded' };
  bus.emit('save:loaded', fault);
  bus.emit('save:error', fault);
  bus.emit('save:error', fault);
  bus.emit('save:restoreCommitted', fault);
  assert.deepEqual(failures, [{ payload: fault, token: current }]);
  assert.deepEqual(finalized, []);
});
