// PQ-133.10b — deterministic endless, boss circuit, extraction, versioned build codes.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SPAWN_BUDGET_DEFAULT_MAX } from '../src/data/survivalActs.js';
import {
  SURVIVAL_POWER_AXES,
  SURVIVAL_UNLOCK_CATALOG,
  ZERO_POWER,
} from '../src/data/survivalUnlocks.js';
import {
  SURVIVAL_LIVE_CIRCUIT_ARENAS,
  isExtractionWindow,
  peakConcurrentDemand,
} from '../src/data/survivalWaves.js';
import { runSession } from '../src/systems/runSession.js';
import { canExtract, requestSurvivalExtraction } from '../src/systems/survivalExtraction.js';
import { emptyCrucibleProfile } from '../src/systems/survivalRecords.js';
import { outcomeSentence, survivalResults } from '../src/systems/survivalResults.js';
import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_CLEANUP_TICKS,
  SURVIVAL_WAVE_INTRO_TICKS,
  WAVE_CLEARED_SEAM,
  survivalRun,
} from '../src/systems/survivalRun.js';
import {
  emptyPower,
  fullyUnlockedProfile,
  sumProfilePower,
  validateUnlockCatalog,
} from '../src/systems/survivalUnlocks.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

const SEED = 47;
const ARENA = 'helios_core';
const ENDLESS_WAVES = [31, 60, 120, 300];
const DT = 1 / 60;

function isPlan(value) {
  return value && value.ok !== false && Array.isArray(value.packages);
}

function fightLine(plan) {
  return (plan.packages || []).map((pkg) => (
    `${pkg.role}:${pkg.enemyId}x${pkg.count}@${pkg.gateGroup}`
  )).join(', ');
}

test('default wave 31 still fails; endless is opt-in', () => {
  const denied = planWave({ seed: SEED, arenaId: ARENA, wave: 31 });
  assert.equal(denied.ok, false);
  assert.ok((denied.issues || []).some((issue) => issue.path === 'wave'));

  const allowed = planWave({ seed: SEED, arenaId: ARENA, wave: 31, mode: 'endless' });
  assert.ok(isPlan(allowed));
  assert.equal(allowed.mode, 'endless');
});

test('endless waves 31 / 60 / 120 / 300 are deterministic and stay under the spawn cap', () => {
  for (const wave of ENDLESS_WAVES) {
    const a = planWave({ seed: SEED, arenaId: ARENA, wave, mode: 'endless' });
    const b = planWave({ seed: SEED, arenaId: ARENA, wave, mode: 'endless' });
    assert.ok(isPlan(a), `wave ${wave} must plan`);
    assert.deepEqual(a, b, `wave ${wave} must replay identically`);
    const peak = peakConcurrentDemand(a.packages);
    assert.ok(peak <= SPAWN_BUDGET_DEFAULT_MAX, `wave ${wave} peak ${peak} > 24`);
    assert.ok(peak <= 24);
    assert.ok(a.packages.length > 0);
    assert.ok(fightLine(a).length > 0);
  }

  const lines = ENDLESS_WAVES.map((wave) => {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave, mode: 'endless' });
    return fightLine(plan);
  });
  assert.notEqual(lines[0], lines[1], 'wave 31 and 60 must not be the same fight');
  assert.notEqual(lines[1], lines[2], 'wave 60 and 120 must not be the same fight');
});

test('the old boss circuit is deleted: its mode plans as the ordinary arc, no circuit steps remain', () => {
  // FND-PLAY-BETWEEN-RUNS: SURVIVAL_BOSS_CIRCUIT and the boss_circuit ruleset are gone;
  // the live rooms list stays (the new Circuit journey in survivalCircuit.js is separate).
  assert.equal(SURVIVAL_LIVE_CIRCUIT_ARENAS.length, 3);
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave: 1, mode: 'boss_circuit' });
  assert.ok(isPlan(plan), 'a coded boss_circuit mode no longer refuses to plan');
  assert.notEqual(plan.mode, 'boss_circuit');
  assert.equal(plan.circuitStep, undefined);
  const peak = peakConcurrentDemand(plan.packages);
  assert.ok(peak <= 24, `arc wave peak ${peak}`);
});

test('extraction is a cash-out at ten-wave boundaries, not a victory', () => {
  assert.equal(isExtractionWindow(10), true);
  assert.equal(isExtractionWindow(20), true);
  assert.equal(isExtractionWindow(30), true);
  assert.equal(isExtractionWindow(9), false);
  assert.equal(isExtractionWindow(31), false);
  assert.equal(canExtract({ kind: 'survival', phase: 'refit', wave: 10 }), true);
  assert.equal(canExtract({ kind: 'survival', phase: 'active', wave: 10 }), false);
  assert.match(outcomeSentence('extracted', { wave: 10 }), /extracted/i);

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
  runSession.init({ state, bus });
  survivalRun.init({ state, bus });
  survivalResults.init({ state, bus });
  bus.emit('run:beginRequested', {
    kind: 'survival',
    ruleset: 'scored',
    seed: SEED,
    arenaId: ARENA,
  });
  bus.emit('run:loadoutReady', {});
  survivalRun.update(DT);
  for (let i = 0; i < SURVIVAL_ARENA_INTRO_TICKS + 2; i++) survivalRun.update(DT);
  for (let wave = 1; wave <= 10; wave++) {
    for (let i = 0; i < SURVIVAL_WAVE_INTRO_TICKS + 2; i++) survivalRun.update(DT);
    bus.emit(WAVE_CLEARED_SEAM, { wave });
    survivalRun.update(DT);
    for (let i = 0; i < SURVIVAL_CLEANUP_TICKS + 2; i++) survivalRun.update(DT);
    if (wave === 10) break;
    bus.emit('run:draftResolved', {});
    survivalRun.update(DT);
  }
  assert.equal(state.run.wave, 10);
  assert.ok(state.run.phase === 'cleanup' || state.run.phase === 'refit');
  assert.equal(canExtract(state.run), true);
  requestSurvivalExtraction(bus);
  survivalRun.update(DT);
  const ended = emitted.filter((row) => row.event === 'run:ended');
  assert.ok(ended.length >= 1);
  assert.equal(ended[ended.length - 1].payload.reason, 'extracted');
  const ready = emitted.filter((row) => row.event === 'run:resultsReady');
  assert.ok(ready.length >= 1);
  const result = ready[ready.length - 1].payload;
  assert.equal(result.outcome, 'extracted');
  assert.equal(result.extracted, true);
  runSession.destroy();
  survivalRun.destroy();
  survivalResults.destroy();
});

test('a fresh account is still viable: every unlock remains on the zero-power axes', () => {
  const checked = validateUnlockCatalog();
  assert.equal(checked.ok, true, (checked.issues || []).join('; '));
  for (const entry of SURVIVAL_UNLOCK_CATALOG) {
    assert.deepEqual(entry.power, ZERO_POWER, entry.id);
  }
  const fresh = sumProfilePower(emptyCrucibleProfile());
  const earned = sumProfilePower(fullyUnlockedProfile());
  const zeros = emptyPower();
  for (const axis of SURVIVAL_POWER_AXES) {
    assert.equal(fresh[axis], 0, axis);
    assert.equal(earned[axis], 0, axis);
    assert.equal(zeros[axis], 0, axis);
  }
});
