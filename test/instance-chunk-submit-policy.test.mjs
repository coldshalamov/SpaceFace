import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { readFile } from 'node:fs/promises';
import {
  applyInstanceChunkSubmitPolicy,
  instanceChunkSubmitPolicyCurrent,
  syncPackedChunkView,
  isOpaqueInstancePoolMaterial,
  nearestSubmittedInstanceDistanceSq,
  shouldInstanceChunkCastShadow,
} from '../src/render/instanceChunkSubmitPolicy.js';
import { SHADOW_CAST_RADIUS_SQ } from '../src/render/shadowCasterPolicy.js';

function chunkAt(x, z, options = {}) {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const material = new THREE.MeshStandardMaterial({
    color: 0x8899aa,
    transparent: options.transparent === true,
    opacity: options.opacity == null ? 1 : options.opacity,
  });
  if (options.depthWrite === false) material.depthWrite = false;
  const mesh = new THREE.InstancedMesh(geometry, material, 4);
  const matrix = new THREE.Matrix4().setPosition(x, 0, z);
  mesh.setMatrixAt(0, matrix);
  mesh.count = 1;
  mesh.castShadow = true;
  mesh.frustumCulled = false;
  return {
    mesh,
    pool: { material },
    visibleIndices: new Set([0]),
  };
}

test('opaque nearby instances keep casting; far and empty chunks drop out of the shadow map', () => {
  assert.equal(isOpaqueInstancePoolMaterial({ transparent: false, depthWrite: true, opacity: 1 }), true);
  assert.equal(isOpaqueInstancePoolMaterial({ transparent: true, depthWrite: true, opacity: 1 }), false);
  assert.equal(shouldInstanceChunkCastShadow({
    opaque: true,
    submittedCount: 1,
    nearestDistanceSq: SHADOW_CAST_RADIUS_SQ,
  }), true);
  assert.equal(shouldInstanceChunkCastShadow({
    opaque: true,
    submittedCount: 1,
    nearestDistanceSq: SHADOW_CAST_RADIUS_SQ + 1,
  }), false);
  assert.equal(shouldInstanceChunkCastShadow({
    opaque: true,
    submittedCount: 0,
    nearestDistanceSq: 0,
  }), false);
  assert.equal(shouldInstanceChunkCastShadow({
    opaque: false,
    submittedCount: 4,
    nearestDistanceSq: 0,
  }), false);
});

test('nearest submitted instance uses the instance translation, not the origin mesh', () => {
  const chunk = chunkAt(0, 400);
  assert.equal(nearestSubmittedInstanceDistanceSq(chunk, 0, 0), 400 * 400);
  assert.equal(nearestSubmittedInstanceDistanceSq(chunk, 0, 400), 0);
});

test('apply policy hides empty chunks, enables frustum bounds, and turns off far shadows', () => {
  const far = chunkAt(0, 800);
  assert.equal(applyInstanceChunkSubmitPolicy(far, {
    count: 1,
    playerX: 0,
    playerZ: 0,
    refreshBounds: true,
  }), true);
  assert.equal(far.mesh.castShadow, false);
  assert.equal(far.mesh.visible, true);
  assert.equal(far.mesh.frustumCulled, true);
  assert.ok(far.mesh.boundingSphere);

  const near = chunkAt(10, 10);
  applyInstanceChunkSubmitPolicy(near, {
    count: 1,
    playerX: 0,
    playerZ: 0,
    refreshBounds: true,
  });
  assert.equal(near.mesh.castShadow, true);

  const empty = chunkAt(0, 0);
  empty.visibleIndices.clear();
  empty.mesh.count = 0;
  applyInstanceChunkSubmitPolicy(empty, { count: 0, playerX: 0, playerZ: 0 });
  assert.equal(empty.mesh.visible, false);
  assert.equal(empty.mesh.castShadow, false);
});

