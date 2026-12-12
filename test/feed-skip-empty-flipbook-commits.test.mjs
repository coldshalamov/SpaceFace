import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';
import {
  commitInstancedSpriteBuckets,
  createInstancedSpriteBuckets,
  resetInstancedSpriteBuckets,
  writeInstancedSpriteFields,
} from '../src/render/combat/instancedSpritePool.js';
import { FLIPBOOK_SHEETS } from '../src/render/combat/flipbookSprites.js';

const attrsOf = (bucket) => [
  bucket.position, bucket.scale, bucket.roll, bucket.color, bucket.opacity, bucket.phase, bucket.axis,
];
const flipOf = (buckets) => Object.values(buckets.flip);

function makeBuckets(withCoordinator) {
  const scene = new THREE.Scene();
  const coordinator = withCoordinator ? createDynamicBufferCoordinator(scene) : null;
  const texture = new THREE.Texture();
  const flipbookTextures = Object.fromEntries(
    Object.keys(FLIPBOOK_SHEETS).map((family) => [family, new THREE.Texture()]),
  );
  const buckets = createInstancedSpriteBuckets(scene, 4, texture, texture, texture, texture, flipbookTextures);
  return { scene, coordinator, buckets, camera: new THREE.PerspectiveCamera() };
}

function emptyFrame(buckets) {
  resetInstancedSpriteBuckets(buckets);
  commitInstancedSpriteBuckets(buckets);
}

function writeFlip(buckets, kind, x) {
  assert.equal(writeInstancedSpriteFields(buckets, kind, x, 2, 3, 4, 4, 4, 0, 1, 1, 1, 0.5), true);
}

function ackInitial(attribute) {
  attribute.onUploadCallback();
  assert.equal(attribute.updateRanges.length, 0);
}

function ackUpdate(attribute) {
  attribute.clearUpdateRanges();
  attribute.onUploadCallback();
}

function renderEpoch(scene, coordinator, camera) {
  const epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  return epoch;
}

test('quiet flight submits zero empty flipbook commits after the first hide (fallback path)', () => {
  const { buckets } = makeBuckets(false);
  assert.equal(buckets.flip.fire.dynamicBufferOwner, null, 'fallback path has no coordinator owner');

  emptyFrame(buckets);
  for (const bucket of flipOf(buckets)) {
    assert.equal(bucket.mesh.count, 0);
    assert.equal(bucket.mesh.material.visible, false);
    assert.deepEqual(attrsOf(bucket).map((a) => a.version), [1, 1, 1, 1, 1, 1, 1],
      'first empty commit still runs and flags every attribute once');
  }

  emptyFrame(buckets);
  emptyFrame(buckets);
  emptyFrame(buckets);
  for (const bucket of flipOf(buckets)) {
    assert.equal(bucket.mesh.count, 0);
    assert.equal(bucket.mesh.material.visible, false);
    assert.deepEqual(attrsOf(bucket).map((a) => a.version), [1, 1, 1, 1, 1, 1, 1],
      'unchanged empty buckets are not recommitted: no needsUpdate churn');
  }

  // Live -> empty must retire stale instances with exactly one commit.
  resetInstancedSpriteBuckets(buckets);
  writeFlip(buckets, 'flipSpark', 5);
  commitInstancedSpriteBuckets(buckets);
  assert.equal(buckets.flip.spark.mesh.count, 1);
  assert.equal(buckets.flip.spark.mesh.material.visible, true);
  assert.deepEqual(attrsOf(buckets.flip.spark).map((a) => a.version), [2, 2, 2, 2, 2, 2, 2]);

  emptyFrame(buckets);
  assert.equal(buckets.flip.spark.mesh.count, 0, 'transition commit clears the stale instance count');
  assert.equal(buckets.flip.spark.mesh.material.visible, false);
  assert.deepEqual(attrsOf(buckets.flip.spark).map((a) => a.version), [3, 3, 3, 3, 3, 3, 3],
    'the clearing commit runs exactly once');

  emptyFrame(buckets);
  emptyFrame(buckets);
  assert.deepEqual(attrsOf(buckets.flip.spark).map((a) => a.version), [3, 3, 3, 3, 3, 3, 3],
    'quiet frames after the clear submit nothing again');
});

