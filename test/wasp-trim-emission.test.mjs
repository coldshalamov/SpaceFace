import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { applyAuthoredMaterialProfile } from '../src/render/authoredMaterialProfiles.js';
import { calibrateWaspTrimEmission } from '../src/render/waspTrimEmission.js';
import { paletteFor, sharedMaterialFor, wholeShipVisualForEntity } from '../src/render/partsLibrary.js';
import { createGameState } from '../src/core/gameState.js';
import { TRAFFIC_ROLES } from '../src/data/trafficPresentationReads.js';
import { makeEnemySpawnSpec } from '../src/systems/enemySpawnSpec.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { factionHullFor, traffic } from '../src/systems/traffic.js';

const assetId = 'SF_WASP_PRODUCTION_V1';
const cyanName = 'Material_Emissive_Cyan';
async function decode(key, sourcePath = null) {
  await MeshoptDecoder.ready;
  const base = `assets/ships/release/render-packages/${key}/`;
  const bytes = await readFile(sourcePath || base + 'render.glb');
  const length = bytes.readUInt32LE(12);
  const json = JSON.parse(bytes.toString('utf8', 20, 20 + length));
  json.extensionsRequired = (json.extensionsRequired || []).filter(x => x !== 'KHR_texture_basisu');
  let chunk = Buffer.from(JSON.stringify(json));
  chunk = Buffer.concat([chunk, Buffer.alloc((4 - chunk.length % 4) % 4, 0x20)]);
  const header = Buffer.from(bytes.subarray(0, 20)); header.writeUInt32LE(chunk.length, 12);
  const modified = Buffer.concat([header, chunk, bytes.subarray(20 + length)]);
  modified.writeUInt32LE(modified.length, 8);
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  // Real package geometry/material decode; only GPU texture transcoding is stubbed.
  loader.register(parser => ({ name: 'test-placeholder-textures', loadTexture: index => {
    const texture = new THREE.Texture({ width: 1024, height: 1024 });
    parser.associations.set(texture, { textures: index });
    return Promise.resolve(texture);
  } }));
  const gltf = await loader.parseAsync(modified.buffer.slice(modified.byteOffset, modified.byteOffset + modified.byteLength), '');
  const entries = [];
  function append(source, parentIndex = -1) { const index = entries.length; entries.push({ source, parentIndex }); for (const c of source.children) append(c, index); }
  append(gltf.scene);
  return { gltf, plan: { entries }, metadata: JSON.parse(await readFile(base + 'render-package.json', 'utf8')) };
}

async function fittedHull(entity, key) {
  const selection = wholeShipVisualForEntity(entity);
  const { gltf, plan, metadata } = await decode(key);
  const pilot = { assetId: metadata.assetId, runtimeAssetId: selection.assetId,
    sourceUrl: 'assets/ships/release/parts/' + selection.file, slot: 'hull' };
  const result = prepareRenderPackageBlueprint(pilot, gltf, metadata, { plan });
  return name => {
    const part = result.primitives.find(p => (p.material.userData.spacefaceAuthoredMaterialName || p.material.name) === name);
    assert.ok(part, key + ' has ' + name);
    return { part, material: sharedMaterialFor(part.material, part.tags, paletteFor(entity)) };
  };
}

const pilotShip = id => ({ type: 'ship', isPlayer: true, team: 0, data: { defId: 'ship_' + id } });
test('the assembled starter hulls carry baked recesses and exposed surfaces through package decoding', async () => {
  for (const id of ['kestrel', 'wasp', 'mule', 'saucer']) {
    const key = id === 'kestrel' || id === 'wasp' ? id : id + '-production-v1';
    const mount = await fittedHull(pilotShip(id), key);
    const { geometry } = mount('Material_Hull').part;
    const field = geometry.getAttribute('sfHullPosition');
    assert.equal(field?.itemSize, 4, id + ' needs a fresh bake from tools/art/bake-hull-cavities.mjs');
    assert.equal(field.count, geometry.attributes.position.count);
    let dark = 0, open = 0;
    for (let j = 0; j < field.count; j++) {
      const blocked = -field.getW(j);
      assert.ok(blocked >= 0 && blocked <= 1);
      if (blocked > 0.6) dark++;
      if (blocked < 0.2) open++;
    }
    assert.ok(dark && open, id + ' should retain contact shadows and open paint');
  }
});

