import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { whenStartupPictureRetired } from '../src/core/bootShellPacing.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createBus } from '../src/core/eventBus.js';
import { beginBootWork, reportBootWork } from '../src/core/bootWork.js';
import {
  getLoadSession, loadReport, noteLoadTimerExpired, replaceLoadSession, setLoadTimeoutThrows,
} from '../src/core/loadSession.js';
import { enqueueBoundaryUpgrade, waitForAuthoredUpgradeQueueIdle } from '../src/render/partsLibrary.js';
import * as pipelineReadiness from '../src/render/pipelineReadiness.js';
import { retryPendingExactTouch } from '../src/render/residencyManager.js';
import { createLoadingPresenter, createRevealAdmission, installLoadingReadiness } from '../src/ui/loadingPresenter.js';

const { LOAD_STALL_MS, createLoadStallWatch } = pipelineReadiness;
// The title chunk imports no render code, so the game runtime hands the presenter its readiness module.
installLoadingReadiness(pipelineReadiness);

// A fake clock whose scheduler runs due timers in order: the watch sees only fake time.
function fakeTime() {
  let t = 0;
  let id = 0;
  const timers = new Map();
  return {
    now: () => t,
    schedule(fn, delay) { const key = ++id; timers.set(key, { at: t + delay, fn }); return key; },
    cancel(key) { timers.delete(key); },
    advance(ms) {
      const end = t + ms;
      for (;;) {
        let next = null;
        for (const [key, timer] of timers) if (timer.at <= end && (!next || timer.at < next.timer.at)) next = { key, timer };
        if (!next) break;
        timers.delete(next.key);
        t = Math.max(t, next.timer.at);
        next.timer.fn();
      }
      t = end;
    },
  };
}

test('a load whose progress keeps moving is never failed, however long it takes', () => {
  const clock = fakeTime();
  let mark = 0;
  let stalls = 0;
  const watch = createLoadStallWatch({ ...clock, progress: () => mark, onStall: () => { stalls += 1; } });
  watch.start();
  // Ten times the stall window, with progress every 30 s: total load time is unbounded while work moves.
  for (let elapsed = 0; elapsed < LOAD_STALL_MS * 10; elapsed += 30000) { mark += 1; clock.advance(30000); }
  assert.equal(stalls, 0, 'no wall ceiling: moving work is never refused');
  watch.stop();
});

test('hidden or inactive time does not count toward a stall', () => {
  const clock = fakeTime();
  let visible = true;
  let stalls = 0;
  const watch = createLoadStallWatch({ ...clock, canCount: () => visible, onStall: () => { stalls += 1; } });
  watch.start();
  clock.advance(LOAD_STALL_MS - 10000);
  visible = false;
  clock.advance(LOAD_STALL_MS * 5);
  assert.equal(stalls, 0, 'a hidden tab burns no stall time');
  visible = true;
  clock.advance(5000);
  assert.equal(stalls, 0);
  clock.advance(10000);
  assert.equal(stalls, 1, 'watched time resumes where it left off and then fires once');
  clock.advance(LOAD_STALL_MS * 3);
  assert.equal(stalls, 1, 'the watch fires once and stops');
});

test('LOAD_STALL_MS is the one wall constant: 90 s of watched time with no progress', () => {
  assert.equal(LOAD_STALL_MS, 90000);
});

// LOAD-5: every readiness timer that gives up reports one row to the one load report. LOAD-17
// retired the reveal's drain caps (the Swarm 500 ms and the 3 s cap): no timer declares a load
// successful, so the reveal has no timed stage left to give up, throw or write a row. The cover
// lifts only when the session's hard gates clear and pending work reaches zero; a load whose work
// never finishes is held until the stall watch raises the Retry / Back screen.
test('LOAD-17: the reveal has no timed stage, so loud mode never throws on pending work', () => {
  setLoadTimeoutThrows(true);
  try {
    const before = loadReport.timedOutStages.length;
    let t = 0;
    let pending = 4;
    const reveal = createRevealAdmission({ drainCapMs: 3000, now: () => t, readPending: () => pending });
    for (const at of [0, 500, 3000, 60000, LOAD_STALL_MS * 4]) {
      t = at;
      assert.equal(reveal.settled(), false, `pending work holds the cover at ${at} ms: no drain cap lifts it`);
    }
    assert.equal(loadReport.timedOutStages.length, before, 'no reveal-drain row: the reveal owns no timer');
    pending = 0;
    assert.equal(reveal.settled(), true, 'the drained work itself is the verdict, with no quiet window after it');
  } finally { setLoadTimeoutThrows(false); }
});

