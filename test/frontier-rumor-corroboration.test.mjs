import test from 'node:test';
import assert from 'node:assert/strict';

import { createGameState } from '../src/core/gameState.js';
import {
  FRONTIER_RUMOR_DAY_SECONDS,
  frontierRumorOffer,
  normalizeFrontierRumorState,
  sensorPostRumorOffer,
} from '../src/data/frontierRumors.js';
import { sectorLocalToGlobalForSector } from '../src/data/sectorCoordinates.js';
import { SECTORS } from '../src/data/sectors.js';
import { world } from '../src/systems/world.js';
import { frontierRumorCorroborations, frontierRumorMapReadouts } from '../src/ui/chart/chartLayers.js';

const SECTOR = SECTORS.find((sector) => (sector.pois || []).some((poi) => poi.type === 'cache'));
const TARGET = SECTOR.pois.find((poi) => poi.type === 'cache');
const OTHER = SECTOR.pois.find((poi) => poi.type === 'cache' && poi.id !== TARGET.id)
  || { id: 'poi_second_reach' };

function bareState(seed = 51) {
  const state = createGameState(seed);
  state.world.sectors = Object.fromEntries(SECTORS.map((sector) => [sector.id, { ...sector, owner: sector.factionId }]));
  state.world.frontierRumors = normalizeFrontierRumorState(null);
  return state;
}

// K3 real-delivery harness (mirrors frontier-rumor-cards): pure offers, world purchase seams.
const STATION_IDS = SECTORS.flatMap((sector) => (sector.stations || []).map((station) => station.id));

function realState(seed) {
  const state = bareState(seed);
  state.player.credits = 20_000;
  state.world.discovery = {};
  return state;
}

// Leave the named caches unsurveyed. Adding a POI elsewhere must not change
// which evidence this pilot can buy. Stations still roll and sell real cards.
function cacheSurvey(...unknown) {
  const state = realState(4707);
  for (const sector of SECTORS) {
    const pois = {};
    for (const poi of sector.pois || []) {
      if (poi.type === 'cache' && !unknown.includes(poi.id)) pois[poi.id] = { discovered: true };
    }
    state.world.discovery[sector.id] = { pois };
  }
  return state;
}

function findOffer(state, predicate, days = 40) {
  for (let day = 0; day < days; day++) {
    state.simTime = day * FRONTIER_RUMOR_DAY_SECONDS;
    for (const stationId of STATION_IDS) {
      const offer = frontierRumorOffer(state, stationId);
      if (offer && predicate(offer)) return offer;
    }
  }
  return null;
}

function withWorld(state, fn) {
  const priorState = world.state;
  const priorBus = world.bus;
  const events = [];
  world.state = state;
  world.bus = {
    emit(name, payload) {
      events.push({ name, payload });
      if (name === 'economy:chargeCredits') state.player.credits -= payload.amount;
    },
  };
  try {
    return { result: fn(), events };
  } finally {
    world.state = priorState;
    world.bus = priorBus;
  }
}

let cardSerial = 0;
function card(state, { targetId = TARGET.id, sectorId = SECTOR.id, dx = 0, dz = 0, radius = 500, phase = 'rumored' }) {
  const id = `frontier-rumor:station_x:${(cardSerial += 1)}:cache:${targetId}`;
  state.world.frontierRumors.byId[id] = {
    id,
    schemaVersion: 1,
    kind: 'cache',
    kindLabel: 'Cache Tally',
    targetId,
    targetName: 'unclaimed cache',
    sectorId,
    sectorName: SECTOR.name || SECTOR.id,
    sourceStationId: `station_src_${cardSerial}`,
    sourceSectorId: `sector_src_${cardSerial}`,
    bearingCenter: { x: 1000 + dx, z: -800 + dz },
    radius,
    phase,
    text: 'A cargo tally points somewhere.',
  };
  return id;
}

test('three cards naming the same reach form one corroboration with arrows into the overlap', () => {
  const state = bareState();
  card(state, { dx: -140, dz: 0, radius: 700 });
  card(state, { dx: 140, dz: 0, radius: 700 });
  card(state, { dx: 0, dz: 160, radius: 900 });
  const groups = frontierRumorCorroborations(state);
  assert.equal(groups.length, 1);
  const group = groups[0];
  assert.equal(group.memberCount, 3, 'three independent cards converge');
  assert.ok(group.memberRumorIds.length >= 2, 'at least two arrows draw');
  // The convergence is precision-weighted: it sits inside the tightest member ring.
  const tightest = group.members.reduce((a, b) => (a.radius <= b.radius ? a : b));
  const drift = Math.hypot(group.converge.x - tightest.center.x, group.converge.z - tightest.center.z);
  assert.ok(drift <= tightest.radius, 'the shared patch stays inside the tightest ring');
});

