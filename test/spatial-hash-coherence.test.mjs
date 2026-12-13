import test from 'node:test';
import assert from 'node:assert/strict';

import { SpatialHash } from '../src/core/spatialHash.js';

function body(id, x, z, radius = 4) {
  return { id, pos: { x, z }, radius, alive: true, collides: true };
}

function ids(out) {
  return out.map((e) => e.id).sort((a, b) => a - b);
}

test('coherent query sees a static-layer replacement even when the dynamic owner never moved', () => {
  const hash = new SpatialHash(64);
  const ship = body(1, 0, 0);
  const oldRock = body(2, 8, 0);
  hash.rebuildLayers([oldRock], [ship], 1);
  const first = hash.queryRadiusCoherent('ship', 0, 0, 10, []);
  assert.deepEqual(ids(first), [1, 2]);

  oldRock.alive = false;
  const newRock = body(3, 8, 0);
  hash.rebuildLayers([newRock], [ship], 2);
  const out = hash.queryRadiusCoherent('ship', 0, 0, 10, []);
  assert.deepEqual(ids(out), [1, 3], 'the coherent record must not serve the retired static layer');
  assert.equal(out.includes(newRock), true);
  assert.equal(out.includes(oldRock), false);
});

test('coherent query picks up a static body added after the cache filled an empty static layer', () => {
  const hash = new SpatialHash(64);
  const ship = body(1, 0, 0);
  hash.rebuildLayers([], [ship], 1);
  assert.deepEqual(ids(hash.queryRadiusCoherent('ship', 0, 0, 10, [])), [1]);

  const rock = body(2, 8, 0);
  hash.rebuildLayers([rock], [ship], 2);
  const out = hash.queryRadiusCoherent('ship', 0, 0, 10, []);
  assert.deepEqual(ids(out), [1, 2], 'the spawned static body must appear in the next coherent query');
});

test('coherent query stops returning a static body the next layer revision removed', () => {
  const hash = new SpatialHash(64);
  const ship = body(1, 0, 0);
  const rock = body(2, 8, 0);
  hash.rebuildLayers([rock], [ship], 1);
  hash.queryRadiusCoherent('ship', 0, 0, 10, []);

  hash.rebuildLayers([], [ship], 2);
  const out = hash.queryRadiusCoherent('ship', 0, 0, 10, []);
  assert.deepEqual(ids(out), [1], 'the deleted static body must leave the candidate set');
  assert.equal(out.includes(rock), false);
});

test('same-id static replacement never returns the retired object from a coherent record', () => {
  const hash = new SpatialHash(64);
  const ship = body(1, 0, 0);
  const rockA = body(2, 8, 0);
  hash.rebuildLayers([rockA], [ship], 1);
  const first = hash.queryRadiusCoherent('ship', 0, 0, 10, []);
  assert.equal(first.includes(rockA), true);

  rockA.alive = false;
  const rockB = body(2, 8, 0);
  hash.rebuildLayers([rockB], [ship], 2);
  const out = hash.queryRadiusCoherent('ship', 0, 0, 10, []);
  assert.equal(out.includes(rockB), true);
  assert.equal(out.includes(rockA), false, 'the retired object must never leak through the coherent cache');
});

test('an unchanged static version plus unchanged dynamic membership still earns a coherent hit', () => {
  const hash = new SpatialHash(64);
  const ship = body(1, 0, 0);
  const rock = body(2, 8, 0);
  hash.rebuildLayers([rock], [ship], 1);
  hash.queryRadiusCoherent('ship', 0, 0, 10, []);
  hash.rebuildLayers([rock], [ship], 1);

  const hitsBefore = hash.diagnostics.coherentQueryHits;
  const out = hash.queryRadiusCoherent('ship', 0, 0, 10, []);
  assert.equal(hash.diagnostics.coherentQueryHits, hitsBefore + 1, 'identical footprint and versions must hit');
  assert.deepEqual(ids(out), [1, 2]);
});

