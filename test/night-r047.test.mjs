// R047 (NIGHT-2) — visualOverrides packaged-prop census outcomes, driven through the
// live producer: factory.build -> requestAuthoredUpgrade with an injected
// loadAuthoredPart (the seam test/cargo-packaged-family-markings.test.mjs uses).
//
// Trace census (per successful generic-cargo admission, packaged subtree of
// 1 group + 8 meshes = 9 nodes, identical input):
//   before: preserveGenericCargoFamily traverse + claim-source find traverse +
//           claim rebind traverse = 3 traverse calls, 27 callback visits;
//           material-array maps: paint map + rebind map (unchanged by the fusion).
//   after:  prepareGenericCargoMaterials collects meshes on ONE traverse and
//           rebinds from the collected list = 1 call, 9 visits, same maps.
// The fit walk (fitPackagedGroupSteps) and hideProceduralPropDrawables keep no
// existing dirty range/membership to consume — first bounds measurement and a
// mutation-window visibility sweep — so they are STOP-COLD (see packet report).
//
// Async census: the start continuation's paced legs checked only root.parent
// (orphan), never the superseded epoch, and the geometry-refill catch wrote
// 'unavailable' unconditionally. A superseded run now abandons at the load
// resolve, at each paced yield, after the freeze yield, and after pipeline
// prep — disposing only its own detached group, writing no verdict. Trials
// below settle the superseded run A after B has already authored:
// resolve-late, reject-late, detach-at-transfer, and re-entry join.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createVisualFactory } from '../src/render/visualFactory.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { markAuthoredBoundaryForReadmission } from '../src/render/partsLibrary.js';
import { commodityPresentationFor } from '../src/data/commodities.js';
import { getLoadSession, stageLoadSession } from '../src/core/loadSession.js';
import {
  createPackageDetachManifest, detachPackageGeometry, resetPackageDetachManifestsForTests,
} from '../src/render/packageCpuDetach.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { clearFoundryTapPreparation } from '../src/render/foundryTapPreparation.js';
import { openingPreparedLeafKey } from '../src/render/runtime/openingAdmissionPlanning.js';
import { stampGeometryGpuResident } from '../src/render/residencyManager.js';

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

function stdMaterial(name, init = {}) {
  const material = new THREE.MeshStandardMaterial(init);
  material.name = name;
  return material;
}

// One shared fake package record, as the live package cache shares one record
// across pods: accent/cyan sources are the same objects for every root.
function recordFor(tag) {
  const accent = stdMaterial('Material_Accent', { color: 0x808080 });
  const cyan = stdMaterial('Material_Emissive_Cyan', { color: 0x111111, emissive: 0x00ffff, emissiveIntensity: 2 });
  const other = stdMaterial('Material_Other', { color: 0x334455 });
  const box = (w = 1) => new THREE.BoxGeometry(w, w, w);
  const at = (x) => new THREE.Matrix4().makeTranslation(x, 0, 0);
  const prim = (geometry, material, x) => ({ geometry, material, matrix: at(x), name: `${tag}_prim` });
  const record = {
    assetId: `night-r047-${tag}`,
    primitives: [
      prim(box(1.2), accent, -1.5),
      prim(box(0.5), cyan, -0.5),
      prim(box(0.5), cyan, 0.5),
      prim(box(0.8), [accent, cyan], 1.5),
      prim(box(0.9), other, 2.5),
      prim(box(0.9), other, 3.5),
      prim(box(1.1), accent, -2.5),
      prim(box(0.7), [cyan, other], 4.5),
    ],
  };
  return { record, accent, cyan, other };
}

function cargoEntity(id, claim = false) {
  return {
    id, type: 'payload', alive: true, radius: 4, pos: { x: 0, z: 0 }, rot: 0,
    data: {
      kind: 'cargo', payloadType: 'jettisoned_cargo', commodityId: 'cmdty_food',
      ...(claim ? { playerJettisonOrigin: { version: 1, ownerId: 1 }, pickupEmbargoUntil: 10 } : {}),
    },
  };
}

function factory() {
  return installVisualOverrides(createVisualFactory(), { releaseMode: true });
}

function allMaterials(group) {
  const out = [];
  group.traverse((o) => {
    if (!o.isMesh) return;
    if (Array.isArray(o.material)) out.push(...o.material); else out.push(o.material);
  });
  return out;
}

const okPipeline = async () => ({ skipped: false });

test('generic cargo material prep is one packaged traverse with identical assignments', async () => {
  const scene = new THREE.Scene();
  const { record, accent, cyan } = recordFor('shared');
  const f = factory();
  const claimRoot = f.build(cargoEntity(47_01, true));
  const plainRoot = f.build(cargoEntity(47_02, false));
  scene.add(claimRoot, plainRoot);
  assert.ok(claimRoot.userData.jettisonClaimLamp, 'claim entity carries the previous lamp into admission');
  assert.equal(plainRoot.userData.jettisonClaimLamp, undefined);

  // Count only traverses launched by the material-prep owner on the packaged
  // body (policy walks, batch/freeze manual stacks and dispose walks excluded
  // by the stack tag). Before: 3 calls/run, 27 visits/run. After: 1 and 9.
  const proto = THREE.Object3D.prototype;
  const original = proto.traverse;
  let prepCalls = 0, prepVisits = 0;
  proto.traverse = function (cb) {
    const ours = this.userData?.scenarioPackagedBody === true
      && String(new Error().stack).includes('prepareGenericCargoMaterials');
    if (ours) prepCalls += 1;
    return original.call(this, (o) => { if (ours) prepVisits += 1; cb(o); });
  };
  try {
    const load = async () => record;
    assert.equal(await claimRoot.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: load, prepareAuthoredPipelines: okPipeline,
    }), true);
    assert.equal(await plainRoot.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: load, prepareAuthoredPipelines: okPipeline,
    }), true);
  } finally {
    proto.traverse = original;
  }
  assert.equal(prepCalls, 2, 'one material-prep traverse per admission (was three: paint, find, rebind)');
  assert.equal(prepVisits, 18, '9 nodes visited once per run (was 27)');

  const claimBody = claimRoot.getObjectByName('payload_PackagedBody');
  const plainBody = plainRoot.getObjectByName('payload_PackagedBody');
  assert.ok(claimBody && plainBody);
  assert.equal(claimRoot.userData.authoredAssetState, 'authored');
  assert.equal(plainRoot.userData.authoredAssetState, 'authored');

  const claimMats = allMaterials(claimBody), plainMats = allMaterials(plainBody);
  const foodHex = commodityPresentationFor('cmdty_food').color.slice(1);
  // Family paint: every accent seat (single or array element) is the shared
  // family variant; the shared source is never repainted.
  for (const m of [...claimMats, ...plainMats]) {
    if (m === accent) assert.fail('source accent material must be replaced by the family variant');
  }
  const claimAccents = claimMats.filter((m) => m?.name === 'Material_Accent');
  const plainAccents = plainMats.filter((m) => m?.name === 'Material_Accent');
  assert.ok(claimAccents.length >= 2 && plainAccents.length >= 2, 'array seats keep their accent elements');
  assert.equal(claimAccents[0], plainAccents[0], 'same family shares one accent variant across pods');
  assert.equal(claimAccents[0].color.getHexString(), foodHex);
  assert.equal(accent.color.getHexString(), '808080', 'shared package accent is never recolored');

  // Claim lamp: rebound everywhere — private clone on the claim pod, the one
  // shared signal (intensity 0.12) on the plain pod, source cyan nowhere.
  assert.ok(!claimMats.includes(cyan) && !plainMats.includes(cyan), 'source cyan is rebound on every seat');
  const claimCyan = claimMats.find((m) => m?.name === 'Material_Emissive_Cyan');
  const plainCyan = plainMats.find((m) => m?.name === 'Material_Emissive_Cyan');
  assert.ok(claimCyan && plainCyan);
  assert.notEqual(claimCyan, plainCyan, 'claim lamp stays private per pod');
  assert.equal(plainCyan.emissiveIntensity, 0.12);
  assert.equal(claimRoot.userData.jettisonClaimLamp.material, claimCyan,
    'the republished claim record targets the visible authored lamp');
  scene.remove(claimRoot, plainRoot);
});

