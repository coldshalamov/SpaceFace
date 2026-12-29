import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { lookupAsset } from '../src/render/assetIndex.js';
import { wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { registerReaverTrim } from '../src/render/ships/reaverPirate.js';
import { makeSwarmStockVisualSpec } from '../src/runtime/representativeCombatActors.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

test('the early Reaver carries its jaws and furnace through all three pooled Rig tiers', async () => {
  const ship = wholeShipVisualForEntity(makeSwarmStockVisualSpec('reaver_pirate'));
  const record = lookupAsset(ship.file);
  assert.equal(record.key, 'ashline-rig');
  const metadata = JSON.parse(readFileSync(new URL('../' + record.metadataUrl, import.meta.url)));
  const { gltf, bytes } = readRenderPackage(record.key);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'KHR_texture_basisu', loadTexture: async () => new THREE.Texture() }));
  registerReaverTrim(loader, metadata);
  const { scene, parser } = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  const added = [0, 0, 0];
  let draws = 0;
  scene.traverse(o => { if (o.isMesh) draws++; });
  assert.equal(draws, gltf.meshes.length);
  for (const row of metadata.runtime.primitives) {
    const mesh = scene.getObjectByName(row.name);
    const { geometry, material } = mesh;
    const source = gltf.meshes[parser.associations.get(mesh).meshes].primitives[0];
    const extra = (geometry.index.count - gltf.accessors[source.indices].count) / 3;
    const match = /^LOD([012])_MOTION_HULL_CORE_(Hull|Lights_Cyan)$/.exec(row.name);
    if (!match) { assert.equal(extra, 0); continue; }
    added[Number(match[1])] += extra;
    const { position, normal } = geometry.attributes;
    assert.ok(position.normalized && position.array instanceof Int16Array);
    const matrix = new THREE.Matrix4().fromArray(row.matrix), p = new THREE.Vector3();
    const bounds = new THREE.Box3();
    for (let i = gltf.accessors[source.attributes.POSITION].count; i < position.count; i++) {
      assert.ok(p.fromBufferAttribute(normal, i).length() > 0.95, row.name);
      bounds.expandByPoint(p.fromBufferAttribute(position, i).applyMatrix4(matrix));
    }
    if (match[2] === 'Hull') {
      // Keep the previous fin envelope and the existing fore/aft collision length.
      assert.ok(bounds.min.z >= -5.15 && bounds.min.z < -5 && bounds.max.z > 4.35 && bounds.max.z <= 4.45);
      assert.ok(bounds.min.x > -8.72 && bounds.max.x < 9.64 && bounds.max.x > 9.4);
    } else {
      assert.ok(bounds.min.x > 5.6 && bounds.max.x < 6.1);
      assert.ok(material.emissive.r > 5 * material.emissive.g);
    }
  }
  // The fight-distance tier keeps every fitted mark; only the far tier is cut down.
  assert.equal(added[1], added[0], added.join('/'));
  assert.ok(added[2] > 0 && added[2] < 350 && added[0] < 1650, added.join('/'));
});

test('the Quiet, Corsair and Hook conversions retain their own paint and profiles', () => {
  for (const suffix of ['quiet', 'corsair-blade', 'hook']) {
    registerReaverTrim({ register: () => assert.fail(suffix) }, { assetId: 'sf.render.ashline-rig-' + suffix });
  }
});