test('packed rows skip offscreen draws without dropping an active shadow or losing the return to view', () => {
  const chunk = chunkAt(50, -10);
  chunk.dynamicBufferOwner = {};
  chunk.matrixSerial = 1;
  const camera = new THREE.PerspectiveCamera(60, 1, .1, 200);
  const frustum = new THREE.Frustum().setFromProjectionMatrix(camera.projectionMatrix);
  const opts = { light: 'shadow-off', frustum };
  const mesh = chunk.mesh;
  let fits = 0;
  const fit = mesh.computeBoundingSphere.bind(mesh);
  mesh.computeBoundingSphere = () => { fits++; fit(); };
  applyInstanceChunkSubmitPolicy(chunk, opts);
  assert.equal(mesh.visible, false);
  assert.equal(mesh.frustumCulled, false, 'the upload owner must see the final decision');
  assert.equal(mesh.count, 1);
  camera.position.x = 50;
  camera.updateMatrixWorld();
  frustum.setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  assert.equal(syncPackedChunkView(chunk, opts), true);
  assert.equal(mesh.visible, true);
  frustum.setFromProjectionMatrix(camera.projectionMatrix);
  syncPackedChunkView(chunk, opts);
  assert.equal(mesh.visible, false);
  applyInstanceChunkSubmitPolicy(chunk, { ...opts, light: 'shadow-on' });
  assert.equal(mesh.castShadow && mesh.visible, true);
  assert.equal(fits, 1);
  mesh.setMatrixAt(0, new THREE.Matrix4().setPosition(0, 0, -10));
  chunk.matrixSerial++;
  applyInstanceChunkSubmitPolicy(chunk, opts);
  assert.equal(mesh.visible, true);
  assert.equal(fits, 2);
});

