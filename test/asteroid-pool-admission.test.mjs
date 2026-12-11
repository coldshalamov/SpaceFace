import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';

import {
  createAsteroidInstancePool,
  invalidateAsteroidInstanceAdmission,
  registerAsteroidBaseLeaf,
  releaseAsteroidInstancesForEntity,
  resolveAsteroidInstanceEntityId,
  syncAsteroidInstancePool,
} from '../src/render/instanceLayer/instanceLayer.js';

const RENDERER_SOURCE = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');

function settlePoolAdmission(mesh) {
  mesh.userData.pipelinesPending = false;
  mesh.userData.sfAdmittedOnce = true;
}

function makeCommonRock(id, variant, geometry, material) {
  const root = new THREE.Group();
  const leaf = new THREE.Mesh(geometry, material);
  leaf.userData.asteroidInstanceTypeId = 'ast_common_rock';
  leaf.userData.asteroidInstanceVariant = variant;
  root.userData.asteroidInstanceBody = leaf;
  root.add(leaf);
  return { entity: { id, type: 'asteroid' }, root };
}

// The 771 ms bloomScene brick: a new variant InstancedMesh carries a never-linked instanced
// program. Without admission its first live draw links it inside the presented pass.
test('a newly created variant pool mesh is offered to pipeline admission', () => {
  const scene = new THREE.Scene();
  const created = [];
  const pool = createAsteroidInstancePool(scene, {
    onMeshCreated: (mesh) => created.push(mesh),
  });
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();

  const first = makeCommonRock(1, 0, geometry, material);
  assert.equal(registerAsteroidBaseLeaf(pool, first.entity, first.root), true);
  assert.equal(created.length, 1, 'the first leaf for a variant creates and admits one mesh');
  assert.equal(created[0].userData.asteroidInstancePool, true);
  assert.equal(created[0].parent, scene, 'the admitted mesh is the published pool mesh');

  const second = makeCommonRock(2, 0, geometry, material);
  assert.equal(registerAsteroidBaseLeaf(pool, second.entity, second.root), true);
  assert.equal(created.length, 1, 'registering under existing capacity does not re-admit');

  // Growing past capacity publishes a replacement mesh — it must be admitted too, because the
  // old owner is disposed and its instances would otherwise draw unlinked.
  pool.variants[0].capacity = 1;
  const third = makeCommonRock(3, 0, geometry, material);
  assert.equal(registerAsteroidBaseLeaf(pool, third.entity, third.root), true);
  assert.equal(created.length, 2, 'a capacity-grown replacement mesh is admitted as well');

  const quiet = createAsteroidInstancePool(new THREE.Scene());
  const quietLeaf = makeCommonRock(9, 1, geometry, material);
  assert.equal(registerAsteroidBaseLeaf(quiet, quietLeaf.entity, quietLeaf.root), true,
    'pools without the hook still work');
});

