import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { StationBerthLightLayer } from '../src/render/stationBerthLights.js';
import { createInfrastructureMotionTracker } from '../src/render/infrastructureMotion.js';
import { STATION_BY_ID } from '../src/data/sectors.js';
import { SECTOR_ANCHORS } from '../src/data/sectorAnchors.js';
import { makeCatalogStationSpawnSpec } from '../src/systems/catalogStationSpawnSpec.js';
import { lookupAsset } from '../src/render/assetIndex.js';
import { assembleRenderPackageRecord, prepareRenderPackageBlueprint } from '../src/render/assetLoader.js';
import { createRenderPackageLoader } from '../src/render/renderPackageLoader.js';
import { buildPlacePropRootSteps } from '../src/render/partsLibrary.js';
import { readRenderPackage } from './fixtures/render-package-surface.mjs';

async function releasePart(t, file) {
  const asset = lookupAsset('assets/ships/release/parts/places/' + file + '.glb');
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
  return assembleRenderPackageRecord(pkg, asset.sourceUrl, asset.assetId, { flightStaticV3: asset.flightStaticV3 });
}

function mount(t, id) {
  const sector = id === 'station_helios' ? 'sector_helios_prime' : 'sector_ceres_belt';
  const { pos } = SECTOR_ANCHORS[sector].stations.find(s => s.id === id);
  const station = makeCatalogStationSpawnSpec(STATION_BY_ID.get(id), { id: sector },
    { x: 0, z: 0 }, { x: -pos.x, z: -pos.z });
  station.id = id;
  const root = new THREE.Group();
  station.view = { root };
  const layer = new StationBerthLightLayer();
  t.after(() => layer.dispose());
  return { station, root, layer };
}

async function mountRelease(t, id, overlay) {
  const rig = mount(t, id);
  const { station, root } = rig;
  const main = await releasePart(t, station.data.archetypeGlb);
  const overlayRecord = await releasePart(t, overlay);
  root.userData.placeId = station.data.archetypeGlb;
  const steps = buildPlacePropRootSteps(station, main, new THREE.Scene(), root, { overlayRecord });
  let step = steps.next();
  while (!step.done) step = steps.next();
  root.add(step.value.root);
  return rig;
}

function matrix(mesh, i = 0) {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(i, m);
  return m.premultiply(mesh.matrixWorld);
}

const forward = m => new THREE.Vector3(1, 0, 0).transformDirection(m);
const position = m => new THREE.Vector3().setFromMatrixPosition(m);

test('the assembled Helios market answers the assigned approach on four real mast heads in two draws', async t => {
  const { station, root, layer } = await mountRelease(t, 'station_helios', 'var_station_trade_hub_scn_overlay_v01');
  layer.census([station], 0);
  const seats = layer.currentFixtures();
  assert.equal(seats.length, 4);
  const berth = seats[0], dock = { phase: 'corridor', stationId: station.id, berth };
  const pilot = { x: berth.x - 65, z: berth.z + 90 };
  function draw(at, target, reduced = false, local = pilot) {
    layer.guideApproach(target, pilot, local, 1/60, at, reduced);
    root.updateMatrixWorld(true);
  }
  draw(0, null);
  const dishes = root.getObjectByName('Berth receiver dishes');
  const yokes = root.getObjectByName('Berth receiver yokes');
  assert.equal(dishes.count, 4);
  assert.equal(yokes.count, 4);
  assert.ok(dishes.isInstancedMesh && yokes.isInstancedMesh);
  assert.ok((dishes.geometry.index.count + yokes.geometry.index.count) * 4 / 3 < 3200);
  const start = forward(matrix(dishes)), home = position(matrix(dishes));
  assert.ok(start.y > 0 && home.y > berth.y);
  for (let i = 1; i <= 150; i++) {
    draw(i/60, dock);
    for (let j = 0; j < 4; j++) {
      const lens = seats[j];
      const base = new THREE.Vector3(lens.x, lens.y + lens.receiverLift, lens.z);
      const pin = new THREE.Vector3(0, 2.85, 0).applyMatrix4(matrix(yokes, j));
      assert.ok(position(matrix(yokes, j)).distanceTo(base) < 1e-4);
      assert.ok(position(matrix(dishes, j)).distanceTo(pin) < 1e-4);
      const tip = new THREE.Vector3(1.72, 0, 0).applyMatrix4(matrix(dishes, j));
      assert.ok(dishes.boundingSphere.containsPoint(tip));
    }
  }
  const target = new THREE.Vector3(pilot.x, 0, pilot.z).sub(home).normalize();
  assert.ok(forward(matrix(dishes)).dot(target) > .9999, 'tracks the inbound ship');
  assert.ok([1,2,3].every(i => forward(matrix(dishes, i)).y > 0));
  const held = matrix(dishes), version = dishes.instanceMatrix.version;
  draw(2.5, null);
  assert.ok(held.equals(matrix(dishes)));
  assert.equal(dishes.instanceMatrix.version, version, 'held frame has no instance upload');
  root.position.x += 540;
  layer.currentFixtures();
  draw(2.5, dock, false, { x: pilot.x + 540, z: pilot.z });
  assert.ok(forward(matrix(dishes)).dot(target) > .9999);
  assert.ok(Math.abs(position(matrix(dishes)).x - home.x - 540) < 1e-4);
  for (let i = 151; i <= 300; i++) draw(i/60, null, false, { x: pilot.x + 540, z: pilot.z });
  assert.ok(forward(matrix(dishes)).y > 0, 'returns to the sky after release');
  layer.census([], 5);
  assert.equal(dishes.parent, null);
  assert.equal(yokes.parent, null);
});

