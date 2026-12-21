// R027 trial: instanceLayer trace sites (collect traverse, flushRun colour
// needsUpdate, syncPoolBucket instanceMatrix needsUpdate).
//
// Census (derived live producers, current tree):
// - collectAsteroidInstancePoolLeafResources (instanceLayer.js:1060, traverse
//   :1080-1085): callers renderer.js:13304 (opening warm; roots = _meshes
//   values + preparedOpeningRoots + _rosterPrewarmRoots, gated by pool +
//   openingWarmActive) and renderer.js:18769 (foundry cook group). Cadence:
//   per sector load / cook, never per frame. Per-root subtree: factory root
//   (visualFactory.js:3140-3146) + direct crystal shards 3 clusters x 3-4
//   (:3158, :3202-3203) + optic inclusions under the BODY leaf
//   (opticCellPresentation.js:623-624, depth 2) + LOD children. Existing
//   membership signals: root.userData.asteroidInstanceBody (consumed at
//   :1079), optic-only root.userData.sfOpticDetails
//   (opticCellPresentation.js:48, :627-629), pool.byDetail (:680-686) which
//   is EMPTY at warm time by design (:1050-1058 pre-publish). No single
//   signal covers both producers => STOP-COLD site 1 (see test C). Missing
//   change (outside write set): stamp a root-userData detail list at the
//   visualFactory.js:3202 / opticCellPresentation.js:623 producers.
// - flushRun colour needsUpdate (instanceLayer.js legacy :1645, coalesced
//   after the final flushRun() by R027): caller chain
//   renderer.js:25180 per presented frame -> syncAsteroidInstancePool
//   (:1125) -> syncPoolBucket (:1219 variants, :1223 keyed). flushRun runs
//   only in the non-reclassify releaseDirty compaction (:1626-1674), once
//   per contiguous moved run plus the final flush. Owner path already marks
//   the runDest/runCount dirty span (:1644); the ownerless fallback set
//   needsUpdate per run. Live route always has an owner (coordinator
//   renderer.js:9197 before pool :10282; registered instanceLayer.js:2170),
//   ownerless = coordinator-less scenes (tests/previews). LANDED: coalesce
//   to one bump after the compaction loop (test A; owner path pinned in B).
// - syncPoolBucket instanceMatrix needsUpdate (legacy :1788, gated :1786;
//   +6 lines after the R027 hunk): once
//   per bucket per working sync, ownerless only. Owner path commits spans
//   (:1782) for coordinator partial publication. Range conversion would
//   change full-array uploads to partials and needs span plumbing through
//   every matrix writer (removeSubmittedAsteroidSlot :1452, bridge :759,
//   translateRockBatch :953) => STOP-COLD site 3 (pinned in test D).
//
// Vendor proof (served build: index.html:108-109 maps three ->
// ./vendor/three.module.js; three.module.js:74-75 imports/re-exports
// three.core.js): BufferAttribute needsUpdate setter bumps version
// (three.core.js:16852-16856); addUpdateRange pushes {start,count}
// (:16878-16882). WebGLAttributes.update uploads only when the cached
// version is behind (three.module.js:722-748); a cache miss creates the
// buffer with a full bufferData upload (:510-523 via :718-720) and does
// not clear updateRanges; updateBuffer uploads the whole array when
// updateRanges is empty (:599-602), else sorts/merges ranges (:615-648),
// bufferSubData per range (:650-657) and clears (:659). So N bumps before
// one bind upload byte-identical full-array bytes to 1 bump, in every
// state: first draw (cache miss, full regardless), unchanged (no bump,
// no upload), transition (full array either way), detach (version stays
// ahead; upload deferred to next bind), slot reuse/growth (new mesh and
// attributes at instanceLayer.js:2059/:2080, fresh cache miss),
// device replacement (renderer attributes rebuilt per context; cleared
// cache = cache miss = full). Limits: no GL in node; version counters and
// coordinator pending/published ranges are the seams, device replacement
// exercised via coordinator.handleContextRestored (test B).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