test('the dead hulk keeps its rib shadows when its visible level of detail changes', async () => {
  const { gltf, plan, metadata } = await decode('dead-hulk');
  const pilot = { assetId: metadata.assetId, runtimeAssetId: 'place_dead_hulk',
    sourceUrl: 'assets/ships/release/parts/places/place_dead_hulk.glb', slot: 'place' };
  const prepared = prepareRenderPackageBlueprint(pilot, gltf, metadata, { plan });
  for (const level of [0, 1, 2]) {
    const panel = prepared.primitives.find(p => p.name === `LOD${level}_deadmetal`);
    const field = panel?.geometry.getAttribute('sfHullPosition');
    assert.equal(field?.itemSize, 4);
    assert.ok(field.array.some((v, i) => i % 4 === 3 && v < -.55));
  }
});

test('the four opening hulls keep dark glass and their own moving specular response', async () => {
  const glass = {};
  for (const id of ['kestrel', 'wasp', 'mule', 'hornet']) {
    const key = id === 'kestrel' || id === 'wasp' ? id : id + '-production-v1';
    const mount = await fittedHull(pilotShip(id), key);
    const canopy = glass[id] = mount('Material_Canopy').material;
    assert.equal(canopy.transmission, 0);
    assert.ok(canopy.color.r < 0.1 && canopy.color.b < 0.12);
    if (id === 'wasp') {
      const { material: trim, part } = mount(cyanName);
      assert.ok(trim.emissiveIntensity > 0 && trim.emissiveIntensity < 0.62);
      assert.ok(trim.emissive.equals(part.material.emissive));
      assert.ok(trim.emissiveIntensity < part.material.emissiveIntensity);
    }
  }
  assert.ok(glass.kestrel.roughness < glass.wasp.roughness && glass.wasp.roughness < glass.mule.roughness);
  assert.ok(glass.kestrel.specularColor.b > glass.kestrel.specularColor.r);
  assert.ok(glass.hornet.specularColor.r > glass.hornet.specularColor.b);
});

test('Corsair deck and Lancer nose use fitted geometry without leaking onto a pilot Wasp', async () => {
  for (const [id, key, kind] of [['lancer_sniper', 'wasp', 11], ['corsair_raider', 'ashline-rig-corsair-blade', 12]]) {
    const entity = { team: 1, type: 'ship', data: { lootTableId: id }, radius: 16 };
    const mount = await fittedHull(entity, key);
    const { material, part } = mount('Material_Hull');
    const position = part.geometry.getAttribute('sfHullPosition');
    assert.equal(position.count, part.geometry.getAttribute('position').count);
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.sfLayoutKind.value, kind);
    assert.ok(shader.uniforms.sfHullSize.value.x > 1);
    assert.ok(shader.uniforms.sfLayoutStrength.value > 0);
    assert.equal(mount('Material_Hull').material, material);
    if (id === 'lancer_sniper') {
      const hero = sharedMaterialFor(part.material, part.tags, paletteFor(pilotShip('wasp')));
      assert.notEqual(hero, material);
      assert.notEqual(hero.userData.spacefaceHullLayout?.kind, kind);
    }
  }
});
function trafficHull(role, factionId) {
  const owner = Object.assign(Object.create(traffic), { state: createGameState(802) });
  const def = TRAFFIC_ROLES[role];
  const ship = makeShipEntitySpec(factionHullFor(def.ship, factionId, () => 0), {
    team: def.team, factionId, pos: { x: 19, z: 31 },
  });
  owner._stampTrafficDurableIdentity(ship, 'sector_helios_prime', role, def, 0);
  return ship;
}

