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

test('fast sweep over 500 entities allocates no visibility-cache entries after warmup', () => {
  const world = createPresentationWorld({ capacity: 512, cellSize: 512 });
  for (let id = 1; id <= 500; id++) addEntity(world, id, { x: id * 10 });
  const queries = createPresentationQueries(world);
  const origin = { x: 0, z: 0 };

  // Warmup query at a wide view covering every entity.
  const warm = queries.query({
    bounds: { x: 2500, z: 0, halfX: 10000, halfZ: 10000 }, origin, playerId: null,
  });
  assert.equal(warm.visibleCount, 500);
  const warmCache = world.visCache;
  const warmEntries = new Map();
  for (let id = 1; id <= 500; id++) {
    const slot = world.getSlotForEntityId(id);
    warmEntries.set(id, world.visCache[slot]);
    assert.ok(warmEntries.get(id), `entry allocated for entity ${id} at warmup`);
  }

  // High-speed sweep: the moving bounds change the cache key on every query,
  // so every entity misses on every frame — the old code minted 500 fresh
  // entry objects per query here.
  let lastBoundsX = 0;
  for (let frame = 1; frame <= 10; frame++) {
    lastBoundsX = 2500 + frame * 137;
    const result = queries.query({
      bounds: { x: lastBoundsX, z: 0, halfX: 10000, halfZ: 10000 }, origin, playerId: null,
    });
    assert.equal(result.visibleCount, 500);
  }

  assert.equal(world.visCache, warmCache);
  assert.equal(world.visCache.length, warmCache.length);
  for (let id = 1; id <= 500; id++) {
    const slot = world.getSlotForEntityId(id);
    const entry = world.visCache[slot];
    assert.equal(entry, warmEntries.get(id), `entity ${id} entry retained across sweep`);
    assert.equal(entry.entityId, id);
    assert.equal(entry.generation, world.slotGenerations[slot]);
    assert.equal(entry.boundsX, lastBoundsX);
    assert.equal(entry.result, true);
  }

  // Capacity growth allocates entries for the new slots only; the retained
  // 500 keep their identity.
  for (let id = 501; id <= 600; id++) addEntity(world, id, { x: id * 10 });
  const grown = queries.query({
    bounds: { x: 3137, z: 0, halfX: 10000, halfZ: 10000 }, origin, playerId: null,
  });
  assert.equal(grown.visibleCount, 600);
  for (let id = 1; id <= 500; id++) {
    assert.equal(world.visCache[world.getSlotForEntityId(id)], warmEntries.get(id));
  }
  for (let id = 501; id <= 600; id++) {
    const entry = world.visCache[world.getSlotForEntityId(id)];
    assert.ok(entry);
    assert.equal(entry.entityId, id);
  }
});

test('slot reuse clears the retained entry and overwrites every field for the new occupant', () => {
  const world = createPresentationWorld({ capacity: 16, cellSize: 512 });
  addEntity(world, 7, { x: 0 });
  const queries = createPresentationQueries(world);
  const options = {
    bounds: { x: 0, z: 0, halfX: 40, halfZ: 40 },
    origin: { x: 0, z: 0 },
    playerId: null,
  };
  const slot = world.getSlotForEntityId(7);
  const first = queries.query(options);
  assert.deepEqual(first.visibleSlots.map((s) => world.entityIds[s]), [7]);

  const entry = world.visCache[slot];
  assert.equal(entry.entityId, 7);
  assert.equal(entry.x, 0);
  assert.equal(entry.result, true);
  const generationBefore = world.slotGenerations[slot];

  assert.equal(world.retire(7), true);
  assert.equal(world.visCache[slot], entry);
  assert.ok(Number.isNaN(entry.entityId));
  assert.ok(Number.isNaN(entry.generation));

  // Same entity id, new life, outside the cull but inside the same coarse
  // spatial cell, so the ordinary candidate walk still reaches it.
  addEntity(world, 7, { x: 80 });
  assert.equal(world.getSlotForEntityId(7), slot);
  assert.notEqual(world.slotGenerations[slot], generationBefore);

  const second = queries.query(options);
  assert.deepEqual(second.visibleSlots.map((s) => world.entityIds[s]), []);
  assert.equal(world.visCache[slot], entry);
  assert.equal(entry.entityId, 7);
  assert.equal(entry.generation, world.slotGenerations[slot]);
  assert.equal(entry.x, 80);
  assert.equal(entry.result, false);
});
