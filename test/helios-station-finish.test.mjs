import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { PNG } from 'pngjs';
import { preloadHeliosCladding, preloadWorkshopPlate } from '../src/render/heliosStationFinish.js';
import { APPROACH_YAW } from '../src/render/nocturne/harbourStamp.js';
import { SECTOR_ANCHORS } from '../src/data/sectorAnchors.js';
import { STATION_BY_ID } from '../src/data/sectors.js';
import { makeCatalogStationSpawnSpec } from '../src/systems/catalogStationSpawnSpec.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { assembleRenderPackageRecord, prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { buildPlacePropRootSteps, sharedMaterialFor } from '../src/render/partsLibrary.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

// Exercise the actual release maps through the raster fallback. Both the
// market and the memorial compose against the same three prepared textures.
const loads = [];
const options = {
  async loadTexture(url) {
    loads.push(url);
    const path = url.slice(url.indexOf('/assets/'));
    const { data, width, height } = PNG.sync.read(readFileSync(new URL('..' + path, import.meta.url)));
    return new THREE.DataTexture(data, width, height);
  },
};
const [skin, second] = await Promise.all([preloadHeliosCladding(null, options), preloadHeliosCladding(null, options)]);

test('cladding shares one aligned diffuse, relief and packed material set', () => {
  assert.ok(skin && skin === second);
  assert.equal(loads.length, 3);
  assert.deepEqual([skin.map, skin.normal, skin.orm].map(t => t.image.width), [768, 512, 512]);
  assert.equal(skin.map.colorSpace, THREE.SRGBColorSpace);
  for (const texture of [skin.normal, skin.orm]) {
    assert.equal(texture.colorSpace, THREE.NoColorSpace);
    assert.ok(texture.repeat.equals(skin.map.repeat) && texture.offset.equals(skin.map.offset));
    assert.equal(texture.wrapS, THREE.RepeatWrapping);
    assert.equal(texture.wrapT, THREE.RepeatWrapping);
  }
});

test('service plates reuse the harbour steel on coil jackets and silo cladding, leaving stripes and lamps alone', async t => {
  for (const [file, forgeKey] of [['place_gate_jump_ring', 'paint2'], ['place_station_refinery', 'paint.graphite']]) {
    assert.ok(await preloadWorkshopPlate(null, 'places/' + file + '.glb') === skin);
    const record = await recordFor(t, file);
    const entity = { type: 'station', radius: 38, alive: true,
      data: { placeId: file, archetypeGlb: file, isGate: file === 'place_gate_jump_ring', dockRadius: 55 } };
    const build = buildPlacePropRootSteps(entity, record, new THREE.Scene(), null);
    let step = build.next();
    while (!step.done) step = build.next();
    const surfaces = new Map(), sparse = [], prepasses = new Set();
    step.value.root.traverse(o => {
      if (o.userData?.spacefaceDepthPrepass) prepasses.add(o.geometry);
      else if (o.geometry?.userData?.spacefaceSparseTrim) sparse.push(o);
      const material = o.material, key = material?.userData?.forgeKey;
      if (o.isMesh && key) surfaces.set(key, material);
    });
    assert.ok(sparse.length >= 3 && prepasses.size > 0);
    for (const lamp of sparse) {
      assert.equal(prepasses.has(lamp.geometry), false, lamp.name);
      assert.ok(lamp.material.depthWrite && lamp.castShadow, lamp.name);
    }
    const cover = surfaces.get(forgeKey);
    assert.ok(cover?.map === skin.map, file);
    assert.ok(cover.normalMap === skin.normal);
    assert.ok(cover.metalnessMap === skin.orm);
    assert.ok(cover.roughnessMap === skin.orm);
    assert.notEqual(cover.userData.spacefaceHullStencils?.strength, -1, 'no market shadows on a different port');
    assert.ok(surfaces.has('hazard'));
    for (const [key, material] of surfaces) {
      if (/^(glow_|stripe|hazard|gunmetal)/.test(key)) assert.notEqual(material.map, skin.map);
    }
  }
  for (const file of [null, 'places/place_asteroid_rock_a.glb', 'places/place_station_refinery.png']) {
    assert.equal(preloadWorkshopPlate(null, file), null);
  }
  assert.equal(loads.length, 3);
});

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

