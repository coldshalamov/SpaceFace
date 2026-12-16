import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as THREE from 'three';
import { createFoundrySet, foundryDeckAlbedoFinishes } from '../src/render/arenaSets/foundrySet.js';
import { createRenderFrameMembrane } from '../src/render/frameCoordinates.js';
import { applyHarbourUnderlayGeometries, syncHarbourUnderlay } from '../src/render/harbourUnderlay.js';
import { SpaceBackground } from '../src/render/spaceBackground.js';
import { createStaticWorldCells } from '../src/render/staticWorldCells.js';
import { countScene } from './helpers/sceneCost.mjs';

function placeView(x, z = 0, half = 24) {
  const view = new THREE.OrthographicCamera(-half, half, half, -half, 1, 600);
  view.position.set(x, 300, z);
  view.up.set(0, 0, -1);
  view.lookAt(x, 0, z);
  return view;
}

function assertStationary(meshes, publish) {
  const buffers = meshes.flatMap(mesh => [mesh.instanceMatrix, mesh.instanceColor].filter(Boolean));
  for (const buffer of buffers) buffer.onUploadCallback();
  const versions = buffers.map(buffer => buffer.version);
  publish();
  assert.deepEqual(buffers.map(buffer => buffer.version), versions);
  for (const buffer of buffers) assert.deepEqual(buffer.updateRanges, []);
}

function packedRows(mesh, authored) {
  const row = new THREE.Matrix4();
  const indices = [];
  let next = 0;
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, row);
    while (next * 16 < authored.length && !row.equals(new THREE.Matrix4().fromArray(authored, next * 16))) next++;
    assert.ok(next * 16 < authored.length, mesh.name + ' retains authored order');
    indices.push(next++);
  }
  return indices;
}

test('one carrier draws twelve visible copies in authored order across bitset boundaries and mounted root moves', () => {
  const root = new THREE.Group();
  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 70);
  root.add(mesh);
  const near = [1, 7, 12, 21, 31, 32, 34, 40, 62, 63, 64, 69];
  for (let i = 0; i < mesh.count; i++) {
    const x = near.includes(i) ? 0 : 400; // Both sets live in a single coarse block.
    mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, i / 4));
    mesh.setColorAt(i, new THREE.Color(i, 0, 0));
  }
  const original = mesh.instanceMatrix.array.slice();
  const cells = createStaticWorldCells(root, [mesh]);
  const view = placeView(0);
  const rows = () => Array.from({ length: mesh.count }, (_, i) => mesh.instanceMatrix.getComponent(i, 14) * 4);
  const colors = () => Array.from({ length: mesh.count }, (_, i) => mesh.instanceColor.getX(i));
  assert.equal(cells.publish(view), true);
  assert.deepEqual(rows(), near);
  assert.deepEqual(colors(), near);
  assert.equal(countScene(root).drawCalls, 1);
  const version = mesh.instanceMatrix.version;
  assert.equal(cells.publish(placeView(1)), false, 'a new camera with the same cells reuses the packed rows');
  assert.equal(mesh.instanceMatrix.version, version);

  // A deferred Foundry bake produces a complete authored-order palette.
  mesh.instanceColor.onUploadCallback();
  cells.refreshColors(mesh, palette => {
    for (let i = 0; i < 70; i++) palette[i * 3] = i + 100;
  });
  assert.deepEqual(colors(), near.map(i => i + 100));
  assert.ok(mesh.instanceColor.updateRanges.every(({ start, count }) => start + count <= near.length * 3));
  root.position.x = -400;
  root.updateMatrixWorld(true);
  assert.equal(cells.publish(view), true);
  assert.equal(mesh.count, 70 - near.length);
  assert.deepEqual(colors(), rows().map(i => i + 100));
  assert.equal(cells.publish(placeView(2000)), true);
  assert.equal(countScene(root).drawCalls, 0);
  cells.publish(null);
  assert.deepEqual(mesh.instanceMatrix.array, original);
  assert.deepEqual(colors(), Array.from({ length: 70 }, (_, i) => 100 + i));
});

