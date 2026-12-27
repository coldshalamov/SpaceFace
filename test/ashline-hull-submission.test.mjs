import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { bindInstanceMotion, loadMotionBank } from '../src/render/authoredMotion.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { createPresentationWorld } from '../src/render/presentationWorld.js';
import { beginRenderEntityFrame, classifyRenderEntity, createRenderEntityFrame } from '../src/render/renderEntityFrame.js';
import { render as renderSystem } from '../src/render/renderer.js';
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
    _meshes: meshes,
    _entityFrame: { shipAux: records.map(record => ({ mesh: record.root, visible: true, viewCulled: false })) } });
  return { owner, scene, state, records, dispose() {
    for (const record of records) record.motion.dispose();
    scene.traverse(node => { node.geometry?.dispose(); node.material?.dispose(); });
  } };
}

test('Ashline Rig and Dart seat count-one MOTION_HULL_CORE surfaces in crowd ranges', async () => {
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
    }
    // Native motion bank writes update the retained crowd carrier pose cleanly.
    const record = f.records[0], source = record.cold[0];
    // The controller binds the pivot above these fitted surfaces. The
    // steady draw must not poll every paint and parked LOD for a driver.
    let leafPolls = 0;
    for (const leaf of record.cold) Object.defineProperty(leaf.userData, 'authoredMotionControllers', {
      configurable: true, get() { leafPolls++; return undefined; },
    });
    const before = source.matrixWorld.clone();
    record.motion.handleEvent('ship:boostStart', {}, 0);
    record.motion.update(0.31);
    syncCrowd();
    assert.equal(leafPolls, 0);
    for (const leaf of record.cold) delete leaf.userData.authoredMotionControllers;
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

    peer.root.userData.authoredMotionControllers.pop();
    syncCrowd();
    assert.ok(peer.cold.every(leaf => leaf.layers.mask === 0), 'single owner reseats the same hull');
    peer.packageRoot.userData.authoredMotionControllers = [secondWriter];
    syncCrowd();
    assert.ok(peer.cold.every(leaf => leaf.layers.mask === 1), 'also detect an owner on the nested package');

    ticket.release();
    crowd.dispose();
  } finally {
    secondWriter?.dispose();
    f.dispose();
  }
});
