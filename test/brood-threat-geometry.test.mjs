import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { createBroodPresentation } from '../src/render/broodPresentation.js';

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
