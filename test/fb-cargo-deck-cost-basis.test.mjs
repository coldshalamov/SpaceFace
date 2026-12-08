// FB-048 — the cargo deck reports the real FIFO cost basis of the hold, not a hardcoded zero.
import assert from 'node:assert/strict';
import test from 'node:test';

import { __cargoDeckInternals } from '../src/ui/navigation/cargoDeck.js';

const { heldCargoLots } = __cargoDeckInternals;

function stateWith(items, tradeLots) {
  return {
    player: {
      cargo: { items, capVolume: 100, usedVolume: 0 },
      tradeLots,
    },
  };
}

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
  const { buildTradeLanesModel } = await import('../src/ui/navigation/cargoDeck.js');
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
