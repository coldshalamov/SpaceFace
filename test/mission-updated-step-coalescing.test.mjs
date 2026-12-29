// R6-partial — mission bookkeeping only needs to be RECENT, so the step's mission:updated
// publications fold to one per mission per tick. The drives and the mixed-in ops can publish
// the same mission several times in a step (progress, nav, twist, retry); every publication
// fans out to the sim-side observers and replays to main where the UI listeners re-run per
// emit. update() arms a coalescing façade (createMissionStepBus in src/systems/missions.js)
// around the whole step: repeat publishes of one mission merge (payloads union, last write
// wins per field) and flush when the step returns. Board-level publishes (missionId == null,
// which contractClauses answers with board writes), emissions outside the step window, and
// toasts (eventBus's STEP_DEFERRED_EVENTS ruling keeps them same-tick synchronous) all pass
// through untouched. These tests pin that contract at the system boundary.
import test from 'node:test';
import assert from 'node:assert/strict';

import { missions as missionsBase } from '../src/systems/missions.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { MISSION_TUNING } from '../src/data/missions.js';

class RecordingBus {
  constructor() {
    this.events = [];
  }

  on() { return () => {}; }

  off() {}

  emit(type, payload) {
    this.events.push({ type, payload });
  }
}

function bootSystem(stepBody) {
  const state = {
    meta: { seed: 'mission-step-coalescing' },
    mode: 'flight',
    simTime: 10,
    tick: 1,
    missions: {
      nextId: 3,
      active: [
        {
          id: 'm_1', status: 'active', type: 'escort', title: 'First', stationId: 'station_helios',
          destStationId: 'station_helios', params: {}, objectiveProgress: 0, objectiveTarget: 2,
          targetEntityIds: [],
        },
        {
          id: 'm_2', status: 'active', type: 'escort', title: 'Second', stationId: 'station_helios',
          destStationId: 'station_helios', params: {}, objectiveProgress: 0, objectiveTarget: 2,
          targetEntityIds: [],
        },
      ],
      boards: {},
      receipts: [],
      completedLog: [],
      config: { ...MISSION_TUNING, maxActive: 8 },
    },
    player: {
      credits: 1000,
      reputation: {},
      uniqueWrecks: { bearings: {} },
      cargo: { items: {}, capVolume: 100, usedVolume: 0, capMass: 100, usedMass: 0, richLots: [] },
    },
    playerId: 1,
    entities: new Map(),
    entityList: [],
    nav: { waypoint: null },
    ui: { trackedMissionId: null },
    story: {},
  };
  const bus = new RecordingBus();
  const system = Object.create(missionsBase);
  system.init({ state, bus, helpers: {}, registry: null });
  // The step body stands for whatever the real drives publish through this.bus; the contract
  // under test is the delivery cadence, not any one drive.
  system._updateStep = stepBody;
  return { system, bus, state };
}

test('repeat mission:updated publishes in one step land once per mission, merged', () => {
  const { system, bus } = bootSystem(() => {
    system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 1 });
    system.bus.emit('mission:updated', { missionId: 'm_2', objectiveProgress: 1 });
    system.bus.emit('mission:updated', { missionId: 'm_1', twist: 'spooked' });
    system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 2 });
  });

  system.update(1 / 60, system.state);

  const updates = bus.events.filter((e) => e.type === 'mission:updated');
  assert.equal(updates.length, 2, 'one emit per mission, not per publication');
  assert.deepEqual(
    updates.map((e) => e.payload.missionId),
    ['m_1', 'm_2'],
    'flush order is first-publication order',
  );
  assert.equal(updates[0].payload.objectiveProgress, 2, 'last write wins per field');
  assert.equal(updates[0].payload.twist, 'spooked', 'earlier fields survive the merge');
  assert.equal(updates[1].payload.objectiveProgress, 1);
});