test('a shrinking query footprint inside the recorded cell rectangle still returns superset candidates', () => {
  const hash = new SpatialHash(64);
  const ship = body(1, 0, 0);
  const nearRock = body(2, 8, 0);
  const farRock = body(3, 60, 0);
  hash.rebuildLayers([nearRock, farRock], [ship], 1);

  const wide = hash.queryRadiusCoherent('ship', 0, 0, 70, []);
  assert.deepEqual(ids(wide), [1, 2, 3]);

  const hitsBefore = hash.diagnostics.coherentQueryHits;
  const narrow = hash.queryRadiusCoherent('ship', 0, 0, 10, []);
  assert.equal(hash.diagnostics.coherentQueryHits, hitsBefore + 1, 'the narrow footprint stays inside the recorded cells: coherent hit');
  assert.equal(narrow.includes(farRock), true, 'coherent returns the broad-phase superset; consumers apply the exact circle test');
});

test('ordinary radius cache preserves ordered layer deduplication across a membership change', () => {
  const hash = new SpatialHash(64);
  const ship = body(1, 20, 20);
  const moving = body(2, 24, 20);
  const overlappingId = body(2, 28, 20);
  const rock = body(3, 30, 20);
  const existing = body(99, 0, 0);
  hash.rebuildLayers([overlappingId, rock], [ship, moving], 1);

  for (let i = 0; i < 2; i++) {
    const out = [existing];
    assert.equal(hash.queryRadius(20, 20, 10, out), out);
    assert.deepEqual(out, [existing, ship, moving, rock]);
  }
  assert.equal(hash.diagnostics.dynamicQueryCacheHits, 1);

  moving.pos.x = 200;
  hash.rebuildLayers([overlappingId, rock], [ship, moving], 1);
  assert.deepEqual(hash.queryRadius(20, 20, 10), [ship, overlappingId, rock]);
  assert.equal(hash.diagnostics.dynamicQueryCacheMisses, 2);
});

test('nearby pilots share a merged read view until a wall breaks or the moving layer changes', () => {
  const hash = new SpatialHash(64);
  const wall = body('wall', 28, 22), rock = body(44, 14, 20);
  const ship = body('ship', 20, 20), echo = body('ship', 25, 22);
  hash.rebuildLayers([wall, echo, rock], [ship], 1);
  const view = hash.queryRadiusView(24, 22, 10);
  assert.deepEqual(view, [ship, wall, rock]);
  hash.queryRadius(24, 22, 10).pop();
  assert.equal(hash.queryRadiusView(22, 18, 10), view);
  assert.equal(view.length, 3);
  hash.rebuildLayers([echo, rock], [ship], 2);
  assert.deepEqual(hash.queryRadiusView(24, 22, 10), [ship, rock]);
  hash.rebuildLayers([echo, rock], [], 2);
  assert.deepEqual(hash.queryRadiusView(24, 22, 10), [echo, rock]);
});

test('ordinary radius cache distinguishes signed, distant, and nonfinite cell rectangles', () => {
  const hash = new SpatialHash(64);
  const negative = body(1, -2048 * 64 + 20, 20);
  const positive = body(2, 2048 * 64 + 20, 20);
  const distant = body(3, 6144 * 64 + 20, 20);
  const oldRock = body(4, positive.pos.x, 20);
  const distantRock = body(5, distant.pos.x, 20);
  hash.rebuildLayers([oldRock, distantRock], [negative, positive, distant], 1);

  for (let i = 0; i < 2; i++) {
    assert.deepEqual(hash.queryRadius(negative.pos.x, 20, 10), [negative]);
    assert.deepEqual(hash.queryRadius(positive.pos.x, 20, 10), [positive, oldRock]);
    assert.deepEqual(hash.queryRadius(distant.pos.x, 20, 10), [distant, distantRock]);
    assert.deepEqual(hash.queryRadius(0, 0, NaN), []);
    assert.deepEqual(hash.queryRadius(0, 0, Infinity), [negative, positive, distant, oldRock, distantRock]);
  }
  assert.equal(hash.diagnostics.dynamicQueryCacheHits, 5);
  assert.equal(hash.diagnostics.dynamicQueryCacheMisses, 5);

  const newRock = body(4, positive.pos.x, 20);
  hash.rebuildLayers([newRock, distantRock], [negative, positive, distant], 2);
  assert.equal(hash.diagnostics.staticQueryCacheEntries, 3);
  assert.deepEqual(hash.queryRadius(distant.pos.x, 20, 10), [distant, distantRock]);
  const refreshed = hash.queryRadius(positive.pos.x, 20, 10);
  assert.equal(refreshed[1], newRock);
  assert.equal(hash.diagnostics.staticQueryCacheHits, 6);
});

