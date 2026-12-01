import assert from 'node:assert/strict';
import test from 'node:test';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { economy } from '../src/systems/economy.js';
import { SECTORS } from '../src/data/sectors.js';
import { COMMODITIES } from '../src/data/commodities.js';

const N = 3600;
const DT = 1 / 60;
const HOME = 'sector_helios_prime';
const REMOTE = 'sector_charon_expanse';
const STATION = 'station_expanse';

function fixture(seed) {
  const state = createGameState(seed);
  state.mode = 'flight';
  state.world.currentSectorId = HOME;
  state.world.sectors = Object.fromEntries(SECTORS.map((sector) => [sector.id, sector]));
  const bus = createBus();
  const owner = Object.create(economy);
  owner.init({ state, bus, helpers: {}, registry: { get: () => null } });
  owner.populateSector({ sectorId: REMOTE });
  owner.populateSector({ sectorId: HOME });
  owner.injectEvent({ type: 'blockade', stationId: STATION, commodityId: 'cmdty_ore_iron', duration: 35 });
  assert.ok(Object.keys(state.economy.markets[STATION]).length > 10);
  assert.ok(state.economy.econEvents.length > 0);
  return { state, owner };
}

// Keep the rejected aggregation in this test only. Prices are already functions
// of time, but industry samples available inputs/output space and prunes small
// pressure dents on each sweep. One elapsed-time industry call cannot replace
// those calls. All current-sector work, event edges, and clock updates still run.
function deferRemoteIndustry(owner) {
  const original = owner.applyStationIndustry;
  let elapsed = 0;
  let lastSweepT = 0;
  let sweeps = 0;
  owner.applyStationIndustry = function (dt, touched, stationIds, atT) {
    if (touched || stationIds || atT != null) {
      return original.call(this, dt, touched, stationIds, atT);
    }
    const activeStations = Object.keys(this.state.economy.markets).filter((id) => id !== STATION);
    const ran = original.call(this, dt, null, activeStations);
    elapsed += dt;
    lastSweepT = this.state.simTime;
    sweeps++;
    return ran;
  };
  return () => {
    const touched = new Map();
    original.call(owner, elapsed, touched, [STATION], lastSweepT);
    for (const [stationId, commodityIds] of touched) {
      for (const id of commodityIds) {
        const entry = owner.state.economy.markets[stationId][id];
        owner._stampEntryQuote(entry, COMMODITIES.find((def) => def.id === id), stationId, id, lastSweepT);
      }
    }
    return sweeps;
  };
}

function run(seed) {
  const a = fixture(seed);
  const b = fixture(seed);
  const wake = deferRemoteIndustry(b.owner);
  for (let tick = 1; tick <= N; tick++) {
    for (const { state, owner } of [a, b]) {
      state.tick = tick;
      state.simTime = tick * DT;
      owner.update(DT, state);
    }
  }
  b.state.tick = N + 1;
  b.state.simTime = (N + 1) * DT;
  b.state.world.currentSectorId = REMOTE;
  const sweeps = wake();
  const aRows = a.owner.serialize().markets[STATION];
  const bRows = b.owner.serialize().markets[STATION];
  return { a, b, aRows, bRows, sweeps };
}

for (const seed of [9021, 4242]) {
  test(`rejected economy aggregation changes owned market state after 3600 ticks, seed ${seed}`, () => {
    const { a, b, aRows, bRows, sweeps } = run(seed);
    assert.equal(sweeps, 11);
    assert.deepEqual(b.state.economy.econClock, a.state.economy.econClock);
    assert.notDeepEqual(bRows, aRows, 'elapsed-time industry aggregation must not be accepted as exact');
    const awakeIron = a.state.economy.markets[STATION].cmdty_ore_iron;
    const aggregatedIron = b.state.economy.markets[STATION].cmdty_ore_iron;
    assert.equal(awakeIron.dents.length, 1, 'ordinary per-sweep pressure is below the pruning threshold');
    assert.equal(aggregatedIron.dents.length, 2, 'accumulated pressure survives the same pruning threshold');
    assert.ok(Math.abs(aggregatedIron.dents[1].q) >= 0.25);
    assert.ok(aggregatedIron.stock < awakeIron.stock, 'reconstruction changes the player-visible shelf');
  });
}
