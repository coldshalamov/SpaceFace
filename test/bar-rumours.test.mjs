// test/bar-rumours.test.mjs - every rumour points at a real POI; heard-at stations are real.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { BAR_RUMOURS, barRumourFor } from '../src/data/barRumours.js';
import { SECTORS } from '../src/data/sectors.js';
import { AUTHORED_DOCK_RUMORS, TETHYS_BLACK_MARKET_DISCOVERY, frontierRumorOffer } from '../src/data/frontierRumors.js';
import { buildReply } from '../src/ui/station/barContacts.js';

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

// A plain barkeep with every sector discovered: no survey pitch stands in the way.
function bareBarState(simTime) {
  const discovery = {};
  for (const sector of SECTORS) discovery[sector.id] = { discovered: true };
  return { meta: { seed: 4242 }, simTime, world: { discovery } };
}

const barkeepCtx = (state) => ({ state, bus: { emit() {} } });
const plainBarkeep = { id: 'c', role: 'barkeep' };

test('bar rumours: the live barkeep answer carries the rumour beside the authored lead and frontier card', () => {
  const state = bareBarState(0);
  const reply = buildReply('barkeep', 'rumors', barkeepCtx(state), 'station_ceres', plainBarkeep);
  assert.equal(reply.text, AUTHORED_DOCK_RUMORS.station_ceres, 'authored lead text is unchanged');
  assert.deepEqual(reply.frontierRumorOffer, frontierRumorOffer(state, 'station_ceres'), 'frontier card is unchanged');
  const expected = barRumourFor('station_ceres', 0);
  assert.ok(reply.barRumour, 'rumour rides the barkeep response');
  assert.equal(reply.barRumour.id, expected.id);
  assert.equal(reply.barRumour.line, expected.line);
  assert.equal(reply.barRumour.sectorId, expected.sectorId, 'chart destination sector');
  assert.ok(reply.barRumour.placeName, 'chart destination place name');
});

test('bar rumours: with no card to sell the barkeep answers with the rumour itself', () => {
  const state = bareBarState(0);
  // Buy today's frontier card the way the world records it, so the switch pitch stands down.
  for (let i = 0; i < 12; i++) {
    const offer = frontierRumorOffer(state, 'station_vesta_outlying_yard');
    if (!offer) break;
    state.world.frontierRumors = { byId: { [offer.id]: { id: offer.id, phase: 'rumored' } } };
  }
  assert.equal(frontierRumorOffer(state, 'station_vesta_outlying_yard'), null, 'fixture: no frontier card left today');
  const reply = buildReply('barkeep', 'rumors', barkeepCtx(state), 'station_vesta_outlying_yard', plainBarkeep);
  const expected = barRumourFor('station_vesta_outlying_yard', 0);
  assert.equal(reply.text, expected.line, 'rumour text is the spoken answer');
  assert.equal(reply.barRumour.id, expected.id);
  assert.equal(reply.barRumour.sectorId, expected.sectorId, 'chart destination sector');
  assert.ok(reply.barRumour.placeName, 'chart destination place name');
});

test('bar rumours: on a war-answer day the war line still carries the room rumour', () => {
  const state = bareBarState(0);
  state.conflicts = {
    'faction_dmc:faction_mts': {
      tension: 82, state: 'war', playerLean: 0.3, momentum: 46,
      front: { frontKills: 6, blockade: 1, siege: 0, thrown: 1 },
    },
  };
  let warDays = 0;
  for (let day = 0; day < 24; day++) {
    state.simTime = 600 * day;
    const reply = buildReply('barkeep', 'rumors', barkeepCtx(state), 'station_tethys', plainBarkeep);
    if (!reply.warPosture) continue;
    warDays++;
    const expected = barRumourFor('station_tethys', state.simTime);
    assert.ok(reply.barRumour, `war-day rumour rides the reply on day ${day}`);
    assert.equal(reply.barRumour.id, expected.id);
    assert.equal(reply.barRumour.line, expected.line);
    assert.equal(reply.barRumour.sectorId, expected.sectorId, 'chart destination sector');
  }
  assert.ok(warDays > 0, 'fixture: the war actually answers rumors on some days');
});

