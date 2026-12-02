import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  beginRenderEntityFrame,
  classifyRenderEntity,
  createRenderEntityFrame,
  endRenderEntityFrame,
} from '../src/render/renderEntityFrame.js';
import {
  clearAsteroidInstancePool,
  createAsteroidInstancePool,
  disposeAsteroidInstancePool,
  invalidateAsteroidInstancePool,
  registerAsteroidBaseLeaf,
  releaseAsteroidInstancesForEntity,
  resolveAsteroidInstanceEntityId,
  syncAsteroidInstancePool,
} from '../src/render/asteroidInstancePool.js';
import * as partsLibrary from '../src/render/partsLibrary.js';

function meshFor(entity, { shadow = false, authored = false, asteroid = false } = {}) {
  const root = new THREE.Group();
  root.userData.hasContactShadow = shadow;
  if (authored) root.userData.authoredAssetState = 'ready';
  if (asteroid) root.userData.asteroidInstanceBody = new THREE.Object3D();
  root.position.set(entity.id * 3, 0, -entity.id * 2);
  return root;
}

function createAsteroidHarness(entries) {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const material = new THREE.MeshStandardMaterial();
  const asteroids = entries.map(({ id, x = 0, y = 0, z = 0, variant = 0 }) => {
    const entity = { id, alive: true, type: 'asteroid' };
    const root = new THREE.Group();
    root.position.set(x, y, z);
    const leaf = new THREE.Mesh(geometry, material);
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    leaf.userData.asteroidInstanceVariant = variant;
    root.userData.asteroidInstanceBody = leaf;
    root.add(leaf);
    scene.add(root);
    assert.equal(registerAsteroidBaseLeaf(pool, entity, root), true);
    return { entity, root, leaf };
  });
  return { scene, pool, geometry, material, asteroids };
}

function classifyAsteroids(frame, asteroids, viewCulled = false) {
  beginRenderEntityFrame(frame);
  for (const { entity, root } of asteroids) {
    classifyRenderEntity(frame, entity, root, { viewCulled });
  }
  return endRenderEntityFrame(frame);
}

function disposeAsteroidHarness(harness) {
  disposeAsteroidInstancePool(harness.pool);
  harness.geometry.dispose();
  harness.material.dispose();
}

test('one traversal retains records, reclaims membership, and detects visibility and LOD changes', () => {
  const frame = createRenderEntityFrame();
  const ship = { id: 1, alive: true, type: 'ship', shield: 50 };
  const station = { id: 2, alive: true, type: 'station' };
  const asteroid = { id: 3, alive: true, type: 'asteroid' };
  const shipMesh = meshFor(ship, { shadow: true, authored: true });
  const stationMesh = meshFor(station, { shadow: true });
  const asteroidMesh = meshFor(asteroid, { asteroid: true });
  shipMesh.userData.lod = { level: 'lod0' };

  beginRenderEntityFrame(frame);
  const shipRecord = classifyRenderEntity(frame, ship, shipMesh, { viewCulled: false });
  const stationRecord = classifyRenderEntity(frame, station, stationMesh, { viewCulled: false });
  const asteroidRecord = classifyRenderEntity(frame, asteroid, asteroidMesh, { viewCulled: false });
  endRenderEntityFrame(frame);

  assert.equal(frame.traversals, 1);
  assert.equal(frame.entitiesVisited, 3);
  assert.deepEqual(frame.contactShadows, [shipRecord, stationRecord]);
  assert.deepEqual(frame.shipAux, [shipRecord]);
  assert.deepEqual(frame.authored, [shipRecord]);
  assert.deepEqual(frame.asteroids, [asteroidRecord]);
  assert.equal(shipRecord.transformDirty, true);

  beginRenderEntityFrame(frame);
  const reusedShip = classifyRenderEntity(frame, ship, shipMesh, { viewCulled: false });
  classifyRenderEntity(frame, asteroid, asteroidMesh, { viewCulled: false });
  endRenderEntityFrame(frame);
  assert.equal(reusedShip, shipRecord, 'records mutate in place instead of allocating per frame');
  assert.equal(reusedShip.renderDirty, false);
  assert.equal(frame.byId.has(station.id), false, 'records for removed meshes are reclaimed');

  shipMesh.userData.lod.level = 'lod1';
  beginRenderEntityFrame(frame);
  const lodShip = classifyRenderEntity(frame, ship, shipMesh, { viewCulled: false });
  endRenderEntityFrame(frame);
  assert.equal(lodShip.transformDirty, false);
  assert.equal(lodShip.detailDirty, true, 'LOD-only changes dirty authored instance visibility');
  assert.equal(lodShip.renderDirty, true);

  shipMesh.visible = false;
  beginRenderEntityFrame(frame);
  const hiddenShip = classifyRenderEntity(frame, ship, shipMesh, { viewCulled: false });
  endRenderEntityFrame(frame);
  assert.equal(hiddenShip.visibilityDirty, true);
  assert.deepEqual(frame.authored, [], 'hidden owners leave the authored frame set for cleanup');
});

