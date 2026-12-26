import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { lookupAsset } from '../src/render/assetIndex.js';
import { prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { fitMuleRam } from '../src/render/ships/muleRam.js';
import { attachRetroMounts, sharedRetroHardwareMaterial } from '../src/render/thruster/retroMounts.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

async function loadMule(t, suffix) {
  const pilot = lookupAsset('assets/ships/release/parts/wholeships/mule_production_v1' + suffix + '.glb');
  const metadata = JSON.parse(readFileSync(new URL('../' + pilot.metadataUrl, import.meta.url)));
  const loader = createRenderPackageLoader({
    loadGlb: async () => {
      const { bytes } = readRenderPackage(pilot.key);
      const parser = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
      parser.register(() => ({ name: 'KHR_texture_basisu', loadTexture: async () => new THREE.Texture() }));
      return parser.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length), '');
    },
    prepareDecoded: (gltf, pkg, url, plan) => prepareRenderPackageBlueprint(pilot, gltf, pkg, { plan }),
  });
  t.after(() => loader.dispose());
  const pkg = await loader.load(metadata, { expectedContentHash: pilot.hash });
  return () => {
    const instance = pkg.createInstance();
    t.after(() => instance.dispose());
    instance.root.updateMatrixWorld(true);
    return instance.root;
  };
}

function vertices(mesh, visit) {
  const p = mesh.geometry.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) visit(v.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld));
}

function triangles(root) {
  let total = 0;
  root.traverse(o => { if (o.isMesh) total += o.geometry.index.count / 3; });
  return total;
}

const entity = { data: { defId: 'ship_mule' } };
test('armoured retro housings turn with the original apertures and never claim the hot channels', async t => {
  const make = await loadMule(t, '');
  const ship = make();
  const assembly = attachRetroMounts(ship, entity);
  const seats = ['Port', 'Starboard'].map(side => {
    const mesh = assembly.getObjectByName('Retro_Opaque_' + side);
    const socket = assembly.getObjectByName('SOCKET_Retro_' + side);
    const { material, heatMaterial } = socket.userData.retroIris;
    return { mesh, socket, material, heatMaterial, original: mesh.geometry };
  });
  fitMuleRam(ship, ship, entity);
  for (const { mesh, socket, material, heatMaterial, original } of seats) {
    assert.notEqual(mesh.geometry.id, original.id);
    assert.equal(mesh.parent, socket.parent);
    assert.equal(mesh.material, ship.getObjectByName('Mule_RecoveryCoach').material);
    assert.equal(sharedRetroHardwareMaterial(mesh), null);
    assert.equal(socket.userData.retroIris.material, material);
    assert.equal(socket.userData.retroIris.heatMaterial, heatMaterial);
    const pole = socket.position.clone().normalize(), vertex = new THREE.Vector3();
    const p = mesh.geometry.attributes.position;
    let lip = 0;
    for (let i = 0; i < p.count; i++) lip = Math.max(lip, vertex.fromBufferAttribute(p, i).dot(pole));
    assert.ok(lip < socket.position.length() && lip > socket.position.length() * .9);
  }
});

for (const suffix of ['', '_lod1', '_lod2']) {
  test('Mule armor stays on the production pivots and within its triangle budget ' + (suffix || 'LOD0'), async t => {
    const make = await loadMule(t, suffix);
    const ship = make(), twin = make();
    const blade = ship.getObjectByName('MOTION_MULE_BLADE');
    const nav = blade.getObjectByName('LOD0_MOTION_MULE_BLADE_HOOK_NAV_PORT');
    const gun = ship.getObjectByName('SOCKET_Weapon_Front');
    const drive = ship.getObjectByName('LOD0_MOTION_HULL_CORE_HOOK_DRIVE_CORE_1');
    const throttle = drive.material;
    const original = triangles(ship);
    const lanes = blade.children.filter(o => o.isMesh);
    const base = lanes[0].material;
    const stock = lanes[0].geometry;
    fitMuleRam(ship, ship, entity);
    fitMuleRam(ship, ship, entity);
    const coach = ship.getObjectByName('Mule_RecoveryCoach');
    assert.ok(coach?.parent === blade.parent);
    assert.ok(ship.getObjectByName('SOCKET_Weapon_Front') === gun);
    assert.ok(nav.parent === blade);
    assert.ok(drive.material === throttle, 'the existing drive channel still powers the emitters');
    vertices(drive, p => {
      const centre = Math.abs(p.z) < 1.2;
      const r = Math.hypot(p.y - (centre ? -.12 : .42), centre ? p.z : Math.abs(p.z) - 2.25);
      assert.ok(r > (centre ? .55 : .32) && r < (centre ? .9 : .51));
      assert.ok(p.x > (centre ? -8.2 : -6.17), 'the annular seat stays inside the socket');
    });
    assert.ok(triangles(ship) < original);
    assert.equal(twin.getObjectByName(lanes[0].name).geometry.id, stock.id, 'the leased mesh stays intact');
    fitMuleRam(twin, twin, entity);
    assert.equal(twin.getObjectByName(coach.name).geometry.id, coach.geometry.id);
    assert.equal(twin.getObjectByName(coach.name).material.id, coach.material.id);
    assert.equal(base.customProgramCacheKey(), coach.material.customProgramCacheKey());
    assert.ok(coach.material.map.isDataTexture);
    assert.ok(coach.material.emissiveMap.image.data.some((v, i) => i % 4 === 2 && v > 220));
    ship.updateMatrixWorld(true);
    const extent = new THREE.Box3();
    for (const part of [...lanes, coach]) {
      for (const attr of Object.values(part.geometry.attributes)) assert.ok(attr.array.every(Number.isFinite));
      vertices(part, v => {
        extent.expandByPoint(v);
        if (v.x > 6 && Math.abs(v.z) < .6) assert.ok(v.y < 1.88, 'clear the sights and gun');
      });
    }
    assert.ok(Math.abs(extent.max.x - 9.187) < .01, 'centre tooth meets the old striking point');
    assert.ok(extent.max.z <= 5.271 && extent.min.z >= -5.271);
    assert.ok(extent.max.z > 5.18 && extent.min.z < -5.18);
    assert.ok(extent.max.y <= 3.051 && extent.min.y >= -1.464);
    const cheek = lanes[0].getWorldPosition(new THREE.Vector3());
    const cab = coach.getWorldPosition(new THREE.Vector3());
    blade.position.x -= .6;
    assert.ok(Math.abs(lanes[0].getWorldPosition(new THREE.Vector3()).x - cheek.x + .6) < 1e-6);
    assert.ok(coach.getWorldPosition(new THREE.Vector3()).equals(cab));
  });
}