test('static query cache keeps active-bucket and cell enumeration order distinct', () => {
  const hash = new SpatialHash(64);
  const east = body(1, 288, 32);
  const west = body(2, 96, 32);
  const farBodies = Array.from({ length: 32 }, (_, i) => body(i + 3, 2000 + i * 64, 32));
  hash.rebuildLayers([east, west], [], 1);
  assert.deepEqual(hash.queryRadius(192, 32, 160), [east, west]);

  hash.rebuildLayers([east, west], farBodies, 1);
  assert.deepEqual(hash.queryRadius(192, 32, 160), [west, east]);

  hash.rebuildLayers([east, west], [], 1);
  assert.deepEqual(hash.queryRadius(192, 32, 160), [east, west]);
  assert.equal(hash.diagnostics.staticQueryCacheHits, 1);
  assert.equal(hash.diagnostics.staticQueryCacheEntries, 2);
});

test('overlapping batch queries prefer the live dynamic object for every footprint', () => {
  const hash = new SpatialHash(64);
  const moving = body(1, 24, 20);
  const cargo = body('cargo', 23, 20);
  const staticDuplicate = body(1, 28, 20);
  const staticCargo = body('cargo', 25, 20);
  const rock = body(2, 30, 20);
  hash.rebuildLayers([staticDuplicate, staticCargo, rock], [moving, cargo], 1);
  const requests = [
    { x: 20, z: 20, r: 10, out: [] },
    { x: 20, z: 20, r: 200, out: [] },
    { x: 54, z: 20, r: 10, out: [] },
  ];

  hash.queryRadiusBatch(requests, { shareResults: true });
  for (const request of requests) {
    assert.deepEqual(request.out, [moving, cargo, rock]);
  }
});

test('public dynamic insert and full resets refresh ordinary and coherent query pages', () => {
  const hash = new SpatialHash(64);
  const ship = body(1, 20, 20);
  const cargo = body(2, 24, 20);
  hash.rebuild([ship]);
  assert.deepEqual(hash.queryRadiusCoherent('ship', 20, 20, 8), [ship]);

  hash.insert(cargo);
  assert.deepEqual(hash.queryRadius(20, 20, 8), [ship, cargo]);
  assert.deepEqual(hash.queryRadiusCoherent('ship', 20, 20, 8), [ship, cargo]);

  hash.clear();
  assert.deepEqual(hash.queryRadiusCoherent('ship', 20, 20, 8), []);
  hash.rebuild([cargo, ship]);
  assert.deepEqual(hash.queryRadiusCoherent('ship', 20, 20, 8), [cargo, ship]);
});

test('rectangular sparse-row view keeps raw dynamic-first x/z order across static moves and reinserts', () => {
  const hash = new SpatialHash(64);
  const dZ1 = body(12, 32, 96), dZ3 = body(10, 32, 224), dMulti = body(11, 128, 128, 40), dX2 = body(13, 160, 32);
  const s00 = body(20, 32, 32), mover = body(21, 96, 224), pairA = body(22, 150, 150), pairB = body(23, 160, 160), sMulti = body(24, 288, 224, 40);
  const fillers = Array.from({ length: 48 }, (_, i) => body(1000 + i, 8224 + i * 64, 8224));
  const dyn = [dMulti, dZ3, dX2, dZ1, ...fillers];
  hash.rebuildLayers([sMulti, pairA, mover, s00, pairB], dyn, 1);
  assert.deepEqual(hash.queryRadiusView(128, 128, 128), [dZ1, dZ3, dMulti, dX2, s00, mover, pairA, pairB, sMulti]);
  mover.pos.z = 32;
  hash.rebuildLayers([sMulti, mover, s00, pairB], dyn, 2);
  assert.deepEqual(hash.queryRadiusView(128, 128, 128), [dZ1, dZ3, dMulti, dX2, s00, mover, pairB, sMulti]);
  hash.rebuildLayers([pairA, sMulti, mover, s00, pairB], dyn, 3);
  assert.deepEqual(hash.queryRadiusView(128, 128, 128), [dZ1, dZ3, dMulti, dX2, s00, mover, pairB, pairA, sMulti]);
});
