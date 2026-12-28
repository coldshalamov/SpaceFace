import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { FOUNDRY_BILLET } from '../src/data/foundryArenaPlan.js';
import { buildFoundryBillet } from '../src/render/foundryBillet.js';
import { buildPressTellLens } from '../src/render/arenaSets/foundryPressMachinery.js';

test('the crane and thrown hammer share one sealed casting and four independently readable shoes', () => {
  const load = buildFoundryBillet(FOUNDRY_BILLET);
  const loose = buildFoundryBillet(FOUNDRY_BILLET);
  const r = FOUNDRY_BILLET.radius;
  assert.equal(load.children.length, 2);
  let triangles = 0, bytes = 0;
  for (const [i, mesh] of load.children.entries()) {
    assert.equal(mesh.geometry, loose.children[i].geometry);
    assert.equal(mesh.material, loose.children[i].material);
    const geo = mesh.geometry;
    triangles += geo.index.count / 3;
    for (const a of [geo.index, ...Object.values(geo.attributes)]) bytes += a.array.byteLength;
  }
  assert.ok(triangles < 548 && bytes <= 14808);
  const [body, shoes] = load.children;
  body.geometry.computeBoundingBox();
  const max = new Vector3(.78, .8, .86).multiplyScalar(r);
  assert.ok(max.distanceTo(body.geometry.boundingBox.max) < 1e-4);
  assert.ok(max.negate().distanceTo(body.geometry.boundingBox.min) < 1e-4);

  const sides = new Set(), seams = new Map();
  for (const mesh of [body, shoes]) {
    const { index, attributes: { position, uv } } = mesh.geometry;
    const point = i => new Vector3().fromBufferAttribute(position, index.getX(i));
    for (let i = 0; i < index.count; i += 3) {
      const a = point(i), b = point(i+1), c = point(i+2);
      const n = b.clone().sub(a).cross(c.clone().sub(a));
      assert.ok(n.lengthSq() > 1e-8);
      if (mesh === body) {
        // Every hard edge has an opposing edge on the next face, including the recessed cap.
        for (const [x,y] of [[a,b],[b,c],[c,a]]) {
          const edge = x.toArray() + '>' + y.toArray();
          seams.set(edge, (seams.get(edge) || 0) + 1);
        }
        const u = index.getX(i), v = index.getX(i+1), w = index.getX(i+2);
        const area = (uv.getX(v) - uv.getX(u)) * (uv.getY(w) - uv.getY(u))
          - (uv.getY(v) - uv.getY(u)) * (uv.getX(w) - uv.getX(u));
        assert.ok(Math.abs(area) > 1e-9);
      } else {
        assert.ok(n.dot(a) > 0);
        const glow = mesh.geometry.attributes.color;
        const peak = Math.max(...[0, 1, 2].map(v => glow.getX(index.getX(i + v))));
        assert.ok(peak > .3, 'every triangle is part of a hot slot, no opaque plates behind the vents');
        const dir = n.normalize().round();
        sides.add(dir.toArray().join(','));
        for (const v of [a,b,c]) assert.ok(Math.min(Math.abs(v.x), Math.abs(v.z)) > .15 * r);
      }
    }
  }
  for (const [edge, count] of seams) {
    assert.equal(count, 1);
    assert.equal(seams.get(edge.split('>').reverse().join('>')), 1, edge);
  }
  assert.equal(sides.size, 5);
  load.setClampCutaway(true);
  assert.equal(body.visible, false);
  assert.equal(shoes.visible, true);
  assert.equal(loose.children[0].visible, true);
});

test('the two bright points on each pressed warning lens stay inside the steel cap', () => {
  const { attributes: { position, color, uv }, index } = buildPressTellLens();
  assert.equal(index.count / 3, 10);
  const points = new Set();
  let area = 0;
  for (let i = 0; i < index.count; i += 3) {
    const triangle = [0, 1, 2].map(v => {
      const j = index.getX(i + v);
      const point = new Vector3().fromBufferAttribute(position, j);
      assert.ok(Math.max(Math.abs(point.x), Math.abs(point.z)) <= .5);
      assert.ok(point.y >= -.3125 && point.y <= .5);
      assert.ok(uv.getX(j) <= 1, 'never enters the moving grate texture');
      if (color.getX(j) > 3) points.add(Math.sign(point.x));
      return point;
    });
    const [a, b, c] = triangle;
    const top = b.sub(a).cross(c.sub(a)).y;
    assert.ok(top > 0, 'the warning faces the overhead camera');
    area += top * .5;
  }
  assert.deepEqual(points, new Set([-1, 1]));
  assert.ok(area > .85 && area < 1, 'cut corners still cover the hazard seat');
});
