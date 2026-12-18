import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { bindInstanceMotion, loadMotionBank } from '../src/render/authoredMotion.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { beginRenderEntityFrame, classifyRenderEntity, createRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { isRigidOpaqueDefaultCohortSource, render as renderSystem } from '../src/render/renderer.js';
import { createWorldObjectPicker } from '../src/render/worldObjectPicking.js';
import { readGlbJson, sceneFromGlbJson } from '../scripts/lib/renderPackageRuntimeTable.mjs';

const ROLES = ['Hull', 'Mechanical'];

// Shipped hierarchies, semantic tags, identities and verified motion banks; small Three geometry
// and materials stand in for compressed GPU payloads. This checks submission ownership, not look
// or native GPU performance. No browser, WebGL context, or real GPU is created.
async function fixture({ compile = () => ({ pipelines: {}, gpuResidency: {} }), families = ['ashline-rig', 'ashline-dart'] } = {}) {
  const scene = new THREE.Scene(), entities = new Map(), meshes = new Map(), records = [];
  const activeRoles = ROLES;
  for (const family of families) {
    const manifest = JSON.parse(readFileSync(`assets/ships/release/render-packages/${family}/render-package.json`));
    const ref = manifest.runtime.motionBank;
    const bytes = new TextEncoder().encode(readFileSync(ref.uri, 'utf8').replace(/\r\n/g, '\n'));
    const loaded = await loadMotionBank(ref, async () => ({ ok: true, arrayBuffer: async () => bytes.slice().buffer }));
    const sourceId = loaded.bank.sourceAssetId;
    const url = `assets/ships/release/parts/wholeships/${family.replaceAll('-', '_')}.glb`;
    const lod = family.endsWith('-lod1') ? 1 : family.endsWith('-lod2') ? 2 : 0;
    const json = readGlbJson(readFileSync(url));
    const tags = new Map(manifest.runtime.primitives.map(primitive => [primitive.name, primitive.tags]));
    for (let copy = 0; copy < 2; copy++) {
      const id = records.length + 1, root = new THREE.Group(), packageRoot = sceneFromGlbJson(json);
      const dart = family.startsWith('ashline-dart'), defId = dart ? 'ship_wasp' : 'ship_lancet';
      root.userData = {
        presentationEntityId: id, presentationEntityType: 'ship', presentationOccupantGeneration: 4,
        presentationShipDefId: defId, authoredAssetState: 'authored', authoredSlots: { hull: [url] },
      };
      root.position.x = (id - 1) * 100;
      const identity = { assetId: manifest.assetId, contentHash: manifest.contentHash };
      packageRoot.userData.spacefaceRenderPackage = identity;
      const cold = [], protectedLeaves = [], byName = new Map();
      packageRoot.traverse(node => {
        byName.set(node.name, node);
        if (!node.isMesh) return;
        node.geometry.dispose();
        node.geometry = new THREE.BoxGeometry(1, 1, 1);
        node.userData.spacefacePartUrl = url;
        node.userData.spacefaceTags = { ...tags.get(node.name) };
        node.visible = !node.userData.spacefaceTags.lod || node.userData.spacefaceTags.lod === `lod${lod}`;
        if (node.userData.nonRender || node.userData.collision) node.visible = false;
        const roleIndex = activeRoles.findIndex(role => node.name === `LOD${lod}_MOTION_HULL_CORE_${role}`);
        // Distinct cold roles retain distinct uniforms; identical roles across ships may batch.
        if (roleIndex >= 0) {
          node.material.color.setRGB((roleIndex + 1) / 8, 0.3, 0.4);
          node.castShadow = true; node.receiveShadow = true;
          cold.push(node);
        } else if (node.visible) protectedLeaves.push(node);
      });
      root.add(packageRoot); scene.add(root); meshes.set(id, root);
      entities.set(id, { id, type: 'ship', alive: true, occupantGeneration: 4,
        data: { defId, ...(dart ? { lootTableId: 'wasp_swarmer' } : {}) } });
      scene.updateMatrixWorld(true);
      const motion = bindInstanceMotion(packageRoot, loaded, {
        sourceAssetId: sourceId, packageIdentity: identity, residencyOwner: root,
      });
      assert.ok(motion);
      root.userData.authoredMotionControllers = [motion];
      assert.equal(cold.length, activeRoles.length);
      records.push({ id, root, packageRoot, identity, loaded, sourceId, motion, cold, protectedLeaves, byName });
    }
  }
  const state = { mode: 'flight', playerId: 'elsewhere', contextRestoreSeq: 0, entities,
    world: { enterSerial: 1, currentSectorId: 'test' },
    render: stageLoadSession({ 'paint.firstPlayableFrameAt': 1, admissionRunGeneration: 1, compileObjectPipelines: compile }) };
  const owner = Object.assign(Object.create(renderSystem), { state, scene, renderer: {},
    _meshes: meshes, _opaqueBatchSupported: true,
    _entityFrame: { shipAux: records.map(record => ({ mesh: record.root, visible: true, viewCulled: false })) } });
  return { owner, scene, state, records, dispose() {
    owner._rigidOpaqueBatchController?.dispose();
    for (const record of records) record.motion.dispose();
    scene.traverse(node => { node.geometry?.dispose(); node.material?.dispose(); });
  } };
}

