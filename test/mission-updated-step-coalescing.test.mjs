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
