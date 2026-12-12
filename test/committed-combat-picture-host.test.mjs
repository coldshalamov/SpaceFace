import assert from 'node:assert/strict';
import test from 'node:test';

import { createPresentationRunner } from '../src/core/loop.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { weaponDrawKey } from '../src/render/weapons/recipes.js';
import {
  COMBAT_DRAW_ROW as ROW, createCombatDrawPacketWriter, createSharedCombatDrawPacket,
} from '../src/runtime/combatDrawPacket.js';
import {
  createCommittedCombatFrameReceiver, createCommittedCombatFrameView, createCommittedCombatPictureHost,
  writeCommittedCombatFrame,
} from '../src/runtime/committedCombatFrame.js';
import { feedCombatTable } from './helpers/combatTableFeed.mjs';

function packet(lifecycleGeneration = 0) {
  return {
    admissionGeneration: 1, lifecycleGeneration, epoch: 2, sequence: 3, coverageTick: 20,
    gameplayCommit: 10, physicsCommit: 11, playerId: 7, timeOrigin: 1, monotonicMs: 100,
    resolvedInputSequence: 4, outcomeSequence: 5,
  };
}

test('committed readers retain the first actor and projectile across both transports', () => {
  for (const shared of [false, true]) {
    const coverage = packet();
    const state = { playerId: coverage.playerId, simTime: coverage.coverageTick / 60 };
    const layout = { capacity: 2 };
    const descriptor = shared ? createSharedCombatDrawPacket(layout.capacity, layout) : null;
    const writer = createCombatDrawPacketWriter(descriptor, layout);
    const view = createCommittedCombatFrameView();
    const receiver = createCommittedCombatFrameReceiver(view, () => coverage.admissionGeneration);
    if (descriptor) assert.ok(receiver.bindShared({ ...coverage, descriptor: structuredClone(descriptor) }));

    function publish(actorKey, tableFed = false) {
      const writeRow = (rows, offset, id, key) => {
        rows.fill(0, offset, offset + ROW.STRIDE);
        rows[offset + ROW.ID] = id;
        rows[offset + ROW.BIRTH_GENERATION] = 1;
        rows[offset + ROW.BIRTH_TICK] = 20;
        rows[offset + ROW.VISUAL_KEY] = key;
      };
      function appendCombatActorRows(_state, { rows }, start) {
        writeRow(rows, start * ROW.STRIDE, 7, actorKey);
        return 1;
      }
      appendCombatActorRows.confirmPublication = () => {};
      assert.ok(writeCommittedCombatFrame(writer, state, coverage, {
        ...coverage, outcomes: { sequenceForCoverage: () => 5 },
        fillProjectileRows: tableFed ? null : (_state, { rows }) => {
          writeRow(rows, 0, 24, weaponDrawKey('wpn_pulse_laser_s'));
          return { rowCount: 1 };
        },
        appendCombatActorRows, fillAcquisition: () => ({}),
      }));
      if (!descriptor) {
        const envelope = writer.takeTransfer();
        const moved = structuredClone(envelope, { transfer: [envelope.buffer] });
        assert.ok(writer.returnCredit(receiver.acceptTransfer({ ...coverage, ...moved })));
      }
      return receiver.read();
    }

    const first = publish(1_000_000_000);
    assert.equal(view.applyAccepted(first, coverage.admissionGeneration), true);
    feedCombatTable(view, first);
    assert.deepEqual(view.actors.entities.map(actor => actor.id), [7]);
    assert.deepEqual(view.projectiles.entities.map(bolt => bolt.id), [24]);

    const directView = createCommittedCombatFrameView();
    const reversed = first.rows.slice();
    reversed.copyWithin(0, ROW.STRIDE, 2 * ROW.STRIDE);
    reversed.set(first.rows.subarray(0, ROW.STRIDE), ROW.STRIDE);
    const reorderedFrame = { ...first, rows: reversed };
    assert.equal(directView.applyAccepted(reorderedFrame, coverage.admissionGeneration), true);
    feedCombatTable(directView, reorderedFrame);
    assert.deepEqual(directView.actors.entities.map(actor => actor.id), [7]);
    assert.deepEqual(directView.projectiles.entities.map(bolt => bolt.id), [24]);

    coverage.coverageTick++;
    coverage.gameplayCommit++;
    coverage.physicsCommit++;
    coverage.monotonicMs++;
    assert.equal(publish(999_999), first, 'an unknown key does not replace an accepted frame');
    assert.equal(receiver.getStats().invalid, 1);
    if (shared) {
      view.setTableFed(true);
      const actorOnly = publish(1_000_000_000, true);
      assert.equal(actorOnly.rowCount, 1);
      assert.equal(actorOnly.rows[ROW.ID], 7);
      assert.ok(view.applyAccepted(actorOnly, coverage.admissionGeneration));
      assert.deepEqual(view.projectiles.entities.map(bolt => bolt.id), [24], 'the table remains the sole bolt owner');
    }
  }
});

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

test('every window draw flushes pending projectiles before the renderer runs', () => {
  const frames = [];
  const state = { mode: 'flight', timeScale: 1, accumulator: 0, ui: {},
    render: {}, settings: { video: {} } };
  let pending = false;
  let drew = false;
  const runner = createPresentationRunner(state, {
    get: () => null,
    renderUpdate() {
      assert.equal(pending, false);
      drew = true;
      return true;
    },
  }, {
    advance() {
      pending = true;
      return { steps: 0 };
    },
    interpolationAlpha: () => 0,
    consumeLatestCompletedTick: () => 0,
    presentPendingWindowProjectiles() { pending = false; },
  }, {
    requestFrame(callback) { frames.push(callback); return frames.length; },
    nowMs: () => 0, perfNow: () => 0,
    visibilityTarget: null, focusTarget: null, lifecyclePort: null, inputResumeTarget: null,
  });
  try {
    frames.shift()(1000 / 60);
    assert.equal(drew, true);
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