function batches(scene) { return scene.children.filter(node => node.userData?.spacefaceRigidOpaqueBatch); }

function instanceMatrixFor(scene, source) {
  const target = new THREE.Matrix4();
  for (const batch of batches(scene)) {
    for (let index = 0; index < batch.instanceCount; index++) {
      batch.getMatrixAt(index, target);
      if (target.elements.every((value, axis) => Math.abs(value - source.matrixWorld.elements[axis]) < 1e-5)) return target.clone();
    }
  }
  return null;
}

test('current Rig/Dart cold hull submissions enter existing batches and preserve public ship picking', async () => {
  const f = await fixture();
  try {
    f.owner._enableRigidOpaqueBatch(true);
    await f.owner._syncRigidOpaqueBatchProbe();
    const diag = f.owner.getRigidOpaqueBatchDiagnosticsForBench();
    assert.equal(diag.status, 'active', JSON.stringify(diag));
    assert.equal(diag.instances, 8);
    assert.equal(diag.batches, 2, '8 collapsed cold submissions become two material/shadow batches');
    for (const record of f.records) {
      assert.ok(record.cold.every(leaf => leaf.visible && leaf.layers.mask === 0));
      assert.ok(record.protectedLeaves.every(leaf => leaf.layers.mask === 1), 'all protected roles stay direct');
      assert.ok(record.cold.every(leaf => leaf.castShadow && leaf.receiveShadow));
    }
    const record = f.records[0], point = record.cold[0].getWorldPosition(new THREE.Vector3());
    const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.1, 500);
    camera.position.copy(point).add(new THREE.Vector3(0, 0, 50)); camera.lookAt(point); camera.updateMatrixWorld(true);
    const picker = createWorldObjectPicker({ state: f.state, getCamera: () => camera,
      getMeshes: () => f.owner._meshes, getScene: () => f.scene, getViewport: () => ({ width: 800, height: 600 }) });
    const picked = picker.pick(400, 300);
    assert.equal(picked?.entity.id, record.id, 'the public picker returns the canonical live ship');
    assert.ok(record.root.getObjectById(picked.leaf.id), 'picking returns an authored leaf, not the scene batch');
  } finally { f.dispose(); }
});

test('current hull batches follow body and native motion poses without stable-frame matrix uploads', async () => {
  const f = await fixture();
  try {
    f.owner._enableRigidOpaqueBatch(true); await f.owner._syncRigidOpaqueBatchProbe();
    const record = f.records[0], source = record.cold[0];
    const before = source.matrixWorld.clone(), meshes = batches(f.scene);
    record.motion.handleEvent('ship:boostStart', {}, 0); record.motion.update(0.31);
    await f.owner._syncRigidOpaqueBatchProbe();
    assert.notDeepEqual(source.matrixWorld.elements, before.elements, 'the native motion writer changes the canonical pose');
    assert.ok(instanceMatrixFor(f.scene, source), 'the retained instance contains the current canonical world pose');
    record.root.position.x += 4;
    await f.owner._syncRigidOpaqueBatchProbe();
    assert.ok(instanceMatrixFor(f.scene, source), 'the same instance follows the whole ship body');
    const writes = f.owner.getRigidOpaqueBatchDiagnosticsForBench().matrixUpdates;
    await f.owner._syncRigidOpaqueBatchProbe();
    assert.deepEqual(batches(f.scene), meshes, 'stable sync retains batch allocations');
    assert.equal(f.owner.getRigidOpaqueBatchDiagnosticsForBench().matrixUpdates, writes);
    // Authored LOD visibility changes restore the exact source route before any replan.
    for (const leaf of record.cold) leaf.visible = false;
    const lod1 = record.byName.get('LOD1_MOTION_HULL_CORE_Hull'); lod1.visible = true;
    await f.owner._syncRigidOpaqueBatchProbe();
    assert.ok(record.cold.every(leaf => leaf.visible === false && leaf.layers.mask === 1));
    assert.equal(lod1.visible, true);
  } finally { f.dispose(); }
});