test('live instance finalize refreshes bounds when the camera/origin moved', async () => {
  const source = await readFile(new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8');
  assert.match(source, /refreshBounds:\s*dirty\s*\|\|\s*!!\(context\s*&&\s*context\.cameraDirty\)/);
});

test('retained bounds resolve a camera jump exactly after the old scan budget is exhausted', () => {
  const chunk = chunkAt(50, 0);
  const options = { count: 1, playerX: 0, playerZ: 0, castRadius: 100 };
  applyInstanceChunkSubmitPolicy(chunk, options);
  const memo = chunk.submitPolicyMemo;
  const metrics = memo.nearest;
  assert.equal(chunk.mesh.castShadow, true);
  assert.equal(metrics.nearestAxis, 50);

  chunk.mesh.setMatrixAt(0, new THREE.Matrix4().setPosition(200, 0, 0));
  chunk.matrixSerial = 1;
  applyInstanceChunkSubmitPolicy(chunk, { ...options, recomputeBudget: { remaining: 0 } });
  assert.strictEqual(chunk.submitPolicyMemo, memo);
  assert.strictEqual(chunk.submitPolicyMemo.nearest, metrics);
  assert.equal(metrics.nearestAxis, 200);
  assert.equal(chunk.mesh.castShadow, false, 'matrix changes bypass the displacement budget');

  const moved = { ...options, playerX: 150 };
  applyInstanceChunkSubmitPolicy(chunk, { ...moved, recomputeBudget: { remaining: 0 } });
  assert.equal(chunk.mesh.castShadow, true, 'the contained bound settles the cast without a scan');
  applyInstanceChunkSubmitPolicy(chunk, { ...moved, recomputeBudget: { remaining: 1 } });
  assert.strictEqual(chunk.submitPolicyMemo, memo);
  assert.strictEqual(chunk.submitPolicyMemo.nearest, metrics);
  assert.equal(metrics.nearestAxis, 200, 'the near decision did not need to rescan');
  assert.equal(chunk.mesh.castShadow, true);
  chunk.mesh.geometry.dispose(); chunk.mesh.material.dispose();
});

test('retained shadow candidate slack invalidates on spent motion and context changes', () => {
  const chunk = chunkAt(50, 0);
  chunk.matrixSerial = 1;
  const options = {
    count: 1, playerX: 0, playerZ: 0, castRadius: 100, castRadiusSq: 10_000, light: 'key',
  };
  applyInstanceChunkSubmitPolicy(chunk, options);
  assert.equal(chunk.mesh.castShadow, true);
  assert.equal(instanceChunkSubmitPolicyCurrent(chunk, { ...options, playerX: 20 }), true);
  assert.equal(chunk.mesh.castShadow, true, 'motion inside the cast slack keeps the verdict');
  assert.equal(instanceChunkSubmitPolicyCurrent(chunk, { ...options, playerX: 35 }), true);
  assert.equal(instanceChunkSubmitPolicyCurrent(chunk, { ...options, playerX: 45 }), true);
  assert.equal(instanceChunkSubmitPolicyCurrent(chunk, { ...options, playerX: 50 }), false,
    'spending the remaining slack invalidates the candidate');
  applyInstanceChunkSubmitPolicy(chunk, { ...options, playerX: 50 });
  assert.equal(chunk.mesh.castShadow, true);
  assert.equal(instanceChunkSubmitPolicyCurrent(chunk, { ...options, playerX: 140 }), true);
  assert.equal(instanceChunkSubmitPolicyCurrent(chunk, { ...options, playerX: 160 }), false);
  applyInstanceChunkSubmitPolicy(chunk, { ...options, playerX: 160 });
  assert.equal(chunk.mesh.castShadow, false, 'crossing the radius drops the cast');

  applyInstanceChunkSubmitPolicy(chunk, options);
  assert.equal(instanceChunkSubmitPolicyCurrent(chunk, { ...options, light: 'none' }), false,
    'a light change invalidates the cached verdict');
  assert.equal(instanceChunkSubmitPolicyCurrent(chunk, { ...options, castRadius: 40 }), false,
    'a cast-radius change invalidates the cached verdict');
  chunk.mesh.setMatrixAt(0, new THREE.Matrix4().setPosition(200, 0, 0));
  chunk.matrixSerial += 1;
  assert.equal(instanceChunkSubmitPolicyCurrent(chunk, options), false,
    'a matrix write invalidates the cached verdict');
  chunk.mesh.geometry.dispose();
  chunk.mesh.material.dispose();
});

test('retained chunk casts match exact submitted centers through jumps, threshold crossings and rebase', () => {
  const chunk = chunkAt(0, 0);
  const visible = chunk.visibleIndices;
  const write = (index, x, z) => {
    chunk.mesh.setMatrixAt(index, new THREE.Matrix4().setPosition(x, 0, z));
  };
  let scans = 0;
  visible[Symbol.iterator] = function* () {
    scans++;
    yield* Set.prototype.values.call(this);
  };
  visible.add(1);
  write(0, -40, 20);
  write(1, 40, -20);
  chunk.matrixSerial = 1;
  const apply = (playerX, playerZ, radius) => {
    const options = {
      count: 2, playerX, playerZ, ...radius, recomputeBudget: { remaining: 0 },
    };
    applyInstanceChunkSubmitPolicy(chunk, options);
    return chunk.mesh.castShadow;
  };
  const square = { castRadius: 30 };
  assert.equal(apply(0, 0, square), false, 'overlapping bounds alone cannot prove a cast');
  assert.equal(scans, 1);
  assert.equal(apply(250, 180, square), false, 'disjoint bound');
  assert.equal(scans, 1);
  assert.equal(apply(20, -20, square), true, 'intersecting bound falls through even at zero budget');
  assert.equal(scans, 2);
  assert.equal(apply(0, 0, { castRadiusSq: 2_100 }), true, 'both corners fit in the Euclidean cast radius');
  assert.equal(scans, 2);

  // Rebase invalidates the bound even though the submitted set and draw count are stable.
  write(0, 960, 20);
  write(1, 1_040, -20);
  chunk.matrixSerial += 1;
  assert.equal(apply(0, 0, { castRadiusSq: 2_100 }), false);
  assert.equal(scans, 3);
  assert.equal(apply(1_000, 0, { castRadiusSq: 2_100 }), true);
  assert.equal(scans, 3);
  assert.equal(nearestSubmittedInstanceDistanceSq(chunk, 1_000, 0), 2_000);
  chunk.mesh.geometry.dispose();
  chunk.mesh.material.dispose();
});
