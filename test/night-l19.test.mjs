// L19 (LOAD-21): one actual queue submission is one shared promise —
// consumers of the same submit function share its issue and its one
// completion drain, and the cache entry retires at settle so resubmission
// is fresh work; failure and device loss settle every consumer with no
// spin and the queue then recovers. No signal surface: no live caller
// passes admission.signal. Pacing literals and device-check refcount
// unchanged. Inventory: 7 tests (pacing literals; shared submission with
// joiner guard; distinct submissions; failure recovery; serial device
// loss; device-check refcount; flight-upload loss).
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  COOK_PACE_BUDGET_MS,
  COOK_PACE_MAX_UNITS,
  createCookQueuePaceDebt,
  deviceBudgetRemaining,
  makeGpuQueueSubmitter,
  scheduleDeviceCheck,
  submitFlightUpload,
} from '../src/render/gpuQueuePace.js';
import {
  ADMISSION_SLICE_HARD_MS,
  ADMISSION_SLICE_MIN_ITEMS,
  ADMISSION_SLICE_TARGET_MS,
  HEAVY_ADMISSION_EVENTUAL_SKIP,
  admissionSliceOverHardLimit,
  shouldContinueAdmissionSlice,
  shouldStartHeavyAdmission,
} from '../src/render/admissionSliceBudget.js';

const tickSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function serialHarness() {
  let lost = false, drains = 0;
  const gl = { getExtension: () => null, isContextLost: () => lost, flush() {} };
  const renderer = { getContext: () => gl, extensions: { get: () => null } };
  const submit = makeGpuQueueSubmitter(renderer, { paceQueue: async () => { drains++; } });
  return {
    submit,
    drains: () => drains,
    lose: () => { lost = true; },
    restore: () => { lost = false; },
  };
}

test('pacing decisions keep their traced literals', () => {
  assert.equal(ADMISSION_SLICE_TARGET_MS, 6);
  assert.equal(ADMISSION_SLICE_HARD_MS, 12);
  assert.equal(ADMISSION_SLICE_MIN_ITEMS, 1);
  assert.equal(HEAVY_ADMISSION_EVENTUAL_SKIP, 2);
  assert.equal(shouldContinueAdmissionSlice({ startedAtMs: 0, nowMs: 10, itemsDone: 0 }), true);
  assert.equal(shouldContinueAdmissionSlice({ startedAtMs: 0, nowMs: 6.5, itemsDone: 1 }), false);
  assert.equal(shouldContinueAdmissionSlice({ startedAtMs: 0, nowMs: 1, itemsDone: 1 }), true);
  assert.equal(shouldContinueAdmissionSlice({
    unlimited: true, startedAtMs: 0, nowMs: 50, itemsDone: 8,
  }), true);
  assert.equal(admissionSliceOverHardLimit({ startedAtMs: 0, nowMs: 7, hardMs: 8 }), false);
  assert.equal(admissionSliceOverHardLimit({ startedAtMs: 0, nowMs: 9, hardMs: 8 }), true);
  assert.equal(shouldStartHeavyAdmission(21), true);
  assert.equal(shouldStartHeavyAdmission(33.3), false);
  assert.equal(deviceBudgetRemaining({ started: Infinity, queries: 3, bytes: 0 }), 5);
  assert.equal(deviceBudgetRemaining({ started: Infinity, queries: 8, bytes: 0 }), 0);
  assert.equal(deviceBudgetRemaining({ started: Infinity, queries: 0, bytes: 2 * 1024 * 1024 }), 0);
  assert.equal(COOK_PACE_BUDGET_MS, 24);
  assert.equal(COOK_PACE_MAX_UNITS, 8);
  const debt = createCookQueuePaceDebt();
  for (let i = 0; i < COOK_PACE_MAX_UNITS - 1; i++) debt.note(0);
  assert.equal(debt.due(), false);
  debt.note(0);
  assert.equal(debt.due(), true);
  debt.clear();
  assert.equal(debt.due(), false);
  debt.note(COOK_PACE_BUDGET_MS);
  assert.equal(debt.due(), true);
});

test('two consumers of one submission share one issue and one drain, both settle', async () => {
  const h = serialHarness();
  const gate = deferred();
  let issues = 0;
  const work = async () => { issues++; await gate.promise; return 'shared-result'; };
  const a = h.submit(work);
  const b = h.submit(work);
  await Promise.resolve();
  assert.equal(issues, 1, 'the shared submission issued once for both consumers');
  // A divergent joiner never inherits the creator's active verdict, and
  // its skip neither settles nor drains the shared submission.
  assert.deepEqual(await h.submit(work, { isActive: () => false }),
    { skipped: true, reason: 'owner-inactive' });
  assert.equal(issues, 1);
  gate.resolve();
  assert.deepEqual(await Promise.all([a, b]), ['shared-result', 'shared-result']);
  assert.equal(issues, 1);
  assert.equal(h.drains(), 1, 'completion drain retired once for the one submission');
  // The cache entry retired at settle: resubmitting the same function is new work.
  assert.equal(await h.submit(work), 'shared-result');
  assert.equal(issues, 2);
  assert.equal(h.drains(), 2);
});

