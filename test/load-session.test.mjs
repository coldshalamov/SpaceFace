import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  LOAD_REQUIREMENT_VERDICT_KINDS,
  createBootLedger,
  createLoadRequirement,
  createLoadSession,
  dropLoadSession,
  ensureLoadSession,
  freezeRequiredMembership,
  getLoadRequirement,
  getLoadSession,
  loadReport,
  loadTimeoutThrows,
  setLoadTimeoutThrows,
  loadRequirementSnapshot,
  loadRequirementVerdict,
  noteLoadTimerExpired,
  replaceLoadSession,
  watchOpeningHandles,
} from '../src/core/loadSession.js';
import {
  createSpeculativeQueue,
  currentResidencyContextGeneration,
  geometryGpuResident,
  gpuReceiptForGeometry,
  gpuReceiptIsCurrent,
  invalidateResidencyContextGeneration,
} from '../src/render/residencyManager.js';
import * as THREE from 'three';
import { createFlightCook } from '../src/render/flightCook.js';
import { captureFittedLife } from '../src/render/appearanceAdmissionReceipt.js';
import {
  admitRequiredOpeningShipMeshes,
  failPendingHardAdmissionGates,
  pendingFatalHardAdmissionGates,
  precompileFlightTable,
  reconcileRecordedShipUnits,
  registerHardAdmissionGate,
  registerPostOpeningPipelineGate,
  republishRequirementAfterContextReconstruction,
  takeHardAdmissionGateFailure,
  waitForFatalHardAdmissionGates,
} from '../src/render/pipelineReadiness.js';
import { applyFirstPlayablePaintRelease } from '../src/render/renderer.js';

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

test('abort releases per-load references without disturbing carried shared work', () => {
  const owner = {}; const state = { render: {} };
  const first = ensureLoadSession(owner, state);
  const sentinel = { tag: 'heavy' };
  const plan = { compileSubjects: [] };
  first.promises.pipelinePrecompile = sentinel;
  first.picture.plan = plan;
  first.opening.loadingAdmission = sentinel;
  first.opening.currentActor = sentinel;
  first.census.cookLedger = sentinel;
  first.holds.graphPublicationGate = { resolveRelease() { this.released = true; } };
  first.holds.waitForGraphPublicationRelease = () => {};
  first.veil.drain = sentinel;
  const next = replaceLoadSession(owner, state, { reason: 'mode-loading', keepGpu: true });
  assert.equal(next.picture.plan, plan, 'the carried cooked picture keeps the same shared object');
  assert.equal(first.promises.pipelinePrecompile, null);
  assert.equal(first.picture.plan, null);
  assert.equal(first.opening.loadingAdmission, null);
  assert.equal(first.opening.currentActor, null);
  assert.equal(first.census.cookLedger, null);
  assert.equal(first.holds.graphPublicationGate, null);
  assert.equal(first.holds.waitForGraphPublicationRelease, null);
  assert.equal(first.veil.drain, null);
});

test('a shared opening handle re-watched by the next session settles under that session only', async () => {
  let now = 1000;
  const ledger = createBootLedger(() => now);
  const owner = {}; const state = { render: {} };
  const first = ensureLoadSession(owner, state);
  let settle;
  const shared = new Promise((resolve) => { settle = resolve; });
  first.promises.pipelinePrecompile = shared;
  watchOpeningHandles(first, ledger);
  assert.deepEqual(ledger.open(), ['pipelinePrecompile']);
  const second = replaceLoadSession(owner, state, { reason: 'mode-loading' });
  assert.deepEqual(ledger.open(), [], 'the dead session\'s wait is closed at supersede');
  second.promises.pipelinePrecompile = shared;
  watchOpeningHandles(second, ledger);
  assert.deepEqual(ledger.open(), ['pipelinePrecompile'], 'the shared wait reopens under the live session');
  now += 100;
  settle();
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(ledger.open(), [], 'the shared settlement closes the live span');
  assert.equal(second.veil.work.sequence, 1, 'only the live session is credited with the progress');
  assert.equal(first.veil.work.sequence, 0, 'the dead session\'s late settlement is a no-op');
});

// ---- LOAD-16 arrival requirement: the one cancellable reveal verdict ----

test('requirement freezes unique weighted membership and counts each completion once', () => {
  const session = createLoadSession();
  const frozen = freezeRequiredMembership([
    [{ id: 'ship:1', weight: 2, unstampedOk: true }, { id: 'leaf:a' }],
    [{ id: 'ship:1', weight: 9 }, { id: 'sector:s1' }],
  ]);
  assert.deepEqual(frozen.map((unit) => unit.id), ['ship:1', 'leaf:a', 'sector:s1'],
    'membership is the unique union of the live recipe groups');
  assert.equal(frozen[0].weight, 2, 'the first declaration wins; duplicates never re-weight');
  const requirement = createLoadRequirement(session, {
    generation: 7, arrival: 's1', contextEpoch: 3, units: frozen, stage: 'shader-compile',
  });
  assert.equal(session.requirement, requirement);
  assert.equal(requirement.completeUnit('ship:1'), true);
  assert.equal(requirement.completeUnit('ship:1'), false, 'a duplicate completion counts once');
  const progress = requirement.progress();
  assert.equal(progress.completedUnits, 1);
  assert.equal(progress.requiredUnits, 3);
  assert.equal(progress.completedWeight, 2);
  assert.equal(progress.requiredWeight, 4);
  assert.equal(progress.ratio, 0.5);
  assert.equal(progress.label, 'Compiling shaders');
  assert.deepEqual(LOAD_REQUIREMENT_VERDICT_KINDS, ['pending', 'ready', 'retry', 'back']);
});

test('paused presentation completes preparation but reveal waits for the matching submission', () => {
  const session = createLoadSession();
  const requirement = session.beginRequirement({
    generation: 11, arrival: 'foundry', contextEpoch: 5,
    units: [{ id: 'ship:1' }, { id: 'leaf:a', weight: 3 }],
    stage: 'submission',
  });
  // Frame-independent preparation: every unit completes with its GPU receipt, the picture
  // attaches, and receipts land — with no presented frame anywhere in the sequence.
  assert.equal(requirement.completeUnit('ship:1', { contextEpoch: 5 }), true);
  assert.equal(requirement.completeUnit('leaf:a', { contextEpoch: 5 }), true);
  assert.equal(requirement.markAttached({ contextEpoch: 5 }), true);
  assert.equal(requirement.noteGpuReceipt({ contextEpoch: 5 }), true);
  let view = requirement.snapshot();
  assert.equal(view.prepared, true, 'preparation settles without rendering');
  assert.equal(view.kind, 'pending', 'prepared is not revealed: the submitted frame is still owed');
  // A stale submission (previous context epoch) cannot reveal this requirement.
  assert.equal(requirement.noteSubmittedFrame({
    generation: 11, arrival: 'foundry', contextEpoch: 4, frame: 41,
  }), false);
  assert.equal(requirement.verdict().kind, 'pending');
  // The first matching submitted frame completes the verdict.
  assert.equal(requirement.noteSubmittedFrame({
    generation: 11, arrival: 'foundry', contextEpoch: 5, frame: 42,
  }), true);
  view = requirement.snapshot();
  assert.equal(view.kind, 'ready');
  assert.equal(view.submitted.frame, 42);
});

test('stale GPU receipts are rejected and a replaced context invalidates them', () => {
  const session = createLoadSession();
  const requirement = createLoadRequirement(session, {
    generation: 1, arrival: 's', contextEpoch: 1,
    units: [{ id: 'leaf:a' }, { id: 'leaf:b' }],
  });
  assert.equal(requirement.completeUnit('leaf:a', { contextEpoch: 1 }), true);
  assert.equal(requirement.completeUnit('leaf:b', { contextEpoch: 99 }), false,
    'a receipt from another epoch never counts');
  assert.equal(requirement.progress().completedUnits, 1);
  assert.equal(requirement.invalidateReceipts(2), 1, 'the epoch-1 receipt is invalidated');
  assert.equal(requirement.progress().completedUnits, 0);
  assert.equal(requirement.completeUnit('leaf:a', { contextEpoch: 1 }), false,
    'the invalidated receipt stays rejected under the new epoch');
  assert.equal(requirement.completeUnit('leaf:a', { contextEpoch: 2 }), true);
});

test('a fatal required unit routes to Retry with its stage label', () => {
  const session = createLoadSession();
  const requirement = createLoadRequirement(session, {
    generation: 2, arrival: 's', contextEpoch: 0,
    units: [{ id: 'leaf:a' }, { id: 'leaf:b' }], stage: 'submission',
  });
  requirement.completeUnit('leaf:a', { contextEpoch: 0 });
  assert.equal(requirement.failUnit('leaf:b', new Error('touch skipped'), 'shader-compile'), true);
  const verdict = requirement.verdict();
  assert.equal(verdict.kind, 'retry');
  assert.equal(verdict.stage, 'shader-compile');
  assert.equal(verdict.label, 'Compiling shaders');
  assert.equal(verdict.failure.unitId, 'leaf:b');
  assert.match(verdict.failure.message, /touch skipped/);
  assert.equal(requirement.snapshot().prepared, false);
});

test('stalled required work routes to Retry with its stage label, never a timed release', () => {
  const session = createLoadSession();
  const requirement = createLoadRequirement(session, {
    generation: 3, arrival: 's', contextEpoch: 0,
    units: [{ id: 'sector:s' }], stage: 'root-enumeration',
  });
  const changes = [];
  requirement.subscribe(view => changes.push([view.kind, view.label]));
  assert.equal(requirement.noteStall('root-enumeration'), true);
  assert.equal(requirement.completeUnit('sector:s', { contextEpoch: 0 }), false);
  assert.equal(session.preparedForRun(3, 's', 0), false);
  assert.deepEqual(changes, [['retry', 'Finding the scene']]);
  const verdict = requirement.verdict();
  assert.equal(verdict.kind, 'retry');
  assert.equal(verdict.stage, 'root-enumeration');
  assert.equal(verdict.label, 'Finding the scene');
  assert.match(verdict.failure.message, /stalled/);
});