test('the apron habitat shares its fitted shell and keeps the cabin lights and solar array intact', async t => {
  const habitat = await recordFor(t, 'place_habitat_pod');
  const scene = new THREE.Scene();
  function compose(placeId) {
    const boundary = new THREE.Group();
    boundary.userData.kind = 'place';
    const entity = { type: 'beacon', radius: 8, data: { placeId } };
    const build = buildPlacePropRootSteps(entity, habitat, scene, boundary);
    let step = build.next();
    while (!step.done) step = build.next();
    const meshes = [];
    step.value.root.traverse(o => { if (o.isMesh) meshes.push(o); });
    return meshes;
  }
  // The same package on an unstyled place is a control for the shared bindings.
  const original = compose('place_control'), a = compose('place_habitat_pod'), b = compose('place_habitat_pod');
  assert.equal(a.length, original.length);
  const shell = original.findIndex(o => o.material.userData.spacefaceAuthoredMaterialName === 'esk_paint_civic_bone');
  assert.ok(shell >= 0);
  for (const [i, before] of original.entries()) {
    if (i === shell) continue;
    assert.equal(a[i].geometry.id, before.geometry.id, before.name);
    assert.equal(a[i].material.id, before.material.id, before.name);
  }
  const { geometry, material } = a[shell], source = original[shell];
  assert.equal(geometry.id, b[shell].geometry.id);
  assert.equal(material.id, b[shell].material.id);
  assert.ok(geometry.index.count <= source.geometry.index.count);
  assert.ok(geometry.index.array.every(index => index < geometry.attributes.position.count));
  geometry.computeBoundingBox();
  assert.ok(geometry.boundingBox.equals(source.geometry.boundingBox));
  assert.ok(material.map.isDataTexture && material.normalMap.isDataTexture);
  assert.equal(material.customProgramCacheKey(), source.material.customProgramCacheKey());
  for (const slot of ['map', 'normalMap', 'aoMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
    assert.equal(!!material[slot], !!source.material[slot], slot);
  }
});

test('Candle Fleet keeps the brighter light in the actual bowl rims and shades the pylons without changing the marker lamps', async t => {
  const fleet = await recordFor(t, 'place_landmark_candle_fleet');
  const entity = { type: 'beacon', radius: 28, data: {
    placeId: 'place_landmark_candle_fleet', poiId: 'poi_memorial', placeTargetRadius: 100,
  } };
  const build = buildPlacePropRootSteps(entity, fleet, new THREE.Scene(), null);
  let step = build.next();
  while (!step.done) step = build.next();
  const live = new Map();
  step.value.root.traverse(o => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.userData.forgeKey) live.set(m.userData.forgeKey, m);
    }
  });
  const original = key => fleet.primitives.find(p => p.material.userData.forgeKey === key).material;
  const glass = live.get('glow_warm'), rim = live.get('glow_amber');
  assert.ok(rim.emissiveIntensity > glass.emissiveIntensity * 5 && glass.emissiveIntensity > 0);
  assert.ok(rim.emissiveIntensity < original('glow_amber').emissiveIntensity);
  assert.ok(live.get('paint').map === skin.map);
  for (const key of ['glow_red', 'glow_green', 'hazard', 'paint.scorch', 'dark']) {
    const source = original(key), fitted = live.get(key);
    assert.ok(fitted.color.equals(source.color), key);
    assert.ok(fitted.emissive.equals(source.emissive), key);
    assert.equal(fitted.emissiveIntensity, source.emissiveIntensity, key);
  }
  // Other landmarks can have exactly the same Forge signal material and palette.
  const source = original('glow_warm');
  const unrelated = source.clone();
  unrelated.userData.forgeShip = 'place_memorial_array';
  const before = sharedMaterialFor(unrelated, {}, {});
  const lens = sharedMaterialFor(source, {}, {});
  assert.ok(lens.emissive.equals(source.emissive));
  assert.ok(lens.emissiveIntensity < before.emissiveIntensity);
  assert.equal(before.emissiveIntensity, source.emissiveIntensity);
  assert.equal(!!lens.emissiveMap, !!before.emissiveMap);
});

test('Helios dresses the real market and SCN wheel lanes without repainting other ports or navigational lights', async t => {
  const market = await recordFor(t, 'place_station_trade_hub');
  const wheel = await recordFor(t, 'var_station_trade_hub_scn_overlay_v01');
  const port = SECTOR_ANCHORS.sector_helios_prime.stations.find(s => s.id === 'station_helios');
  const station = makeCatalogStationSpawnSpec(STATION_BY_ID.get('station_helios'), { id: 'sector_helios_prime' },
    port.pos, { x: 0, z: 0 });
  function compose(entity) {
    const boundary = { userData: { placeId: port.archetypeGlb } };
    const steps = buildPlacePropRootSteps(entity, market, new THREE.Scene(), boundary, { overlayRecord: wheel });
    let step = steps.next();
    while (!step.done) step = steps.next();
    if (entity.data.stationId === 'station_helios') {
      assert.ok(Math.abs(step.value.root.rotation.y - APPROACH_YAW) < 1e-6, 'baked light uses the actual approach yaw');
    }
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
  assert.ok(finish.map === skin.map && finish.normalMap === skin.normal && finish.roughnessMap === skin.orm);
  assert.equal(finish.roughnessMap.id, finish.metalnessMap.id);
  assert.equal(finish.map.id, crown.material.map.id);
  assert.ok(finish.metalness > crown.material.metalness && finish.roughness < crown.material.roughness,
    'the working tooth catches a tighter highlight than the enamel crown');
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
