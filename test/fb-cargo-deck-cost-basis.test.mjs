// FB-048 — the cargo deck reports the real FIFO cost basis of the hold, not a hardcoded zero.
import assert from 'node:assert/strict';
import test from 'node:test';

import { __cargoDeckInternals, buildTradeLanesModel } from '../src/ui/navigation/cargoDeck.js';

const { heldCargoLots } = __cargoDeckInternals;

function stateWith(items, tradeLots) {
  return {
    player: {
      cargo: { items, capVolume: 100, usedVolume: 0 },
      tradeLots,
    },
  };
}

function tradeState(iron) {
  const snapshot = (buy, sell) => Object.fromEntries(['cmdty_ore_iron', 'cmdty_munitions'].map(id =>
    [id, { buy, sell, stock: 100, role: 'consume' }]));
  const state = stateWith({ cmdty_munitions: 20, cmdty_dmc_black_box: 1, cmdty_ore_iron: iron }, {});
  state.economy = { marketIntel: { mine: { snapshot: snapshot(2, 1) }, yard: { snapshot: snapshot(20, 15) } } };
  state.player.cargo.slotCount = 1;
  state.player.cargo.slots = iron ? [{ commodityId: 'cmdty_ore_iron', qty: iron }] : [];
  return state;
}

test('stores alone leave freight lanes open without recommending ammunition sales or purchases', () => {
  const state = tradeState(0);
  assert.deepEqual(heldCargoLots(state), []);
  const routes = buildTradeLanesModel(state);
  assert.deepEqual(routes.map(r => [r.originId, r.destinationId, r.commodityId, r.units]),
    [['mine', 'yard', 'cmdty_ore_iron', 20]]);
});

test('new freight respects stack room while a full hold can still sell its load', () => {
  const purchases = { includeHeldCargo: false };
  assert.deepEqual(buildTradeLanesModel(tradeState(19), 5, purchases).map(r => r.units), [1]);
  const full = tradeState(20);
  assert.deepEqual(buildTradeLanesModel(full, 5, purchases), []);
  const sales = buildTradeLanesModel(full);
  assert.ok(sales.some(r => r.originId === 'HERE' && r.commodityId === 'cmdty_ore_iron' && r.units === 20));
  assert.ok(sales.every(r => r.commodityId === 'cmdty_ore_iron'));
});

test('a sealed contract load leaves only the unreserved freight for sale', () => {
  const state = tradeState(20);
  state.missions = { active: [{
    status: 'active', preloadedCargo: true, params: { cmdtyId: 'cmdty_ore_iron', qty: 17 },
  }] };
  assert.deepEqual(heldCargoLots(state).map(lot => [lot.commodityId, lot.units]), [['cmdty_ore_iron', 3]]);
});

test('cost basis is the FIFO average of surviving buy lots', () => {
  // Two buys at different prices: 10u@100 + 10u@200 → basis 150.
  const state = stateWith(
    { cmdty_ore_iron: 20 },
    { cmdty_ore_iron: [{ qty: 10, unit: 100 }, { qty: 10, unit: 200 }] },
  );
  const [lot] = heldCargoLots(state);
  assert.equal(lot.units, 20);
  assert.equal(lot.costBasis, 150);
});

test('a partially consumed queue prices the surviving lots', () => {
  // Sold the cheap 10 already; the held 10 all came from the 200 buy.
  const state = stateWith(
    { cmdty_ore_iron: 10 },
    { cmdty_ore_iron: [{ qty: 10, unit: 200 }] },
  );
  const [lot] = heldCargoLots(state);
  assert.equal(lot.costBasis, 200);
});

test('cargo with no recorded buy lots reports zero basis, not a guess', () => {
  const state = stateWith({ cmdty_ore_iron: 5 }, {});
  const [lot] = heldCargoLots(state);
  assert.equal(lot.costBasis, 0);
});

test('a corrupt lots bag fails closed instead of throwing', () => {
  const state = stateWith(
    { cmdty_ore_iron: 4 },
    { cmdty_ore_iron: [{ qty: 'x' }, null, { qty: 4, unit: 50 }] },
  );
  const [lot] = heldCargoLots(state);
  assert.equal(lot.costBasis, 50);
});

