import test from 'node:test';
import assert from 'node:assert/strict';

import {
  activeStationEvents, economyLiveEvents, eventsAffecting,
  sectorEventContext, stationEventRows,
} from '../src/economy/marketModel.js';

const TRAIN_ID = 'we_vesta_ingot_train_d2';

test('the day-2 ingot-train shop row moves Coalition refined metal only inside its window', () => {
  const ctx = sectorEventContext(null, 'sector_helios_prime');

  // Day 2 ends at 1540; the row runs 1540-1780 (four minutes at the profile midpoint).
  const at1550 = eventsAffecting(0x5face, 'sector_helios_prime', 'station_coalition',
    'cmdty_refined_metals', 1550, [], ctx.stationIds, ctx.goodPool, ctx);
  const train = at1550.active.find((ev) => ev.id === TRAIN_ID);
  assert.ok(train, 'train row active at 1550');
  assert.equal(train.type, 'boom');
  assert.equal(train.levelMult, (0.70 + 0.85) / 2);
  assert.equal(train.spreadMult, (1.00 + 1.20) / 2);
  assert.equal(train.regime, null);

  const at1530 = eventsAffecting(0x5face, 'sector_helios_prime', 'station_coalition',
    'cmdty_refined_metals', 1530, [], ctx.stationIds, ctx.goodPool, ctx);
  assert.ok(!at1530.active.some((ev) => ev.id === TRAIN_ID), 'train row absent at 1530');

  const at1790 = eventsAffecting(0x5face, 'sector_helios_prime', 'station_coalition',
    'cmdty_refined_metals', 1790, [], ctx.stationIds, ctx.goodPool, ctx);
  assert.ok(!at1790.active.some((ev) => ev.id === TRAIN_ID), 'train row absent at 1790');
});

test('the news reads see the same world row as the price', () => {
  const ctx = sectorEventContext(null, 'sector_helios_prime');

  const station = activeStationEvents(0x5face, 'sector_helios_prime', 'station_coalition',
    1550, [], ctx.stationIds, ctx.goodPool, ctx);
  assert.ok(station.some((ev) => ev.id === TRAIN_ID), 'activeStationEvents at 1550');

  const rows = stationEventRows({ stationId: 'station_coalition', events: [] }, 1500, 2200);
  assert.ok(rows.some((ev) => ev.id === TRAIN_ID), 'stationEventRows over 1500-2200');

  const state = { economy: {}, meta: { seed: 0x5face }, simTime: 1550 };
  const live = economyLiveEvents(state, 1550, 'station_coalition');
  assert.ok(live.some((ev) => ev.id === TRAIN_ID), 'economyLiveEvents at 1550');
});

test('a pilot-caused row stacks with the world row instead of replacing it', () => {
  const ctx = sectorEventContext(null, 'sector_helios_prime');
  const dynamic = [{
    id: 'x', type: 'convoy_lost', stationId: 'station_coalition',
    goods: ['cmdty_refined_metals'], tStart: 1540, tEnd: 1780,
    levelMult: 1.35, spreadMult: 1.4,
  }];

  const res = eventsAffecting(0x5face, 'sector_helios_prime', 'station_coalition',
    'cmdty_refined_metals', 1550, dynamic, ctx.stationIds, ctx.goodPool, ctx);
  assert.ok(res.active.some((ev) => ev.id === 'x'), 'dynamic row active');
  assert.ok(res.active.some((ev) => ev.id === TRAIN_ID), 'world row still active');

  const product = res.active.reduce((acc, ev) => acc * (Number(ev.levelMult) || 1), 1);
  assert.ok(Math.abs(res.levelMult - product) < 1e-9,
    `levelMult ${res.levelMult} equals active product ${product}`);
});

test('an ended world row does not cancel a dynamic row aftermath regime', () => {
  const ctx = sectorEventContext(null, 'sector_helios_prime');
  // The train world row ends at 1780 carrying regime null. A dynamic squeeze
  // row that ended earlier (1700) must still impose its aftermath at 1800.
  const dynamic = [{
    id: 'dyn-squeeze', type: 'shortage', stationId: 'station_coalition',
    goods: ['cmdty_refined_metals'], tStart: 1400, tEnd: 1700,
    levelMult: 1.4, spreadMult: 1.3, regime: 'squeeze',
  }];

  const withDyn = eventsAffecting(0x5face, 'sector_helios_prime', 'station_coalition',
    'cmdty_refined_metals', 1800, dynamic, ctx.stationIds, ctx.goodPool, ctx);
  assert.equal(withDyn.imposed?.kind, 'squeeze', 'earlier squeeze aftermath survives the ended world row');

  const alone = eventsAffecting(0x5face, 'sector_helios_prime', 'station_coalition',
    'cmdty_refined_metals', 1800, [], ctx.stationIds, ctx.goodPool, ctx);
  assert.equal(alone.imposed, null, 'world row alone imposes no aftermath');
});