// OWNER 2026-09-29 "asteroids on screen blip gone and come back": growing a bucket must not blank
// every rock of that kind while the replacement batch waits behind the admission latch. The
// outgoing batch keeps drawing its last matrices until the replacement's pipelinesPending clears.
test('a grown bucket keeps its outgoing batch drawing until the replacement clears the latch', () => {
  const scene = new THREE.Scene();
  const created = [];
  const pool = createAsteroidInstancePool(scene, {
    // The renderer's latch: a created mesh is hidden (pipelinesPending) until compile+upload settle.
    onMeshCreated: (mesh) => { mesh.userData.pipelinesPending = true; created.push(mesh); },
  });
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();

  const first = makeCommonRock(1, 0, geometry, material);
  scene.add(first.root);
  assert.equal(registerAsteroidBaseLeaf(pool, first.entity, first.root), true);
  const original = created[0];
  settlePoolAdmission(original); // its admission settled
  syncAsteroidInstancePool(pool);
  assert.equal(original.visible, true);
  assert.equal(original.count, 1, 'the first batch draws the first rock');

  // Force a growth: the replacement is created pending, the original must keep drawing.
  pool.variants[0].capacity = 1;
  const second = makeCommonRock(2, 0, geometry, material);
  scene.add(second.root);
  assert.equal(registerAsteroidBaseLeaf(pool, second.entity, second.root), true);
  assert.equal(created.length, 2, 'growth publishes a replacement batch');
  const replacement = created[1];
  assert.notEqual(replacement, original);
  assert.equal(pool.variants[0].mesh, replacement);
  assert.equal(pool.variants[0].retiring && pool.variants[0].retiring.mesh, original,
    'the outgoing batch is retained as the bridge');
  assert.equal(original.parent, scene, 'the outgoing batch is NOT removed from the scene');
  assert.equal(original.visible, true);
  assert.equal(original.count, 1, 'it keeps its last committed instance count');

  syncAsteroidInstancePool(pool);
  assert.equal(original.parent, scene, 'still bridging while the replacement is pending');
  assert.equal(original.count, 1);
  assert.equal(pool.dirty, true, 'a bridging bucket stays off the static fast path');
  assert.ok(replacement.count >= 2, 'the replacement carries both rocks the moment it can draw');

  settlePoolAdmission(replacement); // the latch clears
  syncAsteroidInstancePool(pool);
  assert.equal(pool.variants[0].retiring, null, 'the bridge is released once the replacement is drawable');
  assert.equal(original.parent, null, 'the outgoing batch leaves the scene');
  assert.equal(original.count, 0);
  assert.equal(pool.dirty, false);
  assert.equal(replacement.visible, true);
  assert.equal(replacement.count, 2);

  // Without the latch there is nothing to bridge: growth replaces the batch immediately.
  const plain = createAsteroidInstancePool(new THREE.Scene());
  const a = makeCommonRock(11, 1, geometry, material);
  plain.scene.add(a.root);
  registerAsteroidBaseLeaf(plain, a.entity, a.root);
  syncAsteroidInstancePool(plain);
  const plainOriginal = plain.variants[1].mesh;
  plain.variants[1].capacity = 1;
  const b = makeCommonRock(12, 1, geometry, material);
  plain.scene.add(b.root);
  registerAsteroidBaseLeaf(plain, b.entity, b.root);
  assert.equal(plain.variants[1].retiring, null, 'no latch, no bridge');
  assert.equal(plainOriginal.parent, null, 'the old batch is disposed on the spot as before');
});

// 2026-10-18 asteroid-appear probe: a promoted rock's adoption hid its source leaf at
// registration while the bucket's count still excluded the record — the presents between
// adoption and the next submission pass drew nothing (the poolNotSubmitted promotion blink).
// The handoff must be seamless: direct draw until the SAME sync that submits the instance.
test('an adopted leaf keeps drawing directly until the sync that submits its instance', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();

  const rock = makeCommonRock(21, 0, geometry, material);
  scene.add(rock.root);
  assert.equal(registerAsteroidBaseLeaf(pool, rock.entity, rock.root), true);
  assert.equal(pool.variants[0].mesh.count, 0, 'the bucket has not submitted the record yet');
  assert.equal(rock.root.userData.asteroidInstanceBody.visible, true,
    'the source leaf stays drawable across the adoption frame — no blink window');

  const stats = syncAsteroidInstancePool(pool);
  assert.equal(stats.submitted, 1);
  assert.equal(rock.root.userData.asteroidInstanceBody.visible, false,
    'the submitting sync is the same pass that hides the source leaf');
  assert.equal(pool.variants[0].mesh.count, 1);
});

// A record adopting into a bucket still behind the admission latch must re-kick that
// admission (once per mesh, through the dedicated rekick callback so creation counting
// stays honest) — the rescue-rock cold-bucket blink billed every adoptee the remaining
// ambient FIFO wait.
test('adopting into a still-pending bucket re-kicks its admission once', () => {
  const scene = new THREE.Scene();
  const created = [];
  const rekicks = [];
  const pool = createAsteroidInstancePool(scene, {
    onMeshCreated: (mesh) => { mesh.userData.pipelinesPending = true; created.push(mesh); },
    onMeshRekick: (mesh) => rekicks.push(mesh),
  });
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();

  const first = makeCommonRock(31, 2, geometry, material);
  scene.add(first.root);
  assert.equal(registerAsteroidBaseLeaf(pool, first.entity, first.root), true);
  assert.equal(rekicks.length, 0, 'the creating kick already owns the first admission');

  const second = makeCommonRock(32, 2, geometry, material);
  scene.add(second.root);
  assert.equal(registerAsteroidBaseLeaf(pool, second.entity, second.root), true);
  assert.equal(created.length, 1);
  assert.equal(rekicks.length, 1, 'an adoption into the pending bucket re-kicks it');
  assert.equal(rekicks[0], created[0]);

  const third = makeCommonRock(33, 2, geometry, material);
  scene.add(third.root);
  assert.equal(registerAsteroidBaseLeaf(pool, third.entity, third.root), true);
  assert.equal(rekicks.length, 1, 'the rekick fires once per mesh, not per adoption');

  settlePoolAdmission(created[0]);
  const fourth = makeCommonRock(34, 2, geometry, material);
  scene.add(fourth.root);
  assert.equal(registerAsteroidBaseLeaf(pool, fourth.entity, fourth.root), true);
  assert.equal(rekicks.length, 1, 'a settled bucket admits without another kick');
});