test('comparison restores legacy submission then readmits the same current hulls transactionally', async () => {
  const f = await fixture();
  try {
    f.owner._enableRigidOpaqueBatch(true); await f.owner._syncRigidOpaqueBatchProbe();
    const on = f.owner.getAshlineHullBatchDiagnosticsForBench();
    assert.equal(on.rigidOpaqueBatch.instances, 8);
    const off = await f.owner.setAshlineHullBatchForBench(false);
    assert.equal(off.previousEnabled, true); assert.equal(off.enabled, false);
    assert.ok(f.records.every(record => record.cold.every(leaf => leaf.layers.mask === 1)));
    assert.equal(off.rigidOpaqueBatch.instances, 0);
    const restored = await f.owner.setAshlineHullBatchForBench(true);
    assert.equal(restored.previousEnabled, false); assert.equal(restored.enabled, true);
    assert.equal(restored.rigidOpaqueBatch.instances, 8);
    assert.equal(on.rigidOpaqueBatch.instances, 8, 'retained diagnostic snapshots do not drift');
    await assert.rejects(f.owner.setAshlineHullBatchForBench('false'), /boolean/);
  } finally { f.dispose(); }
});

test('new worker-presented hulls stay direct while an unchanged resident cohort finishes preparation', async () => {
  let release, started;
  const wait = new Promise(resolve => { release = resolve; });
  const compiling = new Promise(resolve => { started = resolve; });
  let compileCalls = 0;
  const f = await fixture({ compile: async () => {
    compileCalls++; started(); await wait;
    return { pipelines: {}, gpuResidency: {} };
  } });
  try {
    const shown = f.owner._entityFrame.shipAux;
    f.owner._entityFrame.shipAux = shown.slice(0, 2);
    f.owner._enableRigidOpaqueBatch(true);
    const pending = f.owner._syncRigidOpaqueBatchProbe();
    await compiling;
    f.owner._entityFrame.shipAux = shown;
    const withArrivals = f.owner._syncRigidOpaqueBatchProbe();
    await Promise.resolve();
    assert.equal(compileCalls, 1, 'arrival does not start a duplicate compile plan');
    release(); await pending; await withArrivals;
    assert.equal(f.owner.getRigidOpaqueBatchDiagnosticsForBench().status, 'active');
    assert.equal(f.owner.getRigidOpaqueBatchDiagnosticsForBench().instances, 4);
    assert.ok(f.records.slice(0, 2).every(record => record.cold.every(leaf => leaf.layers.mask === 0)));
    assert.ok(f.records.slice(2).every(record => record.cold.every(leaf => leaf.layers.mask === 1)),
      'newcomers retain their actual direct appearance until a normal subsequent replan');
  } finally { release(); f.dispose(); }
});

test('completed hull batches retain their allocations through genuine Pause and resume', async () => {
  let compiles = 0;
  const f = await fixture({ compile: () => { compiles++; return { pipelines: {}, gpuResidency: {} }; } });
  try {
    f.owner._enableRigidOpaqueBatch(true); await f.owner._syncRigidOpaqueBatchProbe();
    const resident = batches(f.scene), before = f.owner.getRigidOpaqueBatchDiagnosticsForBench();
    const prepared = compiles;
    f.state.mode = 'paused'; f.state.ui = { screenStack: ['pause'], docked: false };
    await f.owner._syncRigidOpaqueBatchProbe();
    assert.deepEqual(batches(f.scene), resident);
    assert.equal(f.owner.getRigidOpaqueBatchDiagnosticsForBench().instances, before.instances);
    f.state.mode = 'flight'; f.state.ui.screenStack = [];
    await f.owner._syncRigidOpaqueBatchProbe();
    assert.deepEqual(batches(f.scene), resident);
    assert.equal(compiles, prepared, 'resume reuses admitted work without compiling it again');
    assert.equal(f.owner.getRigidOpaqueBatchDiagnosticsForBench().rollbacks, before.rollbacks);
  } finally { f.dispose(); }
});

