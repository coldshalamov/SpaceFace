// LOAD-2 — the title warms the round the Swarm door is about to launch, and the launch's own
// reserve reconcile adopts it exactly as Again does.
//
// The contract this pins is the adoption rule's input: the forecast the title plans from must
// name the same run the door's launch begins (room, authored seed, stake), so the prepared
// stock rows the launch reconciles are the rows the title actually built. If either side drifts
// (a default room change, a stake default change, a new run field that moves the planner), the
// title would warm one round and the launch would rebuild another behind the veil.
import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_QUICK_START } from '../src/data/swarmQuickStart.js';
import { CRUCIBLE_ARENA_ID, defaultSwarmStakeId } from '../src/ui/crucibleLaunch.js';
import {
  doorSwarmPreviewRun, doorSwarmRoundForecast, SWARM_DOOR_PICK_KEY, SWARM_LAST_STAKE_KEY,
} from '../src/data/swarmDoorRound.js';
import { planOrdinarySwarmRound } from '../src/runtime/survivalRoundPlan.js';
import { planFoundryGeologyReserve } from '../src/runtime/foundryVisualReservePlan.js';
import { planFoundryVisualReserve } from './helpers/foundryStockForecast.mjs';
import { foundryReserveHomeAdmits, PART_LIBRARY_CONTRACT, resolvePlaceFileForEntity } from '../src/render/partsLibrary.js';
import { observePipelineAdmission } from '../src/render/pipelineReadiness.js';
import { render, withFoundryStowawayReserve } from '../src/render/renderer.js';
import { FOUNDRY_ARENA_ID } from '../src/systems/swarmArena.js';
import { runSession } from '../src/systems/runSession.js';

function withStorage(entries, fn) {
  const prior = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const store = new Map(Object.entries(entries));
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => (store.has(key) ? store.get(key) : null),
      setItem: (key, value) => { store.set(key, String(value)); },
      removeItem: (key) => { store.delete(key); },
    },
  });
  try { return fn(store); } finally {
    if (prior) Object.defineProperty(globalThis, 'localStorage', prior);
    else delete globalThis.localStorage;
  }
}

function stockSignature(plan) {
  const rows = plan?.rows || [];
  return rows.map((row) => ({
    enemyId: row.enemyId ?? null,
    key: row.key,
    capacity: row.capacity,
    warmCount: row.warmCount,
    scheduled: row.scheduled,
    opensWave: row.opensWave === true,
  }));
}

function planForRun(run) {
  const wavePlan = planOrdinarySwarmRound(run, 1);
  assert.ok(wavePlan, 'round one has a plan');
  const reserve = planFoundryVisualReserve(wavePlan, {
    arenaId: run.arenaId, seed: run.seed, carried: [], carriedSharesWaveBudget: true, oneFamilyRootBudget: 64,
  });
  assert.ok(reserve, 'round one has a stock reserve');
  return withFoundryStowawayReserve(reserve.rows);
}

test('a blank profile forecasts the Foundry round and the public door’s Exhibition stake', () => {
  withStorage({}, () => {
    assert.equal(CRUCIBLE_ARENA_ID, SWARM_QUICK_START.arenaId,
      'the door and the quick-start name one default room');
    const forecast = doorSwarmRoundForecast();
    assert.equal(forecast.arenaId, 'helios_core');
    assert.equal(forecast.seed, 73311);
    assert.equal(forecast.sectorId, 'sector_helios_prime');
    assert.equal(forecast.stakeId, 'exhibition');
    assert.equal(forecast.stakeId, defaultSwarmStakeId());
    assert.equal(forecast.deterministic, true);
    const preview = doorSwarmPreviewRun(null, forecast);
    assert.equal(preview.kind, 'survival');
    assert.equal(preview.ruleset, SWARM_RULESET);
    assert.equal(preview.seed, 73311);
    assert.equal(preview.arenaId, 'helios_core');
    assert.equal(preview.telemetry.swarmStake, 'exhibition');
    assert.deepEqual(preview.modifiers, []);
    assert.deepEqual(preview.arenaMutators, []);
  });
});