test('superseded run A resolving late never steals B\'s mounted body', async () => {
  const scene = new THREE.Scene();
  const recA = recordFor('a'), recB = recordFor('b');
  const root = factory().build(cargoEntity(47_11));
  scene.add(root);
  let pipelineCalls = 0;
  const pipeline = async () => { pipelineCalls += 1; return { skipped: false }; };

  const lateA = deferred();
  const pA = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: () => lateA.promise, prepareAuthoredPipelines: pipeline,
  });
  // The live supersede producer: owner-inactive readmission, then B's request.
  markAuthoredBoundaryForReadmission(root, 'night-r047-supersede');
  const pB = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => recB.record, prepareAuthoredPipelines: pipeline,
  });
  assert.equal(await pB, true);
  assert.equal(root.userData.authoredAssetState, 'authored');
  const hullB = root.userData.hull;
  assert.ok(hullB && hullB.parent === root, 'B mounted its packaged body');
  assert.equal(pipelineCalls, 1, 'only B reached pipeline prep');

  lateA.resolve(recA.record);
  assert.equal(await pA, false, 'superseded A settles false without mounting');
  assert.equal(root.userData.authoredAssetState, 'authored', 'A wrote no verdict over B');
  assert.equal(root.userData.hull, hullB, 'B\'s body is still the published hull');
  assert.equal(hullB.parent, root);
  assert.equal(root.userData.authoredUpgradePromise, pB, 'A\'s settle did not clear B\'s in-flight record');
  assert.equal(pipelineCalls, 1, 'A released the late record unclaimed — no legs, no pipeline prep');
  assert.ok(!allMaterials(hullB).includes(recA.accent), 'A\'s package never entered the live body');

  // Re-entry after settle joins the authored run instead of re-admitting.
  const again = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => { throw new Error('must not load again'); },
    prepareAuthoredPipelines: pipeline,
  });
  assert.equal(again, pB);
  scene.remove(root);
});

// Detached twin of the test above: same park/supersede/mount-B setup, but the
// root is removed from the scene after B mounts and before A's late load
// resolves with a record. Real code returns false at the load-resolve stale
// guard (1590) — no group is built, no verdict written. Mutant (1590 deleted)
// falls into the !root.parent branch (1591); the inner gate (1592) requires
// !record, so with a record present it does not fire, and 1593 writes
// 'orphaned-before-swap' over B. The attached twin cannot kill that mutant:
// with the root attached 1591 is false, the mutant builds its group, and the
// refill gate (1660) disposes it and returns with B's verdict intact —
// identical observables. Neither path builds a group at this leg before the
// verdict write, so the verdict is the killing observable here; the body
// count proves nothing was grafted beside B.
test('superseded run A resolving late after detach never overwrites B\'s authored verdict', async () => {
  const scene = new THREE.Scene();
  const recA = recordFor('a'), recB = recordFor('b');
  const root = factory().build(cargoEntity(47_24));
  scene.add(root);
  let pipelineCalls = 0;
  const pipeline = async () => { pipelineCalls += 1; return { skipped: false }; };

  const lateA = deferred();
  const pA = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: () => lateA.promise, prepareAuthoredPipelines: pipeline,
  });
  // The live supersede producer: owner-inactive readmission, then B's request.
  markAuthoredBoundaryForReadmission(root, 'night-r047-supersede-detached-load');
  const pB = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => recB.record, prepareAuthoredPipelines: pipeline,
  });
  assert.equal(await pB, true);
  assert.equal(root.userData.authoredAssetState, 'authored');
  const hullB = root.userData.hull;
  assert.ok(hullB && hullB.parent === root, 'B mounted its packaged body');
  assert.equal(pipelineCalls, 1, 'only B reached pipeline prep');
  assert.equal(packagedBodyCount(root), 1, 'only B\'s packaged body exists before A settles');

  // Detach after B mounts, before A's late load resolves: the interleaving
  // the attached twin cannot reach.
  scene.remove(root);
  assert.equal(root.parent, null, 'root detached before A\'s late resolve');

  lateA.resolve(recA.record);
  assert.equal(await pA, false, 'superseded A settles false without mounting');
  assert.equal(root.userData.authoredAssetState, 'authored',
    'A wrote no orphaned-before-swap verdict over B (delete-1590 mutant writes it here)');
  assert.equal(root.userData.authoredVisualRoot, recB.record.assetId);
  assert.equal(root.userData.hull, hullB, 'B\'s body is still the published hull');
  assert.equal(hullB.parent, root);
  assert.equal(root.parent, null, 'root stayed detached through A\'s settle');
  assert.equal(root.userData.authoredUpgradePromise, pB, 'A\'s settle did not clear B\'s in-flight record');
  assert.equal(pipelineCalls, 1, 'A released the late record unclaimed — no legs, no pipeline prep');
  assert.ok(!allMaterials(hullB).includes(recA.accent), 'A\'s package never entered the live body');
  assert.equal(packagedBodyCount(root), 1, 'only B\'s packaged body exists (A built none to graft)');
});

test('superseded run A rejecting late never steals B\'s mounted body', async () => {
  const scene = new THREE.Scene();
  const recB = recordFor('b');
  const root = factory().build(cargoEntity(47_12));
  scene.add(root);
  let pipelineCalls = 0;
  const pipeline = async () => { pipelineCalls += 1; return { skipped: false }; };

  const lateA = deferred();
  const pA = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: () => lateA.promise, prepareAuthoredPipelines: pipeline,
  });
  markAuthoredBoundaryForReadmission(root, 'night-r047-supersede');
  const pB = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => recB.record, prepareAuthoredPipelines: pipeline,
  });
  assert.equal(await pB, true);
  const hullB = root.userData.hull;

  lateA.reject(new Error('night-r047 late A failure'));
  assert.equal(await pA, false, 'A\'s old failure settles false (stale verdict gate)');
  assert.equal(root.userData.authoredAssetState, 'authored', 'old failure never marks the live run unavailable');
  assert.equal(root.userData.hull, hullB);
  assert.equal(hullB.parent, root);
  assert.equal(root.userData.authoredUpgradePromise, pB);
  assert.equal(pipelineCalls, 1);
  scene.remove(root);
});

test('detach while pipeline prep is in flight aborts at transfer without mounting', async () => {
  const scene = new THREE.Scene();
  const rec = recordFor('detach');
  const root = factory().build(cargoEntity(47_13));
  scene.add(root);
  const gate = deferred();
  let signalPipeline;
  const pipelineEntered = new Promise((res) => { signalPipeline = res; });
  const p = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => rec.record,
    prepareAuthoredPipelines: () => { signalPipeline(); return gate.promise; },
  });
  await pipelineEntered;
  scene.remove(root);
  gate.resolve({ skipped: false });
  assert.equal(await p, false);
  assert.equal(root.userData.authoredAssetState, 'orphaned-before-swap');
  assert.equal(root.userData.hull, undefined, 'nothing published after the detach');
  assert.equal(root.getObjectByName('payload_PackagedBody'), undefined,
    'the detached packaged group was disposed, not grafted');
});

test('re-entry while loading joins the one in-flight admission', async () => {
  const scene = new THREE.Scene();
  const rec = recordFor('join');
  const root = factory().build(cargoEntity(47_14));
  scene.add(root);
  const gate = deferred();
  let loadCalls = 0;
  const load = () => { loadCalls += 1; return gate.promise; };
  const p1 = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: load, prepareAuthoredPipelines: okPipeline,
  });
  const p2 = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: load, prepareAuthoredPipelines: okPipeline,
  });
  assert.equal(p1, p2, 'second request joins the in-flight promise');
  assert.equal(loadCalls, 1, 'one load for the shared request');
  gate.resolve(rec.record);
  assert.equal(await p1, true);
  assert.equal(root.userData.authoredAssetState, 'authored');
  scene.remove(root);
});

function packagedBodyCount(group) {
  let count = 0;
  group.traverse((o) => { if (o.userData?.scenarioPackagedBody) count += 1; });
  return count;
}