test('board-level publishes, toasts and other events stay inline during the step', () => {
  const seen = [];
  const { system, bus } = bootSystem(() => {
    system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 1 });
    system.bus.emit('mission:updated', { missionId: null, stationId: 'station_helios' });
    system.bus.emit('toast', { text: 'Objective updated', kind: 'success', ttl: 3 });
    seen.push('step-end');
  });

  system.update(1 / 60, system.state);

  const board = bus.events.filter((e) => e.type === 'mission:updated' && e.payload && e.payload.missionId == null);
  const toasts = bus.events.filter((e) => e.type === 'toast');
  assert.equal(board.length, 1, 'board publishes are not held');
  assert.equal(bus.events.indexOf(board[0]) < bus.events.findIndex((e, i) => e.type === 'mission:updated' && e.payload && e.payload.missionId === 'm_1'), true,
    'the board publish lands before the step-end flush');
  assert.equal(toasts.length, 1, 'toasts are never queued by this system');
  const flushedMission = bus.events.findIndex((e) => e.type === 'mission:updated' && e.payload && e.payload.missionId === 'm_1');
  assert.equal(bus.events.indexOf(toasts[0]) < flushedMission, true,
    'a toast published mid-step delivers mid-step, ahead of the flush');
});

test('emissions outside the step window publish immediately', () => {
  const { system, bus } = bootSystem(() => {});

  system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 1 });

  const updates = bus.events.filter((e) => e.type === 'mission:updated');
  assert.equal(updates.length, 1, 'accept/refresh flows keep their immediate publish');
  assert.equal(updates[0].payload.missionId, 'm_1');
});

test('a listener publishing during the flush delivers inline, not chained', () => {
  // The flush disarms before its first emit: a reaction publish goes straight out (the
  // pre-façade behaviour) instead of queueing another flush round. Needs the real bus —
  // the recording stub does not dispatch to listeners.
  const state = {
    meta: { seed: 'mission-flush-reentrancy' },
    missions: { nextId: 1, active: [], boards: {}, receipts: [], completedLog: [], config: {} },
    player: { credits: 0, reputation: {}, cargo: { items: {}, capVolume: 1, usedVolume: 0, capMass: 1, usedMass: 0, richLots: [] } },
    entities: new Map(),
    entityList: [],
    nav: { waypoint: null },
    ui: {},
    story: {},
  };
  const realBus = createBus();
  const system = Object.create(missionsBase);
  system.init({ state, bus: realBus, helpers: {}, registry: null });
  system._updateStep = () => {
    system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 1 });
  };
  const seen = [];
  const off = realBus.on('mission:updated', (payload) => {
    seen.push(payload.missionId);
    if (payload.missionId === 'm_1') {
      system.bus.emit('mission:updated', { missionId: 'm_2', objectiveProgress: 1 });
    }
  });

  system.update(1 / 60, state);
  off();

  assert.deepEqual(seen, ['m_1', 'm_2'], 'the reaction publishes inline, in dispatch order');
});

test('a mid-step fault still flushes what the step already published', () => {
  const { system, bus } = bootSystem(() => {
    system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 1 });
    throw new Error('drive fault');
  });

  assert.throws(() => system.update(1 / 60, system.state), /drive fault/);
  const updates = bus.events.filter((e) => e.type === 'mission:updated');
  assert.equal(updates.length, 1, 'try/finally delivers the made publication, then rethrows');
});

test('M5: terminal facts stay immediate during the step, ahead of the coalesced flush', () => {
  const { system, bus } = bootSystem(() => {
    system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 1 });
    system.bus.emit('mission:expired', { missionId: 'm_2' });
    system.bus.emit('mission:accepted', { missionId: 'm_2' });
  });

  system.update(1 / 60, system.state);

  const types = bus.events.map((e) => e.type);
  assert.deepEqual(types, ['mission:expired', 'mission:accepted', 'mission:updated'],
    'terminal facts deliver inline in publication order; only mission:updated waits for the flush');
});

