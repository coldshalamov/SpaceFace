import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { STATION_BY_ID } from '../src/data/sectors.js';
import { makeCatalogStationSpawnSpec } from '../src/systems/catalogStationSpawnSpec.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { assembleRenderPackageRecord, prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { buildPlacePropRootSteps } from '../src/render/partsLibrary.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

async function recordFor(t, file) {
  const pilot = lookupAsset('assets/ships/release/parts/places/' + file + '.glb');
  const metadata = JSON.parse(readFileSync(new URL('../' + pilot.metadataUrl, import.meta.url)));
  const loader = createRenderPackageLoader({
    loadGlb: async () => {
      const { bytes } = readRenderPackage(pilot.key);
      const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      // Keep the exact packaged slots, meshopt geometry and runtime table without a GPU decode.
      parser.register(() => ({ name: 'KHR_texture_basisu', loadTexture: async () => new THREE.Texture() }));
      return parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    },
    prepareDecoded: (gltf, pkg, url, plan) => prepareRenderPackageBlueprint(pilot, gltf, pkg, { plan }),
  });
  t.after(() => loader.dispose());
  const pkg = await loader.load(metadata, { expectedContentHash: pilot.hash });
  return assembleRenderPackageRecord(pkg, pilot.sourceUrl, pilot.assetId, { flightStaticV3: pilot.flightStaticV3 });
}

test('Helios dresses the real market and SCN wheel lanes without repainting other ports or navigational lights', async t => {
  const market = await recordFor(t, 'place_station_trade_hub');
  const wheel = await recordFor(t, 'var_station_trade_hub_scn_overlay_v01');
  const station = makeCatalogStationSpawnSpec(STATION_BY_ID.get('station_helios'), { id: 'sector_helios_prime' },
    { x: 0, z: 0 }, { x: 100, z: 0 });
  function compose(entity) {
    const steps = buildPlacePropRootSteps(entity, market, new THREE.Scene(), null, { overlayRecord: wheel });
    let step = steps.next();
    while (!step.done) step = steps.next();
    const meshes = [];
    step.value.root.traverse(o => {
      if (o.isMesh && o.material?.userData?.forgeKey) meshes.push(o);
    });
    return meshes;
  }
  const control = compose({ ...station, id: 101, data: { ...station.data, stationId: 'elsewhere', sectorId: 'other' } });
  const hub = compose({ ...station, id: 102 });
  assert.equal(hub.length, control.length);
  const teeth = hub.filter(o => o.material.userData.forgeKey === 'paint.tooth');
  const crown = hub.find(o => o.material.userData.forgeKey === 'paint.cap');
  assert.ok(teeth.length && crown);
  const finish = teeth[0].material;
  assert.ok(finish.map.isDataTexture && finish.normalMap.isDataTexture && finish.roughnessMap.isDataTexture);
  assert.equal(finish.roughnessMap.id, finish.metalnessMap.id);
  assert.equal(finish.map.id, crown.material.map.id);
  for (const tooth of teeth) assert.equal(tooth.material.map.id, finish.map.id);
  assert.ok(hub.some(o => o.material.userData.forgeKey === 'glow_amber.floodlamp'));
  for (let i = 0; i < hub.length; i++) {
    const a = hub[i].material;
    const b = control[i].material;
    assert.equal(hub[i].geometry.id, control[i].geometry.id);
    if (a.userData.forgeKey === 'paint.tooth') assert.notEqual(a.map.id, b.map.id);
    if (/^(glow_|stripe|hazard)/.test(a.userData.forgeKey)) {
      assert.ok(a.color.equals(b.color) && a.emissive.equals(b.emissive));
      assert.equal(a.emissiveIntensity, b.emissiveIntensity);
    }
    for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) {
      assert.equal(!!a[slot], !!b[slot], slot);
    }
  }
});