// Reviewer trigger (fix: stale gate inside scenarioCommitOrphaned): run A is
// parked at a paced yield inside the live start/driveLeg producer, run B
// supersedes and mounts, the root detaches, then A resumes. A's orphan check
// must return abandon-true without writing 'orphaned-before-swap' over B.
test('superseded run A parked at a paced yield never rewrites B\'s verdict when detached', async () => {
  const scene = new THREE.Scene();
  const recA = recordFor('a'), recB = recordFor('b');
  const root = factory().build(cargoEntity(47_15));
  scene.add(root);
  let pipelineCalls = 0;
  const pipeline = async () => { pipelineCalls += 1; return { skipped: false }; };

  // Park run A at its first yieldToBrowser (the scheduler.yield seam that
  // function prefers); once parked, disarm so B's yields resolve at once.
  const yieldGate = deferred();
  let parkArmed = true;
  let signalParked;
  const parked = new Promise((res) => { signalParked = res; });
  const stubYield = () => {
    if (!parkArmed) return Promise.resolve();
    signalParked();
    return yieldGate.promise;
  };
  const previousScheduler = globalThis.scheduler;
  globalThis.scheduler = { yield: stubYield };
  assert.equal(globalThis.scheduler?.yield, stubYield, 'scheduler.yield seam installed');
  try {
    const pA = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recA.record, prepareAuthoredPipelines: pipeline,
    });
    await parked;
    parkArmed = false;
    markAuthoredBoundaryForReadmission(root, 'night-r047-supersede-at-yield');
    const pB = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recB.record, prepareAuthoredPipelines: pipeline,
    });
    assert.equal(await pB, true);
    assert.equal(root.userData.authoredAssetState, 'authored');
    const hullB = root.userData.hull;
    assert.ok(hullB && hullB.parent === root, 'B mounted its packaged body');

    scene.remove(root);
    yieldGate.resolve();
    assert.equal(await pA, false, 'superseded A abandons at the released yield');
    assert.equal(root.userData.authoredAssetState, 'authored',
      'A wrote no orphaned-before-swap verdict over B');
    assert.equal(root.userData.hull, hullB);
    assert.equal(root.userData.authoredUpgradePromise, pB);
    assert.equal(pipelineCalls, 1, 'A never reached pipeline prep');
    assert.equal(packagedBodyCount(root), 1, 'only B\'s packaged body exists');

    // Kept-boundary reuse: re-attach and re-request joins B, mounts nothing new.
    scene.add(root);
    const again = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => { throw new Error('must not load again'); },
      prepareAuthoredPipelines: pipeline,
    });
    assert.equal(again, pB);
    assert.equal(root.userData.hull, hullB);
    assert.equal(packagedBodyCount(root), 1, 'no second packaged body beside B\'s');
  } finally {
    yieldGate.resolve();
    globalThis.scheduler = previousScheduler;
    scene.remove(root);
  }
});

// Fix: stale check as the first statement of the legs try, after the geometry
// lease lands. Run A parks inside preparePackageGeometryForBinding's refill
// (a real detached package geometry behind a gated redecode), B supersedes
// and mounts, the root detaches, the refill resolves — A must abandon before
// any leg instantiates its primitives, writing no verdict, lease released.
//
// Delete-1660 mutant trace (why the fixture is batch-proof): with both
// primitives on the shared accent material, the cargo paint rewrote both to
// the one family variant, so the batch leg merged the pair (clones merged,
// sources removed, {disposeSourceGeometry:false} — plainGeo never disposed)
// and its post-merge yield let driveLeg abandon via scenarioCommitOrphaned
// with plainDisposes still 0: the old killing observable was erased. Here
// the second primitive carries Material_Other, which the paint never touches,
// so after repainting the batch groups are singletons and nothing merges.
// Mutant path is then fully atomic until the pre-freeze check: instantiate
// 2 primitives (< stride 128, no yield), fit 3 nodes (< 1024/2048 strides),
// batch collect (< 512) with no merge yield (batching:233 unreachable), so
// abandonment lands at the 1697 scenarioCommitOrphaned check with both
// source meshes still in A's group — disposing that group fires plainGeo.
// Two killing observables: the captured-group census (timing-independent —
// only B's group ever receives a child; the mutant's A group receives its
// two source meshes) and plainDisposes == 0 after polling the paced drain.
// Real code: 1660 fires on the still-empty group.
test('superseded during geometry refill abandons before any leg instantiates', async () => {
  resetPackageDetachManifestsForTests();
  const scene = new THREE.Scene();
  const recB = recordFor('b');
  const root = factory().build(cargoEntity(47_16));
  scene.add(root);
  let pipelineCalls = 0;
  const pipeline = async () => { pipelineCalls += 1; return { skipped: false }; };

  const detachedGeo = new THREE.BoxGeometry(1, 1, 1);
  const plainGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  let plainDisposes = 0;
  plainGeo.addEventListener('dispose', () => { plainDisposes += 1; });
  const accent = stdMaterial('Material_Accent', { color: 0x808080 });
  // Batch-proof seat: cargo paint rewrites only Material_Accent (to the one
  // shared family variant), so these two primitives keep distinct material
  // objects through the legs and the batch leg can never merge them.
  const other = stdMaterial('Material_Other', { color: 0x334455 });
  const gate = deferred();
  let decodes = 0;
  createPackageDetachManifest(
    { contentHash: 'night-r047-geoprep', assetId: 'night-r047-geoprep', resources: [detachedGeo] },
    {
      redecode: async () => {
        decodes += 1;
        await gate.promise;
        return { resources: [new THREE.BoxGeometry(1, 1, 1)] };
      },
      collectResources: (value) => value.resources,
    },
  );
  assert.equal(detachPackageGeometry(detachedGeo), true);
  const recA = {
    assetId: 'night-r047-a-geo',
    primitives: [
      { geometry: detachedGeo, material: accent, matrix: new THREE.Matrix4().makeTranslation(-1, 0, 0), name: 'geo_prim' },
      { geometry: plainGeo, material: other, matrix: new THREE.Matrix4().makeTranslation(1, 0, 0), name: 'plain_prim' },
    ],
  };
  // Captured-group census: record every packaged group that ever receives a
  // child. Real code never instantiates A, so only B's group is recorded;
  // the delete-1660 mutant adds A's two source meshes to A's group.
  const capturedGroups = [];
  const objectAdd = THREE.Object3D.prototype.add;
  THREE.Object3D.prototype.add = function (...args) {
    if (this.userData?.scenarioPackagedBody && !capturedGroups.includes(this)) capturedGroups.push(this);
    return objectAdd.apply(this, args);
  };
  try {
    const pA = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recA, prepareAuthoredPipelines: pipeline,
    });
    for (let i = 0; i < 200 && decodes === 0; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(decodes, 1, 'A parked inside the geometry refill');
    markAuthoredBoundaryForReadmission(root, 'night-r047-supersede-at-refill');
    const pB = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recB.record, prepareAuthoredPipelines: pipeline,
    });
    assert.equal(await pB, true);
    const hullB = root.userData.hull;
    assert.ok(hullB && hullB.parent === root, 'B mounted its packaged body');

    scene.remove(root);
    gate.resolve();
    assert.equal(await pA, false, 'superseded A abandons after the refill lands');
    assert.equal(root.userData.authoredAssetState, 'authored', 'A stamped no verdict over B');
    assert.equal(root.userData.authoredVisualRoot, recB.record.assetId);
    assert.equal(root.userData.hull, hullB);
    assert.equal(pipelineCalls, 1, 'A abandoned before legs and pipeline prep');
    assert.equal(packagedBodyCount(root), 1, 'only B\'s packaged body exists');
    // Lease released exactly once (finally): the refilled geometry detaches
    // again only when its CPU reader count is back to zero.
    assert.equal(detachPackageGeometry(detachedGeo), true, 'geometry CPU lease was released');
    // Killing observable 1 (synchronous, teardown-timing independent): no
    // stray packaged group holds A's source geometries, and no packaged
    // group besides B's ever received a child. The delete-1660 mutant
    // instantiates both primitives into A's group — batch-proof materials
    // keep those source meshes intact there — so the scan fires on the
    // sources themselves and the census fires on the group.
    for (const stray of capturedGroups.filter((group) => group !== hullB)) {
      let sawSource = false;
      stray.traverse((object) => {
        if (object.isMesh && (object.geometry === plainGeo || object.geometry === detachedGeo)) sawSource = true;
      });
      assert.equal(sawSource, false, 'no stray packaged group holds A\'s source meshes');
    }
    assert.equal(capturedGroups.length, 1,
      'only B\'s packaged group ever received children — A\'s group stayed empty (delete-1660 mutant instantiates A\'s primitives into it)');
    assert.equal(capturedGroups[0], hullB, 'the one captured packaged group is B\'s mounted hull');
    // Killing observable 2: no leg chunk ever instantiated A's primitives, so
    // the paced teardown of A's (empty) group must never dispose plainGeo.
    // Poll the drain: the mutant abandons at the pre-freeze check with the
    // sources still in its group, and disposing that group fires the event.
    for (let i = 0; i < 50 && plainDisposes === 0; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.equal(plainDisposes, 0, 'A\'s primitives were never instantiated');
  } finally {
    gate.resolve();
    THREE.Object3D.prototype.add = objectAdd;
    resetPackageDetachManifestsForTests();
    scene.remove(root);
  }
});

