// L10 trial (EMBER-NIGHT, LOAD-16): captureEntries/capturePending/waitForCaptured
// consume a single current requirement view per drive; only live changes recapture;
// duplicate waits on one target attach to the first waiter's binding/outcome.
// Before the fix every capturePending() rescanned the pending set and minted a new
// frozen plan, and every waitForCaptured() re-aggregated Promise.all over the captured
// entries (plus its own deadline race), so an unchanged wake paid N scans + N waiters
// for the same target. Card-trial mapping, derived from the tracker in
// pipelineReadiness.js: "target" = a captured plan, "binding" = its captured entries
// snapshot, "matching picture" = those entries' completions settling, "delayed
// required mesh" = a subject whose prepare promise is still pending, "superseded
// session" = a waiter's stale() gate / a plan captured under a previous generation,
// "restore on same canvas" = pre-restore owners aborting (GPU_RESIDENCY_OWNER_INACTIVE)
// while the same tracker keeps serving post-restore admissions, and "no-render
// completion" = a wait settling from prepare-promise resolution alone (the tracker
// has no render-drive input; uploads resolve behind the veil without a present).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGpuResidencyAdmissionTracker } from '../src/render/pipelineReadiness.js';

const flush = () => new Promise((resolve) => { setImmediate(resolve); });

function rig() {
  const gates = new Map();
  const tracker = createGpuResidencyAdmissionTracker((subject) => gates.get(subject).promise);
  function admit(name, options = {}) {
    const subject = { name };
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
    gates.set(subject, { promise, resolve, reject });
    const completion = tracker.prepare(subject, options);
    return { subject, completion, resolve, reject };
  }
  return { tracker, admit };
}

function track(promise) {
  const state = { settled: 0 };
  promise.then(() => { state.settled += 1; }, () => { state.settled += 1; });
  return state;
}

test('unchanged wake builds the requirement view once (capturePending identity)', async () => {
  const { tracker, admit } = rig();
  const a = admit('mesh-a');
  const b = admit('mesh-b');
  await flush();
  const first = tracker.capturePending();
  const second = tracker.capturePending();
  const third = tracker.capturePending();
  assert.equal(second, first, 'same plan object on an unchanged wake: one view build, zero rescans');
  assert.equal(third, first);
  assert.equal(first.pendingCount, 2);
  assert.equal(first.watermark, 2);
  // A foreign plan is still refused at the captured-plan boundary.
  await assert.rejects(tracker.waitForCaptured({ watermark: 2 }), /captured admission plan/);
  a.resolve({ resident: true });
  b.resolve({ resident: true });
  await Promise.all([a.completion, b.completion]);
});

test('live changes recapture exactly once, then memoize again', async () => {
  const { tracker, admit } = rig();
  const a = admit('mesh-a');
  const b = admit('mesh-b');
  await flush();
  const plan1 = tracker.capturePending();
  assert.equal(plan1.pendingCount, 2);

  // Live change 1: a new admission lands.
  const c = admit('mesh-c');
  const plan2 = tracker.capturePending();
  assert.notEqual(plan2, plan1, 'an add invalidates the view');
  assert.equal(plan2.pendingCount, 3);
  assert.equal(plan2.watermark, 3);
  assert.equal(tracker.capturePending(), plan2, 'unchanged again: no rebuild');

  // Live change 2: an admission settles and leaves the pending set.
  a.resolve({ resident: true });
  await a.completion;
  const plan3 = tracker.capturePending();
  assert.notEqual(plan3, plan2, 'a settle-delete invalidates the view');
  assert.equal(plan3.pendingCount, 2);
  assert.equal(plan3.watermark, 3, 'watermark tracks admissions, not settles');
  assert.equal(tracker.capturePending(), plan3);

  b.resolve({ resident: true });
  c.resolve({ resident: true });
  await Promise.all([b.completion, c.completion]);
});

