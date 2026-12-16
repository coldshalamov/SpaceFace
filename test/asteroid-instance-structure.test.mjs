import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';

import {
  ASTEROID_INSTANCE_VARIANT_COUNT,
  asteroidInstanceMembership,
  clearAsteroidInstancePool,
  createAsteroidInstancePool,
  disposeAsteroidInstancePool,
  invalidateAsteroidInstancePool,
  isBorrowedAsteroidInstanceResource,
  registerAsteroidBaseLeaf,
  releaseAsteroidInstancesForEntity,
  resolveAsteroidInstanceEntityId,
  syncAsteroidInstancePool,
} from '../src/render/instanceLayer/instanceLayer.js';
import { setRockHitFlash } from '../src/render/forceLanguage/plowRim.js';

const scene = new THREE.Scene();
const pool = createAsteroidInstancePool(scene);
const geometries = Array.from({ length: ASTEROID_INSTANCE_VARIANT_COUNT }, () => new THREE.IcosahedronGeometry(1, 2));
const material = new THREE.MeshStandardMaterial({ color: 0x4a4540, roughness: 0.98, metalness: 0.04 });
const roots = [];
const leaves = [];
let geometryDisposals = 0;
let materialDisposals = 0;
for (const geometry of geometries) geometry.addEventListener('dispose', () => geometryDisposals++);
material.addEventListener('dispose', () => materialDisposals++);

for (let id = 1; id <= 70; id++) {
  const variant = id % ASTEROID_INSTANCE_VARIANT_COUNT;
  const root = new THREE.Group();
  root.position.set(id * 3, 0, -id * 2);
  root.rotation.y = id * 0.01;
  const leaf = new THREE.Mesh(geometries[variant], material);
  leaf.scale.setScalar(8 + (id % 4));
  leaf.castShadow = true;
  leaf.receiveShadow = true;
  leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
  leaf.userData.asteroidInstanceVariant = variant;
  root.userData.asteroidInstanceBody = leaf;
  root.add(leaf);
  scene.add(root);
  roots.push(root);
  leaves.push(leaf);
  assert.equal(registerAsteroidBaseLeaf(pool, { id, type: 'asteroid' }, root), true);
}

const first = syncAsteroidInstancePool(pool);
assert.equal(first.registered, 70);
assert.equal(first.submitted, 70, 'every eligible common rock remains visibly submitted');
assert.equal(first.visibleBatches, 5, '70 exact bodies collapse into five geometry variants');
assert.equal(leaves.every((leaf) => leaf.visible === false), true, 'only duplicate source submissions are hidden');
const firstMembership = asteroidInstanceMembership(pool, 1);
assert.deepEqual({
  registered: firstMembership.registered,
  variant: firstMembership.variant,
  adopted: firstMembership.adopted,
  submitted: firstMembership.submitted,
}, { registered: true, variant: 1, adopted: true, submitted: true });
assert.equal(firstMembership.sourceRootUuid, roots[0].uuid);
assert.equal(firstMembership.sourceLeafUuid, leaves[0].uuid);
assert.equal(firstMembership.sourceGeometryUuid, leaves[0].geometry.uuid);
assert.equal(firstMembership.sourceMaterialUuid, leaves[0].material.uuid);
assert.equal(typeof firstMembership.poolMeshUuid, 'string');
assert(firstMembership.submittedIndex >= 0);

const pools = scene.children.filter((object) => object.userData && object.userData.asteroidInstancePool);
assert.equal(pools.length, 5);
for (const mesh of pools) {
  const variant = mesh.userData.asteroidInstanceVariant;
  assert.equal(mesh.geometry, geometries[variant], 'instance batch borrows the exact source geometry');
  assert.equal(mesh.material, material, 'instance batch borrows the exact source PBR material');
  assert.equal(mesh.castShadow, true);
  assert.equal(mesh.receiveShadow, true);
}