test('record eviction bounds visits through live entries and eventually reclaims a late stale entry', () => {
  const frame = createRenderEntityFrame();
  const mesh = new THREE.Group();
  const entities = Array.from({ length: 1025 }, (_, id) => ({ id, alive: true, type: 'ship' }));
  beginRenderEntityFrame(frame);
  for (const entity of entities) classifyRenderEntity(frame, entity, mesh);
  endRenderEntityFrame(frame);

  let visits = 0;
  const keys = frame.byId.keys.bind(frame.byId);
  frame.byId.keys = () => {
    const iterator = keys();
    return { next() { visits++; return iterator.next(); } };
  };

  for (let pass = 0; pass < 5; pass++) {
    beginRenderEntityFrame(frame);
    for (let i = 0; i < 1024; i++) classifyRenderEntity(frame, entities[i], mesh);
    visits = 0;
    endRenderEntityFrame(frame);
    assert.ok(visits <= 256, `pass ${pass}: visited ${visits} entries`);
    for (let i = 0; i < 1024; i++) assert.ok(frame.byId.has(i), `live id ${i} was evicted`);
  }
  assert.equal(frame.byId.has(1024), false, 'late stale entry is eventually reclaimed');
});

test('authored instance pools consume bounded frame records, clean omissions, and retain fallback sync', () => {
  assert.equal(typeof partsLibrary.runAuthoredInstanceFrameContractProbe, 'function',
    'parts library exposes a real-object contract probe for the retained frame path');
  const result = partsLibrary.runAuthoredInstanceFrameContractProbe();

  assert.equal(result.first.frameBounded, true);
  assert.equal(result.first.ownersVisited, 1);
  assert.equal(result.first.slotsVisited, 1);
  assert.equal(result.first.submittedInstanceSlots, 1);
  assert.equal(result.stable.frameBounded, true);
  assert.equal(result.stable.ownersVisited, 0, 'stable frame records avoid owner work');
  assert.equal(result.stable.slotsVisited, 0, 'stable frame records avoid a pooled-slot rescan');
  assert.equal(result.stableVersion, result.firstVersion, 'stable frame performs no GPU upload');
  assert.equal(result.statsObjectStable, true, 'frame stats reuse one stable object instead of allocating per frame');
  assert.equal(result.cullContextObjectStable, true,
    'instance culling reuses one scene-owned context instead of allocating per frame');
  assert.equal(result.ownerVisibilityRecordStable, true,
    'authored-owner visibility mutates one stable record instead of allocating per frame');
  assert.equal(result.replaced.submittedInstanceSlots, 1);
  assert.equal(result.replaced.ownersVisited, 2, 'new owner sync and omitted-owner cleanup are both bounded');
  assert.ok(result.replacedVersion > result.stableVersion);
  assert.equal(result.cleaned.submittedInstanceSlots, 0);
  assert.equal(result.fallback.frameBounded, false);
  assert.equal(result.fallback.submittedInstanceSlots, 2, 'missing frame data preserves the full-scan probe path');
  assert.equal(result.afterRelease.pooledInstanceSlots, 1);
  assert.equal(result.afterRelease.submittedInstanceSlots, 1, 'removed owner leaves no ghost instance');
});

test('an authored chunk with no live instances stays dormant until its first visible frame', () => {
  const result = partsLibrary.runAuthoredInstanceDormancyContractProbe();

  assert.equal(result.dormant.count, 0, 'an omitted first-frame owner does not reserve a draw range');
  assert.equal(result.dormant.visible, false, 'a chunk with no live instances is invisible to projection');
  assert.equal(result.dormant.matrixAutoUpdate, false, 'the static chunk transform does not recompose per frame');
  assert.deepEqual(result.dormant.submitted, []);
  assert.equal(result.dormantStats.submittedInstanceSlots, 0);

  assert.equal(result.awake.count, 1, 'the first live instance publishes its upload range');
  assert.equal(result.awake.visible, true, 'the chunk re-enters projection on the same sync');
  assert.equal(result.awake.matrixAutoUpdate, false);
  assert.deepEqual(result.awake.submitted, [0]);
  assert.equal(result.awake.matrix[12], Math.fround(4));
  assert.equal(result.awake.matrix[14], Math.fround(-2));
  assert.equal(result.wakeStats.submittedInstanceSlots, 1);

  assert.equal(result.hiddenAgain.count, 0);
  assert.equal(result.hiddenAgain.visible, false);
  assert.deepEqual(result.hiddenAgain.submitted, []);
  assert.equal(result.hiddenAgainStats.submittedInstanceSlots, 0);
});