// 2026-10-19 probe: a bucket minted mid-flight sits behind the admission latch while its
// instanced program links — hiding adopted leaves for that window is the first-of-family
// blink (rescue rock, 106 ms). While no retiring batch covers them, the records must draw
// through their source leaves until the same sync that submits the instance hides them.
test('records in a latch-pending bucket draw through their leaves until it clears', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene, {
    onMeshCreated: (mesh) => { mesh.userData.pipelinesPending = true; },
  });
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();

  const rock = makeCommonRock(41, 3, geometry, material);
  scene.add(rock.root);
  assert.equal(registerAsteroidBaseLeaf(pool, rock.entity, rock.root), true);
  const bucket = pool.variants[3];
  const leaf = rock.root.userData.asteroidInstanceBody;
  assert.equal(bucket.mesh.userData.pipelinesPending, true, 'fixture: fresh bucket is latched');

  let stats = syncAsteroidInstancePool(pool);
  assert.equal(stats.submitted, 0, 'a latched batch submits nothing yet');
  assert.equal(bucket.mesh.visible, false, 'the pending batch stays hidden');
  assert.equal(leaf.visible, true, 'the source leaf keeps drawing across the latch window');
  assert.equal(leaf.userData.asteroidInstanceAdopted, true,
    'the record still belongs to the pool — pending draw is a borrow, not a release');

  settlePoolAdmission(bucket.mesh); // the latch clears
  stats = syncAsteroidInstancePool(pool);
  assert.equal(stats.submitted, 1);
  assert.equal(leaf.visible, false, 'the submitting sync hides the leaf — same-pass handoff');
  assert.equal(bucket.mesh.visible, true);
  assert.equal(bucket.mesh.count, 1);
});

test('a latch-cleared batch without accepted admission keeps the source leaf drawing', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene, {
    onMeshCreated: (mesh) => { mesh.userData.pipelinesPending = true; },
  });
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();
  const rock = makeCommonRock(46, 0, geometry, material);
  scene.add(rock.root);
  registerAsteroidBaseLeaf(pool, rock.entity, rock.root);
  const bucket = pool.variants[0];
  const leaf = rock.root.userData.asteroidInstanceBody;

  bucket.mesh.userData.pipelinesPending = false; // admission settled without being accepted
  let stats = syncAsteroidInstancePool(pool);
  assert.equal(stats.submitted, 0, 'an unaccepted batch still submits nothing');
  assert.equal(bucket.mesh.visible, false, 'the unaccepted batch stays hidden');
  assert.equal(leaf.visible, true, 'the source leaf remains the draw bridge');

  bucket.mesh.userData.sfAdmittedOnce = true;
  stats = syncAsteroidInstancePool(pool);
  assert.equal(stats.submitted, 1);
  assert.equal(bucket.mesh.visible, true);
  assert.equal(leaf.visible, false, 'the accepted batch takes over in one pass');
});