test('an already-started finite hull plan survives genuine Pause without starting another plan', async () => {
  let release, started, compiles = 0;
  const wait = new Promise(resolve => { release = resolve; });
  const compiling = new Promise(resolve => { started = resolve; });
  const f = await fixture({ compile: async () => {
    compiles++; started(); await wait; return { pipelines: {}, gpuResidency: {} };
  } });
  try {
    f.owner._enableRigidOpaqueBatch(true); const pending = f.owner._syncRigidOpaqueBatchProbe();
    await compiling;
    f.state.mode = 'paused'; f.state.ui = { screenStack: ['pause'], docked: false };
    assert.equal(f.owner._syncRigidOpaqueBatchProbe(), undefined);
    assert.equal(compiles, 1);
    release(); await pending;
    assert.equal(f.owner.getRigidOpaqueBatchDiagnosticsForBench().status, 'active');
    assert.equal(f.owner.getRigidOpaqueBatchDiagnosticsForBench().instances, 8);
    const resident = batches(f.scene), readyCompiles = compiles;
    f.state.mode = 'flight'; f.state.ui.screenStack = [];
    await f.owner._syncRigidOpaqueBatchProbe();
    assert.deepEqual(batches(f.scene), resident);
    assert.equal(compiles, readyCompiles);
  } finally { release(); f.dispose(); }

  const paused = await fixture({ compile: () => assert.fail('Pause cannot start an unready plan') });
  try {
    paused.state.mode = 'paused'; paused.state.ui = { screenStack: ['pause'] };
    paused.owner._enableRigidOpaqueBatch(true);
    await paused.owner._syncRigidOpaqueBatchProbe();
    assert.equal(batches(paused.scene).length, 0);
  } finally { paused.dispose(); }
});

test('generation/context changes and compare rollback cannot publish a pending hull replacement', async () => {
  for (const invalidate of [f => { f.state.contextRestoreSeq++; }, f => { f.owner._rendererGeneration = 2; },
    f => { f.owner.scene = new THREE.Scene(); },
    f => { f.state.render.admissionRunGeneration++; }, f => { f.state.world.enterSerial++; },
    f => { f.state.mode = 'menu'; f.state.ui = { screenStack: ['mainMenu'] }; },
    f => { f.state.entities.get(1).occupantGeneration++; }]) {
    let release;
    const wait = new Promise(resolve => { release = resolve; });
    const f = await fixture({ compile: async () => { await wait; return { pipelines: {}, gpuResidency: {} }; } });
    try {
      f.owner._enableRigidOpaqueBatch(true);
      const pending = f.owner._syncRigidOpaqueBatchProbe();
      assert.ok(f.records.every(record => record.cold.every(leaf => leaf.layers.mask === 1)));
      f.state.mode = 'paused'; f.state.ui = { screenStack: ['pause'], docked: false };
      invalidate(f); release(); await pending;
      assert.ok(f.records.every(record => record.cold.every(leaf => leaf.layers.mask === 1)));
      assert.equal(batches(f.scene).length, 0);
    } finally { release(); f.dispose(); }
  }
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  const f = await fixture({ compile: async () => { await wait; return { pipelines: {}, gpuResidency: {} }; } });
  try {
    f.owner._enableRigidOpaqueBatch(true); const pending = f.owner._syncRigidOpaqueBatchProbe();
    await f.owner.setAshlineHullBatchForBench(false); release(); await pending;
    assert.ok(f.records.every(record => record.cold.every(leaf => leaf.layers.mask === 1)));
    assert.equal(batches(f.scene).length, 0);
  } finally { release(); f.dispose(); }
});

