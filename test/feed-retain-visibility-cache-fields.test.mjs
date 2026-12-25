import assert from 'node:assert/strict';
import test from 'node:test';

import { createPresentationQueries } from '../src/render/presentationQueries.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';

function entity(id, { x = 0, z = 0, radius = 4 } = {}) {
  return {
    id, type: 'ship', alive: true,
    pos: { x, y: 0, z }, prevPos: { x, y: 0, z },
    rot: 0, prevRot: 0, bank: 0, pitch: 0, prevPitch: 0,
    radius, flags: {}, presentationVisualRevision: 0,
  };
}

function bind(world, value) {
  const handle = world.handleForEntityId(value.id);
  const mesh = { userData: {}, position: { x: value.pos.x, y: 0, z: value.pos.z } };
  assert.equal(world.bindMesh(handle, mesh, value, value.radius), true);
}

function addEntity(world, id, options) {
  const value = entity(id, options);
  world.allocateEntity(value, 1);
  bind(world, value);
  return value;
}

test('panning across the same 500 bodies reuses ID order, then grows without losing admissions', () => {
  const world = createPresentationWorld({ capacity: 512, cellSize: 512 });
  for (let id = 500; id >= 1; id--) addEntity(world, id, { x: id * 10 });
  const queries = createPresentationQueries(world);
  const sweep = x => queries.query({ bounds: { x, z: 0, halfX: 10000, halfZ: 10000 } });
  const warm = sweep(2500);
  assert.equal(warm.visibleCount, 500);
  const candidates = warm.candidateSlots;
  const columns = world.entryMotionX;
  const ids = Array.from({ length: 500 }, (_, i) => i + 1);
  const idOf = slot => world.entityIds[slot];
  assert.deepEqual(warm.visibleSlots.map(idOf), ids);
  let sorts = 0;
  candidates.sort = function(compare) { sorts++; return Array.prototype.sort.call(this, compare); };
  for (let frame = 1; frame <= 10; frame++) {
    const result = sweep(2500 + frame * 137);
    assert.equal(result.candidateSlots, candidates);
    assert.deepEqual(result.visibleSlots.map(idOf), ids);
    assert.equal(result.newlyVisibleCount, 0);
  }
  assert.equal(sorts, 0);
  assert.equal(world.entryMotionX, columns);
  for (let id = 600; id > 500; id--) addEntity(world, id, { x: id * 10 });
  const grown = sweep(3137);
  assert.equal(grown.visibleCount, 600);
  assert.equal(grown.newlyVisibleCount, 100);
  assert.deepEqual(grown.visibleSlots.map(idOf), Array.from({ length: 600 }, (_, i) => i + 1));
});

test('slot reuse invalidates ID order and withheld visibility, even with the same candidate count', () => {
  const world = createPresentationWorld({ capacity: 16, cellSize: 512 });
  addEntity(world, 7, { x: 0 });
  addEntity(world, 9, { x: 0 });
  const queries = createPresentationQueries(world);
  const query = () => queries.query({ bounds: { x: 0, z: 0, halfX: 40, halfZ: 40 } });
  const idOf = slot => world.entityIds[slot];
  const slot = world.getSlotForEntityId(7);
  assert.deepEqual(query().visibleSlots.map(idOf), [7, 9]);
  const generation = world.slotGenerations[slot];
  world.retire(7);
  addEntity(world, 7, { x: 80 });
  assert.equal(world.getSlotForEntityId(7), slot);
  assert.notEqual(world.slotGenerations[slot], generation);
  assert.deepEqual(query().visibleSlots.map(idOf), [9], 'new life does not inherit the old edge pad');
  world.retire(7);
  addEntity(world, 12, { x: 0 });
  const result = query();
  assert.deepEqual(result.visibleSlots.map(idOf), [9, 12]);
  assert.deepEqual(result.newlyVisibleSlots, [slot]);
  assert.deepEqual(result.hiddenSlots, []);
});