test('LOAD-17: a never-settling admission holds the cover until the stall screen', () => {
  const { bus, clock, failures, presenter, state } = presenterHarness();
  const session = getLoadSession(state.render);
  const before = session.report.timedOutStages.length;
  const reveal = createRevealAdmission({ drainCapMs: 3000, now: clock.now, readPending: () => 4 });
  bus.emit('game:loadingProgress', { id: 'render-pipelines', progress: 0.78, label: 'Preparing the visuals' });
  // Poll the reveal the way the presenter does, every frame-ish, across the whole stall window.
  for (let elapsed = 0; elapsed < LOAD_STALL_MS - 2000; elapsed += 1000) {
    clock.advance(1000);
    assert.equal(reveal.settled(), false, `the cover stays down at ${clock.now()} ms while work is pending`);
  }
  assert.equal(failures.length, 0, 'held, not failed, inside the stall window');
  clock.advance(4000);
  assert.equal(reveal.settled(), false, 'the cover never lifts on a timer, even past the stall window');
  assert.equal(failures.length, 1, 'the stall watch is the one exit for work that never finishes');
  assert.equal(failures[0].code, 'LOADING_STALLED');
  assert.equal(session.verdict.state, 'failed', 'the session records the same verdict the screen shows');
  assert.equal(session.report.timedOutStages.slice(before).some((row) => row.stage === 'reveal-drain'), false,
    'no reveal-drain row: the old drain cap is gone');
  presenter.destroy();
});

test('LOAD-17: polling a reveal never writes a timed-out row, pending or quiet', () => {
  const before = loadReport.timedOutStages.length;
  let t = 0;
  let pending = 4;
  const reveal = createRevealAdmission({ drainCapMs: 3000, now: () => t, readPending: () => pending });
  for (let i = 0; i < 5; i += 1) { t += 3000; assert.equal(reveal.settled(), false); }
  pending = 0;
  assert.equal(reveal.settled(), true, 'drained: the reveal settles on that poll');
  assert.equal(reveal.settled(), true);
  assert.equal(reveal.finishMs(), 0, 'nothing extends the load to finish the needle');

  let quietT = 0;
  const quiet = createRevealAdmission({ drainCapMs: 3000, now: () => quietT, readPending: () => 0 });
  assert.equal(quiet.settled(), true, 'nothing pending at the first poll lifts at once: no 400 ms quiet window');
  quietT = 3000;
  assert.equal(quiet.settled(), true);
  assert.equal(loadReport.timedOutStages.length, before, 'no reveal ever writes a row to the load report');
});

