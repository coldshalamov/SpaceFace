import assert from 'node:assert/strict';
import test from 'node:test';

import { getSystemActivityScope } from '../src/core/activityScheduler.js';
import { automation } from '../src/systems/automation.js';

const TICKS = 3600;
const DT = 1 / 60;
const REMOTE_SECTOR = 'sector_helios_prime';

function makeRun({ earlySpread = true } = {}) {
  const state = {
    tick: 0, simTime: 0, meta: { seed: 47 }, mode: 'flight',
    world: { currentSectorId: 'sector_ceres_belt', activeSector: null },
    playerId: 1,
    player: { credits: 10000, droneTierCap: 1, stats: {},
      cargo: { items: {}, usedVolume: 0, usedMass: 0, capVolume: 200, capMass: 200 },
      researchedNodes: [], ownedShips: [], activeShipIndex: 0 },
    entities: new Map(), entityList: [],
  };
  const handlers = new Map();
  const events = [];
  const bus = {
    on(name, handler) {
      if (!handlers.has(name)) handlers.set(name, []);
      handlers.get(name).push(handler);
      return () => {};
    },
    emit(name, payload) {
      events.push({ name, tick: state.tick, payload: structuredClone(payload) });
      for (const handler of handlers.get(name) || []) handler(payload);
    },
  };
  // Deterministic external market inputs: the same quote API used by the owner.
  // The spread exists for the first half of the route, then the endpoint is flat.
  const economy = {
    priceOf(_stationId, _good, side) {
      return side === 'sell' && earlySpread && state.tick <= 1800 ? 20 : 10;
    },
    quote(stationId, good, side) {
      return { ok: true, unitAvg: this.priceOf(stationId, good, side) };
    },
  };
  // Only this external owner fixture changes the shared wallet. Automation emits intents.
  bus.on('economy:grantCredits', ({ amount }) => { state.player.credits += amount; });
  bus.on('economy:chargeCredits', ({ amount }) => { state.player.credits -= amount; });
  const sys = Object.create(automation);
  sys.init({ state, bus, helpers: {}, registry: { get(id) { return id === 'economy' ? economy : null; } } });
  sys.newGame();
  state.automation.traders.push({
    id: 'trader_remote', defId: 'trader_hauler_l', sectorId: REMOTE_SECTOR,
    route: { from: 'station_helios', to: 'station_coalition', good: 'cmdty_ore_iron' },
    cycleProgress: 0.9, hotness: 0, cycles: 0, status: 'enroute', ratePerMin: 0,
  });
  return { state, sys, bus, economy, events, earlySpread };
}

function saveReload(run) {
  const saved = JSON.parse(JSON.stringify(run.sys.serialize()));
  const loaded = makeRun({ earlySpread: run.earlySpread });
  loaded.state.tick = run.state.tick;
  loaded.state.simTime = run.state.simTime;
  loaded.state.player = structuredClone(run.state.player);
  loaded.state.world = structuredClone(run.state.world);
  loaded.sys.deserialize(saved);
  return loaded;
}

function advance(run, { dormant = false, saveAt = null } = {}) {
  for (let tick = 1; tick <= TICKS; tick++) {
    run.state.tick = tick;
    run.state.simTime = tick * DT;
    if (!dormant) run.sys.update(DT, run.state);
    if (tick === saveAt) run = saveReload(run);
  }
  run.state.world.currentSectorId = REMOTE_SECTOR;
  run.state.tick = TICKS + 1;
  run.state.simTime = (TICKS + 1) * DT;
  // This elapsed-time candidate stays inside the rejection witness. Querying the
  // current market cannot recover a cycle that completed at a different price.
  run.sys.update(dormant ? (TICKS + 1) * DT : DT, run.state);
  return run;
}

function ownedState(run) {
  return {
    automation: JSON.parse(JSON.stringify(run.sys.serialize())),
    credits: run.state.player.credits,
    stats: structuredClone(run.state.player.stats),
  };
}

test('automation: 3600-tick remote trade rejects endpoint-price reconstruction across saves', () => {
  assert.equal(getSystemActivityScope('automation'), 'global');
  const awake = advance(makeRun());
  const neverProfitable = advance(makeRun({ earlySpread: false }));
  const candidate = advance(makeRun(), { dormant: true });
  const savedCandidate = advance(makeRun(), { dormant: true, saveAt: 1800 });

  const referenceTrader = awake.state.automation.traders[0];
  const candidateTrader = candidate.state.automation.traders[0];
  assert.equal(awake.state.automation.traders.length, 1, 'the seeded reference trader survives');
  assert.equal(candidate.state.automation.traders.length, 1, 'the seeded candidate trader survives');
  assert.equal(referenceTrader.cycles, 1, 'nonempty work completes a real remote trade cycle');
  assert.equal(candidateTrader.cycles, 1, 'the candidate also processes one completed cycle');
  assert.equal(referenceTrader.lastReceipt.credited, 480);
  assert.equal(candidateTrader.lastReceipt.credited, 0);
  assert.equal(awake.economy.priceOf('station_coalition', 'cmdty_ore_iron', 'sell'),
    neverProfitable.economy.priceOf('station_coalition', 'cmdty_ore_iron', 'sell'),
    'different price histories end at the same current quote');
  assert.deepEqual(candidateTrader.lastReceipt,
    neverProfitable.state.automation.traders[0].lastReceipt,
    'the endpoint reconstruction loses the historical opportunity');
  assert.equal(awake.state.automation.meta.rngSeed, candidate.state.automation.meta.rngSeed,
    'both runs consume the same real loss roll; skipped randomness does not explain the failure');
  assert.equal(awake.events.filter(event => event.name === 'economy:applyTradePressure').length, 2);
  assert.equal(candidate.events.filter(event => event.name === 'economy:applyTradePressure').length, 0);
  assert.deepEqual(ownedState(savedCandidate), ownedState(candidate),
    'real owner serialization and restoration preserve the same rejected dormant outcome');

  if (process.env.SF_DORMANCY_REQUIRE_EQUIVALENCE === '1') {
    assert.deepEqual(ownedState(candidate), ownedState(awake),
      'automation rejected: wake-time prices erase a historical trade receipt and its credits');
  } else {
    assert.notDeepEqual(ownedState(candidate), ownedState(awake),
      'the failed reconstruction must not silently become an accepted conversion');
  }
});
