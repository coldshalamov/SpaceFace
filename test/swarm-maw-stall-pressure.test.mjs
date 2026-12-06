// W2-MAW-STALL — the Swarm Iron Maw keeps one stall clock (fight ticks since its hull last dropped)
// and the authored acts II and III also enter on it, so an idle pilot is pressed. Adventure is untouched.
// The boss, its fight record and its mouth come from the real wave-5 spawn path (the same
// seed-4242 harness rc-02 uses); only the wave number and the fight key are moved afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createCapitalBossFight, restoreCapitalBossFight, stepCapitalBossFight } from '../src/combat/capitalBossScore.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { IRON_MAW } from '../src/data/encounters/capital-boss/iron-maw.js';
import { validateCapitalBossEncounter } from '../src/data/encounters/capital-boss/validate.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';

const DT = 1 / 60;
const SEED = 4242;
const ARENA = 'helios_core';
const SPEC_WAVE = 5;

function boot() {
  const state = createGameState(SEED);
  const raw = createBus();
  const emitted = [];
  const bus = {
    on: raw.on.bind(raw), off: raw.off.bind(raw), once: raw.once.bind(raw),
    emit(event, payload) { emitted.push({ event, payload }); raw.emit(event, payload); },
  };
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = {
    spawnBudget: budget,
    routeCombatDamage(request) { helpers.routed.push(request); return { hullDamage: request.packet.channels.kinetic }; },
    routed: [],
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (!entity || entity.alive === false) return false;
      entity.alive = false;
      state.entities.delete(id);
      return true;
    },
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 } };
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
  state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  Object.assign(state.run, { arenaId: ARENA, phase: 'active', wave: SPEC_WAVE });
  const ctx = { state, bus, helpers };
  survivalWave.init(ctx);
  const capSys = createProductionCapitalBossEncounters();
  capSys.init(ctx);
  return { state, bus, emitted, spawned, capSys, ctx, helpers };
}

function openMawOnWave(wave) {
  const h = boot();
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave: SPEC_WAVE, ruleset: SWARM_RULESET });
  h.bus.emit('run:wavePlanned', { wave: SPEC_WAVE, plan });
  h.bus.emit('run:waveStarted', { wave: SPEC_WAVE });
  for (let i = 0; i < 2; i++) {
    h.state.tick += 1; h.state.simTime += DT;
    survivalWave.update(DT); h.capSys.update(DT);
  }
  const boss = h.spawned.find((e) => e.data?.runCohort === SURVIVAL_COHORT_TAG && e.data.missionTag === 'capital_boss');
  assert.ok(boss, 'the real spawn path fields the Maw hull');
  const store = h.state.capitalBossEncounters.fights;
  const fight = store[`swarm:w${SPEC_WAVE}`];
  assert.ok(fight && fight.encounterId === IRON_MAW.id, 'the real spawn path opens the Maw fight');
  if (wave !== SPEC_WAVE) {
    // The rotation fields the Maw again later: the same fight under another round's key.
    delete store[fight.fightId];
    fight.fightId = `swarm:w${wave}`;
    store[fight.fightId] = fight;
    h.state.run.wave = wave;
  }
  boss.prevPos = boss.prevPos || { x: boss.pos.x, z: boss.pos.z };
  boss.prevPos.x = boss.pos.x; boss.prevPos.z = boss.pos.z; boss.prevRot = boss.rot;
  return { ...h, boss, fight };
}


function scoreRun(stallAt) {
  const fight = createCapitalBossFight({ encounterId: IRON_MAW.id, fightId: 'swarm:w5', bossId: 1, targetId: 2 });
  const boss = { id: 1, alive: true, hull: 1000, hullMax: 1000, pos: { x: 0, z: 0 }, rot: 0 };
  const target = { id: 2, alive: true, hull: 100, hullMax: 100, pos: { x: 300, z: 0 } };
  const events = [];
  let tick = 0;
  return {
    fight,
    run(n, stall) {
      for (let i = 0; i < n; i++) {
        events.push(...stepCapitalBossFight(fight, { tick, simTime: tick / 60, boss, target, active: true,
          stallTicks: typeof stall === 'function' ? stall(tick) : stall }));
        tick++;
      }
      return events;
    },
    events,
  };
}