import {
  collectAsteroidInstancePoolLeafResources,
  createAsteroidInstancePool,
  disposeAsteroidInstancePool,
  registerAsteroidBaseLeaf,
  releaseAsteroidInstancesForEntity,
  resolveAsteroidInstanceEntityId,
  syncAsteroidInstancePool,
} from '../src/render/instanceLayer/instanceLayer.js';
import {
  attachRenderEntity,
  beginRenderEntityFrame,
  classifyRenderEntity,
  createRenderEntityFrame,
  endRenderEntityFrame,
} from '../src/render/renderEntityFrame.js';
import { createDynamicBufferCoordinator } from '../src/render/dynamicBufferRanges.js';
import { setRockHitFlash } from '../src/render/forceLanguage/plowRim.js';

function makeRocks(scene, pool, ids) {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const material = new THREE.MeshStandardMaterial();
  return ids.map((id, i) => {
    const entity = { id, alive: true, type: 'asteroid' };
    const root = new THREE.Group();
    root.position.set(i * 4, 0, -i * 3);
    const leaf = new THREE.Mesh(geometry, material);
    leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
    leaf.userData.asteroidInstanceVariant = 0;
    root.userData.asteroidInstanceBody = leaf;
    root.add(leaf);
    scene.add(root);
    assert.equal(registerAsteroidBaseLeaf(pool, entity, root), true);
    setRockHitFlash(root, 0.1 * (i + 1));
    return { entity, root, leaf };
  });
}

function classifyInto(frame, rocks) {
  beginRenderEntityFrame(frame);
  for (const { entity, root } of rocks) {
    attachRenderEntity(frame, entity, root);
    classifyRenderEntity(frame, entity, root);
  }
  return endRenderEntityFrame(frame);
}

const rowOf = (attribute, slot) => Array.from(
  attribute.array.slice(slot * attribute.itemSize, (slot + 1) * attribute.itemSize));
const submittedIds = (pool, mesh) => Array.from(
  { length: mesh.count }, (_, slot) => resolveAsteroidInstanceEntityId(pool, mesh, slot));