test('duplicate waits on one target share the first binding and settle once', async () => {
  const { tracker, admit } = rig();
  const a = admit('mesh-a');
  const b = admit('mesh-b');
  await flush();
  const plan = tracker.capturePending();
  const first = tracker.waitForCaptured(plan);
  const second = tracker.waitForCaptured(plan);
  const firstState = track(first);
  const secondState = track(second);
  // A distinct target (subject-scoped plan) keeps its own waiter/outcome.
  const distinct = tracker.waitForCaptured(tracker.captureSubjects([a.subject]));
  await flush();
  assert.equal(firstState.settled, 0, 'no early settle before the captured entries complete');
  assert.equal(secondState.settled, 0);

  a.resolve({ resident: true });
  b.resolve({ resident: true });
  const [firstResult, secondResult, distinctResult] = await Promise.all([first, second, distinct]);
  assert.equal(firstState.settled, 1);
  assert.equal(secondState.settled, 1);
  assert.equal(secondResult, firstResult, 'duplicate plain waits attach to the same outcome');
  assert.deepEqual(firstResult, { watermark: 2, capturedCount: 2, remainingCount: 0 });
  assert.notEqual(distinctResult, firstResult, 'a distinct target does not join the shared waiter');
  assert.equal(distinctResult.capturedCount, 1);

  // After settle the shared slot is freed: a fresh wait computes a fresh result.
  const rewired = await tracker.waitForCaptured(plan);
  assert.notEqual(rewired, firstResult);
  assert.deepEqual(rewired, { watermark: 2, capturedCount: 2, remainingCount: 0 });
});

test('a timeout waiter keeps its own deadline and never imposes it on duplicates', async () => {
  const { tracker, admit } = rig();
  const mesh = admit('required-mesh');
  await flush();
  const plan = tracker.capturePending();
  const timed = tracker.waitForCaptured(plan, { timeoutMs: 25 });
  const plain = tracker.waitForCaptured(plan);
  const plainState = track(plain);
  const timedResult = await timed;
  assert.equal(timedResult.timedOut, true);
  assert.equal(timedResult.capturedCount, 1);
  await flush();
  assert.equal(plainState.settled, 0, 'the plain duplicate did not inherit the timeout');
  mesh.resolve({ resident: true });
  const plainResult = await plain;
  assert.equal(plainResult.timedOut, undefined);
  assert.equal(plainResult.capturedCount, 1);
});

test('delayed required mesh: an uncaptured later picture does not settle the wait', async () => {
  const { tracker, admit } = rig();
  const mesh = admit('required-mesh');
  await flush();
  const plan = tracker.capturePending();
  assert.equal(plan.pendingCount, 1);
  const wait = tracker.waitForCaptured(plan);
  const state = track(wait);

  // Admissions after capture are not part of this plan ("non-matching picture").
  const late = admit('late-extra');
  const other = admit('other-extra');
  late.resolve({ resident: true });
  await late.completion;
  await flush();
  assert.equal(state.settled, 0, 'resolving a subject outside the capture does not settle its waiter');

  mesh.resolve({ resident: true });
  const result = await wait;
  assert.equal(state.settled, 1);
  assert.equal(result.capturedCount, 1, 'only the captured mesh counts');
  assert.equal(result.remainingCount, 1, 'the still-pending uncaptured admission remains');
  other.resolve({ resident: true });
  await other.completion;
});

test('superseded session: stale waiters settle as superseded without serving the new plan', async () => {
  const { tracker, admit } = rig();
  const oldMesh = admit('old-mesh');
  await flush();
  const oldPlan = tracker.capturePending();
  let superseded = false;
  const staleWait = tracker.waitForCaptured(oldPlan, { stale: () => superseded });
  const plainWait = tracker.waitForCaptured(oldPlan);

  // The session is replaced: a fresh admission and a fresh requirement view.
  const fresh = admit('fresh-mesh');
  const newPlan = tracker.capturePending();
  assert.notEqual(newPlan, oldPlan);
  assert.equal(newPlan.pendingCount, 2);
  const newWait = tracker.waitForCaptured(newPlan);
  const newState = track(newWait);
  // A waiter already-stale at entry settles superseded at once (before semantics).
  const immediate = await tracker.waitForCaptured(newPlan, { stale: () => true });
  assert.equal(immediate.superseded, true);
  assert.equal(immediate.capturedCount, 2);

  superseded = true;
  oldMesh.resolve({ resident: true });
  await oldMesh.completion;
  const staleResult = await staleWait;
  assert.equal(staleResult.superseded, true, 'post-completion stale recheck, as before');
  assert.equal(staleResult.capturedCount, 1);
  const plainResult = await plainWait;
  assert.equal(plainResult.superseded, undefined, 'the plain duplicate is unaffected by the stale gate');
  assert.equal(plainResult.capturedCount, 1);
  assert.equal(plainResult.remainingCount, 1, 'the new session admission is still pending');
  await flush();
  assert.equal(newState.settled, 0, 'old-session completion does not resolve new-session waits');

  fresh.resolve({ resident: true });
  const newResult = await newWait;
  assert.equal(newResult.capturedCount, 2);
  assert.equal(newResult.superseded, undefined);
  assert.equal(newResult.remainingCount, 0);
});