test('the ordered authored pool policy counts exact submitted instances in one stable resident sweep', () => {
  const result = partsLibrary.runAuthoredInstancePoolCensusProbe();
  const census = ({ stats }) => [
    stats.pools, stats.chunks, stats.pooledInstanceSlots, stats.activeInstanceSlots, stats.tinyPools,
    stats.submittedInstanceSlots, stats.visibleInstancePools, stats.offscreenInstancePools,
    stats.shadowCastingInstanceChunks,
  ];
  const at = (x) => new THREE.Matrix4().makeTranslation(x, 0, 0).toArray();
  const zero = new THREE.Matrix4().makeScale(0, 0, 0).toArray();
  assert.deepEqual(census(result.first), [2, 2, 3, 3, 2, 3, 2, 0, 1]);
  assert.equal(result.first.primaryMaterialReads, 1, 'a newly live retained chunk applies policy once');
  assert.deepEqual(census(result.parked), [2, 2, 3, 3, 2, 2, 1, 1, 1]);
  assert.deepEqual(census(result.stable), census({ stats: result.reference }));
  assert.equal(result.stable.stats.avgPoolOccupancy, 1.5);
  assert.equal(result.stable.poolSweeps, 1, 'the ordered policy is the only stable resident pass');
  assert.equal(result.standaloneCensusSweeps, 2, 'separate topology and final census each traverse the pools');
  assert.equal(result.stable.emptyMaterialReads, 0, 'the settled empty chunk needs no retained policy call');
  assert.equal(result.unretained.emptyMaterialReads, 1, 'the unretained path still applies policy to it');
  assert.equal(result.unretainedMoving.primaryMaterialReads, 2, 'the unretained path keeps its original policy passes');
  assert.deepEqual(result.stable.bypass, {
    submitted: [], matrices: zero, count: 0, visible: false,
    castShadow: false, receiveShadow: true, frustumCulled: false,
  });

  assert.deepEqual(result.moved.primary.matrices, [...at(30), ...at(40)]);
  assert.equal(result.moved.primaryMaterialReads, 1, 'a finalized moving chunk does not repeat policy');
  assert.equal(result.moved.primary.castShadow, false);
  assert.equal(result.approached.stats.slotsVisited, 0, 'the player can approach a stationary chunk');
  assert.equal(result.approached.primaryMaterialReads, 1, 'the ordered pass still applies policy without finalization');
  assert.equal(result.approached.primary.castShadow, true);
  assert.deepEqual(census(result.released), [2, 2, 2, 2, 2, 1, 1, 1, 0]);
  assert.deepEqual(result.released.primary.submitted, [1]);
  assert.deepEqual(result.released.primary.matrices, [...zero, ...at(40)]);
  assert.equal(result.released.primary.count, 2, 'the submitted tail still includes a hole');
  assert.deepEqual(census(result.reused), [2, 2, 3, 3, 2, 2, 1, 1, 1]);
  assert.deepEqual(result.reused.primary.submitted, [1, 0]);
  assert.deepEqual(result.reused.primary.matrices, [...at(3), ...at(40)]);

  // The stand-in pool has no direct-draw alternate: an owner that returns to the frame draws
  // from its instanced chunk again on that sync.
  assert.deepEqual(census(result.returned), [2, 2, 3, 3, 2, 3, 2, 0, 2]);
  assert.equal(result.returned.bypass.visible, true, 'a returning stand-in owner shows its pooled chunk');
  assert.equal(result.returned.bypass.castShadow, true);
  assert.deepEqual(result.returned.bypass.matrices, at(8));
  assert.deepEqual(census(result.consolidated), [2, 2, 3, 3, 2, 3, 2, 0, 0]);
  assert.equal(result.consolidated.stats.opaqueBatchHiddenChunks, 2);
  assert.equal(result.consolidated.stats.opaqueBatchInstances, 3);
  assert.equal(result.consolidated.primary.visible, false);
  assert.equal(result.consolidated.bypass.castShadow, false);
  assert.deepEqual(census(result.restored), [2, 2, 3, 3, 2, 3, 2, 0, 2]);
  assert.equal(result.restored.primary.visible, true);
  assert.equal(result.restored.bypass.visible, true);
  assert.deepEqual(result.restored.primary.matrices, result.reused.primary.matrices);
  assert.deepEqual(census(result.retiredDuringSync), [2, 2, 3, 3, 2, 2, 1, 0, 1]);
  assert.deepEqual(census(result.fallback), [1, 1, 2, 2, 1, 2, 1, 0, 1]);
  assert.equal(result.fallback.stats.frameBounded, false);
});

