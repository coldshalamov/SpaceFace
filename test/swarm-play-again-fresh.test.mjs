// HUNT-FIX-RESET-3 — "Play again" starts a Swarm run truly fresh. The arena's two housekeeping
// stamps (the terrain top-up and the in-view release hold) belong to one run, not to the process;
// and a same-seed retry inside one session calls the number of Wasps the first run called.
//
// Both rows are driven through the systems' own bus handlers (run:started / run:ended /
// run:wavePlanned / run:waveStarted) so the stamps and the pack counter are written by the live
// code, never set by hand.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';

const ARENA = 'helios_core';
// SWARM_RELEASE_HOLD_EVERY_S and the 2 s terrain beat are swarmArena's own private beats.
const RELEASE_HOLD_BEAT_S = 0.5;
const TERRAIN_BEAT_S = 2;

// ── Row 24 ─────────────────────────────────────────────────────────────────────────────────────
test('Play again: the terrain top-up and the in-view release hold run on the new run\'s first update', () => {
  const sim = createSimulation({ seed: 4242, systems: [] });
  try {
    const state = sim.state;
    state.mode = 'flight';
    state.rockCore = { ratingT: 0 };
    state.simTime = 900;
    state.tick = 900 * 60;
    state.run = Object.assign(
      createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: 4242 }),
      { arenaId: ARENA, phase: 'active', wave: 1 },
    );
    const player = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 } });
    state.playerId = player.id;
    // A released rock the pilot can see, due 0.2 s into the old run's tail.
    const rock = sim.spawn({ type: 'asteroid', pos: { x: 300, z: 0 }, data: { despawnAt: 900.2 } });
    const arena = Object.create(swarmArena);
    arena.init({ state, bus: sim.bus, helpers: sim.helpers, registry: sim.registry });
    try {
      arena._syncOpticLattice = () => {};   // the separately owned optic room is absent here
      sim.bus.emit('run:started', { kind: 'survival', arenaId: ARENA, wave: 1 });
      arena.update(1 / 60, state);
      assert.equal(arena._nextTerrainCheck, 900 + TERRAIN_BEAT_S,
        'the old run writes its terrain stamp from the live beat');
      assert.equal(arena._nextReleaseHold, 900 + RELEASE_HOLD_BEAT_S,
        'the old run writes its release stamp from the live beat');
      assert.equal(rock.data.despawnAt, 900 + RELEASE_HOLD_BEAT_S * 2,
        'the in-view hold is what keeps a visible rock from blinking out');

      // "Play again": the run ends and a fresh run starts at its own simTime 0.
      sim.bus.emit('run:ended', { reason: 'defeat' });
      sim.bus.emit('run:started', { kind: 'survival', arenaId: ARENA, wave: 1 });
      assert.equal(arena._nextTerrainCheck, 0, 'the terrain stamp belongs to one run');
      assert.equal(arena._nextReleaseHold, 0, 'the release stamp belongs to one run');

      state.simTime = 0;
      state.tick = 0;
      // The retry starts with the pilot exactly where the old run left them: the arena must still
      // top up (a stale top-up anchor must not skip it, the same way a stale deadline must not).
      rock.data.despawnAt = 0.2;
      let topUps = 0;
      const realTopUp = arena._topUp.bind(arena);
      arena._topUp = (...args) => { topUps += 1; return realTopUp(...args); };
      arena.update(1 / 60, state);
      assert.equal(topUps, 1, 'the loose mass tops up on the new run\'s first update');
      assert.equal(arena._nextTerrainCheck, TERRAIN_BEAT_S,
        'the new run stamps 0 + 2, not the finished run\'s deadline');
      assert.equal(arena._nextReleaseHold, RELEASE_HOLD_BEAT_S,
        'the new run stamps 0 + SWARM_RELEASE_HOLD_EVERY_S');
      assert.equal(rock.data.despawnAt, RELEASE_HOLD_BEAT_S * 2,
        'a visible rock is held into the new run instead of blinking out on camera');
    } finally {
      arena.destroy();
    }
  } finally {
    sim.dispose();
  }
});