test('the trade lanes name and place authored stations and a claimed Long Berth', async () => {
  const { LONG_BERTH_STATION_ID } = await import('../src/data/longBerth.js');
  const { SECTORS } = await import('../src/data/sectors.js');
  const { STATION_INFO } = await import('../src/systems/missionShared.js');
  const { stationSectorIdById, stationPositionById, stationNameById } = __cargoDeckInternals;
  const authored = SECTORS.find((s) => (s.stations || []).some((st) => st.id === 'station_helios'));
  const helios = authored.stations.find((st) => st.id === 'station_helios');
  const wasSet = STATION_INFO.has(LONG_BERTH_STATION_ID);
  // The claimed berth registers the way the game does: no record, no pos, a sector id.
  if (!wasSet) {
    STATION_INFO.set(LONG_BERTH_STATION_ID, {
      id: LONG_BERTH_STATION_ID, name: 'The Long Berth', type: 'yard', size: 'S',
      sectorId: 'sector_ceres_belt', services: [], record: null,
    });
  }
  try {
    const sectors = {};
    for (const sec of SECTORS) sectors[sec.id] = sec;
    const berthMarker = { pos: { x: 400, z: -250 } };
    const state = {
      world: { sectors, currentSectorId: authored.id },
      entityIndex: { byStationId: new Map([[LONG_BERTH_STATION_ID, berthMarker]]) },
      economy: {
        marketIntel: {
          [LONG_BERTH_STATION_ID]: {
            seenAtT: 0,
            snapshot: { cmdty_ore_iron: { buy: 9000, sell: 9000, mid: 9000, stock: 0, role: 'consume' } },
          },
        },
      },
      simTime: 10,
    };
    assert.equal(stationNameById(state, 'station_helios'), helios.name);
    assert.equal(stationSectorIdById(state, 'station_helios'), authored.id);
    assert.equal(stationNameById(state, LONG_BERTH_STATION_ID), 'The Long Berth');
    assert.equal(stationSectorIdById(state, LONG_BERTH_STATION_ID), 'sector_ceres_belt');
    assert.deepEqual(stationPositionById(state, LONG_BERTH_STATION_ID), { x: 400, z: -250 });
    assert.equal(stationNameById(state, 'st_nowhere'), 'st_nowhere');
    assert.equal(stationSectorIdById(state, 'st_nowhere'), null);

    const routes = buildTradeLanesModel(state, 50, { includeHeldCargo: false });
    const toBerth = routes.find((r) => r.destinationId === LONG_BERTH_STATION_ID);
    assert.ok(toBerth, 'a remembered quote at the berth makes it a route end');
    assert.equal(toBerth.destinationName, 'The Long Berth');
    assert.equal(toBerth.destSectorId, 'sector_ceres_belt');
  } finally {
    if (!wasSet) STATION_INFO.delete(LONG_BERTH_STATION_ID);
  }
});

// Two stations in the real catalogue, in different sectors.
async function heliosState(extra = {}) {
  const { SECTORS } = await import('../src/data/sectors.js');
  const sectors = {};
  const discovery = {};
  for (const sec of SECTORS) { sectors[sec.id] = sec; discovery[sec.id] = { discovered: true }; }
  const player = { id: 1, pos: { x: 0, z: 0 }, maxSpeed: 200 };
  return {
    playerId: 1,
    entities: new Map([[1, player]]),
    world: { sectors, discovery, currentSectorId: 'sector_helios_prime' },
    simTime: 0,
    ...extra,
  };
}

test('travel time crosses the sectors between two stations, loaded or not', async () => {
  const { sectorLocalToGlobalForSector } = await import('../src/data/sectorCoordinates.js');
  const { stationSectorIdById, stationPositionById, createTravelEstimator } = __cargoDeckInternals;
  const state = await heliosState();
  const depotSector = stationSectorIdById(state, 'station_depot3');
  const depot = state.world.sectors[depotSector].stations.find((st) => st.id === 'station_depot3');
  const away = createTravelEstimator(state)('station_helios', 'station_depot3').timeS;
  assert.ok(away >= 16_000 / 200, `Helios to the depot takes ${away} s`);

  const loaded = { ...state, entityIndex: { byStationId: new Map([
    ['station_depot3', { pos: sectorLocalToGlobalForSector(depot.pos, depotSector) }],
  ]) } };
  assert.deepEqual(stationPositionById(loaded, 'station_depot3'), stationPositionById(state, 'station_depot3'));
  assert.equal(createTravelEstimator(loaded)('station_helios', 'station_depot3').timeS, away);
});

test('a trip through several sectors is longer than the straight line, and cargo aboard starts at the ship', async () => {
  const { stationPositionById, createTravelEstimator } = __cargoDeckInternals;
  const state = await heliosState();
  const far = state.world.sectors.sector_ashfall_reach.stations[0].id;
  const a = stationPositionById(state, 'station_helios');
  const b = stationPositionById(state, far);
  assert.ok(createTravelEstimator(state)('station_helios', far).timeS > Math.hypot(a.x - b.x, a.z - b.z) / 200);

  const near = createTravelEstimator(state)('HERE', 'station_helios').timeS;
  state.entities.get(1).pos = { x: 9000, z: 0 };
  assert.ok(createTravelEstimator(state)('HERE', 'station_helios').timeS > near + 20);
});

test('the chart places a station in an unloaded sector where that sector is', async () => {
  const { tradeLaneTarget } = await import('../src/ui/chart/chartScreen.js');
  const { stationPositionById } = __cargoDeckInternals;
  const state = await heliosState();
  const target = tradeLaneTarget(state, 'station_depot3');
  assert.deepEqual({ x: target.x, z: target.z }, stationPositionById(state, 'station_depot3'));
  assert.ok(Math.hypot(target.x, target.z) > 12_000);
});
