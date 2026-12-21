// X08 — wave spawn spikes: invariant batch facts are computed once, and live totals
// move only on successful admission. The dense-room arms drive the non-Swarm
// materializer fallback, where clearOfRocks used to re-query the whole obstacle lane
// per shove pass (and per push-out step): 32 lane walks for an 8-body batch. Golden
// positions below were captured from the pre-fix code on these exact fixtures and must
// not move — entity order, seeds (batch stream) and same-tick admission are the
// contract; only the repeated reads/scans may drop.
//   node --test test/night-x08.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { createRunState } from '../src/core/runState.js';
import { entityListWalkCount } from '../src/core/entityQuery.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { gateBearing, materializeWaveBatch } from '../src/systems/waveMaterialization.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import {
  SWARM_BREATH_TICKS,
  resetSwarmPressureState,
  tickSwarmPressureHold,
} from '../src/data/swarmMode.js';

const r3 = (e) => [Math.round(e.pos.x * 1000), Math.round(e.pos.z * 1000)];

function baseState(run) {
  const state = createGameState(4242);
  state.tick = 10;
  state.simTime = 1;
  if (run) state.run = run;
  const player = {
    id: state.nextEntityId++, alive: true, type: 'ship', pos: { x: 400, z: 0 }, radius: 6, data: {},
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  return { state, player };
}

function harnessSpawn(state, spawned, opts = {}) {
  return (spec) => {
    if (opts.nullAfter != null && spawned.length >= opts.nullAfter) return null;
    const id = state.nextEntityId++;
    const e = {
      ...spec, id, alive: true,
      pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
    };
    state.entities.set(id, e);
    state.entityList.push(e);
    spawned.push(e);
    if (opts.killFirstOn != null && spawned.length === opts.killFirstOn && spawned[0]) {
      spawned[0].alive = false; // same-tick death mid-batch; receipt lands after the batch
    }
    return e;
  };
}

/** A dense asteroid wall over the front gate ring: every seat search exhausts and the
 *  legacy shove (clearOfRocks) places the batch. */
function denseObstacles(state, player) {
  const b = gateBearing('front');
  const base = Math.atan2(b.z, b.x);
  for (let r = 140; r <= 560; r += 26) {
    for (let a = -1.15; a <= 1.15; a += 0.085) {
      const ang = base + a;
      const e = {
        id: state.nextEntityId++, alive: true, type: 'asteroid', radius: 12,
        pos: { x: player.pos.x + Math.cos(ang) * r, z: player.pos.z + Math.sin(ang) * r },
        vel: { x: 0, z: 0 }, data: {},
      };
      state.entities.set(e.id, e);
      state.entityList.push(e);
    }
  }
}

const DENSE_REQUEST = {
  ownerId: 'survival-wave:x08', enemyId: 'wasp_swarmer', count: 8, gateGroup: 'front',
  seed: 7, wave: 1, packageIndex: 0, batchIndex: 0, role: 'mass',
};

// Pre-fix golden (x1000-rounded), dense fixture, seed 7.
const DENSE_GOLDEN = [
  [299945, -574042], [447979, -580718], [428970, -598456], [592911, -549837],
  [683153, -509274], [673159, -533276], [725367, -483396], [802459, -421380],
];

test('dense batch: one obstacle snapshot per body, positions unchanged, budget counts admissions only', () => {
  const { state, player } = baseState(null);
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = { spawnBudget: budget, spawnEntity: harnessSpawn(state, spawned) };
  denseObstacles(state, player);
  const walks0 = entityListWalkCount();
  const receipt = materializeWaveBatch({ state, helpers }, { ...DENSE_REQUEST });
  const walks = entityListWalkCount() - walks0;
  assert.equal(receipt.granted, 8);
  assert.equal(receipt.admitted, 8, 'the whole batch lands in this one call — never spread across ticks');
  assert.equal(receipt.rejected, 0);
  assert.equal(budget.current(), 8);
  assert.deepEqual(spawned.map(r3), DENSE_GOLDEN, 'seats and order match the pre-fix golden');
  assert.ok(spawned.every((e, i) => i === 0 || e.id > spawned[i - 1].id), 'entity order is spawn order');
  assert.equal(walks, 8, 'one lane snapshot per attempted body (was 32: a re-query per shove pass)');
});

test('cancellation halfway: a null spawn mid-batch admits the prefix and releases the rest', () => {
  const { state, player } = baseState(null);
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = { spawnBudget: budget, spawnEntity: harnessSpawn(state, spawned, { nullAfter: 3 }) };
  denseObstacles(state, player);
  const walks0 = entityListWalkCount();
  const receipt = materializeWaveBatch({ state, helpers }, { ...DENSE_REQUEST });
  const walks = entityListWalkCount() - walks0;
  assert.equal(receipt.granted, 8);
  assert.equal(receipt.admitted, 3);
  assert.equal(receipt.rejected, 5);
  assert.equal(budget.current(), 3, 'failed admissions never consume budget');
  assert.deepEqual(spawned.map(r3), DENSE_GOLDEN.slice(0, 3), 'the admitted prefix keeps the golden seats');
  assert.equal(walks, 8, 'still one snapshot per attempt, cancelled bodies included');
});

test('exhausted capacity: the grant caps the batch and the tail is rejected, not spawned', () => {
  const { state, player } = baseState(null);
  const budget = makeBudgetApi(state);
  budget.request(21, 'ambient'); // 21 of 24 slots already held
  const spawned = [];
  const helpers = { spawnBudget: budget, spawnEntity: harnessSpawn(state, spawned) };
  denseObstacles(state, player);
  const walks0 = entityListWalkCount();
  const receipt = materializeWaveBatch({ state, helpers }, { ...DENSE_REQUEST });
  const walks = entityListWalkCount() - walks0;
  assert.equal(receipt.granted, 3);
  assert.equal(receipt.admitted, 3);
  assert.equal(receipt.rejected, 5);
  assert.equal(budget.current(), 24, 'ambient 21 + admitted 3, nothing double-counted');
  assert.deepEqual(spawned.map(r3), [[299945, -574042], [592912, -549837], [731100, -412131]]);
  assert.equal(walks, 3, 'one snapshot per granted body (was 12)');
});

function swarmRunState() {
  const run = createRunState({ kind: 'survival' });
  run.phase = 'active';
  run.ruleset = 'swarm';
  run.wave = 1;
  run.seed = 7;
  return run;
}

test('swarm clump: seats, doctrine and character stamps unchanged, all twelve in one call', () => {
  const { state } = baseState(swarmRunState());
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = { spawnBudget: budget, spawnEntity: harnessSpawn(state, spawned) };
  const receipt = materializeWaveBatch({ state, helpers }, {
    ownerId: 'survival-wave:x08', enemyId: 'wasp_swarmer', count: 12, gateGroup: 'front',
    seed: 7, wave: 1, packageIndex: 0, batchIndex: 0, role: 'mass', swarm: true,
  });
  assert.equal(receipt.admitted, 12);
  assert.equal(receipt.deferred || 0, 0);
  assert.equal(budget.current(), 12);
  assert.deepEqual(spawned.map(r3), [
    [368434, -287817], [433039, -295177], [397321, -273232], [395367, -305496],
    [422331, -252017], [367771, -253565], [465408, -260838], [319701, -260413],
    [394495, -230745], [508377, -246134], [285366, -230187], [504922, -278051],
  ]);
  for (const e of spawned) {
    assert.equal(e.data.ai.combatDoctrineId, 'pack_pursuit');
    assert.equal(e.data.swarmCharacter.silhouette, 'dart_swarm');
  }
});

test('same-tick death mid-batch: seats and order do not move; the slot frees on its receipt', () => {
  const arm = (kill) => {
    const { state } = baseState(swarmRunState());
    const budget = makeBudgetApi(state);
    const spawned = [];
    const helpers = {
      spawnBudget: budget,
      spawnEntity: harnessSpawn(state, spawned, kill ? { killFirstOn: 3 } : {}),
    };
    const receipt = materializeWaveBatch({ state, helpers }, {
      ownerId: 'survival-wave:x08', enemyId: 'wasp_swarmer', count: 6, gateGroup: 'front',
      seed: 7, wave: 1, packageIndex: 0, batchIndex: 0, role: 'mass', swarm: true,
    });
    return { budget, spawned, receipt };
  };
  const clean = arm(false);
  const hit = arm(true);
  assert.equal(hit.receipt.admitted, 6, 'a death during the batch does not abort admission');
  assert.deepEqual(hit.spawned.map(r3), clean.spawned.map(r3), 'seats identical to the no-death arm');
  assert.equal(hit.budget.current(), 6, 'the dead body still holds its slot until its receipt');
  assert.equal(hit.budget.releaseEntity(hit.spawned[0].id, hit.spawned[0]), 1);
  assert.equal(hit.budget.current(), 5);
});

test('reinforcement consult scans the pending total once (was three times per consult)', () => {
  const { state } = baseState(null);
  const run = createRunState({ kind: 'survival' });
  run.phase = 'active';
  run.ruleset = 'swarm';
  run.wave = 5;
  run.seed = 99;
  state.run = run;
  const bus = createBus();
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = { spawnBudget: budget, spawnEntity: harnessSpawn(state, spawned) };
  const ws = Object.assign({}, survivalWave);
  ws.init({ state, bus, helpers });
  try {
    bus.emit('run:wavePlanned', {
      wave: 5,
      plan: {
        ok: true,
        schedule: [{ atTick: 9999, count: 1, enemyId: 'wasp_swarmer', role: 'chaff', gateGroup: 'front' }],
        completionRules: {},
        swarm: {
          killTarget: 20, concurrent: 20, durationTicks: 3600,
          roster: [{ enemyId: 'wasp_swarmer', role: 'chaff' }],
        },
      },
    });
    bus.emit('run:waveStarted', { wave: 5 });
    let countReads = 0;
    const mkEntry = () => new Proxy(
      { atTick: 9999, count: 1, enemyId: 'wasp_swarmer', role: 'chaff', gateGroup: 'front' },
      { get(t, k) { if (k === 'count') countReads++; return t[k]; } },
    );
    ws._pending = [0, 1, 2].map((i) => ({ entry: mkEntry(), index: 100 + i }));
    ws._cursor = 100;
    ws._lastReinforceTick = 0;
    resetSwarmPressureState();
    ws._reinforceSwarm(run); // primes the breath store (refuses this consult), unmeasured
    for (let i = 0; i < SWARM_BREATH_TICKS; i++) tickSwarmPressureHold();
    const admitted0 = ws._admittedTotal | 0;
    const reads0 = countReads;
    ws._reinforceSwarm(run);
    // One _pendingBodies scan = one count read per entry. Pre-fix the consult read the
    // total three times (roomIsEmpty/alive/remaining) at two reads per entry: 18.
    assert.equal(countReads - reads0, 3, 'one pending scan serves the whole consult (was 18 reads)');
    assert.equal((ws._admittedTotal | 0) - admitted0, 7, 'the primed consult still admits its group');
    // Next wave: planning resets the totals to the new schedule only — no carry-over
    // from the cancelled/left-behind entries above.
    bus.emit('run:wavePlanned', {
      wave: 6,
      plan: {
        ok: true,
        schedule: [
          { atTick: 9999, count: 4, enemyId: 'wasp_swarmer', role: 'chaff', gateGroup: 'front' },
          { atTick: 9999, count: 3, enemyId: 'wasp_swarmer', role: 'chaff', gateGroup: 'nw' },
        ],
        completionRules: {},
        swarm: {
          killTarget: 30, concurrent: 8, durationTicks: 3600,
          roster: [{ enemyId: 'wasp_swarmer', role: 'chaff' }],
        },
      },
    });
    assert.equal(ws._pendingBodies(), 7);
    assert.equal(ws._plannedBodies, 30);
  } finally {
    ws.destroy();
  }
});
