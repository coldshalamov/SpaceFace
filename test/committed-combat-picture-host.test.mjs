import assert from 'node:assert/strict';
import test from 'node:test';

import { createPresentationRunner } from '../src/core/presentationRunner.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { createCommittedCombatPictureHost } from '../src/runtime/committedCombatFrame.js';

function packet(lifecycleGeneration = 0) {
  return {
    admissionGeneration: 1, lifecycleGeneration, epoch: 2, sequence: 3, coverageTick: 20,
    gameplayCommit: 10, physicsCommit: 11, playerId: 7, timeOrigin: 1, monotonicMs: 100,
    resolvedInputSequence: 4, outcomeSequence: 5,
  };
}

test('a picture receipt preserves the packet selected for the world draw', () => {
  const host = createCommittedCombatPictureHost();
  const observation = packet(3);
  assert.equal(host.begin(observation, 3, 4), null);
  assert.equal(host.submit(100), null);
  host.begin(observation, 4, 3);
  observation.sequence++;
  const receipt = host.submit(101);
  assert.deepEqual(receipt, { ...packet(3), presentationSequence: 4, submittedAtMs: 101 });
  assert.equal(host.submit(102), null);
  host.begin(null, 5, 3);
  assert.equal(host.submit(103), null);
  host.begin(observation, 6, 3);
  assert.equal(host.submit(104).sequence, 4);
  assert.equal(receipt.sequence, 3);
});

test('the first window draw flushes pending projectiles when a new worker is rejected on its first selection', () => {
  const frames = [];
  const state = { mode: 'flight', timeScale: 1, accumulator: 0, ui: {},
    render: { workerPicture: {}, windowGpuParked: true }, settings: { video: {} } };
  let pending = false;
  let selected = 0;
  let drew = false;
  const runner = createPresentationRunner(state, {
    get: () => null,
    renderUpdate() {
      assert.equal(pending, false);
      drew = true;
      return true;
    },
  }, {
    openCombatPictureSource() {},
    advance() {
      pending = !!state.render.workerPicture && state.render.windowGpuParked;
      return { steps: 0 };
    },
    interpolationAlpha: () => 0,
    consumeLatestCompletedTick: () => 0,
    presentPendingWindowProjectiles() { pending = false; },
  }, {
    createWorkerPicture: () => ({
      select() {
        selected++;
        assert.equal(pending, true);
        delete state.render.workerPicture;
        state.render.windowGpuParked = false;
        return null;
      },
      close() {},
    }),
    requestFrame(callback) { frames.push(callback); return frames.length; },
    nowMs: () => 0, perfNow: () => 0,
    visibilityTarget: null, focusTarget: null, lifecyclePort: null, inputResumeTarget: null,
  });
  try {
    frames.shift()(1000 / 60);
    assert.equal(selected, 1);
    assert.equal(drew, true);
  } finally {
    runner.close();
  }
});

test('worker-owned flight releases consumed window history and requires a fresh applied roster to hand back', () => {
  const frames = [];
  const discarded = [];
  const requested = [];
  const returned = [];
  const state = {
    mode: 'flight', timeScale: 1, accumulator: 0, simTime: 10, ui: {},
    render: { workerPicture: {} }, settings: { video: {} },
  };
  let now = 0;
  let generation = 3;
  let rebuilding = false;
  let completed;
  let applied;
  let drawSucceeds = true;
  let retireOnSelection = false;
  const journal = {
    discardThrough(end) { discarded.push(end); },
    getRebuildGeneration: () => generation,
    hasRange: () => true,
    needsRebuild: () => rebuilding,
    requestRebuild(reason) { requested.push(reason); rebuilding = true; },
  };
  const runner = createPresentationRunner(state, {
    get() { return null; },
    renderUpdate(_alpha, _dt, frame) {
      if (state.render.workerPicture) {
        assert.equal(frame.journalRecordCount, 0);
        return false;
      }
      frame.journalAppliedSequence = applied;
      if (drawSucceeds) frame.recordWindowPicture();
      return true;
    },
  }, {
    openCombatPictureSource() {},
    advance: () => ({ steps: 0 }),
    interpolationAlpha: () => 0,
    consumeLatestCompletedTick(out) {
      if (!completed) return 0;
      Object.assign(out, { fullRebuild: false, rebuildGeneration: 0 }, completed);
      completed = null;
      return 1;
    },
  }, {
    presentationJournal: journal,
    createWorkerPicture: () => ({
      select() {
        if (retireOnSelection) delete state.render.workerPicture;
        return state.render.workerPicture ?? null;
      },
      recordWindowPicture() { returned.push(applied); },
      close() {},
    }),
    requestFrame(callback) { frames.push(callback); return frames.length; },
    nowMs: () => now, perfNow: () => now,
    visibilityTarget: null, focusTarget: null, lifecyclePort: null, inputResumeTarget: null,
  });
  const pump = () => frames.shift()(now += 1000 / 60);
  try {
    completed = { journalStart: 0, journalEnd: 20 };
    pump();
    completed = { journalStart: 20, journalEnd: 40 };
    pump();
    assert.deepEqual(discarded, [20, 40]);
    assert.deepEqual(requested, []);

    retireOnSelection = true;
    applied = 40;
    pump();
    assert.deepEqual(requested, ['window-picture-returned']);
    assert.deepEqual(returned, []);

    generation++;
    rebuilding = false;
    completed = { journalStart: 40, journalEnd: 46, fullRebuild: true, rebuildGeneration: generation };
    applied = 44;
    pump();
    assert.deepEqual(returned, []);
    applied = 46;
    drawSucceeds = false;
    pump();
    assert.deepEqual(discarded, [20, 40, 44, 46]);
    assert.deepEqual(returned, []);
    drawSucceeds = true;
    pump();
    assert.deepEqual(returned, [46]);
  } finally {
    runner.close();
  }
});

