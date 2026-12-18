import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createRenderTable, createRenderTableWriter } from '../src/core/renderTable.js';
import { createRenderVitalEvents, entityVitalsOf } from '../src/runtime/laneSimulationService.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { applyEntityVitals, applySpawnInfos, createReadModel } from '../src/sim/runtime/simReadModel.js';

for (const transfer of [false, true]) test(`live ${transfer ? 'posted' : 'shared'} dials travel with poses, cold changes with exact-life events`, t => {
  const posts = [];
  let receive;
  const view = { entityList: [], entities: new Map(), settings: { controls: { mouse: {} } }, input: {}, meta: { seed: 1 },
    ui: { screenStack: [] }, render: {}, world: {}, mode: 'flight', timeScale: 1, tick: 0, simTime: 0 };
  const lane = createSimLaneRuntime({ state: view, registry: {}, bus: createBus(), clockMode: 'worker-local',
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    channelFactory: () => ({ post: m => posts.push(m), onMessage(h) { receive = h; }, terminate() {} }),
  });
  t.after(() => lane.close());
  const init = { ...posts[0] };
  if (transfer) { init.eventRing = { spillOnly: true }; delete init.renderTable; }
  const harness = createLeanWorkerHarness({ init });
  const table = transfer ? createRenderTable({ transfer, capacity: 32 }) : init.renderTable;
  const vitals = createRenderVitalEvents();
  const writer = createRenderTableWriter(table, { vitals });
  receive({ kind: 'ready', seq: init.seq, leanTransport: { ...harness.ready,
    renderTable: true, renderRoster: true, transferRoster: transfer } });
  const ship = { type: 'ship', id: 5, occupantGeneration: 8, pos: { x: 9, y: 0, z: 1 }, vel: { x: 3, z: 4 },
    rot: 1, bank: 0, pitch: 0, angVel: 0, hull: 90, hullMax: 100, shield: 0, shieldMax: 23, cap: 2, capMax: 20,
    heat: 0, heatMax: 100, fuel: 0, fuelMax: 40, alive: true, collides: true, radius: 5, mass: 51, team: 2,
    physicsBody: { dynamic: false, mass: 120 }, isPlayer: false, boost: { energy: 1, max: 6 },
    data: { ai: { fsm: 'patrol' }, propulsionRuntime: { cmdThrottle: 0.6 } } };
  const state = { entities: new Map([[5, ship]]), tick: 0, simTime: 0, playerId: 99 };
  const journal = { activePoseEntities: () => state.entities.values(), getActiveGeneration: () => 1 };
  function deliver(spawnInfos, entityVitals) {
    harness.publish({ tick: state.tick, stateTick: state.tick, simTime: state.simTime, lifecycleGeneration: 0,
      pack: { count: 0 }, spawnInfos, entityVitals }, { detail: false, deliver: receive });
    pumpLane(lane);
  }
  function spawn(e) {
    vitals.visit(state, e, true);
    deliver([{ entityId: e.id, type: e.type, occupantGeneration: e.occupantGeneration, alive: true,
      x: e.pos.x, z: e.pos.z, radius: e.radius, vitals: entityVitalsOf(e), data: e.data }], []);
  }
  let buffer;
  function publish() {
    state.simTime = ++state.tick / 60;
    assert.equal(writer.writeTick(state, state.tick, state.simTime, 0, journal), 1);
    if (transfer) {
      const next = writer.takeTransfer(buffer);
      if (buffer) assert.equal(next, buffer);
      buffer = next;
      receive({ kind: 'poseTable', buffer: next });
    }
    lane.runner.prepareWithoutAdvance();
  }
  spawn(ship);
  const row = view.entities.get(5);
  for (let i = 0; i < 600; i++) {
    ship.hull = i % 97;
    ship.shieldMax = 1 + i % 23;
    ship.shield = i % ship.shieldMax;
    ship.cap = i % 20;
    ship.fuel = i % 41;
    ship.heat = i % 100;
    ship.mass = 4 + i;
    ship.radius = i % 7;
    ship.ttl = 600 - i;
    ship.collides = (i & 1) === 0;
    ship.physicsSleeping = !ship.collides;
    ship.physicsBody.dynamic = i > 20;
    ship.boost.energy = (i % 60) / 10;
    ship.pos.x = 1 + i;
    ship.vel.x = i / 60;
    ship.data.propulsionRuntime.cmdThrottle = i / 610;
    publish();
    assert.deepEqual(vitals.drain(state), [], 'movement or a changing gauge never creates a cold event');
    const expected = entityVitalsOf(ship);
    for (const [key, value] of Object.entries(expected)) {
      if (key === 'vx' || key === 'vz') assert.equal(row.vel[key[1]], value, key);
      else assert.equal(row[key], value, key);
    }
    assert.equal(row.pos.x, ship.pos.x);
    assert.equal(row.boost.energy, ship.boost.energy);
  }
  ship.data.ai.fsm = 'flank';
  publish();
  ship.data.ai.fsm = 'break';
  publish();
  const changed = vitals.drain(state);
  assert.deepEqual(changed, [[5, { aiFsm: 'break' }, 8]]);
  deliver([], changed);
  assert.equal(row.data.ai.fsm, 'break');
  // Mixed cold patch from the live producer: changed AI state, machine work
  // and a rider start ride one drain into the facade's nested objects.
  const facadeData = row.data;
  const facadeAi = row.data.ai;
  ship.data.ai.fsm = 'inspect';
  ship.data.machine = { repairing: false, working: true };
  ship.data.swarmAffix = 'rider';
  ship.data.swarmRide = { life: 8, until: state.tick + 240 };
  state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active' };
  publish();
  const mixed = vitals.drain(state);
  assert.equal(mixed.length, 1);
  assert.equal(mixed[0][1].aiFsm, 'inspect');
  assert.equal(mixed[0][1].machineWorking, true);
  assert.equal(mixed[0][1].swarmRideTell, 8);
  deliver([], mixed);
  assert.equal(row.data, facadeData, 'mixed patch keeps the nested data object');
  assert.equal(row.data.ai, facadeAi, 'mixed patch keeps the nested ai object');
  assert.equal(row.data.ai.fsm, 'inspect');
  assert.equal(row.data.ai.state, 'inspect');
  assert.equal(row.data.machine.working, true);
  assert.equal(row.data.machine.repairing, false);
  assert.equal(row.data.swarmRideActive, true);
  assert.equal(row.data.swarmRideTellLife, 8);
  // Signed rider clear rides the next cold patch together with the AI change.
  ship.data.ai.fsm = 'hold';
  delete ship.data.swarmRide;
  publish();
  const clearing = vitals.drain(state);
  assert.equal(clearing.length, 1);
  assert.equal(clearing[0][1].aiFsm, 'hold');
  assert.equal(clearing[0][1].swarmRideTell, -8);
  deliver([], clearing);
  assert.equal(row.data.ai.fsm, 'hold');
  assert.equal(row.data.swarmRideActive, false);
  assert.equal(row.data.swarmRideTellLife, 8);
  assert.equal(row.data.machine.working, true);
  const next = { ...ship, occupantGeneration: 9, hull: 17, data: { ai: { fsm: 'fresh' } } };
  state.entities.set(5, next);
  spawn(next);
  deliver([], changed);
  const replacement = view.entities.get(5);
  assert.notEqual(replacement, row);
  assert.equal(replacement.hull, 17, 'held old slot cannot donate hull');
  assert.equal(replacement.data.ai.fsm, 'fresh', 'late old event cannot donate AI state');
  next.hull = 4;
  publish();
  assert.equal(replacement.hull, 4);
  assert.equal(writer.getStats().overflowRows, 0);
  for (const [generation, sequence, expected] of [[0, 12, 12], [1, 13, 12], [0, 14, 14]]) {
    harness.publish({ tick: state.tick, stateTick: state.tick, lifecycleGeneration: generation, commandSequence: sequence },
      { detail: false, deliver: receive });
    pumpLane(lane);
    assert.equal(lane.getDiagnostics().workerClockLastAppliedCommandSequence, expected);
  }
});

