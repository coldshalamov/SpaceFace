import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { plate, wardStamping, stampWardBatch } from '../src/render/lanternWardStamping.js';

// Exercise the actual moulds for the service lamp, deep cargo brace and a thin bevel.
// The skin uses both triangle orientation and UV direction on the diagonal cuts.
test('chamfered dies preserve the extruded faces and UVs in a rotated batch', () => {
  const { take, bins, die } = wardStamping();
  const pose = new THREE.Matrix4().makeRotationY(-0.53).setPosition(6, 0.35, -2);
  const originals = [];
  for (const [l, h, w, bevel] of [[1.86, 0.24, 0.68, 0.05], [6, 1.8, 3, 0.1], [0.12, 0.82, 1.12, 0.16]]) {
    const r = Math.min(bevel, h * .24, w * .15, l * .15);
    const x = l / 2 - r, z = w / 2 - r;
    const s = new THREE.Shape();
    s.moveTo(-x, -z + r); s.lineTo(-x + r, -z); s.lineTo(x - r, -z);
    s.lineTo(x, -z + r); s.lineTo(x, z - r); s.lineTo(x - r, z);
    s.lineTo(-x + r, z); s.lineTo(-x, z - r); s.closePath();
    const depth = h - 2 * r;
    const ref = new THREE.ExtrudeGeometry(s, { depth, bevelSize: r, bevelThickness: r, bevelSegments: 1, curveSegments: 1 });
    originals.push(ref.rotateX(-Math.PI / 2).translate(0, -depth / 2, 0).applyMatrix4(pose));
    const g = die(l, () => plate(l, h, w, bevel));
    assert.equal(die(l, () => assert.fail('second cut rebuilt the die')), g);
    take('brass', g, pose);
    pose.elements[12] += 2;
  }
  const run = stampWardBatch(bins.get('brass'));
  for (const attr of ['position', 'normal', 'uv']) {
    const array = run.getAttribute(attr).array;
    const expected = originals.flatMap(g => Array.from(g.getAttribute(attr).array));
    assert.equal(array.length, expected.length);
    assert.ok(array.every((v, i) => Math.abs(v - expected[i]) < 1e-6), attr);
  }
});