// Fix: stale check immediately after the publication-wait await, before the
// orphan branch. Run A parks at the opening-graph publication gate (fake
// runtime state through the getAuthoredRuntimeState request seam, the
// startup-contact-runway fixture shape), B supersedes and mounts ungated,
// the root detaches, the gate releases — A must abandon without writing
// 'orphaned-before-swap' over B. The epoch guard at the mount tail remains
// the final word for the attached case.
test('superseded run A parked at publication wait writes no orphan verdict when detached', async () => {
  const scene = new THREE.Scene();
  const recA = recordFor('a'), recB = recordFor('b');
  const entity = cargoEntity(47_17);
  entity.pos = { x: 9000, z: 9000 };
  const root = factory().build(entity);
  scene.add(root);
  let pipelineCalls = 0;
  const pipeline = async () => { pipelineCalls += 1; return { skipped: false }; };

  let resolveGate;
  const gatePromise = new Promise((res) => { resolveGate = res; });
  const parkedAtGate = deferred();
  const renderA = stageLoadSession({
    'holds.graphPublicationFrozen': true,
    'holds.waitForGraphPublicationRelease': () => { parkedAtGate.resolve(); return gatePromise; },
    'paint.firstPlayableFrameAt': 1000,
  });
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 } };
  const stateA = {
    mode: 'flight', playerId: 1,
    entities: new Map([[1, player], [entity.id, entity]]),
    entityList: [player, entity],
    camera: { zoom: 144 },
    render: renderA,
    world: { currentSectorId: 'sector_helios_prime' },
  };
  const stateB = { ...stateA, render: stageLoadSession({}) };
  try {
    const pA = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recA.record,
      prepareAuthoredPipelines: pipeline,
      getAuthoredRuntimeState: () => stateA,
    });
    await Promise.race([
      parkedAtGate.promise,
      pA.then(() => assert.fail('admission settled before reaching the publication wait')),
    ]);
    markAuthoredBoundaryForReadmission(root, 'night-r047-supersede-at-publication');
    const pB = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recB.record,
      prepareAuthoredPipelines: pipeline,
      getAuthoredRuntimeState: () => stateB,
    });
    assert.equal(await pB, true);
    assert.equal(root.userData.authoredAssetState, 'authored');
    const hullB = root.userData.hull;
    assert.ok(hullB && hullB.parent === root, 'B mounted its packaged body');
    assert.equal(pipelineCalls, 2, 'A reached pipeline prep before parking; B is the second');

    scene.remove(root);
    getLoadSession(renderA).holds.graphPublicationFrozen = false;
    resolveGate();
    assert.equal(await pA, false, 'superseded A abandons after the publication wait');
    assert.equal(root.userData.authoredAssetState, 'authored',
      'A wrote no orphaned-before-swap verdict over B');
    assert.equal(root.userData.hull, hullB);
    assert.equal(packagedBodyCount(root), 1, 'only B\'s packaged body exists');
  } finally {
    getLoadSession(renderA).holds.graphPublicationFrozen = false;
    resolveGate();
    scene.remove(root);
  }
});

// --- R047 surviving-mutant repairs --------------------------------------
// Five stale guards the reviewer proved dead against the tests above:
// 1650 (geometry-lease catch), 1670 (empty-record branch), 1750
// (pipeline-prep catch), 1773 (pipeline success) and 1712 (post-freeze
// yield). Each test parks run A at its leg, supersedes with B (readmission
// mark + fresh epoch mint + mount; root detached where the leg requires
// it), settles A late, and asserts B's verdict/hull survive, A wrote no
// verdict, and A's own group geometries were disposed exactly once where
// that is observable.

// Capture the packaged groups a run creates (first add into a body), for
// legs where the pipeline stub never sees A's group.
function capturePackagedGroups() {
  const groups = [];
  const proto = THREE.Object3D.prototype;
  const original = proto.add;
  proto.add = function (...args) {
    if (this.userData?.scenarioPackagedBody && !groups.includes(this)) groups.push(this);
    return original.apply(this, args);
  };
  return { groups, restore: () => { proto.add = original; } };
}

// Dispose-event count per distinct geometry in a captured group. Pipeline
// specimen meshes are prep scaffolding the prep cleanup removes itself, not
// body meshes the detached-group dispose owns — excluded by name.
function trackPackagedGeoDisposes(group) {
  const geos = new Set();
  group?.traverse((o) => {
    if (o.isMesh && o.geometry && !String(o.name).startsWith('SF_ProgramSpecimen')) geos.add(o.geometry);
  });
  const counts = new Map([...geos].map((g) => [g, 0]));
  for (const g of geos) g.addEventListener('dispose', () => counts.set(g, counts.get(g) + 1));
  return counts;
}

// Detached-group disposal rides the paced teardown queue, so poll until
// every tracked geometry has been disposed once.
async function flushPackagedGeoDisposes(counts) {
  for (let i = 0; i < 300; i += 1) {
    if ([...counts.values()].every((v) => v === 1)) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

function assertGeoDisposesOnce(counts, label) {
  assert.ok(counts.size > 0, `${label}: captured group carries geometries to dispose`);
  assert.deepEqual([...counts.values()], [...counts.keys()].map(() => 1),
    `${label}: each geometry disposed exactly once`);
}

// Leg 1650 (geometry-lease catch): A parks in the refill redecode, B mounts,
// the root detaches, the redecode rejects. Real code disposes A's (still
// empty) group and returns false at the stale gate. Mutant (guard removed):
// writes 'unavailable' + warning over B — the authored assertions die.
test('superseded run A rejecting at the geometry refill never marks B unavailable', async () => {
  resetPackageDetachManifestsForTests();
  const scene = new THREE.Scene();
  const recB = recordFor('b');
  const root = factory().build(cargoEntity(47_18));
  scene.add(root);
  let pipelineCalls = 0;
  const pipeline = async () => { pipelineCalls += 1; return { skipped: false }; };

  const detachedGeo = new THREE.BoxGeometry(1, 1, 1);
  const plainGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  let plainDisposes = 0;
  plainGeo.addEventListener('dispose', () => { plainDisposes += 1; });
  const accent = stdMaterial('Material_Accent', { color: 0x808080 });
  const gate = deferred();
  let decodes = 0;
  createPackageDetachManifest(
    { contentHash: 'night-r047-lease-reject', assetId: 'night-r047-lease-reject', resources: [detachedGeo] },
    {
      redecode: async () => {
        decodes += 1;
        await gate.promise;
        return { resources: [new THREE.BoxGeometry(1, 1, 1)] };
      },
      collectResources: (value) => value.resources,
    },
  );
  assert.equal(detachPackageGeometry(detachedGeo), true);
  const recA = {
    assetId: 'night-r047-a-lease-reject',
    primitives: [
      { geometry: detachedGeo, material: accent, matrix: new THREE.Matrix4().makeTranslation(-1, 0, 0), name: 'geo_prim' },
      { geometry: plainGeo, material: accent, matrix: new THREE.Matrix4().makeTranslation(1, 0, 0), name: 'plain_prim' },
    ],
  };
  try {
    const pA = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recA, prepareAuthoredPipelines: pipeline,
    });
    for (let i = 0; i < 200 && decodes === 0; i += 1) {
      await new Promise((resolve) => setImmediate(resolve));
    }
    assert.equal(decodes, 1, 'A parked inside the gated redecode');
    markAuthoredBoundaryForReadmission(root, 'night-r047-supersede-at-lease-reject');
    const pB = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recB.record, prepareAuthoredPipelines: pipeline,
    });
    assert.equal(await pB, true);
    const hullB = root.userData.hull;
    assert.ok(hullB && hullB.parent === root, 'B mounted its packaged body');

    scene.remove(root);
    gate.reject(new Error('night-r047 redecode failure'));
    assert.equal(await pA, false, 'superseded A settles false from the lease catch');
    assert.equal(root.userData.authoredAssetState, 'authored',
      'the old refill failure wrote no unavailable over B');
    assert.equal(root.userData.authoredVisualRoot, recB.record.assetId);
    assert.equal(root.userData.hull, hullB);
    assert.equal(hullB.parent, root);
    assert.equal(root.userData.authoredUpgradePromise, pB);
    assert.equal(pipelineCalls, 1, 'only B reached pipeline prep');
    assert.equal(packagedBodyCount(root), 1, 'only B\'s packaged body exists');
    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.equal(plainDisposes, 0, 'A\'s primitives were never instantiated past the failed refill');
  } finally {
    gate.resolve();
    resetPackageDetachManifestsForTests();
    scene.remove(root);
  }
});