test('M5: a throwing flush observer cannot break the flush, leak into the next step, or block acceptance', () => {
  const state = createGameState(471);
  state.mode = 'flight';
  state.simTime = 1200;
  state.player.credits = 1000;
  state.player.cargo = { items: {}, usedVolume: 0, usedMass: 0, capVolume: 40 };
  state.missions = { config: { refreshSec: 600, maxActive: 8 }, nextId: 2,
    active: [{ id: 'm_1', status: 'active', type: 'escort', params: {}, targetEntityIds: [] }],
    boards: {}, receipts: [], completedLog: [] };
  const realBus = createBus();
  const system = Object.create(missionsBase);
  system.init({ state, bus: realBus, helpers: {}, registry: null });
  const seen = [];
  let armedThrow = true;
  realBus.on('mission:updated', (payload) => {
    seen.push(payload.missionId);
    if (armedThrow && payload.missionId === 'm_1') { armedThrow = false; throw new Error('observer fault'); }
  });
  system._updateStep = () => {
    system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 1 });
    system.bus.emit('mission:updated', { missionId: 'm_2', objectiveProgress: 1 });
    system.bus.emit('mission:updated', { missionId: 'm_1', twist: 'spooked' });
  };

  // The bus isolates listener faults: the flush completes its whole batch.
  system.update(1 / 60, state);
  assert.deepEqual(seen, ['m_1', 'm_2'], 'a failing observer loses only its own reaction, not the batch');

  // The next step inherits no pending messages from the faulted flush.
  system._updateStep = () => {};
  system.update(1 / 60, state);
  assert.deepEqual(seen, ['m_1', 'm_2'], 'nothing redelivers on the following step');

  // And the next ordinary acceptance still succeeds after the fault.
  state.missions.boards = { station_helios: { refreshEpoch: 0, slots: [{
    id: 'post-fault-freight', stationId: 'station_helios', type: 'cargo_delivery',
    title: 'After the fault', params: { cmdtyId: 'cmdty_food', qty: 1 },
    preloadedCargo: false, collateral_cr: 0, reward_cr: 10,
  }] } };
  system._ensureMissionTargets = () => {};
  system.trackMission = () => true;
  system._emitMissionTargetProjection = () => {};
  system._maybeSetBranch = () => {};
  system._startLongReadObjective = () => {};
  system._startWreckBoundStageObjective = () => {};
  const activeBefore = state.missions.active.length;
  assert.equal(system.acceptMission('post-fault-freight'), true, 'acceptance works after a flush fault');
  assert.equal(state.missions.active.length, activeBefore + 1, 'exactly one new contract accepted');
  assert.equal(state.missions.active.at(-1).title, 'After the fault');
});

test('M5: a docked early return still flushes the step, and the next flight step starts empty', () => {
  const { system, bus } = bootSystem(() => {
    system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 1 });
    // Stands for the dock-frozen early return inside the real _updateStep.
  });
  system.state.mode = 'docked';

  system.update(1 / 60, system.state);

  assert.equal(bus.events.filter((e) => e.type === 'mission:updated').length, 1,
    'publications made before the docked return flush normally');
  system.state.mode = 'flight';
  system._updateStep = () => {};
  system.update(1 / 60, system.state);
  assert.equal(bus.events.filter((e) => e.type === 'mission:updated').length, 1,
    'the next step inherits no pending messages');
});

test('a bus without the façade (the pre-change test pattern) still runs the step', () => {
  const state = {
    meta: { seed: 'raw-bus' },
    missions: { nextId: 1, active: [], boards: {}, receipts: [], completedLog: [], config: { ...MISSION_TUNING } },
    player: { credits: 0, reputation: {}, cargo: { items: {}, capVolume: 1, usedVolume: 0, capMass: 1, usedMass: 0, richLots: [] } },
    entities: new Map(),
    entityList: [],
    nav: { waypoint: null },
    ui: {},
    story: {},
  };
  const bus = new RecordingBus();
  const system = Object.create(missionsBase);
  system.state = state;
  system.bus = bus; // direct assignment, no init: no armMissionStep on this bus
  let ran = false;
  system._updateStep = () => { ran = true; };

  system.update(1 / 60, state);
  assert.equal(ran, true, 'the collar steps aside for a plain bus');
});