// Cold patches carry only the families that changed. Applying one must fold
// exactly those families: on this sparse ordinary patch object (wrapped only
// to record property reads) no unrelated fold may read a missing field. The
// pre-loop nemesis probe and the generation matchers' hasOwn checks are the
// existing exceptions the allow-lists name; hasOwn performs no get.
test('single, mixed and clearing cold patches fold only their present families', () => {
  function tracked(fields) {
    const reads = [];
    const proxy = new Proxy(fields, {
      get(target, key, receiver) {
        if (typeof key === 'string') reads.push(key);
        return Reflect.get(target, key, receiver);
      },
    });
    return { fields: proxy, reads };
  }
  function assertReadsWithin(reads, allowed, label) {
    for (const read of reads) assert.ok(allowed.includes(read), `${label}: unrelated read of ${read}`);
  }
  const model = createReadModel();

  // Single-family patch: only aiFsm, produced by the cold-event producer.
  const aiProducer = { id: 7, type: 'ship', occupantGeneration: 3, alive: true, vel: { x: 0, z: 0 },
    data: { ai: { fsm: 'patrol' } } };
  const aiEvents = createRenderVitalEvents();
  const aiState = { entities: new Map([[7, aiProducer]]), tick: 0, simTime: 0, playerId: 99 };
  aiEvents.visit(aiState, aiProducer, true);
  aiEvents.drain(aiState);
  aiProducer.data.ai.fsm = 'break';
  aiEvents.visit(aiState, aiProducer);
  const aiPatch = aiEvents.drain(aiState);
  assert.deepEqual(aiPatch, [[7, { aiFsm: 'break' }, 3]]);
  applySpawnInfos(model, [{ entityId: 7, type: 'ship', alive: true, x: 0, y: 0, z: 0, radius: 5,
    occupantGeneration: 3, vitals: {}, data: { ai: { fsm: 'patrol' } } }]);
  const aiRow = model.entities.get(7);
  const aiData = aiRow.data;
  const aiObject = aiRow.data.ai;
  let aiPoseCalls = 0;
  const single = tracked(aiPatch[0][1]);
  applyEntityVitals(model, [[7, single.fields]], null, null, () => aiPoseCalls++);
  assert.equal(aiPoseCalls, 0, 'an aiFsm patch is not a pose change');
  assert.equal(aiRow.data, aiData, 'single patch keeps the nested data object');
  assert.equal(aiRow.data.ai, aiObject, 'single patch keeps the nested ai object');
  assert.equal(aiRow.aiFsm, 'break');
  assert.equal(aiRow.data.ai.fsm, 'break');
  assert.equal(aiRow.data.ai.state, 'break');
  assertReadsWithin(single.reads, ['nemesisLivingHullJson', 'aiFsm'], 'single aiFsm patch');
  assert.ok(single.reads.includes('aiFsm'));

  // Explicit null clear from the producer (emptied AI state) folds the same way.
  aiProducer.data.ai.fsm = '';
  aiEvents.visit(aiState, aiProducer);
  const aiClearPatch = aiEvents.drain(aiState);
  assert.deepEqual(aiClearPatch, [[7, { aiFsm: null }, 3]]);
  const aiClearing = tracked(aiClearPatch[0][1]);
  applyEntityVitals(model, [[7, aiClearing.fields]], null, null, () => aiPoseCalls++);
  assert.equal(aiPoseCalls, 0);
  assert.equal(aiRow.aiFsm, null);
  assert.equal(aiRow.data.ai.fsm, null);
  assert.equal(aiRow.data.ai.state, null);
  assertReadsWithin(aiClearing.reads, ['nemesisLivingHullJson', 'aiFsm'], 'aiFsm null clear');

  // Mixed patch: AI change, machine work and rider start in one producer drain.
  const mixedProducer = { id: 8, type: 'ship', occupantGeneration: 4, alive: true, vel: { x: 0, z: 0 },
    data: { ai: { fsm: 'patrol' }, machine: { repairing: false, working: false },
      swarmAffix: 'rider', swarmRide: { life: 4, until: 100 } } };
  const mixedEvents = createRenderVitalEvents();
  const mixedState = { entities: new Map([[8, mixedProducer]]), tick: 10, simTime: 0, playerId: 99,
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active' } };
  mixedEvents.visit(mixedState, mixedProducer, true);
  mixedEvents.drain(mixedState);
  mixedProducer.data.ai.fsm = 'inspect';
  mixedProducer.data.machine.working = true;
  mixedEvents.visit(mixedState, mixedProducer);
  const mixedPatch = mixedEvents.drain(mixedState);
  assert.deepEqual(mixedPatch, [[8, { aiFsm: 'inspect', machineRepairing: false,
    machineWorking: true, swarmRideTell: 4 }, 4]]);
  applySpawnInfos(model, [{ entityId: 8, type: 'ship', alive: true, x: 0, y: 0, z: 0, radius: 5,
    occupantGeneration: 4, vitals: {},
    data: { ai: { fsm: 'patrol' }, machine: { repairing: false, working: false } } }]);
  const mixedRow = model.entities.get(8);
  const mixedData = mixedRow.data;
  const mixedAi = mixedRow.data.ai;
  const mixedMachine = mixedRow.data.machine;
  let mixedPoseCalls = 0;
  const mixed = tracked(mixedPatch[0][1]);
  applyEntityVitals(model, [[8, mixed.fields]], null, null, () => mixedPoseCalls++);
  assert.equal(mixedPoseCalls, 0, 'a mixed cold patch is not a pose change');
  assert.equal(mixedRow.data, mixedData, 'mixed patch keeps the nested data object');
  assert.equal(mixedRow.data.ai, mixedAi, 'mixed patch keeps the nested ai object');
  assert.equal(mixedRow.data.machine, mixedMachine, 'mixed patch keeps the nested machine object');
  assert.equal(mixedRow.data.ai.fsm, 'inspect');
  assert.equal(mixedRow.data.machine.working, true);
  assert.equal(mixedRow.data.machine.repairing, false);
  assert.equal(mixedRow.data.swarmRideActive, true);
  assert.equal(mixedRow.data.swarmRideTellLife, 4);
  const mixedAllowed = ['nemesisLivingHullJson', 'aiFsm', 'machineRepairing', 'machineWorking', 'swarmRideTell'];
  assertReadsWithin(mixed.reads, mixedAllowed, 'mixed patch');

  // Signed rider clear produced by removing the ride: same families, cleared mark.
  delete mixedProducer.data.swarmRide;
  mixedEvents.visit(mixedState, mixedProducer);
  const riderClearPatch = mixedEvents.drain(mixedState);
  assert.equal(riderClearPatch[0][1].swarmRideTell, -4);
  const riderClearing = tracked(riderClearPatch[0][1]);
  applyEntityVitals(model, [[8, riderClearing.fields]], null, null, () => mixedPoseCalls++);
  assert.equal(mixedPoseCalls, 0);
  assert.equal(mixedRow.data.swarmRideActive, false);
  assert.equal(mixedRow.data.swarmRideTellLife, 4);
  assert.equal(mixedRow.data.ai.fsm, 'inspect');
  assert.equal(mixedRow.data.machine.working, true);
  assertReadsWithin(riderClearing.reads, mixedAllowed, 'rider clear patch');

  // Velocity rides the fast vitals row (entityVitalsOf), not cold events: its
  // family folds vel and reports exactly one pose change.
  const fastPatch = tracked(entityVitalsOf({ vel: { x: 9, z: 4 } }));
  let velocityPoseCalls = 0;
  let posedRow = null;
  applyEntityVitals(model, [[8, fastPatch.fields]], null, null, row => { velocityPoseCalls++; posedRow = row; });
  assert.equal(mixedRow.vel.x, 9);
  assert.equal(mixedRow.vel.z, 4);
  assert.equal(velocityPoseCalls, 1, 'changed vx/vz report one pose change');
  assert.equal(posedRow, mixedRow);
  assertReadsWithin(fastPatch.reads, ['nemesisLivingHullJson', 'vx', 'vz', 'fixedBody', 'bodyMassT'],
    'velocity patch');
});
