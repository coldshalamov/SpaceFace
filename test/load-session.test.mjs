import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  LOAD_SESSION_BRIDGE_KEYS,
  bindLoadSessionBridge,
  createLoadSession,
  dropLoadSession,
  ensureLoadSession,
  getLoadSession,
  replaceLoadSession,
} from '../src/render/loadSession.js';

const sourceText = fs.readFileSync(new URL('../src/render/loadSession.js', import.meta.url), 'utf8');

test('the module is pure: no Three.js, no DOM, no timers', () => {
  assert.doesNotMatch(sourceText, /setTimeout|setInterval|from 'three'|\bdocument\b|\bwindow\b/);
});

test('every session has the same shape, so reads stay monomorphic', () => {
  const a = createLoadSession();
  const b = createLoadSession({ kind: 'restore', keepGpu: true });
  assert.deepEqual(Object.keys(a), Object.keys(b));
  for (const group of ['picture', 'opening', 'promises', 'holds', 'paint', 'roster', 'census', 'veil']) {
    assert.deepEqual(Object.keys(a[group]), Object.keys(b[group]), group);
  }
  assert.equal(a.holds.firstFlightDeferred, true);
  assert.equal(b.kind, 'restore');
  assert.equal(b.keepGpu, true);
});

test('getLoadSession finds the session from a state, a renderer and a render object', () => {
  const state = { render: {} };
  const owner = { state };
  const session = ensureLoadSession(owner, state);
  assert.equal(getLoadSession(state), session);
  assert.equal(getLoadSession(owner), session);
  assert.equal(getLoadSession(state.render), session);
  assert.equal(getLoadSession(null), null);
  // A bare render object adopts a session on first read, and keeps it.
  const bare = {};
  assert.equal(getLoadSession(bare), getLoadSession(bare));
  // A renderer carries a render() method: it must not be mistaken for render state.
  assert.equal(getLoadSession({ render() {}, _loadSession: session }), session);
});

test('replaceLoadSession aborts the old session whole and runs its cleanups', () => {
  const state = { render: {} };
  const owner = {};
  const first = ensureLoadSession(owner, state);
  let released = 0;
  let closed = 0;
  first.holds.graphPublicationGate = { resolveRelease() { released += 1; } };
  first.roster.arrivalIter = { return() { closed += 1; } };
  first.paint.task = () => {};
  first.paint.scheduled = true;
  const seen = [];
  first.onAbort((reason) => seen.push(reason));
  const second = replaceLoadSession(owner, state, { reason: 'mode-loading', generation: 7, kind: 'launch' });
  assert.notEqual(second, first);
  assert.equal(first.aborted, true);
  assert.equal(first.disposed, true);
  assert.equal(first.signal.aborted, true);
  assert.equal(first.isActive(), false);
  assert.equal(second.isActive(), true);
  assert.equal(released, 1);
  assert.equal(closed, 1);
  assert.equal(first.paint.task, null);
  assert.deepEqual(seen, ['mode-loading']);
  assert.equal(owner._loadSession, second);
  assert.equal(state.render.loadSession, second);
  assert.equal(second.generation, 7);
  // A late write from a captured continuation lands on the detached session only.
  first.picture.plan = { late: true };
  assert.equal(second.picture.plan, null);
  // abort is idempotent and a late onAbort fires at once.
  assert.equal(first.abort('again'), false);
  const late = [];
  first.onAbort((reason) => late.push(reason));
  assert.deepEqual(late, ['mode-loading']);
});

test('keepGpu carries the cooked picture but not ready, owner or phase', () => {
  const state = { render: {} };
  const owner = {};
  const first = ensureLoadSession(owner, state);
  const plan = { compileSubjects: [] };
  const receipt = { ok: true };
  first.picture.plan = plan;
  first.picture.receipt = receipt;
  first.picture.envFrozen = true;
  first.picture.ready = true;
  first.picture.owner = { serial: 1 };
  first.picture.phase = { stage: 'x' };
  first.promises.openingSubmission = Promise.resolve();
  first.holds.sectorShellAdmission = true;
  first.paint.firstPlayableFrameAt = 12;
  const next = replaceLoadSession(owner, state, { reason: 'mode-loading', keepGpu: true });
  assert.equal(next.keepGpu, true);
  assert.equal(next.picture.plan, plan);
  assert.equal(next.picture.receipt, receipt);
  assert.equal(next.picture.envFrozen, true);
  assert.equal(next.picture.ready, false);
  assert.equal(next.picture.owner, null);
  assert.equal(next.picture.phase, null);
  assert.equal(next.promises.openingSubmission, null);
  assert.equal(next.holds.sectorShellAdmission, false);
  assert.equal(next.paint.firstPlayableFrameAt, null);
  const plain = replaceLoadSession(owner, state, { reason: 'mode-loading' });
  assert.equal(plain.picture.plan, null);
  assert.equal(plain.picture.envFrozen, false);
});

