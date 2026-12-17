import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import {
  createAsteroidInstancePool,
  disposeAsteroidInstancePool,
  readAsteroidTablePosition,
  registerAsteroidBaseLeaf,
  releaseAsteroidInstancesForEntity,
  resolveAsteroidInstanceEntityId,
  syncAsteroidInstancePool,
  translateAsteroidInstancePool,
} from '../src/render/instanceLayer/instanceLayer.js';
import { setRockHitFlash } from '../src/render/forceLanguage/plowRim.js';
import {
  beginRenderEntityFrame,
  classifyRenderEntity,
  createRenderEntityFrame,
  endRenderEntityFrame,
} from '../src/render/renderEntityFrame.js';

const scene = new THREE.Scene();
const pool = createAsteroidInstancePool(scene);
const geometry = new THREE.IcosahedronGeometry(1, 2);
const material = new THREE.MeshStandardMaterial({ color: 0x4a4540, roughness: 0.98 });

function makeRock(id, x, z) {
  const root = new THREE.Group();
  root.position.set(x, 0, z);
  const leaf = new THREE.Mesh(geometry, material);
  leaf.scale.setScalar(10);
  leaf.castShadow = true;
  leaf.receiveShadow = true;
  leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
  leaf.userData.asteroidInstanceVariant = 0;
  root.userData.asteroidInstanceBody = leaf;
  root.add(leaf);
  scene.add(root);
  assert.equal(registerAsteroidBaseLeaf(pool, { id, type: 'asteroid' }, root), true);
  return root;
}

// View covers ±400 in x at depth; the shadow ortho only covers ±60 around the origin, so
// the east rock is a live view submission that can never write a shadow-map texel.
const viewCamera = new THREE.PerspectiveCamera(90, 4, 0.1, 2000);
viewCamera.position.set(0, 0, 800);
viewCamera.lookAt(0, 0, 0);
const shadowCamera = new THREE.OrthographicCamera(-60, 60, 60, -60, 0.1, 1000);
shadowCamera.position.set(0, 0, 400);
shadowCamera.lookAt(0, 0, 0);

const inner = makeRock(1, 0, 0);      // inside the shadow ortho
const outer = makeRock(2, 350, 0);    // inside the view frustum only

const sync = () => syncAsteroidInstancePool(pool, { camera: viewCamera, shadowCamera });

const first = sync();
assert.equal(first.submitted, 2, 'union submission keeps both rocks');
assert.ok(first.matrixUploads > 0);
assert.ok(first.shadowMatrixUploads > 0, 'the ortho-covered rock marks the shadow dirty');

const stable = sync();
assert.equal(stable.matrixUploads, 0);
assert.equal(stable.shadowMatrixUploads, 0);

outer.position.x += 8;
const viewOnly = sync();
assert.ok(viewOnly.matrixUploads > 0, 'a moving view-scoped rock still uploads');
assert.equal(viewOnly.shadowMatrixUploads, 0,
  'out-of-ortho uploads must not mark the realtime shadow map dirty');

inner.position.z += 4;
const shadowScoped = sync();
assert.ok(shadowScoped.matrixUploads > 0);
assert.ok(shadowScoped.shadowMatrixUploads > 0,
  'in-ortho uploads still mark the realtime shadow map dirty');

outer.position.x += 8;
const noShadowCamera = syncAsteroidInstancePool(pool, { camera: viewCamera });
assert.ok(noShadowCamera.matrixUploads > 0);
assert.ok(noShadowCamera.shadowMatrixUploads > 0,
  'without a shadow frustum every upload stays shadow-relevant');

// The renderer's shadow-dirty refresh keys on shadowMatrixUploads and is cadence-gated; the pool-level
// scoping asserted above is the live behaviour (the old renderer source regex is retired).
disposeAsteroidInstancePool(pool);
console.log('asteroid-pool-shadow-scope: ok');