test('retained authored proxy paths preserve exact instances and refresh shared native ancestors once', () => {
  const baseline = partsLibrary.runAuthoredInstanceProxyPathContractProbe(false);
  const candidate = partsLibrary.runAuthoredInstanceProxyPathContractProbe(true);
  for (const step of Object.keys(baseline)) {
    const { branchUpdates: baselineUpdates, ...baselinePicture } = baseline[step];
    const { branchUpdates: candidateUpdates, ...candidatePicture } = candidate[step];
    assert.deepEqual(candidatePicture, baselinePicture, step);
    if (step === 'moved' || step === 'shown') {
      assert.equal(baselineUpdates, 3, `${step} updates the shared ancestor once per proxy in the baseline`);
      assert.equal(candidateUpdates, 1, `${step} refreshes the shared ancestor only once`);
    }
  }
  assert.equal(candidate.moved.castShadow, true);
  assert.equal(candidate.hidden.visible, false);
  assert.equal(candidate.shown.count, 3);
  assert.equal(candidate.reparented.castShadow, false);
  assert.deepEqual(candidate.detached.visibleIndices, [0, 2]);
  assert.equal(candidate.custom.matrices[32 + 13], Math.fround(4 + Math.cos(0.4) * 3 + Math.sin(0.4)),
    'a custom update invalidates the shared ancestor before the next proxy');
  assert.deepEqual(candidate.replaced.visibleIndices, [3]);
});

test('asteroid pool reuses a static matrix and uploads real instance data after transform and rebase', () => {
  const harness = createAsteroidHarness([{ id: 7 }]);
  const [{ entity, root }] = harness.asteroids;
  const frame = createRenderEntityFrame();
  classifyAsteroids(frame, harness.asteroids);

  const bucket = harness.pool.variants[0];
  const beforeVersion = bucket.mesh.instanceMatrix.version;
  const warm = syncAsteroidInstancePool(harness.pool, { records: frame.asteroids });
  const warmVersion = bucket.mesh.instanceMatrix.version;
  assert.ok(warm.matrixEvaluations > 0);
  assert.ok(warm.matrixUploads > 0);
  assert.ok(warmVersion > beforeVersion, 'Three.js instanceMatrix version records the upload');

  classifyAsteroids(frame, harness.asteroids);
  const stable = syncAsteroidInstancePool(harness.pool, { records: frame.asteroids });
  assert.equal(stable.matrixEvaluations, 0);
  assert.equal(stable.matrixUploads, 0);
  assert.equal(bucket.mesh.instanceMatrix.version, warmVersion);

  frame.asteroids[0].renderDirty = true;
  const explicitlyStable = syncAsteroidInstancePool(harness.pool, {
    records: frame.asteroids,
    recordsDirty: false,
  });
  assert.equal(explicitlyStable.matrixEvaluations, 0, 'dense dirty state bypasses broad record checks');

  root.position.x = 12.5;
  classifyAsteroids(frame, harness.asteroids);
  const moved = syncAsteroidInstancePool(harness.pool, {
    records: frame.asteroids,
    recordsDirty: true,
  });
  const movedVersion = bucket.mesh.instanceMatrix.version;
  assert.ok(moved.matrixEvaluations > 0);
  assert.ok(moved.matrixUploads > 0);
  assert.ok(movedVersion > warmVersion);

  classifyAsteroids(frame, harness.asteroids);
  root.position.x -= 4096; // floating-origin rebase lands after classification in the renderer path
  invalidateAsteroidInstancePool(harness.pool);
  const rebased = syncAsteroidInstancePool(harness.pool, { records: frame.asteroids });
  assert.ok(rebased.matrixEvaluations > 0);
  assert.ok(bucket.mesh.instanceMatrix.version > movedVersion, 'explicit rebase invalidation uploads the new local matrix');
  assert.equal(resolveAsteroidInstanceEntityId(harness.pool, bucket.mesh, 0), entity.id);

  disposeAsteroidHarness(harness);
});

