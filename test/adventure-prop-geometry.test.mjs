import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { adventureGeometry, IRON, PALE, RUBY } from '../src/render/adventurePropGeometry.js';

// Reference the original extrusion independently, including the Float32 UV
// write before the paint strip is selected and mirrored on alternate parts.
function referencePlate(tint, x, y, z, w, h, d, cut, angle, reverse) {
  const a = w / 2, b = d / 2, c = Math.min(cut, a * .89, b * .89);
  const shape = new THREE.Shape();
  shape.moveTo(-a + c, -b);
  for (const [u, v] of [[a - c, -b], [a, -b + c], [a, b - c], [a - c, b],
    [-a + c, b], [-a, b - c], [-a, -b + c]]) shape.lineTo(u, v);
  const lip = Math.min(.023, h * .22, c * .4);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: h - 2 * lip, bevelThickness: lip, bevelSize: lip, bevelSegments: 1,
  });
  const { uv, normal, position } = g.attributes;
  const color = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) {
    // ExtrudeGeometry emits a cap group then a shoulder/wall group.
    const overhang = i < g.groups[0].count ? 0 : 2 * lip;
    const face = Math.abs(normal.getZ(i)) > .65;
    const across = face || Math.abs(normal.getX(i)) < Math.abs(normal.getY(i));
    const u = across ? position.getX(i) / (w + overhang) : position.getY(i) / (d + overhang);
    const v = face ? position.getY(i) / (d + overhang) : (position.getZ(i) + lip) / h - .5;
    uv.setXY(i, u + .5, THREE.MathUtils.clamp(v + .5, 0, 1));
    const strip = THREE.MathUtils.clamp(uv.getX(i), 0, 1);
    uv.setXY(i, .352 + .225 * (reverse ? 1 - strip : strip), .171 + .164 * uv.getY(i));
    color.set(tint, i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  return g.rotateX(-Math.PI / 2).translate(0, lip - h / 2, 0).rotateY(-angle).translate(x, y, z);
}

test('Adventure plates retain ordered corners, hard edges and alternating sheet paint with fewer rows', () => {
  const plates = [
    [IRON, 0, -.04, 0, 1.51, .718, 1.05, .11, 0],
    [RUBY, .416, .264, -.498, .51, .151, .381, .073, .7],
    [PALE, 0, .155, 0, 1.221, .023, .678, .1, 0],
    [IRON, -.669, .025, .223, .136, .105, .735, .059, -.492],
  ];
  const merged = adventureGeometry('test:plate-corners', kit => {
    for (const args of plates) kit.plate(...args);
  });
  assert.equal(merged.index.count, plates.length * 180);
  assert.ok(merged.attributes.position.count <= plates.length * 144);
  assert.deepEqual(merged.groups, []);
  const expanded = merged.toNonIndexed();
  const { uv } = expanded.attributes;
  for (let i = 0; i < uv.count; i += 3) {
    const [a, b, c] = [0, 1, 2].map(j => new THREE.Vector2().fromBufferAttribute(uv, i + j));
    for (const { x, y } of [a, b, c]) {
      assert.ok(x >= Math.fround(.352) && x <= Math.fround(.577) &&
        y >= Math.fround(.171) && y <= Math.fround(.335), 'sample stays on the silver strip');
    }
    assert.ok(Math.abs(b.sub(a).cross(c.sub(a))) > 1e-12, 'each plate triangle samples a patch of paint');
  }
  const bounds = new THREE.Box3();
  plates.forEach((args, i) => {
    const expected = referencePlate(...args, i % 2);
    for (const name of ['position', 'normal', 'uv', 'color']) {
      const source = expected.attributes[name].array;
      const actual = expanded.attributes[name].array.subarray(i * source.length, (i + 1) * source.length);
      assert.equal(actual.findIndex((value, j) => !Object.is(value, source[j])), -1, name + ' plate ' + i);
    }
    expected.computeBoundingBox();
    bounds.union(expected.boundingBox);
  });
  merged.computeBoundingBox();
  assert.ok(merged.boundingBox.equals(bounds));
});

test('flat mineral faces keep their order alongside an indexed plate', () => {
  const mineral = new THREE.OctahedronGeometry(.49);
  const merged = adventureGeometry('test:plate-mineral', kit => {
    kit.plate(IRON, 0, -.357, 0, 1.303, .143, 1.107);
    kit.add(mineral, RUBY, 0, .061, 0);
  });
  const count = mineral.attributes.position.count;
  assert.equal(merged.index.count, 180 + count);
  const base = merged.attributes.position.count - count;
  for (let i = 0; i < count; i++) assert.equal(merged.index.getX(180 + i), base + i);
});
