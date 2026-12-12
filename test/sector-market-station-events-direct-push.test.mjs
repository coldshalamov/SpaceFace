// Station news must not normalize/sort every sector's scheduled events just to
// show one berth's rows. stationLiveEvents now pushes its berth into
// economyLiveEvents: other sectors are never drawn, other berths' scheduled
// rows are never normalized, and only local rows are sorted — while dynamic
// persisted rows keep the exact dedupe/live-window rules of the unscoped read.
// Run: node --test test/sector-market-station-events-direct-push.test.mjs

import assert from 'node:assert/strict';
import test from 'node:test';

import { SECTORS } from '../src/data/sectors.js';
import {
  MARKET_GOOD_POOL, economyLiveEvents, scheduledEventForEpoch,
  sectorEventContext, stationLiveEvents,
} from '../src/economy/marketModel.js';
import { cardsForStation } from '../src/ui/marketNews.js';

const SEED = 4242;
const SEC0 = SECTORS.find((s) => Array.isArray(s.stations) && s.stations.length >= 2);
const ST_A = SEC0.stations[0].id;
const ST_B = SEC0.stations[1].id;

function makeState({ econEvents = [], simTime = 0, content = null } = {}) {
  const state = {
    meta: { seed: SEED },
    simTime,
    economy: { econEvents },
  };
  if (content) state.content = content;
  return state;
}

/** First real scheduled row on the seeded calendar, drawn the way the price path draws it. */
function findScheduled(state, seed = SEED) {
  for (const sec of SECTORS) {
    const ctx = sectorEventContext(state, sec.id);
    if (!ctx.stationIds.length) continue;
    for (let epoch = 0; epoch < 2000; epoch++) {
      const ev = scheduledEventForEpoch(seed, sec.id, epoch, ctx.stationIds, MARKET_GOOD_POOL, ctx);
      if (ev) return ev;
    }
  }
  return null;
}

test('station read is exactly the local slice of the all-stations read (order included)', () => {
  const state = makeState({
    econEvents: [
      { id: 'dyn-a', type: 'shortage', stationId: ST_A, commodityId: 'cmdty_ore_iron', tStart: 0, tEnd: 200000, goods: ['cmdty_ore_iron'] },
      { id: 'dyn-b', type: 'boom', stationId: ST_B, commodityId: 'cmdty_ore_iron', tStart: 0, tEnd: 200000, goods: ['cmdty_ore_iron'] },
    ],
  });
  for (const t of [0, 479, 480, 1000, 12345, 99999]) {
    const all = economyLiveEvents(state, t);
    for (const sid of [ST_A, ST_B, 'no_such_station']) {
      const local = stationLiveEvents(state, sid, t);
      const expected = all.filter((ev) => ev.stationId === sid);
      assert.deepEqual(local, expected, `station ${sid} at t=${t}`);
      assert.equal(local.length, expected.length, `local count for ${sid} at t=${t}`);
      assert.deepEqual(economyLiveEvents(state, t, sid), expected, `direct filter for ${sid} at t=${t}`);
      assert.ok(local.every((ev) => ev.stationId === sid));
    }
    // Unscoped callers unchanged: no filter argument still returns every berth.
    assert.deepEqual(economyLiveEvents(state, t, null), all);
    assert.deepEqual(economyLiveEvents(state, t, ''), all);
  }
});

test('a live scheduled row reaches only its own berth news, with identical fields', () => {
  const state = makeState();
  const ev = findScheduled(state);
  assert.ok(ev && ev.stationId, 'seeded calendar fires within the scan');
  const t = ev.tStart + 1;
  const all = economyLiveEvents(state, t);
  const scheduledInAll = all.filter((row) => row.scheduled);
  assert.ok(scheduledInAll.some((row) => row.id === ev.id), 'scheduled row is live in the all-stations read');

  const local = stationLiveEvents(state, ev.stationId, t);
  assert.equal(local.length, economyLiveEvents(state, t, ev.stationId).length);
  assert.deepEqual(local, all.filter((row) => row.stationId === ev.stationId));
  const seen = local.find((row) => row.id === ev.id);
  assert.ok(seen, 'local news carries the scheduled row');
  assert.deepEqual(
    { tStart: seen.tStart, tEnd: seen.tEnd, goods: seen.goods, levelMult: seen.levelMult },
    { tStart: ev.tStart, tEnd: ev.tEnd, goods: ev.goods, levelMult: ev.levelMult },
  );
  const localIds = new Set(local.map((row) => row.id));
  for (const row of scheduledInAll) {
    if (row.stationId !== ev.stationId) assert.ok(!localIds.has(row.id), `other berth row ${row.id} excluded`);
  }
});