test('Back verdicts back and a cancelled join releases only its own interest', async () => {
  const first = createLoadSession();
  const second = createLoadSession();
  const units = [{ id: 'leaf:a' }];
  const reqA = createLoadRequirement(first, { generation: 1, arrival: 's', contextEpoch: 0, units });
  const reqB = createLoadRequirement(second, { generation: 1, arrival: 's', contextEpoch: 0, units });
  let resolveShared;
  const shared = new Promise((resolve) => { resolveShared = resolve; });
  reqA.subscribeUnit('leaf:a', shared, { receipt: { contextEpoch: 0 } });
  reqB.subscribeUnit('leaf:a', shared, { receipt: { contextEpoch: 0 } });
  assert.equal(reqA.cancel('back'), true);
  assert.equal(reqA.verdict().kind, 'back');
  assert.equal(reqB.verdict().kind, 'pending', 'the other session keeps its interest');
  resolveShared({ drawnLeafIds: ['a'] });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(reqA.progress().completedUnits, 0, 'the cancelled join never completes');
  assert.equal(reqB.progress().completedUnits, 1, 'the surviving join completes from the same work');
  // A per-subscription release behaves the same way.
  const third = createLoadSession();
  const reqC = createLoadRequirement(third, { generation: 1, arrival: 's', contextEpoch: 0, units });
  let resolveC;
  const release = reqC.subscribeUnit('leaf:a', new Promise((resolve) => { resolveC = resolve; }), { receipt: { contextEpoch: 0 } });
  release();
  resolveC({});
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(reqC.progress().completedUnits, 0);
  assert.equal(reqC.verdict().kind, 'pending', 'releasing interest is not a verdict');
});

test('Again reuses unchanged resources and redoes only what failed or went stale', () => {
  const session = createLoadSession();
  const requirement = createLoadRequirement(session, {
    generation: 4, arrival: 's', contextEpoch: 1,
    units: [{ id: 'leaf:a' }, { id: 'leaf:b' }, { id: 'leaf:c' }],
    stage: 'submission',
  });
  requirement.completeUnit('leaf:a', { contextEpoch: 1 });
  requirement.completeUnit('leaf:b', { contextEpoch: 1 });
  requirement.failUnit('leaf:c', new Error('context pressure'), 'submission');
  assert.equal(requirement.verdict().kind, 'retry');
  assert.equal(requirement.retry(), 2, 'both unchanged completions are reused');
  assert.equal(requirement.progress().completedUnits, 2);
  assert.equal(requirement.verdict().kind, 'pending');
  requirement.completeUnit('leaf:c', { contextEpoch: 1 });
  requirement.markAttached({ contextEpoch: 1 });
  requirement.noteGpuReceipt({ contextEpoch: 1 });
  assert.equal(requirement.noteSubmittedFrame({ generation: 4, arrival: 's', contextEpoch: 1 }), true);
  assert.equal(requirement.verdict().kind, 'ready');
  // Under a replaced context the same receipts are NOT reused.
  const next = createLoadSession();
  const fresh = createLoadRequirement(next, {
    generation: 4, arrival: 's', contextEpoch: 1,
    units: [{ id: 'leaf:a' }, { id: 'leaf:b' }],
  });
  fresh.completeUnit('leaf:a', { contextEpoch: 1 });
  fresh.failUnit('leaf:b', new Error('lost'), 'submission');
  assert.equal(fresh.retry({ contextEpoch: 2 }), 0, 'epoch-1 receipts do not survive a context replacement');
  assert.equal(fresh.progress().completedUnits, 0);
});

test('subscribing before enqueue and reconciling already-completed units both feed progress', async () => {
  const session = createLoadSession();
  const requirement = createLoadRequirement(session, {
    generation: 5, arrival: 's', contextEpoch: 0,
    units: [{ id: 'ship:1', unstampedOk: true }, { id: 'sector:s' }, { id: 'leaf:a' }],
  });
  let resolveLeaf;
  const leafWork = new Promise((resolve) => { resolveLeaf = resolve; });
  const unsubscribe = requirement.subscribeUnit('leaf:a', leafWork, {
    accept: (value) => Array.isArray(value?.drawnLeafIds) && value.drawnLeafIds.includes('a'), receipt: { contextEpoch: 0 },
  });
  assert.equal(typeof unsubscribe, 'function');
  assert.equal(requirement.declareUnits([{ id: 'leaf:late' }]), 1, 'expansion is open until freeze');
  requirement.freeze();
  assert.equal(requirement.declareUnits([{ id: 'leaf:too-late' }]), 0, 'frozen membership never grows');
  assert.equal(requirement.reconcileUnits(['ship:1', { id: 'sector:s', receipt: { contextEpoch: 0 } }]), 2,
    'already-completed units reconcile without new work');
  resolveLeaf({ drawnLeafIds: ['a'] });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(requirement.progress().completedUnits, 3);
  assert.equal(requirement.progress().requiredUnits, 4);
});

test('presenter helpers read the live verdict from a session or its state, with no handles', () => {
  const state = { render: {} };
  const owner = {};
  const session = ensureLoadSession(owner, state);
  assert.equal(loadRequirementSnapshot(session), null, 'no requirement yet reads as null');
  assert.equal(loadRequirementVerdict(state), null);
  const requirement = session.beginRequirement({
    generation: 9, arrival: 's', contextEpoch: 0,
    units: [{ id: 'leaf:a' }], stage: 'texture-upload',
  });
  assert.equal(getLoadRequirement(state), requirement);
  assert.equal(loadRequirementSnapshot(state).label, 'Loading pictures');
  assert.equal(loadRequirementVerdict(owner).kind, 'pending');
  requirement.completeUnit('leaf:a', { contextEpoch: 0 });
  requirement.markAttached({ contextEpoch: 0 });
  requirement.noteGpuReceipt({ contextEpoch: 0 });
  requirement.noteSubmittedFrame({ generation: 9, arrival: 's', contextEpoch: 0 });
  assert.equal(loadRequirementVerdict(state).kind, 'ready');
  assert.equal(session.cancelRequirement('back'), true);
  assert.equal(loadRequirementVerdict(session).kind, 'back');
  assert.equal(session.invalidateRequirementReceipts(1), 1,
    'the epoch-0 stamped leaf reverts under the new epoch');
});

test('a superseded session requirement can never reveal', () => {
  const state = { render: {} };
  const owner = {};
  const first = ensureLoadSession(owner, state);
  const stale = first.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 0, units: [{ id: 'leaf:a' }],
  });
  stale.completeUnit('leaf:a', { contextEpoch: 0 });
  stale.markAttached({ contextEpoch: 0 });
  stale.noteGpuReceipt({ contextEpoch: 0 });
  replaceLoadSession(owner, state, { reason: 'mode-loading' });
  assert.equal(stale.isCurrent(), false);
  assert.equal(stale.verdict().kind, 'back', 'a replaced launch reads back, never ready');
  assert.equal(stale.noteSubmittedFrame({ generation: 1, arrival: 's', contextEpoch: 0 }), false);
});

test('requirement subscribe pushes verdict changes and failure carries the real code', () => {
  const session = createLoadSession();
  const requirement = session.beginRequirement({
    generation: 7, arrival: 's', contextEpoch: 1, units: [{ id: 'leaf:a' }, { id: 'leaf:b' }],
  });
  const seen = [];
  const off = requirement.subscribe((view) => seen.push(view.kind));
  requirement.completeUnit('leaf:a', { contextEpoch: 1 });
  assert.deepEqual(seen, ['pending'], 'a completion pushes without any frame poll');
  requirement.markAttached({ contextEpoch: 1 });
  requirement.noteGpuReceipt({ contextEpoch: 1 });
  requirement.completeUnit('leaf:b', { contextEpoch: 1 });
  assert.equal(requirement.submittedKey(), null, 'no submitted frame noted yet');
  requirement.noteSubmittedFrame({ generation: 7, arrival: 's', contextEpoch: 1, frame: 3 });
  assert.deepEqual(requirement.submittedKey(), { generation: 7, arrival: 's', contextEpoch: 1 });
  assert.equal(seen.at(-1), 'ready', 'the submitted frame pushes the ready verdict');
  off();

  const failed = session.beginRequirement({
    generation: 7, arrival: 's', contextEpoch: 1, units: [{ id: 'leaf:a' }],
  });
  failed.failUnit('leaf:a', Object.assign(new Error('texture refused'), { code: 'GPU_UPLOAD_FAILED' }), 'texture-upload');
  assert.equal(failed.snapshot().failure.code, 'GPU_UPLOAD_FAILED', 'the real code is plumbed to the pane surface');
  const codeless = session.beginRequirement({
    generation: 7, arrival: 's', contextEpoch: 1, units: [{ id: 'leaf:a' }],
  });
  codeless.failUnit('leaf:a', new Error('plain failure'), 'submission');
  assert.equal(codeless.snapshot().failure.code, null,
    'code-less work reads null; the presenter owns the one documented default');
});