test('coordinator pending uploads survive quiet skips until consumed; live-to-empty is a count-only retirement and slots reuse', () => {
  const { scene, coordinator, buckets, camera } = makeBuckets(true);
  const fire = buckets.flip.fire;

  emptyFrame(buckets);
  for (const bucket of flipOf(buckets)) {
    assert.equal(bucket.mesh.count, 0);
    assert.equal(bucket.mesh.material.visible, false);
    assert.ok(bucket.dynamicBufferOwner.bindings.every((b) => b.forceFull),
      'first empty commit does not consume the initial full upload');
  }

  emptyFrame(buckets);
  emptyFrame(buckets);
  for (const bucket of flipOf(buckets)) {
    assert.ok(bucket.dynamicBufferOwner.bindings.every((b) => b.forceFull),
      'skipped quiet commits preserve pending uploads until publication consumes them');
  }

  let epoch = renderEpoch(scene, coordinator, camera);
  for (const bucket of flipOf(buckets)) {
    for (const attribute of attrsOf(bucket)) {
      assert.equal(attribute.updateRanges.length, 1, 'initial full upload published despite the empty bucket');
      ackInitial(attribute);
    }
  }
  coordinator.disarm(epoch);

  // Sustained family commits normally.
  resetInstancedSpriteBuckets(buckets);
  writeFlip(buckets, 'flipFire', 1);
  writeFlip(buckets, 'flipFire', 2);
  commitInstancedSpriteBuckets(buckets);
  assert.equal(fire.mesh.count, 2);
  assert.equal(fire.mesh.material.visible, true);
  assert.equal(buckets.flip.smoke.mesh.count, 0);

  epoch = renderEpoch(scene, coordinator, camera);
  assert.deepEqual(fire.position.updateRanges, [{ start: 0, count: 6 }]);
  assert.deepEqual(fire.scale.updateRanges, [{ start: 0, count: 4 }]);
  assert.equal(buckets.flip.smoke.position.updateRanges.length, 0, 'quiet siblings publish nothing');
  for (const attribute of attrsOf(fire)) ackUpdate(attribute);
  coordinator.disarm(epoch);

  // Becoming empty after live writes commits once to clear, with no new upload.
  emptyFrame(buckets);
  assert.equal(fire.mesh.count, 0, 'stale instances retired by the clearing commit');
  assert.equal(fire.mesh.material.visible, false);

  epoch = renderEpoch(scene, coordinator, camera);
  assert.equal(fire.position.updateRanges.length, 0, 'retirement after consumption needs no upload range');
  coordinator.disarm(epoch);

  emptyFrame(buckets);
  emptyFrame(buckets);
  assert.equal(fire.mesh.count, 0);
  assert.equal(fire.mesh.material.visible, false);

  // Slot reuse: the same bucket commits live again, frame after frame.
  resetInstancedSpriteBuckets(buckets);
  writeFlip(buckets, 'flipFire', 7);
  commitInstancedSpriteBuckets(buckets);
  assert.equal(fire.mesh.count, 1);
  assert.equal(fire.position.getX(0), 7);

  resetInstancedSpriteBuckets(buckets);
  writeFlip(buckets, 'flipFire', 9);
  commitInstancedSpriteBuckets(buckets);
  assert.equal(fire.mesh.count, 1, 'sustained non-empty buckets commit even at an unchanged count');
  assert.equal(fire.mesh.material.visible, true);
  assert.equal(fire.position.getX(0), 9, 'slot 0 is reused with the new write');

  epoch = renderEpoch(scene, coordinator, camera);
  assert.deepEqual(fire.position.updateRanges, [{ start: 0, count: 3 }]);
  for (const attribute of attrsOf(fire)) ackUpdate(attribute);
  coordinator.disarm(epoch);
});

test('context recovery pending uploads are preserved across quiet skips', () => {
  const { scene, coordinator, buckets, camera } = makeBuckets(true);
  const fire = buckets.flip.fire;

  emptyFrame(buckets);
  let epoch = renderEpoch(scene, coordinator, camera);
  for (const bucket of flipOf(buckets)) {
    for (const attribute of attrsOf(bucket)) ackInitial(attribute);
  }
  coordinator.disarm(epoch);

  emptyFrame(buckets); // latched quiet state
  coordinator.handleContextLost();
  coordinator.handleContextRestored();
  emptyFrame(buckets); // skipped commit must not drop the restore upload

  assert.ok(fire.dynamicBufferOwner.bindings.every((b) => b.forceFull),
    'restore forceFull pending survives the skipped empty commit');
  assert.equal(fire.mesh.count, 0);
  assert.equal(fire.mesh.material.visible, false);

  epoch = renderEpoch(scene, coordinator, camera);
  assert.equal(fire.position.updateRanges.length, 1, 'restored-context full upload still publishes');
  for (const bucket of flipOf(buckets)) {
    for (const attribute of attrsOf(bucket)) ackInitial(attribute);
  }
  coordinator.disarm(epoch);
  assert.equal(fire.mesh.count, 0);
  assert.equal(fire.mesh.material.visible, false);
});