test('the authored upgrade queue reports once on timeout, skips an idle snapshot, and defers when the caller owns it', async () => {
  const previousRaf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = () => 1;
  const scene = new THREE.Scene();
  const boundary = new THREE.Group();
  boundary.userData.authoredAssetState = 'loading';
  scene.add(boundary);
  try {
    enqueueBoundaryUpgrade(scene, {
      boundary,
      entity: { id: 'hung-boundary', type: 'station', alive: true, mesh: boundary },
      options: { admissionVisible: true },
      run: () => new Promise(() => {}),
    });
    const before = loadReport.timedOutStages.length;
    const wait = { timeoutMs: 1, yieldToMain: () => new Promise((resolve) => setTimeout(resolve, 5)), pump: () => {} };
    const busy = await waitForAuthoredUpgradeQueueIdle(scene, wait);
    assert.equal(busy.idle, false);
    assert.equal(busy.pending, 1);
    assert.deepEqual(loadReport.timedOutStages.slice(before), [
      { stage: 'authored-upgrade-queue', ms: 1, pending: { pending: 1, inFlight: 0 } },
    ]);

    const beforeDeferred = loadReport.timedOutStages.length;
    await waitForAuthoredUpgradeQueueIdle(scene, { ...wait, reportTimeout: false });
    assert.equal(loadReport.timedOutStages.length, beforeDeferred,
      'a sliced caller with its own budget owns the row');

    const idleScene = new THREE.Scene();
    await waitForAuthoredUpgradeQueueIdle(idleScene, wait);
    assert.equal(loadReport.timedOutStages.length, beforeDeferred,
      'a final snapshot already idle is not a timeout');
  } finally {
    if (previousRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = previousRaf;
  }
});

test('a loud-mode startup-picture timeout rejects the wait instead of hanging', async () => {
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    value: { getElementById: (id) => (id === 'boot-overlay' ? { style: { display: '' } } : null) },
    configurable: true,
  });
  let poll = null;
  let cleared = 0;
  const host = {
    setInterval(callback) { poll = callback; return 1; },
    clearInterval() { cleared += 1; },
  };
  setLoadTimeoutThrows(true);
  try {
    const wait = whenStartupPictureRetired({ timeoutMs: 0, host });
    poll();
    await assert.rejects(wait, (error) => {
      assert.equal(error.code, 'LOAD_STAGE_TIMED_OUT');
      assert.equal(error.stage, 'startup-picture');
      return true;
    });
    assert.equal(cleared, 1);
  } finally {
    setLoadTimeoutThrows(false);
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument);
    else delete globalThis.document;
  }
});

test('a loud-mode opening stall rejects the first-picture wait instead of hanging', async (t) => {
  const previousNow = performance.now;
  let fakeNow = 0;
  performance.now = () => fakeNow;
  t.mock.timers.enable({ apis: ['setTimeout'], now: 0 });
  setLoadTimeoutThrows(true);
  try {
    const state = {
      mode: 'loading',
      world: { currentSectorId: 'helios', enterSerial: 1 },
      render: {
        admissionRunGeneration: 1,
        renderer: {},
        beginOpeningLoadingAdmission: () => new Promise(() => {}),
      },
    };
    const opening = pipelineReadiness.waitForOpeningFirstPicture(state);
    fakeNow = LOAD_STALL_MS / 2;
    t.mock.timers.tick(1000);
    await assert.rejects(opening, (error) => {
      assert.equal(error.code, 'LOAD_STAGE_TIMED_OUT');
      assert.equal(error.stage, 'opening-idle');
      return true;
    });
    const row = loadReport.timedOutStages.findLast((entry) => entry.stage === 'opening-idle');
    assert.ok(row && row.ms === LOAD_STALL_MS / 2, 'the row names the stall watch budget');
  } finally {
    setLoadTimeoutThrows(false);
    performance.now = previousNow;
  }
});

test('the 20 s exact-touch timer reports the wrappers that never linked', async () => {
  const before = loadReport.timedOutStages.length;
  const program = { isReady: () => false };
  const renderer = { getContext: () => ({ isContextLost: () => false }) };
  const receipt = await retryPendingExactTouch(
    () => ({ reason: 'pending-exact-program', pendingPrograms: [program] }),
    { renderer, timeoutMs: 0 },
  );
  assert.equal(receipt.readinessTimedOut, true);
  assert.deepEqual(loadReport.timedOutStages.slice(before), [
    { stage: 'exact-touch', ms: 0, pending: 1 },
  ]);
});

