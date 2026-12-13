// Exercise the live totem selector, real release mesh, admission and effect mount.
// This CPU check skips KTX2 image transcode. Pixel acceptance belongs to flight.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { hazardTotemSpawnSpec } from '../src/systems/hazardTotems.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';
import { installHazardTotemVisuals, updateHazardTotemVisuals } from '../src/render/vfx/hazardArcVfx.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { prepareRenderPackageBlueprint, loadAuthoredRenderPackagePilot } from '../src/render/assetLoader.js';
import { getAssetResidency } from '../src/render/residencyManager.js';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const disk = path => readFile(new URL('../' + path, import.meta.url));

for (const [kind, key, fx] of [
  ['arc', 'arc-coil', 'coil-crawl-0'],
  ['fire', 'induction-crucible', 'crucible-coil-neon'],
  ['gravity', 'gravity-core', 'hazard-gravity-dust'],
  ['heat', 'heat-core', 'hazard-heat-glow'],
]) test(kind + ' admits one real body at collision scale and keeps its tell', async t => {
  const entity = { ...hazardTotemSpawnSpec(kind, 'bay', { x: 0, z: 0 }), id: 123, alive: true };
  const vf = installHazardTotemVisuals(installVisualOverrides({
    build() { assert.fail('the generic prop builder must not spend a second package'); },
  }, { releaseMode: true }));
  const scene = new THREE.Scene();
  const renderer = {};
  const root = vf.build(entity);
  scene.add(root);
  const pilot = lookupAsset(root.userData.authoredPackageUrl);
  assert.equal(pilot.key, key);
  assert.equal(pilot.slot, 'place');
  assert.ok(pilot.tris < 3000);
  assert.equal(pilot.sourceSha256, digest(await disk(pilot.sourceUrl)));
  const metadata = JSON.parse(await disk(pilot.metadataUrl));
  const loader = createRenderPackageLoader({
    residency: getAssetResidency(renderer), contentDigest: digest,
    fetchImpl: async url => {
      assert.equal(String(url).replace(/^\.\//, ''), pilot.metadataUrl);
      return { ok: true, json: async () => structuredClone(metadata) };
    },
    loadGlb: async (url, accepted) => {
      const bytes = await disk(pilot.releaseGlb);
      assert.equal(digest(bytes), accepted.render.sha256);
      const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      parser.register(() => ({ name: 'KHR_texture_basisu', loadTexture: () => Promise.resolve(null) }));
      await MeshoptDecoder.ready;
      return parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    },
    prepareDecoded: (decoded, accepted, url, plan) =>
      prepareRenderPackageBlueprint(pilot, decoded, accepted, { renderer, plan }),
  });
  const runtime = { assets: new Map(), failures: new Map(), retiring: false, renderPackages: loader };
  t.after(() => { root.userData.disposeOwned(); root.removeFromParent(); loader.dispose(); });
  const tell = root.getObjectByName(fx);
  assert.ok(tell);
  const load = (url, options) => loadAuthoredRenderPackagePilot(runtime, pilot, url, options);
  assert.equal(await root.userData.requestAuthoredUpgrade(renderer, scene, { loadAuthoredPart: load }), true);
  const body = root.userData.hull;
  assert.equal(body.userData.spacefaceRenderPackage.contentHash, pilot.hash);
  assert.equal(root.children.filter(child => child.userData.scenarioPackagedBody).length, 1);
  const size = new THREE.Box3().setFromObject(body).getSize(new THREE.Vector3());
  assert.ok(Math.abs(Math.max(size.x, size.z, size.y) - 2 * entity.radius) < .05);
  assert.equal(root.getObjectByName(fx), tell);
  assert.equal(tell.visible, true);
  if (kind === 'arc') {
    updateHazardTotemVisuals({ scene, state: { entities: new Map([[123, entity]]) } }, 1, 1 / 60);
    assert.ok(root.userData.hazardCoil.bandMat?.emissiveIntensity > 0);
  }
});