test('safe worker compatibility playback leaves the picture task and drains on cap skips', () => {
  const raf = [], tasks = [], calls = [];
  const state = {
    mode: 'flight', timeScale: 1, accumulator: 0, simTime: 10, ui: {},
    render: { displayHz: 60, admissionRunGeneration: 1 },
    settings: { video: { frameCap: 30, vsync: true } },
  };
  let time = 0;
  let drawSucceeds = true;
  const registry = {
    renderUpdate(_alpha, _dt, frame) {
      calls.push('draw');
      if (drawSucceeds) frame.recordPictureSubmitted();
      frame.worldSubmitted = drawSucceeds;
      return drawSucceeds;
    },
  };
  const simulation = {
    clockOwner: 'worker-local',
    advance() { throw new Error('the window must not advance the worker clock'); },
    prepareWithoutAdvance(options) {
      calls.push('controls');
      assert.equal(options?.deferCoveredReplyPlayback, true);
      return { steps: 0, compatibilityReplyDeferred: true };
    },
    consumeLatestCompletedTick() { return 0; },
    interpolationAlpha() { return 0; },
    readPictureForPresentation() { return packet(); },
    onPictureSubmitted() { calls.push('submitted'); },
    finishDeferredCompatibilityFrame() { calls.push('reply'); },
  };
  const previous = globalThis.__sfRfx;
  globalThis.__sfRfx = { ...previous, deferCoveredReplyPlayback: true };
  const runner = createPresentationRunner(state, registry, simulation, {
    requestFrame(callback) { raf.push(callback); return raf.length; },
    scheduleCompatibility(callback) { tasks.push(callback); },
    nowMs: () => time, perfNow: () => time,
    visibilityTarget: null, focusTarget: null, lifecyclePort: null, inputResumeTarget: null,
  });
  function pump() { raf.shift()(time += 1000 / 60); }
  try {
    pump();
    assert.deepEqual(calls, ['controls', 'draw', 'submitted']);
    tasks.shift()();
    assert.equal(calls.at(-1), 'reply');
    calls.length = 0;
    pump();
    assert.deepEqual(calls, ['controls']);
    tasks.shift()();
    assert.deepEqual(calls, ['controls', 'reply']);

    calls.length = 0;
    drawSucceeds = false;
    pump();
    assert.deepEqual(calls, ['controls', 'draw']);
    assert.equal(tasks.length, 1);
    runner.close();
    tasks.shift()();
    assert.deepEqual(calls, ['controls', 'draw']);
  } finally {
    runner.close();
    globalThis.__sfRfx = previous;
  }
});

