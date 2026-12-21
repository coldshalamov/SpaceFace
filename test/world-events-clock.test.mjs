import test from 'node:test';
import assert from 'node:assert/strict';

import { rushHourAt, stationFirstWatchOffsetS, stationShiftAt } from '../src/data/worldCalendar.js';
import {
  WORLD_EVENTS, WORLD_EVENT_BY_ID, WORLD_EVENT_DAY_S, WORLD_EVENT_SECTORS,
  worldEventsForSector, worldEventOccurrence, worldEventLeadPos, worldEventPathHeading,
  worldEventShopRowsForStation,
} from '../src/data/worldEvents.js';
import { imposedRunForEvent, marketRowsFor } from '../src/economy/marketModel.js';

test('the Ceres long change spans the outbound and inbound rush at first watch', () => {
  const station = 'station_ceres';
  assert.equal(stationFirstWatchOffsetS(station), 296);
  assert.equal(stationShiftAt(station, 296).index, 0);
  const row = WORLD_EVENT_BY_ID.ceres_long_change;
  const occ = worldEventOccurrence(row, 2 * WORLD_EVENT_DAY_S + 296);
  assert.equal(occ.phase, 'live');
  assert.equal(occ.liveStartT, 1451);
  assert.equal(occ.liveEndT, 1571);
  assert.ok(rushHourAt(station, occ.liveStartT + 1).active);
  assert.ok(rushHourAt(station, occ.liveEndT - 1).active);
  assert.deepEqual(worldEventLeadPos(row, occ.liveStartT), { x: 300, z: 2150 });
});

test('each sector has at most one live event at a time through day forty', () => {
  assert.equal(WORLD_EVENTS.length, 10);
  assert.equal(WORLD_EVENT_SECTORS.length, 4);
  const seen = new Set();
  for (const sectorId of WORLD_EVENT_SECTORS) {
    const rows = worldEventsForSector(sectorId);
    assert.ok(Object.isFrozen(rows));
    assert.equal(rows, worldEventsForSector(sectorId));
    for (let t = 0; t < 41 * WORLD_EVENT_DAY_S; t += 10) {
      let active = null;
      for (const row of rows) {
        if (worldEventOccurrence(row, t)?.phase !== 'live') continue;
        assert.equal(active, null, sectorId + ' overlap at ' + t + ' with ' + row.id);
        active = row.id;
        seen.add(row.id);
      }
    }
  }
  assert.equal(seen.size, 10);
});

test('even previews stay out of the opening two days', () => {
  for (const row of WORLD_EVENTS) {
    for (let t = 0; t < 1200; t++) {
      assert.equal(worldEventOccurrence(row, t), null, row.id + ' at ' + t);
    }
  }
});

test('the next barge preview takes over from the previous crossing’s aftermath', () => {
  const row = WORLD_EVENT_BY_ID.helios_candle_barge;
  assert.equal(worldEventOccurrence(row, 1200).phase, 'soon');
  assert.equal(worldEventOccurrence(row, 1320).phase, 'live');
  assert.equal(worldEventOccurrence(row, 1535).phase, 'after');
  assert.equal(worldEventOccurrence(row, 1799).key, 'helios_candle_barge:2');
  assert.deepEqual(worldEventOccurrence(row, 1800), {
    day: 3, key: 'helios_candle_barge:3', phase: 'soon', liveStartT: 1920, liveEndT: 2135, elapsedS: -120,
  });
});

function nearPoint(actual, x, z) {
  assert.ok(Math.hypot(actual.x - x, actual.z - z) < 1e-6, JSON.stringify(actual));
}

test('the barge and its heading follow the bend and stop at the Array', () => {
  const row = WORLD_EVENT_BY_ID.helios_candle_barge;
  const first = Math.hypot(2520, -1100);
  const last = Math.hypot(-140, -640);
  assert.deepEqual(worldEventLeadPos(row, 1200), { x: -820, z: 1000 });
  nearPoint(worldEventPathHeading(row, 1200), 2520 / first, -1100 / first);
  nearPoint(worldEventLeadPos(row, 1420), -820 + 1600 * 2520 / first, 1000 - 1600 * 1100 / first);
  const pastBend = 180 * 16 - first;
  nearPoint(worldEventLeadPos(row, 1500), 1700 - pastBend * 140 / last, -100 - pastBend * 640 / last);
  for (const t of [1534, 1535]) {
    assert.deepEqual(worldEventLeadPos(row, t), { x: 1560, z: -740 });
    nearPoint(worldEventPathHeading(row, t), -140 / last, -640 / last);
  }
});

test('Coalition gets four minutes of cheap metal after the day four ingot train', () => {
  const shop = worldEventShopRowsForStation('station_coalition', 3000);
  assert.ok(Object.isFrozen(shop));
  assert.equal(shop, worldEventShopRowsForStation('station_coalition', 3599));
  const train = shop.find(ev => ev.id === 'we_vesta_ingot_train_d4');
  assert.deepEqual(train, {
    id: 'we_vesta_ingot_train_d4', type: 'boom', stationId: 'station_coalition',
    goods: ['cmdty_refined_metals'], commodityId: 'cmdty_refined_metals',
    tStart: 2740, tEnd: 2980, cause: 'world_event:vesta_ingot_train', scheduled: true, regime: null,
  });
  assert.ok(Object.isFrozen(train) && Object.isFrozen(train.goods));
  assert.equal(imposedRunForEvent(train), null);
});

test('every event affects a listed good and its price expires before the next occurrence', () => {
  for (const { id, shop, everyDays } of WORLD_EVENTS) {
    assert.ok(marketRowsFor(null, shop.stationId)[shop.commodityId], id);
    const rows = worldEventShopRowsForStation(shop.stationId, 15 * WORLD_EVENT_DAY_S)
      .filter(ev => ev.cause === 'world_event:' + id);
    assert.equal(rows.length, 8 / everyDays, id);
    for (let i = 1; i < rows.length; i++) {
      assert.ok(rows[i].tEnd < rows[i - 1].tStart, id);
    }
  }
});

test('radio and chart words have no digits and radio calls fit three sentences', () => {
  assert.equal(WORLD_EVENT_BY_ID.helios_spine_grab.chart.soon, null);
  for (const row of WORLD_EVENTS) {
    for (const line of [row.announce, row.after]) {
      assert.doesNotMatch(line, /\d/, row.id);
      assert.ok(line.split(/[.!?]+/).filter(Boolean).length <= 3, row.id);
    }
    for (const label of Object.values(row.chart)) {
      if (label !== null) assert.doesNotMatch(label, /\d/, row.id);
    }
  }
});
