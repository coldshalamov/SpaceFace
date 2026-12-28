import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createLightSwarm } from '../src/render/lightSwarm.js';
import { broodLook } from '../src/render/broodShapes.js';
import { LIGHT_SKIN } from '../src/data/lightSkins.js';
import { lightBody, drawRows } from './helpers/lightRows.mjs';

const P_SPIT = 3, P_BEAM = 8, P_SALVAGE = 9, WINDUP = 1, STRIKE = 2;
const turret = LIGHT_SKIN['brood:beam_turret'];

function crosses(mesh, x, y, z) {
  mesh.boundingSphere = null; // raycast keeps the first one it computes
  const ray = new THREE.Raycaster(new THREE.Vector3(x, y, z), new THREE.Vector3(0, -Math.sign(y), 0));
  return ray.intersectObject(mesh).length > 0;
}

test('Brood threats remain visible under the flight plane in one pass', t => {
  const p = createLightSwarm(new THREE.Scene());
  t.after(() => p.dispose());
  for (const { mesh } of Object.values(p.batches.marks)) {
    assert.equal(mesh.material.side, THREE.DoubleSide, mesh.name);
    assert.equal(mesh.material.forceSinglePass, true, mesh.name);
  }
  // Aimed so that one edge of the warned arc lies along +X.
  const arc = broodLook('brood:beam_turret').arc, half = arc / 2;
  drawRows(p, [lightBody({ skin: turret, pattern: P_BEAM, phase: WINDUP, tx: 80 * Math.cos(half), tz: 80 * Math.sin(half), reach: 5 })]);
  const lanes = p.batches.marks.lane.mesh;
  assert.equal(lanes.count, 2);
  const turned = (x, z) => [x * Math.cos(arc) - z * Math.sin(arc), x * Math.sin(arc) + z * Math.cos(arc)];
  const [ex, ez] = turned(31, 0.3);
  assert.ok(crosses(lanes, 31, -10, 0.3));
  assert.ok(crosses(lanes, ex, -10, ez));
  assert.ok(!crosses(lanes, 31, -10, 1));
});

test('live Machine sweep shows its physical radius on both sides and stops at cover', t => {
  const p = createLightSwarm(new THREE.Scene());
  t.after(() => p.dispose());
  // The row's target is where the beam stops; its reach is what burns, each side.
  drawRows(p, [lightBody({ skin: turret, pattern: P_BEAM, phase: STRIKE, tx: 80, tz: 0, reach: 5 })], 1, { lightHostY: -8 });
  const lanes = p.batches.marks.lane.mesh;
  assert.equal(lanes.count, 1);
  for (const y of [-10, 10]) {
    for (const sign of [-1, 1]) {
      assert.ok(crosses(lanes, 31, y, sign * 4.9));
      assert.ok(!crosses(lanes, 31, y, sign * 5.1));
    }
    assert.ok(!crosses(lanes, 80.1, y, 1));
  }
});

test('a welder clamps the span to its moving wreck in cyan; acid landings keep their own green', t => {
  const p = createLightSwarm(new THREE.Scene());
  t.after(() => p.dispose());
  const jaws = p.batches.marks.jaws.mesh;
  const pose = (i) => new THREE.Matrix4().fromArray(jaws.instanceMatrix.array, i * 16).elements;
  const hue = (i) => new THREE.Color().fromBufferAttribute(jaws.instanceColor, i).getHex();
  const drone = LIGHT_SKIN['brood:repair_drone'], spitter = LIGHT_SKIN['brood:spitter'];
  const show = (warn, tx, phase = WINDUP) => drawRows(p, [
    lightBody({ slot: 0, skin: drone, pattern: P_SALVAGE, phase, warn, tx, tz: 0 }),
    lightBody({ slot: 1, skin: spitter, pattern: P_SPIT, phase: WINDUP, warn: 0.5, tx: -70, tz: 90, reach: 18 })]);
  show(0, 40);
  assert.equal(jaws.count, 2);
  assert.equal(hue(0), 0x6ae2ff);
  assert.equal(hue(1), 0x6cff9a);
  assert.equal(pose(0)[12], 20);
  assert.ok(Math.abs(pose(0)[0] * Math.SQRT2 - 40) < 1e-4, 'the teeth reach from welder to wreck');
  const wide = pose(0)[10];
  show(1, -16); // the wreck slid to the other side and the weld is about to land
  assert.equal(pose(0)[12], -8);
  assert.ok(Math.abs(pose(0)[10]) < wide && pose(0)[0] < 0);
  show(1, -16, 0);
  assert.equal(jaws.count, 1, 'an idle welder marks nothing');
  assert.ok(broodLook('brood:repair_drone').windup && broodLook('brood:assembler').windup);
});
