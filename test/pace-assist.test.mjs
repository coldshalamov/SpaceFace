import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { effectiveFlightScale } from '../src/core/flightPacing.js';
import { workerRateAt } from './helpers/workerRateAt.mjs';

function fight() {
  const player = { id: 1, alive: true, type: 'ship', team: 0, pos: { x: 0, z: 0 } };
  const hull = (id, x, team = 1) => ({ id, alive: true, type: 'ship', team, pos: { x, z: 0 }, data: { encounter: true } });
  const enemies = [hull(2, 100), hull(3, 900), hull(4, 901)];
  return { state: { mode: 'flight', playerId: 1, entities: new Map([[1, player]]), entityIndex: { shipLike: [player, ...enemies] } }, enemies };
}

test('pace assist eases in at three nearby hostile hulls and eases out again', () => {
  const { state, enemies } = fight();
  const sample = (time) => {
    const scale = effectiveFlightScale(state);
    workerRateAt(state, time);
    return scale;
  };
  assert.equal(sample(0), 1);
  enemies[2].pos.x = 500;
  enemies[2].pos.z = 800;
  sample(50);
  assert.equal(state.paceAssist, 0, 'lateral separation counts on the flight plane');
  enemies[2].pos.z = 0;
  assert.equal(sample(100), 0.88);
  assert.equal(state.paceAssist, 1);
  assert.equal(state.timeScale, 0.88);
  assert.equal(workerRateAt(state, 320), 0.94, 'halfway through the 440 ms attack');
  assert.equal(workerRateAt(state, 600), 0.88);
  enemies[1].alive = false;
  assert.equal(effectiveFlightScale(state), 1);
  workerRateAt(state, 600);
  assert.equal(state.paceAssist, 0);
  assert.equal(workerRateAt(state, 820), 0.94, 'halfway through the 440 ms release');
  assert.equal(workerRateAt(state, 1100), 1);
});

test('worker clock target shares the minimum with slow time and ignores allies', () => {
  const { state, enemies } = fight();
  const effects = createTimeEffects(state);
  enemies[2].pos.x = 500;
  effects.set('tk', { scale: 0.3 });
  assert.equal(effectiveFlightScale(state), 0.3);
  effects.clear('tk');
  assert.equal(effectiveFlightScale(state), 0.88);
  enemies[2].team = 2;
  assert.equal(effectiveFlightScale(state), 1);
});