// Leg 1670 (empty-record branch): A's record instantiates no meshes (200
// LOD1 primitives, all skipped), so the packaged group is empty at the
// children check. A parks at the instantiate leg's one paced yield
// (primitive 128). The supersede lands in the await gap after driveLeg
// returns: resolving the yield queues driveLeg's resume first, the
// supersede microtask second, and A's caller continuation third — so A's
// internal leg checks still pass, then B mints a newer epoch before the
// empty-branch stale check runs. Real code returns false at 1670 leaving
// B's 'loading' untouched. Mutant (guard removed): writes 'unavailable'
// over B's loading state — the settle-snapshot assertion dies. B is held
// at its load gate until A has settled, so the snapshot is deterministic.
test('stale empty-record run A superseded in the await gap writes no verdict over B', async () => {
  const scene = new THREE.Scene();
  const recB = recordFor('b');
  const root = factory().build(cargoEntity(47_19));
  scene.add(root);
  let pipelineCalls = 0;
  const pipeline = async () => { pipelineCalls += 1; return { skipped: false }; };

  const accent = stdMaterial('Material_Accent', { color: 0x808080 });
  const sharedPlain = new THREE.BoxGeometry(0.5, 0.5, 0.5);
  let plainDisposes = 0;
  sharedPlain.addEventListener('dispose', () => { plainDisposes += 1; });
  const recA = {
    assetId: 'night-r047-a-empty',
    primitives: Array.from({ length: 200 }, (_, i) => ({
      geometry: sharedPlain, material: accent,
      matrix: new THREE.Matrix4().makeTranslation(i * 0.1, 0, 0), name: 'LOD1_prim',
    })),
  };

  const yieldGate = deferred();
  const bGate = deferred();
  let parkArmed = true;
  let signalParked;
  const parked = new Promise((res) => { signalParked = res; });
  const stubYield = () => {
    if (!parkArmed) return Promise.resolve();
    signalParked();
    return yieldGate.promise;
  };
  const previousScheduler = globalThis.scheduler;
  globalThis.scheduler = { yield: stubYield };
  assert.equal(globalThis.scheduler?.yield, stubYield, 'scheduler.yield seam installed');
  let pB = null;
  try {
    const pA = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recA, prepareAuthoredPipelines: pipeline,
    });
    let stateAtASettle = 'unset';
    pA.then(() => { stateAtASettle = root.userData.authoredAssetState; });
    await parked;
    parkArmed = false;
    yieldGate.resolve();
    queueMicrotask(() => {
      markAuthoredBoundaryForReadmission(root, 'night-r047-supersede-empty-gap');
      pB = root.userData.requestAuthoredUpgrade({}, scene, {
        loadAuthoredPart: () => bGate.promise, prepareAuthoredPipelines: pipeline,
      });
    });
    assert.equal(await pA, false, 'stale empty-record A settles false without a verdict');
    assert.equal(stateAtASettle, 'loading',
      'A wrote no unavailable over the superseding run B (still loading at its gate)');
    assert.equal(pipelineCalls, 0, 'neither run reached pipeline prep yet');

    bGate.resolve(recB.record);
    assert.equal(await pB, true, 'B completes once its load gate releases');
    assert.equal(root.userData.authoredAssetState, 'authored');
    assert.equal(root.userData.authoredVisualRoot, recB.record.assetId);
    const hullB = root.userData.hull;
    assert.ok(hullB && hullB.parent === root, 'B mounted its packaged body');
    assert.equal(root.userData.authoredUpgradePromise, pB);
    assert.equal(pipelineCalls, 1, 'only B reached pipeline prep');
    assert.equal(packagedBodyCount(root), 1, 'only B\'s packaged body exists');
    assert.equal(plainDisposes, 0, 'A\'s LOD1 primitives were never instantiated');
  } finally {
    yieldGate.resolve();
    bGate.resolve(recB.record);
    globalThis.scheduler = previousScheduler;
    scene.remove(root);
  }
});

// Leg 1750 (pipeline-prep catch): A parks inside pipeline prep, B supersedes
// and mounts, the root detaches, A's prep rejects. Real code disposes A's
// group and returns false at the stale gate (the epoch-scoped residency
// release above it no-ops against B's epoch). Mutant (guard removed):
// generic-error branch writes 'unavailable' + warning over B.
test('superseded run A rejecting at pipeline prep never marks B unavailable', async () => {
  const scene = new THREE.Scene();
  const recA = recordFor('a'), recB = recordFor('b');
  const root = factory().build(cargoEntity(47_20));
  scene.add(root);
  const gate = deferred();
  let signalPipeline;
  const pipelineEntered = new Promise((res) => { signalPipeline = res; });
  let pipelineCalls = 0;
  let groupA = null;
  const pA = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => recA.record,
    prepareAuthoredPipelines: (group) => {
      pipelineCalls += 1; groupA = group; signalPipeline(); return gate.promise;
    },
  });
  await pipelineEntered;
  assert.ok(groupA, 'A\'s detached group reached pipeline prep');
  const geoCounts = trackPackagedGeoDisposes(groupA);
  markAuthoredBoundaryForReadmission(root, 'night-r047-supersede-at-pipeline-reject');
  const pB = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => recB.record,
    prepareAuthoredPipelines: async () => { pipelineCalls += 1; return { skipped: false }; },
  });
  assert.equal(await pB, true);
  const hullB = root.userData.hull;
  assert.ok(hullB && hullB.parent === root, 'B mounted its packaged body');
  assert.equal(pipelineCalls, 2, 'A parked in prep; B is the second prep');

  scene.remove(root);
  gate.reject(new Error('night-r047 pipeline prep failure'));
  assert.equal(await pA, false, 'superseded A settles false from the pipeline catch');
  assert.equal(root.userData.authoredAssetState, 'authored',
    'A\'s old prep failure wrote no unavailable over B');
  assert.equal(root.userData.authoredVisualRoot, recB.record.assetId);
  assert.equal(root.userData.hull, hullB);
  assert.equal(hullB.parent, root);
  assert.equal(root.userData.authoredUpgradePromise, pB);
  assert.equal(packagedBodyCount(root), 1, 'only B\'s packaged body exists');
  await flushPackagedGeoDisposes(geoCounts);
  assertGeoDisposesOnce(geoCounts, 'A group (pipeline catch)');
  scene.remove(root);
});

// Leg 1773 (pipeline success): A parks inside pipeline prep, B supersedes
// and mounts, the root detaches, A's prep resolves. Real code disposes A's
// group and returns false at the stale gate. Mutant (guard removed): falls
// into the detached branch and writes 'orphaned-before-swap' over B —
// 47_13 covers that branch only for a current-epoch run.
test('superseded run A resolving at pipeline prep writes no orphan verdict over B', async () => {
  const scene = new THREE.Scene();
  const recA = recordFor('a'), recB = recordFor('b');
  const root = factory().build(cargoEntity(47_21));
  scene.add(root);
  const gate = deferred();
  let signalPipeline;
  const pipelineEntered = new Promise((res) => { signalPipeline = res; });
  let pipelineCalls = 0;
  let groupA = null;
  const pA = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => recA.record,
    prepareAuthoredPipelines: (group) => {
      pipelineCalls += 1; groupA = group; signalPipeline(); return gate.promise;
    },
  });
  await pipelineEntered;
  assert.ok(groupA, 'A\'s detached group reached pipeline prep');
  const geoCounts = trackPackagedGeoDisposes(groupA);
  markAuthoredBoundaryForReadmission(root, 'night-r047-supersede-at-pipeline-success');
  const pB = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => recB.record,
    prepareAuthoredPipelines: async () => { pipelineCalls += 1; return { skipped: false }; },
  });
  assert.equal(await pB, true);
  const hullB = root.userData.hull;
  assert.ok(hullB && hullB.parent === root, 'B mounted its packaged body');
  assert.equal(pipelineCalls, 2, 'A parked in prep; B is the second prep');

  scene.remove(root);
  gate.resolve({ skipped: false });
  assert.equal(await pA, false, 'superseded A settles false after prep succeeds');
  assert.equal(root.userData.authoredAssetState, 'authored',
    'A wrote no orphaned-before-swap verdict over B');
  assert.equal(root.userData.authoredVisualRoot, recB.record.assetId);
  assert.equal(root.userData.hull, hullB);
  assert.equal(hullB.parent, root);
  assert.equal(root.userData.authoredUpgradePromise, pB);
  assert.equal(packagedBodyCount(root), 1, 'only B\'s packaged body exists');
  await flushPackagedGeoDisposes(geoCounts);
  assertGeoDisposesOnce(geoCounts, 'A group (pipeline success)');
  scene.remove(root);
});

