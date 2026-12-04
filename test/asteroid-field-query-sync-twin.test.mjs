// queryAsteroidField is a synchronous twin of the chunked generator: same cells, same row order.
// The force-field and impulse gathers call it every step, so it must stay allocation-light AND
// byte-identical in what it returns (both the cell path and the oversize-disc key-scan path).
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import {
  ensureAsteroidField,
  insertAsteroidFieldRock,
  queryAsteroidField,
  queryAsteroidFieldSteps,
} from '../src/world/asteroidField.js';

function drain(state, pos, radius) {
  const out = [];
  const it = queryAsteroidFieldSteps(state, pos, radius, out, Infinity);
  while (!it.next().done);
  return out;
}

test('sync asteroid query returns exactly what the generator drain returns', () => {
  const state = createGameState();
  ensureAsteroidField(state);
  let seed = 12345;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 160; i++) {
    insertAsteroidFieldRock(state, {
      id: 9000 + i,
      pos: { x: (rnd() - 0.5) * 3000, z: (rnd() - 0.5) * 3000 },
      radius: 6 + rnd() * 30,
    });
  }
  const probes = [
    [{ x: 0, z: 0 }, 60], [{ x: 100, z: -200 }, 400], [{ x: -1900, z: -2460 }, 620],
    [{ x: 0, z: 0 }, 5000], [{ x: 1400, z: 1400 }, 250], [{ x: 0, z: 0 }, 0], [{ x: 0, z: 0 }, NaN],
  ];
  const reused = [];
  let nonEmpty = 0;
  for (const [pos, radius] of probes) {
    const expected = drain(state, pos, radius).map((r) => r.id);
    const fresh = queryAsteroidField(state, pos, radius).map((r) => r.id);
    const into = queryAsteroidField(state, pos, radius, reused).map((r) => r.id);
    assert.deepEqual(fresh, expected, `fresh out, r=${radius}`);
    assert.deepEqual(into, expected, `reused out, r=${radius}`);
    if (expected.length) nonEmpty++;
  }
  assert.ok(nonEmpty >= 4, 'probes must actually hit rocks');
});
