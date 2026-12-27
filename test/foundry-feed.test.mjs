import test from 'node:test';
import assert from 'node:assert/strict';
import { BELT_LENGTH, CONVEYORS, CRATES_PER_BELT, sampleCargoFeed } from '../src/render/arenaSets/foundryFeed.js';

test('the damaged conveyor catches, slips and advances with a queue clear of the next pallet', () => {
  const z = new Float64Array(CRATES_PER_BELT * CONVEYORS.length);
  const at = (seconds, reduce = false, visible = 3) => {
    sampleCargoFeed(z, seconds, visible, reduce);
    return z[0];
  };
  const start = at(0);
  assert.equal(at(0.3), start);
  assert.ok(at(0.5) > start);
  assert.equal(at(0.65), start);
  assert.equal(at(3), start + 33);
  assert.equal(at(1, true), start + 11);
  assert.equal(at(15, false, 2), start + 11);
  assert.equal(at(15), start + 165);
  for (let time = 0; time < 30; time += 0.25) {
    at(time);
    for (let i = 0; i < z.length; i++) {
      const b = Math.floor(i / CRATES_PER_BELT);
      assert.ok(Math.abs(z[i] - CONVEYORS[b].z) <= BELT_LENGTH / 2);
      for (let j = b * CRATES_PER_BELT; j < i; j++) assert.ok(Math.abs(z[i] - z[j]) > 12);
    }
  }
});