// Leg 1712 (post-freeze-yield orphan check): A parks at the yield after the
// freeze (1710) — the 5th paced yield for this record shape, the last one
// before pipeline prep. Phase 1 (superseded + detached): real code abandons
// via scenarioCommitOrphaned's stale branch, disposing A's group and
// writing nothing over B. Phase 2 (current epoch + detached) is the
// 1712-specific observable: real code writes its own
// 'orphaned-before-swap' before prep. Mutant (1712 deleted): the 1716 stale
// check does not fire for a current-epoch run, so prep runs observably on
// the orphaned group before the 1777 branch writes the same final verdict
// — the prep-call assertion dies.
test('run A parked at the post-freeze yield abandons before pipeline prep when superseded or detached', async () => {
  const scene = new THREE.Scene();
  const recB = recordFor('b');
  let pipelineCalls = 0;
  const pipeline = async () => { pipelineCalls += 1; return { skipped: false }; };
  const capture = capturePackagedGroups();

  let yieldCalls = 0;
  let parkAt = 5;
  let yieldGate = deferred();
  let signalParked;
  let parked = new Promise((res) => { signalParked = res; });
  const stubYield = () => {
    yieldCalls += 1;
    if (yieldCalls === parkAt) { signalParked(); return yieldGate.promise; }
    return Promise.resolve();
  };
  const previousScheduler = globalThis.scheduler;
  globalThis.scheduler = { yield: stubYield };
  assert.equal(globalThis.scheduler?.yield, stubYield, 'scheduler.yield seam installed');
  let root = null;
  let root2 = null;
  try {
    // Phase 1: superseded at the post-freeze yield, then detached.
    const recA = recordFor('a');
    root = factory().build(cargoEntity(47_22));
    scene.add(root);
    const pA = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recA.record, prepareAuthoredPipelines: pipeline,
    });
    await parked;
    const groupA = capture.groups[capture.groups.length - 1];
    assert.ok(groupA, 'A\'s group was captured before the post-freeze yield');
    const geoCountsA = trackPackagedGeoDisposes(groupA);
    parkAt = -1;
    markAuthoredBoundaryForReadmission(root, 'night-r047-supersede-at-freeze-yield');
    const pB = root.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recB.record, prepareAuthoredPipelines: pipeline,
    });
    assert.equal(await pB, true);
    const hullB = root.userData.hull;
    assert.ok(hullB && hullB.parent === root, 'B mounted its packaged body');
    assert.equal(pipelineCalls, 1, 'only B reached pipeline prep');

    scene.remove(root);
    yieldGate.resolve();
    assert.equal(await pA, false, 'superseded A abandons at the released post-freeze yield');
    assert.equal(root.userData.authoredAssetState, 'authored', 'A wrote no verdict over B');
    assert.equal(root.userData.hull, hullB);
    assert.equal(root.userData.authoredUpgradePromise, pB);
    assert.equal(pipelineCalls, 1, 'A never reached pipeline prep');
    assert.equal(packagedBodyCount(root), 1, 'only B\'s packaged body exists');
    await flushPackagedGeoDisposes(geoCountsA);
    assertGeoDisposesOnce(geoCountsA, 'A group (post-freeze, superseded)');

    // Phase 2: current epoch, root detached at the same yield.
    const recA2 = recordFor('a2');
    root2 = factory().build(cargoEntity(47_23));
    scene.add(root2);
    yieldCalls = 0;
    parkAt = 5;
    yieldGate = deferred();
    parked = new Promise((res) => { signalParked = res; });
    const pA2 = root2.userData.requestAuthoredUpgrade({}, scene, {
      loadAuthoredPart: async () => recA2.record, prepareAuthoredPipelines: pipeline,
    });
    await parked;
    const groupA2 = capture.groups[capture.groups.length - 1];
    assert.ok(groupA2 && groupA2 !== groupA, 'second run\'s group was captured');
    const geoCountsA2 = trackPackagedGeoDisposes(groupA2);
    scene.remove(root2);
    yieldGate.resolve();
    assert.equal(await pA2, false, 'orphaned A abandons at the released post-freeze yield');
    assert.equal(pipelineCalls, 1,
      'prep never ran on the orphaned group (the only prep was B\'s)');
    assert.equal(root2.userData.authoredAssetState, 'orphaned-before-swap');
    assert.equal(root2.userData.hull, undefined, 'nothing published after the detach');
    assert.equal(packagedBodyCount(root2), 0, 'the orphaned group was disposed, not grafted');
    await flushPackagedGeoDisposes(geoCountsA2);
    assertGeoDisposesOnce(geoCountsA2, 'A group (post-freeze, detached)');
  } finally {
    yieldGate.resolve();
    capture.restore();
    globalThis.scheduler = previousScheduler;
    if (root) scene.remove(root);
    if (root2) scene.remove(root2);
  }
});

// Mount-tail guard, owner-inactive clause: A finishes pipeline prep with
// its owner alive (dying during prep exits earlier — prep's after-compile
// assert throws owner-inactive and the catch marks the boundary
// 'awaiting-authored-admission' for readmission, never reaching this
// tail), then parks at the opening-graph publication gate, where its
// owner entity dies (alive flips false — read live by both the minted
// residency owner's isResidencyOwnerActive and admissionOwnerInactive's
// entity input) while the epoch stays current and the root stays
// attached. On gate release every earlier guard passes (the stale checks
// see a current epoch, the detach branches see a parent), so only the
// mount-tail admissionOwnerInactive clause abandons: group disposed, no
// mount, no verdict written ('compiling-pipelines' stands, stamped
// before prep with no write since). Mutant (clause deleted): A mounts
// its packaged body and writes 'authored' over the dead owner — the
// false return, verdict, hull, visual-root and body-count assertions die.
test('owner dying during publication wait abandons at the mount tail without mounting', async () => {
  const scene = new THREE.Scene();
  const rec = recordFor('owner-death');
  const entity = cargoEntity(47_25);
  entity.pos = { x: 9000, z: 9000 };
  const root = factory().build(entity);
  scene.add(root);
  let resolveGate;
  const gatePromise = new Promise((res) => { resolveGate = res; });
  const parkedAtGate = deferred();
  const renderA = stageLoadSession({
    'holds.graphPublicationFrozen': true,
    'holds.waitForGraphPublicationRelease': () => { parkedAtGate.resolve(); return gatePromise; },
    'paint.firstPlayableFrameAt': 1000,
  });
  const player = { id: 1, type: 'ship', alive: true, isPlayer: true, pos: { x: 0, z: 0 } };
  const stateA = {
    mode: 'flight', playerId: 1,
    entities: new Map([[1, player], [entity.id, entity]]),
    entityList: [player, entity],
    camera: { zoom: 144 },
    render: renderA,
    world: { currentSectorId: 'sector_helios_prime' },
  };
  let pipelineCalls = 0;
  let groupA = null;
  // Scheduler isolation: driveLeg yields read globalThis.scheduler live, and
  // sibling tests install counting/parked yield stubs there. Pin an immediate
  // yield for this admission (restored in the finally below) so no sibling
  // stub can park A's legs short of the publication wait.
  const previousScheduler = globalThis.scheduler;
  globalThis.scheduler = {
    yield: () => Promise.resolve(),
    postTask: (callback) => Promise.resolve().then(callback),
  };
  const p = root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => rec.record,
    prepareAuthoredPipelines: async (group) => {
      pipelineCalls += 1; groupA = group; return { skipped: false };
    },
    getAuthoredRuntimeState: () => stateA,
  });
  try {
    await Promise.race([
      parkedAtGate.promise,
      p.then(() => assert.fail('admission settled before reaching the publication wait')),
    ]);
    assert.ok(groupA, 'A\'s detached group reached pipeline prep');
    assert.equal(pipelineCalls, 1);
    const geoCounts = trackPackagedGeoDisposes(groupA);
    // Pre-tail verdict: prep stamped 'compiling-pipelines'; neither the
    // prep nor the publication park writes a verdict.
    const preTailState = root.userData.authoredAssetState;
    assert.equal(preTailState, 'compiling-pipelines', 'prep done, parked before the mount tail');
    const preTailVisualRoot = root.userData.authoredVisualRoot;
    entity.alive = false;
    getLoadSession(renderA).holds.graphPublicationFrozen = false;
    resolveGate();
    assert.equal(await p, false, 'owner-inactive A settles false at the mount tail');
    assert.equal(root.parent, scene, 'root stayed attached — no detach guard can explain the abandon');
    assert.equal(root.userData.authoredAssetState, preTailState,
      'mount-tail abandon writes no verdict (the delete-clause mutant mounts and writes authored)');
    assert.equal(root.userData.hull, undefined, 'nothing published for the dead owner');
    assert.equal(root.userData.authoredVisualRoot, preTailVisualRoot,
      'A\'s record never became the visual root');
    assert.notEqual(root.userData.authoredVisualRoot, rec.record.assetId);
    assert.equal(root.getObjectByName('payload_PackagedBody'), undefined,
      'the detached packaged group was disposed, not grafted');
    assert.equal(packagedBodyCount(root), 0, 'no packaged body beside the boundary');
    assert.equal(pipelineCalls, 1);
    await flushPackagedGeoDisposes(geoCounts);
    assertGeoDisposesOnce(geoCounts, 'A group (owner died at publication)');
  } finally {
    globalThis.scheduler = previousScheduler;
    getLoadSession(renderA).holds.graphPublicationFrozen = false;
    resolveGate();
    scene.remove(root);
  }
});