test('A: ownerless compaction bumps colour once for many runs, bytes identical (site 2)', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const rocks = makeRocks(scene, pool, [1, 2, 3, 4, 5, 6]);
  const frame = createRenderEntityFrame();
  classifyInto(frame, rocks);
  const warm = syncAsteroidInstancePool(pool, { records: frame.asteroids });
  const bucket = pool.variants[0];
  const mesh = bucket.mesh;
  assert.equal(warm.submitted, 6);
  assert.equal(mesh.count, 6);
  assert.equal(mesh.instanceMatrix.version, 1, 'first sync: one matrix bump on the fresh attribute');
  assert.ok(mesh.instanceColor.version >= 1, 'first sync writes distinct rim colours');
  assert.equal(bucket.dynamicBufferOwner, null, 'coordinator-less scene: ownerless seams under test');

  const m0 = mesh.instanceMatrix.version;
  const c0 = mesh.instanceColor.version;
  const stable = syncAsteroidInstancePool(pool, { records: frame.asteroids, recordsDirty: false });
  assert.equal(stable.matrixUploads, 0);
  assert.equal(mesh.instanceMatrix.version, m0, 'unchanged sync bumps nothing');
  assert.equal(mesh.instanceColor.version, c0, 'unchanged sync bumps no colour');

  const beforeMatrix = [0, 2, 4, 5].map((slot) => rowOf(mesh.instanceMatrix, slot));
  const beforeColor = [0, 2, 4, 5].map((slot) => rowOf(mesh.instanceColor, slot));
  assert.equal(releaseAsteroidInstancesForEntity(pool, 2), true);
  assert.equal(releaseAsteroidInstancesForEntity(pool, 4), true);
  assert.equal(bucket.releaseDirty, true, 'releases arm the non-reclassify compaction');
  const compacted = syncAsteroidInstancePool(pool, { records: frame.asteroids, recordsDirty: false });
  assert.equal(compacted.submitted, 4);
  assert.deepEqual(submittedIds(pool, mesh), [1, 3, 5, 6], 'survivors keep submission order');
  assert.equal(mesh.instanceMatrix.version, m0 + 1, 'matrix: one bump for the compaction');
  assert.equal(mesh.instanceColor.version, c0 + 1,
    'colour: two moved runs (slots 1 and 3 released) coalesce to one bump, not one per run');
  assert.equal(mesh.instanceColor.updateRanges.length, 0, 'ownerless path never publishes ranges');
  for (let i = 0; i < 4; i++) {
    assert.deepEqual(rowOf(mesh.instanceMatrix, i), beforeMatrix[i], `matrix row ${i} travelled intact`);
    assert.deepEqual(rowOf(mesh.instanceColor, i), beforeColor[i], `colour row ${i} travelled intact`);
  }

  // Single-run control: releasing the head is one contiguous run either way.
  const scene2 = new THREE.Scene();
  const pool2 = createAsteroidInstancePool(scene2);
  const rocks2 = makeRocks(scene2, pool2, [11, 12, 13, 14]);
  const frame2 = createRenderEntityFrame();
  classifyInto(frame2, rocks2);
  syncAsteroidInstancePool(pool2, { records: frame2.asteroids });
  const bucket2 = pool2.variants[0];
  const m1 = bucket2.mesh.instanceMatrix.version;
  const c1 = bucket2.mesh.instanceColor.version;
  releaseAsteroidInstancesForEntity(pool2, 11);
  releaseAsteroidInstancesForEntity(pool2, 12);
  syncAsteroidInstancePool(pool2, { records: frame2.asteroids, recordsDirty: false });
  assert.equal(bucket2.mesh.instanceMatrix.version, m1 + 1);
  assert.equal(bucket2.mesh.instanceColor.version, c1 + 1, 'one run: one colour bump');
  assert.deepEqual(submittedIds(pool2, bucket2.mesh), [13, 14]);

  // Slot reuse: a fresh registration appends after the compacted prefix. The
  // variant bucket is bound to the first rocks' shared pair, so reuse it.
  const sharedLeaf = rocks2[2].leaf;
  const extraRoot = new THREE.Group();
  extraRoot.position.set(99, 0, 0);
  const extraLeaf = new THREE.Mesh(sharedLeaf.geometry, sharedLeaf.material);
  extraLeaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
  extraLeaf.userData.asteroidInstanceVariant = 0;
  extraRoot.userData.asteroidInstanceBody = extraLeaf;
  extraRoot.add(extraLeaf);
  scene2.add(extraRoot);
  const extraEntity = { id: 15, alive: true, type: 'asteroid' };
  assert.equal(registerAsteroidBaseLeaf(pool2, extraEntity, extraRoot), true);
  setRockHitFlash(extraRoot, 0.9);
  const extra = [{ entity: extraEntity, root: extraRoot }];
  const frame3 = createRenderEntityFrame();
  classifyInto(frame3, [...rocks2.slice(2), ...extra]);
  syncAsteroidInstancePool(pool2, { records: frame3.asteroids, recordsDirty: false });
  assert.equal(bucket2.mesh.count, 3);
  assert.deepEqual(submittedIds(pool2, bucket2.mesh), [13, 14, 15]);

  disposeAsteroidInstancePool(pool);
  disposeAsteroidInstancePool(pool2);
});