test('a still rock hands off its draw in both directions when only admission changes', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene);
  const rock = makeCommonRock(42, 3, new THREE.IcosahedronGeometry(), new THREE.MeshStandardMaterial());
  scene.add(rock.root);
  registerAsteroidBaseLeaf(pool, rock.entity, rock.root);
  const bucket = pool.variants[3];
  const leaf = rock.root.userData.asteroidInstanceBody;
  const options = { recordsDirty: false };
  assert.equal(syncAsteroidInstancePool(pool, options).submitted, 1);
  assert.equal(leaf.visible, false);

  bucket.mesh.userData.pipelinesPending = true;
  assert.equal(invalidateAsteroidInstanceAdmission(pool, bucket.mesh), true);
  assert.equal(syncAsteroidInstancePool(pool, options).submitted, 0);
  assert.equal(bucket.mesh.visible, false);
  assert.equal(leaf.visible, true, 'the admitted direct leaf draws while the instance is withheld');

  settlePoolAdmission(bucket.mesh);
  assert.equal(invalidateAsteroidInstanceAdmission(pool, bucket.mesh), true);
  assert.equal(syncAsteroidInstancePool(pool, options).submitted, 1);
  assert.equal(bucket.mesh.visible, true);
  assert.equal(leaf.visible, false);
});

// Same window, LOD-owned detail leaf: poolLeafVisible is the would-draw proxy — a hidden
// detail must stay hidden while pending, and adoption must keep its flag so the next
// submission pass still reads it (the retired-bucket draw path clears it and must NOT run here).
test('a pending bucket respects detail leaves parked by hlod', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene, {
    onMeshCreated: (mesh) => { mesh.userData.pipelinesPending = true; },
  });
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();
  const detailMaterial = new THREE.MeshStandardMaterial();

  const rock = makeCommonRock(42, 3, geometry, material);
  // A stamped detail child adopts into a keyed bucket — the hlod path's record kind.
  const detailLeaf = new THREE.Mesh(geometry, detailMaterial);
  detailLeaf.userData.asteroidInstanceDetail = true;
  rock.root.add(detailLeaf);
  scene.add(rock.root);
  assert.equal(registerAsteroidBaseLeaf(pool, rock.entity, rock.root), true);
  assert.equal(detailLeaf.userData.asteroidInstanceAdopted, true, 'fixture: detail adopted');
  const keyedBucket = [...pool.keyed.values()].find((b) => b.records.some((r) => r.leaf === detailLeaf));
  assert.ok(keyedBucket && keyedBucket.mesh, 'fixture: detail record landed in a keyed bucket');
  assert.equal(keyedBucket.mesh.userData.pipelinesPending, true);
  detailLeaf.userData.poolLeafVisible = false; // hlod parks it before the sync runs

  syncAsteroidInstancePool(pool);
  assert.equal(detailLeaf.visible, false, 'a hlod-parked detail stays parked through the pending window');
  assert.equal(detailLeaf.userData.asteroidInstanceAdopted, true,
    'adoption survives — hlod keeps writing poolLeafVisible');
  assert.equal(detailLeaf.userData.poolLeafVisible, false, 'the proxy is preserved, not consumed');

  detailLeaf.userData.poolLeafVisible = true; // hlod would draw it now
  syncAsteroidInstancePool(pool);
  assert.equal(detailLeaf.visible, true, 'an un-parked detail draws through the pending window');

  settlePoolAdmission(keyedBucket.mesh);
  syncAsteroidInstancePool(pool);
  assert.equal(detailLeaf.visible, false, 'the submitting sync re-hides detail leaves as usual');
});

