import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { lookupAsset } from '../src/render/assetIndex.js';
import { prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { hitchUv } from '../src/render/ships/hitchFinish.js';
import { fitHitchTowRig } from '../src/render/ships/hitchTowRig.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

async function releaseHull(t, lod) {
  const file = lod ? 'kestrel_lod' + lod : 'kestrel';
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
  return () => {
    const instance = pkg.createInstance();
    t.after(() => instance.dispose());
    instance.root.updateMatrixWorld(true);
    return instance.root;
  };
}

for (const lod of [0, 1, 2]) {
  test('Hitch fits the existing salvage hardware and preserves damage and motion owners at LOD' + lod, async t => {
    const make = await releaseHull(t, lod);
    const player = make(), npc = make();
    const prefix = 'LOD' + lod + '_';
    const winch = player.getObjectByName(prefix + 'Lights_Cyan');
    const cap = player.getObjectByName(prefix + 'MOTION_KESTREL_ARMOR_CAP_HOOK_ARMOR_PORT_Armor_1');
    const pod = player.getObjectByName(prefix + 'HOOK_SECONDARY_POD_Hull_green_1');
    const leaves = [winch, cap, pod];
    const stock = leaves.map(o => o.geometry);
    const others = [];
    player.traverse(m => { if (m.isMesh && !leaves.includes(m)) others.push([m, m.geometry, m.material]); });
    const pilot = { isPlayer: true, data: { defId: 'ship_kestrel' } };
    fitHitchTowRig(player, player, pilot);
    fitHitchTowRig(player, player, pilot);
    let count = 0, cost = 0;
    player.traverse(m => { if (m.isMesh) count++; });
    assert.equal(count, others.length + 3);
    for (const [m, g, material] of others) {
      assert.equal(m.geometry, g, m.name);
      assert.equal(m.material, material, m.name);
    }
    for (const [i, mesh] of leaves.entries()) {
      assert.notEqual(mesh.geometry.id, stock[i].id);
      assert.equal(mesh.material, winch.material);
      assert.equal(npc.getObjectByName(mesh.name).geometry, stock[i]);
      for (const attr of Object.values(mesh.geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
      cost += mesh.geometry.index.count / 3;
    }
    assert.ok(cost < 2200);
    const base = player.getObjectByName(prefix + 'Armor').material;
    assert.equal(base.customProgramCacheKey(), winch.material.customProgramCacheKey());
    assert.equal(winch.material.map.image.width, 256);
    const pixel = (tile, texture) => {
      const uv = [];
      hitchUv(uv, tile, .5, .5);
      const i = 4 * (Math.floor(uv[1] * 256) * 256 + Math.floor(uv[0] * 256));
      return Array.from(texture.image.data.subarray(i, i + 3));
    };
    assert.ok(pixel('ivory', winch.material.map).every(c => c > 165));
    assert.ok(pixel('wire', winch.material.map)[2] > 70);
    assert.deepEqual(pixel('arc', winch.material.emissiveMap), [15, 188, 214]);
    assert.deepEqual(pixel('stop', winch.material.emissiveMap), [255, 55, 16]);
    assert.deepEqual(pixel('number', winch.material.emissiveMap), [0, 0, 0]);
    if (lod < 2) {
      // This press has four sides. The custody stamp belongs only on the
      // starboard deck face, where the player can actually see the strike.
      const ray = new THREE.Raycaster(new THREE.Vector3(3.09, 4, 4.4), new THREE.Vector3(0, -1, 0));
      const [plate] = ray.intersectObject(winch);
      const center = [];
      hitchUv(center, 'intake', .5, .5);
      assert.ok(plate.uv.distanceTo(new THREE.Vector2(...center)) < .002);
      const [red, green, blue] = pixel('intake', winch.material.map);
      assert.ok(red > 180 && green < 115 && blue < 70);
    }
    const box = new THREE.Box3().setFromObject(winch, true);
    assert.ok(box.min.x > -14.15 && box.max.x < 12.1 && box.max.y < 3.78);
    assert.ok(box.min.z > -6.61 && box.max.z < 6.61);
    if (lod < 2) {
      // At chase distance the six lock lamps must sit flush with the circular
      // bell. A rectangular end cap used to show just its outside corner.
      const { position, uv } = winch.geometry.attributes;
      const p = new THREE.Vector3();
      let lamps = 0;
      for (let i = 0; i < position.count; i++) {
        const tile = Math.floor(4 * uv.getX(i)) + 4 * Math.floor(4 * uv.getY(i));
        if (tile !== 9 && tile !== 10) continue;
        p.fromBufferAttribute(position, i).applyMatrix4(winch.matrixWorld);
        if (p.x > -12) continue;
        lamps++;
        assert.ok(p.x < -14.06 && Math.abs(Math.hypot(p.y, p.z) - 2.74) < .09);
      }
      assert.equal(lamps, 6 * 4);
    }
    const podBox = new THREE.Box3().setFromObject(pod, true);
    assert.ok(podBox.max.y < 1.88 && podBox.max.x <= .16 && podBox.min.x > -3.06);
    const before = new THREE.Box3().setFromObject(cap, true);
    const hinge = player.getObjectByName('MOTION_KESTREL_ARMOR_CAP');
    hinge.position.y += .5;
    hinge.updateMatrix();
    player.updateMatrixWorld(true);
    const moved = new THREE.Box3().setFromObject(cap, true);
    assert.ok(Math.abs(moved.max.y - before.max.y - .5) < .0001);
    assert.ok(new THREE.Box3().setFromObject(pod, true).equals(podBox));
    fitHitchTowRig(npc, npc, pilot);
    assert.equal(npc.getObjectByName(winch.name).geometry, winch.geometry);
  });
}
