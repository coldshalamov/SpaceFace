import test from 'node:test';
import assert from 'node:assert/strict';
import { createTimeEffects, easedPacingScale } from '../src/core/timeEffects.js';
import { pacingScaleForFrame, effectiveFlightScale } from '../src/core/flightPacing.js';

function fight() {
  const player = { id: 1, alive: true, type: 'ship', team: 0, pos: { x: 0, z: 0 } };
  const hull = (id, x, team = 1) => ({ id, alive: true, type: 'ship', team, pos: { x, z: 0 }, data: { encounter: true } });
  const enemies = [hull(2, 100), hull(3, 900), hull(4, 901)];
  return { state: { mode: 'flight', playerId: 1, entities: new Map([[1, player]]), entityIndex: { shipLike: [player, ...enemies] } }, enemies };
}

test('fallback clock eases in at three nearby hostile hulls and eases out again', () => {
  const { state, enemies } = fight();
  assert.equal(pacingScaleForFrame(state, 0), 1);
  enemies[2].pos.x = 500;
  enemies[2].pos.z = 800;
  pacingScaleForFrame(state, 50);
  assert.equal(state.paceAssist, 0, 'lateral separation counts on the flight plane');
  enemies[2].pos.z = 0;
  pacingScaleForFrame(state, 100);
  assert.equal(state.paceAssist, 1);
  assert.equal(state.timeScale, 0.88);
  assert.equal(easedPacingScale(state, 350), 0.94);
  assert.equal(easedPacingScale(state, 600), 0.88);
  enemies[1].alive = false;
  pacingScaleForFrame(state, 600);
  assert.equal(state.paceAssist, 0);
  assert.equal(easedPacingScale(state, 850), 0.94);
  assert.equal(easedPacingScale(state, 1100), 1);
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
