import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  attachRenderEntity,
  beginRenderEntityFrame,
  classifyRenderEntity,
  createRenderEntityFrame,
  detachRenderEntity,
  endRenderEntityFrame,
  rebaseRenderEntityFrame,
  rebuildRenderEntityFrame,
  reconcileRenderEntityFrame,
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
} from '../src/render/instanceLayer/instanceLayer.js';
import * as partsLibrary from '../src/render/partsLibrary.js';
import * as poolProbes from '../src/render/authoredInstancePoolProbes.js';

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
    attachRenderEntity(frame, entity, root);
    classifyRenderEntity(frame, entity, root, { viewCulled });
  }
  return endRenderEntityFrame(frame);
}

function disposeAsteroidHarness(harness) {
  disposeAsteroidInstancePool(harness.pool);
  harness.geometry.dispose();
  harness.material.dispose();
}

test('one traversal retains records, patches membership on change, and detaches on release', () => {
  const frame = createRenderEntityFrame();
  const run = { kind: 'adventure' };
  const ship = { id: 1, alive: true, type: 'ship', shield: 50, occupantGeneration: 4 };
  const station = { id: 2, alive: true, type: 'station', occupantGeneration: 9 };
  const asteroid = { id: 3, alive: true, type: 'asteroid', occupantGeneration: 2 };
  const shipMesh = meshFor(ship, { shadow: true, authored: true });
  const stationMesh = meshFor(station, { shadow: true });
  const asteroidMesh = meshFor(asteroid, { asteroid: true });
  shipMesh.userData.lod = { level: 'lod0' };
  attachRenderEntity(frame, ship, shipMesh, run);
  attachRenderEntity(frame, station, stationMesh, run);
  attachRenderEntity(frame, asteroid, asteroidMesh, run);
  assert.deepEqual([...frame.byId.keys()], [1, 2, 3],
    'attached lives keep one stable record each');
  assert.deepEqual(frame.asteroids.map((record) => record.id), [3],
    'an asteroid caster is shadow-eligible as soon as it binds');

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

  const lists = {
    records: frame.records,
    contactShadows: frame.contactShadows,
    shipAux: frame.shipAux,
    authored: frame.authored,
    asteroids: frame.asteroids,
    occluderCandidates: frame.occluderCandidates,
  };
  beginRenderEntityFrame(frame);
  const reusedShip = classifyRenderEntity(frame, ship, shipMesh, { viewCulled: false });
  const reusedStation = classifyRenderEntity(frame, station, stationMesh, { viewCulled: false });
  classifyRenderEntity(frame, asteroid, asteroidMesh, { viewCulled: false });
  endRenderEntityFrame(frame);
  assert.equal(reusedShip, shipRecord, 'records mutate in place instead of allocating per frame');
  assert.equal(reusedShip.renderDirty, false);
  assert.equal(reusedShip.transformDirty, false);
  assert.equal(reusedShip.visibilityDirty, false);
  assert.equal(reusedStation, stationRecord);
  for (const name of Object.keys(lists)) assert.equal(frame[name], lists[name], `${name} keeps its retained array`);
  assert.deepEqual(frame.contactShadows, [shipRecord, stationRecord], 'a stationary record keeps its membership');

  shipMesh.position.x += 12;
  beginRenderEntityFrame(frame);
  const movedShip = classifyRenderEntity(frame, ship, shipMesh, { viewCulled: false });
  classifyRenderEntity(frame, station, stationMesh, { viewCulled: false });
  classifyRenderEntity(frame, asteroid, asteroidMesh, { viewCulled: false });
  endRenderEntityFrame(frame);
  assert.equal(movedShip.transformDirty, true);
  assert.equal(movedShip.renderDirty, true);
  assert.equal(movedShip.visibilityDirty, false);
  assert.deepEqual(frame.shipAux, [shipRecord], 'a pose change keeps membership order');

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
  assert.deepEqual(frame.shipAux, [], 'hidden ships leave the auxiliary set');
  assert.equal(hiddenShip.contactShadow, true, 'shadow eligibility is independent of colour visibility');
  assert.ok(frame.contactShadows.includes(hiddenShip), 'the contact pool filters visibility, not eligibility');

  assert.equal(detachRenderEntity(frame, station.id, stationMesh), true);
  assert.equal(frame.byId.has(station.id), false, 'release removes the record');
  assert.equal(frame.records.includes(stationRecord), false);
  assert.equal(frame.contactShadows.includes(stationRecord), false);
  assert.equal(endRenderEntityFrame(frame), frame);
});

