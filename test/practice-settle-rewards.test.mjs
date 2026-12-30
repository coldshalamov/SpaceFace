// RC-CRUCIBLE-DOOR (row 481) — the practice door's promise is "no records, no rewards,
// nothing carried back". Settlement used to bank the run's credits into the Hangar bounty
// and pay profile unlocks BEFORE anything read the practice flag; the receipt then printed
// a bank line over a drill. These pin the gate: a practice settle is an empty write
// everywhere rewards live, and the same facts played for real still pay.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { evaluateUnlocks } from '../src/systems/survivalUnlocks.js';
import {
  emptyCrucibleProfile,
  loadCrucibleMeta,
  resetCrucibleMetaForTests,
  settleCrucibleRun,
  useCrucibleMetaClock,
  useCrucibleMetaStorage,
  utcWeekKeyNow,
  weeklyMutatorForWeekKey,
} from '../src/systems/survivalRecords.js';

const SEED = 4242;
const ARENA = 'helios_core';

function memoryStorage() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(String(key), String(value)); },
    removeItem(key) { map.delete(key); },
  };
}

function resultFixture(overrides = {}) {
  return {
    ruleset: 'swarm',
    arenaId: ARENA,
    seed: SEED,
    outcome: 'defeat',
    wave: 10,
    startWave: 1,
    wavesCleared: 10,
    deepestWave: 10,
    credits: 100,
    kills: 12,
    score: 400,
    xp: 0,
    picks: [{ verb: 'Tag', defId: 'wpn_gravity_marker_s', wave: 3 }],
    runId: 'drill-run',
    endedAt: 't:1',
    ...overrides,
  };
}

function runFixture(overrides = {}) {
  return {
    kind: 'survival',
    ruleset: 'swarm',
    arenaId: ARENA,
    seed: SEED,
    wave: 10,
    arenaMutators: [],
    telemetry: {},
    ...overrides,
  };
}

test('a practice death keeps nothing and spends no settle key — the same run played for real still pays', () => {
  resetCrucibleMetaForTests();
  const storage = memoryStorage();
  const drill = settleCrucibleRun({
    result: resultFixture({ runId: 'drill-vs-real' }),
    run: runFixture({ practice: true }),
    storage,
  });
  assert.equal(drill.result.scrapKept, 0);
  assert.equal(drill.result.scrapTotal, 0);
  assert.equal(drill.result.recordRules.mode, 'practice');
  assert.equal(drill.profile.scrap.earned, 0);
  assert.equal(drill.profile.scrap.settled.includes('run:drill-vs-real'), false,
    'a drill must not burn the dedupe key — the run can still be played for real');
  assert.equal(loadCrucibleMeta(storage).scrap.earned, 0, 'nothing persisted');

  const real = settleCrucibleRun({
    result: resultFixture({ runId: 'drill-vs-real' }),
    run: runFixture(),
    storage,
  });
  assert.equal(real.result.scrapKept, 100, 'the same death for real keeps all it earned');
  assert.equal(real.profile.scrap.earned, 100);
  assert.equal(real.profile.scrap.settled.includes('run:drill-vs-real'), true);
});

test('a practice walk-out keeps nothing', () => {
  resetCrucibleMetaForTests();
  const storage = memoryStorage();
  const settled = settleCrucibleRun({
    result: resultFixture({ outcome: 'extracted' }),
    run: runFixture({ practice: true }),
    storage,
  });
  assert.equal(settled.result.scrapKept, 0);
  assert.equal(settled.profile.scrap.earned, 0);
  assert.deepEqual(settled.profile.scrap.settled, []);
});

test('every shape the practice truth arrives in stops the pay', () => {
  resetCrucibleMetaForTests();
  for (const [label, result, run] of [
    ['run-side flag', resultFixture(), runFixture({ practice: true })],
    ['result-side flag', resultFixture({ practice: true }), runFixture()],
    ['stamped record mode', resultFixture({ recordRules: { mode: 'practice' } }), runFixture()],
    ['run-side stamped mode', resultFixture(), runFixture({ recordRules: { mode: 'practice' } })],
  ]) {
    const storage = memoryStorage();
    const settled = settleCrucibleRun({ result, run, storage });
    assert.equal(settled.result.scrapKept, 0, label);
    assert.equal(settled.profile.scrap.earned, 0, label);
    assert.equal(settled.result.recordRules.mode, 'practice', label);
  }
});

test('a practice clear earns no unlocks — the same facts played for real earn them', () => {
  resetCrucibleMetaForTests();
  const storage = memoryStorage();
  const drill = settleCrucibleRun({
    result: resultFixture(),
    run: runFixture({ practice: true }),
    storage,
  });
  assert.deepEqual(drill.unlocksEarned, []);
  assert.deepEqual(drill.result.unlocksEarned, []);
  assert.deepEqual(drill.profile.unlocks, {});

  const real = settleCrucibleRun({
    result: resultFixture({ runId: 'real-run' }),
    run: runFixture(),
    storage,
  });
  // One thing per run (FND-PLAY-BETWEEN-RUNS): the queue head only — the old physics-kit
  // row waits its turn, and the boss-circuit unlock no longer exists.
  assert.deepEqual(real.unlocksEarned, ['unlock_kit_web']);
  assert.equal(real.unlocksEarned.includes('unlock_boss_circuit'), false);
  assert.ok(Object.keys(real.profile.unlocks).length > 0);
});

