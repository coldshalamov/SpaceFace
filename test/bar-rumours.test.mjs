// test/bar-rumours.test.mjs - every rumour points at a real POI; heard-at stations are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BAR_RUMOURS, barRumourFor } from '../src/data/barRumours.js';
import { SECTORS } from '../src/data/sectors.js';

test('bar rumours: 30 frozen rows r01..r30 in order', () => {
  assert.equal(BAR_RUMOURS.length, 30);
  assert.ok(Object.isFrozen(BAR_RUMOURS), 'BAR_RUMOURS is not frozen');
  const ids = BAR_RUMOURS.map((r) => r.id);
  assert.equal(new Set(ids).size, 30, 'ids are not unique');
  for (let i = 0; i < 30; i++) {
    assert.equal(ids[i], 'r' + String(i + 1).padStart(2, '0'), `row ${i} id`);
    assert.ok(Object.isFrozen(BAR_RUMOURS[i]), `${ids[i]} is not frozen`);
    assert.ok(Object.isFrozen(BAR_RUMOURS[i].heardAt), `${ids[i]} heardAt is not frozen`);
  }
  assert.equal(BAR_RUMOURS[0].line, 'Rocks hang wrong out past the Ceres side. Like washing.');
});

test('bar rumours: lines are short and carry no banned words', () => {
  const banned = /\b(thanks?|congratulations|successfully|select|mission complete|line|lines|massline|tether|waves?|arena|level|credits)\b|!/i;
  for (const row of BAR_RUMOURS) {
    const words = row.line
      .replaceAll('{item}', 'Hull wash')
      .replaceAll('{short}', '40')
      .split(/\s+/)
      .filter(Boolean);
    assert.ok(words.length <= 10, `${row.id} has ${words.length} words: ${row.line}`);
    assert.ok(!banned.test(row.line), `${row.id} matches banned words: ${row.line}`);
  }
});

test('bar rumours: every place resolves to a POI and every heard-at station exists', () => {
  const stationIds = new Set(SECTORS.flatMap((s) => (s.stations || []).map((st) => st.id)));
  for (const row of BAR_RUMOURS) {
    const sector = SECTORS.find((s) => s.id === row.sectorId);
    assert.ok(sector, `${row.id} sector ${row.sectorId} not found`);
    const poi = (sector.pois || []).find((p) => p.id === row.placeId);
    assert.ok(poi, `${row.id} place ${row.placeId} not a POI in ${row.sectorId}`);
    for (const stationId of row.heardAt) {
      assert.ok(stationIds.has(stationId), `${row.id} heardAt ${stationId} is not a station`);
    }
  }
});

test('bar rumours: barRumourFor serves Helios, rotates every 600 s, and misses nowhere', () => {
  const first = barRumourFor('station_helios', 0);
  assert.ok(first, 'station_helios at t=0 returned null');
  assert.ok(first.placeName, 'station_helios at t=0 has no placeName');
  const seen = new Set();
  for (let t = 0; t <= 5400; t += 600) {
    const rumour = barRumourFor('station_helios', t);
    assert.ok(rumour, `station_helios at t=${t} returned null`);
    seen.add(rumour.id);
  }
  assert.ok(seen.size >= 5, `Helios gave ${seen.size} distinct rumours across ticks`);
  assert.equal(barRumourFor('station_nowhere', 0), null);
});
