import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { lookupAsset } from '../src/render/assetIndex.js';
import { prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { fitIronbackCrusher } from '../src/render/ships/ironbackCrusher.js';
import { attachDamageStateDriver } from '../src/render/ships/shipDamage.js';
import { presentAnchor } from '../src/render/vfx/shipTrickVfx.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

async function packageFor(t, file) {
  const record = lookupAsset('assets/ships/release/parts/wholeships/' + file + '.glb');
  const metadata = JSON.parse(readFileSync(new URL('../' + record.metadataUrl, import.meta.url)));
  const loader = createRenderPackageLoader({
    loadGlb: async () => {
      const { bytes } = readRenderPackage(record.key);
      const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      parser.register(() => ({ name: 'KHR_texture_basisu', loadTexture: async () => new THREE.Texture() }));
      return parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    },
    prepareDecoded: (gltf, pkg, url, plan) => prepareRenderPackageBlueprint(record, gltf, pkg, { plan }),
  });
  t.after(() => loader.dispose());
  const pkg = await loader.load(metadata, { expectedContentHash: record.hash });
  return () => {
    const instance = pkg.createInstance();
    t.after(() => instance.dispose());
    instance.root.updateMatrixWorld(true);
    return instance.root;
  };
}
const entity = { id: 1, radius: 24, isPlayer: true, data: { defId: 'ship_ironback' } };
const part = (hull, name) => hull.getObjectByName('LOD0_MOTION_HULL_CORE_' + name);
const production = 'ironback_production_v1';

function checkFeedChutes(ship, cage, lod) {
  const secondary = [];
  ship.traverse(n => {
    if (n.isMesh && n.userData.spacefaceTags?.damageRole === 'secondary') secondary.push(n);
  });
  attachDamageStateDriver(ship, ship, { secondary });
  const cast = new THREE.Raycaster();
  const down = new THREE.Vector3(0, -1, 0);
  for (const hull of [100, 30, 100]) {
    ship.userData.updateDamageState({ id: 1, hull, hullMax: 100 }, 0);
    ship.updateMatrixWorld(true);
    const live = [cage, ...secondary.filter(n => n.visible)];
    for (const side of [-1, 1]) {
      const sample = x => {
        cast.set(new THREE.Vector3(x, 4, side * .78), down);
        return cast.intersectObjects(live, false)[0];
      };
      const bed = sample(2.70), bar = sample(2.39);
      if (hull > 30) {
        for (const hit of [bed, bar]) assert.ok(hit.object.name.includes('HOOK_SECONDARY_HOPPER_'));
        continue;
      }
      assert.equal(bed.object.id, cage.id);
      assert.ok(Math.abs(bed.point.y - 1.27) < .01);
      assert.equal(bar.object.id, cage.id);
      if (lod < 2) assert.ok(bar.point.y > bed.point.y + .15, 'a raised bar crosses the recessed grate');
      const { width, height, data } = cage.material.emissiveMap.image;
      const i = 4 * (Math.floor(bed.uv.y * height) * width + Math.floor(bed.uv.x * width));
      assert.ok(data[i] > 150 && data[i + 1] < 50, 'the surviving grate exposes a hot slot');
    }
  }
}

for (let lod = 0; lod < 3; lod++) {
  test('Ironback LOD' + lod + ' keeps its original carriers and pilot livery', async t => {
    const make = await packageFor(t, production + (lod ? '_lod' + lod : ''));
    const hull = make(), copy = make(), shell = part(hull, 'Hull'), stock = shell.material;
    const cage = part(hull, 'Warning'), shoe = part(hull, 'BrushedMetal');
    const others = [], fitted = [cage, shoe].filter(Boolean);
    hull.traverse(m => { if (m.isMesh && !fitted.includes(m)) others.push([m, m.geometry, m.material]); });
    fitIronbackCrusher(hull, hull, entity);
    fitIronbackCrusher(hull, hull, entity);
    let count = 0, cost = 0;
    hull.traverse(m => { if (m.isMesh) count++; });
    assert.equal(count, fitted.length + others.length);
    for (const [m, geometry, material] of others) {
      assert.equal(m.geometry, geometry, m.name);
      if (m !== shell) assert.equal(m.material, material, m.name);
    }
    assert.notEqual(shell.material, stock);
    assert.equal(shell.material.map, stock.map);
    assert.equal(cage.material.customProgramCacheKey(), stock.customProgramCacheKey());
    assert.equal(cage.material.map.image.width, 512);
    assert.ok(cage.material.emissiveMap.image.data.some((x, i) => i % 4 === 0 && x > 225));
    for (const mesh of fitted) {
      cost += mesh.geometry.index.count / 3;
      assert.equal(mesh.material, cage.material);
      for (const attr of Object.values(mesh.geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
      const box = new THREE.Box3().setFromObject(mesh, true);
      assert.ok(box.min.x >= -9.97 && box.max.x <= 9.95 && box.min.y >= -1.05 && box.max.y < 2.77);
      assert.ok(box.min.z > -3.39 && box.max.z < 3.39);
    }
    assert.ok(cost < 4500);
    checkFeedChutes(hull, cage, lod);
    assert.notEqual(part(copy, 'Warning').geometry, cage.geometry);
    assert.equal(part(copy, 'Hull').material, stock);
    fitIronbackCrusher(copy, copy, { data: { defId: 'ship_ironback', appearance: { hullColor: '#cfcabc' } } });
    assert.equal(part(copy, 'Hull').material, stock);
    assert.equal(part(copy, 'Warning').geometry, cage.geometry);
  });
}

test('a live anchor stroke follows the receipt, keeps authored motion and resets at rest', async t => {
  const make = await packageFor(t, production);
  const ship = make(), boundary = new THREE.Group(), sibling = make();
  boundary.add(ship);
  let authored = 0;
  ship.userData.updateAuthoredMotion = () => { authored++; };
  fitIronbackCrusher(ship, ship, entity);
  fitIronbackCrusher(sibling, sibling, entity);
  const shoe = part(ship, 'BrushedMetal'), other = part(sibling, 'BrushedMetal'), rest = shoe.position.clone();
  const owner = { state: { render: { meshes: new Map([[1, boundary]]) } }, _spawnProjectileTrailStreak() {} };
  const anchor = still => presentAnchor(owner, { still, opacity: 1 }, entity,
    { x: 0, z: 0, speed: 170, dx: 1, dz: 0 });
  const beat = (now, reducedMotion = false) => ship.userData.updateAuthoredMotion(entity, now, { reducedMotion });
  anchor(true);
  beat(0);
  assert.ok(shoe.position.equals(rest));
  anchor(false);
  beat(1);
  beat(1.05);
  assert.ok(shoe.position.x > rest.x + .10 && shoe.position.y < rest.y - .23);
  assert.ok(new THREE.Box3().setFromObject(shoe, true).min.y >= -1.05);
  assert.ok(other.position.equals(rest));
  beat(1.5);
  assert.ok(shoe.position.equals(rest));
  anchor(false);
  beat(2, true);
  assert.ok(shoe.position.equals(rest));
  assert.equal(authored, 5);
});

test('Pitborn salvage has its own authored geometry', async t => {
  const ship = (await packageFor(t, 'ironback_pitborn_junk'))();
  const hardware = part(ship, 'Warning').geometry;
  fitIronbackCrusher(ship, ship, entity);
  assert.equal(part(ship, 'Warning').geometry, hardware);
  assert.equal(ship.getObjectByName('MOTION_HULL_CORE').userData.dropIronbackAnchor, undefined);
});
