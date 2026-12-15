import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createStaticWorldCells } from '../src/render/staticWorldCells.js';
import { countScene } from './helpers/sceneCost.mjs';

function placeView(x) {
  const view = new THREE.OrthographicCamera(-24, 24, 24, -24, 1, 600);
  view.position.set(x, 300, 0);
  view.up.set(0, 0, -1);
  view.lookAt(x, 0, 0);
  return view;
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
  for (let i = 0; i < 70; i++) mesh.setColorAt(i, new THREE.Color(i + 100, 0, 0));
  cells.refreshColors(mesh);
  assert.deepEqual(colors(), near.map(i => i + 100));
  root.position.x = -400;
  root.updateMatrixWorld(true);
  assert.equal(cells.publish(view), true);
  assert.equal(mesh.count, 70 - near.length);
  assert.deepEqual(colors(), rows().map(i => i + 100));
  assert.deepEqual(mesh.instanceColor.updateRanges, [{ start: 0, count: 70 * 3 }]);
  assert.equal(cells.publish(placeView(2000)), true);
  assert.equal(countScene(root).drawCalls, 0);
  cells.publish(null);
  assert.deepEqual(mesh.instanceMatrix.array, original);
  assert.deepEqual(colors(), Array.from({ length: 70 }, (_, i) => 100 + i));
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
