import assert from 'node:assert/strict';
import test from 'node:test';

import { createPresentationRunner } from '../src/core/loop.js';
import {
  RENDER_ROW, RENDER_ROW_STRIDE, createRenderTable, createRenderTableReader, createRenderTableWriter,
} from '../src/core/renderTable.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { createCommittedCombatFrameView, createCommittedCombatPictureHost } from '../src/runtime/committedCombatFrame.js';
import { createProjectileDrawWriter } from '../src/runtime/projectileDrawFrames.js';
import { buildSimInitParts } from '../src/runtime/simWorkerChannel.js';

function packet(lifecycleGeneration = 0) {
  return {
    admissionGeneration: 1, lifecycleGeneration, epoch: 2, sequence: 3, coverageTick: 20,
    gameplayCommit: 10, physicsCommit: 11, playerId: 7, timeOrigin: 1, monotonicMs: 100,
    resolvedInputSequence: 4, outcomeSequence: 5,
  };
}

test('committed readers retain the first actor and projectile', () => {
  const coverage = packet();
  const actorEntity = {
    id: 7, alive: true, type: 'ship', occupantGeneration: 1,
    pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, y: 0, z: 0 }, data: {},
  };
  const projectile = {
    id: 24, occupantGeneration: 1, type: 'projectile', alive: true, ownerId: 7, radius: 0.5, team: 1,
    pos: { x: 2, y: 0, z: 8 }, vel: { x: 12, y: 0, z: 0 }, data: { weaponId: 'wp_pulse_pistol' },
  };
  const state = {
    playerId: coverage.playerId, tick: coverage.coverageTick, simTime: coverage.coverageTick / 60,
    entities: new Map([[actorEntity.id, actorEntity], [projectile.id, projectile]]),
    entityList: [actorEntity, projectile],
    entityIndex: { ready: true, projectiles: [projectile] },
  };
  const descriptor = buildSimInitParts({ renderTableCapacity: 2 }).renderTableDescriptor;
  const journal = { activePoseEntities: () => state.entityList, getActiveGeneration: () => 1 };
  const clock = { lifecycleGeneration: coverage.lifecycleGeneration };
  let actorKey = 1_000_000_000;
  // A refused actor fill aborts the RTB2 publication (counted write error) and leaves the
  // previously accepted slot and picture in place.
  const actorWriter = {
    begin() {},
    writeActor(_state, entity, rows, at, R) {
      if (actorKey === 999_999) throw new Error('unknown actor visual key');
      if (entity.id !== 7) return false;
      rows[at + R.BIRTH_GENERATION] = 1;
      rows[at + R.BIRTH_TICK] = 20;
      rows[at + R.VISUAL_KEY] = actorKey;
      return true;
    },
    playerRecipe: () => null,
    confirmPublication() {},
  };
  const fillProjectiles = createProjectileDrawWriter();
  let includeProjectiles = true;
  const writer = createRenderTableWriter(descriptor, {
    actors: actorWriter,
    groups: {
      projectiles: (s, columns) => includeProjectiles ? fillProjectiles(s, columns) : { rowCount: 0 },
    },
  });
  const reader = createRenderTableReader(descriptor);
  const view = createCommittedCombatFrameView();
  const directView = createCommittedCombatFrameView();
  function feedTable(target, snapshot) {
    const worldEpoch = snapshot.combat?.epoch ?? snapshot.epoch;
    target.projectiles.applyTable(snapshot, worldEpoch);
    target.beams.applyTable(snapshot);
    target.line.applyTable(snapshot, worldEpoch);
  }
  let sequence = 0;

  function publish(key, tableFed = false) {
    actorKey = key;
    includeProjectiles = !tableFed;
    state.entityList = tableFed ? [actorEntity] : [actorEntity, projectile];
    state.tick = coverage.coverageTick;
    state.simTime = coverage.coverageTick / 60;
    const combat = {
      epoch: coverage.epoch, sequence: ++sequence,
      admissionGeneration: coverage.admissionGeneration,
      gameplayCommit: coverage.gameplayCommit, physicsCommit: coverage.physicsCommit,
      resolvedInputSequence: coverage.resolvedInputSequence, outcomeSequence: coverage.outcomeSequence,
      timeOrigin: coverage.timeOrigin, monotonicMs: coverage.monotonicMs, stepCount: coverage.coverageTick,
    };
    writer.writeTick(state, coverage.coverageTick, state.simTime, coverage.monotonicMs,
      journal, clock, null, combat);
    return reader.read().snapshot;
  }

  const first = publish(1_000_000_000);
  assert.equal(view.applyAccepted(first.combat, coverage.admissionGeneration), true);
  feedTable(view, first);
  assert.deepEqual(view.actors.entities.map(actor => actor.id), [7]);
  assert.deepEqual(view.projectiles.entities.map(bolt => bolt.id), [24]);

  const reversed = first.rows.slice();
  reversed.copyWithin(0, RENDER_ROW_STRIDE, 2 * RENDER_ROW_STRIDE);
  reversed.set(first.rows.subarray(0, RENDER_ROW_STRIDE), RENDER_ROW_STRIDE);
  const reorderedFrame = { ...first.combat, rows: reversed };
  assert.equal(directView.applyAccepted(reorderedFrame, coverage.admissionGeneration), true);
  feedTable(directView, first);
  assert.deepEqual(directView.actors.entities.map(actor => actor.id), [7]);
  assert.deepEqual(directView.projectiles.entities.map(bolt => bolt.id), [24]);

  coverage.coverageTick++;
  coverage.gameplayCommit++;
  coverage.physicsCommit++;
  coverage.monotonicMs++;
  assert.equal(publish(999_999), first, 'an unknown key does not replace an accepted frame');
  assert.equal(writer.getStats().writeErrors, 1);
  const actorOnly = publish(1_000_000_000, true);
  assert.equal(actorOnly.combat.rowCount, 1);
  assert.equal(actorOnly.rows[RENDER_ROW.ID], 7);
  assert.ok(view.applyAccepted(actorOnly.combat, coverage.admissionGeneration));
  assert.deepEqual(view.projectiles.entities.map(bolt => bolt.id), [24], 'the table remains the sole bolt owner');
  const accepted = { ...view.observation };
  const accept = frame => view.applyAccepted(frame, coverage.admissionGeneration);
  assert.equal(accept(actorOnly.combat), false, 'duplicate');
  assert.equal(accept(first.combat), false, 'late');
  assert.equal(accept({ ...first.combat, sequence: sequence + 1 }), false, 'newer envelope with older coverage');
  assert.equal(accept({ ...actorOnly.combat, sequence: sequence + 1, admissionGeneration: 0 }), false);
  assert.deepEqual(view.observation, accepted, 'rejected replies cannot advance picture or outcome credit');

  writer.reset();
  coverage.epoch++;
  sequence = 0;
  assert.ok(accept(publish(1_000_000_000, true).combat), 'sequence restarts in the new world');
  assert.equal(accept(actorOnly.combat), false, 'a retired world may have a larger sequence');
  assert.equal(view.observation.epoch, coverage.epoch);
  assert.equal(view.observation.sequence, 1);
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
    clockOwner: 'worker-local',
    prepareWithoutAdvance() {
      pending = true;
      return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 };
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

test('a skipped or rejected picture still flushes controls without a second reply task', () => {
  const raf = [], tasks = [], calls = [];
  const state = {
    mode: 'flight', timeScale: 1, accumulator: 0, simTime: 10, ui: {},
    render: { displayHz: 60, admissionRunGeneration: 1 },
    settings: { video: { frameCap: 30, vsync: true } },
  };
  let time = 0;
  let drawSucceeds = true;
  const registry = {
    renderUpdate(presentationFrame) {
      calls.push('draw');
      if (drawSucceeds) presentationFrame.recordPictureSubmitted();
      presentationFrame.worldSubmitted = drawSucceeds;
      return drawSucceeds;
    },
  };
  const simulation = {
    clockOwner: 'worker-local',
    advance() { throw new Error('the window must not advance the worker clock'); },
    prepareWithoutAdvance(options) {
      calls.push('controls');
      assert.equal(options?.deferPoseProjection, true);
      return { steps: 0 };
    },
    consumeLatestCompletedTick() { return 0; },
    interpolationAlpha() { return 0; },
    readPictureForPresentation() { return packet(); },
    onPictureSubmitted() { calls.push('submitted'); },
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
    assert.deepEqual(calls, ['controls', 'draw', 'submitted']);
    assert.equal(tasks.length, 0);
    calls.length = 0;
    pump();
    assert.deepEqual(calls, ['controls']);
    assert.equal(tasks.length, 0);

    calls.length = 0;
    drawSucceeds = false;
    pump();
    assert.deepEqual(calls, ['controls', 'draw']);
    assert.equal(tasks.length, 0);
  } finally {
    runner.close();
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
    renderUpdate(presentationFrame) {
      return runRenderUpdatePhase({
        presentationFrame, state,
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
    clockOwner: 'worker-local',
    prepareWithoutAdvance() { return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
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

