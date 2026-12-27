import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { buildGateCasting } from '../src/render/arenaSets/foundryGateCasting.js';

test('the mirrored Foundry gate plates have no folded triangles on either cap', () => {
  const geometry = buildGateCasting();
  const { position, normal } = geometry.attributes;
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), n = new Vector3();
  const indices = geometry.index.array;
  for (let i = 0; i < indices.length; i += 3) {
    a.fromBufferAttribute(position, indices[i]);
    b.fromBufferAttribute(position, indices[i + 1]);
    c.fromBufferAttribute(position, indices[i + 2]);
    if (a.x !== b.x || a.x !== c.x) continue;
    const face = b.sub(a).cross(c.sub(a)).normalize();
    for (let j = i; j < i + 3; j++) {
      n.fromBufferAttribute(normal, indices[j]);
      assert.ok(face.dot(n) > .999, `cap triangle ${i / 3} folds back on its plate`);
    }
  }
  geometry.dispose();
});
