import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { afterPresent, beginPacedFrame, idlePacedFrames, notePacedFrameSpend } from '../src/core/pacedSlice.js';
import { createLoadSession } from '../src/core/loadSession.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { GameStartReadinessError, describeGameStartFailure } from '../src/core/newGameStartTransition.js';
import { holdOpeningPresentationUntilPaint } from '../src/render/pipelineReadiness.js';
import { installWorkerContinueTransition } from '../src/runtime/workerContinueTransition.js';
import { handleTitleContinueLoadFailure } from '../src/ui/screens/mainMenu.js';
import { shouldToastSaveError } from '../src/ui/saveFeedback.js';
import { mountStartupFailurePresenter } from './helpers/startup-failure-presenter.mjs';

// Run the boot owner's real callback and finalizer without booting the registry or GPU.
const source = readFileSync(new URL('../src/main.js', import.meta.url), 'utf8');
const bootWiring = source.match(/const trackWorkerContinue = installWorkerContinueTransition\(bus, \{[\s\S]*?\n    \}\);/)?.[0];
const finalizerAt = source.indexOf('async function finalizeLoadedGame(');
const finalizer = source.slice(finalizerAt, source.indexOf('\n\nconst _loadingClearColor', finalizerAt));
const failureAt = source.indexOf('function failGameStart(');
const failure = source.slice(failureAt, source.indexOf('\nasync function waitForAuthoredPartLibrary', failureAt));
// 635c7809a1 ([FND:LIFE-35]) also moved the frame-boundary publish wait into
// finalizeLoadedGame via nextRunFrame (defined just above startNewGame in main.js).
const nextRunFrameAt = source.indexOf('function nextRunFrame(');
const nextRunFrameSource = source.slice(nextRunFrameAt, source.indexOf('\n}\n', nextRunFrameAt) + 3);
const enterFlightAt = source.indexOf('function enterFlightMode(');
const enterFlightSource = source.slice(enterFlightAt, failureAt);
assert.ok(bootWiring && finalizerAt >= 0 && failureAt >= 0 && enterFlightAt >= 0 && nextRunFrameAt >= 0);

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function createEnterFlightMode(hold = holdOpeningPresentationUntilPaint,
  setMode = (state, _bus, mode) => { state.mode = mode; }) {
  return new Function(
    'createTimeEffects', 'holdOpeningPresentationUntilPaint', 'laneSetMode', 'describeGameStartFailure',
    'bootMark', 'armFlightFrameMarks',
    `${failure}\n${enterFlightSource}\nreturn enterFlightMode;`,
  )(createTimeEffects, hold, setMode, describeGameStartFailure, () => {}, () => {});
}

