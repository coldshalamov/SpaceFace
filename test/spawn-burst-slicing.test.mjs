// A wave arriving and a pack dying are paid out over a few ticks, not on one (fh2-engine-sim-45).
// One spawn ledger (core helpers.spawnLedger) gives every tick SPAWN_UNITS_PER_TICK units: a hull
// costs 4, a chip or shard 1. The wave director mints only the hulls the ledger has left and keeps
// the tail owed in its pending list (counted as alive); the deferred decoration lane and the
// tear-off chips pay the same ledger. The body side (a mint budget of 12, a removal budget of 8 and
// the retired-body pool) is the sg02 owner's and is covered by test/sg02-body-pool.test.mjs.
//   node --test test/spawn-burst-slicing.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { core, SPAWN_UNITS_PER_TICK, SPAWN_HULL_UNITS, SPAWN_CHIP_UNITS } from '../src/core/coreSystem.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { spawnCollisionTearOff } from '../src/systems/hullFracture.js';

const DT = 1 / 60;

function coreHarness() {
  const state = createGameState(4242);
  state.mode = 'flight';
  state.tick = 40;
  state.simTime = 1;
  state.ui = {};
  state.world = { currentSectorId: 'sector_helios_prime', sectors: {} };
  const bus = createBus();
  const helpers = {};
  core.init({ state, bus, helpers, registry: null });
  return { state, bus, helpers };
}

test('the ledger admits whole hulls without overdrawing a tick spent on chips', () => {
  const h = coreHarness();
  try {
    const ledger = h.helpers.spawnLedger;
    assert.equal(ledger.unitsPerTick, SPAWN_UNITS_PER_TICK);
    assert.equal(ledger.hullsFit(), SPAWN_UNITS_PER_TICK / SPAWN_HULL_UNITS);
    ledger.chargeHulls(3);
    assert.equal(ledger.hullsFit(), 1);
    ledger.chargeHulls(1);
    assert.equal(ledger.hullsFit(), 0, 'a spent tick takes no more hulls');
    h.state.tick += 1;
    assert.equal(ledger.hullsFit(), 4, 'the next tick opens a fresh allowance');
    // Chips spent the tick first. The wave keeps its pending row for the next tick.
    ledger.charge(SPAWN_UNITS_PER_TICK);
    assert.equal(ledger.hullsFit(), 0);
    h.state.tick += 1;
    assert.equal(ledger.hullsFit(), 4);
  } finally { core.destroy(); }
});

test('a scripted 60-chip burst never mints more than the unit budget on a tick', () => {
  const h = coreHarness();
  try {
    const perTick = [];
    let minted = 0;
    for (let i = 0; i < 60; i += 1) {
      h.helpers.deferEntitySpawnJob(() => {
        minted += 1;
        h.helpers.spawnEntity({ type: 'wreck', pos: { x: i, z: 0 }, vel: { x: 0, z: 0 }, hull: 1, hullMax: 1, data: { markerId: `m${i}` } });
      });
    }
    for (let t = 0; t < 8 && h.helpers.pendingEntitySpawnJobs() > 0; t += 1) {
      const before = minted;
      h.state.tick += 1;
      core.lifetimeSweep(DT, h.state);
      perTick.push(minted - before);
    }
    assert.equal(minted, 60, 'every chip is owed and paid, none dropped');
    assert.ok(perTick.every((n) => n * SPAWN_CHIP_UNITS <= SPAWN_UNITS_PER_TICK), `per tick: ${perTick}`);
    assert.equal(perTick.length, 4, '60 chips take four ticks');
  } finally { core.destroy(); }
});