test('a recorded load-stage timeout reaches the session-log proof a lead reads', async () => {
  const { ensureHitchRecorder } = await import('../src/core/hitchRecorder.js');
  const { formatWaveProof, extractWaveProof } = await import('../scripts/engine/read-proof.mjs');
  const frameTruth = { noteEvent() {}, exportJSON() { return {}; } };
  const recorder = ensureHitchRecorder(
    { frameTruth, entities: new Map() },
    { frameTruth, windowTarget: null, nowMs: () => 5000, devTooling: false },
  );
  try {
    recorder.observeFrame({ rawFrameDtMs: 40, callbackMs: 10, compileMs: 35, tick: 1, steps: 1 }, 5000);
    noteLoadTimerExpired('proof-stage', 4, 3000);
    const written = recorder.writeRing('test');
    const row = { stage: 'proof-stage', ms: 3000, pending: 4 };
    assert.deepEqual(written.boot.timedOutStages.find((entry) => entry.stage === 'proof-stage'), row,
      'the session log carries the timed-out stage');
    assert.deepEqual(extractWaveProof(written).loadTimeouts.find((entry) => entry.stage === 'proof-stage'), row,
      'the proof record a lead reads carries it too');
    assert.match(formatWaveProof(written), /load-stage timeouts: .*proof-stage\(3000ms, 4 pending\)/);
  } finally { recorder.destroy(); }
});

function presenterHarness(state = { mode: 'loading', render: {} }) {
  const overlay = fakeElement();
  const document = { getElementById: () => overlay, querySelector: () => null, createElement: () => fakeElement() };
  // The failure pane builds its Back button from the global document.
  globalThis.document = document;
  overlay.classList.add('hidden');
  overlay.style.display = 'none';
  const bus = createBus();
  const failures = [];
  bus.on('game:startFailed', (payload) => failures.push(payload));
  const clock = fakeTime();
  const presenter = createLoadingPresenter({ document, bus, state, stall: { ...clock } });
  return { bus, clock, failures, overlay, presenter, state };
}

test('the renderer cannot expire the worker startup window', async t => {
  const { bus, clock, failures, presenter, state } = presenterHarness();
  Object.assign(state, { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 0, ui: { screenStack: [] } });
  let receive, init;
  const lane = createSimLaneRuntime({ state, bus, registry: {},
    flags: { lane: 'worker', warnings: [], sab: false },
    channelFactory: () => ({ post(msg) { init = msg; }, onMessage(cb) { receive = cb; }, terminate() {} }),
  });
  t.after(() => { lane.close(); presenter.destroy(); });
  bus.emit('game:loadingProgress', { id: 'sim-worker-ready', progress: 0.08 });
  clock.advance(LOAD_STALL_MS + 10000);
  assert.deepEqual(failures, []);
  receive({ kind: 'ready', seq: init.seq, leanTransport: { enabled: true, ringMode: 'spill', renderTable: false } });
  await lane.readyPromise;
  bus.emit('game:loadingProgress', { id: 'render-pipelines', progress: 0.78 });
  clock.advance(LOAD_STALL_MS + 5000);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].stage, 'render-pipelines');
});

test('a stalled launch shows the startup error exactly once', () => {
  const { bus, clock, failures, presenter } = presenterHarness();
  bus.emit('game:loadingProgress', { id: 'render-pipelines', progress: 0.78, label: 'Preparing the visuals' });
  clock.advance(LOAD_STALL_MS - 2000);
  assert.equal(failures.length, 0);
  clock.advance(4000);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].code, 'LOADING_STALLED');
  assert.equal(failures[0].stage, 'render-pipelines');
  clock.advance(LOAD_STALL_MS * 3);
  assert.equal(failures.length, 1, 'one failure event, never a second');
  presenter.destroy();
});

test('boot-work receipts count as progress and keep the veil up', () => {
  const state = { mode: 'loading', render: {} };
  const { bus, clock, failures, presenter } = presenterHarness(state);
  bus.emit('game:loadingProgress', { id: 'gpu-resources', progress: 0.9, label: 'Preparing' });
  for (let i = 0; i < 12; i += 1) {
    clock.advance(30000);
    reportBootWork(state.render, { kind: 'programs', key: 1, total: 100, completed: i, status: 'progress' });
  }
  assert.equal(failures.length, 0, 'six minutes of loading with work moving is not a stall');
  presenter.destroy();
});

