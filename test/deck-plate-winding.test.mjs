import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { buildDeckPlateGeometry } from '../src/render/arenaSets/foundrySet.js';
import { sharedDeckPlateGeometry, sharedHexPlateGeometry } from '../src/render/arenaSets/stageDeckUtils.js';

test('deck plates show their tops and outward-facing walls to a front-sided material', () => {
  const foundry = buildDeckPlateGeometry();
  for (const geo of [foundry, sharedDeckPlateGeometry(), sharedHexPlateGeometry()]) {
    const { position, normal } = geo.attributes;
    const vertex = i => geo.index ? geo.index.getX(i) : i;
    const point = i => new Vector3().fromBufferAttribute(position, vertex(i));
    const count = geo.index?.count ?? position.count;
    for (let i = 0; i < count; i += 3) {
      const a = point(i), b = point(i + 1), c = point(i + 2);
      const face = b.sub(a).cross(c.sub(a)).normalize();
      const label = `${geo.name} triangle ${i / 3}`;
      assert.ok(face.dot(a) > 0, `${label} faces the plate centre`);
      assert.ok(face.dot(new Vector3().fromBufferAttribute(normal, vertex(i))) > .999,
        `${label} disagrees with its lighting normal`);
    }
  }
  foundry.dispose();
});