function fixture(t, { worker = true, library = true, visuals = true, picture = async () => true,
  realFlight = false, holdOptions = {} } = {}) {
  const state = {
    mode: 'menu', timeScale: 0,
    render: realFlight ? { admissionRunGeneration: 1, worldSubmittedFrames: 0 } : {},
    ui: { screenStack: ['mainMenu'] },
  };
  const bus = createBus();
  bus.on('ui:closeAll', () => {
    state.ui.screenStack = [];
    state.ui.docked = false;
  });
  const guard = createRunTransitionGuard();
  const errors = [];
  const startsFailed = [];
  const logs = [];
  const toasts = [];
  const attributes = new Map();
  const summary = { textContent: 'Quick saved today',
    setAttribute: (key, value) => attributes.set(key, value), removeAttribute: key => attributes.delete(key) };
  const enterFlightMode = realFlight ? createEnterFlightMode() : null;
  const pictureStarted = deferred();
  const deps = {
    resetCombatInputMode() {},
    enterLoadingMode: state => { state.mode = 'loading'; },
    enterFlightMode: realFlight
      ? (nextState, nextBus, options) => enterFlightMode(nextState, nextBus, { ...(options || {}), holdOptions })
      : state => { state.mode = 'flight'; },
    startLoadingGatePulse: () => () => {},
    afterPresent, nowMs: () => 0,
    ensureLocaleReady: async () => true, startupLocale: 'en', applyAccessibility() {},
    waitForAuthoredPartLibrary: async () => library,
    waitForInitialAuthoredVisualsWithRetry: async () => visuals,
    waitForRequiredOpeningPicture(...args) { pictureStarted.resolve(); return picture(...args); },
    INITIAL_AUTHORED_VISUAL_TIMEOUT_MS: 20000,
    GameStartReadinessError, describeGameStartFailure, createTimeEffects,
    laneSetMode: (state, bus, mode) => { state.mode = mode; },
    laneCommandSink: () => worker ? () => {} : null,
    requestAnimationFrame: (cb) => setTimeout(cb, 0),
    cancelAnimationFrame: (ticket) => clearTimeout(ticket),
    SF_DEBUG: false, console: { error: (...args) => logs.push(args) },
    dedupError: (_site, ...args) => logs.push(args),
  };
  const finalize = new Function(...Object.keys(deps), `${failure}\n${nextRunFrameSource}\n${finalizer}\nreturn finalizeLoadedGame;`)(...Object.values(deps));
  let pending = null;
  let finalizerCalls = 0;
  const helpers = { finalizeLoadedGame(payload) {
    finalizerCalls++;
    return pending = finalize(state, bus, { get: () => null }, guard, payload);
  } };
  // 635c7809a1 ([FND:LIFE-35]) added currentChannel: () => pageSimHost.current to the extracted
  // boot wiring; the fixture tracks without an incarnation identity (owner stays null, so the
  // channel fence in take() is inert), but the callback must still resolve.
  const pageSimHost = { current: null };
  const track = new Function(
    'installWorkerContinueTransition', 'state', 'bus', 'runTransitionGuard', 'helpers', 'pageSimHost',
    ...Object.keys(deps), `${failure}\n${bootWiring}\nreturn trackWorkerContinue.track;`,
  )(
    installWorkerContinueTransition, state, bus, guard, helpers, pageSimHost, ...Object.values(deps),
  );
  const failureUi = mountStartupFailurePresenter(t, bus, state);
  bus.on('save:error', payload => {
    errors.push(payload);
    handleTitleContinueLoadFailure({ screenManager: { top: () => 'mainMenu' } }, { saveSummary: summary }, payload);
    if (shouldToastSaveError(payload, true)) toasts.push(payload);
  });
  bus.on('game:startFailed', payload => startsFailed.push(payload));
  bus.on('toast', payload => toasts.push(payload));
  const commitWorkerRestore = () => {
    const token = guard.begin('load');
    state.render.admissionRunGeneration = token.generation;
    track(token);
    const receipt = { slot: 'quick', continueAdmission: token.generation };
    const before = finalizerCalls;
    bus.emit('save:loaded', receipt);
    assert.equal(finalizerCalls, before, 'early save load leaves the native restore pending');
    bus.emit('save:restoreCommitted', receipt);
  };
  return { state, bus, guard, errors, startsFailed, logs, summary, attributes, toasts, ...failureUi,
    finalize: payload => finalize(state, bus, { get: () => null }, guard, payload),
    pictureStarted: pictureStarted.promise, pending: () => pending, finalizerCalls: () => finalizerCalls, commitWorkerRestore };
}

test('worker Continue observes an async graphics rejection and retains its classified title failure', async (t) => {
  const gate = deferred();
  const h = fixture(t, { picture: () => gate.promise });
  const rejected = new GameStartReadinessError('GPU_RESIDENCY_UNAVAILABLE', 'gpu-resources',
    'WebGL context was lost while preparing the first picture');
  h.commitWorkerRestore();
  await h.pictureStarted;
  gate.reject(rejected);
  // Leave the original Promise to its actual fire-and-forget owner. node:test also
  // fails on any unhandled rejection after this event-loop turn.
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.state.mode, 'menu');
  assert.equal(h.errors.length, 1);
  assert.equal(h.errors[0].code, rejected.code);
  assert.equal(h.errors[0].stage, rejected.stage);
  assert.equal(h.errors[0].error, rejected.message);
  assert.equal(h.startsFailed.length, 1);
  assert.equal(h.startsFailed[0].code, rejected.code);
  assert.equal(h.attributes.get('role'), 'alert');
  assert.equal(h.attributes.get('aria-live'), 'assertive');
  assert.match(h.summary.textContent, /WebGL context was lost/);
  assert.equal(h.overlay.querySelectorAll('[data-startup-failure]').length, 1, 'the failure has one persistent panel');
  assert.equal(h.overlay.classList.contains('hidden'), false);
  assert.equal(h.overlay.querySelector('[data-startup-failure]').getAttribute('data-startup-diagnostic'), rejected.message);
  assert.equal(h.toasts.length, 0, 'the persistent panel and title receipt add no duplicate toast');
  assert.ok(h.logs.some(row => row[0] === '[SpaceFace] lane finalizeLoadedGame failed' && row[1] === rejected));
  await assert.rejects(h.pending(), error => error === rejected,
    'an awaited finalizer still receives the original failure');
});