test('a second Rig writer or live material override restores direct appearance', async () => {
  const f = await fixture(); let other;
  try {
    f.owner._enableRigidOpaqueBatch(true); await f.owner._syncRigidOpaqueBatchProbe();
    const record = f.records[0];
    other = bindInstanceMotion(record.packageRoot, record.loaded, { sourceAssetId: record.sourceId,
      packageIdentity: record.identity, residencyOwner: record.root });
    record.root.userData.authoredMotionControllers.push(other);
    await f.owner._syncRigidOpaqueBatchProbe();
    assert.ok(record.cold.every(leaf => leaf.layers.mask === 1), 'overlapping motion writers cannot remain retained');
    const peer = f.records[1]; peer.cold[0].material.emissiveIntensity = 3;
    await f.owner._syncRigidOpaqueBatchProbe();
    assert.equal(peer.cold[0].layers.mask, 1, 'live appearance mutation falls back to its canonical material');
  } finally { other?.dispose(); f.dispose(); }
});

for (const family of ['ashline-dart-lod1', 'ashline-dart-lod2', 'ashline-rig-lod1', 'ashline-rig-lod2']) {
  test(`${family} retained planner accepts its exact sealed motion identity`, async () => {
    const f = await fixture({ families: [family] });
    try {
      f.owner._enableRigidOpaqueBatch(true); await f.owner._syncRigidOpaqueBatchProbe();
      const diag = f.owner.getRigidOpaqueBatchDiagnosticsForBench();
      assert.equal(diag.instances, 4, JSON.stringify(diag));
      assert.equal(diag.batches, 2);
      assert.ok(f.records.every(record => record.cold.every(leaf => leaf.layers.mask === 0)));
      const record = f.records[0], leaf = record.cold[0], before = leaf.matrixWorld.clone();
      record.motion.handleEvent('ship:boostStart', {}, 0); record.motion.update(0.31);
      await f.owner._syncRigidOpaqueBatchProbe();
      assert.notDeepEqual(leaf.matrixWorld.elements, before.elements);
      assert.ok(instanceMatrixFor(f.scene, leaf), 'batch follows the verified native motion writer');
    } finally { f.dispose(); }
  });
}

for (const family of ['ashline-dart-lod1', 'ashline-dart-lod2', 'ashline-rig-lod1', 'ashline-rig-lod2']) for (const kind of ['hash', 'bank', 'url', 'stale']) {
  test(`${family} retained planner rejects ${kind} identity drift`, async () => {
    const f = await fixture({ families: [family] });
    try {
      for (const record of f.records) {
        if (kind === 'hash') record.packageRoot.userData.spacefaceRenderPackage = { ...record.identity, contentHash: '0'.repeat(64) };
        if (kind === 'url') for (const leaf of record.cold) leaf.userData.spacefacePartUrl = `assets/ships/release/parts/wholeships/${family.replaceAll('-', '_').replace(/lod[12]$/, family.endsWith('lod1') ? 'lod2' : 'lod1')}.glb`;
        if (kind === 'stale') { record.root.userData.presentationOccupantGeneration++; f.state.entities.get(record.id).occupantGeneration++; }
        if (kind === 'bank') {
          const otherFamily = family.startsWith('ashline-dart') ? 'ashline-rig-lod1' : 'ashline-dart-lod1';
          const other = JSON.parse(readFileSync(`assets/ships/release/render-packages/${otherFamily}/render-package.json`)).runtime.motionBank;
          const bytes = new TextEncoder().encode(readFileSync(other.uri, 'utf8').replace(/\r\n/g, '\n'));
          const wrong = await loadMotionBank(other, async () => ({ ok: true, arrayBuffer: async () => bytes.slice().buffer }));
          record.motion.dispose();
          record.motion = bindInstanceMotion(record.packageRoot, wrong, { sourceAssetId: wrong.bank.sourceAssetId, packageIdentity: record.identity, residencyOwner: record.root });
          record.root.userData.authoredMotionControllers = [record.motion];
        }
      }
      f.owner._enableRigidOpaqueBatch(true); await f.owner._syncRigidOpaqueBatchProbe();
      assert.ok(f.records.every(record => record.cold.every(leaf => leaf.layers.mask === 1)), 'unattested leaves remain direct');
    } finally { f.dispose(); }
  });
}

