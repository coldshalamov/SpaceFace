import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';
import {
  clearTrailStreakInstances,
  commitTrailStreakInstances,
  initTrailStreakPool,
  updateTrailStreakInstance,
} from '../src/render/engineTrailSurfaces.js';

function makePool(capacity = 500) {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const pool = initTrailStreakPool(scene, capacity);
  assert.ok(pool.dynamicBufferOwner, 'pool must register with the integrated coordinator');
  const attributes = [pool.mesh.instanceMatrix, pool.colorAttribute, pool.opacityAttribute];
  const camera = new THREE.PerspectiveCamera();

  // One renderer epoch through the real scene hook; acknowledge exactly what published.
  const publish = () => {
    const epoch = coordinator.arm();
    scene.onBeforeRender({}, scene, camera, null);
    const ranges = attributes.map((attribute) =>
      attribute.updateRanges.map((range) => ({ start: range.start, count: range.count })));
    attributes.forEach((attribute, index) => {
      if (ranges[index].length > 0) {
        attribute.clearUpdateRanges();
        attribute.onUploadCallback();
      }
    });
    coordinator.disarm(epoch);
    return ranges;
  };
  const write = (index, seed = 0) => updateTrailStreakInstance(pool, index, {
    x: index + seed, y: 0.4, z: index, vx: 1, vz: 0,
    width: 0.5, length: 4, opacity: 0.7,
    color: { r: 1, g: 0.5, b: 0.2 },
  });
  const writePrefix = (count, seed = 0) => {
    for (let index = 0; index < count; index++) write(index, seed);
  };
  return { pool, coordinator, publish, write, writePrefix };
}

test('ten streaks in a 500-slot pool upload only their slots after first full publication', () => {
  const { pool, coordinator, publish, write, writePrefix } = makePool();

  // Pool creation retains full publication.
  writePrefix(10);
  commitTrailStreakInstances(pool, 10, { scroll: 0.2, time: 1.5 });
  assert.deepEqual(publish(), [
    [{ start: 0, count: 500 * 16 }],
    [{ start: 0, count: 500 * 3 }],
    [{ start: 0, count: 500 }],
  ]);

  // Sustained frame: the same ten written slots, not the whole 500-slot buffers.
  let bytesBefore = coordinator.getDiagnostics().owners
    .reduce((sum, owner) => sum + owner.requestedUploadBytes, 0);
  writePrefix(10, 100);
  commitTrailStreakInstances(pool, 10, { scroll: 0.3, time: 2 });
  assert.deepEqual(publish(), [
    [{ start: 0, count: 10 * 16 }],
    [{ start: 0, count: 10 * 3 }],
    [{ start: 0, count: 10 }],
  ]);
  const bytesAfter = coordinator.getDiagnostics().owners
    .reduce((sum, owner) => sum + owner.requestedUploadBytes, 0);
  assert.equal(bytesAfter - bytesBefore, 10 * (16 + 3 + 1) * 4);

  // One rewritten slot uploads one slot at its own offset.
  write(7, 200);
  commitTrailStreakInstances(pool, 10, { scroll: 0.4, time: 3 });
  assert.deepEqual(publish(), [
    [{ start: 7 * 16, count: 16 }],
    [{ start: 7 * 3, count: 3 }],
    [{ start: 7, count: 1 }],
  ]);
});

test('pending marks survive count-only retirement until a drawn publication consumes them', () => {
  const { pool, publish, write, writePrefix } = makePool(500);
  writePrefix(10);
  commitTrailStreakInstances(pool, 10, { scroll: 0.2, time: 1 });
  publish();

  // Shrink retires slots 5..9 by count only; the slot-3 mark stays pending
  // across the shrink and the regrow, then uploads alone when finally drawn.
  write(3, 50);
  commitTrailStreakInstances(pool, 5, { scroll: 0.3, time: 2 });
  assert.equal(pool.mesh.count, 5);
  commitTrailStreakInstances(pool, 10, { scroll: 0.3, time: 2 });
  assert.deepEqual(publish(), [
    [{ start: 3 * 16, count: 16 }],
    [{ start: 3 * 3, count: 3 }],
    [{ start: 3, count: 1 }],
  ]);
});

test('slot reuse after clear force-republishes the active prefix exactly once', () => {
  const { pool, publish, write, writePrefix } = makePool(500);
  writePrefix(10);
  commitTrailStreakInstances(pool, 10, { scroll: 0.2, time: 1 });
  publish();

  clearTrailStreakInstances(pool);
  assert.equal(pool.mesh.count, 0);
  assert.equal(pool.mesh.visible, false);
  // Nothing uploads for the cleared, undrawn pool.
  assert.deepEqual(publish(), [[], [], []]);

  // Reusing only slot 0 still republishes the full active prefix once.
  write(0, 300);
  commitTrailStreakInstances(pool, 10, { scroll: 0.5, time: 4 });
  assert.deepEqual(publish(), [
    [{ start: 0, count: 10 * 16 }],
    [{ start: 0, count: 10 * 3 }],
    [{ start: 0, count: 10 }],
  ]);

  // The next sustained frame is back to slot-only ranges.
  write(0, 400);
  commitTrailStreakInstances(pool, 10, { scroll: 0.6, time: 5 });
  assert.deepEqual(publish(), [
    [{ start: 0, count: 16 }],
    [{ start: 0, count: 3 }],
    [{ start: 0, count: 1 }],
  ]);
});
import { createGpuParticlePool, GPU_PARTICLE_RECORD_STRIDE } from '../src/render/vfx/gpuParticlePool.js';

test('live GPU streaks update the clock without resubmitting old records', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const pool = createGpuParticlePool(scene, { streakCapacity: 500, shardCapacity: 1 });
  const family = pool.families.streak;
  const camera = new THREE.PerspectiveCamera();
  const draw = () => {
    pool.commit();
    const epoch = coordinator.arm();
    scene.onBeforeRender({}, scene, camera, null);
    const spans = family.buffer.updateRanges.map(r => [r.start, r.count]);
    if (spans.length) {
      family.buffer.clearUpdateRanges();
      family.buffer.onUploadCallback();
    }
    coordinator.disarm(epoch);
    return spans;
  };
  const spawn = x => pool.spawnStreak(x, 0, 4, 1, 0, 2, 1, 4, 0, 1, 1, 0.5, 0.8, 0);
  try {
    spawn(0);
    assert.equal(draw()[0][1], family.capacity * GPU_PARTICLE_RECORD_STRIDE);
    for (let i = 1; i <= 10; i++) spawn(i);
    assert.deepEqual(draw(), [[GPU_PARTICLE_RECORD_STRIDE, 10 * GPU_PARTICLE_RECORD_STRIDE]]);
    const before = family.material.uniforms.uGpTime.value;
    pool.advance(0.05);
    assert.deepEqual(draw(), []);
    assert.ok(family.material.uniforms.uGpTime.value > before);
    pool.clear(['streak']);
    assert.equal(family.mesh.count, 0);
    for (let i = 0; i < 10; i++) spawn(i);
    assert.deepEqual(draw(), [[0, 10 * GPU_PARTICLE_RECORD_STRIDE]]);
    pool.advance(3);
    assert.deepEqual(draw(), []);
    assert.equal(family.mesh.count, 0);
  } finally { pool.dispose(); }
});
