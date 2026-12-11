import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { aftermathWrecks, IMPACT_COSMETIC_PER_TICK } from '../src/systems/aftermathWrecks.js';
import { SG02_PUBLISH_BODIES_PER_TICK } from '../src/core/sg02DynamicBodyOwner.js';

test('impact consumer bounds individual sprays and folds overflow by cell', () => {
  assert.equal(IMPACT_COSMETIC_PER_TICK, 48);
  assert.equal(SG02_PUBLISH_BODIES_PER_TICK, 64);
  const bus = createBus();
  const wreck = { id: 1, type: 'wreck' };
  const state = { tick: 7, entities: new Map([[1, wreck]]) };
  const system = Object.assign(Object.create(aftermathWrecks), { state });
  const processed = [];
  system._processImpactChips = payload => processed.push({ ...payload });
  bus.on('physics:impact', payload => system._shedImpactChips(payload));
  for (let i = 0; i < 300; i++) bus.emit('physics:impact', {
    aId: 1, bId: 2, dp: 2, pos: { x: i % 2 ? 0 : 160, z: 0 }, normal: { x: 1, z: 0 },
  });
  system._flushImpactChips();
  assert.equal(processed.length, 50);
  assert.equal(processed.reduce((sum, payload) => sum + payload.dp, 0), 600);
});

import { makeEntity } from '../src/core/entity.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';

test('native moving chips share telemetry over ticks while the ship stays current', async () => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: 1 / 60 });
  const bodies = [];
  for (let i = 0; i < 300; i++) bodies.push(makeEntity({ id: i + 1, type: 'wreck',
    pos: { x: (i % 20) * 30, z: Math.floor(i / 20) * 30 }, vel: { x: 10, z: 0 },
    radius: 2, mass: 3, collides: true,
    physicsBody: { schemaVersion: 1, shape: 'ball', radius: 2, mass: 3, dynamic: true },
    data: { collisionTearOff: true } }));
  const ship = makeEntity({ id: 400, type: 'ship', pos: { x: 2000, z: 2000 }, vel: { x: 10, z: 0 },
    radius: 3, mass: 10, collides: true,
    physicsBody: { schemaVersion: 1, shape: 'ball', radius: 3, mass: 10, dynamic: true }, data: {} });
  bodies.push(ship);
  try {
    owner.syncFromEntities(bodies);
    const seen = new Set();
    let current = [];
    const original = owner._publishTelemetry;
    owner._publishTelemetry = function (rec) { current.push(rec.entity.id); return original.call(this, rec); };
    for (let tick = 0; tick < 5; tick++) {
      current = [];
      owner.step(1 / 60);
      assert.ok(current.includes(ship.id));
      assert.ok(current.length <= 65);
      for (const id of current) seen.add(id);
    }
    assert.equal(seen.size, 301);
  } finally { owner.dispose(); }
});

import { spawnCollisionTearOff } from '../src/systems/hullFracture.js';
import { createGameState } from '../src/core/gameState.js';

test('native fracture chips pass through one another and still strike a ship', async () => {
  const state = createGameState(42);
  const helpers = { spawnEntity(spec) { const entity = makeEntity({ ...spec, id: state.nextEntityId++ });
    state.entities.set(entity.id, entity); state.entityList.push(entity); return entity; } };
  const chips = spawnCollisionTearOff({ state, helpers }, { victimId: 999, pos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, normal: { x: 1, z: 0 }, radius: 10, mass: 30, count: 2, closingSpeed: 30 });
  assert.equal(chips.length, 2);
  chips[0].pos = { x: -45, z: 0 }; chips[0].vel = { x: 90, z: 0 };
  chips[1].pos = { x: -25, z: 0 }; chips[1].vel = { x: 30, z: 0 };
  const ship = makeEntity({ id: 900, type: 'ship', pos: { x: 25, z: 0 }, vel: { x: 0, z: 0 },
    radius: 5, mass: 100, collides: true,
    physicsBody: { schemaVersion: 1, shape: 'ball', radius: 5, mass: 100, dynamic: true }, data: {} });
  const owner = await createSg02DynamicBodyOwner({ fixedDt: 1 / 60 });
  try {
    owner.syncFromEntities([...chips, ship]);
    let chipShip = false;
    let chipChip = false;
    for (let i = 0; i < 100; i++) {
      owner.step(1 / 60);
      for (const receipt of owner.drainContactImpacts()) {
        if ([receipt.aId, receipt.bId].includes(ship.id)) chipShip = true;
        else chipChip = true;
      }
    }
    assert.equal(chipChip, false);
    assert.equal(chipShip, true);
  } finally { owner.dispose(); }
});
