import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector2, Vector3 } from 'three';
import { createVisualFactory, invalidateVisualFactoryCaches } from '../src/render/visualFactory.js';
import { installVisualOverrides } from '../src/render/visualOverrides.js';

// Measure the longest and shortest axes of a texture-space circle after it
// lands on the triangle. Checking only the three edges misses diagonal smears.
function checkEnamel(mesh) {
  const { index, attributes: { position, uv, color } } = mesh.geometry;
  assert.equal(uv.count, position.count);
  assert.equal(color.count, position.count);
  const point = i => new Vector3().fromBufferAttribute(position, i);
  const texel = i => new Vector2().fromBufferAttribute(uv, i);
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i), b = index.getX(i + 1), c = index.getX(i + 2);
    const ab = point(b).sub(point(a)), ac = point(c).sub(point(a));
    const s = texel(b).sub(texel(a)), t = texel(c).sub(texel(a));
    const u = ab.clone().multiplyScalar(t.y).addScaledVector(ac, -s.y);
    const v = ac.clone().multiplyScalar(s.x).addScaledVector(ab, -t.x);
    // The common determinant cancels. For axis ratio r >= 1 this is r + 1/r.
    const ratioSum = (u.lengthSq() + v.lengthSq()) / u.clone().cross(v).length();
    assert.ok(ratioSum < 2.5, `${mesh.name} face ${i/3} exceeds 2:1 stretch or has collapsed UVs`);
  }
}

test('Foundry machines and rail props keep the vessel paint in scale on each part', t => {
  t.after(() => invalidateVisualFactoryCaches());
  const factory = installVisualOverrides(createVisualFactory());
  const build = (data, radius) => factory.build({
    id: 345, type: 'prop', alive: true, pos: { x: 0, z: 0 }, rot: 0, radius, data,
  });
  const enamel = build({ volatileBarrel: true }, 7).children[0].material;
  for (const [data, radius, draws, maxBytes] of [
    [{ volatileBarrel: true }, 7, 1, 64 * 1024],
    [{ isJanitorBot: true }, 8, 2, 96 * 1024],
    [{ pl68IronMawJaw: true, jawArmed: true }, 16, 4, 56 * 1024],
    [{ pl64Heckler: true }, 5, 1, 64 * 1024],
    [{ pl64Heckler: true, tapedUp: true }, 5, 1, 64 * 1024],
    [{ isTheGong: true }, 18, 3, 112 * 1024],
  ]) {
    const root = build(data, radius);
    const copy = build(data, radius * .75);
    let count = 0, bytes = 0;
    const seen = new Set();
    root.traverse(mesh => {
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      assert.equal(copy.getObjectByName(mesh.name)?.geometry.id, g.id);
      assert.equal(Array.isArray(mesh.material), false, mesh.name);
      count++;
      if (seen.has(g)) return;
      seen.add(g);
      for (const attribute of [...Object.values(g.attributes), g.index]) bytes += attribute.array.byteLength;
      if (mesh.name === 'Remaining spring travel' || mesh.name === 'Gong signal lenses') return;
      assert.equal(mesh.material.id, enamel.id);
      checkEnamel(mesh);
    });
    assert.equal(count, draws);
    assert.ok(bytes <= maxBytes, `${root.name} cached geometry ${bytes} bytes`);
  }
});