test('B: owner path keeps compaction spans private until publication (site 2 twin)', () => {
  const scene = new THREE.Scene();
  const coordinator = createDynamicBufferCoordinator(scene);
  const camera = new THREE.PerspectiveCamera();
  const pool = createAsteroidInstancePool(scene);
  const rocks = makeRocks(scene, pool, [1, 2, 3, 4, 5, 6]);
  syncAsteroidInstancePool(pool);
  const bucket = pool.variants[0];
  const mesh = bucket.mesh;
  const owner = bucket.dynamicBufferOwner;
  assert.ok(owner, 'coordinator scene registers a dynamic buffer owner');
  const acknowledgeInitial = (attribute) => {
    attribute.onUploadCallback();
    assert.equal(attribute.updateRanges.length, 0);
  };
  let epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
    assert.deepEqual(attribute.updateRanges, [{ start: 0, count: attribute.array.length }],
      'first draw publishes both complete buffers');
    acknowledgeInitial(attribute);
  }
  coordinator.disarm(epoch);
  const m0 = mesh.instanceMatrix.version;
  const c0 = mesh.instanceColor.version;

  releaseAsteroidInstancesForEntity(pool, 2);
  releaseAsteroidInstancesForEntity(pool, 4);
  syncAsteroidInstancePool(pool, { recordsDirty: false });
  assert.equal(mesh.count, 4);
  assert.deepEqual(submittedIds(pool, mesh), [1, 3, 5, 6]);
  assert.equal(mesh.instanceMatrix.version, m0, 'sync itself bumps no matrix version under an owner');
  assert.equal(mesh.instanceColor.version, c0, 'sync itself bumps no colour version under an owner');
  assert.deepEqual(owner.bindings[0].pending.ranges, [{ start: 16, count: 48 }],
    'matrix spans: moved slots 1..3 in components');
  assert.deepEqual(owner.bindings[1].pending.ranges, [{ start: 3, count: 9 }],
    'colour spans: moved slots 1..3 in components');

  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  assert.deepEqual(mesh.instanceMatrix.updateRanges, [{ start: 16, count: 48 }]);
  assert.deepEqual(mesh.instanceColor.updateRanges, [{ start: 3, count: 9 }]);
  assert.equal(mesh.instanceMatrix.version, m0 + 1, 'publication bumps matrix once');
  assert.equal(mesh.instanceColor.version, c0 + 1, 'publication bumps colour once');
  for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
    attribute.clearUpdateRanges();
    attribute.onUploadCallback();
  }
  coordinator.disarm(epoch);

  // Device replacement seam: context restore forces full republication.
  coordinator.handleContextRestored();
  epoch = coordinator.arm();
  scene.onBeforeRender({}, scene, camera, null);
  for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) {
    assert.deepEqual(attribute.updateRanges, [{ start: 0, count: attribute.array.length }],
      'restore republishes the complete buffer');
    attribute.clearUpdateRanges();
    attribute.onUploadCallback();
    assert.equal(attribute.updateRanges.length, 0);
  }
  coordinator.disarm(epoch);

  disposeAsteroidInstancePool(pool);
  coordinator.dispose();
});

