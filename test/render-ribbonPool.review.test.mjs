import assert from 'node:assert/strict';
import test from 'node:test';

import { HullScorchPool } from '../src/render/weapons/contactMarks.js';
import { DistortionField } from '../src/render/weapons/distortionField.js';
import { WeaponRibbonPool } from '../src/render/weapons/ribbonPool.js';

function spawn(pool, entityId, lifetime = {}) {
  return pool.spawn({
    entityId,
    x: entityId,
    y: 0,
    z: 0,
    width: 1,
    colorHead: '#ffffff',
    colorTail: '#ffffff',
    linger: 1,
    ...lifetime,
  });
}

test('reused projectile IDs start a fresh ribbon across births and world epochs', () => {
  const pool = new WeaponRibbonPool(null, { capacity: 3, segments: 4 });
  const entityId = 41;
  try {
    const original = spawn(pool, entityId, { occupantGeneration: 1, worldEpoch: 1, x: 10 });
    pool.pushHead(entityId, 12, 0, 0);
    pool.detachReleased(entityId, 1, 1);
    assert.equal(pool.byEntity.get(entityId), original);
    assert.equal(pool.histLen[original], 2);

    pool.detachReleased(entityId, 2, 1);
    assert.equal(pool.byEntity.has(entityId), false);
    const nextBirth = spawn(pool, entityId, { occupantGeneration: 2, worldEpoch: 1, x: 60 });
    const nextWorld = spawn(pool, entityId, { occupantGeneration: 2, worldEpoch: 2, x: 90 });
    assert.equal(new Set([original, nextBirth, nextWorld]).size, 3);
    assert.equal(pool.histLen[nextWorld], 1);
    assert.equal(pool.hist[nextWorld * pool.segments * 3], 90);
    assert.equal(pool.hist[original * pool.segments * 3], 12);

    pool.update(1);
    assert.equal(pool.live, 1);
    assert.equal(pool.byEntity.get(entityId), nextWorld);
    pool.release(entityId);
    pool.update(1);
    assert.equal(pool.byEntity.has(entityId), false);
  } finally {
    pool.dispose();
  }
});

test('saturated weapon ribbons rotate eviction across pool slots', () => {
  const pool = new WeaponRibbonPool(null, { capacity: 2, segments: 4 });
  try {
    spawn(pool, 1);
    spawn(pool, 2);
    const firstReplacement = spawn(pool, 3);
    const secondReplacement = spawn(pool, 4);

    assert.notEqual(secondReplacement, firstReplacement);
    assert.deepEqual([...pool.byEntity.keys()].sort((a, b) => a - b), [3, 4]);
  } finally {
    pool.dispose();
  }
});

for (const fixture of [
  {
    name: 'hull scorches',
    create: () => new HullScorchPool(null, { capacity: 2 }),
    spawn: (pool, id) => pool.spawn({ localX: id }),
    values: (pool) => pool.slots.map((slot) => slot.localX),
  },
  {
    name: 'distortion fields',
    create: () => new DistortionField({ capacity: 2 }),
    spawn: (pool, id) => pool.spawn({ x: id }),
    values: (pool) => pool.slots.map((slot) => slot.x),
  },
]) {
  test(`saturated ${fixture.name} rotate eviction across pool slots`, () => {
    const pool = fixture.create();
    try {
      fixture.spawn(pool, 1);
      fixture.spawn(pool, 2);
      const firstReplacement = fixture.spawn(pool, 3);
      const secondReplacement = fixture.spawn(pool, 4);

      assert.notEqual(secondReplacement, firstReplacement);
      assert.deepEqual(fixture.values(pool).sort((a, b) => a - b), [3, 4]);
    } finally {
      pool.dispose();
    }
  });
}

test('weapon effect pools preserve explicit zero intensity and color channels', () => {
  const scorches = new HullScorchPool(null, { capacity: 1 });
  const distortion = new DistortionField({ capacity: 1 });
  try {
    const scorchSlot = scorches.spawn({ r: 0, g: 0, b: 0 });
    assert.deepEqual(
      [scorches.slots[scorchSlot].r, scorches.slots[scorchSlot].g, scorches.slots[scorchSlot].b],
      [0, 0, 0],
    );

    const distortionSlot = distortion.spawn({ strength: 0 });
    assert.equal(distortion.slots[distortionSlot].strength, 0);
  } finally {
    scorches.dispose();
    distortion.dispose();
  }
});