test('the speculative queue is bounded, failure-isolating, and releases only its owner', async () => {
  const queue = createSpeculativeQueue({ limit: 2 });
  const ownerA = { name: 'a' };
  const ownerB = { name: 'b' };
  const ran = [];
  assert.equal(queue.enqueue(ownerA, 'a1', async (item) => { ran.push(item); }), true);
  assert.equal(queue.enqueue(ownerB, 'b1', async (item) => { ran.push(item); throw new Error('dressing failed'); }), true);
  assert.equal(queue.enqueue(ownerA, 'a2', async (item) => { ran.push(item); }), false,
    'a full queue rejects honestly instead of entering the required path');
  assert.equal(queue.snapshot().deferred, 1);
  assert.equal(queue.snapshot().retained, 1, 'the rejected entry is retained for a later drain, not dropped');
  assert.equal(queue.releaseOwner(ownerA), 2, 'only owner A pending work is released (queued + retained)');
  assert.equal(queue.pendingFor(ownerB), 1);
  await queue.drain();
  assert.deepEqual(ran, ['b1'], 'released speculative work never runs');
  assert.equal(queue.snapshot().failed, 1, 'a speculative failure is counted, never thrown into the reveal');
  assert.equal(queue.snapshot().processed, 0);
});

test('speculative overflow is retained and retried on drain; releaseOwner works mid-drain', async () => {
  const queue = createSpeculativeQueue({ limit: 1 });
  const ownerA = { name: 'a' };
  const ownerB = { name: 'b' };
  const ran = [];
  let releaseA;
  assert.equal(queue.enqueue(ownerA, 'a1', async (item) => {
    ran.push(item);
    await new Promise((resolve) => { releaseA = resolve; });
  }), true);
  assert.equal(queue.enqueue(ownerB, 'b1', async (item) => { ran.push(item); }), false,
    'the second entry overflows the bound');
  assert.equal(queue.pendingFor(ownerB), 1, 'the rejected entry is retained');
  const draining = queue.drain();
  releaseA();
  await draining;
  assert.deepEqual(ran, ['a1', 'b1'], 'the retained entry runs once a slot frees');
  assert.equal(queue.snapshot().retained, 0);

  // Mid-drain release: entries still queued (never batch-extracted) drop out.
  const queue2 = createSpeculativeQueue({ limit: 4 });
  let releaseFirst;
  queue2.enqueue(ownerA, 'first', async () => { await new Promise((resolve) => { releaseFirst = resolve; }); });
  queue2.enqueue(ownerB, 'second', async (item) => { ran.push(item); });
  const draining2 = queue2.drain();
  assert.equal(queue2.releaseOwner(ownerB), 1, 'a queued entry releases while the drain is running');
  releaseFirst();
  await draining2;
  assert.deepEqual(ran, ['a1', 'b1'], 'the released entry never runs');
});

test('replacing a requirement publishes first and retires the predecessor silently (B1)', () => {
  const session = createLoadSession();
  const prior = session.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 0, units: [{ id: 'leaf:a' }],
  });
  const seen = [];
  prior.subscribe((view) => seen.push(view.kind));
  const replacement = session.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 0, units: [{ id: 'leaf:a' }],
  });
  assert.equal(session.currentRequirement(), replacement, 'the replacement is the live requirement');
  assert.deepEqual(seen, [], 'supersession pushes no verdict to listeners — never a back');
  assert.equal(prior.snapshot().superseded, true, 'a direct reader can tell supersession from player Back');
  assert.equal(prior.snapshot().cancelled, 'superseded');
  assert.equal(prior.isCurrent(), false);
  assert.equal(replacement.isCurrent(), true);
  assert.equal(replacement.verdict().kind, 'pending');
});

test('requirement keys normalize undefined to null on every comparison (B1)', () => {
  const session = createLoadSession();
  const requirement = session.beginRequirement({
    units: [{ id: 'leaf:a' }],
  });
  assert.deepEqual(requirement.key, { generation: null, arrival: null, contextEpoch: null });
  assert.equal(requirement.matchesKey({}), true, 'an all-undefined key is the all-null key');
  assert.equal(requirement.matchesKey({ generation: undefined, arrival: undefined, contextEpoch: undefined }), true);
  assert.equal(requirement.matchesKey({ generation: 1, arrival: null, contextEpoch: null }), false);
  const concrete = session.beginRequirement({
    generation: 7, arrival: 's', contextEpoch: 2, units: [{ id: 'leaf:a' }],
  });
  assert.equal(concrete.matchesKey({ generation: 7, arrival: 's' }), false,
    'a missing field on the candidate side does not match a named key field');
});

test('submitted frames must identify themselves; receipts must be owned (B6)', () => {
  const session = createLoadSession();
  const requirement = session.beginRequirement({
    generation: 4, arrival: 's', contextEpoch: 1, units: [{ id: 'leaf:a' }],
  });
  requirement.completeUnit('leaf:a', { contextEpoch: 1 });
  assert.equal(requirement.markAttached(), false, 'attachment without a receipt proves nothing');
  assert.equal(requirement.markAttached({ contextEpoch: 2 }), false, 'another epoch\'s receipt is not owned');
  assert.equal(requirement.markAttached({ contextEpoch: 1, arrival: 'elsewhere' }), false,
    'a receipt naming another arrival is not owned');
  assert.equal(requirement.markAttached({ contextEpoch: 1 }), true);
  assert.equal(requirement.noteGpuReceipt({ generation: 9, arrival: 's', contextEpoch: 1 }), false,
    'a receipt naming another generation is not owned');
  assert.equal(requirement.noteGpuReceipt({ contextEpoch: 1 }), true);
  assert.equal(requirement.noteSubmittedFrame({}), false, 'an unidentified frame satisfies nothing');
  assert.equal(requirement.noteSubmittedFrame({ generation: 4, arrival: 's' }), false,
    'a partially identified frame satisfies nothing');
  assert.equal(requirement.verdict().kind, 'pending');
  assert.equal(requirement.noteSubmittedFrame({ generation: 4, arrival: 's', contextEpoch: 1 }), true);
  assert.equal(requirement.verdict().kind, 'ready');
});

test('invalidateReceipts is effective in the same epoch (B6 fit invalidation)', () => {
  const session = createLoadSession();
  const requirement = session.beginRequirement({
    generation: 4, arrival: 's', contextEpoch: 1, units: [{ id: 'leaf:a' }, { id: 'leaf:b' }],
  });
  requirement.completeUnit('leaf:a', { contextEpoch: 1 });
  requirement.completeUnit('leaf:b', { contextEpoch: 1 });
  requirement.markAttached({ contextEpoch: 1 });
  requirement.noteGpuReceipt({ contextEpoch: 1 });
  requirement.noteSubmittedFrame({ generation: 4, arrival: 's', contextEpoch: 1, frame: 7 });
  assert.equal(requirement.verdict().kind, 'ready');
  assert.equal(requirement.invalidateReceipts(), 2, 'same-epoch stamped receipts revert');
  const view = requirement.snapshot();
  assert.equal(view.completedUnits, 0);
  assert.equal(view.attached, false);
  assert.equal(view.receiptsReady, false);
  assert.equal(view.submitted, null, 'the submitted frame clears with the fit');
  assert.equal(view.kind, 'pending');
});

test('a retryable unit rejection stays with the retry owner, never terminal (B3)', async () => {
  const session = createLoadSession();
  const requirement = session.beginRequirement({
    generation: 4, arrival: 's', contextEpoch: 1, units: [{ id: 'leaf:a' }, { id: 'leaf:b' }],
  });
  const retryable = Object.assign(new Error('owner went inactive'), { code: 'OPENING_EXACT_OWNER_INACTIVE' });
  requirement.subscribeUnit('leaf:a', Promise.reject(retryable), {
    isRetryable: (error) => error?.code === 'OPENING_EXACT_OWNER_INACTIVE',
  });
  requirement.subscribeUnit('leaf:b', Promise.reject(new Error('touch exploded')));
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  // leaf:b failed terminally; leaf:a stayed pending for the retry owner.
  assert.equal(requirement.verdict().kind, 'retry');
  assert.equal(requirement.snapshot().failure.unitId, 'leaf:b');
  const fresh = session.beginRequirement({
    generation: 4, arrival: 's', contextEpoch: 1, units: [{ id: 'leaf:a' }],
  });
  fresh.subscribeUnit('leaf:a', Promise.reject(retryable), {
    isRetryable: (error) => error?.code === 'OPENING_EXACT_OWNER_INACTIVE',
  });
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(fresh.verdict().kind, 'pending', 'a retryable rejection alone never verdicts');
  assert.equal(fresh.progress().completedUnits, 0, 'and the unit stays pending for the second attempt');
});

test('fatal hard gates keep fatal semantics and the publication authority can await them (B4)', async () => {
  const render = { admissionRunGeneration: 7 };
  let finishHall;
  registerHardAdmissionGate(render, 'foundry-hall', new Promise((resolve) => { finishHall = resolve; }),
    { generation: 7, fatal: true });
  registerHardAdmissionGate(render, 'title:warm', new Promise(() => {}), { generation: 7, fatal: false });
  assert.equal(pendingFatalHardAdmissionGates(render, 7), 1, 'only the fatal gate counts as pending-fatal');
  assert.equal(pendingFatalHardAdmissionGates(render, 8), 0, 'another generation does not wait on it');
  const waiting = waitForFatalHardAdmissionGates(render, 7);
  finishHall();
  await waiting;

  // An ordinary (non-GPU-abort) fatal rejection is recorded as the launch
  // failure — never downgraded to best-effort.
  const boom = Object.assign(new Error('hall compile refused'), { code: 'HALL_COMPILE_FAILED' });
  registerHardAdmissionGate(render, 'foundry-hall', Promise.reject(boom), { generation: 7, fatal: true });
  await assert.rejects(waitForFatalHardAdmissionGates(render, 7), (error) => error === boom,
    'the authority throws the gate\'s own error, code preserved');
  const failure = takeHardAdmissionGateFailure(render, 7);
  assert.equal(failure.name, 'foundry-hall');
  assert.equal(failure.fatal, true);
  assert.equal(failure.error.code, 'HALL_COMPILE_FAILED');

  // A propagated gate (its own awaiter owns the rejection) is not double-recorded.
  const propagated = Promise.reject(new Error('post-opening refused'));
  propagated.catch(() => {});
  registerHardAdmissionGate(render, 'post-opening-pipelines', propagated,
    { generation: 7, fatal: true, propagated: true });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(takeHardAdmissionGateFailure(render, 7), null, 'propagated gates are owned by their awaiter');
});