test('traffic uses the cargo boxes, dull ore machinery, torn Rig prongs and paired inspection bands', async () => {
  const span = await fittedHull(trafficHull('hauler', 'faction_scn'), 'helios-span');
  const trader = await fittedHull(trafficHull('hauler', 'faction_mts'), 'helios-span-mts');
  const barge = await fittedHull(trafficHull('ore_carrier', 'faction_scn'), 'ore-barge');
  const pirate = await fittedHull(makeEnemySpawnSpec('reaver_pirate', 2, { x: 0, z: 0 }), 'ashline-rig');
  const patrol = await fittedHull(makeEnemySpawnSpec('patrol_lawman', 4, { x: 0, z: 0 }), 'hornet-scn-interdictor');
  const machinery = barge('Material_Mechanical');
  const wear = machinery.material.userData.spacefaceHullWear;
  assert.equal(wear.classId, 'hitch');
  assert.equal(wear.texture, barge('Material_Hull').material.userData.spacefaceHullWear.texture);
  assert.ok(wear.strength > 0 && machinery.material.roughness >= 0.78);
  assert.ok(machinery.material.envMapIntensity < machinery.part.material.envMapIntensity);
  assert.equal(barge('Material_Canopy').material.userData.spacefaceHullWear, undefined);
  assert.equal(span('Material_Armor').material.userData.spacefaceHullLayout, undefined);
  assert.equal(trader('Material_Mechanical').material.userData.spacefaceHullLayout, undefined);
  const inspect = (mount, name, kind) => {
    const { part, material } = mount(name);
    const shader = { ...THREE.ShaderLib.standard, uniforms: {} };
    material.onBeforeCompile(shader);
    assert.equal(shader.uniforms.sfLayoutKind.value, kind);
    assert.equal(part.geometry.attributes.sfHullPosition.count, part.geometry.attributes.position.count);
    assert.equal(material.map, part.material.map);
    assert.equal(material, mount(name).material);
  };
  inspect(span, 'Material_Hull', 13);
  inspect(span, 'Material_Armor_box', 13);
  // The fitted Meridian Span folds its boxes and gold bands into one shell draw
  // (e1f3d1bbff). The straps cross that shell and each surface keeps its own paint.
  inspect(trader, 'Material_Hull', 13);
  const shell = trader('Material_Hull');
  assert.equal(shell.material.vertexColors, true);
  const tones = new Set(), rgb = shell.part.geometry.attributes.color;
  for (let i = 0; i < rgb.count; i++) tones.add([rgb.getX(i), rgb.getY(i), rgb.getZ(i)].map(v => v.toFixed(2)).join());
  assert.ok(tones.size >= 4, 'ivory, gold, box bronze and teal stay distinct in the shared draw: ' + [...tones]);
  inspect(pirate, 'Material_Hull', 14);
  // Only the canvas is stubbed. Admission must have a real Concord
  // sheet before it adds the paired wing bands.
  const previous = globalThis.document;
  try {
    const ctx = new Proxy({ measureText: () => ({ width: 10 }) },
      { get: (target, key) => key in target ? target[key] : () => {} });
    globalThis.document = { createElement: () => ({ getContext: () => ctx }) };
    inspect(patrol, 'Material_Hull', 15);
    assert.equal(patrol('Material_Hull').material.userData.spacefaceHullStencils.decalId, 'concord');
  } finally {
    if (previous === undefined) delete globalThis.document;
    else globalThis.document = previous;
  }
});