test('distinct reaches group separately, and a lone card draws no arrows', () => {
  const state = bareState();
  card(state, { dx: 0 });
  card(state, { dx: 80 });
  card(state, { targetId: OTHER.id, dx: 5000, dz: 5000 });
  card(state, { dx: 3000, dz: 3000 }); // third card on TARGET — but different centers is fine
  const groups = frontierRumorCorroborations(state);
  assert.equal(groups.length, 1, 'the second reach has one card — no corroboration yet');
  assert.equal(groups[0].memberCount, 3);
});

test('confirming the reach resolves the group: resolved cards leave, then it dissolves', () => {
  const state = bareState();
  const a = card(state, { dx: -140 });
  const b = card(state, { dx: 140 });
  card(state, { dx: 0, dz: 160 });
  assert.equal(frontierRumorCorroborations(state).length, 1);
  // World resolves every record naming the site at once — mirror that on the records.
  state.world.frontierRumors.byId[a].phase = 'resolved';
  state.world.frontierRumors.byId[b].phase = 'resolved';
  assert.equal(frontierRumorCorroborations(state).length, 0, 'under two live cards, the arrows resolve');
});

test('corroboration rows are a field whitelist — no target id, no position behind the rings', () => {
  const state = bareState();
  card(state, { dx: -140 });
  card(state, { dx: 140 });
  const group = frontierRumorCorroborations(state)[0];
  assert.ok(group);
  assert.deepEqual(
    Object.keys(group).sort(),
    ['converge', 'id', 'memberCount', 'memberRumorIds', 'members', 'sectorId'],
    'the row schema is exactly the whitelist',
  );
  assert.deepEqual(
    Object.keys(group.members[0]).sort(),
    ['center', 'radius', 'rumorId', 'sectorId'],
    'a member row is only what its card already shows',
  );
  const json = JSON.stringify(group);
  for (const banned of ['targetId', 'targetName', 'exactPos', 'targetPos', OTHER.id]) {
    assert.ok(!json.includes(banned), `corroboration leaks ${banned}`);
  }
  // The reach's id may appear only inside card-id strings — group.id and memberRumorIds are
  // built from the cards' own ids, the same strings the purchased cards already show on the
  // rumor ring rows. Outside those strings the row never names it.
  const withoutCardIds = { ...group, id: '', memberRumorIds: [], members: group.members.map(({ rumorId, ...rest }) => rest) };
  assert.ok(!JSON.stringify(withoutCardIds).includes(TARGET.id), 'the reach is named outside card ids');
  // The convergence is derived from the rings — it is never the true site coordinate.
  const truth = sectorLocalToGlobalForSector(TARGET.pos, SECTOR.id);
  const leak = Math.hypot(group.converge.x - truth.x, group.converge.z - truth.z);
  assert.ok(leak > 1, 'the shared patch is not the true target coordinate');
});

test('records survive the save normalize and still corroborate; malformed rows fail closed', () => {
  const state = bareState();
  card(state, { dx: -140 });
  card(state, { dx: 140 });
  state.world.frontierRumors = normalizeFrontierRumorState(state.world.frontierRumors);
  assert.equal(frontierRumorCorroborations(state).length, 1, 'a reload keeps the group');

  const broken = bareState();
  broken.world.frontierRumors.byId['bad:1'] = { id: 'bad:1', kind: 'cache', sectorId: SECTOR.id, targetId: TARGET.id, phase: 'rumored' };
  broken.world.frontierRumors.byId['bad:2'] = { id: 'bad:2', kind: 'cache', sectorId: SECTOR.id, targetId: TARGET.id, phase: 'rumored' };
  assert.equal(frontierRumorCorroborations(broken).length, 0, 'cards without a drawn ring state nothing');
});

