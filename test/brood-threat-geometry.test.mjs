import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBroodPresentation } from '../src/render/broodPresentation.js';
import { SWARM_BROOD_FAMILIES } from '../src/data/swarmBrood.js';
import { SWARM_BROOD_LATE_FAMILIES } from '../src/data/swarmBroodLate.js';
import { SWARM_MACHINE_FAMILIES } from '../src/data/swarmMachine.js';

const families = [...SWARM_BROOD_FAMILIES, ...SWARM_BROOD_LATE_FAMILIES, ...SWARM_MACHINE_FAMILIES];
const family = id => families.findIndex(def => def.id === id);

test('the two salvage channels clamp the moving wreck, leaving attack jaws for acid even at capacity', t => {
  const scene = new THREE.Scene();
  const p = createBroodPresentation(scene);
  t.after(() => p.dispose());
  const view = { cap: 3, aliveCount: 3, alive: [1, 1, 1], px: [0, 0, 1], pz: [0, 0, 1],
    heading: [0, 0, 1], phase: [1, 1, 1], seedPhase: [0, 0, 0], timer: [3, 5, .4],
    teleX: [12, 0, -70], teleZ: [0, 28, 90], family: ['repair_drone', 'assembler', 'spitter'].map(family) };
  const update = () => p.update(view, 0, { reducedMotion: true });
  const row = i => new THREE.Matrix4().fromArray(p.rings.instanceMatrix.array, i * 16).elements;
  const tint = i => new THREE.Color().fromBufferAttribute(p.rings.instanceColor, i).getHex();
  update();
  assert.equal(scene.children.length, 9);
  assert.equal(p.rings.count, 3);
  assert.equal(tint(0), 0x6cff9a);
  assert.equal(tint(1), 0x6ae2ff);
  assert.equal(tint(2), tint(1));
  assert.equal(row(0)[12], -70);
  assert.equal(row(1)[12], 6);
  assert.equal(row(2)[14], 14);
  assert.ok(Math.abs(row(2)[2] * Math.SQRT2 - 28) < 1e-5);
  view.teleX[0] = -16;
  view.timer[0] = 0;
  update();
  assert.equal(row(1)[12], -8);
  assert.ok(Math.abs(row(1)[10]) < 3 && row(1)[0] < 0);
  view.phase[0] = view.phase[1] = 0;
  update();
  assert.equal(p.rings.count, 1);
  const full = p.rings.instanceMatrix.count;
  view.cap = view.aliveCount = full;
  for (const key of ['alive', 'phase', 'timer']) view[key] = Array(full).fill(1);
  for (const key of ['px', 'pz', 'heading', 'seedPhase', 'teleX', 'teleZ']) view[key] = Array(full).fill(0);
  view.family = Array(full).fill(family('repair_drone'));
  Object.assign(view, { lobCount: 1, lobAlive: [1], lobTurned: [0], lobX: [0], lobZ: [0],
    lobT: [.5], lobTotal: [1], lobTX: [123], lobTZ: [234] });
  update();
  assert.equal(p.rings.count, full);
  assert.equal(row(0)[12], 123);
  assert.equal(tint(0), 0x6cff9a, 'live acid cannot be hidden behind salvage channels');
});

function crosses(mesh, x, y, z) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -Math.sign(y), 0));
  return ray.intersectObject(mesh).length > 0;
}

test('Brood threats remain visible under the flight plane in one pass', t => {
  const p = createBroodPresentation(new THREE.Scene(), 1);
  t.after(() => p.dispose());
  for (const mesh of [p.rings, p.lanes, p.pools, p.mlinks, p.mbeams, p.mauras]) {
    assert.equal(mesh.material.side, THREE.DoubleSide, mesh.name);
    assert.equal(mesh.material.forceSinglePass, true, mesh.name);
  }
  const beam = { x: 0, z: 0, a0: 0, a1: Math.PI / 2, state: 0, range: 80, width: 5 };
  p.update({ beams: [beam] }, 0);
  assert.equal(p.mbeams.count, 2);
  assert.ok(crosses(p.mbeams, 31, -10, 0.3));
  assert.ok(crosses(p.mbeams, 0.3, -10, 31));
  assert.ok(!crosses(p.mbeams, 31, -10, 1));
});

test('live Machine sweep shows its physical radius on both sides and stops at cover', t => {
  const p = createBroodPresentation(new THREE.Scene(), 1);
  t.after(() => p.dispose());
  const beam = { x: 0, z: 0, a0: -1, a1: 1, t: 1, total: 2, state: 1, range: 80, width: 5 };
  p.update({ beams: [beam], victimY: -8 }, 0);
  assert.equal(p.mbeams.count, 1);
  for (const y of [-10, 10]) {
    for (const sign of [-1, 1]) {
      assert.ok(crosses(p.mbeams, 31, y, sign * 4.9));
      assert.ok(!crosses(p.mbeams, 31, y, sign * 5.1));
    }
    assert.ok(!crosses(p.mbeams, 80.1, y, 1));
  }
});