test('evaluateUnlocks itself refuses a practice-flagged or practice-stamped result', () => {
  const fresh = emptyCrucibleProfile();
  const flagged = evaluateUnlocks(fresh, resultFixture({ practice: true }));
  assert.deepEqual(flagged.newly, []);
  assert.deepEqual(flagged.unlocks, {});
  const stamped = evaluateUnlocks(fresh, resultFixture({ recordRules: { mode: 'practice' } }));
  assert.deepEqual(stamped.newly, []);
  const real = evaluateUnlocks(fresh, resultFixture());
  assert.deepEqual(real.newly, ['unlock_kit_web'], 'the evaluator still pays an honest run — one thing, the queue head');
});

test('a practice run marks no challenge and files no daily board row', () => {
  resetCrucibleMetaForTests();
  useCrucibleMetaClock(() => '2026-10-01T12:00:00.000Z');
  try {
    const storage = memoryStorage();
    const weeklyId = weeklyMutatorForWeekKey(utcWeekKeyNow());
    assert.ok(weeklyId, 'the rotation names a mutator this week');
    const weeklyDrill = settleCrucibleRun({
      result: resultFixture({ mutators: [weeklyId], wavesCleared: 12, wave: 12 }),
      run: runFixture({ practice: true, arenaMutators: [weeklyId] }),
      storage,
    });
    assert.equal(weeklyDrill.profile.scrap.earned, 0);
    assert.deepEqual(weeklyDrill.profile.challenges.weekly, {});

    const dailyDrill = settleCrucibleRun({
      result: resultFixture({ dailyDateKey: '2026-10-01' }),
      run: runFixture({ practice: true, dailyDateKey: '2026-10-01' }),
      storage,
    });
    assert.deepEqual(dailyDrill.profile.challenges.daily, {}, 'a dated drill marks no challenge');
    assert.deepEqual(dailyDrill.profile.daily.byDate, {},
      'a drill writes no standings on a real date');

    // The same stamps without the flag still count — the gates are the flag, not the fields.
    const dailyReal = settleCrucibleRun({
      result: resultFixture({ dailyDateKey: '2026-10-01', wavesCleared: 7, wave: 7, runId: 'real-daily' }),
      run: runFixture({ dailyDateKey: '2026-10-01' }),
      storage,
    });
    assert.equal(dailyReal.profile.challenges.daily['2026-10-01'].wavesCleared, 7);
    assert.equal(dailyReal.profile.daily.byDate['2026-10-01'].attempts, 1);
    const weeklyReal = settleCrucibleRun({
      result: resultFixture({ mutators: [weeklyId], wavesCleared: 12, wave: 12, runId: 'real-weekly' }),
      run: runFixture({ arenaMutators: [weeklyId] }),
      storage,
    });
    assert.equal(Object.keys(weeklyReal.profile.challenges.weekly).length, 1);
    assert.equal(weeklyReal.profile.scrap.earned, 100 + 100,
      'a shared run pays ordinary Scrap and no bonus on top');
  } finally {
    useCrucibleMetaClock(null);
  }
});

/* ---- the receipt ---------------------------------------------------------- */

const DEFEAT_RECEIPT = Object.freeze({
  attacker: 'Reaver Corsair',
  faction: 'Crimson Reach',
  weapon: 'Heavy Autocannon M',
  direction: 'behind',
  dominantLayer: 'hull',
  cause: 'Destroyed by Reaver Corsair',
  fatalSummary: 'Autocannon burst through the hull',
  vitalsPct: { shield: 0, armor: 0, hull: 0 },
});

function boot(storage) {
  useCrucibleMetaStorage(storage);
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      emitted.push({ event, payload });
      raw.emit(event, payload);
    },
  };
  const player = { id: 1, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  state.nextEntityId = 2;
  runSession.init({ state, bus, helpers: {} });
  survivalResults.init({ state, bus, helpers: {} });
  return { state, bus, emitted };
}

function beginActive(harness) {
  harness.bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed: SEED, arenaId: ARENA });
  let from = 'loadout';
  for (const next of ['arena_intro', 'wave_intro', 'active']) {
    harness.bus.emit('run:transitionRequested', { expectedPhase: from, nextPhase: next, reason: 't', tick: 0 });
    from = next;
  }
}

test('a practice plate keeps no Scrap and the same run for real does', () => {
  resetCrucibleMetaForTests();
  const storage = memoryStorage();

  const drill = boot(storage);
  beginActive(drill);
  drill.state.run.practice = true;
  drill.bus.emit('run:awardRequested', { credits: 40, xp: 260, score: 900 });
  drill.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  drill.state.simTime += 1.3; survivalResults.update(1 / 60, drill.state); // the plate waits on the world clock
  const drillResult = drill.emitted.filter((e) => e.event === 'run:resultsReady')[0].payload;
  assert.equal(drillResult.scrapKept, 0);
  assert.deepEqual(drillResult.unlocksEarned, []);
  assert.equal(loadCrucibleMeta(storage).scrap.earned, 0, 'the drill settled nothing');

  const real = boot(storage);
  beginActive(real);
  real.bus.emit('run:awardRequested', { credits: 40, xp: 260, score: 900 });
  real.bus.emit('player:death', { ...DEFEAT_RECEIPT });
  real.state.simTime += 1.3; survivalResults.update(1 / 60, real.state);
  const realResult = real.emitted.filter((e) => e.event === 'run:resultsReady')[0].payload;
  assert.equal(realResult.scrapKept, 40);
  assert.equal(realResult.scrapTotal, 40);
  assert.equal(loadCrucibleMeta(storage).scrap.earned, 40, 'the honest run still pays');
});