const stable = syncAsteroidInstancePool(pool);
assert.equal(stable.matrixUploads, 0, 'unchanged common rocks do not upload instance matrices again');
assert.equal(stable.matrixReuses, 5);

roots[0].position.set(1234.56789, 0.123456, -987.654321);
roots[0].scale.setScalar(0.9876543);
assert.ok(syncAsteroidInstancePool(pool).matrixUploads > 0, 'fractional transform change uploads once');
assert.equal(syncAsteroidInstancePool(pool).matrixUploads, 0,
  'large fractional transforms compare at GPU float32 precision and remain stable');
roots[0].position.set(3, 0, -2);
roots[0].scale.setScalar(1);
syncAsteroidInstancePool(pool);

for (let index = 10; index < roots.length; index++) roots[index].userData.asteroidInstanceViewCulled = true;
const culled = syncAsteroidInstancePool(pool);
assert.equal(culled.submitted, 10, 'renderer view culling compacts the field before GPU submission');
assert.equal(culled.visibleBatches, 5);

const viewCamera = new THREE.PerspectiveCamera(30, 1, 0.1, 1000);
viewCamera.position.set(0, 0, -500);
viewCamera.lookAt(0, 0, -1000);
const shadowCamera = new THREE.OrthographicCamera(-100, 100, 100, -100, 0.1, 1000);
shadowCamera.position.set(0, 0, 0);
shadowCamera.lookAt(0, 0, -100);
for (const root of roots) root.userData.asteroidInstanceViewCulled = true;
const shadowUnion = syncAsteroidInstancePool(pool, { camera: viewCamera, shadowCamera });
assert.ok(shadowUnion.submitted > 0,
  'exact active shadow frustum retains casters even when coarse player-view bounds reject them');
const shadowSubmitted = shadowUnion.submitted;

const hitMesh = pools.find((mesh) => mesh.count > 0);
const hitId = resolveAsteroidInstanceEntityId(pool, hitMesh, 0);
assert.ok(Number.isInteger(hitId) && hitId >= 1 && hitId <= 10, 'instance hit resolves to a live entity id');
assert.equal(releaseAsteroidInstancesForEntity(pool, hitId), true);
assert.deepEqual(asteroidInstanceMembership(pool, hitId), {
  entityId: hitId,
  registered: false,
  adopted: false,
  submitted: false,
  submittedIndex: -1,
});
assert.equal(
  syncAsteroidInstancePool(pool, { camera: viewCamera, shadowCamera }).submitted,
  shadowSubmitted - 1,
  'destroyed asteroid leaves no ghost instance',
);

const releasedRoot = roots[hitId - 1];
assert.equal(isBorrowedAsteroidInstanceResource(leaves[hitId - 1]), true);
releasedRoot.traverse((child) => {
  if (isBorrowedAsteroidInstanceResource(child)) return;
  if (child.geometry && typeof child.geometry.dispose === 'function') child.geometry.dispose();
  if (child.material && typeof child.material.dispose === 'function') child.material.dispose();
});
assert.equal(geometryDisposals, 0, 'destroying one rock must not dispose the pooled variant geometry');
assert.equal(materialDisposals, 0, 'destroying one rock must not dispose the pooled variant material');
assert.equal(
  syncAsteroidInstancePool(pool, { camera: viewCamera, shadowCamera }).submitted,
  shadowSubmitted - 1,
  'remaining common rocks still submit after a destroyed source root is disposed',
);

const liveLeaf = leaves.find((leaf, index) => index !== hitId - 1 && leaf.userData.asteroidInstanceAdopted);
assert.ok(liveLeaf, 'at least one remaining adopted rock');
const savedGeometry = liveLeaf.geometry;
liveLeaf.geometry = null;
pool.dirty = true;
assert.doesNotThrow(() => syncAsteroidInstancePool(pool, { camera: viewCamera, shadowCamera }));
liveLeaf.geometry = savedGeometry;
const liveBucket = pool.variants.find((bucket) => bucket.mesh && bucket.records.length);
assert.ok(liveBucket, 'at least one remaining instance batch');
const previousOwner = liveBucket.dynamicBufferOwner;
liveBucket.dynamicBufferOwner = { invalid: true, diagnostics: { lastError: 'test-invalid' } };
pool.dirty = true;
assert.doesNotThrow(() => syncAsteroidInstancePool(pool, { camera: viewCamera, shadowCamera }));
liveBucket.dynamicBufferOwner = previousOwner;
pool.dirty = true;
syncAsteroidInstancePool(pool, { camera: viewCamera, shadowCamera });