// A pending batch WITH a retiring bridge: the outgoing committed batch already covers the
// records — the direct-draw fallback must not double-draw them while the bridge runs.
test('a retiring bridge hides only the leaves that it draws', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene, {
    onMeshCreated: (mesh) => { mesh.userData.pipelinesPending = true; },
  });
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();

  const first = makeCommonRock(43, 4, geometry, material);
  scene.add(first.root);
  registerAsteroidBaseLeaf(pool, first.entity, first.root);
  const original = pool.variants[4].mesh;
  settlePoolAdmission(original);
  syncAsteroidInstancePool(pool);
  const firstLeaf = first.root.userData.asteroidInstanceBody;
  assert.equal(firstLeaf.visible, false);

  // Growth: the replacement stages both rocks, while the original draws only the first.
  pool.variants[4].capacity = 1;
  const second = makeCommonRock(44, 4, geometry, material);
  scene.add(second.root);
  registerAsteroidBaseLeaf(pool, second.entity, second.root);
  const replacement = pool.variants[4].mesh;
  assert.equal(replacement.userData.pipelinesPending, true);
  assert.equal(pool.variants[4].retiring.mesh, original);

  const stats = syncAsteroidInstancePool(pool);
  assert.equal(stats.submitted, 2, 'records still submit into the pending replacement');
  assert.equal(firstLeaf.visible, false, 'the bridged record keeps its leaf hidden — no double draw');
  const secondLeaf = second.root.userData.asteroidInstanceBody;
  assert.equal(original.count, 1, 'the bridge has only the rock drawn before growth');
  assert.equal(resolveAsteroidInstanceEntityId(pool, original, 0), first.entity.id);
  assert.equal(resolveAsteroidInstanceEntityId(pool, original, 1), null);
  assert.equal(secondLeaf.visible, true, 'a new rock draws through its own leaf while the batch is pending');

  // A second growth can land while the first replacement is still waiting.
  pool.variants[4].capacity = 2;
  const third = makeCommonRock(45, 4, geometry, material);
  scene.add(third.root);
  registerAsteroidBaseLeaf(pool, third.entity, third.root);
  const finalBatch = pool.variants[4].mesh;
  assert.equal(replacement.parent, null, 'the never-drawn replacement retires');
  assert.equal(pool.variants[4].retiring.mesh, original, 'the actual drawing bridge survives');
  syncAsteroidInstancePool(pool);
  assert.equal(firstLeaf.visible, false);
  assert.equal(secondLeaf.visible, true);
  assert.equal(third.root.userData.asteroidInstanceBody.visible, true);

  settlePoolAdmission(finalBatch);
  assert.equal(syncAsteroidInstancePool(pool).submitted, 3);
  assert.equal(original.parent, null);
  assert.equal(firstLeaf.visible, false);
  assert.equal(secondLeaf.visible, false, 'the ready replacement now owns its draw');
  assert.equal(third.root.userData.asteroidInstanceBody.visible, false);
});

test('a released rock leaves the drawing bridge before its id is registered again', () => {
  const scene = new THREE.Scene();
  const pool = createAsteroidInstancePool(scene, {
    onMeshCreated: (mesh) => { mesh.userData.pipelinesPending = true; },
  });
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const material = new THREE.MeshStandardMaterial();
  const addRock = (id, x) => {
    const rock = makeCommonRock(id, 4, geometry, material);
    rock.root.position.x = x;
    scene.add(rock.root);
    registerAsteroidBaseLeaf(pool, rock.entity, rock.root);
    return rock;
  };
  const oldRock = addRock(50, 1);
  addRock(51, 2);
  const bucket = pool.variants[4];
  const bridge = bucket.mesh;
  settlePoolAdmission(bridge);
  syncAsteroidInstancePool(pool);
  bucket.capacity = 2;
  addRock(52, 3);
  assert.equal(bucket.retiring.mesh, bridge);

  releaseAsteroidInstancesForEntity(pool, oldRock.entity.id, oldRock.root);
  oldRock.root.removeFromParent();
  const revived = addRock(50, 4);
  syncAsteroidInstancePool(pool);
  assert.equal(bridge.count, 1, 'the old matrix cannot draw over the new source leaf');
  assert.equal(resolveAsteroidInstanceEntityId(pool, bridge, 0), 51);
  assert.equal(bridge.instanceMatrix.array[12], 2);
  assert.equal(revived.root.userData.asteroidInstanceBody.visible, true);
});

test('the renderer routes created pool meshes through the admission latch', () => {
  const poolStart = RENDERER_SOURCE.indexOf('createAsteroidInstancePool(scene, {');
  assert.ok(poolStart >= 0, 'the renderer must pass an admission hook to the pool');
  const block = RENDERER_SOURCE.slice(poolStart, poolStart + 1400);
  // The hook must route every minted bucket through admitSubjectPipelines, and in playable
  // flight it must pass urgent — a bucket cannot self-classify onto the deadline glass (no
  // entity id to climb to), so ambient priority billed promoted rocks ~1 s of invisibility
  // while the FIFO drained (2026-10-18 asteroid-appear probe: programUnready 977–1338 ms).
  assert.match(block, /onMeshCreated:\s*\(mesh\)\s*=>\s*\{[^}]*?void admitSubjectPipelines\(mesh\s*,\s*\{[^}]*?debugBy:\s*'on-mesh-created'[^}]*?urgent:/,
    'created pool meshes must compile+upload behind the pending latch, urgently in flight');
});