test('K3-A exact replay: one card delivered three times on its day stays one record, one charge, no corroboration', () => {
  const state = realState(9191);
  const offer = findOffer(state, (row) => row.kind === 'anomaly');
  assert.ok(offer, 'fixture needs a real anomaly card');
  state.simTime = offer.dayIndex * FRONTIER_RUMOR_DAY_SECONDS;
  const creditsBefore = state.player.credits;
  const { result, events } = withWorld(state, () => [
    world._onPurchaseFrontierRumor({ rumorId: offer.id, stationId: offer.sourceStationId }),
    world._onPurchaseFrontierRumor({ rumorId: offer.id, stationId: offer.sourceStationId }),
    world._onPurchaseFrontierRumor({ rumorId: offer.id, stationId: offer.sourceStationId }),
  ]);
  assert.equal(result[0], true, 'first delivery purchases the card');
  assert.deepEqual(Object.keys(state.world.frontierRumors.byId), [offer.id], 'three deliveries store one record');
  assert.equal(state.world.frontierRumors.byId[offer.id].phase, 'rumored');
  assert.equal(events.filter((row) => row.name === 'economy:chargeCredits').length, 1, 'charged once');
  assert.equal(state.player.credits, creditsBefore - offer.price);
  assert.equal(
    state.world.frontierRumors.receipts.filter((row) => row.type === 'purchased').length,
    1,
    'one purchased receipt for the replayed card',
  );
  assert.equal(frontierRumorCorroborations(state).length, 0, 'one durable card cannot corroborate itself');
});

test('K3-A three independent stations naming one cache form one group of three (threshold is two records)', () => {
  const state = cacheSurvey('poi_ceres_lapsed_cache');
  state.simTime = 0;
  const stations = ['station_forge', 'station_hyperion_cut', 'station_hyperion_claim'];
  const offers = stations.map((stationId) => frontierRumorOffer(state, stationId));
  for (const [index, offer] of offers.entries()) {
    assert.ok(offer, `fixture needs a day-0 card at ${stations[index]}`);
    assert.equal(offer.sectorId, 'sector_ceres_belt', `${stations[index]} names the ceres cache sector`);
    assert.equal(offer.targetId, 'poi_ceres_lapsed_cache', `${stations[index]} names the same destination`);
  }
  assert.equal(new Set(offers.map((offer) => offer.sourceStationId)).size, 3, 'three durable sources');
  const buy = (index) => withWorld(state, () => world._onPurchaseFrontierRumor({
    rumorId: offers[index].id, stationId: stations[index],
  })).result;
  assert.equal(buy(0), true);
  assert.equal(frontierRumorCorroborations(state).length, 0, 'one source alone states no corroboration');
  assert.equal(buy(1), true);
  let groups = frontierRumorCorroborations(state);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].memberCount, 2, 'threshold: the second independent record forms the group');
  assert.equal(buy(2), true);
  groups = frontierRumorCorroborations(state);
  assert.equal(groups.length, 1, 'three sources converge on one destination group');
  assert.equal(groups[0].memberCount, 3);
  assert.deepEqual(groups[0].memberRumorIds, offers.map((offer) => offer.id).sort());
});

test('K3-A replayed across days: one station naming one cache on three days counts once, not three corroborations', () => {
  const state = cacheSurvey('poi_nereid_cache');
  const offers = [0, 24, 37].map((day) => {
    state.simTime = day * FRONTIER_RUMOR_DAY_SECONDS;
    return frontierRumorOffer(state, 'station_beltout');
  });
  for (const offer of offers) assert.ok(offer, 'fixture needs the beltout cache card on days 0, 24 and 37');
  assert.equal(new Set(offers.map((offer) => offer.id)).size, 3, 'each day mints a distinct card id');
  for (const key of ['sourceStationId', 'sectorId', 'targetId', 'kind']) {
    assert.equal(new Set(offers.map((offer) => offer[key])).size, 1, `same durable ${key} on all three days`);
  }
  for (const offer of offers) {
    state.simTime = offer.dayIndex * FRONTIER_RUMOR_DAY_SECONDS;
    withWorld(state, () => world._onPurchaseFrontierRumor({ rumorId: offer.id, stationId: offer.sourceStationId }));
  }
  const groups = frontierRumorCorroborations(state);
  assert.equal(
    groups.length, 0,
    'dedupe by durable source+destination: one station naming one cache three times is one evidence unit, below the two-record threshold',
  );
});

test('K3-A sensor replay: one owned post naming one hunter sector on three days counts once', () => {
  const state = realState(11);
  const body = { id: 'body_s_sector_hyperion_cut', sectorId: 'sector_hyperion_cut', owned: true, modules: ['mod_sensor_post'] };
  state.claims = { bodies: [body] };
  const offers = [0, 2, 3].map((day) => {
    state.simTime = day * FRONTIER_RUMOR_DAY_SECONDS;
    return sensorPostRumorOffer(state, body);
  });
  for (const offer of offers) assert.ok(offer, 'fixture needs the sensor hunter card on days 0, 2 and 3');
  assert.equal(new Set(offers.map((offer) => offer.sourceBodyId)).size, 1, 'same durable body source');
  assert.equal(new Set(offers.map((offer) => `${offer.sectorId}:${offer.targetId}:${offer.kind}`)).size, 1, 'same destination');
  for (const offer of offers) {
    state.simTime = offer.dayIndex * FRONTIER_RUMOR_DAY_SECONDS;
    assert.equal(withWorld(state, () => world._onSensorPostRumor({ bodyId: body.id })).result, true);
  }
  assert.equal(
    frontierRumorCorroborations(state).length, 0,
    'dedupe by durable source+destination: one post repeating one lead is one evidence unit',
  );
});