test('dynamic rows keep identical live-window bounds and duplicate-id rules', () => {
  const legacy = { id: 'dyn-legacy', type: 'shortage', stationId: ST_A, commodityId: 'cmdty_ore_iron', startT: 1000, duration: 500 };
  const state = makeState({
    econEvents: [
      legacy,
      { id: 'dup', type: 'boom', stationId: ST_B, tStart: 1000, tEnd: 2000, goods: ['cmdty_ore_iron'] },
      { id: 'dup', type: 'shortage', stationId: ST_A, tStart: 1000, tEnd: 2000, goods: ['cmdty_ore_iron'] },
      { id: 'dup2', type: 'boom', stationId: ST_A, tStart: 0, tEnd: 100, goods: ['cmdty_ore_iron'] },
      { id: 'dup2', type: 'strike', stationId: ST_A, tStart: 1000, tEnd: 2000, goods: ['cmdty_ore_iron'] },
    ],
  });
  const idsAt = (sid, t) => stationLiveEvents(state, sid, t).map((ev) => ev.id);

  assert.ok(!idsAt(ST_A, 999).includes('dyn-legacy'), 'before startT not live');
  assert.ok(idsAt(ST_A, 1000).includes('dyn-legacy'), 'at startT live');
  assert.ok(idsAt(ST_A, 1499).includes('dyn-legacy'), 'inside legacy window live');
  assert.ok(!idsAt(ST_A, 1500).includes('dyn-legacy'), 'at tEnd no longer live');
  const legacyRow = stationLiveEvents(state, ST_A, 1200).find((ev) => ev.id === 'dyn-legacy');
  assert.equal(legacyRow.tStart, 1000);
  assert.equal(legacyRow.tEnd, 1500);
  assert.equal(legacyRow.startT, 1000);
  assert.equal(legacyRow.duration, 500);
  assert.equal(legacyRow.commodityId, 'cmdty_ore_iron');

  assert.ok(!idsAt(ST_A, 1200).includes('dup'), 'first live duplicate (other berth) still wins the id');
  assert.ok(idsAt(ST_B, 1200).includes('dup'), 'winning duplicate reads at its own berth');
  assert.equal(economyLiveEvents(state, 1200).filter((ev) => ev.id === 'dup').length, 1);
  assert.ok(idsAt(ST_A, 1200).includes('dup2'), 'a dead first duplicate never blocks the live row');
});

test('a dynamic row sharing a scheduled id keeps the old winner for every berth', () => {
  const probe = makeState();
  const ev = findScheduled(probe);
  assert.ok(ev);
  const intruderStation = ev.stationId === ST_A ? ST_B : ST_A;
  const state = makeState({
    econEvents: [
      { id: ev.id, type: 'boom', stationId: intruderStation, tStart: ev.tStart, tEnd: ev.tEnd, goods: ['cmdty_ore_iron'] },
    ],
  });
  const t = ev.tStart + 1;
  assert.ok(!stationLiveEvents(state, ev.stationId, t).some((row) => row.id === ev.id),
    'scheduled row stays deduped behind the earlier dynamic row');
  assert.ok(stationLiveEvents(state, intruderStation, t).some((row) => row.id === ev.id),
    'dynamic row reads at its own berth');
});

test('missing station and null inputs degrade gracefully', () => {
  const state = makeState({
    econEvents: [
      { id: 'ghost', type: 'boom', stationId: 'ghost_station', tStart: 0, tEnd: 5000, goods: ['cmdty_ore_iron'] },
    ],
  });
  assert.deepEqual(stationLiveEvents(state, null, 1000), []);
  assert.deepEqual(stationLiveEvents(state, undefined, 1000), []);
  assert.deepEqual(stationLiveEvents(state, '', 1000), []);
  assert.deepEqual(stationLiveEvents(state, 'no_such_station', 1000), []);
  assert.deepEqual(stationLiveEvents(state, 'ghost_station', 1000).map((ev) => ev.id), ['ghost'],
    'a dynamic row for a berth outside every sector still reads');
  assert.deepEqual(stationLiveEvents(null, null), []);
  assert.ok(Array.isArray(stationLiveEvents({}, ST_A, 1000)));
  assert.ok(Array.isArray(economyLiveEvents(null, 0)));

  const ragged = makeState({ econEvents: [null, undefined, {}, { id: 'x' }] });
  assert.ok(Array.isArray(stationLiveEvents(ragged, ST_A, 1000)), 'ragged persisted rows never throw');
  const noRows = makeState({ econEvents: null });
  assert.ok(Array.isArray(stationLiveEvents(noRows, ST_A, 1000)));
});

test('custom sector registry scopes scheduled rows the same way', () => {
  const content = {
    sectors: [{
      id: 'sector_test', tier: 1, security: 0.5,
      stations: [
        { id: 'st_a', type: 'refinery', size: 'M', factionId: 'faction_union' },
        { id: 'st_b', type: 'refinery', size: 'M', factionId: 'faction_union' },
      ],
    }],
  };
  const state = makeState({
    content,
    econEvents: [
      { id: 'dyn-stb', type: 'shortage', stationId: 'st_b', tStart: 0, tEnd: 50000, goods: ['cmdty_ore_iron'] },
    ],
  });
  for (const t of [0, 1000, 5000, 20000]) {
    const all = economyLiveEvents(state, t);
    for (const sid of ['st_a', 'st_b']) {
      assert.deepEqual(stationLiveEvents(state, sid, t), all.filter((ev) => ev.stationId === sid));
    }
  }
});

test('ordinary station-news consumer still gets its berth cards', () => {
  const state = makeState({
    simTime: 1200,
    econEvents: [
      { id: 'news-1', type: 'shortage', stationId: ST_A, commodityId: 'cmdty_ore_iron', startT: 1000, duration: 5000 },
      { id: 'news-2', type: 'boom', stationId: ST_B, commodityId: 'cmdty_ore_iron', startT: 1000, duration: 5000 },
    ],
  });
  const cards = cardsForStation(state, ST_A);
  assert.ok(cards.length >= 1, 'docked berth news renders a card');
  assert.ok(cards.every((card) => card.stationId === ST_A));
  assert.deepEqual(cardsForStation(state, null), []);
  assert.deepEqual(cardsForStation(state, 'no_such_station'), []);
});