test('recapture replaces membership after Retry: departed units leave, new units join (B2)', () => {
  const session = createLoadSession();
  const requirement = session.beginRequirement({
    generation: 4, arrival: 's', contextEpoch: 1,
    units: [{ id: 'leaf:a' }, { id: 'leaf:b' }, { id: 'shadow' }],
  });
  requirement.completeUnit('leaf:a', { contextEpoch: 1 });
  requirement.freeze();
  requirement.failUnit('leaf:b', new Error('touch failed'), 'submission');
  assert.equal(requirement.retry(), 1, 'leaf:a is reused on reopen');
  // Recapture names a+c+shadow (b departed, c new) under the same requirement.
  assert.equal(requirement.recaptureMembership([
    { id: 'leaf:a' }, { id: 'leaf:c' }, { id: 'shadow' },
  ]), 2, 'b leaves and c joins');
  requirement.freeze();
  const view = requirement.snapshot();
  assert.equal(view.requiredUnits, 3);
  assert.equal(view.completedUnits, 1, 'only the retained leaf:a completion counts');
  requirement.completeUnit('leaf:c', { contextEpoch: 1 });
  requirement.completeUnit('shadow', { contextEpoch: 1 });
  requirement.markAttached({ contextEpoch: 1 });
  requirement.noteGpuReceipt({ contextEpoch: 1 });
  assert.equal(requirement.noteSubmittedFrame({ generation: 4, arrival: 's', contextEpoch: 1 }), true);
  assert.equal(requirement.verdict().kind, 'ready', 'the recaptured picture can finish — b does not strand it');
});

test('a reopened requirement is carried whole across session replacement on replay (B5)', () => {
  const state = { render: {} };
  const owner = {};
  const session = ensureLoadSession(owner, state);
  const requirement = session.beginRequirement({
    generation: 2, arrival: 's', contextEpoch: 0, units: [{ id: 'leaf:a' }, { id: 'leaf:b' }],
  });
  requirement.completeUnit('leaf:a', { contextEpoch: 0 });
  requirement.failUnit('leaf:b', new Error('nope'), 'submission');
  assert.equal(requirement.retry(), 1, 'player Retry reopened it (presenter calls retry before replay)');
  const next = replaceLoadSession(owner, state, {
    reason: 'mode-loading', generation: 2, carryArrival: 's',
    carryToken: requirement.snapshot().replayToken,
  });
  assert.equal(next.requirement, requirement, 'the reopened requirement survives the session swap');
  assert.equal(requirement.isCurrent(), true);
  assert.equal(requirement.progress().completedUnits, 1, 'reused work survives replay');
  assert.equal(requirement.verdict().kind, 'pending');
});

test('a failed post-opening promise leaves the cache so Retry re-prepares (B5)', async () => {
  const render = { admissionRunGeneration: 3 };
  const session = getLoadSession(render);
  let calls = 0;
  const failed = registerPostOpeningPipelineGate(render, async () => {
    calls += 1;
    throw new Error('post-opening refused');
  });
  await assert.rejects(failed, /post-opening refused/);
  await Promise.resolve();
  assert.equal(session.promises.postOpeningPipelines, null, 'the rejected promise is discarded');
  const fresh = registerPostOpeningPipelineGate(render, async () => { calls += 1; return { ok: true }; });
  await fresh;
  assert.equal(calls, 2, 'the retry ran fresh preparation instead of re-awaiting the failure');
});

test('null-stamped receipts do not survive forced invalidation; unstamped ships do (B6)', () => {
  const session = createLoadSession();
  const requirement = session.beginRequirement({
    generation: null, arrival: null, contextEpoch: null,
    units: [{ id: 'leaf:a' }, { id: 'ship:1', unstampedOk: true }],
  });
  requirement.completeUnit('leaf:a', { contextEpoch: null });
  requirement.completeUnit('ship:1');
  requirement.markAttached({ contextEpoch: null });
  requirement.noteGpuReceipt({ contextEpoch: null });
  assert.equal(requirement.snapshot().prepared, true);
  assert.equal(requirement.invalidateReceipts(), 1, 'the null-stamped leaf receipt reverts');
  const view = requirement.snapshot();
  assert.equal(view.prepared, false);
  assert.equal(view.completedUnits, 1, 'the unstamped manifest (ship) completion is not fit evidence');
});

test('context reconstruction re-completes the stamped picture, then republishes (B6)', () => {
  const render = {};
  const live = ensureLoadSession({}, { render });
  // The REAL picture shape: stamped leaves/shadow/sector + one unstamped ship.
  const requirement = live.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 1,
    units: [
      { id: 'leaf:a' }, { id: 'shadow' }, { id: 'sector:s' },
      { id: 'ship:1', unstampedOk: true },
    ],
  });
  requirement.freeze();
  requirement.completeUnit('leaf:a', { contextEpoch: 1 });
  requirement.completeUnit('shadow', { contextEpoch: 1 });
  requirement.completeUnit('sector:s', { contextEpoch: 1 });
  requirement.completeUnit('ship:1');
  requirement.markAttached({ contextEpoch: 1 });
  requirement.noteGpuReceipt({ contextEpoch: 1 });
  assert.equal(requirement.snapshot().prepared, true);
  // Context loss + restore: epoch advances and every stamped receipt reverts.
  requirement.invalidateReceipts(2);
  const lost = requirement.snapshot();
  assert.equal(lost.prepared, false);
  assert.equal(lost.completedUnits, 1, 'only the unstamped ship completion survives');
  assert.deepEqual([...lost.revertedUnits].sort(), ['leaf:a', 'sector:s', 'shadow']);
  assert.equal(republishRequirementAfterContextReconstruction(render, 99), false,
    'a stale live epoch never republishes');
  assert.equal(requirement.snapshot().prepared, false);
  assert.equal(republishRequirementAfterContextReconstruction(render, 2), true,
    'reconstruction re-completes the reverted stamped units and republishes');
  const restored = requirement.snapshot();
  assert.equal(restored.prepared, true);
  assert.equal(restored.completedUnits, 4);
  // A never-invalidated, unfrozen requirement can never qualify.
  const fresh = live.beginRequirement({
    generation: 2, arrival: 's', contextEpoch: 2, units: [{ id: 'leaf:a' }],
  });
  fresh.completeUnit('leaf:a', { contextEpoch: 2 });
  assert.equal(republishRequirementAfterContextReconstruction(render, 2), false,
    'no invalidation marker + unfrozen membership: nothing to reconstruct');
});

test('ship admission: a missing root never completes the unit; a drawable resident does (R/B2)', async () => {
  const render = {};
  const session = ensureLoadSession({}, { render });
  const requirement = session.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 0,
    units: [
      { id: 'ship:missing', unstampedOk: true },
      { id: 'ship:resident', unstampedOk: true },
      { id: 'ship:stale', unstampedOk: true },
    ],
  });
  const drawable = {
    userData: {},
    traverse(fn) { fn({ isMesh: true, geometry: {}, material: {} }); },
  };
  const staleRoot = {
    userData: {},
    traverse(fn) { fn({ isMesh: true, geometry: {}, material: {} }); },
  };
  const entities = [
    { id: 'missing', type: 'ship', alive: true },
    { id: 'resident', type: 'ship', alive: true },
    { id: 'stale', type: 'ship', alive: true },
  ];
  await admitRequiredOpeningShipMeshes({
    entities: () => entities,
    usesResidentShip: () => false,
    retainResidentShip: () => {},
  }, {
    render,
    isActive: () => true,
    rootFor: (entity) => entity.id === 'missing' ? null : entity.id === 'resident' ? drawable : staleRoot,
    isBound: (entity) => entity.id !== 'stale',
    admit: async () => true,
  });
  assert.equal(requirement.progress().completedUnits, 1, 'only the drawable resident admission completed');
  assert.equal(requirement.snapshot().requiredUnits, 3);
  requirement.completeUnit('ship:resident', { contextEpoch: 0 });
  assert.equal(requirement.progress().completedUnits, 1, 'duplicate completion still counts once');

  // B2: evidence dies with its occupant. The same numeric id under a new
  // occupant generation must NOT reconcile from the old admission.
  session.opening.loadingAdmission = { entities: () => entities };
  entities[1].occupantGeneration = 2;
  const next = session.beginRequirement({
    generation: 2, arrival: 's', contextEpoch: 0,
    units: [{ id: 'ship:resident', unstampedOk: true }],
  });
  assert.equal(reconcileRecordedShipUnits(next, render, 0), 0,
    'stale-occupant evidence never completes the replacement ship');
  assert.equal(next.progress().completedUnits, 0);
  // A fresh actual admission under the new occupant records anew and reconciles.
  await admitRequiredOpeningShipMeshes({
    entities: () => [entities[1]],
    usesResidentShip: () => true,
    retainResidentShip: () => {},
  }, {
    render,
    isActive: () => true,
    rootFor: () => drawable,
    isBound: () => true,
    admit: async () => true,
  });
  assert.equal(next.progress().completedUnits, 1,
    'the producer bound completion to the originating (current) requirement');
});

function tableRenderer(declaredPrograms = () => []) {
  const gl = { isContextLost: () => false };
  return {
    info: {}, properties: {}, getContext: () => gl,
    domElement: { addEventListener() {}, removeEventListener() {} },
    spacefaceProgramFactory: { declaredPrograms },
    compileFlightPrograms: () => [],
  };
}