test('bar rumours: on an ace-route answer the rotating rumour still rides the reply (Helios sweep)', () => {
  const state = bareBarState(0);
  const first = buildReply('barkeep', 'rumors', barkeepCtx(state), 'station_helios', plainBarkeep);
  assert.ok(first.uniqueWreckRumor, 'fixture: the one-shot Helios wreck lead answers first');
  // Live receipt shape: the Bar emits uniqueWreck:rumorHeard and uniqueWrecks records
  // bearings[wreckId], which is what stands the one-shot lead down on later asks.
  state.player = {
    uniqueWrecks: {
      bearings: { [first.uniqueWreckRumor.wreckId]: { wreckId: first.uniqueWreckRumor.wreckId, phase: 'rumored' } },
    },
  };
  const heliosIds = BAR_RUMOURS.filter((r) => r.heardAt.includes('station_helios')).map((r) => r.id);
  assert.equal(heliosIds.length, 9, 'fixture: Helios hears nine rumours');
  const seen = new Set();
  for (let k = 0; k < heliosIds.length; k++) {
    state.simTime = 600 * k;
    const reply = buildReply('barkeep', 'rumors', barkeepCtx(state), 'station_helios', plainBarkeep);
    assert.ok(reply.aceRouteRumor, `tick ${k} is an ace-route answer`);
    assert.equal(reply.text, reply.aceRouteRumor.rumorLine, `tick ${k} ace text is unchanged`);
    const expected = barRumourFor('station_helios', state.simTime);
    assert.ok(reply.barRumour, `ace reply carries the rotating rumour on tick ${k}`);
    assert.equal(reply.barRumour.id, expected.id);
    assert.equal(reply.barRumour.line, expected.line);
    assert.equal(reply.barRumour.sectorId, expected.sectorId, 'chart destination sector');
    seen.add(reply.barRumour.id);
  }
  assert.deepEqual([...seen].sort(), [...heliosIds].sort(), 'the ace sweep reaches every Helios rumour');
});

test('bar rumours: on a ghost-convoy answer the rotating rumour still rides the reply (Helios sweep)', () => {
  const state = bareBarState(0);
  const ghostText = 'A ghost convoy still runs the Ceres lane.';
  state.ui = {
    barGhostConvoys: [{
      id: 'ghost-convoy:ceres',
      text: ghostText,
      sectorId: 'sector_ceres_belt',
      stationId: 'station_helios',
    }],
  };
  const heliosIds = BAR_RUMOURS.filter((r) => r.heardAt.includes('station_helios')).map((r) => r.id);
  assert.equal(heliosIds.length, 9, 'fixture: Helios hears nine rumours');
  const seen = new Set();
  for (let k = 0; k < heliosIds.length; k++) {
    state.simTime = 600 * k;
    const reply = buildReply('barkeep', 'rumors', barkeepCtx(state), 'station_helios', plainBarkeep);
    assert.equal(reply.text, ghostText, `tick ${k} ghost text is unchanged`);
    const expected = barRumourFor('station_helios', state.simTime);
    assert.ok(reply.barRumour, `ghost reply carries the rotating rumour on tick ${k}`);
    assert.equal(reply.barRumour.id, expected.id);
    assert.equal(reply.barRumour.line, expected.line);
    assert.equal(reply.barRumour.sectorId, expected.sectorId, 'chart destination sector');
    assert.ok(reply.barRumour.placeName, 'chart destination place name');
    seen.add(reply.barRumour.id);
  }
  assert.deepEqual([...seen].sort(), [...heliosIds].sort(), 'the ghost sweep reaches every Helios rumour');
});

test('bar rumours: at the quiet desk the rotating rumour still rides the reply (Tethys sweep)', () => {
  const state = bareBarState(0);
  const discovery = TETHYS_BLACK_MARKET_DISCOVERY;
  state.world.frontierRumors = {
    byId: {
      [discovery.rumorId]: { id: discovery.rumorId, phase: 'contacted', contactId: discovery.contactId },
    },
  };
  const tethysIds = BAR_RUMOURS.filter((r) => r.heardAt.includes('station_tethys')).map((r) => r.id);
  assert.equal(tethysIds.length, 6, 'fixture: Tethys hears six rumours');
  const seen = new Set();
  let sawR10 = false;
  for (let k = 0; k < tethysIds.length; k++) {
    state.simTime = 600 * k;
    const reply = buildReply('barkeep', 'rumors', barkeepCtx(state), 'station_tethys', plainBarkeep);
    assert.ok(reply.text, `tick ${k} quiet desk answers`);
    assert.ok('frontierRumorOffer' in reply, `tick ${k} frontier card still rides beside the rumour`);
    const expected = barRumourFor('station_tethys', state.simTime);
    assert.ok(reply.barRumour, `quiet reply carries the rotating rumour on tick ${k}`);
    assert.equal(reply.barRumour.id, expected.id);
    assert.equal(reply.barRumour.line, expected.line);
    assert.equal(reply.barRumour.sectorId, expected.sectorId, 'chart destination sector');
    assert.ok(reply.barRumour.placeName, 'chart destination place name');
    if (expected.id === 'r10') sawR10 = true;
    seen.add(reply.barRumour.id);
  }
  assert.ok(sawR10, 'the quiet sweep reaches r10, sole-heard at Tethys');
  assert.deepEqual([...seen].sort(), [...tethysIds].sort(), 'the quiet sweep reaches every Tethys rumour');
});

test('bar rumours: the Bar screen charts the rumour destination with the expedition Chart button', () => {
  const source = readFileSync(new URL('../src/ui/station/screens/bar.js', import.meta.url), 'utf8');
  assert.ok(source.includes('result.barRumour'), 'reply rumour is kept pending like the frontier card');
  assert.ok(
    source.includes('data-expedition-sector="${escapeHtml(rumour.sectorId)}"'),
    'destination rides the existing expedition chart handler',
  );
});
