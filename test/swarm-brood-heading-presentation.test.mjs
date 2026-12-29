import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLightSwarm } from '../src/render/lightSwarm.js';
import { LIGHT_SKIN } from '../src/data/lightSkins.js';
import { BROOD_FAMILIES } from '../src/data/broodKinds.js';
import {
  createRenderTable, createRenderTableWriter, createRenderTableReader, fillLightPicture,
  RENDER_LIGHT_STRIDE, RENDER_LIGHT_CAPACITY, RENDER_LIGHT_SHOT_CAPACITY, RENDER_LIGHT_SHOT_STRIDE,
} from '../src/core/renderTable.js';
import { lightBody, drawRows } from './helpers/lightRows.mjs';

const P_LATCH = 4, P_SPIT = 3, WINDUP = 1, FLOCK = 0, LATCHED = 4;
const bodies = (swarm, name) => swarm.batches.bodies[LIGHT_SKIN[name]];
function direction(mesh, index) {
  const matrix = new THREE.Matrix4(); mesh.getMatrixAt(index, matrix);
  const origin = new THREE.Vector3(0, 0, 0).applyMatrix4(matrix);
  return new THREE.Vector3(1, 0, 0).applyMatrix4(matrix).sub(origin).normalize();
}
function aligned(mesh, index, angle) {
  const d = direction(mesh, index);
  assert.ok(Math.hypot(d.x - Math.cos(angle), d.z - Math.sin(angle)) < 1e-5,
    `nose (${d.x},${d.z}) mismatches heading ${angle}`);
}
const facing = (angle) => ({ hx: Math.cos(angle), hz: Math.sin(angle) });