test('managed frames never sweep byId per present; reconcile rebuilds after a missed release', () => {
  const frame = createRenderEntityFrame();
  const run = { kind: 'adventure' };
  const first = { id: 1, alive: true, type: 'ship', occupantGeneration: 3 };
  const second = { id: 2, alive: true, type: 'ship', occupantGeneration: 4 };
  const firstMesh = meshFor(first, { shadow: true });
  const secondMesh = meshFor(second, { shadow: true });
  attachRenderEntity(frame, first, firstMesh, run);
  attachRenderEntity(frame, second, secondMesh, run);

  const keys = frame.byId.keys.bind(frame.byId);
  let keyVisits = 0;
  frame.byId.keys = () => { keyVisits++; return keys(); };
  beginRenderEntityFrame(frame);
  classifyRenderEntity(frame, first, firstMesh);
  endRenderEntityFrame(frame);
  assert.equal(keyVisits, 0, 'presented frames do not prune stale ids');
  assert.equal(frame.byId.has(second.id), true, 'an unclassified attached life stays retained');

  // Simulate a missed release: mesh 2 is gone from the renderer mesh map.
  const live = new Map([[first.id, firstMesh]]);
  reconcileRenderEntityFrame(frame, live, {
    run,
    resolveEntity: (id) => (id === first.id ? first : null),
  });
  assert.equal(frame.byId.has(second.id), false, 'structural reconcile drops records with no mesh');
  assert.deepEqual([...frame.byId.keys()], [first.id]);

  // Reattach and verify rebuild clears view-facing memberships while keeping the life record.
  const record = attachRenderEntity(frame, first, firstMesh, run);
  beginRenderEntityFrame(frame);
  classifyRenderEntity(frame, first, firstMesh);
  endRenderEntityFrame(frame);
  assert.ok(frame.contactShadows.includes(record));
  rebuildRenderEntityFrame(frame);
  assert.equal(frame.byId.get(first.id), record, 'rebuild keeps attached lives');
  assert.equal(frame.records.length, 0, 'a cut forgets the old camera view');
  assert.equal(frame.contactShadows.length, 0, 'rebuild clears view-facing memberships');
  assert.equal(record.visible, false);
  assert.equal(record.viewCulled, true);
  assert.equal(record.initialized, false);
});

test('next occupant under the same ID inherits no flags from the previous life or run', () => {
  const frame = createRenderEntityFrame();
  const runA = { kind: 'adventure' };
  const oldEntity = { id: 7, alive: true, type: 'ship', occupantGeneration: 11, radius: 40 };
  const oldMesh = meshFor(oldEntity, { shadow: true, authored: true });
  attachRenderEntity(frame, oldEntity, oldMesh, runA);
  beginRenderEntityFrame(frame);
  const oldRecord = classifyRenderEntity(frame, oldEntity, oldMesh);
  endRenderEntityFrame(frame);
  assert.equal(oldRecord.contactShadow, true);
  assert.equal(oldRecord.shipAuxiliary, true);
  assert.equal(oldRecord.authored, true);
  assert.equal(oldRecord.occluderCandidate, true);

  const newEntity = { id: 7, alive: true, type: 'station', occupantGeneration: 12, radius: 4 };
  const newMesh = meshFor(newEntity, { shadow: true });
  const newRecord = attachRenderEntity(frame, newEntity, newMesh, runA);
  assert.notEqual(newRecord, oldRecord, 'a new generation gets a new record');
  assert.equal(frame.byId.get(7), newRecord);
  assert.equal(frame.records.includes(oldRecord), false);
  assert.equal(frame.contactShadows.includes(oldRecord), false);
  assert.equal(frame.shipAux.includes(oldRecord), false);
  assert.equal(frame.authored.includes(oldRecord), false);
  assert.equal(frame.occluderCandidates.includes(oldRecord), false);
  assert.equal(oldRecord.attached, false);
  assert.equal(newRecord.contactShadow, false);
  assert.equal(newRecord.shipAuxiliary, false);
  assert.equal(newRecord.authored, false);
  assert.equal(newRecord.occluderCandidate, false);
  assert.equal(newRecord.visible, false);
  assert.equal(newRecord.viewCulled, true);

  beginRenderEntityFrame(frame);
  classifyRenderEntity(frame, newEntity, newMesh);
  endRenderEntityFrame(frame);
  assert.equal(newRecord.contactShadow, true, 'the station is eligible only by its own flags');
  assert.equal(newRecord.shipAuxiliary, false);
  assert.equal(newRecord.authored, false);
  assert.equal(newRecord.occluderCandidate, false, 'small non-occluding station stays out');

  // A new run resets the same ID even if the generation coincides.
  const runB = { kind: 'survival' };
  const nextRun = attachRenderEntity(frame, newEntity, newMesh, runB);
  assert.notEqual(nextRun, newRecord, 'run is part of the life key');
  assert.equal(frame.records.includes(newRecord), false);
  assert.equal(frame.contactShadows.includes(newRecord), false);
});

