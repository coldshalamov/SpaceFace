// The freight line under Helios (src/render/harbourUnderlay.js): two draws, no textures, always at
// work, and always under the station however far the world frame has moved.
import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import * as THREE from 'three';
import { applyFrameOrigin } from '../src/core/coordinates.js';
import {
  buildHarbourUnderlay, harbourWheelTeeth, syncHarbourUnderlay, updateHarbourUnderlay,
} from '../src/render/harbourUnderlay.js';
import { countScene } from './helpers/sceneCost.mjs';

test('only Helios has the freight line, and it is two draws well under the flight plane', t => {
  assert.equal(buildHarbourUnderlay('sector_ceres_belt'), null);
  const scene = new THREE.Scene();
  const yard = syncHarbourUnderlay(scene, 'sector_helios_prime');
  t.after(() => yard.dispose?.());
  const cost = countScene(scene);
  assert.equal(cost.drawCalls, 2);
  assert.equal(cost.pointLights, 0);
  const box = new THREE.Box3(), piece = new THREE.Box3(new THREE.Vector3(-.5, -.5, -.5), new THREE.Vector3(.5, .5, .5));
  const matrix = new THREE.Matrix4();
  for (const mesh of [yard.still, yard.live]) for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    assert.ok(matrix.elements.every(Number.isFinite));
    box.union(piece.clone().applyMatrix4(matrix));
  }
  assert.ok(box.max.y < -60, `the tallest crane stops at ${box.max.y}, clear of ships and the station`);
  assert.equal(syncHarbourUnderlay(scene, 'sector_helios_prime', { previous: yard }), yard, 'the same visit keeps its yard');
  assert.equal(syncHarbourUnderlay(scene, 'sector_ceres_belt', { previous: yard }), null);
  assert.equal(yard.disposed, true);
  assert.equal(countScene(scene).drawCalls, 0);
});

test('trains, cranes, barges and the counting wheel all work, from the clock alone', t => {
  const scene = new THREE.Scene();
  const yard = syncHarbourUnderlay(scene, 'sector_helios_prime');
  t.after(() => syncHarbourUnderlay(scene, null, { previous: yard }));
  const at = time => { updateHarbourUnderlay(yard, time, null); return yard.live.instanceMatrix.array.slice(); };
  const a = at(2), b = at(5);
  const { ring, pinion, trains, cranes, barges } = yard.bodies;
  for (const body of [ring, pinion, ...trains, ...cranes.flatMap(c => [c.frame, c.trolley]), ...barges]) {
    let moved = 0;
    for (let i = body.first * 16; i < body.end * 16; i++) moved = Math.max(moved, Math.abs(a[i] - b[i]));
    assert.ok(moved > 0.05, `body at ${body.first} stands still`);
  }
  assert.deepEqual(at(2), a, 'the same second draws the same yard');
  assert.equal(harbourWheelTeeth(1.5), 1, 'the escapement holds between ticks');
  assert.equal(harbourWheelTeeth(3.1), 2);
});

test('the yard stays under the station through a frame rebase', t => {
  const scene = new THREE.Scene();
  const state = { world: { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 } };
  const yard = syncHarbourUnderlay(scene, 'sector_helios_prime', { state, frameOrigin: state.world.frameOrigin });
  t.after(() => syncHarbourUnderlay(scene, null, { previous: yard }));
  assert.deepEqual([yard.group.position.x, yard.group.position.z], [1280, -420]);
  applyFrameOrigin(state, { x: -4096, z: 0 });
  updateHarbourUnderlay(yard, 1, state.world.frameOrigin);
  scene.updateMatrixWorld(true);
  assert.equal(yard.group.position.x, 5376);
  assert.equal(yard.still.matrixWorld.elements[12], 5376, 'the drawn meshes follow, not only the root');
});