test('a tear-off burst larger than the ledger mints the rest on later ticks and the ids stay unique', () => {
  const h = coreHarness();
  try {
    const victim = h.helpers.spawnEntity({ type: 'asteroid', pos: { x: 0, z: 0 }, radius: 12, mass: 500, hull: 100, hullMax: 100, data: {} });
    h.helpers.spawnLedger.charge(SPAWN_UNITS_PER_TICK - 2);
    const ctx = { state: h.state, helpers: h.helpers, bus: h.bus };
    const spawned = spawnCollisionTearOff(ctx, {
      victimId: victim.id, pos: { x: 0, z: 0 }, normal: { x: 1, z: 0 }, mass: 500, radius: 12,
      vel: { x: 0, z: 0 }, closingSpeed: 20, count: 5, pieceCap: 5, tick: h.state.tick,
    });
    assert.ok(spawned && spawned.length >= 1 && spawned.length < 5, 'only what the ledger had left mints now');
    const now = spawned.length;
    assert.equal(h.helpers.pendingEntitySpawnJobs(), 5 - now, 'the rest is owed, not dropped');
    for (let t = 0; t < 3; t += 1) { h.state.tick += 1; core.lifetimeSweep(DT, h.state); }
    assert.equal(h.helpers.pendingEntitySpawnJobs(), 0);
    const chips = h.state.entityList.filter((e) => e.data && e.data.collisionTearOff === true);
    assert.equal(chips.length, 5);
    assert.equal(new Set(chips.map((e) => e.id)).size, 5, 'no id is handed out twice');
  } finally { core.destroy(); }
});

function waveHarness(count) {
  const h = coreHarness();
  const { state, bus, helpers } = h;
  state.playerId = 0;
  state.entities.set(0, { id: 0, alive: true, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 6, data: {} });
  spawnBudget.init({ state, bus, helpers });
  survivalWave.init({ state, bus, helpers });
  survivalWave._plan = { ok: true, schedule: [], completionRules: {} };
  survivalWave._wave = 3;
  survivalWave._pending = [{ entry: { atTick: 0, count, enemyId: 'wasp_swarmer', role: 'chaff', gateGroup: 'front' }, index: 0 }];
  survivalWave._plannedBodies = count;
  return { ...h, close() { survivalWave.destroy(); spawnBudget.destroy(); core.destroy(); } };
}

test('a 12-hull wave is admitted in three ticks, counted alive while owed, and never spawned twice', () => {
  const h = waveHarness(12);
  try {
    const admittedPerTick = [];
    const owedPerTick = [];
    for (let t = 0; t < 6 && survivalWave._pendingBodies() > 0; t += 1) {
      h.state.tick += 1;
      survivalWave._cursor = (survivalWave._cursor | 0) + 1;
      const before = survivalWave._admittedTotal | 0;
      survivalWave._dispatchDue();
      admittedPerTick.push((survivalWave._admittedTotal | 0) - before);
      owedPerTick.push(survivalWave._pendingBodies());
    }
    assert.deepEqual(admittedPerTick, [4, 4, 4], `admitted per tick: ${admittedPerTick}`);
    assert.deepEqual(owedPerTick, [8, 4, 0], 'the tail is counted as owed (alive) until it lands');
    assert.equal(survivalWave._admittedTotal, 12, 'exactly the planned pack, no double spawn');
    const hulls = h.state.entityList.filter((e) => e.data && e.data.runCohort);
    assert.equal(hulls.length, 12);
  } finally { h.close(); }
});

test('a staged row that is both short of ledger and partly refused leaves two debts and drops nobody behind it', () => {
  const h = waveHarness(6);
  try {
    const [row] = survivalWave._pending;
    survivalWave._pending = [{ ...row, entry: { ...row.entry, staged: true } }, { entry: { ...row.entry, staged: true, count: 1 }, index: 1 }];
    survivalWave._swarm = { killTarget: 7 };
    survivalWave._concurrent = 40;
    // Two seats left in the room and four hulls left in the tick.
    const budget = h.helpers.spawnBudget;
    budget.request(budget.max() - 2, 'crowd');
    h.state.tick += 1;
    survivalWave._cursor = 1;
    survivalWave._dispatchDue();
    assert.equal(survivalWave._admittedTotal, 2);
    assert.deepEqual(survivalWave._pending.map(item => [item.index, item.entry.count]), [[0, 2], [0, 2], [1, 1]]);
  } finally { h.close(); }
});
