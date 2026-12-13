import test from 'node:test';
import assert from 'node:assert/strict';
import {
  compareSoak, compareBudget, recordBudget, lowerBudget, allowedFor, parseBenchRows, parseP99Rows,
  ROW_IDS, ADVISORY_ROW_IDS, MARGIN,
} from '../scripts/engine/budget-check.mjs';
import { stepStats, burstWindows, P99_ROW_IDS } from '../scripts/lib/bench-rows/p99.mjs';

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

const budgetWithP99 = {
  scenes: {
    swarm12: { ...fine, stepP99Ms: 46.24, stepMaxMs: 128.1, waveArrivalP99Ms: 50, massDeathMaxMs: 90 },
  },
};
const fineP99 = { ...fine, stepP99Ms: 46.24, stepMaxMs: 128.1, waveArrivalP99Ms: 50, massDeathMaxMs: 90 };

test('p99/max rows are advisory: over the allowance or missing, they report but never fail the gate', () => {
  assert.deepEqual(P99_ROW_IDS, ADVISORY_ROW_IDS);
  const over = compareBudget(budgetWithP99, { swarm12: { ...fineP99, stepP99Ms: 900, stepMaxMs: 900 } });
  assert.equal(over.ok, true);
  assert.deepEqual(
    over.rows.filter((x) => x.status === 'over').map((x) => [x.row, x.advisory]),
    [['stepP99Ms', true], ['stepMaxMs', true]],
  );
  const missing = compareBudget(budgetWithP99, { swarm12: { ...fine, stepP99Ms: null } });
  assert.equal(missing.ok, true);
  assert.equal(missing.rows.find((x) => x.row === 'stepP99Ms').status, 'missing');
  // A counter over its allowance in the same run still fails the whole gate.
  const counterOver = compareBudget(budgetWithP99, { swarm12: { ...fineP99, aiThinksPerTick: 11.1 } });
  assert.equal(counterOver.ok, false);
});

test('recordBudget records the p99/max rows; lowerBudget never re-baselines milliseconds down', () => {
  const rec = recordBudget({ swarm12: fineP99 });
  assert.equal(rec.scenes.swarm12.stepP99Ms, 46.24);
  assert.equal(rec.scenes.swarm12.waveArrivalP99Ms, 50);
  const { budget: next, moved } = lowerBudget(budgetWithP99, { swarm12: { ...fineP99, stepP99Ms: 8, systemsPerTick: 38 } });
  assert.equal(next.scenes.swarm12.systemsPerTick, 38);
  assert.equal(next.scenes.swarm12.stepP99Ms, 46.24);
  assert.deepEqual(moved.map((m) => m.row), ['systemsPerTick']);
  assert.deepEqual(parseP99Rows('noise\nP99_ROWS {"stepP99Ms":46.24}\n'), { stepP99Ms: 46.24 });
  assert.equal(parseP99Rows('nothing'), null);
});

test('stepStats uses the bench quantile and burstWindows splits the span into two segments', () => {
  const times = Array.from({ length: 100 }, (_, i) => i + 1); // 1..100 ms
  assert.deepEqual(stepStats(times), { p99: 99, max: 100, ticks: 100 });
  assert.deepEqual(stepStats([]), { p99: null, max: null, ticks: 0 });
  const w = burstWindows(1200);
  assert.deepEqual(w, { waveArrival: { at: 400, len: 120 }, massDeath: { at: 800, len: 120 } });
  assert.equal(stepStats(times.slice(w.waveArrival.at, w.waveArrival.at + w.waveArrival.len)).ticks, 0);
  assert.equal(burstWindows(60), null);
});

const burstBudget = { scenes: { swarm6: { maxPerTick: { spawnUnits: 16, bodyMints: 12 } } } };
const burstMeasured = { swarm6: { maxPerTick: { spawnUnits: 16, bodyMints: 12 } } };

