import test from 'node:test';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { bindAuthoredRuntimeTable } from '../src/render/assetLoader.js';
import { registerDriveIris } from '../src/render/ships/driveIris.js';
import { cloneSurfaceSource } from '../src/render/materials/registry.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

const require = createRequire(import.meta.url);

// Retain the shipped geometry, transforms, material assignments and tier
// tables. Only replace the KTX2 decoder, which needs the browser's GPU.
async function decode(key, donor = false) {
  const { bytes } = readRenderPackage(key);
  const metadata = require(`../assets/ships/release/render-packages/${key}/render-package.json`);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  loader.register(() => ({ name: 'KHR_texture_basisu', loadTexture: async () => new THREE.Texture() }));
  registerDriveIris(loader, metadata);
  const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
  const entries = [];
  gltf.scene.traverse(source => entries.push({ source }));
  const cores = metadata.runtime.primitives.filter(p => p.tags.drive === 'core')
    .map(p => entries[p.planIndex].source);
  for (const mesh of cores) assert.equal(mesh.material.emissiveMap, null, 'no extra package image ordinal');
  if (!donor) bindAuthoredRuntimeTable(key, gltf, 'hull', metadata.runtime, { entries });
  return cores;
}

// Compare mapped area against an entire disc per bell. This finds a
// missing auxiliary, two bells spanning one image or a heat seam painted
// with an iris. Decimated ten-sided apertures retain over 93% of a disc.
function checkBores({ geometry, name: meshName }, count, seam, key) {
  const name = key + '/' + meshName;
  const { uv } = geometry.attributes;
  const index = geometry.index.array;
  let area = 0, neutral = 0;
  for (let i = 0; i < index.length; i += 3) {
    const a = index[i], b = index[i + 1], c = index[i + 2];
    const parked = [a, b, c].filter(j => uv.getX(j) === 0 && uv.getY(j) === 0).length;
    if (parked) {
      assert.equal(parked, 3, name);
      neutral++;
      continue;
    }
    area += Math.abs((uv.getX(b) - uv.getX(a)) * (uv.getY(c) - uv.getY(a))
      - (uv.getY(b) - uv.getY(a)) * (uv.getX(c) - uv.getX(a))) / 2;
  }
  if (seam) assert.ok(neutral > 0);
  const discs = area / (Math.PI * (29 / 64) ** 2);
  assert.ok(Math.abs(discs / count - 1) < .10, name + ' mapped area ' + discs);
}

test('Forge apertures reuse one emissive map on the existing drive at each shipped tier', async () => {
  let shared;
  for (const [key, count, levels = 3] of [
    ...Object.entries({ atlas: 4, bastion: 3, colossus: 4, drifter: 3, ironback: 2,
      leviathan: 8, mule: 3, pelican: 3, ranger: 3, warden: 5, kestrel: 1 })
      .flatMap(([name, count]) => ['', '-lod1', '-lod2'].map(suffix =>
        [name + (name === 'kestrel' ? '' : '-production-v1') + suffix, count, 1])),
    ...['towline-mara', 'towline-odo', 'towline-kit', 'sable-patchwork'].flatMap(name =>
      ['', '-lod1', '-lod2'].map(suffix => [name + suffix, name === 'sable-patchwork' ? 3 : 2, 1])),
    ['wasp-free-militia', 3], ['wasp-scn-patrol', 3], ['wasp-mts-escort', 3],
    ['helios-lark', 3], ['helios-arclight', 4], ['helios-cradle', 2], ['helios-cradle-dmc', 2],
    ['helios-span', 3], ['helios-span-dmc', 3], ['helios-span-reach', 3], ['helios-span-mts', 3],
    ['drifter-archive-censor', 3], ['drifter-helix-courier', 3], ['kestrel-understory-growth', 1],
    ['mule-fulfillment-hauler', 3], ['mule-pitborn-junk', 3], ['ironback-pitborn-junk', 2],
    ['ranger-archive-censor', 3], ['ranger-verge-surveyor', 3],
    ['ashline-dart', 1], ['ashline-lode', 4], ['ashline-rig', 2], ['ashline-rig-corsair-blade', 2],
    ['ashline-rig-hook', 2], ['ashline-rig-quiet', 2], ['ashline-choir-bell', 1],
    ['ashline-lode-vael', 4], ['ashline-dart-choir', 1], ['yard-tug', 3],
    ['swarm-anchor', 1], ['swarm-warden', 1], ['swarm-jackal', 2], ['swarm-picket', 2],
    ['wasp', 3, 1], ['wasp-production-v1-lod1', 3, 1], ['wasp-production-v1-lod2', 3, 1],
    ['wasp-quiet-ghost', 3], ['hornet-scn-interdictor', 2], ['hornet-scn-customs-cutter', 2],
    ['hornet-production-v1', 2, 1], ['hornet-production-v1-lod1', 2, 1], ['hornet-production-v1-lod2', 2, 1],
  ]) {
    const cores = await decode(key);
    assert.equal(cores.length, levels, key);
    for (const mesh of cores) {
      checkBores(mesh, count, key.startsWith('ashline-'), key);
      const paint = mesh.material;
      shared ??= paint.emissiveMap;
      assert.equal(shared?.name, 'Forge_drive_iris');
      assert.equal(paint.emissiveMap.uuid, shared.uuid);
      const clone = cloneSurfaceSource(paint);
      assert.equal(clone.emissiveMap.uuid, shared.uuid);
      assert.equal(clone.emissive.getHex(), paint.emissive.getHex());
      assert.equal(clone.emissiveIntensity, paint.emissiveIntensity);
    }
  }
  const { data, width, height } = shared.image;
  assert.equal(data.byteLength, 32768);
  assert.equal(shared.generateMipmaps, true);
  const light = (x, y) => THREE.DataUtils.fromHalfFloat(data[(x + width * y) * 4]);
  assert.equal(light(0, 0), 1);
  assert.ok(light(32, 32) > 4 && light(45, 32) < .1);
  let sum = 0;
  for (let i = 0; i < data.length; i += 4) {
    assert.ok(data[i] === data[i + 1] && data[i] === data[i + 2]);
    sum += THREE.DataUtils.fromHalfFloat(data[i]);
  }
  assert.ok(Math.abs(sum / (width * height) - 1) < .001, 'last mip preserves the authored light');
});

test('bare restore donors recreate identical drive UVs without the runtime texture', async () => {
  const live = await decode('ashline-lode'), fresh = await decode('ashline-lode', true);
  for (let i = 0; i < live.length; i++) {
    assert.deepEqual(fresh[i].geometry.attributes.uv.array, live[i].geometry.attributes.uv.array);
    assert.deepEqual(fresh[i].geometry.index.array, live[i].geometry.index.array);
  }
});

test('an authored picture retains its own UVs and light', () => {
  const scene = new THREE.Group();
  const material = new THREE.MeshStandardMaterial({ emissiveMap: new THREE.Texture() });
  material.userData = { forgeShip: 'ashline_dart', forgeKey: 'glow_drive' };
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(), material);
  mesh.name = 'core';
  scene.add(mesh);
  const row = { name: mesh.name, tags: { drive: 'core' }, matrix: mesh.matrix.elements };
  const before = mesh.geometry.attributes.uv.array.slice();
  const image = material.emissiveMap.uuid;
  registerDriveIris({ register: factory => factory().afterRoot({ scene }) },
    { assetId: 'sf.render.ashline-dart', runtime: { primitives: [row] } });
  assert.deepEqual(mesh.geometry.attributes.uv.array, before);
  assert.equal(material.emissiveMap.uuid, image);
});
