import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector2, Vector3 } from 'three';
import { buildSplitAsteroidGeometry } from '../src/render/splitAsteroidGeometry.js';
import { COMMON_ROCK_VARIANTS } from '../src/render/objectSpaceGeology.js';

test('split stone forms a closed shell with coherent normals and scan coordinates across hard edges', () => {
  for (const i of COMMON_ROCK_VARIANTS.keys()) {
    const g = buildSplitAsteroidGeometry(i);
    const { position, normal, uv } = g.attributes;
    const edges = new Map();
    for (let j = 0; j < g.index.count; j += 3) {
      const ids = g.index.array.subarray(j, j + 3);
      const p = Array.from(ids, id => new Vector3().fromBufferAttribute(position, id));
      const t = Array.from(ids, id => new Vector2().fromBufferAttribute(uv, id));
      // Match positions across UV, mineral and hard-normal splits. Every
      // physical edge has exactly one opposite half on the same shell.
      for (let k = 0; k < 3; k++) {
        const a = p[k].toArray().join(','), b = p[(k + 1) % 3].toArray().join(',');
        const key = a + '/' + b;
        assert.ok(!edges.has(key), 'duplicate directed edge');
        edges.set(key, b + '/' + a);
      }
      const n = p[1].sub(p[0]).cross(p[2].sub(p[0]));
      for (const id of ids) assert.ok(n.dot(new Vector3().fromBufferAttribute(normal, id)) > 0,
        'vertex normal must face out of its facet');
      assert.ok(t[1].sub(t[0]).cross(t[2].sub(t[0])) > 0, 'no collapsed or flipped scan projection');
    }
    for (const opposite of edges.values()) assert.ok(edges.has(opposite), 'open edge');
  }
});

test('each strike exposes an iron lens, a fresh face and weathered crust within one indexed draw', () => {
  let bytes = 0;
  for (const i of COMMON_ROCK_VARIANTS.keys()) {
    const g = buildSplitAsteroidGeometry(i);
    assert.equal(g.userData.spacefaceGeology.variantIndex, i);
    assert.equal(g.groups.length, 0);
    assert.ok(g.index.count / 3 <= 300, 'intact common rock costs 720 triangles');
    bytes += g.index.array.byteLength;
    for (const attribute of Object.values(g.attributes)) bytes += attribute.array.byteLength;
    const { position, color, sfGeologyPbr: response } = g.attributes;
    const iron = [];
    let fresh = 0, crust = 0, radius = 0;
    for (let j = 0; j < position.count; j++) {
      const point = new Vector3().fromBufferAttribute(position, j);
      radius = Math.max(radius, point.length());
      if (response.getZ(j) > .55 && response.getY(j) < .45) iron.push(point);
      if (color.getX(j) > 1 && response.getX(j) > .98) fresh++;
      if (color.getX(j) < .9 && response.getY(j) > .8) crust++;
    }
    assert.ok(radius > .9 && radius < 1.12, 'retains the physical rock envelope');
    assert.ok(iron.some(a => iron.some(b => a.distanceTo(b) > 1.5)), 'exposed iron crosses the broken face');
    assert.ok(fresh > 20 && crust > 20, 'cut and weathered faces share one material');
  }
  assert.ok(bytes < 100 * 1024, 'all five cached cuts stay under 100 KiB of vertex and index buffers');
});