test('a Ceres yard hood keeps a fixed reduced pose, sleeps out of range and tracks across the yaw seam', async t => {
  const { station, root, layer } = await mountRelease(t, 'station_ceres', 'var_station_kit_drift_v01');
  const pilot = { x: 0, z: 0 };
  layer.census([station], 0, pilot);
  const berth = layer.currentFixtures()[0];
  assert.ok(berth?.receiverScale, 'work mast found a supported deck');
  const dock = { phase: 'capture', stationId: station.id, berth };
  function draw(t, reduced = false) {
    layer.guideApproach(dock, pilot, pilot, 1/60, t, reduced);
  }
  draw(0, true);
  const head = root.getObjectByName('Berth receiver dishes');
  const rest = matrix(head);
  pilot.x = berth.x - 50;
  pilot.z = berth.z + .1;
  draw(8, true);
  assert.ok(matrix(head).equals(rest));
  for (let i = 1; i <= 180; i++) draw(8 + i/60);
  const before = forward(matrix(head));
  pilot.z = berth.z - .1;
  for (let i = 1; i <= 120; i++) {
    draw(11 + i/60);
    assert.ok(forward(matrix(head)).dot(before) > .999, 'no full turn through ±π');
  }
  pilot.x = 1800;
  draw(14);
  assert.equal(head.visible, false);
  pilot.x = 50;
  draw(15);
  assert.equal(head.visible, true);
});

test('an interrupted acquisition carries its angular momentum through the reversal at 30 and 120 Hz', t => {
  function sequence(hz) {
    const { station, root, layer } = mount(t, 'station_ceres');
    root.add(new THREE.Mesh(new THREE.BoxGeometry(150, 2, 150), new THREE.MeshBasicMaterial()));
    const pilot = { x: 0, z: 0 };
    layer.census([station], 0, pilot);
    const berth = layer.currentFixtures()[0];
    const dock = { phase: 'corridor', stationId: station.id, berth };
    layer.guideApproach(null, pilot, pilot, 0, 0, false);
    const head = root.getObjectByName('Berth receiver dishes');
    const forwardAtRest = forward(matrix(head)).setY(0).normalize();
    const result = [];
    let prior = forwardAtRest;
    for (let i = 1; i <= hz; i++) {
      const dir = forwardAtRest.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), i <= hz / 2 ? 1.1 : -.4);
      pilot.x = berth.x + dir.x * 50;
      pilot.z = berth.z + dir.z * 50;
      layer.guideApproach(dock, pilot, pilot, 1/hz, i/hz, false);
      const bearing = forward(matrix(head)).setY(0).normalize();
      assert.ok(bearing.angleTo(prior) * hz < 3, 'no snap');
      if (i % (hz / 30) === 0) result.push(bearing.angleTo(forwardAtRest));
      prior = bearing;
    }
    return result;
  }
  const low = sequence(30), high = sequence(120);
  assert.ok(low.every((a, i) => Math.abs(a - high[i]) < 1e-5));
  assert.ok(low[15] > low[14] && low[16] < low[15], 'one last glide before the turn back');
});

test('fixed local matrices carry moving rings and dishes, preserving the locked lane and resetting a pooled dish', () => {
  const tracker = createInfrastructureMotionTracker();
  const root = new THREE.Group(), dish = new THREE.Group();
  const first = new THREE.Group(), second = new THREE.Group();
  first.userData.gapLocked = true;
  root.userData.ring1 = first;
  root.userData.ring2 = second;
  dish.name = 'radar';
  dish.rotation.y = .28;
  for (const part of [first, second, dish]) {
    root.add(part);
    part.updateMatrix();
    part.matrixAutoUpdate = false;
  }
  const base = dish.matrix.clone();
  tracker.updateStationMotion({ id: 4 }, root, 5, .1);
  root.updateMatrixWorld();
  assert.ok(!dish.matrixWorld.equals(base));
  assert.ok(first.matrixWorld.equals(new THREE.Matrix4()));
  assert.ok(!second.matrixWorld.equals(new THREE.Matrix4()));
  tracker.releaseEntityMesh(4);
  root.updateMatrixWorld();
  assert.ok(dish.matrixWorld.equals(base));
});
