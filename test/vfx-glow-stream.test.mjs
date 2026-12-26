import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';
import {
  createInstancedSpriteBuckets, resetInstancedSpriteBuckets, commitInstancedSpriteBuckets,
  writeInstancedSpriteFields,
} from '../src/render/combat/instancedSpritePool.js';

function makeBuckets(t, capacity, scene = new THREE.Scene()) {
  const texture = new THREE.Texture();
  const buckets = createInstancedSpriteBuckets(scene, capacity, texture, texture, texture, texture, null);
  t.after(() => {
    for (const m of scene.children) { m.dispose(); m.geometry.dispose(); }
    for (const m of new Set(scene.children.map(o => o.material))) m.dispose();
    buckets.smoke.texture.dispose();
    texture.dispose();
  });
  return buckets;
}

test('glows drop only triangles with coincident poles, retaining the wave tube and all original surface UVs', t => {
  const buckets = makeBuckets(t, 4);
  for (const [group, rows, columns] of [[buckets, 16, 8], [buckets.lo, 6, 4]]) {
    const glow = group.glow.mesh.geometry, tube = group.ring.mesh.geometry;
    assert.equal(tube.index.count / 3, 3 * rows * columns * 2);
    const kept = [];
    for (let i = 0; i < tube.index.count; i += 3) {
      const triangle = [...tube.index.array.subarray(i, i + 3)];
      const poles = triangle.map(index => tube.attributes.uv.getX(index));
      if (poles.filter(x => x === 0).length < 2 && poles.filter(x => x === 1).length < 2) kept.push(...triangle);
    }
    assert.deepEqual([...glow.index.array], kept);
    assert.equal(glow.userData.triangleBudget, 3 * (rows - 1) * columns * 2);
    assert.deepEqual(glow.attributes.uv.array, tube.attributes.uv.array);
    assert.deepEqual(glow.attributes.aEventSection.array, tube.attributes.aEventSection.array);
  }
});

test('a moving photo lens recovers admitted glow rows on the frozen tick, before upload and without a new birth', t => {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(60, 1, .1, 500);
  const coordinator = createDynamicBufferCoordinator(scene);
  let calls = 0;
  const prior = scene.onBeforeRender = () => { calls++; };
  const b = makeBuckets(t, 16, scene);
  const glow = b.lo.glow;
  b.lodCam.k = .8;
  function draw(x) {
    camera.position.x = x;
    camera.updateMatrixWorld(true);
    const epoch = coordinator.arm();
    try {
      scene.onBeforeRender({}, scene, camera, null);
      for (const bucket of [b.glow, b.lo.glow, b.ring, b.lo.ring, b.smoke, b.combustion]) {
        bucket.stream.clearUpdateRanges();
        bucket.stream.onUploadCallback();
      }
      return Array.from({ length: glow.mesh.count }, (_, i) => glow.position.getX(i));
    } finally { coordinator.disarm(epoch); }
  }
  resetInstancedSpriteBuckets(b);
  const xs = [1, 137, 180, 0, -18, 127, -40, 59, 145];
  for (const x of xs) {
    assert.ok(writeInstancedSpriteFields(b, false, x, 0, -100, 1, 1, 1, 0, 1, 1, 1, .5));
  }
  commitInstancedSpriteBuckets(b);
  assert.deepEqual(draw(0), [1, 0, -18, -40, 59], 'partly visible lobe retained beyond the lens edge');
  assert.deepEqual(draw(350), []);
  assert.deepEqual(draw(150), [137, 180, 127, 145]);
  const version = glow.stream.version;
  assert.deepEqual(draw(150), [137, 180, 127, 145]);
  assert.equal(glow.stream.version, version, 'held view did not upload identical rows');
  assert.equal(glow.writeCount, xs.length);
  assert.equal(calls, 4);
  assert.equal(coordinator.getDiagnostics().writeViolations, 0);
  assert.equal(coordinator.getDiagnostics().hookViolations, 0);
  coordinator.dispose();
  glow.mesh.geometry.dispose();
  assert.equal(scene.onBeforeRender, prior);
});

test('cooling under the fragment discard threshold keeps admission, order and visible twin batches intact', t => {
  const b = makeBuckets(t, 4);
  b.lodCam.k = .5;
  const write = (x, alpha, phase, extent = 2) =>
    writeInstancedSpriteFields(b, false, x, 0, -100, extent, extent, extent, 0, 1, 1, 1, alpha, phase, .34);
  resetInstancedSpriteBuckets(b);
  assert.ok(write(1, .8, .1));
  assert.ok(write(2, .011, 0));
  assert.ok(write(3, .4, .95));
  assert.ok(write(4, .013, 0));
  assert.equal(write(5, .9, .1), false, 'invisible slots still consume their original capacity');
  assert.ok(write(6, .002, 0, 13));
  commitInstancedSpriteBuckets(b);
  assert.equal(b.glow.mesh.count, 0);
  assert.equal(b.lo.glow.mesh.count, 2);
  assert.ok(b.glow.mesh.material.visible && b.glow.mesh.material === b.lo.glow.mesh.material);
  assert.deepEqual([b.lo.glow.position.getX(0), b.lo.glow.position.getX(1)], [1, 4]);
  resetInstancedSpriteBuckets(b);
  for (let x = 0; x < 4; x++) assert.ok(write(x, .75, .24));
  commitInstancedSpriteBuckets(b);
  assert.equal(b.lo.glow.mesh.count, 4);
  assert.equal(b.lo.glow.position.getX(3), 3);
});