test('a latched leecher rides the ship or hot lure height and drops the offset on release', t => {
  const swarm = createLightSwarm(new THREE.Scene());
  t.after(() => swarm.dispose());
  // The whole way: state.battle -> fillLightPicture -> the table -> its reader -> the drawn matrix.
  const table = createRenderTable({ capacity: 4, shared: false });
  const writer = createRenderTableWriter(table, { groups: { light: fillLightPicture } });
  const reader = createRenderTableReader(table);
  const p = new Float32Array(RENDER_LIGHT_CAPACITY * RENDER_LIGHT_STRIDE + RENDER_LIGHT_SHOT_CAPACITY * RENDER_LIGHT_SHOT_STRIDE);
  const h = new Uint32Array(64);
  let rows = [];
  const world = { h, p, caps: { picture: RENDER_LIGHT_CAPACITY }, call: { publish() { h[17] = rows.length; h[13] = 0; p.set(rows.flat()); } } };
  const battle = { world, origin: { x: 0, z: 0 } };
  const entities = new Map([[1, { id: 1, occupantGeneration: 1, alive: true, pos: { x: 0, y: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 }]]);
  let tick = 0;
  function check(hostY, phase, expected) {
    tick++;
    if (hostY === undefined) delete battle.hostY; else battle.hostY = hostY;
    rows = [lightBody({ skin: LIGHT_SKIN['brood:leecher'], pattern: P_LATCH, phase, x: 8 }),
      lightBody({ slot: 1, skin: LIGHT_SKIN['brood:leecher'], x: 30 })];
    writer.writeTick({ tick, simTime: tick / 60, entities, playerId: 1, battle }, tick, tick / 60, 0);
    const slot = reader.bracket(tick / 60, {}).slotB;
    swarm.update({ slotA: slot, slotB: slot, alpha: 1 }, { x: 0, z: 0 }, false, true);
    const { mesh } = bodies(swarm, 'brood:leecher');
    assert.equal(mesh.count, 2);
    const matrix = new THREE.Matrix4();
    for (let j = 0; j < 2; j++) {
      mesh.getMatrixAt(j, matrix);
      const y = j === 0 && phase === LATCHED ? expected : 0;
      assert.ok(Math.abs(matrix.elements[13] - (y + 0.6)) < 1e-5, `body ${j} at ${matrix.elements[13]}, not ${y + 0.6}`);
    }
  }
  check(undefined, LATCHED, 0); // absent means 0
  check(45, LATCHED, 45);
  check(-20, LATCHED, -20);
  check(45, LATCHED, 45);
  check(45, FLOCK, 45);
  check(0, LATCHED, 0);
});

test('published brood body headings aim the shared +X nose on both slopes', t => {
  for (const z of [60, -60]) {
    const scene = new THREE.Scene(), swarm = createLightSwarm(scene);
    t.after(() => swarm.dispose());
    const angles = [Math.atan2(z, 40), Math.atan2(z, -25)];
    drawRows(swarm, angles.map((angle, slot) => lightBody({ slot, skin: LIGHT_SKIN['brood:mite'], x: slot * 30, ...facing(angle) })));
    const { mesh } = bodies(swarm, 'brood:mite');
    assert.equal(mesh.parent, scene);
    assert.equal(mesh.count, 2);
    angles.forEach((angle, i) => aligned(mesh, i, angle));
  }
});

test('published Tendril segment heading aims its own shared +X nose', t => {
  for (const vz of [30, -30]) {
    const scene = new THREE.Scene(), swarm = createLightSwarm(scene);
    t.after(() => swarm.dispose());
    const angle = Math.atan2(vz, -30);
    drawRows(swarm, [lightBody({ skin: LIGHT_SKIN['brood:tendril'], ...facing(angle) })]);
    const { mesh } = bodies(swarm, 'brood:tendril');
    assert.equal(mesh.parent, scene);
    assert.ok(mesh.count > 0);
    aligned(mesh, 0, angle);
  }
});

test('all shared-geometry families retain their scales and turn continuously across pi', t => {
  const swarm = createLightSwarm(new THREE.Scene());
  t.after(() => swarm.dispose());
  const rows = (angle) => BROOD_FAMILIES.map((def, slot) => lightBody({ slot, skin: LIGHT_SKIN[`brood:${def.id}`], ...facing(angle) }));
  const read = (def) => {
    const { mesh } = bodies(swarm, `brood:${def.id}`);
    const m = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    mesh.getMatrixAt(0, m); m.decompose(p, q, s);
    return { mesh, direction: direction(mesh, 0), scale: s };
  };
  drawRows(swarm, rows(Math.PI - 0.001), 1);
  const before = BROOD_FAMILIES.map((def) => {
    const now = read(def);
    assert.ok(now.scale.x > 0 && now.scale.y > 0 && now.scale.z > 0, `${def.id} retains positive silhouette scales`);
    // The silhouette's own stretch is in the geometry here, not in the matrix.
    now.mesh.geometry.computeBoundingBox();
    const size = now.mesh.geometry.boundingBox.getSize(new THREE.Vector3());
    assert.ok(size.x > 0 && size.y > 0 && size.z > 0, def.id);
    aligned(now.mesh, 0, Math.PI - 0.001);
    return now;
  });
  drawRows(swarm, rows(-Math.PI + 0.001), 2);
  BROOD_FAMILIES.forEach((def, i) => {
    const now = read(def);
    assert.ok(now.scale.distanceTo(before[i].scale) < 1e-5, `${def.id} scale is unchanged`);
    assert.ok(now.direction.distanceTo(before[i].direction) < 0.003, `${def.id} turns continuously`);
    aligned(now.mesh, 0, -Math.PI + 0.001);
  });
});

test('stationary brood and held markers keep their GPU rows, and unsubmitted changes survive a skipped draw', t => {
  const swarm = createLightSwarm(new THREE.Scene());
  t.after(() => swarm.dispose());
  const skin = LIGHT_SKIN['brood:spitter'], x = [1, 2];
  const update = () => drawRows(swarm, [lightBody({ skin, x: x[0] }),
    lightBody({ slot: 1, skin, x: x[1], pattern: P_SPIT, phase: WINDUP, warn: 0.2, tx: 5, tz: 10, reach: 12 })]);
  update();
  const mesh = bodies(swarm, 'brood:spitter').mesh;
  const matrix = mesh.instanceMatrix, color = mesh.instanceColor, jaws = swarm.batches.marks.jaws.mesh.instanceMatrix;
  assert.equal(swarm.batches.marks.jaws.mesh.count, 1);
  for (const attr of [matrix, color, jaws]) attr.onUploadCallback();
  const versions = [matrix.version, color.version, jaws.version];
  update();
  assert.deepEqual([matrix.version, color.version, jaws.version], versions);
  x[1]++;
  update();
  assert.deepEqual(matrix.updateRanges, [{ start: 16, count: 16 }]);
  x[0]++;
  update();
  assert.deepEqual(matrix.updateRanges, [{ start: 0, count: 32 }]);
  assert.equal(color.version, versions[1]);
  assert.equal(jaws.version, versions[2]);
  matrix.onUploadCallback();
  assert.equal(matrix.updateRanges.length, 0);
});
