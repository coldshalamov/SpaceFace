// fh2-x-billet-one-blow — the freight lane runs where Swarm still flies: the Foundry from round four
// and the Cryo delivery in its own round. The Tethys Exchange room left the course, and its branch
// left the lane with it. These are the two cases the old Tethys test pinned (retire on retry, and
// the moving string asks the spatial index, never the whole entity store), moved onto the Foundry.

import { buildStepSpatialQuery } from '../src/core/spatialQuery.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import {
  CRYO_DELIVERY_FIRST_DEPART_S,
  FREIGHT_DEBUT_WAVE,
  FREIGHT_FIRST_DEPART_S,
  FREIGHT_STRING_COUNT,
  createFreightLaneDirector,
} from '../src/systems/freightLane.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { FOUNDRY_TRAIN } from '../src/data/foundryStages.js';
import { CRYO_ARENA_ID } from '../src/systems/cryoDriftArena.js';

function freightDirector(state, bus) {
  let nextId = 1000;
  return createFreightLaneDirector({ state, bus, helpers: {
    spawnEntity(spec) {
      const body = { ...spec, id: nextId++, alive: true };
      state.entities.set(body.id, body);
      state.entityList.push(body);
      return body;
    },
  } });
}

const freight = (state) => state.entityList.filter((e) => e.alive !== false && e.type === 'container');

test('a staged train takes one order per berth, waits through the break and clears on retry', t => {
  const run = { kind: 'survival', ruleset: 'swarm', arenaId: FOUNDRY_ARENA_ID, retireToken: 1,
    telemetry: { foundryLevel: { through: 8 } }, wave: 4 };
  const state = { run, simTime: 0, entityList: [], entities: new Map() };
  const bus = createBus();
  const director = freightDirector(state, bus);
  director.init();
  t.after(() => director.destroy());
  const orders = [];
  bus.on('freight:trainStand', p => orders.push(p));
  const arm = () => director.arm({ arenaId: run.arenaId, at: { x: 20, z: 0 }, wave: run.wave });
  arm();
  assert.deepEqual(orders, [FOUNDRY_TRAIN.berth]);
  const before = freight(state);
  assert.equal(before.length, FREIGHT_STRING_COUNT);
  assert.equal(before[0].pos.x, 20 + FOUNDRY_TRAIN.berth.x);
  director.teardown('wave_cleared');
  assert.equal(freight(state)[0].id, before[0].id);
  run.wave++;
  arm();
  assert.deepEqual(orders, [FOUNDRY_TRAIN.berth, FOUNDRY_TRAIN.wedge]);
  assert.equal(freight(state).length, FREIGHT_STRING_COUNT);
  assert.equal(freight(state)[0].pos.x, 20 + FOUNDRY_TRAIN.wedge.x);
  assert.ok(before.every(car => !car.alive));
  director.teardown('retry');
  assert.equal(freight(state).length, 0);
  bus.emit('freight:trainStand', FOUNDRY_TRAIN.berth);
  assert.equal(freight(state).length, 0, 'no rail remains to take an order');
});

test('the Foundry sends physical freight from round four and retires it on retry', () => {
  const state = { simTime: 0, entityList: [], entities: new Map() };
  const bus = createBus();
  const retired = [];
  bus.on('entity:retired', (p) => retired.push(p));
  const director = freightDirector(state, bus);
  director.init();
  director.arm({ arenaId: FOUNDRY_ARENA_ID, at: { x: 0, z: 0 }, installedAt: 0, wave: FREIGHT_DEBUT_WAVE });
  state.simTime = FREIGHT_FIRST_DEPART_S;
  director.update(1 / 60, state);
  assert.equal(freight(state).length, FREIGHT_STRING_COUNT);
  assert.ok(freight(state).every((body) => body.physicsBody.dynamic && body.data.masslineTetherable));
  assert.ok(freight(state).every((body) => body.data.name === 'FOUNDRY FREIGHT'));
  director.teardown('retry');
  assert.ok(state.entityList.every((body) => body.alive === false));
  assert.equal(retired.length, FREIGHT_STRING_COUNT);
  director.destroy();
});

test('the Cryo delivery departs at 8 s in its own round; a retired room id arms no lane', () => {
  const state = { simTime: 0, entityList: [], entities: new Map(), run: { ruleset: 'swarm' } };
  const director = freightDirector(state, createBus());
  director.init();
  director.arm({ arenaId: CRYO_ARENA_ID, at: { x: 0, z: 0 }, installedAt: 0, wave: 12 });
  state.simTime = CRYO_DELIVERY_FIRST_DEPART_S;
  director.update(1 / 60, state);
  assert.equal(freight(state).length, FREIGHT_STRING_COUNT);
  assert.ok(freight(state).every((body) => body.data.name === 'CRYO FREIGHT'));
  director.teardown('retry');
  // An old record naming the Tethys Exchange (or any room the lane does not serve) runs no traffic.
  for (const arenaId of ['tethys_hub', 'cinder_sluice']) {
    director.arm({ arenaId, at: { x: 0, z: 0 }, installedAt: 0, wave: 12 });
    state.simTime = 60;
    director.update(1 / 60, state);
    assert.equal(freight(state).length, 0, `${arenaId} fields no freight`);
  }
  director.destroy();
});

test('moving freight queries nearby indexed bodies without walking the entity store', () => {
  const state = createGameState(7);
  const bus = createBus();
  const contacts = [];
  const target = { id: 100, type: 'asteroid', alive: true, collides: true, radius: 12, mass: 20,
    pos: { x: -400, z: 25 }, vel: { x: 0, z: 0 }, data: {} };
  state.entities.set(target.id, target);
  state.entityList.push(target);
  buildStepSpatialQuery(state);
  state.entities.values = () => { throw new Error('whole entity store was scanned'); };
  const director = freightDirector(state, bus);
  bus.on('freight:contact', (p) => contacts.push(p));
  director.init();
  director.arm({ arenaId: FOUNDRY_ARENA_ID, at: { x: 0, z: 0 }, installedAt: 0, wave: FREIGHT_DEBUT_WAVE });
  state.simTime = FREIGHT_FIRST_DEPART_S;
  director.update(1 / 60, state);
  assert.ok(contacts.some((p) => p.targetId === target.id), 'a large body overlaps the indexed container');
  director.destroy();
});