const visualFactorySource = readFileSync(new URL('../src/render/visualFactory.js', import.meta.url), 'utf8');
const rendererSource = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');
const poolSource = readFileSync(new URL('../src/render/instanceLayer/instanceLayer.js', import.meta.url), 'utf8');
assert.match(visualFactorySource, /asteroidInstanceBody = mesh/);
assert.match(rendererSource, /syncAsteroidInstancePool\(this\._asteroidInstancePool,/);
assert.match(rendererSource, /isBorrowedAsteroidInstanceResource/);
for (const forbidden of ['renderScale', 'pixelRatioCap', 'particleQuality', 'bloomStrength']) {
  assert.equal(poolSource.includes(forbidden), false, `pool must not alter ${forbidden}`);
}

clearAsteroidInstancePool(pool);
assert.equal(leaves.every((leaf) => leaf.visible === true), true, 'clear restores exact source leaves');
assert.equal(pools.every((mesh) => mesh.count === 0 && mesh.visible === false), true);
disposeAsteroidInstancePool(pool);
assert.equal(scene.children.some((object) => object.userData && object.userData.asteroidInstancePool), false);
assert.equal(geometryDisposals, 0, 'pool disposal does not own shared source geometry');
assert.equal(materialDisposals, 0, 'pool disposal does not own shared source material');

console.log('asteroid-instance-structure: ok');

{
  // Compaction updates the moved slot, reverse identity and appearance together while the
  // untouched bucket retains its committed bytes and issues no upload.
  const compactScene = new THREE.Scene();
  const compactPool = createAsteroidInstancePool(compactScene);
  const compactGeometry = new THREE.IcosahedronGeometry(1, 2);
  const compactMaterial = new THREE.MeshStandardMaterial({ color: 0x4a4540, roughness: 0.98 });
  const addRock = (id, variant, x) => {
    const root = new THREE.Group();
    root.position.set(x, 0, 0);
    const leaf = new THREE.Mesh(compactGeometry, compactMaterial);
    leaf.scale.setScalar(8);
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    leaf.userData.asteroidInstanceVariant = variant;
    root.userData.asteroidInstanceBody = leaf;
    root.add(leaf);
    compactScene.add(root);
    assert.equal(registerAsteroidBaseLeaf(compactPool, { id, type: 'asteroid' }, root), true);
    return { id, root, leaf };
  };
  const a = addRock(10, 0, 0);
  const b = addRock(11, 0, 20);
  const c = addRock(12, 0, 40);
  const d = addRock(13, 1, 60);
  assert.equal(syncAsteroidInstancePool(compactPool).submitted, 4);
  const bucket0 = compactPool.variants[0];
  const bucket1 = compactPool.variants[1];
  const mesh0 = bucket0.mesh;
  const mesh1 = bucket1.mesh;
  const matrixVersion1 = mesh1.instanceMatrix.version;
  const colorVersion1 = mesh1.instanceColor.version;
  assert.equal(resolveAsteroidInstanceEntityId(compactPool, mesh0, 0), 10);
  assert.equal(resolveAsteroidInstanceEntityId(compactPool, mesh0, 1), 11);
  assert.equal(resolveAsteroidInstanceEntityId(compactPool, mesh0, 2), 12);

  setRockHitFlash(b.root, 0.5);
  assert.equal(releaseAsteroidInstancesForEntity(compactPool, 10), true);
  const compacted = syncAsteroidInstancePool(compactPool, { records: [], recordsDirty: false });
  assert.equal(compacted.matrixEvaluations, 0, 'release compaction does not reclassify poses');
  assert.equal(compacted.variants[1].uploads, 0, 'the other bucket issues no upload');
  assert.equal(mesh1.instanceMatrix.version, matrixVersion1);
  assert.equal(mesh1.instanceColor.version, colorVersion1);
  assert.equal(resolveAsteroidInstanceEntityId(compactPool, mesh0, 0), 11);
  assert.equal(resolveAsteroidInstanceEntityId(compactPool, mesh0, 1), 12);
  assert.equal(resolveAsteroidInstanceEntityId(compactPool, mesh0, 2), null);
  assert.equal(mesh0.instanceMatrix.array[0 * 16 + 12], 20, 'the moved slot carries its pose');
  assert.equal(mesh0.instanceMatrix.array[1 * 16 + 12], 40, 'the tail slot shifted with its pose');
  assert.ok(mesh0.instanceColor.getY(0) < -1, 'the moved slot carries the flashed appearance');
  assert.equal(mesh0.instanceColor.getY(1), 1, 'the shifted tail keeps its neutral appearance');
  assert.equal(a.leaf.visible, true, 'the released source leaf draws on its own again');
  assert.equal(c.root.userData.asteroidInstanceBody, c.leaf);
  assert.equal(d.leaf.visible, false);
  compactPool.dispose();
  compactGeometry.dispose();
  compactMaterial.dispose();
}

{
  // A root posed outside the render table (a field row moved by the presentation-table mesh pass)
  // marks only that owner's record dirty; the untouched bucket keeps its bytes and uploads nothing.
  const fieldScene = new THREE.Scene();
  const fieldPool = createAsteroidInstancePool(fieldScene);
  const fieldGeometry = new THREE.IcosahedronGeometry(1, 2);
  const fieldMaterial = new THREE.MeshStandardMaterial({ color: 0x4a4540, roughness: 0.98 });
  const addRock = (id, variant, x) => {
    const root = new THREE.Group();
    root.position.set(x, 0, 0);
    const leaf = new THREE.Mesh(fieldGeometry, fieldMaterial);
    leaf.scale.setScalar(8);
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    leaf.userData.asteroidInstanceVariant = variant;
    root.userData.asteroidInstanceBody = leaf;
    root.add(leaf);
    fieldScene.add(root);
    assert.equal(registerAsteroidBaseLeaf(fieldPool, { id, type: 'asteroid' }, root), true);
    return { id, root, leaf };
  };
  const movedRock = addRock(20, 0, 0);
  addRock(21, 1, 20);
  assert.equal(syncAsteroidInstancePool(fieldPool).submitted, 2);
  const mesh0 = fieldPool.variants[0].mesh;
  const mesh1 = fieldPool.variants[1].mesh;
  const mesh1MatrixVersion = mesh1.instanceMatrix.version;
  const mesh1ColorVersion = mesh1.instanceColor.version;
  movedRock.root.position.x = 12;
  assert.equal(invalidateAsteroidInstancePool(fieldPool, 20), true);
  const posed = syncAsteroidInstancePool(fieldPool, { records: [], recordsDirty: false });
  assert.equal(posed.matrixEvaluations, 1, 'only the externally posed root is reconciled');
  assert.equal(posed.matrixUploads, 1, 'the moved root uploads once');
  assert.equal(posed.variants[1].uploads, 0, 'the untouched bucket issues no upload');
  assert.equal(mesh1.instanceMatrix.version, mesh1MatrixVersion);
  assert.equal(mesh1.instanceColor.version, mesh1ColorVersion);
  assert.equal(mesh0.instanceMatrix.array[12], 12, 'the moved root reaches its published slot');
  assert.equal(resolveAsteroidInstanceEntityId(fieldPool, mesh0, 0), 20);
  fieldPool.dispose();
  fieldGeometry.dispose();
  fieldMaterial.dispose();
}