test('camera cull, origin rebase and rebuild keep an offscreen asteroid caster eligible', () => {
  const frame = createRenderEntityFrame();
  const run = { kind: 'adventure' };
  const rock = { id: 31, alive: true, type: 'asteroid', radius: 8, occupantGeneration: 5 };
  const root = meshFor(rock, { asteroid: true });
  attachRenderEntity(frame, rock, root, run);
  beginRenderEntityFrame(frame);
  const record = classifyRenderEntity(frame, rock, root, { viewCulled: true });
  endRenderEntityFrame(frame);
  assert.equal(record.visible, true);
  assert.equal(record.viewCulled, true);
  assert.deepEqual(frame.asteroids, [record], 'shadow-eligible caster stays in the asteroid membership');

  root.visible = false;
  beginRenderEntityFrame(frame);
  classifyRenderEntity(frame, rock, root, { viewCulled: true });
  endRenderEntityFrame(frame);
  assert.equal(record.visible, false);
  assert.equal(record.contactShadow, false);
  assert.deepEqual(frame.asteroids, [record], 'colour visibility does not remove the shadow caster');

  rebaseRenderEntityFrame(frame, 120, -45);
  assert.equal(record.x, root.position.x + 120);
  assert.equal(record.z, root.position.z - 45);

  rebuildRenderEntityFrame(frame);
  assert.deepEqual(frame.asteroids, [record], 'rebuild re-seats the shadow-eligible caster');
  assert.equal(record.asteroidInstance, true);
  assert.equal(record.visible, false);
  beginRenderEntityFrame(frame);
  classifyRenderEntity(frame, rock, root, { viewCulled: false });
  endRenderEntityFrame(frame);
  assert.equal(record.visible, false);
  assert.deepEqual(frame.asteroids, [record]);
});

test('authored instance pools consume bounded frame records, clean omissions, and retain fallback sync', () => {
  assert.equal(typeof poolProbes.runAuthoredInstanceFrameContractProbe, 'function',
    'parts library exposes a real-object contract probe for the retained frame path');
  const result = poolProbes.runAuthoredInstanceFrameContractProbe();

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
  assert.equal(result.resumed.submittedInstanceSlots, 1,
    'the first bounded frame retires omitted instances from the unbounded sync');
  assert.equal(result.replaced.submittedInstanceSlots, 1);
  assert.equal(result.replaced.ownersVisited, 2, 'new owner sync and omitted-owner cleanup are both bounded');
  assert.ok(result.replacedVersion > result.stableVersion);
  assert.equal(result.cleaned.submittedInstanceSlots, 0);
  assert.equal(result.fallback.frameBounded, false);
  assert.equal(result.fallback.submittedInstanceSlots, 2, 'missing frame data preserves the full-scan probe path');
  assert.equal(result.afterRelease.pooledInstanceSlots, 1);
  assert.equal(result.afterRelease.submittedInstanceSlots, 1, 'removed owner leaves no ghost instance');
});

test('a parked owner can acquire and replace its first slot without moving', async () => {
  const scene = new THREE.Scene();
  const frame = createRenderEntityFrame();
  const entity = { id: 8, type: 'ship', alive: true };
  const owner = meshFor(entity);
  const keeper = new THREE.Group();
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 500);
  owner.position.set(0, 0, -12);
  scene.add(owner, keeper);
  let checks = 0;
  Object.defineProperty(owner.userData, 'spacefaceCullRadius', { get() { checks++; return 1; } });
  function fit(root) {
    const proxy = new THREE.Object3D();
    root.add(proxy);
    return partsLibrary.authoredInstancePoolProbeSeam.allocateInstance(scene, root, proxy, geometry, material, 'Parked');
  }
  function draw() {
    beginRenderEntityFrame(frame);
    classifyRenderEntity(frame, entity, owner);
    endRenderEntityFrame(frame);
    return partsLibrary.syncAuthoredInstancePools(scene, { entityFrame: frame, camera });
  }
  const keep = fit(keeper);
  assert.equal(draw().submittedInstanceSlots, 0);
  owner.userData.authoredAssetState = 'authored';
  const first = fit(owner);
  assert.equal(draw().submittedInstanceSlots, 1);
  await first.release();
  const second = fit(owner);
  assert.equal(draw().submittedInstanceSlots, 1);
  assert.equal(draw().ownersVisited, 0);

  checks = 0;
  owner.position.x = 2;
  camera.position.x = 1;
  assert.equal(draw().submittedInstanceSlots, 1);
  assert.equal(checks, 1, 'a camera turn does not cull a moving owner twice');
  camera.position.x = 90;
  assert.equal(draw().submittedInstanceSlots, 0, 'the camera can still cull a parked owner');
  await second.release();
  await keep.release();
  geometry.dispose();
  material.dispose();
});