test('moving and flashing one rock retains the rest of a stationary field through compaction and rebase', () => {
  const fieldScene = new THREE.Scene();
  const fieldPool = createAsteroidInstancePool(fieldScene);
  const fieldGeometry = new THREE.IcosahedronGeometry(1, 2);
  const fieldMaterial = new THREE.MeshStandardMaterial({ color: 0x4a4540, roughness: 0.98 });
  const view = new THREE.PerspectiveCamera(20, 1, 0.1, 2000);
  view.position.set(0, 0, 300);
  view.lookAt(0, 0, 0);
  const shadow = new THREE.OrthographicCamera(-200, 200, 200, -200, 0.1, 1000);
  shadow.position.set(0, 0, 400);
  shadow.lookAt(0, 0, 0);

  const poses = new Map([
    [2, { x: 5, z: 0 }],     // compacted away before the moved rock
    [4, { x: 150, z: 0 }],   // outside the view, inside the shadow ortho
    [1, { x: -15, z: 0 }],   // moved and flashed
    [3, { x: -5, z: 3 }],    // stationary field
    [5, { x: 10, z: -10 }],
    [6, { x: 0, z: 15 }],
  ]);
  const members = new Map();
  const order = [2, 4, 1, 3, 5, 6];
  for (const id of order) {
    const variant = id === 3 || id === 5 || id === 6 ? 1 : 0;
    const root = new THREE.Group();
    const pose = poses.get(id);
    root.position.set(pose.x, 0, pose.z);
    const leaf = new THREE.Mesh(fieldGeometry, fieldMaterial);
    leaf.scale.setScalar(8);
    leaf.castShadow = true;
    leaf.receiveShadow = true;
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    leaf.userData.asteroidInstanceVariant = variant;
    root.userData.asteroidInstanceBody = leaf;
    root.add(leaf);
    fieldScene.add(root);
    const entity = { id, occupantGeneration: 1, alive: true, type: 'asteroid', radius: 8, pos: pose, rot: 0 };
    assert.equal(registerAsteroidBaseLeaf(fieldPool, entity, root), true);
    members.set(id, { id, variant, root, leaf, entity });
  }
  const presented = (id, out) => {
    const pose = poses.get(id);
    if (!pose) return null;
    out.x = pose.x;
    out.z = pose.z;
    out.rot = 0;
    return out;
  };
  const origin = { x: 0, z: 0 };
  const frame = createRenderEntityFrame();
  let frameNumber = 0;
  const scratch = new THREE.Vector3();
  const classifyVisible = (ids) => {
    beginRenderEntityFrame(frame);
    for (const id of ids) {
      const member = members.get(id);
      classifyRenderEntity(frame, member.entity, member.root, { viewCulled: false });
    }
    endRenderEntityFrame(frame);
    return frame.asteroids;
  };
  const syncFrame = (visibleIds, recordsDirty) => {
    frameNumber++;
    for (const id of visibleIds) {
      readAsteroidTablePosition(fieldPool, presented, origin, id, 0, scratch, frameNumber);
    }
    return syncAsteroidInstancePool(fieldPool, {
      camera: view,
      shadowCamera: shadow,
      records: classifyVisible(visibleIds),
      recordById: frame.byId,
      recordsDirty,
      origin,
      presented,
      poseFrame: frameNumber,
    });
  };

  try {
    const visible = [2, 1, 3, 5, 6].filter((id) => id !== 4);
    const initial = syncFrame(visible, true);
    assert.equal(initial.submitted, 6, 'five view rocks plus the offscreen shadow caster');
    const bucket0 = fieldPool.variants[0];
    const bucket1 = fieldPool.variants[1];
    const mesh0 = bucket0.mesh;
    const mesh1 = bucket1.mesh;
    const pick0 = (slot) => resolveAsteroidInstanceEntityId(fieldPool, mesh0, slot);
    assert.equal(pick0(0), 2);
    assert.equal(pick0(1), 4, 'the offscreen caster is submitted under the shadow frustum');
    assert.equal(pick0(2), 1);
    assert.equal(bucket1.submittedRecords.length, 3);

    // Move and flash one rock. Every other rock, including the whole second bucket, is untouched.
    const matrixVersion1 = mesh1.instanceMatrix.version;
    const colorVersion1 = mesh1.instanceColor.version;
    const movedSlot = fieldPool.byEntity.get(1).record.slot;
    poses.set(1, { x: -25, z: 0 });
    setRockHitFlash(members.get(1).root, 0.6);
    const moved = syncFrame(visible, true);
    assert.equal(moved.matrixEvaluations, 1, 'only the moved rock is evaluated');
    assert.equal(moved.matrixUploads, 1, 'only the moved rock batch uploads');
    assert.equal(moved.variants[1].uploads, 0, 'the unchanged field batch issues no upload');
    assert.equal(mesh1.instanceMatrix.version, matrixVersion1);
    assert.equal(mesh1.instanceColor.version, colorVersion1);
    assert.equal(mesh0.instanceMatrix.array[movedSlot * 16 + 12], -25);
    assert.ok(mesh0.instanceColor.getY(movedSlot) < -1, 'the hit flash reached the drawn slot');
    assert.equal(pick0(movedSlot), 1);
    assert.equal(pick0(1), 4, 'the offscreen caster stayed submitted');
    assert.ok(moved.shadowMatrixUploads > 0, 'the in-ortho moved rock still marks the shadow map dirty');

    const settled = syncFrame(visible, true);
    assert.equal(settled.matrixEvaluations, 0, 'the pool’s own pose write does not move the rock a second time');

    // The renderer falls back to the mesh transform for a rock that has no display row.
    poses.delete(1);
    members.get(1).root.position.x = -21;
    const fallback = syncFrame(visible, true);
    assert.equal(fallback.matrixEvaluations, 1, 'a missing row still follows its mesh in a table-driven field');
    assert.equal(mesh0.instanceMatrix.array[movedSlot * 16 + 12], -21);
    assert.equal(pick0(movedSlot), 1);
    poses.set(1, { x: -25, z: 0 });
    syncFrame(visible, true);
    assert.equal(mesh0.instanceMatrix.array[movedSlot * 16 + 12], -25, 'the returning row owns the pose again');

    // Release a different slot before the moved rock; compaction carries pose, identity and flash together.
    assert.equal(releaseAsteroidInstancesForEntity(fieldPool, 2), true);
    fieldScene.remove(members.get(2).root);
    const compactVisible = [1, 3, 5, 6];
    const compacted = syncFrame(compactVisible, true);
    assert.equal(compacted.variants[1].uploads, 0, 'compacting one bucket leaves the field batch alone');
    assert.equal(mesh1.instanceMatrix.version, matrixVersion1);
    assert.equal(mesh1.instanceColor.version, colorVersion1);
    const slotAfterCompact = fieldPool.byEntity.get(1).record.slot;
    assert.equal(slotAfterCompact, movedSlot - 1, 'the moved rock compacted down one slot');
    assert.equal(bucket0.submittedRecords.length, 2);
    assert.equal(pick0(0), 4, 'the offscreen caster clamped down with its matrix');
    assert.equal(pick0(1), 1);
    assert.equal(pick0(2), null, 'no ghost slot survives compaction');
    assert.equal(mesh0.instanceMatrix.array[slotAfterCompact * 16 + 12], -25);
    assert.ok(mesh0.instanceColor.getY(slotAfterCompact) < -1, 'the flash moved with the compacted slot');
    assert.equal(mesh0.instanceMatrix.array[0 * 16 + 12], 150, 'the offscreen caster kept its matrix');

    // Rebase: the origin moves, every local translation shifts, and buckets reclassify without losing identity.
    const dx = -10;
    for (const rock of members.values()) {
      if (rock.id === 2) continue;
      rock.root.position.x += dx;
    }
    origin.x += -dx;
    translateAsteroidInstancePool(fieldPool, dx, 0);
    const rebased = syncFrame([], false);
    assert.ok(rebased.matrixEvaluations >= 5, 'rebase reclassifies the affected buckets');
    assert.equal(rebased.matrixUploads, 0, 'reclassified matrices already match the translated bytes');
    assert.equal(pick0(0), 4);
    assert.equal(pick0(1), 1);
    assert.equal(mesh0.instanceMatrix.array[slotAfterCompact * 16 + 12], -35);
    assert.equal(mesh0.instanceMatrix.array[0 * 16 + 12], 140);
    const steady = syncFrame([], false);
    assert.equal(steady.matrixUploads, 0);
    assert.equal(steady.matrixEvaluations, 0, 'a settled field issues no reconciliation');
  } finally {
    fieldPool.dispose();
    fieldGeometry.dispose();
    fieldMaterial.dispose();
  }
});
