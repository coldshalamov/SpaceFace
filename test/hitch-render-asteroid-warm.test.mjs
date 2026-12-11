import test from 'node:test';
import assert from 'node:assert/strict';
import { collectAsteroidInstancePoolRoots } from '../src/render/instanceLayer/instanceLayer.js';

test('opening admission collects dormant asteroid instance buckets before their first activation', () => {
  const mesh = { visible: false, count: 0 };
  const keyedMesh = { visible: false, count: 0 };
  const retiringMesh = { visible: false, count: 0 };
  const pool = {
    disposed: false,
    variants: [{ mesh }],
    keyed: new Map([['rock-key', { mesh: keyedMesh, retiring: { mesh: retiringMesh } }]]),
  };
  assert.deepEqual(collectAsteroidInstancePoolRoots(pool), [mesh, keyedMesh, retiringMesh]);
});
