import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { SHIP_BY_ID } from '../src/data/ships.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { assembleRenderPackageRecord, prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { buildComposedShip } from '../src/render/partsLibrary.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

const def = SHIP_BY_ID.get('ship_drifter');
const leaf = (root, name) => root.getObjectByName('LOD0_MOTION_HULL_CORE_' + name);

async function loadDrifter(t) {
  const asset = lookupAsset('assets/ships/release/parts/wholeships/drifter_production_v1.glb');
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
  const record = assembleRenderPackageRecord(pkg, asset.sourceUrl, asset.assetId);
  const library = new Map([['hull', [record]]]), scene = new THREE.Scene();
  let id = 1;
  return (isPlayer, data) => {
    const owner = new THREE.Group();
    owner.userData.kind = 'ship';
    scene.add(owner);
    const entity = { id: id++, type: 'ship', isPlayer, team: 0, alive: true, radius: def.collisionRadius,
      pos: { x: 0, z: 0 }, data: { defId: def.id, ...data } };
    const ship = buildComposedShip(entity, library, scene, owner, { requiredWholeShip: true });
    owner.add(ship.root);
    ship.root.updateMatrixWorld(true);
    return ship.root;
  };
}

function coreDraws(ship) {
  let draws = 0;
  ship.getObjectByName('MOTION_HULL_CORE').traverse(o => { if (o.isMesh) draws++; });
  return draws;
}

test('the black hearse fits pilot and catalog without repainting the cab or replacing any working part', async t => {
  const make = await loadDrifter(t);
  const pilot = make(true, { fittings: def.stockGuns, appearance: { hullColor: '#7134ab' } });
  const catalog = make(false, { showFittedGuns: true, fittings: def.stockGuns });
  const traffic = make(false, {});
  assert.equal(leaf(pilot, 'Hull').material.color.getHexString(), '7134ab');
  const fitted = leaf(pilot, 'BrushedMetal'), donor = leaf(traffic, 'BrushedMetal');
  assert.equal(fitted.geometry.name, 'Drifter_Blackwing');
  assert.ok(donor.geometry !== fitted.geometry && donor.material !== fitted.material);
  assert.ok(leaf(catalog, 'BrushedMetal').geometry === fitted.geometry);
  assert.ok(leaf(catalog, 'BrushedMetal').material.map === fitted.material.map);
  const intact = donor.material.customProgramCacheKey();
  assert.equal(leaf(catalog, 'BrushedMetal').material.customProgramCacheKey(), intact);
  assert.equal(fitted.material.customProgramCacheKey(), intact + '|sf-plating-breach-1',
    'only the live pilot adds plating damage to the original surface shader');
  assert.ok(fitted.material.map.isDataTexture && fitted.material.map.image.width === 256);
  assert.equal(coreDraws(pilot), coreDraws(traffic));
  assert.ok(fitted.geometry.index.count / 3 < 1700);
  for (const attribute of Object.values(fitted.geometry.attributes)) assert.ok(attribute.array.every(Number.isFinite));
  assert.deepEqual(pilot.userData.fittedGuns.map(gun => gun.defId), def.stockGuns);
  for (const name of ['CANOPY', 'HOOK_ARMOR_WINGLET_Armor_1', 'HOOK_DRIVE_CORE_1',
    'HOOK_NAV_PORT_1', 'HOOK_NAV_STARBOARD_1', 'HOOK_SECONDARY_COMBINED_Mechanical_1']) {
    assert.ok(leaf(pilot, name).geometry === leaf(traffic, name).geometry, name);
  }
  for (const key of ['Engine_Main', 'Trail_Main', 'Trail_Port', 'Trail_Starboard', 'Tether_Massline',
    'Cargo_Ventral', 'Utility_Dorsal', 'Mining_Front', 'RCS_Port', 'RCS_Starboard']) {
    const node = pilot.getObjectByName('SOCKET_' + key);
    assert.ok(node.matrixWorld.equals(traffic.getObjectByName(node.name).matrixWorld), key);
  }
  for (const gun of pilot.userData.fittedGuns) {
    const muzzle = new THREE.Vector3(...gun.tip).multiplyScalar(def.collisionRadius);
    const ray = new THREE.Raycaster(muzzle, new THREE.Vector3(gun.forward[0], 0, gun.forward[1]));
    assert.equal(ray.intersectObject(fitted, false).length, 0, gun.defId);
  }
});