test('asteroid visibility and normal-shadow camera union preserve only relevant exact bodies', () => {
  const harness = createAsteroidHarness([
    { id: 11, x: 0, z: 0 },
    { id: 12, x: 200, z: 0 },
  ]);
  const frame = createRenderEntityFrame();
  classifyAsteroids(frame, harness.asteroids, true);

  const viewCamera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  viewCamera.position.set(0, 0, 20);
  viewCamera.lookAt(0, 0, 0);
  const viewOnly = syncAsteroidInstancePool(harness.pool, {
    camera: viewCamera,
    records: frame.asteroids,
  });
  assert.equal(viewOnly.submitted, 1, 'normal camera ignores coarse cull flags and keeps its exact body');

  const shadowCamera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 100);
  shadowCamera.position.set(200, 0, 20);
  shadowCamera.lookAt(200, 0, 0);
  const viewAndShadow = syncAsteroidInstancePool(harness.pool, {
    camera: viewCamera,
    shadowCamera,
    records: frame.asteroids,
  });
  assert.equal(viewAndShadow.submitted, 2, 'shadow-only caster joins the normal-camera submission union');

  harness.asteroids[0].root.visible = false;
  classifyAsteroids(frame, harness.asteroids, false);
  const hidden = syncAsteroidInstancePool(harness.pool, { records: frame.asteroids });
  assert.equal(hidden.submitted, 1, 'hidden owner is removed without disturbing the other instance');

  disposeAsteroidHarness(harness);
});

test('asteroid static reuse invalidates for parented camera motion and detached owners', () => {
  const harness = createAsteroidHarness([{ id: 18 }]);
  const frame = createRenderEntityFrame();
  classifyAsteroids(frame, harness.asteroids);

  const cameraRig = new THREE.Group();
  const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
  camera.position.set(0, 0, 20);
  camera.lookAt(0, 0, 0);
  cameraRig.add(camera);
  harness.scene.add(cameraRig);
  assert.equal(syncAsteroidInstancePool(harness.pool, {
    camera,
    records: frame.asteroids,
  }).submitted, 1);

  classifyAsteroids(frame, harness.asteroids);
  cameraRig.position.x = 200;
  const parentMoved = syncAsteroidInstancePool(harness.pool, {
    camera,
    records: frame.asteroids,
  });
  assert.equal(parentMoved.submitted, 0, 'camera world motion invalidates reuse even when local pose is stable');
  assert.ok(parentMoved.matrixEvaluations >= 0);

  cameraRig.position.x = 0;
  assert.equal(syncAsteroidInstancePool(harness.pool, {
    camera,
    records: frame.asteroids,
  }).submitted, 1);
  classifyAsteroids(frame, harness.asteroids);
  harness.scene.remove(harness.asteroids[0].root);
  const detached = syncAsteroidInstancePool(harness.pool, {
    camera,
    records: frame.asteroids,
  });
  assert.equal(detached.submitted, 0, 'detached owners cannot survive a retained-frame reuse');

  disposeAsteroidHarness(harness);
});

test('asteroid membership, release, and LOD detail visibility keep source ownership exact', () => {
  const harness = createAsteroidHarness([
    { id: 21, x: -2 },
    { id: 22, x: 2 },
  ]);
  const detail = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.2, 0.2), harness.material);
  harness.asteroids[0].root.add(detail);
  detail.visible = false; // representative LOD2 detail state; the pool owns only the base leaf
  const frame = createRenderEntityFrame();
  classifyAsteroids(frame, harness.asteroids);
  const first = syncAsteroidInstancePool(harness.pool, { records: frame.asteroids });
  assert.equal(first.registered, 2);
  assert.equal(first.submitted, 2);
  assert.equal(detail.visible, false, 'base-body instancing does not overwrite LOD-controlled detail');

  const released = harness.asteroids[0];
  assert.equal(releaseAsteroidInstancesForEntity(harness.pool, released.entity.id), true);
  assert.equal(released.leaf.visible, true, 'release restores the exact borrowed source mesh');
  assert.equal(released.leaf.userData.asteroidInstanceAdopted, false);
  const afterRelease = syncAsteroidInstancePool(harness.pool, { records: frame.asteroids });
  assert.equal(afterRelease.registered, 1);
  assert.equal(afterRelease.submitted, 1);

  clearAsteroidInstancePool(harness.pool);
  assert.equal(harness.asteroids[1].leaf.visible, true);
  assert.equal(harness.pool.variants[0].mesh.count, 0);
  detail.geometry.dispose();
  disposeAsteroidHarness(harness);
});
