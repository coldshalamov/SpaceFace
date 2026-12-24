import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { effectiveFlightScale } from '../src/core/flightPacing.js';
import { PACE_CROWD } from '../src/data/paceCrowd.js';
import { workerRateAt } from './helpers/workerRateAt.mjs';

/** A pilot, and `count` hostiles as far off as `x`. */
function fight(count, x = 100) {
  const player = { id: 1, alive: true, type: 'ship', team: 0, pos: { x: 0, z: 0 } };
  const enemies = Array.from({ length: count }, (_, i) => ({ id: i + 2, alive: true, type: 'ship', team: 1, pos: { x, z: 0 }, data: { encounter: true } }));
  return { state: { mode: 'flight', playerId: 1, entities: new Map([[1, player]]), entityIndex: { shipLike: [player, ...enemies] } }, enemies };
}

test('a picture full of ships eases the world down, and it eases back once it has thinned', () => {
  const { state, enemies } = fight(PACE_CROWD.from);
  const sample = (time) => {
    const scale = effectiveFlightScale(state);
    workerRateAt(state, time);
    return scale;
  };
  enemies[0].pos.x = PACE_CROWD.rangeWU + 1;
  assert.equal(sample(0), 1);
  enemies[0].pos.x = 300;
  enemies[0].pos.z = 300;
  sample(50);
  assert.equal(state.paceAssist, 0, 'lateral separation counts on the flight plane');
  enemies[0].pos.z = 0;
  assert.equal(sample(100), 0.88);
  assert.equal(state.paceAssist, 1);
  assert.equal(state.timeScale, 0.88);
  assert.equal(workerRateAt(state, 320), 0.94, 'halfway through the 440 ms attack');
  assert.equal(workerRateAt(state, 600), 0.88);
  for (const foe of enemies.slice(PACE_CROWD.until)) foe.alive = false;
  assert.equal(sample(600), 0.88, 'one kill more or less does not make the clock flap');
  enemies[0].alive = false;
  assert.equal(effectiveFlightScale(state), 1);
  workerRateAt(state, 600);
  assert.equal(state.paceAssist, 0);
  assert.equal(workerRateAt(state, 820), 0.94, 'halfway through the 440 ms release');
  assert.equal(workerRateAt(state, 1100), 1);
});

test('round one runs at full speed: ten Wasps are a fight, not a crowd', () => {
  const { state } = fight(10);
  assert.equal(effectiveFlightScale(state), 1);
});

test('worker clock target shares the minimum with slow time and ignores allies', () => {
  const { state, enemies } = fight(PACE_CROWD.from);
  const effects = createTimeEffects(state);
  effects.set('tk', { scale: 0.3 });
  assert.equal(effectiveFlightScale(state), 0.3);
  effects.clear('tk');
  assert.equal(effectiveFlightScale(state), 0.88);
  for (const foe of enemies.slice(PACE_CROWD.until - 1)) foe.team = 2;
  assert.equal(effectiveFlightScale(state), 1);
});