test('distinct submissions still issue and drain separately (ordinary route unchanged)', async () => {
  const h = serialHarness();
  let a = 0, b = 0;
  const pa = h.submit(async () => { a++; return 'a'; });
  const pb = h.submit(async () => { b++; return 'b'; });
  assert.deepEqual(await Promise.all([pa, pb]), ['a', 'b']);
  assert.equal(a, 1);
  assert.equal(b, 1);
  assert.equal(h.drains(), 2);
});

test('submission failure settles every waiter with the same error, then recovers', async () => {
  const h = serialHarness();
  const fault = new Error('driver submission failed');
  let fail = true, issues = 0;
  const work = async () => {
    issues++;
    if (fail) throw fault;
    return 'recovered';
  };
  const a = h.submit(work);
  const b = h.submit(work);
  await Promise.all([
    assert.rejects(a, error => error === fault),
    assert.rejects(b, error => error === fault),
  ]);
  assert.equal(issues, 1, 'the failing submission issued once');
  assert.equal(h.drains(), 1, 'its prefix drain ran once; no waiter leaked unsignaled');
  fail = false;
  assert.equal(await h.submit(work), 'recovered');
  assert.equal(issues, 2);
  assert.equal(h.drains(), 2);
});

test('device loss settles queued shared consumers without issuing, draining, or spinning', async () => {
  const h = serialHarness();
  const gate = deferred();
  const held = h.submit(() => gate.promise);
  await Promise.resolve();
  let issues = 0;
  const work = async () => { issues++; return 'never'; };
  const a = h.submit(work);
  const b = h.submit(work);
  h.lose();
  gate.resolve();
  await held;
  const skipped = { skipped: true, contextLost: true, reason: 'WebGL context lost before submission' };
  assert.deepEqual(await a, skipped);
  assert.deepEqual(await b, skipped);
  assert.equal(issues, 0);
  assert.equal(h.drains(), 1, 'only the already-running holder drained');
  await tickSleep(25);
  assert.equal(issues, 0, 'no poll loop re-issued lost work');
  assert.equal(h.drains(), 1);
  h.restore();
  assert.equal(await h.submit(work), 'never');
  assert.equal(issues, 1, 'the queue recovers after the loss');
  assert.equal(h.drains(), 2);
});

test('device-check registrations of one check share one entry and retire at the last cancel', async () => {
  const gl = { isContextLost: () => false };
  let runs = 0;
  const check = () => { runs++; };
  const cancelA = scheduleDeviceCheck(gl, check, 0);
  const cancelB = scheduleDeviceCheck(gl, check, 0);
  cancelA();
  let sentinelRuns = 0;
  await new Promise(resolve => scheduleDeviceCheck(gl, () => { sentinelRuns++; resolve(); }, 0));
  assert.equal(runs, 1, 'the surviving registration still runs the shared check once');
  assert.equal(sentinelRuns, 1);

  const cancelC = scheduleDeviceCheck(gl, check, 0);
  const cancelD = scheduleDeviceCheck(gl, check, 0);
  cancelC();
  cancelC();
  cancelD();
  let tailRuns = 0;
  await new Promise(resolve => scheduleDeviceCheck(gl, () => { tailRuns++; resolve(); }, 0));
  assert.equal(runs, 1, 'a fully cancelled shared check never runs');
  assert.equal(tailRuns, 1);

  // A stale cancel from a consumed registration must not remove fresh work.
  const cancelF = scheduleDeviceCheck(gl, check, 0);
  cancelB();
  let tail2Runs = 0;
  await new Promise(resolve => scheduleDeviceCheck(gl, () => { tail2Runs++; resolve(); }, 0));
  assert.equal(runs, 2, 'the fresh registration ran despite the stale cancel');
  assert.equal(tail2Runs, 1);
  cancelF();
});

test('device loss aborts queued flight uploads once, with no spin, then recovers', async () => {
  let lost = false;
  const handlers = {};
  const gl = { isContextLost: () => lost, flush() {}, getExtension: () => null };
  const canvas = {
    addEventListener: (type, fn) => { handlers[type] = fn; },
    removeEventListener: () => {},
  };
  const renderer = { getContext: () => gl, domElement: canvas, properties: {}, info: {} };
  let issues = 0;
  const a = submitFlightUpload(renderer, () => { issues++; return 'a'; });
  const b = submitFlightUpload(renderer, () => { issues++; return 'b'; });
  lost = true;
  handlers.webglcontextlost?.();
  await Promise.all([
    assert.rejects(a, { name: 'AbortError' }),
    assert.rejects(b, { name: 'AbortError' }),
  ]);
  assert.equal(issues, 0, 'lost-context uploads never issued');
  await tickSleep(25);
  assert.equal(issues, 0, 'no re-poll issued the uploads after loss');
  lost = false;
  assert.equal(await submitFlightUpload(renderer, () => { issues++; return 'back'; }), 'back');
  assert.equal(issues, 1, 'uploads work again on the restored context');
});
