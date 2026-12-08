import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareBudget, recordBudget, lowerBudget, allowedFor, parseBenchRows, ROW_IDS, MARGIN,
} from '../scripts/engine/budget-check.mjs';

const budget = {
  scenes: {
    swarm6: { allocBytesPerTick: 1000, entityWalksPerTick: 4, systemsPerTick: 40, aiThinksPerTick: 10, projectileHitsPerTick: 2 },
  },
};
const fine = { allocBytesPerTick: 1000, entityWalksPerTick: 4, systemsPerTick: 40, aiThinksPerTick: 10, projectileHitsPerTick: 2 };

test('a run inside its allowance passes, including exactly recorded x 1.10', () => {
  assert.equal(compareBudget(budget, { swarm6: fine }).ok, true);
  const edge = { ...fine, allocBytesPerTick: allowedFor(1000) };
  assert.equal(allowedFor(1000), 1000 * MARGIN);
  assert.equal(compareBudget(budget, { swarm6: edge }).ok, true);
});

test('one row over its allowance fails the whole gate and names the row', () => {
  const r = compareBudget(budget, { swarm6: { ...fine, entityWalksPerTick: 4.5 } });
  assert.equal(r.ok, false);
  assert.deepEqual(r.rows.filter((x) => x.status === 'over').map((x) => x.row), ['entityWalksPerTick']);
});

test('a recorded row the bench stops reporting fails, and so does a missing scene', () => {
  const dropped = { ...fine, aiThinksPerTick: null };
  assert.equal(compareBudget(budget, { swarm6: dropped }).ok, false);
  assert.equal(compareBudget(budget, {}).ok, false);
});

test('a row below its record passes and is flagged lower; unrecorded bench rows never fail', () => {
  const r = compareBudget({ scenes: { swarm6: { systemsPerTick: 40 } } }, { swarm6: { systemsPerTick: 30, aiThinksPerTick: 99 } });
  assert.equal(r.ok, true);
  assert.equal(r.rows.find((x) => x.row === 'systemsPerTick').status, 'lower');
  assert.equal(r.rows.find((x) => x.row === 'aiThinksPerTick').status, 'unrecorded');
});

test('lowerBudget only ever moves a row down', () => {
  const { budget: next, moved } = lowerBudget(budget, { swarm6: { ...fine, systemsPerTick: 38, aiThinksPerTick: 10.5 } });
  assert.equal(next.scenes.swarm6.systemsPerTick, 38);
  assert.equal(next.scenes.swarm6.aiThinksPerTick, 10);
  assert.equal(moved.length, 1);
});

test('recordBudget keeps the rows it was given and parseBenchRows reads the bench line', () => {
  const rec = recordBudget({ swarm6: { ...fine, entityWalksPerTick: null } });
  assert.deepEqual(Object.keys(rec.scenes.swarm6).sort(), ROW_IDS.filter((id) => id !== 'entityWalksPerTick').sort());
  assert.deepEqual(parseBenchRows('noise\nBUDGET_ROWS {"ticks":3}\n'), { ticks: 3 });
  assert.equal(parseBenchRows('nothing'), null);
});