test('K3-B past their offer day, reloaded purchased cards still corroborate and confirm on arrival (no authored card TTL)', () => {
  const state = cacheSurvey('poi_ceres_lapsed_cache');
  state.simTime = 0;
  const stations = ['station_forge', 'station_hyperion_cut'];
  const offers = stations.map((stationId) => frontierRumorOffer(state, stationId));
  for (const offer of offers) assert.ok(offer, 'fixture needs two day-0 cards naming the ceres cache');
  assert.equal(new Set(offers.map((offer) => `${offer.sectorId}:${offer.targetId}`)).size, 1, 'both cards name one destination');
  withWorld(state, () => stations.forEach((stationId, index) => {
    assert.equal(world._onPurchaseFrontierRumor({ rumorId: offers[index].id, stationId }), true);
  }));
  const live = frontierRumorCorroborations(state);
  assert.equal(live.length, 1, 'precondition: two live independent cards corroborate');
  assert.equal(live[0].memberCount, 2);

  // Advance two sector-days past the offer day (dayIndex 0), then reload through the save normalize.
  state.simTime = 2 * FRONTIER_RUMOR_DAY_SECONDS;
  state.world.frontierRumors = normalizeFrontierRumorState(state.world.frontierRumors);
  // Purchased cards carry no authored TTL (offers rotate daily; bought
  // knowledge does not expire — heardAt is recorded, never gated on).
  assert.equal(
    frontierRumorCorroborations(state).length, 1,
    'cards bought on day 0 still corroborate on day 2 after reload',
  );

  const resolved = withWorld(state, () => world._onFrontierRumorPoi({
    poiId: offers[0].targetId, sectorId: offers[0].sectorId,
  })).result;
  assert.equal(resolved, 2, 'arrival confirms both cards naming the destination');
  for (const offer of offers) {
    assert.equal(state.world.frontierRumors.byId[offer.id].phase, 'resolved', 'card confirms on arrival, long after purchase');
  }
  assert.equal(
    state.world.frontierRumors.receipts.filter((row) => row.type === 'resolved').length, 2,
    'one resolved receipt per confirmed card',
  );
});

test('K3-C different destinations stay separate records through day advance and reload', () => {
  const state = cacheSurvey('poi_ceres_lapsed_cache', 'poi_nereid_cache');
  state.simTime = 0;
  const ceres = frontierRumorOffer(state, 'station_forge');
  const nereid = frontierRumorOffer(state, 'station_reach');
  assert.ok(ceres && nereid, 'fixture needs one card per destination on day 0');
  assert.notEqual(`${ceres.sectorId}:${ceres.targetId}`, `${nereid.sectorId}:${nereid.targetId}`, 'legitimately different clues');
  withWorld(state, () => {
    assert.equal(world._onPurchaseFrontierRumor({ rumorId: ceres.id, stationId: 'station_forge' }), true);
    assert.equal(world._onPurchaseFrontierRumor({ rumorId: nereid.id, stationId: 'station_reach' }), true);
  });

  state.simTime = 2 * FRONTIER_RUMOR_DAY_SECONDS;
  state.world.frontierRumors = normalizeFrontierRumorState(state.world.frontierRumors);

  const destinations = Object.values(state.world.frontierRumors.byId)
    .map((row) => `${row.sectorId}:${row.targetId}:${row.phase}`)
    .sort();
  assert.deepEqual(destinations, [
    `sector_ceres_belt:${ceres.targetId}:rumored`,
    `sector_nereid_shoal:${nereid.targetId}:rumored`,
  ], 'both clues survive advance+reload as separate records, neither merged nor dropped');
  assert.deepEqual(
    frontierRumorMapReadouts(state).map((row) => row.rumorId).sort(),
    [ceres.id, nereid.id].sort(),
    'each destination keeps its own search readout',
  );
  assert.equal(frontierRumorCorroborations(state).length, 0, 'separate destinations never corroborate each other');
});
