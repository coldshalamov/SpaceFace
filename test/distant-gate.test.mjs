import assert from 'node:assert/strict';
import { openAsBlob } from 'node:fs';
import metadata from '../assets/ships/release/render-packages/jump-ring/render-package.json' with { type: 'json' };
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { buildAuthoredStationArchetype } from '../src/render/partsLibrary.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { prepareRenderPackageBlueprint, assembleRenderPackageRecord } from '../src/render/assetLoader.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { loadMotionBank } from '../src/render/motionBank.js';
import { releaseStaticBatchGeometryTree } from '../src/render/staticBatchGeometryCache.js';

test('the shipping jump ring keeps its authored moving tips across distance cuts and a close return', async t => {
  const dir = new URL('../assets/ships/release/render-packages/jump-ring/', import.meta.url);
  const binding = lookupAsset(metadata.assetId);
  const geometry = await openAsBlob(new URL(metadata.render.uri, dir));
  const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Keep the shipped geometry, fit and animation. No texture network in this probe.
  parser.register(({ json }) => ({
    name: 'headless-gate',
    loadMaterial(index) {
      return Promise.resolve(new THREE.MeshStandardMaterial({
        name: json.materials[index].name, transparent: json.materials[index].alphaMode === 'BLEND',
      }));
    },
  }));
  const motionBank = await loadMotionBank(metadata.runtime.motionBank,
    async uri => new Response(await openAsBlob(new URL('../' + uri, import.meta.url))));
  const loader = createRenderPackageLoader({
    loadGlb: async () => parser.parseAsync(await geometry.arrayBuffer(), ''),
    prepareDecoded: (decoded, meta, _, plan) => ({
      ...prepareRenderPackageBlueprint(binding, decoded, meta, { plan }), motionBank,
    }),
  });
  t.after(() => loader.dispose());
  const pkg = await loader.load(metadata, { expectedContentHash: binding.hash, expectedRuntimeHash: binding.runtimeHash });
  const record = assembleRenderPackageRecord(pkg, binding.sourceUrl, metadata.assetId, binding);
  // Match a world-spawned gate. The seat has a placeId, but the live entity
  // admitted through the queue carries only an archetype and its dock fit.
  const entity = { id: 416, type: 'station', alive: true, radius: 32, pos: { x: 0, z: 0 },
    data: { isGate: true, archetypeGlb: 'place_gate_jump_ring', dockRadius: 70, placeScale: 5,
      corridorBearingDeg: -32, collisionProxy: 'gate_jump_ring' } };
  const scene = new THREE.Scene();
  const boundary = buildAuthoredStationArchetype(entity, { releaseMode: true, loadAuthoredPart: async () => record });
  scene.add(boundary);
  const receipt = await boundary.userData.requestAuthoredUpgrade({}, scene);
  assert.equal(receipt.error, null);
  assert.equal(receipt.result, true);
  const root = boundary.userData.hull;
  t.after(() => {
    root.userData.detachAuthoredMotion?.();
    releaseStaticBatchGeometryTree(root);
  });
  assert.equal(root.userData.gateDistanceCut, true, root.userData.placeId);
  const camera = new THREE.PerspectiveCamera(50, 16/9, 1, 14000);
  const look = (x, depth) => {
    boundary.position.set(x, 0, -depth);
    scene.userData.updateDistantStations(camera, { width: 1920, height: 1080 });
    const drawn = [];
    root.traverseVisible(node => {
      if (node.isMesh && node.layers.test(camera.layers)) drawn.push(node);
    });
    return drawn;
  };
  const shaded = meshes => meshes.filter(mesh => {
    const attr = mesh.geometry.getAttribute('sfHullPosition');
    if (attr?.itemSize !== 4) return false;
    let open = false, blocked = false;
    for (let i = 0; i < attr.count; i++) {
      const w = attr.getW(i);
      assert.ok(w >= -1 && w <= 0);
      if (w === 0) open = true;
      if (w < -.25) blocked = true;
      if (open && blocked) return true;
    }
    return false;
  });
  const close = look(0, 250);
  assert.ok(shaded(close).length > 1, 'packed armour and mechanical recesses survive real mounting');
  assert.ok(close.some(node => node.name.includes('LOD0_MOTION_GATE_TIP_0')));
  const medium = look(1460, 1900);
  assert.equal(root.userData.authoredLod, 'lod1');
  assert.ok(shaded(medium).length > 1, 'medium machinery retains its own contact shading');
  const far = look(-5500, 7650);
  assert.deepEqual(far.map(node => node.name).sort(), ['Gate_DistantArmour', 'Gate_DistantLamps', 'Gate_EmitterCarriages']);
  const triangles = far.reduce((sum, node) => sum + node.geometry.index.count / 3, 0);
  assert.ok(triangles < 1300);
  const box = new THREE.Box3();
  for (const mesh of far) box.union(mesh.geometry.boundingBox);
  const extent = box.getSize(new THREE.Vector3()).toArray();
  metadata.runtime.bounds.size.forEach((span, i) => {
    assert.ok(Math.abs(span - extent[i]) < .3, 'keep the tower, platforms and power block in the original frame');
  });
  const tips = far.find(node => node.name === 'Gate_EmitterCarriages');
  assert.equal(tips.parent, root.getObjectByName('MOTION_GATE_TIP_0').parent);
  const p = tips.geometry.attributes.position;
  boundary.userData.updateAuthoredMotion(entity, 0, {});
  const rest = p.array.slice();
  boundary.userData.updateAuthoredMotion(entity, 1.5, {});
  assert.notDeepEqual(p.array, rest);
  assert.ok(medium.includes(tips) && medium.length < 16);
  assert.deepEqual(look(0, 250).map(n => n.id), close.map(n => n.id));
  t.diagnostic(`jump ring: ${close.length} close leaves, ${medium.length} medium, ${far.length} distant, ${triangles} distant triangles`);
});