// J4 — quiet-state workload on the mission lane, with the REAL _updateStep under
// the coalescing collar (only the passenger-beat leaf drive and target top-up are
// stubbed, as in the M5 test above). One timeline with the other suites: idle →
// insert at tick 31 → clear/expire at 45 → restore/publish at 59. "Real updates"
// are the mission:updated deliveries a listener actually receives per tick.
function bootJourney() {
  const state = createGameState(471);
  state.mode = 'flight';
  state.simTime = 0;
  state.tick = 0;
  state.player.credits = 1000;
  state.missions = { config: { refreshSec: 600, maxActive: 8 }, nextId: 3,
    active: [
      { id: 'm_timed', status: 'active', type: 'cargo_delivery', title: 'Timed', params: {}, targetEntityIds: [], deadline_s: 45 / 60 },
      { id: 'm_1', status: 'active', type: 'cargo_delivery', title: 'First', params: {}, targetEntityIds: [] },
    ],
    boards: {}, receipts: [], completedLog: [] };
  const bus = createBus();
  const events = [];
  for (const type of ['mission:updated', 'mission:expired', 'toast']) {
    bus.on(type, (payload) => events.push({ tick: state.tick, type, payload }));
  }
  const system = Object.create(missionsBase);
  system.init({ state, bus, helpers: {}, registry: null });
  system._ensureMissionTargets = () => {};
  return { state, bus, system, events };
}

test('J4 journey: idle steps stay silent, insert@31 coalesces, timed job expires@45 while quiet, publish@59 delivers immediately', () => {
  const { state, system, events } = bootJourney();
  const at = (tick) => events.filter((e) => e.tick === tick);
  const describe = (list) => list.map((e) => `${e.type}:${e.payload && e.payload.missionId}`);

  // Activity is inserted through the drive leaf the real step calls every tick:
  // tick 31 publishes m_1 three times plus a board-level publish and a toast;
  // tick 45 publishes m_1 twice more (after the mission loop, where the deadline
  // is adjudicated). Everything else about the step is production code.
  system._drivePassengerBeats = () => {
    if (state.tick === 31) {
      system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 1 });
      system.bus.emit('mission:updated', { missionId: null, stationId: 'station_helios' });
      system.bus.emit('mission:updated', { missionId: 'm_1', twist: 'spooked' });
      system.bus.emit('toast', { text: 'Objective updated', kind: 'success', ttl: 3 });
      system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 2 });
    } else if (state.tick === 45) {
      system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 3 });
      system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 3 });
    }
  };

  const stepTo = (tick) => { state.tick = tick; state.simTime = tick / 60; system.update(1 / 60, state); };

  // Idle ticks 1..30: the real step delivers nothing at all.
  for (let t = 1; t <= 30; t++) {
    stepTo(t);
    assert.deepEqual(at(t), [], `idle tick ${t}: zero real updates`);
  }

  // Tick 31: three raw m_1 publishes land as one merged flush; the board-level
  // publish and the toast stay inline ahead of it (authored events unsuppressed).
  stepTo(31);
  assert.deepEqual(describe(at(31)),
    ['mission:updated:null', 'toast:undefined', 'mission:updated:m_1'],
    'tick 31: board + toast inline, one coalesced m_1 flush');
  const flushed31 = at(31).at(-1).payload;
  assert.equal(flushed31.objectiveProgress, 2, 'tick 31: last write wins');
  assert.equal(flushed31.twist, 'spooked', 'tick 31: earlier fields merge');

  // Ticks 32..44: quiet again — coalescing holds nothing back and invents nothing.
  for (let t = 32; t <= 44; t++) {
    stepTo(t);
    assert.deepEqual(at(t), [], `quiet tick ${t}: zero real updates`);
  }
  assert.ok(state.missions.active.some((m) => m.id === 'm_timed'), 'timed job still active before its deadline');

  // Tick 45: the timed job expires on schedule while the step is otherwise quiet.
  // The terminal fact and its toast deliver inline; both missions' coalesced
  // updates flush after, in first-publication order (m_timed, then m_1).
  stepTo(45);
  assert.deepEqual(describe(at(45)),
    ['mission:expired:m_timed', 'toast:undefined', 'mission:updated:m_timed', 'mission:updated:m_1'],
    'tick 45: expiry inline ahead of the flush, one update per mission');
  assert.equal(state.missions.active.some((m) => m.id === 'm_timed'), false, 'tick 45: timed job settled out of active');
  const receipt = state.missions.receipts.find((r) => r.missionId === 'm_timed');
  assert.equal(receipt && receipt.outcome, 'expired', 'tick 45: one expired receipt');
  assert.equal(receipt && receipt.at_s, 45 / 60, 'tick 45: receipt stamped at the deadline simTime');

  // Ticks 46..58: quiet after the clear.
  for (let t = 46; t <= 58; t++) {
    stepTo(t);
    assert.deepEqual(at(t), [], `post-clear tick ${t}: zero real updates`);
  }

  // Restore at tick 59: an outside-step publish (accept/refresh shape) delivers
  // immediately, and the tick-59 step inherits nothing pending from tick 45.
  system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 9 });
  const outside = events.filter((e) => e.payload && e.payload.missionId === 'm_1' && e.payload.objectiveProgress === 9);
  assert.equal(outside.length, 1, 'tick 59: outside-step publish delivered once, immediately');
  stepTo(59);
  assert.deepEqual(at(59), [], 'tick 59: the step itself stays quiet and redelivers nothing');
  assert.equal(events.filter((e) => e.type === 'mission:updated' && e.payload && e.payload.missionId === 'm_1').length, 3,
    'm_1 real updates across the journey: tick 31 flush + tick 45 flush + tick 59 outside-step');
});