test('the remembered door room and stake lead the forecast, and a stale cut-room pick is forgotten', () => {
  withStorage({
    [SWARM_DOOR_PICK_KEY]: JSON.stringify({ arenaId: 'cryo_drift' }),
    [SWARM_LAST_STAKE_KEY]: 'veteran',
  }, () => {
    const forecast = doorSwarmRoundForecast();
    assert.equal(forecast.arenaId, 'cryo_drift');
    assert.equal(forecast.seed, 73314);
    assert.equal(forecast.stakeId, 'veteran');
    assert.equal(forecast.stakeId, defaultSwarmStakeId());
    assert.equal(forecast.deterministic, true);
  });
  withStorage({
    [SWARM_DOOR_PICK_KEY]: JSON.stringify({ arenaId: 'ceres_belt' }),
  }, () => {
    const forecast = doorSwarmRoundForecast();
    assert.equal(forecast.arenaId, SWARM_QUICK_START.arenaId,
      'a pick naming a cut room is forgotten, not forecast');
    assert.equal(forecast.deterministic, true, 'the quick-start room carries its Course seed');
    assert.ok(doorSwarmPreviewRun(null, forecast),
      'the title warms the round the door will actually launch');
  });
  // fh2-x-swarm-rooms-cut: a pick naming a retired law-only room folds onto the Foundry that
  // replaced it, on the Foundry's own Course seed.
  withStorage({
    [SWARM_DOOR_PICK_KEY]: JSON.stringify({ arenaId: 'asteroid_mill' }),
  }, () => {
    const forecast = doorSwarmRoundForecast();
    assert.equal(forecast.arenaId, 'helios_core');
    assert.equal(forecast.seed, 73311);
    assert.equal(forecast.deterministic, true);
  });
});

test('LOAD-2: the title forecast plans exactly the stock a real door launch begins', () => {
  withStorage({}, () => {
    const forecast = doorSwarmRoundForecast();
    const state = createGameState();
    const bus = createBus();
    runSession.init({ state, bus });
    try {
      // The same fields the door's requestCrucibleRun sends for the remembered room.
      bus.emit('run:beginRequested', {
        kind: 'survival', ruleset: SWARM_RULESET, seed: forecast.seed,
        arenaId: forecast.arenaId, swarmStake: forecast.stakeId,
        zeroScrapOpening: true, openArmoryBeforeRound1: false,
      });
      assert.equal(state.run.kind, 'survival');
      assert.equal(state.run.wave, 0, 'the launch begins before round one is planned');
      const launchRows = planForRun(state.run);
      const preview = doorSwarmPreviewRun(state.run, forecast);
      const titleRows = planForRun(preview);
      assert.deepEqual(stockSignature({ rows: titleRows }), stockSignature({ rows: launchRows }),
        'the title warmed the same body roster the launch asks for');
      assert.deepEqual(titleRows.map((row) => [row.key, row.warmCount]),
        launchRows.map((row) => [row.key, row.warmCount]));
      assert.equal(titleRows.reduce((sum, row) => sum + row.warmCount, 0),
        launchRows.reduce((sum, row) => sum + row.warmCount, 0));
    } finally {
      runSession.destroy();
    }
  });
});

test('a title reserve keeps its home through the menu doorway and the launch scope, and refuses a different game', () => {
  const titleState = { run: { kind: 'adventure', ruleset: null, phase: 'inactive' }, world: { currentSectorId: null } };
  const reserve = { scope: 'foundry', sectorId: null };
  assert.equal(foundryReserveHomeAdmits(reserve, titleState), true,
    'the menu before a run publishes no scope: idle stock parks through it');
  const launching = { run: { kind: 'survival', ruleset: SWARM_RULESET }, world: { currentSectorId: 'sector_helios_prime' } };
  assert.equal(foundryReserveHomeAdmits(reserve, launching), true,
    'the first concrete sector stamps a title reserve');
  reserve.sectorId = 'sector_helios_prime';
  assert.equal(foundryReserveHomeAdmits(reserve, launching), true);
  assert.equal(foundryReserveHomeAdmits(reserve, {
    run: { kind: 'survival', ruleset: SWARM_RULESET }, world: { currentSectorId: 'sector_other' },
  }), false, 'a different sector never inherits the stock');
  assert.equal(foundryReserveHomeAdmits(reserve, {
    run: { kind: 'adventure', ruleset: null }, world: { currentSectorId: 'sector_helios_prime' },
  }), false, 'an Adventure launch never adopts the Foundry stock');
  assert.equal(foundryReserveHomeAdmits({ scope: 'adventure', sectorId: 'sector_helios_prime' }, {
    run: { kind: 'survival', ruleset: SWARM_RULESET }, world: { currentSectorId: 'sector_helios_prime' },
  }), false, 'a Foundry launch never adopts Adventure stock');
});

