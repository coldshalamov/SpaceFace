import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { lookupAsset } from '../src/render/assetIndex.js';
import { assembleRenderPackageRecord, prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { createCrowdDraw } from '../src/render/instanceLayer/bodyArchetypes.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

test('the stranded bridge remains the same physical target across opening id changes', async () => {
  const { wreckPackagedFile } = await import('../src/render/visualFactory.js');
  for (const id of [2, 334, 501, 749]) {
    const data = { parentType: 'ship', rescue: true, rescueRole: 'derelict', kind: 'derelict' };
    assert.equal(wreckPackagedFile({ type: 'wreck', id, data }),
      'places/place_aftermath_aft_cockpit_section.glb');
  }
});

async function shippedCargo(t) {
  const asset = lookupAsset('assets/ships/release/parts/places/place_aftermath_aft_cargo_module.glb');
  const metadata = JSON.parse(readFileSync(new URL('../' + asset.metadataUrl, import.meta.url)));
  const loader = createRenderPackageLoader({
    loadGlb: async () => {
      const { bytes } = readRenderPackage(asset.key);
      const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      parser.register(() => ({ name: 'KHR_texture_basisu', loadTexture: async () => new THREE.Texture() }));
      return parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    },
    prepareDecoded: (gltf, pkg, url, plan) => prepareRenderPackageBlueprint(asset, gltf, pkg, { plan }),
  });
  t.after(() => loader.dispose());
  const pkg = await loader.load(metadata, { expectedContentHash: asset.hash });
  return assembleRenderPackageRecord(pkg, asset.sourceUrl, asset.assetId);
}

test('ledger wrecks draw each visible cargo surface once without a journal slot', async t => {
  const cargo = await shippedCargo(t);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1000);
  camera.position.z = 128;
  camera.updateMatrixWorld();
  let admit;
  const admission = new Promise(resolve => { admit = resolve; });
  const crowd = createCrowdDraw(scene, { onMeshCreated: () => admission });
  t.after(() => crowd.dispose());
  const ledger = new Map();
  const state = { world: { enterSerial: 5, farActors: { byId: ledger } }, run: {}, entities: new Map(),
    render: { camera, meshes: new Map() } };
  const records = [672, 678, 674].map((id, i) => {
    const mesh = new THREE.Group();
    const entity = { id, type: 'wreck', alive: true, collides: true, farResident: true, mesh };
    state.render.meshes.set(id, mesh);
    ledger.set(id, entity);
    mesh.position.x = (i - 1) * 25;
    Object.assign(mesh.userData, { kind: 'wreck', presentationEntityId: id, presentationOccupantGeneration: null });
    scene.add(mesh);
    // The authored group arrives after the first bind. Its graft invalidates
    // the actor even though the next journal sample will not include this id.
    crowd.bind(mesh, state.world, id, null, 'wreck', state.run);
    // Two joined hoppers keep the partial culling case. Each whole
    // hopper now has one continuous surface, even with ore in the well.
    for (const x of [-15, 15]) {
      const hopper = cargo.renderPackage.createFlightInstance().root;
      hopper.position.x = x;
      mesh.add(hopper);
    }
    mesh.userData.authoredAssetState = 'authored';
    mesh.userData.authoredVisualRoot = cargo.assetId;
    const parts = [];
    mesh.traverse(node => { if (node.isMesh) parts.push(node); });
    return { mesh, entity, parts };
  });
  function draw(view = []) {
    scene.updateMatrixWorld(true);
    const stats = crowd.sync(view, [], null, state);
    crowd.finish();
    return stats;
  }
  const [first, second] = records;
  const count = first.parts.length;
  assert.equal(draw().instances, 0);
  assert.ok(records.every(r => r.parts.every(part => part.layers.mask === 1)), 'keep source draws during admission');
  admit();
  await admission;
  const initial = draw();
  assert.equal(count, 2, 'one material per loaded hopper');
  assert.equal(initial.instances, 3 * count);
  assert.equal(initial.drawCalls, 1, 'all six loaded hoppers share the same material and buffers');
  assert.ok(records.every(r => r.parts.every(part => part.layers.mask === 0)));
  assert.equal(draw(records).instances, 3 * count, 'view re-entry must not double-submit');

  first.mesh.position.x = -80;
  const clipped = draw();
  const frustum = new THREE.Frustum().setFromProjectionMatrix(
    new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
  const visible = first.parts.filter(part => frustum.intersectsObject(part));
  assert.ok(visible.length && visible.length < count, 'fixture crosses the camera edge');
  assert.equal(clipped.instances, 2 * count + visible.length);
  for (const part of first.parts) assert.equal(part.layers.mask, visible.includes(part) ? 0 : 1);

  first.mesh.position.x = 0;
  state.entities.set(second.entity.id, { id: second.entity.id, occupantGeneration: 1 });
  assert.equal(draw().instances, 2 * count, 'promotion releases the old far body');
  assert.ok(second.parts.every(part => part.layers.mask === 1));
  state.entities.clear();
  ledger.set(second.entity.id, { ...second.entity });
  assert.equal(draw().instances, 2 * count, 'an id reused for a new ledger row cannot borrow old parts');
  crowd.bind(second.mesh, state.world, second.entity.id, null, 'wreck', state.run);
  assert.equal(draw().instances, 3 * count, 'explicitly rebound same-id replacement can draw again');
  assert.ok(records.every(r => r.entity.collides && r.entity.mesh === r.mesh));
});