test('Ashline Rig and Dart seat count-one MOTION_HULL_CORE surfaces in crowd ranges without a second rigid cohort submission', async () => {
  const f = await fixture();
  let secondWriter;
  try {
    const crowd = createCrowdDraw(f.scene);
    f.owner._crowdDraw = crowd;
    f.owner._presentationWorld = createPresentationWorld();
    f.owner._presentationHandleScratch = {};
    f.owner._entityFrame = createRenderEntityFrame();
    for (const record of f.records) {
      const entity = f.state.entities.get(record.id);
      f.owner._presentationWorld.allocateEntity(entity);
      assert.equal(f.owner._bindPresentationMesh(entity, record.root), true);
    }
    const ticket = crowd.prepareHulls([], { world: f.state.world, run: f.state.run });
    await ticket.ready;
    const syncCrowd = () => {
      f.scene.updateMatrixWorld(true);
      beginRenderEntityFrame(f.owner._entityFrame);
      for (const record of f.records) {
        classifyRenderEntity(f.owner._entityFrame, f.state.entities.get(record.id), record.root);
      }
      return crowd.sync(f.owner._entityFrame.records, null, null, f.state);
    };
    const stats = syncCrowd();
    assert.ok(stats.instances >= f.records.length * ROLES.length);
    for (const record of f.records) {
      assert.ok(record.cold.every(leaf => leaf.layers.mask === 0 && crowd.shares(leaf)),
        'Ashline Rig/Dart cold surfaces seat in retained crowd ranges');
      assert.ok(record.cold.every(leaf => isRigidOpaqueDefaultCohortSource(f.owner, leaf) === false),
        'crowd-owned Ashline parts are refused by the default rigid cohort');
    }
    // Even if the legacy default rigid cohort is manually armed, it never claims crowd-owned Ashline parts.
    f.owner._enableRigidOpaqueBatch(true);
    await f.owner._syncRigidOpaqueBatchProbe();
    assert.equal(batches(f.scene).length, 0, 'no legacy rigid batch forms alongside crowdDraw');
    assert.equal(f.owner.getRigidOpaqueBatchDiagnosticsForBench().instances, 0);

    // Native motion bank writes update the retained crowd carrier pose cleanly.
    const record = f.records[0], source = record.cold[0];
    const before = source.matrixWorld.clone();
    record.motion.handleEvent('ship:boostStart', {}, 0);
    record.motion.update(0.31);
    syncCrowd();
    assert.notDeepEqual(source.matrixWorld.elements, before.elements);
    const carriers = f.scene.children.filter(node => node.isInstancedMesh || node.isBatchedMesh);
    const mat = new THREE.Matrix4();
    const matched = carriers.some(carrier => {
      const n = carrier.isBatchedMesh ? carrier.maxInstanceCount : carrier.count;
      for (let i = 0; i < n; i++) {
        if (carrier.isBatchedMesh && !carrier.getVisibleAt(i)) continue;
        carrier.getMatrixAt(i, mat);
        if (mat.elements.every((v, axis) => Math.abs(v - source.matrixWorld.elements[axis]) < 1e-5)) return true;
      }
      return false;
    });
    assert.ok(matched, 'crowd carrier tracks the live native motion pose');

    // Public picking returns the canonical live ship and authored leaf.
    const point = source.getWorldPosition(new THREE.Vector3());
    const camera = new THREE.PerspectiveCamera(60, 4 / 3, 0.1, 500);
    camera.position.copy(point).add(new THREE.Vector3(0, 0, 50));
    camera.lookAt(point);
    camera.updateMatrixWorld(true);
    const picker = createWorldObjectPicker({
      state: f.state, getCamera: () => camera, getMeshes: () => f.owner._meshes,
      getScene: () => f.scene, getViewport: () => ({ width: 800, height: 600 }),
    });
    const picked = picker.pick(400, 300);
    assert.equal(picked?.entity.id, record.id);
    assert.ok(record.root.getObjectById(picked.leaf.id));

    // A second overlapping motion writer restores direct appearance.
    const peer = f.records[1];
    secondWriter = bindInstanceMotion(peer.packageRoot, peer.loaded, {
      sourceAssetId: peer.sourceId, packageIdentity: peer.identity, residencyOwner: peer.root,
    });
    peer.root.userData.authoredMotionControllers.push(secondWriter);
    syncCrowd();
    assert.ok(peer.cold.every(leaf => leaf.layers.mask === 1),
      'overlapping motion writers restore direct appearance on the crowd path');

    ticket.release();
    crowd.dispose();
  } finally {
    secondWriter?.dispose();
    f.dispose();
  }
});
