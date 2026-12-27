import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { foundryPropJobs, packFoundryStatics } from '../src/render/arenaSets/foundrySet.js';

test('Foundry gantries keep the arch open and physically seat the lights at both mounted LODs', async () => {
  const assetId = 'place_maintenance_gantry';
  const pilot = lookupAsset(`assets/ships/release/parts/places/${assetId}.glb`);
  const bytes = readFileSync(new URL('../' + pilot.releaseGlb, import.meta.url));
  const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // The room packer needs the physical meshes but never samples the source maps.
  parser.register(() => ({ name: 'steel', loadMaterial: () => Promise.resolve(new THREE.MeshStandardMaterial()) }));
  const { scene } = await parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
  scene.updateMatrixWorld(true);
  const primitives = [];
  scene.traverse(({ isMesh, name, geometry, material, matrixWorld }) => {
    if (isMesh && name.startsWith('LOD')) primitives.push({
      key: name, name, geometry, material, matrix: matrixWorld.clone(), planIndex: primitives.length,
      tags: { lod: name.slice(0, 4).toLowerCase() },
    });
  });
  const placements = [{ x: 0, y: 0, z: 0, fit: 19.4 }];
  const jobs = foundryPropJobs().filter(([id]) => id === assetId);
  assert.deepEqual(new Set(jobs.map(job => job[3])), new Set(['lod1', 'lod2']));
  for (const [, , name, preferredLod] of jobs) {
    const pack = id => packFoundryStatics([{ record: { assetId: id, primitives }, name, preferredLod, placements }], () => true);
    const original = await pack('unaltered');
    const steel = await pack(assetId);
    assert.ok(steel.index.count < original.index.count);
    assert.ok(steel.boundingBox.equals(original.boundingBox));
    assert.ok(primitives.every(p => p.material.color.getHex() === 0xffffff), 'package tints stay untouched');
    const mesh = new THREE.Mesh(steel);
    const hit = (x, y, z, dx, dy, dz) => new THREE.Raycaster(
      new THREE.Vector3(x, y, z), new THREE.Vector3(dx, dy, dz)).intersectObject(mesh)[0]?.point;
    for (const x of [-1.35, 1.35]) {
      assert.equal(hit(x * .5, 7, -11, 0, 0, 1), undefined, 'open beside the hoist');
      for (const z of [-5.4, 3]) assert.ok(Math.abs(hit(x, 5.76, z - .6, 0, 0, 1)?.z - z) < .15, 'platform seat');
    }
    for (const z of [-6, 0, 6]) assert.ok(hit(.8, .65, z, -1, 0, 0)?.x > .2, 'berth bollard');
    assert.ok(hit(0, 9.76, 10, 0, 0, -1)?.z > 8.8, 'strobe mast');
    assert.ok(Math.abs(hit(.18, 8, -1, 0, 1, 0)?.y - 9.16) < .01, 'cable socket');
    assert.ok(Math.abs(hit(1.65, 8, -2.9, 0, 1, 0)?.y - 9.25) < .01, 'outward rail underside');
    assert.ok(hit(2.5, 5, 4.52, -1, 0, 0).x - hit(2.5, 5, 4.2, -1, 0, 0).x > .05, 'pressed channel');
  }
});
