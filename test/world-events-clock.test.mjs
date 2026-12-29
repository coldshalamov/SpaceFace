import test from 'node:test';
import assert from 'node:assert/strict';

import { rushHourAt, stationFirstWatchOffsetS, stationShiftAt } from '../src/data/worldCalendar.js';
import {
  WORLD_EVENTS, WORLD_EVENT_BY_ID, WORLD_EVENT_DAY_S, WORLD_EVENT_SECTORS, WORLD_EVENT_SOON_S,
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

// K5: one regional clock across long absences. The timetable oracle below is
// derived only from the authored row fields (firstDay/everyDays/offsetS), so
// "next scheduled event" is checked independently of the occurrence reader.
function nextScheduledLive(sectorId, t) {
  let best = null;
  for (const row of worldEventsForSector(sectorId)) {
    for (let day = row.firstDay; day < 400; day++) {
      if ((day - row.firstDay) % row.everyDays !== 0) continue;
      const liveStartT = day * WORLD_EVENT_DAY_S + row.offsetS;
      if (liveStartT <= t) continue;
      if (!best || liveStartT < best.liveStartT) {
        best = { id: row.id, day, key: row.id + ':' + day, liveStartT };
      }
      break; // days ascend: the first future start is this row's earliest
    }
  }
  return best;
}

test('every row crosses soon, live and after on its exact boundary ticks', () => {
  for (const row of WORLD_EVENTS) {
    const day = row.firstDay + row.everyDays * 3;
    const leadS = Math.max(WORLD_EVENT_SOON_S, row.announceS);
    const liveStartT = day * WORLD_EVENT_DAY_S + row.offsetS;
    const liveEndT = liveStartT + row.liveS;
    const key = row.id + ':' + day;
    const soonStart = worldEventOccurrence(row, liveStartT - leadS);
    assert.equal(soonStart?.key, key, row.id + ' soon start');
    assert.equal(soonStart?.phase, 'soon', row.id + ' soon start phase');
    assert.equal(worldEventOccurrence(row, liveStartT - 1)?.phase, 'soon', row.id + ' liveStart-1');
    assert.deepEqual(worldEventOccurrence(row, liveStartT), {
      day, key, phase: 'live', liveStartT, liveEndT, elapsedS: 0,
    }, row.id + ' liveStart');
    assert.equal(worldEventOccurrence(row, liveEndT - 1)?.phase, 'live', row.id + ' liveEnd-1');
    const after = worldEventOccurrence(row, liveEndT);
    assert.equal(after?.key, key, row.id + ' liveEnd key');
    assert.equal(after?.phase, 'after', row.id + ' liveEnd phase');
    assert.equal(after?.elapsedS, row.liveS, row.id + ' liveEnd elapsed');

    const nextDay = day + row.everyDays;
    const nextKey = row.id + ':' + nextDay;
    const nextLiveStartT = nextDay * WORLD_EVENT_DAY_S + row.offsetS;
    const afterEndT = liveEndT + row.afterS;
    if (afterEndT <= nextLiveStartT - leadS) {
      assert.equal(worldEventOccurrence(row, afterEndT - 1)?.key, key, row.id + ' afterEnd-1');
      assert.notEqual(worldEventOccurrence(row, afterEndT)?.key, key, row.id + ' afterEnd');
    } else {
      // Tomorrow's preview takes over before today's aftermath window closes.
      assert.equal(worldEventOccurrence(row, afterEndT - 1)?.phase, 'soon', row.id + ' afterEnd-1 preview');
      assert.equal(worldEventOccurrence(row, afterEndT - 1)?.key, nextKey, row.id + ' afterEnd-1 next');
      assert.equal(worldEventOccurrence(row, afterEndT)?.key, nextKey, row.id + ' afterEnd next');
    }
    assert.equal(worldEventOccurrence(row, nextLiveStartT - 1)?.phase, 'soon', row.id + ' next liveStart-1');
    assert.equal(worldEventOccurrence(row, nextLiveStartT - 1)?.key, nextKey, row.id + ' next liveStart-1 key');
    assert.equal(worldEventOccurrence(row, nextLiveStartT)?.phase, 'live', row.id + ' next liveStart');
    assert.equal(worldEventOccurrence(row, nextLiveStartT)?.key, nextKey, row.id + ' next liveStart key');
  }
});

test('opening exemptions are per row: each first preview starts on its own tick', () => {
  const firstSoonById = {
    helios_candle_barge: 1200, helios_customs_comb: 1440, helios_spine_grab: 3240,
    ceres_long_change: 1331, ceres_rock_rain: 1500, ceres_walkout: 1710,
    vesta_ingot_train: 1200, vesta_blow_down: 1450, vesta_scrap_bell: 2080,
    io_the_wake: 1260,
  };
  for (const row of WORLD_EVENTS) {
    const firstSoon = firstSoonById[row.id];
    const leadS = Math.max(WORLD_EVENT_SOON_S, row.announceS);
    assert.equal(typeof firstSoon, 'number', row.id + ' has a pinned first preview');
    assert.equal(worldEventOccurrence(row, firstSoon - 1), null, row.id + ' before first preview');
    assert.deepEqual(worldEventOccurrence(row, firstSoon), {
      day: row.firstDay, key: row.id + ':' + row.firstDay, phase: 'soon',
      liveStartT: firstSoon + leadS, liveEndT: firstSoon + leadS + row.liveS, elapsedS: -leadS,
    }, row.id + ' first preview');
    assert.equal(firstSoon + leadS, row.firstDay * WORLD_EVENT_DAY_S + row.offsetS, row.id + ' first live start');
  }
});

test('the next scheduled event in each sector is the earliest future live start', () => {
  for (const sectorId of WORLD_EVENT_SECTORS) {
    const probes = [0, 1199, 1200, 10 * WORLD_EVENT_DAY_S];
    for (const row of worldEventsForSector(sectorId)) {
      const firstLive = row.firstDay * WORLD_EVENT_DAY_S + row.offsetS;
      probes.push(firstLive - 1, firstLive, firstLive + row.liveS, firstLive + row.liveS + row.afterS);
    }
    for (const t of probes) {
      const next = nextScheduledLive(sectorId, t);
      assert.ok(next && next.liveStartT > t, sectorId + ' next after ' + t);
      const occ = worldEventOccurrence(WORLD_EVENT_BY_ID[next.id], next.liveStartT);
      assert.equal(occ?.key, next.key, sectorId + ' next at ' + t + ' -> ' + next.key);
      assert.equal(occ?.phase, 'live', sectorId + ' next phase at ' + t);
      assert.equal(occ?.liveStartT, next.liveStartT, sectorId + ' next liveStartT at ' + t);
      assert.equal(occ?.elapsedS, 0, sectorId + ' next elapsed at ' + t);
    }
  }
});

test('no sector has two live or announcing events at once through day eighty', () => {
  for (const sectorId of WORLD_EVENT_SECTORS) {
    const rows = worldEventsForSector(sectorId);
    let maxLive = 0;
    let maxAnnouncing = 0;
    for (let t = 0; t < 81 * WORLD_EVENT_DAY_S; t++) {
      let live = 0;
      let announcing = 0;
      const who = [];
      for (const row of rows) {
        const occ = worldEventOccurrence(row, t);
        if (occ?.phase === 'live') { live++; who.push(row.id + ':live'); }
        if (occ && t >= occ.liveStartT - row.announceS && t < occ.liveEndT) {
          announcing++;
          who.push(row.id + ':announce');
        }
      }
      maxLive = Math.max(maxLive, live);
      maxAnnouncing = Math.max(maxAnnouncing, announcing);
      assert.ok(live <= 1, sectorId + ' two live at ' + t + ': ' + who.join(','));
      assert.ok(announcing <= 1, sectorId + ' two announcing at ' + t + ': ' + who.join(','));
    }
    assert.equal(maxLive, 1, sectorId + ' live concurrency ceiling reached exactly once');
    assert.equal(maxAnnouncing, 1, sectorId + ' announce concurrency ceiling reached exactly once');
  }
});

test('each berth first watch turns on its own offset tick', () => {
  const offsets = {
    station_ceres: 296, station_helios: 512, station_coalition: 458, station_forge: 47,
  };
  for (const [stationId, off] of Object.entries(offsets)) {
    assert.equal(stationFirstWatchOffsetS(stationId), off, stationId + ' offset');
    const before = stationShiftAt(stationId, off - 1);
    assert.equal(before.index, 2, stationId + ' before index');
    assert.equal(before.id, 'third', stationId + ' before watch');
    assert.equal(before.watchDay, 0, stationId + ' before watchDay');
    assert.ok(before.ending, stationId + ' before ending');
    const at = stationShiftAt(stationId, off);
    assert.equal(at.index, 0, stationId + ' at index');
    assert.equal(at.id, 'first', stationId + ' at watch');
    assert.equal(at.watchDay, 1, stationId + ' at watchDay');
    assert.equal(at.dayFrac, 0, stationId + ' at dayFrac');
    assert.equal(stationShiftAt(stationId, off + WORLD_EVENT_DAY_S).watchDay, 2, stationId + ' next watchDay');
    assert.equal(stationShiftAt(stationId, off + WORLD_EVENT_DAY_S).index, 0, stationId + ' next index');
  }
});
