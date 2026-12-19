import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  createLoadSession,
  dropLoadSession,
  ensureLoadSession,
  getLoadSession,
  loadReport,
  noteLoadTimerExpired,
  onLoadSessionInstalled,
  replaceLoadSession,
} from '../src/core/loadSession.js';

const sourceText = fs.readFileSync(new URL('../src/core/loadSession.js', import.meta.url), 'utf8');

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

test('every session exposes the one load report, and a timed-out stage lands in it', () => {
  const a = createLoadSession();
  const b = createLoadSession({ kind: 'restore' });
  assert.equal(a.report, loadReport);
  assert.equal(b.report, loadReport);
  const row = noteLoadTimerExpired('unit-stage', 2, 1500);
  assert.deepEqual(row, { stage: 'unit-stage', ms: 1500, pending: 2 });
  assert.equal(a.report.timedOutStages[a.report.timedOutStages.length - 1], row);
  // An unnamed budget and unnamed work still record one readable row.
  assert.deepEqual(noteLoadTimerExpired('another-stage'), { stage: 'another-stage', ms: null, pending: null });
});

test('the dev line for a recorded timeout is a warning, not an error', () => {
  const calls = [];
  const previousWarn = console.warn;
  const previousError = console.error;
  console.warn = (...args) => calls.push(['warn', args.join(' ')]);
  console.error = (...args) => calls.push(['error', args.join(' ')]);
  try {
    noteLoadTimerExpired('warn-stage', 3, 2000);
  } finally {
    console.warn = previousWarn;
    console.error = previousError;
  }
  assert.deepEqual(calls.map(([kind]) => kind), ['warn'],
    'a recorded, non-fatal timeout is a warning, never an error');
  assert.match(calls[0][1], /warn-stage gave up after 2000 ms with 3 of its work units still pending/);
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

test('a swap resets the cross-layer stamps and the session pointer stays out of a dump of render state', () => {
  const state = { render: {} };
  const owner = {};
  const first = ensureLoadSession(owner, state);
  first.holds.sectorShellAdmission = true;
  first.holds.sectorShellAdmissionSerial = 3;
  first.veil.holdsSim = true;
  first.paint.firstPlayableFrameAt = 9;
  const next = replaceLoadSession(owner, state, { reason: 'mode-loading' });
  assert.equal(next.paint.firstPlayableFrameAt, null);
  assert.equal(next.holds.sectorShellAdmission, false);
  assert.equal(next.holds.sectorShellAdmissionSerial, null);
  assert.equal(next.veil.holdsSim, false);
  assert.equal(state.render.loadSession, next);
  assert.equal(Object.keys(state.render).includes('loadSession'), false);
});

// The 12 names the render state used to carry as forwarding views are gone from src/: every reader
// goes through the session (render code) or reads state.render.loadSession.<group>.<field> (sim
// code, which may not import render modules).
test('no deleted render-state key survives in src/', () => {
  const OLD = [
    'openingFirstPicturePhase', 'sectorShellAdmissionSerial', 'flightVeilHoldsSim', 'pipelinePrecompileReady',
    'openingCookLedger', 'requiredPackageAdmission', 'openingGraphPublicationFrozen', 'deferNoncriticalMeshStreaming',
    'openingVfxFrozen',
  ];
  const root = new URL('../src/', import.meta.url);
  const hits = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const next = new URL(entry.name + (entry.isDirectory() ? '/' : ''), dir);
      if (entry.isDirectory()) { walk(next); continue; }
      if (!/.(m?js)$/.test(entry.name)) continue;
      const text = fs.readFileSync(next, 'utf8');
      for (const key of OLD) {
        const re = new RegExp('\.' + key + '\b');
        if (re.test(text)) hits.push(next.pathname.split('/src/')[1] + ' ' + key);
      }
      if (/render??.(sectorShellAdmission|firstPlayableFrameAt)/.test(text)) hits.push(next.pathname.split('/src/')[1] + ' render.<stamp>');
    }
  };
  walk(root);
  assert.deepEqual(hits, [], 'render-state forwarding views are deleted; read the LoadSession group field instead');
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


// ---- LOAD-17: the session is the verdict its subscribers follow ----------------------------------

test('a session tells its subscribers about real progress, submission, failure and abort', () => {
  const session = createLoadSession({ kind: 'launch' });
  const heard = [];
  session.subscribe((type, owner, detail) => { assert.equal(owner, session); heard.push([type, detail]); });
  session.veil.work.sequence++;
  session.veil.work.sequence++;
  session.veil.work.sequence = session.veil.work.sequence; // no change, no step
  assert.equal(session.verdict.step, 2);
  session.paint.firstPlayableFrameAt = 40;
  session.paint.firstPlayableFrameAt = 41; // the receipt is announced once
  assert.equal(session.verdict.submittedAt, 41);
  assert.equal(session.fail({ code: 'X', blocking: 'Compiling shaders' }), true);
  assert.equal(session.fail({ code: 'Y' }), false, 'one fatal verdict');
  session.abort('retry');
  session.veil.work.sequence++;
  session.paint.firstPlayableFrameAt = null; session.paint.firstPlayableFrameAt = 50;
  assert.deepEqual(heard.map(([type]) => type), ['progress', 'progress', 'submitted', 'failed', 'aborted'],
    'nothing reaches a subscriber after the abort');
  assert.equal(heard[3][1].blocking, 'Compiling shaders');
});

test('the boot work meter, a settled hard gate and the stage ledger all count as one step each', () => {
  const session = createLoadSession({ kind: 'launch' });
  assert.equal(session.veil.work.accept({ serial: Number.MAX_SAFE_INTEGER, key: 'tex', kind: 'textures', completed: 1, total: 3 }), true);
  assert.equal(session.verdict.step, 1, 'an accepted unit is a step');
});

test('the blocking stage names an open hard gate in player words', () => {
  const session = createLoadSession({ kind: 'launch' });
  const gate = { name: 'post-opening-pipelines' };
  session.veil.hardGates.set(gate, gate);
  const none = { label: () => null };
  assert.equal(session.blockingStage(none), 'Compiling shaders');
  assert.equal(session.blockingStage({ label: () => 'Loading ships' }), 'Loading ships', 'an open ledger span outranks it');
  session.veil.hardGates.clear();
  assert.equal(session.blockingStage(none), null);
});

test('installing a new session tells its followers, and a renderer pointer follows a retire from outside', () => {
  const state = { mode: 'loading', render: {} };
  const owner = { state };
  const first = replaceLoadSession(owner, state, { kind: 'launch' });
  const seen = [];
  const off = onLoadSessionInstalled((next, prev) => seen.push([next, prev]));
  try {
    const retry = replaceLoadSession(null, state, { reason: 'retry', kind: 'launch' });
    assert.deepEqual(seen, [[retry, first]]);
    assert.equal(first.aborted, true);
    assert.equal(getLoadSession(owner), retry, 'the renderer stops writing into the retired session');
  } finally { off(); }
});