test('unnumbered flight tables cannot retire or demote numbered gates (F1)', async () => {
  const render = { admissionRunGeneration: 4 };
  const renderer = tableRenderer();
  const numbered = precompileFlightTable(renderer, render);
  delete render.admissionRunGeneration;
  const boot = precompileFlightTable(tableRenderer(), render);
  assert.equal(precompileFlightTable(renderer, render), numbered);
  const gates = [...getLoadSession(render).veil.hardGates.keys()];
  assert.ok(gates.some(g => g.promise === numbered && g.generation === 4));
  assert.equal(gates.filter(g => g.promise === numbered).length, 1);
  await Promise.all([numbered, boot]);
});

test('a same-launch mode switch rejoins the pending flight table once and owns its failure', async () => {
  const render = { admissionRunGeneration: 7 }, state = { render }, owner = { state };
  const renderer = tableRenderer(() => [{}]);
  let links = 0;
  renderer.compileFlightPrograms = () => {
    if (++links === 1) throw new Error('link failed during load');
    return [];
  };
  const first = precompileFlightTable(renderer, render);
  assert.equal(pendingFatalHardAdmissionGates(render, 7), 1);
  const next = replaceLoadSession(owner, state, { generation: 7, reason: 'mode-loading' });
  assert.equal(precompileFlightTable(renderer, render), first);
  assert.equal(precompileFlightTable(renderer, render), first);
  const pending = pendingFatalHardAdmissionGates(render, 7);
  await assert.rejects(first, /link failed during load/);
  assert.equal(links, 1);
  assert.equal(pending, 1, 'the replacement load must wait on the outstanding link');
  assert.equal(next.veil.hardGateFailure?.tableRecord, first.__flightTableRecord);
  const retry = precompileFlightTable(renderer, render);
  await retry;
  assert.equal(next.veil.hardGateFailure, null);
  replaceLoadSession(owner, state, { generation: 7, reason: 'mode-loading', keepGpu: true });
  assert.equal(precompileFlightTable(renderer, render), retry);
  assert.equal(pendingFatalHardAdmissionGates(render, 7), 0, 'a warm table adds no new wait');
  assert.equal(links, 2, 'one failed attempt and one successful retry');
});

test('late older and unnumbered gates cannot replace a newer fatal failure (F2)', async () => {
  const render = {};
  const veil = getLoadSession(render).veil;
  const reject = async generation => {
    const work = Promise.reject(new Error('launch ' + generation));
    registerHardAdmissionGate(render, 'flight-programs', work, { generation, fatal: true });
    await assert.rejects(work);
  };
  await reject(undefined);
  await reject(7);
  const first = veil.hardGateFailure;
  assert.equal(first.generation, 7);
  for (const generation of [7, 6, undefined]) {
    await reject(generation);
    assert.equal(veil.hardGateFailure, first);
    registerHardAdmissionGate(render, 'pending', new Promise(() => {}), { generation, fatal: true });
    assert.equal(failPendingHardAdmissionGates(render, 'lane stopped'), 1);
    assert.equal(veil.hardGateFailure, first);
  }
});

test('cached boot table success clears the prior table failure for its current launch (F3)', async () => {
  const render = { admissionRunGeneration: 8 };
  const veil = getLoadSession(render).veil;
  const broken = tableRenderer(() => { throw new Error('link failed'); });
  await assert.rejects(precompileFlightTable(broken, render), /link failed/);
  assert.equal(veil.hardGateFailure.generation, 8);
  delete render.admissionRunGeneration;
  const renderer = tableRenderer();
  const boot = precompileFlightTable(renderer, render);
  render.admissionRunGeneration = 8;
  assert.equal(precompileFlightTable(renderer, render), boot);
  assert.deepEqual([...veil.hardGates.keys()].map(g => g.generation), [8]);
  await boot;
  assert.equal(veil.hardGateFailure, null);
});

test('older flight table success preserves a newer tagged failure and an untagged lane failure (F3)', async () => {
  const render = { admissionRunGeneration: 9 };
  const veil = getLoadSession(render).veil;
  // Queue a real device slice so the newer factory rejection settles first.
  const older = precompileFlightTable(tableRenderer(() => [{}]), render);
  const broken = tableRenderer(() => { throw new Error('newer table'); });
  const newer = precompileFlightTable(broken, render);
  await assert.rejects(newer, /newer table/);
  assert.equal(veil.hardGateFailure.tableRecord, newer.__flightTableRecord);
  await older;
  assert.equal(veil.hardGateFailure.tableRecord, newer.__flightTableRecord);
  render.admissionRunGeneration = 10;
  const pending = precompileFlightTable(tableRenderer(), render);
  assert.equal(failPendingHardAdmissionGates(render, 'lane stopped'), 1);
  await pending;
  assert.equal(veil.hardGateFailure.error.message, 'lane stopped');
});

test('a rejected flight-table promise is evicted so Retry re-prepares (B5)', async () => {
  const gl = { isContextLost: () => false };
  let failPrograms = true;
  const renderer = {
    info: {},
    properties: {},
    domElement: { addEventListener() {}, removeEventListener() {} },
    getContext: () => gl,
    spacefaceProgramFactory: {
      declaredPrograms: () => {
        if (failPrograms) throw new Error('program factory exploded');
        return [];
      },
    },
    compileFlightPrograms: () => [],
  };
  const render = {};
  const first = precompileFlightTable(renderer, render);
  await assert.rejects(first, /program factory exploded/);
  await Promise.resolve();
  failPrograms = false;
  const second = precompileFlightTable(renderer, render);
  assert.notEqual(second, first, 'the rejected table was evicted, not re-returned');
  const ready = await second;
  assert.equal(ready.size, 0, 'Retry re-prepares a fresh table instead of re-awaiting the rejection');
});

test('flightCook.cook runs a valid fitted picture and invalidates a changed one (B6)', async () => {
  const makeCook = (lifeCurrent) => {
    const scene = new THREE.Scene();
    const root = new THREE.Group();
    scene.add(root);
    const owner = {
      _meshes: new Map([[1, root]]),
      _shadowDepthEnabled: () => false,
      _bakeEnv: () => {},
      _rosterPrewarmRoots: [],
      _earlyCrucibleWarm: null,
    };
    const state = {
      mode: 'loading', contextRestoreSeq: 0,
      render: {}, world: { currentSectorId: 's1' },
    };
    const session = ensureLoadSession(owner, state);
    session.roster.liveSectorFirstFlightIds = new Set([1]);
    const requirement = session.beginRequirement({
      generation: null, arrival: 's1', contextEpoch: 0, units: [{ id: 'sector:s1' }],
    });
    requirement.freeze();
    const gl = { isContextLost: () => false };
    const renderer = {
      info: {}, properties: {},
      initTexture: () => {},
      render: () => {},
      setRenderTarget: () => {},
      getRenderTarget: () => null,
      getContext: () => gl,
    };
    const actor = { id: 1, type: 'ship' };
    const resolve = () => actor;
    const flightCook = createFlightCook(owner, {
      state, renderer, scene, cam: {},
      captureLiveSectorCookStale: () => () => false,
      rendererGenerationIsActive: () => true,
      resolveWorldPresentationEntity: resolve,
      touchExactTargetSubjects: async () => ({ drawnLeafIds: [] }),
      mintTouchDrawableSession: () => null,
      warmOpeningShadowPipelines: async () => ({ ok: true }),
      createOpeningSpecimenCohort: () => ({ leaves: [], dispose: () => {} }),
      captureGpuPass: () => ({
        current: () => true,
        life: (subject, entity) => lifeCurrent
          ? { current: lifeCurrent }
          : captureFittedLife(state, subject, resolve, entity),
      }),
    });
    return { flightCook, requirement, state, root };
  };

  // Unchanged fitted life: the broad cook completes (this is the path the
  // repair-4 Set.prototype.some crash broke on every valid picture).
  const unchanged = makeCook(() => true);
  const done = await unchanged.flightCook.cook({ skipCompile: true, skipBuffers: true });
  assert.equal(done.skipped, false, 'a valid fitted picture cooks without throwing');
  assert.equal(unchanged.requirement.snapshot().completedUnits, 1, 'sector completion landed');

  // Swarm can rebuild the player's boundary during its final mesh drain.
  // Its first authored package replaces a resolving marker on that same root.
  const fresh = makeCook();
  fresh.state.playerId = 1;
  fresh.state.run = { kind: 'survival', phase: 'active' };
  const data = fresh.root.userData;
  data.authoredAdmissionSubstrate = true;
  data.authoredUpgradePromise = Promise.resolve().then(() => {
    delete data.authoredAdmissionSubstrate;
    data.loadoutFingerprint = 'first';
    data.playerFlightPackage = { metadata: { fitKey: 'ship_kestrel' } };
  });
  const mounted = await fresh.flightCook.cook({ skipCompile: true, skipBuffers: true });
  assert.equal(mounted.skipped, false, 'initial player publication precedes the fitted snapshot');
  assert.equal(fresh.requirement.snapshot().completedUnits, 1);

  // Fitted life changes after the first check (during the async warm window):
  // the recheck invalidates and throws instead of completing the sector.
  let calls = 0;
  const changed = makeCook(() => { calls += 1; return calls < 2; });
  changed.requirement.completeUnit('sector:s1', { contextEpoch: 0 });
  await assert.rejects(
    changed.flightCook.cook({ skipCompile: true, skipBuffers: true }),
    (error) => error?.code === 'OPENING_FIT_CHANGED');
  assert.equal(changed.requirement.snapshot().completedUnits, 0,
    'the changed fit invalidated the stamped sector completion');
  assert.equal(changed.requirement.snapshot().invalidated, true);
});

