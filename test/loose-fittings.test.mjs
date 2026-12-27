import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { lookupAsset } from '../src/render/assetIndex.js';
import { prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { attachDamageStateDriver } from '../src/render/ships/shipDamage.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

// Fitting counts per released tier. A stripped LOD must never borrow a
// different part (particularly the Mule's turret) to stand in for a mast.
const hulls = [
  ['ranger', 'TANK', [-1.2, .2, -1.04], [2, 2, 0]],
  ['atlas', 'CRANE', [-2.05, 1.2, 0], [3, 3, 0]],
  ['ironback', 'HOPPER', [1.95, 1.78, 0], [2, 2, 2]],
  ['mule', 'MAST', [2.2, 1.55, 1.12], [1, 0, 0]],
  ['pelican', 'MAST', [-3, 1.6, .7], [2, 2, 0]],
];

async function releaseHull(t, hull, lod) {
  const file = hull + '_production_v1' + (lod ? '_lod' + lod : '');
  const asset = lookupAsset('assets/ships/release/parts/wholeships/' + file + '.glb');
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
  const instance = pkg.createInstance({ name: 'RenderPackage_Hull_' + asset.runtimeAssetId });
  t.after(() => instance.dispose());
  instance.root.updateMatrixWorld(true);
  return instance.root;
}

for (const [name, hook, pin, counts] of hulls) {
  for (const [lod, count] of counts.entries()) {
    test(name + ' LOD' + lod + ' hinges only the fitted ' + hook + ' before shedding and repair', async t => {
      const root = await releaseHull(t, name, lod);
      const secondary = [], moving = [], fixed = [];
      root.traverse(node => {
        if (!node.isMesh && !node.name.startsWith('SOCKET_')) return;
        const part = node.isMesh && node.userData.spacefaceTags?.damageRole === 'secondary';
        if (part) secondary.push(node);
        const loose = part && node.name.includes('_HOOK_SECONDARY_' + hook + '_');
        if (loose) node.parent.matrixAutoUpdate = false;
        (loose ? moving : fixed).push({ node, world: node.matrixWorld.clone(),
          geometry: node.geometry, material: node.material });
      });
      assert.equal(moving.length, count);
      attachDamageStateDriver(root, root, { secondary });
      const tick = hull => {
        root.userData.updateDamageState({ hull, hullMax: 100, id: 4 }, 0);
        root.updateMatrixWorld(true);
        for (const { node, world } of fixed) assert.ok(node.matrixWorld.equals(world), node.name);
        for (const node of secondary) assert.equal(node.visible, hull > 30, node.name);
        for (const { node, world, geometry, material } of moving) {
          assert.equal(node.geometry.id, geometry.id);
          assert.equal(node.material.id, material.id);
          if (hull > 60) assert.ok(node.matrixWorld.equals(world), node.name);
        }
      };
      tick(100);
      let lastAngle = 0;
      for (const hull of [60, 45, 31]) {
        tick(hull);
        let transform;
        for (const { node, world } of moving) {
          const delta = node.matrixWorld.clone().multiply(world.clone().invert());
          if (transform) {
            assert.ok(delta.elements.every((v, i) => Math.abs(transform.elements[i] - v) < 1e-6), node.name);
          }
          transform = delta;
        }
        if (!transform) continue;
        const anchor = new THREE.Vector3(...pin);
        assert.ok(anchor.clone().applyMatrix4(transform).distanceTo(anchor) < 1e-6);
        const angle = new THREE.Quaternion().setFromRotationMatrix(transform).angleTo(new THREE.Quaternion());
        assert.ok(angle > lastAngle);
        lastAngle = angle;
      }
      tick(30);
      tick(45);
      tick(100);
    });
  }
}
