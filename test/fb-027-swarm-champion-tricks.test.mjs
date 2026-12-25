// FB-027 — a compositional champion telegraphs a NAMED hunter trick, not a stat bump.
//
// Each rotation row that is a composition (packages) assigns one of the shipped hunter tricks;
// each champion body is stamped as a bounty hunter of the crucible's own contract, so the
// telegraph → counter-window → activation → cooldown lifecycle is the exact path a bounty mark
// runs. Capital rows carry no trick — the score's beats already telegraph their own openings.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { bountyHunt } from '../src/systems/bountyHunt.js';
import { hunterTrickById } from '../src/data/hunterTricks.js';
import { SWARM_BOSS_ROTATION, SWARM_RULESET, swarmBossFor } from '../src/data/swarmMode.js';
import { SWARM_BOSS_TRICKS } from '../src/data/swarmBossTricks.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';

const DT = 1 / 60;
const SEED = 4242;
const ARENA = 'helios_core';

function boot(wave) {
  const state = createGameState(SEED);
  state.mode = 'flight';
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
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = {
    spawnBudget: budget,
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = {
        ...spec, id, alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
      };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
  };
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship', team: 0 };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));
  state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  state.run.arenaId = ARENA;
  state.run.phase = 'active';
  state.run.wave = wave;

  const ctx = { state, bus, helpers };
  survivalWave.init(ctx);
  const hunt = Object.create(bountyHunt);
  hunt.init({ state, bus, helpers });
  return { state, bus, emitted, spawned, hunt };
}

function step(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.tick += 1;
    h.state.simTime += DT;
    survivalWave.update(DT);
    h.hunt.update(DT, h.state);
  }
}

function startWave(h, wave) {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
  assert.ok(!plan.error, `wave ${wave} plans`);
  h.bus.emit('run:wavePlanned', { wave, plan });
  h.bus.emit('run:waveStarted', { wave });
  step(h, 2);
}

function champions(h) {
  return h.spawned.filter((e) => e.data && e.data.bountyHunt && e.data.bountyHunt.role === 'hunter');
}
function named(h, event) {
  return h.emitted.filter((e) => e.event === event);
}

test('every compositional rotation row names a shipped trick; capital rows and the two physical tricks name none', () => {
  // SWARM-BOSSES-1 rewrote the two late compositional champions: the Corsair Wing's trick is
  // the formation itself and the Anvil is now a capital score. Both carry no hunter trick —
  // a missile-only jam is exactly the stand-in the packet replaced.
  const tricked = {
    quiet_choir: 'sensor-ghost',
  };
  for (const boss of SWARM_BOSS_ROTATION) {
    if (boss.scoreId) {
      assert.equal(boss.trickId, undefined,
        `${boss.id} is a capital score — its beats are the telegraphs, a hunter verb would lie`);
      continue;
    }
    if (boss.id === 'corsair_wing') {
      assert.equal(boss.trickId, undefined, 'the wing is the trick; no hunter stamp');
      continue;
    }
    assert.equal(boss.trickId, tricked[boss.id], `${boss.id} carries its authored trick`);
    assert.ok(hunterTrickById(boss.trickId), `${boss.trickId} is a real trick id`);
  }
  // The plan carries the row's trick id on a compositional boss wave (60 is quiet_choir past
  // the win's decade cadence).
  const choir = planWave({ seed: SEED, arenaId: ARENA, wave: 60, ruleset: SWARM_RULESET });
  assert.equal(choir.swarm.bossTrickId, 'sensor-ghost', 'wave 60');
  // Endless twists (341f9e9e1f "boss every fifth past round 30", 15ac70e8a2 one ordinal
  // walk): 35/45/55 are boss waves now, walking the roster in order — all capital rows
  // here, so no hunter trick rides them.
  const deepBosses = { 35: 'iron_maw', 45: 'forge_regent', 55: 'the_anvil' };
  for (const [wave, bossId] of Object.entries(deepBosses)) {
    const plan = planWave({ seed: SEED, arenaId: ARENA, wave: Number(wave), ruleset: SWARM_RULESET });
    assert.equal(plan.swarm.boss, true, `wave ${wave} fields its endless champion`);
    assert.equal(plan.swarm.bossId, bossId, `wave ${wave} walks the roster in order`);
    assert.equal(plan.swarm.bossTrickId, null, `wave ${wave} fields no champion trick`);
  }
  const ordinary = planWave({ seed: SEED, arenaId: ARENA, wave: 36, ruleset: SWARM_RULESET });
  assert.equal(ordinary.swarm.boss, false, 'wave 36 is an ordinary deep round');
  assert.equal(ordinary.swarm.bossTrickId, null, 'wave 36 fields no champion trick');
  // RC-02 — wave 5 is a capital row now: it fields the authored Iron Maw score, no trick.
  const w10 = planWave({ seed: SEED, arenaId: ARENA, wave: 5, ruleset: SWARM_RULESET });
  assert.equal(w10.swarm.bossTrickId, null, 'a capital row never carries a hunter trick');
  assert.equal(w10.swarm.bossScoreId, 'capital_boss_hulk');
});

test('a corsair wing lands five ordinary cohort raiders, one squad, no hunter stamp', () => {
  const h = boot(10);
  startWave(h, 10);
  const hunters = champions(h);
  assert.equal(hunters.length, 0, 'the wing is not a hunter contract any more');
  const wing = h.spawned.filter((e) => e.data && e.data.runCohort === SURVIVAL_COHORT_TAG
    && e.data.lootTableId === 'corsair_raider' && e.data.boss?.kind === 'swarm');
  assert.equal(wing.length, 5, 'five raider aces, five champion bodies');
  for (const e of wing) {
    assert.equal(e.data.bountyHunt, undefined, 'no missile-only trick on the formation hull');
    assert.equal(e.data.contractTargetId, undefined, 'no crucible hunter contract');
  }
  const trick = SWARM_BOSS_TRICKS.corsair_wing;
  assert.ok(trick, 'the wing owns the formation trick row');
});

test('a capital champion never enters the hunter path — its score owns the telegraphs', () => {
  const h = boot(15);
  startWave(h, 15);
  const boss = h.spawned.find((e) => e.data && e.data.missionTag === 'capital_boss');
  assert.ok(boss, 'the Foreman landed');
  assert.equal(boss.data.bountyHunt, undefined, 'no hunter stamp on a score-owned hull');
  step(h, 8);
  const tells = named(h, 'bountyHunt:trickTelegraph').filter((p) => p.payload.entityId === boss.id);
  assert.equal(tells.length, 0, 'the score telegraphs; the hunter path stays out of its way');
});

test('the swarm stamp is the wave row, not the hull — a non-boss corsair raider stays ordinary', () => {
  // corsair_raider exists only as the wave-35 champion; fielding the row's trick is decided by
  // the PLAN's champion flag, never by the enemy id — the same hull on a contract stays clean.
  const h = boot(35);
  const before = champions(h).length;
  h.bus.emit('run:wavePlanned', {
    wave: 41,
    plan: planWave({ seed: SEED, arenaId: ARENA, wave: 41, ruleset: SWARM_RULESET }),
  });
  h.bus.emit('run:waveStarted', { wave: 41 });
  step(h, 3);
  assert.equal(champions(h).length, before, 'a non-champion wave adds no hunters');
  assert.equal(swarmBossFor(41), null, 'wave 41 fields no champion at all');
});