test('an authored chunk with no live instances stays dormant until its first visible frame', () => {
  const result = poolProbes.runAuthoredInstanceDormancyContractProbe();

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

test('the ordered authored pool policy counts exact submitted instances and walks no pool on an unchanged frame', () => {
  const result = poolProbes.runAuthoredInstancePoolCensusProbe();
  const census = ({ stats }) => [
    stats.pools, stats.chunks, stats.pooledInstanceSlots, stats.activeInstanceSlots, stats.tinyPools,
    stats.submittedInstanceSlots, stats.visibleInstancePools, stats.offscreenInstancePools,
    stats.shadowCastingInstanceChunks,
  ];
  const at = (x) => new THREE.Matrix4().makeTranslation(x, 0, 0).toArray();
  assert.deepEqual(census(result.first), [2, 2, 3, 3, 2, 3, 2, 0, 1]);
  assert.equal(result.first.primaryMaterialReads, 1, 'a newly live retained chunk applies policy once');
  assert.deepEqual(census(result.parked), [2, 2, 3, 3, 2, 2, 1, 1, 1]);
  assert.deepEqual(census(result.stable), census({ stats: result.reference }));
  assert.equal(result.stable.stats.avgPoolOccupancy, 1.5);
  assert.equal(result.stable.poolSweeps, 0, 'an unchanged frame walks no pool');
  assert.equal(result.standaloneCensusSweeps, 2, 'separate topology and final census each traverse the pools');
  assert.equal(result.stable.emptyMaterialReads, 0, 'the settled empty chunk needs no retained policy call');
  assert.equal(result.unretained.emptyMaterialReads, 1, 'the unretained path still applies policy to it');
  assert.equal(result.unretainedMoving.primaryMaterialReads, 2, 'the unretained path keeps its original policy passes');
  assert.deepEqual(result.stable.bypass, {
    submitted: [], matrices: [], count: 0, visible: false,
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
  assert.deepEqual(result.released.primary.matrices, at(40));
  assert.equal(result.released.primary.count, 1, 'releasing the first slot draws only the remaining ship');
  assert.deepEqual(census(result.reused), [2, 2, 3, 3, 2, 2, 1, 1, 1]);
  assert.deepEqual(result.reused.primary.submitted, [1, 0]);
  assert.deepEqual(result.reused.primary.matrices, [...at(3), ...at(40)]);

  // The stand-in pool has no direct-draw alternate: an owner that returns to the frame draws
  // from its instanced chunk again on that sync.
  assert.deepEqual(census(result.returned), [2, 2, 3, 3, 2, 3, 2, 0, 2]);
  assert.equal(result.returned.bypass.visible, true, 'a returning stand-in owner shows its pooled chunk');
  assert.equal(result.returned.bypass.castShadow, true);
  assert.deepEqual(result.returned.bypass.matrices, at(8));
  assert.deepEqual(census(result.retiredDuringSync), [2, 2, 3, 3, 2, 2, 1, 0, 1]);
  assert.deepEqual(census(result.fallback), [1, 1, 2, 2, 1, 2, 1, 0, 1]);
  assert.equal(result.fallback.stats.frameBounded, false);
});

test('ordinary authored proxy paths preserve exact instances and refresh shared native ancestors once', () => {
  const baseline = poolProbes.runAuthoredInstanceProxyPathContractProbe(false);
  const candidate = poolProbes.runAuthoredInstanceProxyPathContractProbe();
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
  assert.equal(candidate.detached.count, 2, 'detaching a middle part leaves no dead draw row');
  assert.deepEqual(candidate.detached.matrices, [
    ...candidate.reparented.matrices.slice(0, 16), ...candidate.reparented.matrices.slice(32),
  ]);
  assert.equal(candidate.custom.matrices[32 + 13], Math.fround(4 + Math.cos(0.4) * 3 + Math.sin(0.4)),
    'a custom update invalidates the shared ancestor before the next proxy');
  assert.deepEqual(candidate.replaced.visibleIndices, [3]);
  assert.equal(candidate.replaced.count, 1);
  assert.deepEqual(candidate.replaced.matrices, new THREE.Matrix4().makeTranslation(5, -2, 1).toArray());
  assert.equal(candidate.replaced.castShadow, true, 'shadows use the compacted row after replacement');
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