test('restore on the same canvas: aborted owners settle their waiters, fresh work recaptures', async () => {
  const { tracker, admit } = rig();
  let active = true;
  const oldMesh = admit('pre-restore-mesh', { isActive: () => active });
  oldMesh.completion.catch(() => {});
  await flush();
  const oldPlan = tracker.capturePending();
  const oldWait = tracker.waitForCaptured(oldPlan);
  const oldState = track(oldWait);

  // Context restore: the captured owner goes inactive and its upload aborts, the
  // same rejection the renderer's residency owner gate raises on a dead context.
  const abort = Object.assign(new Error('Authored GPU residency owner became inactive'), {
    name: 'AbortError', code: 'GPU_RESIDENCY_OWNER_INACTIVE',
  });
  active = false;
  oldMesh.reject(abort);
  await assert.rejects(oldWait, (error) => error === abort);
  assert.equal(oldState.settled, 1, 'the pre-restore waiter settles once, by rejection');

  const restoredEmpty = tracker.capturePending();
  assert.notEqual(restoredEmpty, oldPlan, 'settle-deletes on restore invalidate the view');
  assert.equal(restoredEmpty.pendingCount, 0);

  // Post-restore admissions on the same tracker/canvas serve a fresh view.
  const freshMesh = admit('post-restore-mesh', { isActive: () => active });
  active = true;
  const freshPlan = tracker.capturePending();
  assert.equal(freshPlan.pendingCount, 1);
  assert.equal(freshPlan.watermark, 2);
  const freshWait = tracker.waitForCaptured(freshPlan);
  freshMesh.resolve({ resident: true });
  const freshResult = await freshWait;
  assert.deepEqual(freshResult, { watermark: 2, capturedCount: 1, remainingCount: 0 });
});

test('no-render completion: the wait settles from prepare resolution alone', async () => {
  const { tracker, admit } = rig();
  const mesh = admit('required-mesh');
  await flush();
  const plan = tracker.capturePending();
  const wait = tracker.waitForCaptured(plan);
  const state = track(wait);
  await flush();
  assert.equal(state.settled, 0, 'pending while the required mesh is delayed');
  // No render/drive call exists in this API: resolving the admission is the
  // completion carrier (behind the veil, uploads finish without a present).
  mesh.resolve({ resident: true });
  const result = await wait;
  assert.equal(state.settled, 1);
  assert.deepEqual(result, { watermark: 1, capturedCount: 1, remainingCount: 0 });
});

test('duplicate capture: the first of two captured completions never settles the wait', async () => {
  const { tracker, admit } = rig();
  const a = admit('mesh-a');
  const b = admit('mesh-b');
  await flush();
  const plan = tracker.capturePending();
  const first = tracker.waitForCaptured(plan);
  const duplicate = tracker.waitForCaptured(plan);
  const firstState = track(first);
  const duplicateState = track(duplicate);

  a.resolve({ resident: true });
  await a.completion;
  await flush();
  assert.equal(firstState.settled, 0, 'the first of two captured completions cannot open the gate');
  assert.equal(duplicateState.settled, 0, 'nor settle a duplicate wait on the same capture');

  b.resolve({ resident: true });
  const [firstResult, duplicateResult] = await Promise.all([first, duplicate]);
  assert.equal(firstState.settled, 1);
  assert.equal(duplicateState.settled, 1);
  assert.equal(duplicateResult, firstResult);
  assert.deepEqual(firstResult, { watermark: 2, capturedCount: 2, remainingCount: 0 });
});