test('keep-GPU picture carry excludes ship evidence; root swap reverts completions (B2/R)', async () => {
  const render = {};
  const state = { render };
  const owner = {};
  const session = ensureLoadSession(owner, state);
  const rootA = { userData: {}, traverse(fn) { fn({ isMesh: true, geometry: {}, material: {} }); } };
  const rootB = { userData: {}, traverse(fn) { fn({ isMesh: true, geometry: {}, material: {} }); } };
  const entity = { id: 'resident', type: 'ship', alive: true, occupantGeneration: 1 };
  session.opening.loadingAdmission = {
    entities: () => [entity],
    rootFor: () => rootB,
    isBound: (_entity, root) => root === rootB,
  };
  const requirement = session.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 0,
    units: [{ id: 'ship:resident', unstampedOk: true }],
  });
  await admitRequiredOpeningShipMeshes({
    entities: () => [entity],
    usesResidentShip: () => true,
    retainResidentShip: () => {},
  }, {
    render,
    isActive: () => true,
    rootFor: () => rootA,
    isBound: () => true,
    admit: async () => true,
  });
  assert.equal(requirement.progress().completedUnits, 1, 'admitted under rootA');

  // Root swap (same occupant): reconciliation reverts the completion.
  assert.equal(reconcileRecordedShipUnits(requirement, render, 0), 0);
  assert.equal(requirement.progress().completedUnits, 0,
    'root swap invalidated the completed ship unit');

  // Re-admit under rootB, then prove keep-GPU carry drops the evidence:
  // a replacement cast reconciles nothing from the carried picture.
  await admitRequiredOpeningShipMeshes({
    entities: () => [entity],
    usesResidentShip: () => true,
    retainResidentShip: () => {},
  }, {
    render,
    isActive: () => true,
    rootFor: () => rootB,
    isBound: () => true,
    admit: async () => true,
  });
  assert.equal(requirement.progress().completedUnits, 1, 're-admitted under rootB');
  const next = replaceLoadSession(owner, state, { keepGpu: true, reason: 'mode-loading' });
  assert.equal(next.picture.shipAdmissions.size, 0,
    'ship evidence never rides the blind keep-GPU picture carry');
  const fresh = next.beginRequirement({
    generation: 2, arrival: 's', contextEpoch: 0,
    units: [{ id: 'ship:resident', unstampedOk: true }],
  });
  next.opening.loadingAdmission = session.opening.loadingAdmission;
  assert.equal(reconcileRecordedShipUnits(fresh, render, 0), 0,
    'a replacement cast inherits no admission from the carried picture');
});

// B2/R reproducer (Astra #5): a ship completed unstamped, then Retry
// transfers the requirement onto the replay session — the new capture has
// NO evidence for that ship. The transferred completion must not count.
test('Retry transfer cannot retain a proof-less ship completion (B2/R)', async () => {
  const render = {};
  const state = { render };
  const owner = {};
  const session = ensureLoadSession(owner, state);
  const root = { userData: {}, traverse(fn) { fn({ isMesh: true, geometry: {}, material: {} }); } };
  const entity = { id: 7, type: 'ship', alive: true, occupantGeneration: 1 };
  session.opening.loadingAdmission = {
    entities: () => [entity], rootFor: () => root, isBound: () => true,
  };
  const requirement = session.beginRequirement({
    generation: 1, arrival: 'a', contextEpoch: 0,
    units: [{ id: 'ship:7', unstampedOk: true }, { id: 'leaf:x' }],
  });
  await admitRequiredOpeningShipMeshes({
    entities: () => [entity], usesResidentShip: () => true, retainResidentShip: () => {},
  }, {
    render, isActive: () => true, rootFor: () => root, isBound: () => true, admit: async () => true,
  });
  assert.equal(requirement.progress().completedUnits, 1, 'ship admitted with evidence');
  requirement.completeUnit('leaf:x', { contextEpoch: 0 });
  requirement.fail('submission', new Error('boom'));
  requirement.retry();
  const next = replaceLoadSession(owner, state, {
    reason: 'mode-loading', keepGpu: true, generation: 1, carryArrival: 'a',
    carryToken: requirement.snapshot().replayToken,
  });
  assert.equal(getLoadRequirement(next), requirement, 'Retry carries whole onto the replay launch');
  assert.equal(next.picture.shipAdmissions.size, 0, 'the new capture starts with no ship evidence');
  assert.equal(requirement.progress().completedUnits, 2,
    'the transferred proof-less completion rides in — the defect window');
  requirement.adoptKey({ generation: 2, arrival: 'b', contextEpoch: 0 });
  assert.equal(requirement.progress().completedUnits, 0,
    'adoptKey reverts the ship completion that has no evidence in the new capture');
  requirement.recaptureMembership([
    { id: 'ship:7', unstampedOk: true }, { id: 'leaf:x' },
  ]);
  assert.equal(requirement.progress().completedUnits, 0,
    'recapture cannot retain a proof-less ship completion either');
});

// B5: the one-transfer allowance resets on each successful reopen — a
// second Retry after re-establishment transfers again.
test('a second Retry after re-establishment transfers again (B5)', () => {
  const render = {};
  const state = { render };
  const owner = {};
  const session = ensureLoadSession(owner, state);
  const requirement = session.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 0, units: [{ id: 'leaf:a' }],
  });
  requirement.completeUnit('leaf:a', { contextEpoch: 0 });
  requirement.fail('submission', new Error('first'));
  requirement.retry();
  const second = replaceLoadSession(owner, state, {
    reason: 'mode-loading', generation: 1, carryArrival: 's',
    carryToken: requirement.snapshot().replayToken,
  });
  assert.equal(getLoadRequirement(second), requirement, 'first Retry transfers');
  requirement.adoptKey({ generation: 2, arrival: 's', contextEpoch: 0 });
  assert.equal(requirement.snapshot().reopened, false, 'establishment consumed the reopen');
  requirement.fail('submission', new Error('second'));
  requirement.retry();
  const third = replaceLoadSession(owner, state, {
    reason: 'mode-loading', generation: 2, carryArrival: 's',
    carryToken: requirement.snapshot().replayToken,
  });
  assert.equal(getLoadRequirement(third), requirement,
    'second Retry keeps its transfer (counter reset on reopen)');
});

// B6: context reconstruction must never resurrect a ship whose admission
// was REVOKED via revertUnit — revocation provenance is separate from the
// context-recoverable receipt list.
test('reconstruction does not resurrect a revoked ship admission (B6)', () => {
  const render = {};
  const live = ensureLoadSession({}, { render });
  const requirement = live.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 1,
    units: [{ id: 'leaf:a' }, { id: 'ship:7', unstampedOk: true }],
  });
  requirement.freeze();
  requirement.completeUnit('leaf:a', { contextEpoch: 1 });
  requirement.completeUnit('ship:7');
  requirement.markAttached({ contextEpoch: 1 });
  requirement.noteGpuReceipt({ contextEpoch: 1 });
  assert.equal(requirement.snapshot().prepared, true);
  // Root-mismatch admission revocation, then a real context loss.
  requirement.revertUnit('ship:7');
  requirement.invalidateReceipts(2);
  const lost = requirement.snapshot();
  assert.deepEqual([...lost.revertedUnits], ['leaf:a'],
    'only the context-reverted stamped leaf is recoverable — the revoked ship is not listed');
  assert.equal(republishRequirementAfterContextReconstruction(render, 2), false,
    'the revoked ship blocks prepared; reconstruction cannot reissue it');
  const after = requirement.snapshot();
  assert.equal(after.completedUnits, 1, 'the stamped leaf was re-completed');
  assert.equal(after.prepared, false, 'the revoked ship stays pending for its producer');
});

// B5: `mode-loading` alone is not replay identity — the carry is bound to
// the launch generation/arrival recorded at `retry()`. An unrelated
// loading-mode replacement with a different identity cannot consume it.
test('unrelated mode-loading replacement cannot consume a Retry carry (B5)', () => {
  const make = () => {
    const render = {};
    const state = { render };
    const owner = {};
    const session = ensureLoadSession(owner, state);
    const requirement = session.beginRequirement({
      generation: 1, arrival: 'a', contextEpoch: 0, units: [{ id: 'leaf:a' }],
    });
    requirement.completeUnit('leaf:a', { contextEpoch: 0 });
    requirement.fail('submission', new Error('boom'));
    requirement.retry({ generation: 2, arrival: 'b', contextEpoch: 0 });
    return { render, state, owner, requirement };
  };
  const unrelated = make();
  const next = replaceLoadSession(unrelated.owner, unrelated.state, {
    reason: 'mode-loading', generation: 9, carryArrival: 'b',
    carryToken: unrelated.requirement.snapshot().replayToken,
  });
  assert.notEqual(getLoadRequirement(next), unrelated.requirement,
    'a different-generation loading replacement does not inherit the Retry');
  assert.equal(unrelated.requirement.snapshot().cancelled, 'superseded',
    'the uncarried requirement retires with its session');

  for (const carryGeneration of [3, 4]) {
    const successor = make();
    const replacement = replaceLoadSession(successor.owner, successor.state, {
      reason: 'mode-loading', generation: 3, carryGeneration, carryArrival: 'b',
      carryToken: successor.requirement.snapshot().replayToken,
    });
    assert.equal(getLoadRequirement(replacement), carryGeneration === 3 ? successor.requirement : null,
      'only the successor named by the replay event can bridge generations');
  }

  const intended = make();
  const replay = replaceLoadSession(intended.owner, intended.state, {
    reason: 'mode-loading', generation: 2, carryArrival: 'b',
    carryToken: intended.requirement.snapshot().replayToken,
  });
  assert.equal(getLoadRequirement(replay), intended.requirement,
    'the intended replay launch (matching generation+arrival) carries it');
});