test('J4 batch sizes: 1/5/15-tick steps expire the timed job at the same simTime with one coalesced update per step', () => {
  // The deadline is adjudicated on simTime, so batching steps cannot move it;
  // coalescing promises one delivered update per mission per STEP at any batch.
  const outcomes = [];
  for (const batch of [1, 5, 15]) {
    const { state, system, events } = bootJourney();
    let inserted = false;
    system._drivePassengerBeats = () => {
      if (!inserted && state.tick >= 31) {
        inserted = true;
        system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 1 });
        system.bus.emit('mission:updated', { missionId: 'm_1', twist: 'spooked' });
        system.bus.emit('mission:updated', { missionId: 'm_1', objectiveProgress: 2 });
      }
    };
    let insertDelivered = 0;
    for (let t = batch; t <= 60; t += batch) {
      state.tick = t;
      state.simTime = t / 60;
      const before = events.filter((e) => e.type === 'mission:updated' && e.payload && e.payload.missionId === 'm_1').length;
      const wasInserted = inserted;
      system.update(batch / 60, state);
      const after = events.filter((e) => e.type === 'mission:updated' && e.payload && e.payload.missionId === 'm_1').length;
      if (!inserted) assert.equal(after - before, 0, `batch ${batch} tick ${t}: quiet before insert`);
      else if (!wasInserted) insertDelivered = after - before;
    }
    const expired = events.filter((e) => e.type === 'mission:expired');
    const m1Updates = events.filter((e) => e.type === 'mission:updated' && e.payload && e.payload.missionId === 'm_1');
    const timedUpdates = events.filter((e) => e.type === 'mission:updated' && e.payload && e.payload.missionId === 'm_timed');
    const receipt = state.missions.receipts.find((r) => r.missionId === 'm_timed');
    outcomes.push({
      expiredCount: expired.length,
      expiryTick: expired.length ? expired[0].tick : null,
      receiptAtS: receipt ? receipt.at_s : null,
      insertDeliveredInOneStep: insertDelivered,
      m1UpdatesTotal: m1Updates.length,
      timedUpdatesTotal: timedUpdates.length,
      activeIds: state.missions.active.map((m) => m.id),
    });
    assert.equal(m1Updates.at(-1) && m1Updates[0].payload.objectiveProgress, 2, `batch ${batch}: merged payload`);
    assert.equal(m1Updates[0].payload.twist, 'spooked', `batch ${batch}: merged twist`);
  }
  assert.deepEqual(outcomes[1], outcomes[0], 'batch 5 causal outcomes equal batch 1');
  assert.deepEqual(outcomes[2], outcomes[0], 'batch 15 causal outcomes equal batch 1');
  assert.equal(outcomes[0].expiredCount, 1, 'one expiry at every batch size');
  assert.equal(outcomes[0].expiryTick, 45, 'expiry lands on the tick-45 step at every batch size');
  assert.equal(outcomes[0].receiptAtS, 45 / 60, 'receipt simTime identical across batches');
});