// ── Row 25 ─────────────────────────────────────────────────────────────────────────────────────
function packHarness() {
  const state = createGameState(7);
  state.mode = 'flight';
  const bus = createBus();
  const player = { id: state.nextEntityId++, type: 'ship', alive: true,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8, mass: 400, data: {} };
  state.playerId = player.id;
  state.entities.set(player.id, player);
  state.entityList.push(player);
  const budget = makeBudgetApi(state);
  bus.on('entity:destroyed', (p) => budget.releaseEntity(p.id, p.entity));
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const entity = { ...spec, id: state.nextEntityId++, alive: true,
        pos: { ...spec.pos }, vel: { ...(spec.vel || { x: 0, z: 0 }) } };
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity) return;
      entity.alive = false;
      state.entities.delete(id);
      state.entityList = state.entityList.filter((e) => e !== entity);
      bus.emit('entity:destroyed', { id, entity });
    },
  };
  const sys = Object.create(survivalWave);
  sys.init({ state, bus, helpers });
  return { state, bus, helpers, sys, player };
}

function beginRun(h, seed, wave = 2) {
  h.state.simTime = 0;
  h.state.tick = 0;
  h.state.run = Object.assign(
    createRunState({ kind: 'survival', ruleset: 'swarm', seed }),
    { arenaId: ARENA, wave, phase: 'active' },
  );
  const plan = planWave({ seed, arenaId: ARENA, wave, ruleset: 'swarm' });
  h.bus.emit('run:wavePlanned', { wave, plan });
  h.bus.emit('run:waveStarted', { wave });
}

function spawnCaller(h, x) {
  const entity = h.helpers.spawnEntity({
    type: 'ship', pos: { x, z: 0 }, vel: { x: 0, z: 0 }, radius: 18, mass: 60,
    hull: 40, hullMax: 200, team: 2,
    data: {
      ai: { archetype: 'pirate', combatDoctrineId: 'interceptor_flyby' },
      runCohort: 'survival',
      // The wound is already past the authored threshold, so the call fires on the next update.
      reinforcements: { type: 'wasp_swarmer', count: [1, 4], hullThreshold: 0.5 },
    },
  });
  h.sys._cohort.set(entity.id, { role: 'striker', entity });
  return entity;
}

/** The pack calls the wave owner currently owes, in call order (callerId is stamped only by them). */
function owedPackCalls(sys) {
  const out = [];
  for (const item of sys._pending || []) {
    const entry = item && item.entry;
    if (!entry || entry.callerId == null) continue;
    out.push({ callerId: entry.callerId, count: entry.count, index: item.index });
  }
  return out;
}

function driveRun(h, seed) {
  beginRun(h, seed);
  spawnCaller(h, 200);
  h.sys.update();
  const first = owedPackCalls(h.sys);
  spawnCaller(h, -200);
  h.sys.update();
  return { first, both: owedPackCalls(h.sys) };
}

test('a same-seed retry calls the same Wasp packs; two calls in one run keep distinct seed indices', () => {
  const h = packHarness();
  const runOne = driveRun(h, 7);
  assert.equal(runOne.first.length, 1, 'the first caller makes exactly one pack call');
  assert.equal(runOne.both.length, 2, 'the second caller makes a second call in the same run');
  assert.notEqual(runOne.both[0].index, runOne.both[1].index,
    'two calls inside one run take distinct seed indices (the counter is not reset per wave/call)');
  assert.ok(runOne.both.every((call) => call.count >= 1 && call.count <= 4),
    'the called pack size stays inside the authored range');

  // The run ends the way the game ends it; "Play again" starts the same seed again.
  h.bus.emit('run:ended', { reason: 'defeat' });
  const runTwo = driveRun(h, 7);
  assert.equal(runTwo.both.length, 2, 'the retry makes the same two calls');
  assert.deepEqual(runTwo.both.map((call) => call.count), runOne.both.map((call) => call.count),
    'a same-seed retry brings the same number of Wasps, call for call');
  assert.deepEqual(runTwo.both.map((call) => call.index), runOne.both.map((call) => call.index),
    'the retry replays the first run\'s seed indices instead of continuing the old run\'s counter');
});