test('score: act II enters at 1800 stalled ticks and requests the wing, act III at 4500', () => {
  const s = scoreRun();
  s.run(600, 1799);
  assert.equal(s.fight.actIndex, 0, 'under 1800 the Maw stays in act I');
  assert.equal(s.events.some((e) => e.type === 'wingRequested'), false);
  s.run(2, 1800);
  assert.equal(s.fight.actIndex, 1);
  assert.ok(s.events.some((e) => e.type === 'wingRequested' && e.wing.id === 'maw_screen'));
  s.run(2, 4499);
  assert.equal(s.fight.actIndex, 1);
  s.run(2, 4500);
  assert.equal(s.fight.actIndex, 2);
});

test('score: with no stall reading (Adventure) a full-hull Maw never advances', () => {
  const s = scoreRun();
  s.run(20000, undefined);
  assert.equal(s.fight.actIndex, 0);
  assert.equal(s.events.some((e) => e.type === 'wingRequested'), false);
});

test('validator: a non-integer stall threshold is refused', () => {
  assert.equal(validateCapitalBossEncounter(IRON_MAW).ok, true);
  const acts = IRON_MAW.score.acts.map((a, i) => (i === 1 ? { ...a, enter: { ...a.enter, stalledTicksAtLeast: 0.5 } } : a));
  const bad = { ...IRON_MAW, score: { ...IRON_MAW.score, acts } };
  const result = validateCapitalBossEncounter(bad);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((e) => /stall threshold/.test(e)));
});

function stepSys(h, n) {
  for (let i = 0; i < n; i++) {
    h.state.tick += 1; h.state.simTime += DT;
    survivalWave.update(DT); h.capSys.update(DT);
  }
}

test('system: the Swarm Maw counts stall ticks, a hull drop resets them, and act II waits', () => {
  const h = openMawOnWave(SPEC_WAVE);
  stepSys(h, 300);
  assert.equal(h.fight.started, true);
  const counted = h.fight.mawStallTicks;
  assert.ok(counted >= 290, `a constant hull counts every live tick (got ${counted})`);
  h.boss.hull -= 1;
  stepSys(h, 1);
  assert.equal(h.fight.mawStallTicks, 0, 'any hull loss resets the clock');
  stepSys(h, 10);
  assert.equal(h.fight.mawStallTicks, 10);
  assert.equal(h.fight.actIndex, 0);
  // Idle on: act II arrives by the 30 s mark.
  stepSys(h, 1800);
  assert.ok(h.fight.actIndex >= 1, 'an idle pilot reaches act II');
});

test('system: an unstarted or suspended record does not count', () => {
  const h = openMawOnWave(SPEC_WAVE);
  stepSys(h, 5);
  h.fight.mawStallTicks = 0;
  h.fight.started = false;
  h.capSys._stepMawStall(h.fight, h.state);
  assert.equal(h.fight.mawStallTicks, 0);
  h.fight.started = true; h.fight.suspended = true;
  h.capSys._stepMawStall(h.fight, h.state);
  assert.equal(h.fight.mawStallTicks, 0);
  h.fight.suspended = false;
  h.capSys._stepMawStall(h.fight, h.state);
  assert.equal(h.fight.mawStallTicks, 1);
});

test('system: an Adventure-keyed Maw fight never counts', () => {
  const h = openMawOnWave(SPEC_WAVE);
  const store = h.state.capitalBossEncounters.fights;
  delete store[h.fight.fightId];
  h.fight.fightId = 'contract:maw';
  store[h.fight.fightId] = h.fight;
  h.fight.mawStallTicks = undefined;
  stepSys(h, 120);
  assert.ok(!h.fight.mawStallTicks, 'only the Swarm Maw keeps the clock');
});

test('save: the stall clock survives a save/restore round trip', () => {
  const h = openMawOnWave(SPEC_WAVE);
  stepSys(h, 120);
  const saved = JSON.parse(JSON.stringify(h.fight));
  assert.ok(saved.mawStallTicks > 0);
  assert.equal(restoreCapitalBossFight(saved).mawStallTicks, saved.mawStallTicks);
});