test('C: census traverse finds every stamped depth; no membership supersedes it (site 1 STOP)', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const bodyGeo = new THREE.IcosahedronGeometry(1, 1);
  const bodyMat = new THREE.MeshStandardMaterial();
  const shardGeo = new THREE.OctahedronGeometry(0.18, 0);
  const shardMat = new THREE.MeshStandardMaterial();
  const nestedGeo = new THREE.TetrahedronGeometry(0.2);
  const nestedMat = new THREE.MeshStandardMaterial();
  const ghostMat = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.4 });

  // visualFactory shape: body on userData, shards as direct root children,
  // plus a deeper subgroup leaf the producers cannot rule out.
  const rootA = new THREE.Group();
  const bodyA = new THREE.Mesh(bodyGeo, bodyMat);
  bodyA.castShadow = true;
  rootA.userData.asteroidInstanceBody = bodyA;
  rootA.add(bodyA);
  const direct = new THREE.Mesh(shardGeo, shardMat);
  direct.userData.asteroidInstanceDetail = true;
  rootA.add(direct);
  const subgroup = new THREE.Group();
  const nested = new THREE.Mesh(nestedGeo, nestedMat);
  nested.userData.asteroidInstanceDetail = true;
  subgroup.add(nested);
  rootA.add(subgroup);
  const ghost = new THREE.Mesh(shardGeo, ghostMat);
  ghost.userData.asteroidInstanceDetail = true;
  rootA.add(ghost);

  // opticCell shape: inclusions under the body leaf (depth 2), listed on the
  // root — a list roots A does not carry.
  const rootB = new THREE.Group();
  const bodyB = new THREE.Mesh(bodyGeo, bodyMat);
  rootB.userData.asteroidInstanceBody = bodyB;
  rootB.add(bodyB);
  const opticShard = new THREE.Mesh(shardGeo, shardMat);
  opticShard.userData.asteroidInstanceDetail = true;
  bodyB.add(opticShard);
  rootB.userData.sfOpticDetails = [opticShard];

  // Walk census: rootA 6 nodes (root, body, direct, subgroup, nested, ghost),
  // rootB 3 nodes (root, body, opticShard); the traverse visits all 9 even
  // though only 3 unique opaque pairs publish.
  let visits = 0;
  for (const root of [rootA, rootB]) root.traverse(() => { visits++; });
  assert.equal(visits, 9);
  assert.equal(pool.byDetail.size, 0, 'pre-registration census: pool membership is still empty');

  const resources = collectAsteroidInstancePoolLeafResources([rootA, rootB, null]);
  assert.equal(resources.length, 3, 'body + shared shard pair (deduped) + nested pair');
  const keys = resources.map((res) => res.key);
  assert.ok(keys.includes(`${bodyGeo.uuid}|${bodyMat.uuid}`));
  assert.ok(keys.includes(`${shardGeo.uuid}|${shardMat.uuid}`),
    'direct and body-child shards dedupe to one pair');
  assert.ok(keys.includes(`${nestedGeo.uuid}|${nestedMat.uuid}`), 'depth-3 leaf found only by traversal');
  assert.ok(!keys.includes(`${shardGeo.uuid}|${ghostMat.uuid}`), 'transparent leaves stay out');
  assert.equal(resources.find((res) => res.geometry === bodyGeo).castShadow, true);
  assert.deepEqual(collectAsteroidInstancePoolLeafResources([rootA, rootB]).map((res) => res.key), keys,
    'census is deterministic across calls');

  disposeAsteroidInstancePool(pool);
});

test('D: count-only shrink still takes the full matrix bump (site 3 STOP pin)', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const rocks = makeRocks(scene, pool, [1, 2, 3, 4, 5, 6]);
  const frame = createRenderEntityFrame();
  classifyInto(frame, rocks);
  syncAsteroidInstancePool(pool, { records: frame.asteroids });
  const bucket = pool.variants[0];
  const mesh = bucket.mesh;
  const m0 = mesh.instanceMatrix.version;
  const c0 = mesh.instanceColor.version;

  // Releasing the LAST slot moves no rows: no run flushes, matrixDirty stays
  // false, yet mesh.count drops 6 -> 5. The ownerless bump at :1788 still
  // fires (countChanged), uploading the whole array. Skipping it or
  // narrowing it to ranges would change uploaded bytes, so site 3 STOPs.
  releaseAsteroidInstancesForEntity(pool, 6);
  const shrunk = syncAsteroidInstancePool(pool, { records: frame.asteroids, recordsDirty: false });
  assert.equal(shrunk.submitted, 5);
  assert.equal(mesh.count, 5);
  assert.equal(mesh.instanceMatrix.version, m0 + 1, 'count-only change still bumps the matrix once');
  assert.equal(mesh.instanceColor.version, c0, 'no moved run: colour untouched');
  assert.equal(mesh.instanceMatrix.updateRanges.length, 0, 'ownerless path uploads full, never ranges');

  syncAsteroidInstancePool(pool, { records: frame.asteroids, recordsDirty: false });
  assert.equal(mesh.instanceMatrix.version, m0 + 1, 'unchanged sync bumps nothing after the shrink');
  disposeAsteroidInstancePool(pool);
});