// B6 (invalidation-first ordering): a stamped ship invalidated into the
// recoverable list and THEN rejected for its binding must lose that
// credit even though it is already pending — reconstruction must not
// re-complete it by epoch alone.
test('invalidation-first revocation removes stale recovery credit (B6)', () => {
  const render = {};
  const live = ensureLoadSession({}, { render });
  const requirement = live.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 1,
    units: [{ id: 'leaf:a' }, { id: 'ship:7', unstampedOk: true }],
  });
  requirement.freeze();
  requirement.completeUnit('leaf:a', { contextEpoch: 1 });
  // Reconciled ships carry a stamped receipt (pipelineReadiness shape).
  requirement.completeUnit('ship:7', { contextEpoch: 1 });
  requirement.markAttached({ contextEpoch: 1 });
  requirement.noteGpuReceipt({ contextEpoch: 1 });
  assert.equal(requirement.snapshot().prepared, true);
  requirement.invalidateReceipts(2);
  const lost = requirement.snapshot();
  assert.deepEqual([...lost.revertedUnits].sort(), ['leaf:a', 'ship:7'],
    'invalidation put both stamped units into the recoverable list');
  // Binding rejected AFTER invalidation: ship is already pending.
  assert.equal(requirement.revertUnit('ship:7'), false, 'nothing completed to revert');
  assert.deepEqual(requirement.snapshot().revertedUnits, ['leaf:a'],
    'revocation removed the ship\u2019s stale recovery credit');
  assert.equal(republishRequirementAfterContextReconstruction(render, 2), false,
    'reconstruction cannot resurrect the rejected ship');
  const after = requirement.snapshot();
  assert.equal(after.completedUnits, 1, 'only the leaf was re-completed');
  assert.equal(after.prepared, false, 'the rejected ship stays pending for its producer');
});

// B5: when `retry()` itself changes launch identity, stamped work from
// the old identity is invalidated even though the epoch matches.
test('retry identity change invalidates preserved stamped work (B5)', () => {
  const render = {};
  const live = ensureLoadSession({}, { render });
  const requirement = live.beginRequirement({
    generation: 1, arrival: 'a', contextEpoch: 0, units: [{ id: 'leaf:a' }, { id: 'leaf:b' }],
  });
  requirement.completeUnit('leaf:a', { contextEpoch: 0 });
  requirement.completeUnit('leaf:b', { contextEpoch: 0 });
  requirement.fail('submission', new Error('boom'));
  const reusedSame = requirement.retry({ generation: 1, arrival: 'a', contextEpoch: 0 });
  assert.equal(reusedSame, 2, 'same-identity reopen preserves stamped work');
  requirement.fail('submission', new Error('boom again'));
  const reusedChanged = requirement.retry({ generation: 2, arrival: 'a', contextEpoch: 0 });
  assert.equal(reusedChanged, 0, 'identity-changing reopen preserves no stamped work');
  assert.equal(requirement.progress().completedUnits, 0);
});

// B3: an outstanding touch subscription settles against its SUBSCRIBING
// session — after a rebind, its late rejection/completion must not touch
// the requirement in its new home.
test('rebound subscription settlement cannot verdict the requirement (B3)', async () => {
  const render = {};
  const first = ensureLoadSession({}, { render });
  const requirement = first.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 0, units: [{ id: 'leaf:x' }, { id: 'leaf:y' }],
  });
  let rejectX;
  let resolveY;
  requirement.subscribeUnit('leaf:x', new Promise((_, reject) => { rejectX = reject; }));
  requirement.subscribeUnit('leaf:y', new Promise((resolve) => { resolveY = resolve; }), {
    receipt: { contextEpoch: 0 },
  });
  const second = createLoadSession();
  requirement.rebind(second);
  rejectX(new Error('stale terminal boom'));
  resolveY({ drawn: true });
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(requirement.snapshot().failure, null,
    'the abandoned attempt\u2019s rejection never verdicts the rebound requirement');
  assert.equal(requirement.verdict().kind, 'pending');
  assert.equal(requirement.progress().completedUnits, 0,
    'the abandoned attempt\u2019s late success completes nothing either');
});

// B6: a VALID stamped (reconciled) ship re-earns completion through
// current binding evidence during reconstruction — the no-wait recovery
// exit must prepare, not strand the picture pending its ship.
test('valid stamped ship recovers through binding evidence (B6)', async () => {
  const render = {};
  const state = { render };
  const owner = {};
  const session = ensureLoadSession(owner, state);
  const root = { userData: {}, traverse(fn) { fn({ isMesh: true, geometry: {}, material: {} }); } };
  const entity = { id: 9, type: 'ship', alive: true, occupantGeneration: 3 };
  session.opening.loadingAdmission = {
    entities: () => [entity], rootFor: () => root, isBound: () => true,
  };
  // Producer records evidence before any requirement declares the unit.
  await admitRequiredOpeningShipMeshes({
    entities: () => [entity], usesResidentShip: () => true, retainResidentShip: () => {},
  }, {
    render, isActive: () => true, rootFor: () => root, isBound: () => true, admit: async () => true,
  });
  const requirement = session.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 1,
    units: [{ id: 'leaf:a' }, { id: 'ship:9', unstampedOk: true }],
  });
  requirement.freeze();
  requirement.completeUnit('leaf:a', { contextEpoch: 1 });
  assert.equal(reconcileRecordedShipUnits(requirement, render, 1), 1,
    'reconciliation stamps the evidenced ship');
  requirement.markAttached({ contextEpoch: 1 });
  requirement.noteGpuReceipt({ contextEpoch: 1 });
  assert.equal(requirement.snapshot().prepared, true);
  // Context loss invalidates BOTH stamped units (ship included).
  requirement.invalidateReceipts(2);
  assert.equal(requirement.snapshot().prepared, false);
  assert.equal(requirement.snapshot().completedUnits, 0);
  // No-wait recovery exit: binding still valid → ship re-earns via evidence.
  assert.equal(republishRequirementAfterContextReconstruction(render, 2), true,
    'valid stamped ship recovers through current evidence');
  const restored = requirement.snapshot();
  assert.equal(restored.prepared, true);
  assert.equal(restored.completedUnits, 2);
});

// B5 provenance: a replacement presenting a forged or another reopen's
// token cannot borrow the carry — every other field may match.
test('an unrelated replacement cannot borrow the replay token (B5)', () => {
  const make = () => {
    const render = {};
    const state = { render };
    const owner = {};
    const session = ensureLoadSession(owner, state);
    const requirement = session.beginRequirement({
      generation: 2, arrival: 'b', contextEpoch: 0, units: [{ id: 'leaf:a' }],
    });
    requirement.fail('submission', new Error('boom'));
    requirement.retry({ generation: 2, arrival: 'b', contextEpoch: 0 });
    return { state, owner, requirement };
  };
  const forged = make();
  const forgedNext = replaceLoadSession(forged.owner, forged.state, {
    reason: 'mode-loading', generation: 2, carryArrival: 'b',
    carryToken: Object.freeze({ serial: 999 }),
  });
  assert.notEqual(getLoadRequirement(forgedNext), forged.requirement,
    'a forged token object never carries, even with matching identity');
  assert.equal(forged.requirement.snapshot().cancelled, 'superseded');

  const owner2 = make();
  const other = make();
  assert.notEqual(owner2.requirement.snapshot().replayToken.serial, other.requirement.snapshot().replayToken.serial);
  const stolenNext = replaceLoadSession(owner2.owner, owner2.state, {
    reason: 'mode-loading', generation: 2, carryArrival: 'b',
    carryToken: other.requirement.snapshot().replayToken,
  });
  assert.notEqual(getLoadRequirement(stolenNext), owner2.requirement,
    'another reopen\u2019s token does not carry this requirement');
});

// B3: a stale submission revalidates attempt identity after the
// drawable-session yield — a rebind during that await stops it before
// any subscription/invalidation in the successor's name.
test('submission revalidates attempt identity after the drawable-session yield (B3)', async () => {
  const scene = new THREE.Scene();
  const owner = {
    _meshes: new Map(),
    _shadowDepthEnabled: () => false,
    _shadowDepthLight: () => null,
    _renderGraph: { sceneTarget: null },
    _bakeEnv: () => {},
  };
  const state = { mode: 'loading', contextRestoreSeq: 0, render: {}, world: { currentSectorId: 's1' } };
  const session = ensureLoadSession(owner, state);
  const requirement = session.beginRequirement({
    generation: null, arrival: 's1', contextEpoch: 0, units: [{ id: 'leaf:x' }], stage: 'current-sector',
  });
  const mintGate = Promise.resolve(null);
  const gl = { isContextLost: () => false };
  const flightCook = createFlightCook(owner, {
    state,
    renderer: {
      info: {}, properties: {}, initTexture: () => {}, render: () => {},
      setRenderTarget: () => {}, getRenderTarget: () => null, getContext: () => gl,
    },
    scene, cam: {},
    captureLiveSectorCookStale: () => () => false,
    rendererGenerationIsActive: () => true,
    resolveWorldPresentationEntity: (_state, id) => ({ id, type: 'ship' }),
    touchExactTargetSubjects: async () => ({ drawnLeafIds: [] }),
    mintTouchDrawableSession: () => mintGate,
    warmOpeningShadowPipelines: async () => ({ ok: true }),
    createOpeningSpecimenCohort: () => ({ leaves: [], dispose: () => {} }),
    captureGpuPass: () => null,
  });
  const submission = flightCook.submit({
    complete: true,
    firstPlayablePipelineSet: { complete: true, openingProgramKeys: [] },
    programCompileSubjects: [], drawLeaves: [], compileSubjects: [], pooledResourceSubjects: [],
  }, { strict: true, originatingRequirement: requirement, originatingSession: session });
  // Rebind while the submission is outstanding (before its paced census
  // settles): the next attempt-identity revalidation must stop it.
  requirement.rebind(createLoadSession());
  await assert.rejects(submission, (error) => error?.code === 'OPENING_EXACT_OWNER_INACTIVE');
  assert.equal(requirement.snapshot().invalidated, false,
    'no fitted-life invalidation landed on the successor');
  assert.equal(requirement.snapshot().failure, null,
    'the stale submission verdict never lands on the rebound requirement');
  assert.equal(requirement.progress().completedUnits, 0);
});

