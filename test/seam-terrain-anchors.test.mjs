import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { terrainAnchors } from '../src/systems/terrainAnchors.js';

function boot() {
  const state = createGameState(47);
  state.simTime = 30;
  state.entityList = [];
  const bus = createBus();
  const spawned = [];
  let nextId = 100;
  const helpers = {
    hash32,
    mulberry32,
    spawnEntity(spec) {
      const entity = { id: nextId++, alive: true, ...spec };
      spawned.push(entity);
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
  };
  const system = Object.create(terrainAnchors);
  system.init({ state, bus, helpers });
  return { state, bus, system, spawned };
}

test('a bare encounter bubble grows two or three large rocks', () => {
  const { state, bus, system, spawned } = boot();
  try {
    bus.emit('encounter:telegraph', { encounterId: 'enc_1', pos: { x: 400, z: -200 } });
    assert.ok(spawned.length >= 2 && spawned.length <= 3, `expected 2-3 anchors, got ${spawned.length}`);
    for (const rock of spawned) {
      assert.equal(rock.type, 'asteroid');
      assert.ok(rock.radius >= 26);
      assert.equal(rock.data.terrainAnchor, true);
      assert.deepEqual(rock.data.terrainAnchorEncounterIds, ['enc_1']);
    }
    bus.emit('encounter:resolved', { encounterId: 'enc_1' });
    assert.equal(spawned[0].data.terrainAnchorEncounterIds.length, 0);
    assert.ok(spawned[0].data.despawnAt <= state.simTime + 45);
  } finally {
    system.destroy?.();
    bus.clear();
  }
});

test('cover never appears inside a ship already standing there, and the other rocks keep their places', () => {
  const telegraph = { encounterId: 'enc_1', pos: { x: 400, z: -200 } };
  const free = boot();
  free.bus.emit('encounter:telegraph', telegraph);
  const drawn = free.spawned.map(({ pos }) => ({ x: pos.x, z: pos.z }));
  free.system.destroy?.();
  const { state, bus, system, spawned } = boot();
  const ship = { id: 9, alive: true, type: 'ship', radius: 21, pos: { ...drawn[0] }, vel: { x: 0, z: 0 }, data: {} };
  state.entities.set(ship.id, ship);
  state.entityList.push(ship);
  bus.emit('encounter:telegraph', telegraph);
  assert.equal(spawned.length, drawn.length);
  for (const rock of spawned) {
    assert.ok(Math.hypot(rock.pos.x - ship.pos.x, rock.pos.z - ship.pos.z) > rock.radius + ship.radius);
  }
  assert.deepEqual(spawned.slice(1).map(({ pos }) => ({ x: pos.x, z: pos.z })), drawn.slice(1));
  system.destroy?.();
  bus.clear();
});