// --- R047 reuseTap stale-recheck repair -----------------------------------
// The reuseTap branch awaited proveFoundryTapReuse and then stamped
// sfAdmittedOnce / hull / authored / authoredVisualRoot with no stale/owner
// recheck. The fix rechecks `admitted && !active()` immediately after the
// await and throws into the existing reuse catch (unmount + epoch-scoped
// residency release). Both trials park run A inside prove's exact-target
// touch, then land the supersede/owner-death two promise hops after the gate
// release: prove's last isActive() still passes, the trigger mints the new
// epoch (or kills the owner) before prove returns true, and A's caller
// continuation sees admitted=true with active()=false. Deleting the recheck
// lets A stamp over the boundary — the assertions below die on that mutant.

// Live Foundry Tap pad shape (systems/swarmFloor _spawnPad + padBodyData):
// pickup entity carrying the slurry-tank packaged file and the tap pad rec.
function tapEntity(id) {
  return {
    id, type: 'pickup', alive: true, radius: 11, mass: 1, pos: { x: 0, z: 0 }, rot: 0,
    data: {
      kind: 'swarm_floor_pad', amount: 1, anchored: true,
      swarmFloorPad: { kind: 'tap', label: 'TAP' },
      packagedPropFile: 'places/place_slurry_tank.glb', packagedPropSlot: 'place', packagedPropRadius: 11,
    },
  };
}

// One shared tap package record + fake renderer carrying a program-still-owned
// binding, so a seeded proof makes foundryTapPreparationFor return non-null
// for later admissions of the same record (the foundry-tap-preparation
// fixture shape, driven here through factory.build -> requestAuthoredUpgrade).
function tapHarness() {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const texture = new THREE.Texture({ width: 1, height: 1 });
  texture.needsUpdate = true;
  const material = new THREE.MeshStandardMaterial({ color: 0x8899aa });
  material.name = 'TapMaterial';
  // Pre-canonical PBR state (dithering on, every neutral slot filled with the
  // one registered stub texture — the foundry-tap-preparation fixture shape):
  // the admission's canonicalize walk then leaves the material untouched.
  // Starting unfilled, that walk filled the slots and set needsUpdate during
  // the seed admission, bumping material.version past the fake renderer's
  // recorded __version — programStillOwned failed, the seed proof was
  // declined, and no later admission ever took the reuseTap branch.
  material.dithering = true;
  material.map = texture;
  material.normalMap = texture;
  material.roughnessMap = texture;
  material.metalnessMap = texture;
  material.aoMap = texture;
  material.emissiveMap = texture;
  const record = {
    assetId: 'night-r047-tap',
    primitives: [{ geometry, material, matrix: new THREE.Matrix4(), name: 'tap_prim' }],
    renderPackage: { released: false, evicted: false, onStale: () => () => {} },
  };
  const program = { cacheKey: 'night-r047-tap', program: {}, isReady: () => true };
  const props = new Map([[material, {
    __version: material.version, currentProgram: program,
    programs: new Map([[program.cacheKey, program]]),
  }], [texture, { __webglTexture: {}, __version: texture.version }]]);
  const gl = { isContextLost: () => false };
  const renderer = { getContext: () => gl, info: { programs: [program] }, properties: props };
  const tapState = {
    mode: 'loading',
    world: { currentSectorId: 'helios_prime' },
    render: {
      sessionLiveSectorCookedId: 'helios_prime',
      openingResourceContext: () => 'env:shadow:bloom',
      isRequiredOpeningEntity: () => true,
      admissionRunGeneration: 1,
    },
    run: { ruleset: SWARM_RULESET, arenaId: FOUNDRY_ARENA_ID },
  };
  stampGeometryGpuResident(geometry);
  const completeReceipt = (group, extra = {}) => {
    const drawnLeafIds = [];
    group.traverseVisible((leaf) => { if (leaf.isMesh) drawnLeafIds.push(leaf.uuid); });
    return { ok: true, nativeDrawObserved: true, drawnLeafIds, ...extra };
  };
  return { geometry, material, record, program, renderer, tapState, completeReceipt };
}

// Seed admission: no proof yet, so the ordinary path runs and its
// captureExactPrograms touch receipt is remembered as the Tap proof.
async function seedTapProof(scene, h, seedId) {
  const seedGate = deferred();
  let seedGroup = null;
  const seedRoot = factory().build(tapEntity(seedId));
  scene.add(seedRoot);
  const pSeed = seedRoot.userData.requestAuthoredUpgrade(h.renderer, scene, {
    loadAuthoredPart: async () => h.record,
    prepareAuthoredPipelines: okPipeline,
    getAuthoredRuntimeState: () => h.tapState,
    touchAuthoredExactTarget: (group) => { seedGroup = group; return seedGate.promise; },
  });
  assert.equal(await pSeed, true, 'seed Tap admission mounts through the ordinary path');
  assert.ok(seedGroup, 'seed admission touched its packaged body for exact programs');
  const leaf = seedGroup.children.find((m) => m.isMesh);
  assert.ok(leaf, 'seed packaged body carries its one primitive mesh');
  seedGate.resolve(h.completeReceipt(seedGroup, {
    exactPrograms: {
      target: null, scene,
      leaves: new Map([[leaf.uuid, new Map([[null, {
        geometry: h.geometry, material: h.material, program: h.program,
        handle: h.program.program, input: openingPreparedLeafKey(leaf),
      }]])]]),
    },
  }));
  await seedGate.promise;
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  return seedRoot;
}