test('actual authored base Wasp source uses the same calibrated blueprint response', async () => {
  const sourceUrl = 'assets/ships/parts/wholeships/wasp_production_v1.glb';
  const { gltf } = await decode('wasp', sourceUrl);
  const pilot = { assetId: 'sf.render.wasp', runtimeAssetId: assetId, sourceUrl, slot: 'hull' };
  // No runtime table: exercises compileBlueprint, also used by development source loads.
  const prepared = prepareRenderPackageBlueprint(pilot, gltf, {});
  const cyan = prepared.primitives.find(p => (p.material.userData.spacefaceAuthoredMaterialName || p.material.name) === cyanName)?.material;
  assert.ok(cyan);
  assert.equal(cyan.userData.spacefaceAuthoredEmissiveIntensity, .75);
  assert.ok(Math.abs(cyan.emissiveIntensity - 1.65) < 1e-9);
  assert.deepEqual(cyan.emissive.toArray(), [.11443537473678589, .8069522380828857, 1]);
  prepareRenderPackageBlueprint(pilot, gltf, {});
  assert.ok(Math.abs(cyan.emissiveIntensity - 1.65) < 1e-9);
  // A real 1px paint map still has to pass the source colour and format checks.
  const beacon = gltf.scene.getObjectByName('LOD0_Lights_Amber_beacon').material;
  assert.equal(beacon.map.isSpacefaceNeutralMap, true);
  beacon.map = new THREE.DataTexture(new Uint8Array([23, 4, 7, 255]), 1, 1);
  assert.throws(() => prepareRenderPackageBlueprint(pilot, gltf, {}),
    /LOD0_Lights_Amber_beacon" baseColor map is not tagged sRGB/);
});
for (const [lod, key] of ['wasp', 'wasp-production-v1-lod1', 'wasp-production-v1-lod2'].entries()) {
  test(`real packaged LOD${lod} admission quarters only cyan and survives reprofiling`, async () => {
    const { gltf, plan, metadata } = await decode(key);
    const originals = new Map();
    gltf.scene.traverse(o => { if (o.material) originals.set(o.material, { clone: o.material.clone(), geometry: o.geometry }); });
    const pilot = { assetId: metadata.assetId, runtimeAssetId: assetId, sourceUrl: `assets/ships/release/parts/wholeships/wasp_production_v1${lod ? '_lod' + lod : ''}.glb`, slot: 'hull' };
    const prepared = prepareRenderPackageBlueprint(pilot, gltf, metadata, { plan });
    const materials = new Set(prepared.primitives.map(p => p.material));
    let cyan;
    for (const material of materials) {
      const name = material.userData.spacefaceAuthoredMaterialName || material.name;
      const original = originals.get(material)?.clone;
      if (!original) continue; // Canopy construction intentionally replaces its material.
      applyAuthoredMaterialProfile(original, material.userData.spacefaceMaterialRole, { assetId, slot: 'hull', bounds: metadata.runtime.bounds, allowTextures: true });
      if (name === cyanName) {
        cyan = material;
        assert.ok(Math.abs(material.emissiveIntensity - original.emissiveIntensity * .25) < 1e-9);
        assert.deepEqual(material.emissive.toArray(), original.emissive.toArray());
        assert.equal(material.userData.spacefaceAuthoredEmissiveIntensity, .75);

        const hook = material.onBeforeCompile;
        assert.equal(calibrateWaspTrimEmission(material, assetId), false);
        assert.equal(material.onBeforeCompile, hook);
      } else {
        assert.equal(material.emissiveIntensity, original.emissiveIntensity, name);
        assert.deepEqual(material.emissive.toArray(), original.emissive.toArray(), name);
      }
    }
    assert.ok(cyan);
    const intensity = cyan.emissiveIntensity;
    applyAuthoredMaterialProfile(cyan, 'signal', { assetId, slot: 'hull' });
    assert.equal(calibrateWaspTrimEmission(cyan, assetId), false);
    assert.equal(cyan.emissiveIntensity, intensity);
    const twice = prepareRenderPackageBlueprint(pilot, gltf, metadata, { plan });
    assert.ok(twice.primitives.some(p => p.material === cyan));
    assert.equal(cyan.emissiveIntensity, intensity);
  });
}
function fixture() {
  const m = new THREE.MeshStandardMaterial(); m.name = cyanName;
  m.emissive.setRGB(.11443537473678589, .8069522380828857, 1); m.emissiveIntensity = 6.6;
  m.userData = { forgeShip: 'wasp', forgeFinish: 'glow_cyan', spacefaceAuthoredEmissiveIntensity: 3 };
  return m;
}
test('variant identities, other materials, changed color and future native quarter exports are excluded', () => {
  for (const mutate of [m => m.name = 'Material_Thruster', m => m.userData.forgeShip = 'wasp_free_militia', m => m.emissive.r = .2,
    m => m.userData.spacefaceAuthoredEmissiveIntensity = 1, m => m.userData.spacefaceAuthoredEmissiveIntensity = .75]) {
    const m = fixture(); mutate(m); assert.equal(calibrateWaspTrimEmission(m, assetId), false); assert.equal(m.emissiveIntensity, 6.6);
  }
  const m = fixture(); assert.equal(calibrateWaspTrimEmission(m, 'SF_WASP_FREE_MILITIA'), false); assert.equal(m.emissiveIntensity, 6.6);
});

test('calibration preserves an installed shader hook and program key', () => {
  const m = fixture(), hook = () => {}, key = () => 'existing-material-program';
  m.onBeforeCompile = hook; m.customProgramCacheKey = key;
  assert.equal(calibrateWaspTrimEmission(m, assetId), true);
  assert.equal(m.onBeforeCompile, hook); assert.equal(m.customProgramCacheKey, key);
  assert.equal(m.emissiveIntensity, 1.65);
});