test('dropLoadSession aborts and leaves a blank live session', () => {
  const state = { render: {} };
  const owner = {};
  const first = ensureLoadSession(owner, state);
  const blank = dropLoadSession(owner, state, 'renderer-disposed');
  assert.equal(first.aborted, true);
  assert.equal(first.abortReason, 'renderer-disposed');
  assert.equal(blank.isActive(), true);
  assert.equal(getLoadSession(owner), blank);
});

test('the bridge forwards the cross-layer keys with no copy and resets on a swap', () => {
  const state = { render: { firstPlayableFrameAt: 5 } };
  const owner = {};
  const first = ensureLoadSession(owner, state);
  // A value written before the bridge existed is adopted once.
  assert.equal(first.paint.firstPlayableFrameAt, 5);
  for (const key of LOAD_SESSION_BRIDGE_KEYS) {
    assert.equal(Object.prototype.hasOwnProperty.call(state.render, key), true, key);
  }
  state.render.sectorShellAdmission = true;
  state.render.sectorShellAdmissionSerial = 3;
  state.render.flightVeilHoldsSim = true;
  assert.equal(first.holds.sectorShellAdmission, true);
  assert.equal(first.veil.holdsSim, true);
  first.paint.firstPlayableFrameAt = 9;
  assert.equal(state.render.firstPlayableFrameAt, 9);
  replaceLoadSession(owner, state, { reason: 'mode-loading' });
  assert.equal(state.render.firstPlayableFrameAt, null);
  assert.equal(state.render.sectorShellAdmission, false);
  assert.equal(state.render.sectorShellAdmissionSerial, null);
  assert.equal(state.render.flightVeilHoldsSim, false);
  // Binding twice does not stack views.
  const before = Object.getOwnPropertyDescriptor(state.render, 'firstPlayableFrameAt').get;
  bindLoadSessionBridge(state.render);
  assert.equal(Object.getOwnPropertyDescriptor(state.render, 'firstPlayableFrameAt').get, before);
  // The session pointer itself stays out of a clone or dump of render state.
  assert.equal(Object.keys(state.render).includes('loadSession'), false);
});

test('sectorLoad: retarget, cancel by owner, promote to arrival, parent abort cascades', () => {
  const session = createLoadSession();
  const charge = session.sectorLoad.begin('b', { owner: 'charge' });
  const crossing = session.sectorLoad.begin('b', { owner: 'crossing' });
  const retarget = session.sectorLoad.begin('c', { owner: 'charge' });
  assert.equal(charge.signal.aborted, true);
  assert.equal(retarget.signal.aborted, false);
  assert.equal(session.sectorLoad.active('charge'), retarget);
  // A jump abort cancels only the charge lease.
  assert.equal(session.sectorLoad.cancel({ owner: 'charge', reason: 'jump-abort' }), true);
  assert.equal(retarget.signal.aborted, true);
  assert.equal(crossing.signal.aborted, false);
  assert.equal(session.sectorLoad.active('charge'), null);
  // Entering the sector moves the lease to the arrival owner.
  const recovery = session.sectorLoad.begin('d', { owner: 'recovery' });
  const promoted = session.sectorLoad.promote('d', ['charge', 'recovery']);
  assert.equal(promoted, recovery);
  assert.equal(session.sectorLoad.active('arrival'), recovery);
  assert.equal(session.sectorLoad.active('recovery'), null);
  session.abort('stalled');
  assert.equal(crossing.signal.aborted, true);
  assert.equal(recovery.signal.aborted, true);
  assert.equal(session.sectorLoad.byOwner.size, 0);
  // A lease begun after the abort is born aborted.
  assert.equal(session.sectorLoad.begin('e', { owner: 'charge' }).signal.aborted, true);
});

test('a loading swap carries the veil shown record, the running stall watch and the title hand-over gates, and nothing else of the veil', () => {
  const owner = {}; const state = { render: {} };
  const first = ensureLoadSession(owner, state);
  let stopped = 0;
  const watch = { stop() { stopped += 1; } };
  const titleGate = { name: 'title:x', generation: undefined };
  const launchGate = { name: 'foundry-hall', generation: 3 };
  Object.assign(first.veil, { shownAt: 12, shownSource: 'launch-press', shows: [{ at: 12 }], liftAt: 99, liftReason: 'first-draw', holdsSim: true, stallWatch: watch });
  first.veil.hardGates.set(titleGate, titleGate);
  first.veil.hardGates.set(launchGate, launchGate);
  const next = replaceLoadSession(owner, state, { reason: 'mode-loading' });
  assert.equal(next.veil.shownAt, 12);
  assert.equal(next.veil.stallWatch, watch, 'the watch armed at Play keeps running through the swap');
  assert.equal(stopped, 0);
  assert.deepEqual([...next.veil.hardGates.keys()], [titleGate], 'only the generation-less title gates carry');
  assert.equal(next.veil.liftAt, null);
  assert.equal(next.veil.holdsSim, false);
  dropLoadSession(owner, state, 'renderer-disposed');
  assert.equal(stopped, 1, 'a dropped session stops the watch it still owns');
});