// P1: A parks in prove's touch; the gate-release trigger supersedes A and
// starts B just after A's draw resume (prove still returns true), so A's
// caller continuation runs with admitted=true but a stale epoch. Real code
// throws into the reuse catch: A unmounts, stamps nothing, settles false,
// B mounts alone. Mutant (recheck deleted): A stamps and resolves true, then
// B mounts beside A's grafted body — pA, body-count, group-parent and
// admitted-once assertions all die.
test('reuseTap run superseded in the prove gate-release gap never stamps over successor B', async () => {
  const scene = new THREE.Scene();
  const h = tapHarness();
  let root = null;
  let seedRoot = null;
  try {
    seedRoot = await seedTapProof(scene, h, 47_43);
    const entity = tapEntity(47_44);
    root = factory().build(entity);
    scene.add(root);
    const proveGate = deferred();
    let groupA = null;
    let parked = false;
    let proveCalls = 0;
    const touch = (group, opts) => {
      if (!opts?.requiredExactPrograms) {
        return Promise.resolve(h.completeReceipt(group, { reusedExactPrograms: true }));
      }
      proveCalls += 1;
      if (proveCalls === 1) { groupA = group; parked = true; return proveGate.promise; }
      return Promise.resolve(h.completeReceipt(group, { reusedExactPrograms: true }));
    };
    const opts = () => ({
      loadAuthoredPart: async () => h.record, prepareAuthoredPipelines: okPipeline,
      getAuthoredRuntimeState: () => h.tapState, touchAuthoredExactTarget: touch,
    });
    const pA = root.userData.requestAuthoredUpgrade(h.renderer, scene, opts());
    // Timer-driven park spin (see the publication-wait test): turns, not
    // wall time, must not be what expires before A's legs reach prove.
    for (let i = 0; i < 500 && !parked; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.equal(parked, true, 'A parked inside proveFoundryTapReuse');
    assert.ok(groupA && groupA.parent === root, 'A grafted its packaged body before proving');
    let pB = null;
    proveGate.promise.then(() => {}).then(() => {}).then(() => {
      markAuthoredBoundaryForReadmission(root, 'night-r047-reuse-supersede-gap');
      pB = root.userData.requestAuthoredUpgrade(h.renderer, scene, opts());
    });
    proveGate.resolve(h.completeReceipt(groupA, { reusedExactPrograms: true }));
    assert.equal(await pA, false, 'superseded-in-gap A settles false through the reuse catch');
    assert.ok(pB, 'the release trigger started successor B');
    assert.equal(await pB, true, 'successor B completes its own reuse admission');
    const hullB = root.userData.hull;
    assert.ok(hullB && hullB !== groupA && hullB.parent === root, 'B mounted its packaged body');
    assert.equal(root.userData.authoredAssetState, 'authored', 'B\'s authored verdict stands');
    assert.equal(root.userData.authoredVisualRoot, h.record.assetId, 'B\'s visual root stands');
    assert.equal(packagedBodyCount(root), 1, 'only B\'s packaged body exists (mutant grafts A beside B)');
    assert.equal(groupA.parent, null, 'A\'s body was unmounted by the reuse catch');
    assert.notEqual(groupA.userData.sfAdmittedOnce, true, 'A never stamped admitted-once');
    assert.equal(root.userData.authoredUpgradePromise, pB, 'A\'s settle did not clear B\'s record');
  } finally {
    clearFoundryTapPreparation(h.renderer);
    h.geometry.dispose();
    h.material.dispose();
    if (seedRoot) scene.remove(seedRoot);
    if (root) scene.remove(root);
  }
});

// P2: same gate-release gap, no successor — the owner entity dies just
// after A's draw resume (prove still returns true), so A's caller runs with
// admitted=true but admissionOwnerInactive. Real code throws into the reuse
// catch and publishes nothing. Mutant: stamps 'authored' over the dead
// owner and resolves true — every assertion below dies.
for (const endLoading of [false, true]) {
test(endLoading ? 'a proved Tap survives the handover from loading to flight'
  : 'reuseTap run whose owner dies in the prove gate-release gap publishes nothing', async () => {
  const scene = new THREE.Scene();
  const h = tapHarness();
  let root = null;
  let seedRoot = null;
  try {
    seedRoot = await seedTapProof(scene, h, 47_45);
    const entity = tapEntity(47_46);
    root = factory().build(entity);
    scene.add(root);
    const proveGate = deferred();
    let groupA = null;
    let parked = false;
    let proveCalls = 0;
    const touch = (group, opts) => {
      if (!opts?.requiredExactPrograms) {
        return Promise.resolve(h.completeReceipt(group, { reusedExactPrograms: true }));
      }
      proveCalls += 1;
      if (proveCalls === 1) { groupA = group; parked = true; return proveGate.promise; }
      return Promise.resolve(h.completeReceipt(group, { reusedExactPrograms: true }));
    };
    const pA = root.userData.requestAuthoredUpgrade(h.renderer, scene, {
      loadAuthoredPart: async () => h.record, prepareAuthoredPipelines: okPipeline,
      getAuthoredRuntimeState: () => h.tapState, touchAuthoredExactTarget: touch,
    });
    // Timer-driven park spin (see the publication-wait test).
    for (let i = 0; i < 500 && !parked; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.equal(parked, true, 'A parked inside proveFoundryTapReuse');
    assert.ok(groupA && groupA.parent === root, 'A grafted its packaged body before proving');
    proveGate.promise.then(() => {}).then(() => {}).then(() => {
      if (endLoading) h.tapState.mode = 'flight';
      else entity.alive = false;
    });
    proveGate.resolve(h.completeReceipt(groupA, { reusedExactPrograms: true }));
    if (endLoading) {
      assert.equal(await pA, true);
      assert.equal(h.tapState.mode, 'flight');
      assert.equal(root.userData.hull, groupA);
      assert.equal(groupA.parent, root);
      assert.equal(groupA.userData.sfAdmittedOnce, true);
      return;
    }
    assert.equal(await pA, false, 'dead-owner A settles false through the reuse catch');
    assert.notEqual(root.userData.authoredAssetState, 'authored',
      'A published no authored verdict for the dead owner');
    assert.equal(root.userData.hull, undefined, 'nothing published for the dead owner');
    assert.notEqual(root.userData.authoredVisualRoot, h.record.assetId,
      'A\'s record never became the visual root');
    assert.equal(groupA.parent, null, 'A\'s body was unmounted by the reuse catch');
    assert.notEqual(groupA.userData.sfAdmittedOnce, true, 'A never stamped admitted-once');
    assert.equal(packagedBodyCount(root), 0, 'no packaged body was grafted for the dead owner');
  } finally {
    clearFoundryTapPreparation(h.renderer);
    h.geometry.dispose();
    h.material.dispose();
    if (seedRoot) scene.remove(seedRoot);
    if (root) scene.remove(root);
  }
});
}

// P3a (fusion :1179 paint=null): a generic cargo payload with no commodity
// presentation stamp (no commodityId) keeps source accent seats untouched,
// while the cyan rebind still runs. Branch pin, live producer shape.
test('generic cargo without commodity presentation keeps source accent (paint-null branch)', async () => {
  const scene = new THREE.Scene();
  const rec = recordFor('nocolor');
  const entity = {
    id: 47_31, type: 'payload', alive: true, radius: 4, pos: { x: 0, z: 0 }, rot: 0,
    data: { kind: 'cargo', payloadType: 'jettisoned_cargo' },
  };
  const root = factory().build(entity);
  scene.add(root);
  assert.equal(root.userData.commodityPresentationColor, undefined,
    'no commodity presentation was stamped at build');
  assert.equal(await root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => rec.record, prepareAuthoredPipelines: okPipeline,
  }), true);
  const body = root.getObjectByName('payload_PackagedBody');
  assert.ok(body, 'packaged body mounted');
  const mats = allMaterials(body);
  assert.ok(mats.includes(rec.accent), 'paint=null: accent seats keep the source material');
  assert.equal(rec.accent.color.getHexString(), '808080', 'source accent never repainted');
  assert.ok(!mats.includes(rec.cyan), 'cyan rebind still runs under paint=null');
  scene.remove(root);
});

// P3b (fusion :1198 no cyan source): a generic cargo record carrying no
// Material_Emissive_Cyan primitive paints the family accent, then returns
// null before any claim-lamp rebind — the claim entity keeps its previous
// lamp record untouched. Branch pin, live producer shape.
test('generic cargo record without a cyan source paints accent and keeps the claim lamp (no-cyan branch)', async () => {
  const scene = new THREE.Scene();
  const accent = stdMaterial('Material_Accent', { color: 0x808080 });
  const other = stdMaterial('Material_Other', { color: 0x334455 });
  const at = (x) => new THREE.Matrix4().makeTranslation(x, 0, 0);
  const record = {
    assetId: 'night-r047-nocyan',
    primitives: [
      { geometry: new THREE.BoxGeometry(1, 1, 1), material: accent, matrix: at(-1), name: 'nocyan_a' },
      { geometry: new THREE.BoxGeometry(0.8, 0.8, 0.8), material: other, matrix: at(0), name: 'nocyan_b' },
      { geometry: new THREE.BoxGeometry(0.6, 0.6, 0.6), material: accent, matrix: at(1), name: 'nocyan_c' },
    ],
  };
  const root = factory().build(cargoEntity(47_32, true));
  scene.add(root);
  const previousLamp = root.userData.jettisonClaimLamp;
  assert.ok(previousLamp, 'claim entity carries the previous lamp into admission');
  assert.equal(await root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => record, prepareAuthoredPipelines: okPipeline,
  }), true);
  const body = root.getObjectByName('payload_PackagedBody');
  assert.ok(body, 'packaged body mounted');
  const mats = allMaterials(body);
  assert.ok(!mats.includes(accent), 'family paint ran before the no-cyan early return');
  const foodHex = commodityPresentationFor('cmdty_food').color.slice(1);
  const accents = mats.filter((m) => m?.name === 'Material_Accent');
  assert.ok(accents.length >= 1 && accents[0].color.getHexString() === foodHex,
    'accent seats carry the family variant');
  assert.equal(root.userData.jettisonClaimLamp, previousLamp,
    'no cyan source: prepare returned null, claim lamp record untouched');
  scene.remove(root);
});

// P3c (fusion :1175 non-generic early return): the live tap pad (slurry-tank
// packaged file) is not generic cargo presentation, so admission runs with
// no family paint and no cyan rebind — source materials stand untouched.
// Branch pin, live producer shape (no swarm runtime state: ordinary path).
test('non-generic tap packaged prop keeps source materials (non-generic branch)', async () => {
  const scene = new THREE.Scene();
  const rec = recordFor('tapplain');
  const root = factory().build(tapEntity(47_33));
  scene.add(root);
  assert.equal(await root.userData.requestAuthoredUpgrade({}, scene, {
    loadAuthoredPart: async () => rec.record, prepareAuthoredPipelines: okPipeline,
  }), true);
  const body = root.userData.hull;
  assert.ok(body, 'packaged body mounted');
  const mats = allMaterials(body);
  assert.ok(mats.includes(rec.accent), 'non-generic: source accent seat untouched');
  assert.ok(mats.includes(rec.cyan), 'non-generic: source cyan seat untouched (no rebind)');
  assert.equal(rec.accent.color.getHexString(), '808080', 'source accent never repainted');
  scene.remove(root);
});