test('Foundry applies the shipped palette to a rebased preview and restores the other plates on reentry', async t => {
  t.mock.method(globalThis, 'fetch', async path => {
    if (!/^\/assets\/background\/foundry-light-bake\.(json|bin)$/.test(path)) return new Response(null, { status: 404 });
    return new Response(readFileSync(new URL('..' + path, import.meta.url)));
  });
  const scene = new THREE.Scene();
  const hall = createFoundrySet(scene, {
    renderer: { initTexture() {} }, loadPart: async () => null, loadDeckTexture: async () => new THREE.Texture(),
  });
  t.after(() => hall.dispose());
  const fixed = ['steel plating', 'floor paint', 'furnace cores', 'work-lamp lenses']
    .map(name => hall.root.getObjectByName('Foundry ' + name));
  const [tiles, paint] = fixed;
  const authored = tiles.instanceMatrix.array.slice();
  const paintColors = paint.instanceColor.array.slice();
  const colors = tiles.instanceColor;
  scene.updateMatrixWorld(true);
  hall.applyStaticSectorVisibility(placeView(-800, 260, 220));
  hall.applyStaticSectorVisibility(placeView(0, 260, 220));
  const frame = createRenderFrameMembrane().reset({ world: { frameOrigin: { x: -4096, z: 0 } } });
  hall.frame(0, frame);
  scene.updateMatrixWorld(true);
  const preview = placeView(4096, 260, 220);
  hall.applyStaticSectorVisibility(preview);
  const indices = packedRows(tiles, authored);
  assert.ok(indices.length && indices[0] > 0 && indices.length < colors.count);
  assertStationary(fixed, () => hall.applyStaticSectorVisibility(preview));
  const poseVersion = tiles.instanceMatrix.version;
  const cold = colors.array.slice(0, tiles.count * 3);
  await hall.ready;
  const baked = colors.array.slice(0, tiles.count * 3);
  assert.notDeepEqual(baked, cold);
  assert.equal(tiles.instanceMatrix.version, poseVersion);
  assert.ok(colors.updateRanges.length > 0);
  assert.ok(colors.updateRanges.every(({ start, count }) => start + count <= baked.length), 'no spare palette upload');
  assertStationary(fixed, () => hall.applyStaticSectorVisibility(preview));

  hall.applyStaticSectorVisibility(placeView(20000));
  assert.equal(tiles.count, 0);
  hall.applyStaticSectorVisibility(null);
  assert.deepEqual(tiles.instanceMatrix.array, authored);
  assert.deepEqual(paint.instanceColor.array, paintColors);
  const palette = new Set(foundryDeckAlbedoFinishes());
  const color = new THREE.Color();
  for (let i = 0; i < colors.count; i++) {
    tiles.getColorAt(i, color);
    assert.ok(palette.has(color.getHex()), 'even a culled plate has its baked finish');
  }
  indices.forEach((index, slot) => {
    assert.deepEqual(colors.array.slice(index * 3, index * 3 + 3), baked.slice(slot * 3, slot * 3 + 3));
  });
});

test('Helios keeps packed docks and pending uploads through geometry arrival and a frame rebase', t => {
  const scene = new THREE.Scene();
  const harbour = syncHarbourUnderlay(scene, 'sector_helios_prime');
  t.after(() => harbour.dispose());
  const background = Object.create(SpaceBackground.prototype);
  background._harbourUnderlay = harbour;
  const docks = harbour.meshes.get('place_shuttle_dock');
  const interior = harbour.meshes.get('place_dock_interior');
  const fixed = [docks, interior];
  const poses = docks.instanceMatrix;
  const authored = poses.array.slice();
  const halls = interior.instanceMatrix.array.slice();
  const aim = index => {
    scene.updateMatrixWorld(true);
    const x = harbour.group.position.x + authored[index * 16 + 12];
    const z = harbour.group.position.z + authored[index * 16 + 14];
    background.applyStaticSectorVisibility(placeView(x, z));
    const indices = packedRows(docks, authored);
    assert.ok(indices.includes(index) && indices.length < poses.count);
  };
  const last = poses.count - 1;
  aim(last);
  const version = poses.version;
  const pending = poses.updateRanges.map(range => ({ ...range }));
  assert.ok(pending.length > 0);
  const geometry = docks.geometry.clone();
  const paint = geometry.getAttribute('color').array.slice();
  applyHarbourUnderlayGeometries(harbour, { place_shuttle_dock: geometry });
  aim(last);
  assert.equal(poses.version, version, 'a geometry swap keeps the same packed pose rows');
  assert.deepEqual(poses.updateRanges, pending);
  assertStationary(fixed, () => aim(last));
  harbour.update(0, null, { x: -4096, z: 0 });
  aim(last);
  assert.equal(poses.version, version);
  aim(0);
  background.applyStaticSectorVisibility(placeView(20000));
  assert.equal(docks.count, 0);
  assert.equal(harbour.meshes.get('place_maintenance_gantry').count, harbour.gantryRows.length);
  aim(last);
  background.applyStaticSectorVisibility(null);
  assert.deepEqual(poses.array, authored);
  assert.deepEqual(interior.instanceMatrix.array, halls);
  assert.deepEqual(docks.geometry.getAttribute('color').array, paint);
});

test('the full transformed span is visible on the first frame and shadow casters keep all rows', () => {
  const root = new THREE.Group();
  const geometry = new THREE.BoxGeometry();
  const material = new THREE.MeshBasicMaterial();
  const beam = new THREE.InstancedMesh(geometry, material, 1);
  const caster = new THREE.InstancedMesh(geometry, material, 1);
  beam.setMatrixAt(0, new THREE.Matrix4().makeScale(800, 1, 1).setPosition(400, 0, 0));
  caster.setMatrixAt(0, new THREE.Matrix4().makeTranslation(200, 0, 0));
  caster.castShadow = true;
  root.add(beam, caster);
  const cells = createStaticWorldCells(root, [beam, caster]);
  cells.publish(placeView(-2000));
  assert.equal(beam.visible, false);
  assert.equal(caster.visible, true);
  assert.equal(caster.count, 1);
  cells.publish(placeView(0));
  assert.equal(beam.visible, true);
  assert.equal(beam.count, 1);
});