test('a Continue launch that owns a fail path ends in exactly one failure through it', () => {
  const calls = [];
  const render = { admissionRunGeneration: 3, continueAdmission: { admission: 3, fail: () => calls.push('fail') } };
  const { bus, clock, failures, presenter } = presenterHarness({ mode: 'loading', render });
  bus.emit('game:loadingProgress', { id: 'authored-visuals', progress: 0.5, label: 'Building' });
  clock.advance(LOAD_STALL_MS + 5000);
  assert.deepEqual(calls, ['fail']);
  assert.equal(failures.length, 0, 'the Continue path raises its own failure, not a second event');
  presenter.destroy();
});

test('the watch does not run while the cold boot shell is up', () => {
  const { bus, clock, failures, presenter } = presenterHarness();
  bus.emit('game:loadingProgress', { id: 'boot-modules', progress: 0.1, label: 'Starting' });
  clock.advance(LOAD_STALL_MS * 3);
  assert.equal(failures.length, 0);
  presenter.destroy();
});

test('only new work in the active launch resets the no-progress clock', () => {
  const { state, bus, clock, failures, presenter } = presenterHarness();
  const renderer = state.render.renderer = {};
  const stage = { id: 'gpu-resources', progress: 0.91 };
  bus.emit('game:loadingProgress', stage);
  const abandoned = beginBootWork(renderer, 'meshes', 30);
  replaceLoadSession(null, state, { generation: 7 });
  const batch = beginBootWork(renderer, 'programs', 8);
  batch.update(2);
  const meter = getLoadSession(state.render).veil.work;
  assert.equal(meter.sequence, 1);
  assert.equal(meter.pending().completed, 2);
  for (let i = 1; i <= 6; i++) {
    clock.advance(20000);
    abandoned.update(i);
    batch.update(2);
    batch.update(1);
    reportBootWork({}, { kind: 'programs', key: i, total: 8, completed: i });
    reportBootWork(renderer, { kind: 'cook-step', step: 'lane', outcome: 'sample' });
    bus.emit('game:loadingProgress', { ...stage, detail: String(i) + ' still preparing' });
  }
  assert.equal(meter.sequence, 1);
  assert.equal(failures.length, 1);
  assert.match(failures[0].error, /2 of 8/);
  presenter.destroy();
});

test('a shader batch reports real link completions while its waiter is pending', async () => {
  const { state, bus, failures, presenter } = presenterHarness();
  const renderer = state.render.renderer = {};
  bus.emit('game:loadingProgress', { id: 'render-pipelines', progress: 0.78 });
  const batch = pipelineReadiness.beginScenePipelineReadinessBatch(renderer, { independent: true });
  const meter = getLoadSession(state.render).veil.work;
  let polls = 0;
  try {
    batch.join({ isContextLost: () => false, isProgram: () => true }, [{ program: {}, isReady: () => true }, { program: {}, isReady() {
      polls++;
      if (polls > 1) assert.equal(meter.pending().completed, 1);
      return polls > 2;
    } }], () => {});
    const result = await batch.drain();
    assert.equal(result.programs, 0);
    assert.equal(polls, 3);
    assert.equal(meter.sequence, 2);
    assert.equal(meter.pending(), null);
    assert.equal(failures.length, 0);
  } finally { batch.close(); presenter.destroy(); }
});

function fakeElement() {
  const classes = new Set();
  return {
    textContent: '',
    style: {},
    dataset: {},
    attributes: new Map(),
    classList: {
      add(value) { classes.add(value); },
      remove(value) { classes.delete(value); },
      contains(value) { return classes.has(value); },
    },
    setAttribute(name, value) { this.attributes.set(name, String(value)); },
    removeAttribute(name) { this.attributes.delete(name); },
    appendChild() {},
    addEventListener() {},
    focus() {},
    closest() { return null; },
    querySelector() { return null; },
  };
}
