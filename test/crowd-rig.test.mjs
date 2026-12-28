import test from 'node:test';
import assert from 'node:assert/strict';
import { joinRuns, isFullEnemy } from '../scripts/lib/crowdRig.mjs';

test('the same fight run again: real times come from the middle run, own cost from each step\'s best', () => {
  const run = (stepMs, p95, full = 3) => ({ status: 'measured', stepMs, step: { p95 }, under16_7: 1, controlMs: {}, kills: { full }, killedBy: {} });
  const joined = joinRuns([run([5, 40, 6], 40), run([20, 8, 7], 20), run([30, 9, 30], 30)]);
  assert.equal(joined.step.p95, 30);
  assert.deepEqual([joined.ownCost.worst, joined.ownCost.min, joined.ownCost.under16_7], [8, 5, 1]);
  assert.equal(joined.stepMs, undefined);
  assert.equal(joinRuns([run([5], 5), run([5], 5, 4)]).status, 'invalid', 'another fight proves nothing about this one');
});

test('a grabbed light enemy wearing a ship body is not one of the full ships held', () => {
  const state = { playerId: 1, entities: new Map([[1, { id: 1, team: 0 }]]) };
  const ship = { id: 2, type: 'ship', team: 1, alive: true, data: {} };
  assert.equal(isFullEnemy(state, ship), true);
  assert.equal(isFullEnemy(state, { ...ship, id: 3, data: { lightRow: { slot: 0, gen: 0 } } }), false);
});