test('successful worker Continue keeps its normal flight handoff without failure receipts', async (t) => {
  const h = fixture(t);
  const closed = [];
  h.bus.on('ui:closeAll', payload => closed.push(payload));
  h.commitWorkerRestore();
  assert.deepEqual(await h.pending(), { stale: false });
  assert.equal(h.state.mode, 'flight');
  assert.equal(closed.length, 1);
  assert.deepEqual(h.errors, []);
  assert.deepEqual(h.startsFailed, []);
  assert.deepEqual(h.logs, []);
});

test('a busy Continue can be cancelled and restarted with the canvas hidden', async t => {
  const h = fixture(t);
  const stages = [], closed = [];
  h.bus.on('game:loadingProgress', stage => stages.push(stage.id));
  h.bus.on('ui:closeAll', () => closed.push(h.state.render.admissionRunGeneration));
  beginPacedFrame();
  t.after(idlePacedFrames);
  notePacedFrameSpend(14);
  const first = h.state.render.loadSession = createLoadSession({ generation: 1 });
  h.commitWorkerRestore();
  const retired = h.pending();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(stages, ['authored-library']);
  first.abort('exit-to-menu');
  h.bus.emit('game:exitToMenu', {});
  h.guard.begin('exit-to-menu');
  h.state.mode = 'menu';
  h.state.render.loadSession = createLoadSession({ generation: 3 });
  h.commitWorkerRestore();
  idlePacedFrames();
  assert.deepEqual(await retired, { stale: true });
  assert.deepEqual(await h.pending(), { stale: false });
  assert.deepEqual(closed, [3]);
  assert.deepEqual(stages, ['authored-library', 'authored-library', 'authored-visuals',
    'render-pipelines', 'gpu-resources', 'entering-flight']);
  assert.equal(h.state.mode, 'flight');
  assert.deepEqual(h.errors, []);
  assert.deepEqual(h.startsFailed, []);
});

test('a superseded worker Continue cannot publish late failure or erase the newer route', async (t) => {
  const gate = deferred();
  const h = fixture(t, { picture: () => gate.promise });
  h.commitWorkerRestore();
  await h.pictureStarted;
  h.guard.begin('new-game');
  h.state.mode = 'flight';
  gate.reject(new Error('retired context failed'));
  assert.deepEqual(await h.pending(), { stale: true });
  assert.equal(h.state.mode, 'flight');
  assert.deepEqual(h.errors, []);
  assert.deepEqual(h.startsFailed, []);
  assert.deepEqual(h.logs, []);
});

test('main-lane save:loaded does not run or observe its save-owner finalizer twice', async (t) => {
  const h = fixture(t, { worker: false, picture: async () => { throw new Error('awaited failure'); } });
  h.bus.emit('save:loaded', { slot: 'quick' });
  h.bus.emit('save:restoreCommitted', { slot: 'quick' });
  assert.equal(h.finalizerCalls(), 0);
  await assert.rejects(h.finalize({ slot: 'quick' }), /awaited failure/);
  assert.equal(h.startsFailed.length, 1);
  assert.deepEqual(h.errors, [], 'the existing main-lane save generator owns its receipt');
});

for (const [kind, options, code, stage] of [
  ['library', { library: false }, 'AUTHORED_LIBRARY_UNAVAILABLE', 'authored-library'],
  ['visuals', { visuals: false }, 'AUTHORED_VISUALS_UNAVAILABLE', 'authored-visuals'],
]) {
  test(`worker Continue classifies a rejected ${kind} gate before returning to the title`, async (t) => {
    const h = fixture(t, options);
    h.commitWorkerRestore();
    await assert.rejects(h.pending(), { code });
    assert.equal(h.errors.length, 1);
    assert.equal(h.errors[0].code, code);
    assert.equal(h.errors[0].stage, stage);
    assert.equal(h.attributes.get('role'), 'alert');
  });
}