test('ordinary flight reads packets only at presents and issues receipts before the compatibility tail', () => {
  const raf = [];
  const tasks = [];
  const calls = [];
  const linePaints = [];
  const acceptedAcquisition = Object.freeze({ selected: { targetId: 12, occupantGeneration: 1 } });
  const unshownAcquisition = Object.freeze({ selected: { targetId: 99, occupantGeneration: 1 } });
  const drawnMark = Object.freeze({ id: 12, displayed: true });
  let closeHudFault = false;
  let simulationClosed = false;
  const lineHud = {
    paintSubmittedLineMark(_state, previous, acquisition) {
      linePaints.push({ previous, acquisition });
      return drawnMark;
    },
    clearSubmittedLineMark() {
      if (closeHudFault) throw new Error('injected Line HUD disposal fault');
    },
  };
  let time = 0;
  let drawSucceeds = true;
  let transitionDuringDrain = false;
  let pendingTail = 1;
  const state = {
    mode: 'flight', timeScale: 1, accumulator: 0, simTime: 10, ui: {},
    render: { displayHz: 60, admissionRunGeneration: 1 },
    settings: { video: { frameCap: 30, vsync: true } },
  };
  const registry = {
    ctx: { bus: {
      pendingPresentationCount: () => pendingTail,
      drainPresentationTail(_budget, ms) {
        assert.ok(ms > 0 && ms <= 4);
        if (pendingTail > 0) {
          pendingTail--;
          calls.push('tail');
        }
      },
    } },
    renderUpdate(alpha, frameDt, presentationFrame) {
      return runRenderUpdatePhase({
        alpha, frameDt, presentationFrame, state,
        render: {
          prepareFrame(_alpha, _dt, frame) {
            calls.push('prepare');
            assert.deepEqual(frame.committedPicture, state.mode === 'flight' ? packet() : null);
          },
          drawPreparedFrame() {
            calls.push('draw');
            return drawSucceeds;
          },
        },
        ui: { frame() { calls.push('hud'); } },
      });
    },
    get(id) { return id === 'masslineHud' ? lineHud : null; },
  };
  const simulation = {
    fixedDt: 1 / 60,
    advance() { return { steps: 0 }; },
    consumeLatestCompletedTick() {
      calls.push('compat');
      state.masslineAcquisition = unshownAcquisition;
      if (transitionDuringDrain) state.mode = 'menu';
      return 0;
    },
    interpolationAlpha() { return 0; },
    readPictureForPresentation() {
      calls.push('packet');
      state.masslineAcquisition = acceptedAcquisition;
      return packet();
    },
    onPictureSubmitted(receipt) { calls.push(receipt.sequence); },
    close() { simulationClosed = true; },
  };
  const runner = createPresentationRunner(state, registry, simulation, {
    requestFrame(callback) { raf.push(callback); return raf.length; },
    scheduleCompatibility(callback) { tasks.push(callback); },
    nowMs: () => time, perfNow: () => time,
    visibilityTarget: null, focusTarget: null, lifecyclePort: null, inputResumeTarget: null,
  });
  function pump() { raf.shift()(time += 1000 / 60); }
  try {
    pump();
    assert.deepEqual(calls, ['packet', 'compat', 'prepare', 'draw', 3, 'hud']);
    assert.equal(state.render.getSubmittedLineMark(), drawnMark);
    assert.deepEqual(linePaints, [{ previous: null, acquisition: acceptedAcquisition }]);
    assert.equal(tasks.length, 1);
    pump();
    assert.deepEqual(calls, ['packet', 'compat', 'prepare', 'draw', 3, 'hud']);
    tasks.shift()();
    assert.equal(calls.at(-1), 'tail');

    drawSucceeds = false;
    pendingTail = 1;
    calls.length = 0;
    for (let i = 0; i < 2 && !calls.includes('draw'); i++) pump();
    assert.deepEqual(calls, ['packet', 'compat', 'prepare', 'draw', 'hud', 'tail']);
    assert.equal(tasks.length, 0);
    assert.equal(linePaints.length, 1);
    assert.equal(state.render.getSubmittedLineMark(), drawnMark);

    drawSucceeds = true;
    transitionDuringDrain = true;
    calls.length = 0;
    for (let i = 0; i < 2 && !calls.includes('draw'); i++) pump();
    assert.deepEqual(calls, ['packet', 'compat', 'prepare', 'draw', 'hud']);
    assert.equal(state.render.getSubmittedLineMark(), null);
  } finally {
    closeHudFault = true;
    assert.throws(() => runner.close(), /PresentationRunner close failed/);
  }
  assert.equal(state.render.getSubmittedLineMark, undefined);
  assert.equal(simulationClosed, true);
});