test('speculative retained overflow is bounded (I1)', () => {
  const queue = createSpeculativeQueue({ limit: 1 });
  const owner = { name: 'owner' };
  queue.enqueue(owner, 'first', async () => {});
  for (let i = 0; i < 300; i++) queue.enqueue(owner, `overflow-${i}`, async () => {});
  const snap = queue.snapshot();
  assert.equal(snap.retained, 256, 'retained overflow stops at the honest bound');
  assert.equal(snap.dropped, 44, 'the oldest overflow entries were discarded and counted');
  assert.equal(snap.deferred, 300);
});

test('geometry GPU receipts go stale with the residency context generation', () => {
  const generation = currentResidencyContextGeneration();
  const geometry = { userData: { spacefaceGpuResident: true, sfGpuResidentGeneration: generation } };
  assert.equal(geometryGpuResident(geometry), true);
  const receipt = gpuReceiptForGeometry(geometry);
  assert.equal(receipt.resident, true);
  assert.equal(gpuReceiptIsCurrent(receipt), true);
  invalidateResidencyContextGeneration();
  assert.equal(geometryGpuResident(geometry), false, 'the old stamp no longer proves residency');
  assert.equal(gpuReceiptIsCurrent(receipt), false, 'the old receipt no longer proves anything');
});



test('deferred lanes claim once at ready, including late joins, and retry owes a fresh submission', () => {
  const session = createLoadSession();
  const key = { generation: 7, arrival: 's', contextEpoch: 1 };
  const req = session.beginRequirement({ ...key, units: [{ id: 'sector:s' }] });
  const calls = [];
  const arm = (name, stamp = key) => req.armDeferredRelease(session, stamp, name, () => calls.push(name));
  assert.equal(arm('wrong', { ...key, contextEpoch: 0 }), false);
  assert.equal(arm('publication'), true);
  assert.equal(req.noteSubmittedFrame({ ...key, generation: 6 }), false);
  req.completeUnit('sector:s', key);
  req.markAttached(key);
  req.noteSubmittedFrame(key);
  assert.equal(req.snapshot().deferredRelease, 'unclaimed');
  assert.deepEqual(calls, []);
  req.noteGpuReceipt(key);
  assert.equal(req.snapshot().deferredRelease, 'done');
  assert.equal(arm('publication'), false);
  assert.equal(arm('speculative'), true);
  req.noteSubmittedFrame(key);
  assert.deepEqual(calls, ['publication', 'speculative']);
  req.fail('draw', new Error('retry'));
  req.retry();
  assert.equal(arm('publication'), true);
  req.markAttached(key);
  req.noteGpuReceipt(key);
  assert.equal(calls.length, 2);
  req.noteSubmittedFrame(key);
  assert.deepEqual(calls, ['publication', 'speculative', 'publication']);
});

test('back, silent supersession, abort, rebind and receipt invalidation retire queued releases', () => {
  for (const reason of ['back', 'superseded', 'abort', 'rebind', 'context']) {
    const session = createLoadSession();
    const key = { generation: 1, arrival: 's', contextEpoch: 0 };
    const req = session.beginRequirement(key);
    let ran = 0, dropped = 0;
    req.armDeferredRelease(session, key, 'speculative', () => ran++, () => dropped++);
    if (reason === 'abort') session.abort();
    else if (reason === 'rebind') req.rebind(createLoadSession());
    else if (reason === 'context') req.invalidateReceipts(1);
    else req.cancel(reason);
    assert.equal(dropped, 1, reason);
    assert.equal(req.armDeferredRelease(session, key, 'publication', () => ran++), false);
    const live = req.snapshot().key;
    req.markAttached(live);
    req.noteGpuReceipt(live);
    req.noteSubmittedFrame(live);
    assert.equal(ran, 0, reason);
  }
});

test('a dropped capture can rejoin the same accepted attempt exactly once', () => {
  const session = createLoadSession();
  const key = { generation: 7, arrival: 's', contextEpoch: 1 };
  const req = session.beginRequirement({ ...key, units: [{ id: 'sector:s' }] });
  const attempt = req.deferredAttempt();
  let ran = 0, dropped = 0;
  const arm = (owner = session, stamp = key, valid = () => true) =>
    req.armDeferredRelease(owner, stamp, 'publication', () => ran++, () => dropped++, valid);
  assert.equal(arm(session, key, () => false), true);
  assert.equal(arm(), false, 'already armed');
  req.completeUnit('sector:s', key);
  req.markAttached(key);
  req.noteGpuReceipt(key);
  const loud = loadTimeoutThrows();
  const previous = loadReport.droppedReleases.at(-1);
  try {
    setLoadTimeoutThrows(true);
    req.noteSubmittedFrame(key);
  } finally {
    setLoadTimeoutThrows(loud);
  }
  const row = loadReport.droppedReleases.at(-1);
  assert.notEqual(row, previous);
  assert.deepEqual(row, { lane: 'publication', reason: 'valid-failed' });
  assert.equal(req.snapshot().deferredRelease, 'unclaimed');
  assert.equal(req.deferredStarted('publication'), false);
  assert.equal(dropped, 1);
  assert.equal(ran, 0);
  assert.equal(arm(createLoadSession()), false);
  assert.equal(arm(session, { ...key, contextEpoch: 0 }), false);
  assert.equal(arm(), true);
  assert.equal(req.deferredAttempt(), attempt);
  assert.equal(ran, 1, 'ready attempt flushes immediately on re-arm');
  assert.equal(req.deferredStarted('publication'), true);
  assert.equal(req.snapshot().deferredRelease, 'done');
  assert.equal(arm(), false, 'already ran');
  req.noteSubmittedFrame(key);
  assert.equal(ran, 1);
  assert.equal(dropped, 1);
});

// A WebGL context lost and restored mid-fight, after the opening was presented, must republish the
// arrival. The first playable paint retires the opening cohort, so there is no ship roster and no
// ship producer left: reconstruction used to read every recorded ship as departed, revoke it, and
// hold the pre-submit gate (and the paused sim) closed forever.
test('a restore after the opening was presented republishes its ships (B6)', async () => {
  const render = {};
  const state = { mode: 'loading', render, contextRestoreSeq: 1 };
  const owner = { state };
  const session = ensureLoadSession(owner, state);
  const roots = new Map();
  const cast = [1, 2, 3].map((id) => {
    roots.set(id, { userData: {}, traverse(fn) { fn({ isMesh: true, geometry: {}, material: {} }); } });
    return { id, type: 'ship', alive: true, occupantGeneration: 1 };
  });
  session.opening.loadingAdmission = {
    entities: () => cast, rootFor: (entity) => roots.get(entity.id), isBound: () => true,
  };
  // Ships 1 and 3 are declared before the producer runs and complete unstamped; ship 2 joins the
  // membership at capture and is stamped by reconciliation from the producer's evidence.
  const requirement = session.beginRequirement({
    generation: 1, arrival: 's', contextEpoch: 1,
    units: [{ id: 'ship:1', unstampedOk: true }, { id: 'ship:3', unstampedOk: true }, { id: 'sector:s' }],
  });
  await admitRequiredOpeningShipMeshes({
    entities: () => cast, usesResidentShip: () => true, retainResidentShip: () => {},
  }, {
    render, isActive: () => true, rootFor: (entity) => roots.get(entity.id), isBound: () => true,
    admit: async () => true,
  });
  requirement.recaptureMembership([
    { id: 'leaf:a' }, { id: 'shadow' }, { id: 'sector:s' },
    ...cast.map((entity) => ({ id: `ship:${entity.id}`, unstampedOk: true })),
  ]);
  requirement.freeze();
  for (const id of ['leaf:a', 'shadow', 'sector:s']) requirement.completeUnit(id, { contextEpoch: 1 });
  assert.equal(reconcileRecordedShipUnits(requirement, render, 1), 1, 'ship 2 is stamped from evidence');
  requirement.markAttached({ contextEpoch: 1 });
  requirement.noteGpuReceipt({ contextEpoch: 1 });
  requirement.noteSubmittedFrame({ generation: 1, arrival: 's', contextEpoch: 1 });
  assert.equal(requirement.verdict().kind, 'ready');
  // The first playable paint ends the opening and retires its cohort.
  state.mode = 'flight';
  applyFirstPlayablePaintRelease(owner);
  assert.ok(session.opening.loadingAdmission === null, 'first paint retired the opening cohort');
  // Mid-fight: ship 3 dies, then the context is lost and restored (renderer.js onContextLost /
  // onContextRestored).
  cast[2].alive = false;
  session.invalidateRequirementReceipts();
  state.contextRestoreSeq = 2;
  session.invalidateRequirementReceipts(2);
  assert.equal(session.preparedForRun(1, 's', 2), false);
  assert.equal(republishRequirementAfterContextReconstruction(render, 2), true,
    'the whole-scene reconstruction republishes the presented arrival');
  assert.equal(session.preparedForRun(1, 's', 2), true, 'the pre-submit gate opens for the restored context');
  const view = requirement.snapshot();
  assert.equal(view.completedUnits, view.requiredUnits);
  assert.equal(requirement.noteSubmittedFrame({ generation: 1, arrival: 's', contextEpoch: 2 }), true);
  assert.equal(requirement.verdict().kind, 'ready');
});
