import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FOUNDRY_HALL_START, ROOM_TALLEST_Y } from '../src/data/foundryHall.js';
import { FOUNDRY_LEVEL_PLAN, buildFoundryLevelRows } from '../src/render/arenaSets/foundryLevelArchitecture.js';
import { createFoundryBackdrop, foundryStencilRows } from '../src/render/arenaSets/foundryStencils.js';

const pillars = FOUNDRY_LEVEL_PLAN.solids.filter(s => s.obstacle === 'pillar');

test('nothing a pilot flies beside in the Foundry stands near the lens', () => {
  const rows = buildFoundryLevelRows();
  for (const kind of ['blocks', 'lamps']) {
    const tall = rows[kind].filter(b => Math.abs(b[0]) < 2600 && Math.abs(b[2]) < 2000
      && b[1] + b[4] / 2 > ROOM_TALLEST_Y);
    assert.deepEqual(tall, [], `${kind} over ${ROOM_TALLEST_Y}`);
  }
});

test('no number is painted on a column that can fall, and none crowds the start pocket', () => {
  assert.equal(foundryStencilRows(FOUNDRY_LEVEL_PLAN).filter(r => r.cell < 10 && r.y !== undefined).length, 0);
  for (const { local: { x, z } } of pillars) {
    assert.ok(Math.hypot(x - FOUNDRY_HALL_START.x, z - FOUNDRY_HALL_START.z) > 300);
  }
});

test('the painted skyline draws for the overhead view and never swings across the chase view', () => {
  const root = new THREE.Group();
  const backdrop = createFoundryBackdrop(root, x => x, [{ x: 0 }], 2400, 2400);
  const strips = ['Foundry freight span', 'Foundry stack glow'].map(name => root.getObjectByName(name));
  const camera = new THREE.PerspectiveCamera(50, 16 / 9, 1, 14000);
  const look = (from, to) => {
    camera.position.set(...from);
    camera.lookAt(...to);
    camera.updateMatrixWorld(true);
    const frustum = new THREE.Frustum().setFromProjectionMatrix(
      new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    backdrop.cull(frustum, new THREE.Box3(), camera);
    return strips.map(strip => strip.visible);
  };
  root.updateMatrixWorld(true);
  // Sixty degrees down, over the wall the strips stand past.
  assert.deepEqual(look([0, 1200, 3300], [0, 0, 2600]), [true, true], 'the overhead view keeps them');
  // Behind a ship: along the hall, then square on to that wall.
  assert.deepEqual(look([0, 60, 2000], [200, 0, 2000]), [false, false], 'flying along the hall');
  assert.deepEqual(look([0, 60, 1600], [0, 40, 2400]), [false, false], 'flying at the wall');
});
