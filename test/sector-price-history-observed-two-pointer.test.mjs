import test from 'node:test';
import assert from 'node:assert/strict';

import { COMMODITIES } from '../src/data/commodities.js';
import { priceHistoryPoints, marketHistoryFor } from '../src/economy/marketModel.js';

const goodId = COMMODITIES[0].id;
const ctx = {
  seed: 47, stationId: 'station_ceres', sectorId: null, goodId,
  baseEq: 720, eq: 720, demandMult: 1, dents: [], events: [], stations: [], goodPool: [],
};
const NOW = 1000, SPAN = 600, STEP = 100;
const tol = STEP / 2 + 1e-6;

// Reference oracle: the old per-point scan over the window-filtered sightings.
function oracleOrigin(t, observedTs) {
  const start = NOW - SPAN;
  const obs = (Array.isArray(observedTs) ? observedTs : [])
    .filter((o) => Number.isFinite(o) && o >= start - STEP && o <= NOW + STEP);
  return obs.some((o) => Math.abs(o - t) <= tol) ? 'observed' : 'modelled';
}
const strip = (pts) => pts.map(({ t, mid }) => ({ t, mid }));

test('unsorted, duplicate, out-of-window sightings match the oracle and never shift a point', () => {
  const baseline = priceHistoryPoints(ctx, NOW, SPAN, STEP, 64, null);
  const sightings = [
    950, 450, 450, 550, 549.9, 200, 300, 1100, 1200, NaN, Infinity, '500', ...Array(300).fill(700),
  ];
  const before = [...sightings];
  const pts = priceHistoryPoints(ctx, NOW, SPAN, STEP, 64, sightings);
  assert.deepEqual(sightings, before, 'caller sighting order is not mutated');
  assert.deepEqual(strip(pts), strip(baseline), 't/mid curve is identical with sightings');
  for (const p of pts) assert.equal(p.origin, oracleOrigin(p.t, sightings), `origin at t=${p.t}`);
  const clean = priceHistoryPoints(ctx, NOW, SPAN, STEP, 64, [450, 550, 700, 950]);
  assert.deepEqual(pts, clean, 'duplicates and out-of-window sightings change nothing');
  const shuffled = priceHistoryPoints(ctx, NOW, SPAN, STEP, 64, [...sightings].reverse());
  assert.deepEqual(shuffled, pts, 'sighting input order does not matter');
});

test('tolerance boundary: exactly half a step away is observed, just beyond is modelled', () => {
  const at = (o) => priceHistoryPoints(ctx, NOW, SPAN, STEP, 64, [o]).find((p) => p.t === 500);
  assert.equal(at(500 - STEP / 2).origin, 'observed');
  assert.equal(at(500 + STEP / 2).origin, 'observed');
  assert.equal(at(500 - STEP / 2 - 0.01).origin, 'modelled');
  assert.equal(at(500 + STEP / 2 + 0.01).origin, 'modelled');
});

test('live route: marketHistoryFor marks remembered sightings observed, rest modelled', () => {
  const state = {
    meta: { seed: 47 }, simTime: 2200, content: { commodities: COMMODITIES },
    player: { marketMemory: { station_ceres: { [goodId]: { seenAt: 2100 } } } },
    economy: {
      markets: { station_ceres: { [goodId]: {
        eq: 720, equilibrium: 720, baseEq: 720, role: 'none', dents: [], demandMult: 1, demandDrivers: [],
      } } },
      econEvents: [], marketIntel: { station_ceres: { seenAtT: 2190 } },
    },
  };
  const hist = marketHistoryFor(state, 'station_ceres', goodId, { spanS: 600, stepS: 100 });
  assert.ok(hist.length >= 2);
  assert.equal(hist.find((p) => p.t === 2100)?.origin, 'observed');
  assert.equal(hist.find((p) => p.t === 2200)?.origin, 'observed');
  assert.equal(hist.find((p) => p.t === 2000)?.origin, 'modelled');
});
