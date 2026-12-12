import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { createRenderTable, createRenderTableWriter } from '../src/core/renderTable.js';
import { createRenderVitalEvents, entityVitalsOf } from '../src/runtime/laneSimulationService.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';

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