test('burst caps pass at the exact boundary and fail over it', () => {
  assert.equal(compareBudget(burstBudget, burstMeasured).ok, true);
  const over = compareBudget(burstBudget, { swarm6: { maxPerTick: { spawnUnits: 17, bodyMints: 12 } } });
  assert.equal(over.ok, false);
  const row = over.rows.find((x) => x.row === 'maxPerTick.spawnUnits');
  assert.equal(row.row, 'maxPerTick.spawnUnits');
  assert.equal(row.status, 'over');
});

test('missing or invalid burst caps fail the gate', () => {
  const oneMissing = compareBudget(burstBudget, { swarm6: { maxPerTick: { spawnUnits: 16 } } });
  assert.equal(oneMissing.ok, false);
  assert.equal(oneMissing.rows.find((x) => x.row === 'maxPerTick.bodyMints').status, 'missing');
  const wholeMissing = compareBudget(burstBudget, { swarm6: {} });
  assert.equal(wholeMissing.ok, false);
  assert.equal(wholeMissing.rows.find((x) => x.row === 'maxPerTick.spawnUnits').status, 'missing');
  assert.equal(compareBudget(burstBudget, { swarm6: { maxPerTick: { spawnUnits: -1, bodyMints: 12 } } }).ok, false);
  assert.equal(compareBudget(burstBudget, { swarm6: { maxPerTick: { spawnUnits: 16.5, bodyMints: 12 } } }).ok, false);
});

test('lowerBudget preserves burst caps even when smaller values are observed', () => {
  const { budget: next } = lowerBudget(burstBudget, { swarm6: { maxPerTick: { spawnUnits: 1, bodyMints: 1 } } });
  assert.deepEqual(next.scenes.swarm6.maxPerTick, { spawnUnits: 16, bodyMints: 12 });
});

test('combat rescan scales with the observed roster, and recording never overwrites an authored cap', () => {
  const previous = { scenes: { swarm6: { maxPerTick: { combatRescan: { slices: 30 } } } } };
  const observed = { swarm6: { maxPerTick: { combatRoster: 61, combatRescan: 3 } } };
  assert.equal(compareBudget(previous, observed).ok, true);
  observed.swarm6.maxPerTick.combatRoster = 60;
  assert.equal(compareBudget(previous, observed).ok, false);
  delete observed.swarm6.maxPerTick.combatRoster;
  assert.equal(compareBudget(previous, observed).ok, false);
  assert.deepEqual(recordBudget(observed, previous).scenes.swarm6, previous.scenes.swarm6);
});

test('the soak compares retained memory and live work at matched fight checkpoints', () => {
  const policy = { maxGrowthPercent: 15 };
  const samples = [3600, 36000, 72000].map(tick => ({ tick, writes: tick, rows: 64,
    retained: { heap: 1000, listeners: 100, entities: 80, pendingSpawns: 0, tableBytes: 256, replyTail: 0, hitchSlots: 32 } }));
  const last = samples[2].retained;
  last.heap = 1150;
  assert.ok(compareSoak(policy, samples).ok);
  assert.equal(compareSoak(policy, samples.slice(1)).ok, false);
  last.heap++;
  last.pendingSpawns = 1;
  delete samples[1].retained.listeners;
  assert.deepEqual(compareSoak(policy, samples).rows.filter(r => r.status !== 'ok').map(r => [r.row, r.status]),
    [['heap', 'over'], ['pendingSpawns', 'over'], ['listeners', 'missing']]);
});

test('recording cannot raise the allocation ceiling or drop the soak policy', () => {
  const previous = { ...budget, soak: { maxGrowthPercent: 15 } };
  assert.throws(() => recordBudget({ swarm6: { ...fine, allocBytesPerTick: 1001 } }, previous), /allocBytesPerTick/);
  assert.throws(() => recordBudget({ swarm6: {} }, previous), /allocBytesPerTick/);
  assert.deepEqual(recordBudget({ swarm6: fine }, previous).soak, previous.soak);
});
