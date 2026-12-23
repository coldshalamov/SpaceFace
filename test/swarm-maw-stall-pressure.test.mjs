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
import { validateRows } from '../scripts/content/check.mjs';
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
    // The plates each act tears off are born together.
    spawnEntityBatch(specs, settle) {
      const group = specs.map((spec) => helpers.spawnEntity(spec));
      settle(group);
      return group;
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
    fight.wave = wave;
    fight.wave = wave;
    store[fight.fightId] = fight;
    h.state.run.wave = wave;
  }
  boss.prevPos = boss.prevPos || { x: boss.pos.x, z: boss.pos.z };
  boss.prevPos.x = boss.pos.x; boss.prevPos.z = boss.pos.z; boss.prevRot = boss.rot;
  return { ...h, boss, fight };
}


function scoreRun(stallAt) {
  const fight = createCapitalBossFight({ encounterId: IRON_MAW.id, fightId: 'swarm:w5', bossId: 1, targetId: 2 });
  fight.mode = 'swarm'; fight.wave = 5;
  fight.mode = 'swarm'; fight.wave = 5;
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

test('validator: a non-integer stall threshold is refused', async () => {
  const shipped = await validateRows('boss', [IRON_MAW]);
  assert.deepEqual(shipped.filter((e) => e.severity !== 'warning'), []);
  const acts = IRON_MAW.score.acts.map((a, i) => (i === 1 ? { ...a, enter: { ...a.enter, stalledTicksAtLeast: 0.5 } } : a));
  const bad = { ...IRON_MAW, score: { ...IRON_MAW.score, acts } };
  const result = await validateRows('boss', [bad]);
  assert.ok(result.some((e) => e.severity !== 'warning'), 'a fractional stall threshold fails the score');
  assert.ok(result.some((e) => /stall threshold/.test(e.message)),
    `refused with the stall-threshold rule, got: ${result.map((e) => e.message).join('; ')}`);
});

function stepSys(h, n) {
  for (let i = 0; i < n; i++) {
    h.state.tick += 1; h.state.simTime += DT;
    survivalWave.update(DT); h.capSys.update(DT);
  }
}

// The player takes hull off the boss the way the combat kernel reports it.
function playerHit(h, amount = 1) {
  h.boss.hull -= amount;
  h.bus.emit('combat:damage', { targetId: h.boss.id, attackerId: h.state.playerId, hullDamage: amount, hullHit: true, origin: { kind: 'weapon' } });
}

test('system: the Swarm Maw counts stall ticks, a player hit resets them, and act II waits', () => {
  const h = openMawOnWave(SPEC_WAVE);
  stepSys(h, 300);
  assert.equal(h.fight.started, true);
  const counted = h.fight.mawStallTicks;
  assert.ok(counted >= 290, `a constant hull counts every live tick (got ${counted})`);
  h.boss.hull -= 1; // hull lost to nothing the player did: the clock keeps counting
  stepSys(h, 1);
  assert.equal(h.fight.mawStallTicks, counted + 1, 'hull loss without the player does not reset the clock');
  playerHit(h);
  stepSys(h, 1);
  assert.equal(h.fight.mawStallTicks, 0, 'hull the player took resets the clock');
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
  h.fight.mode = 'adventure';
  h.fight.mode = 'adventure';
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

// ---- W2-MAW-CREDIT: the Maw only loses hull to what the player did ----
import { readIronMawMouth } from '../src/combat/capitalBossGeometry.js';
import { stampAssistChain } from '../src/combat/impulseKernel.js';
import { collisionConsequences, mawCollisionDamageAllowed } from '../src/systems/collisionConsequences.js';

function rockInOpenMouth(h, speed) {
  const mouth = readIronMawMouth(h.state);
  assert.ok(mouth, 'the jaw is open');
  const step = speed * DT;
  const body = h.ctx.helpers.spawnEntity({
    type: 'asteroid', team: 1, mass: 20, radius: 8, occupantGeneration: 1,
    pos: { x: mouth.x - mouth.forwardX * step, z: mouth.z - mouth.forwardZ * step },
    vel: { x: -mouth.forwardX * speed, z: -mouth.forwardZ * speed }, data: {},
  });
  body.prevPos = { x: mouth.x, z: mouth.z };
  return body;
}
const bitesOpen = IRON_MAW.swarmMouth.bites.slugOrSlag.open;

test('credit: a drift body in the open jaw is eaten with zero hull loss and no damage call', () => {
  const h = openMawOnWave(SPEC_WAVE);
  h.fight.mawStunUntil = h.fight.clock + 400;
  const hull = h.boss.hull;
  const rock = rockInOpenMouth(h, 200);
  h.capSys.scanSwarmMawIntake(DT);
  assert.equal(rock.alive, false, 'the jaw still eats drift');
  assert.equal(h.helpers.routed.length, 0, 'no damage is routed for drift');
  assert.equal(h.boss.hull, hull);
  const meal = h.emitted.filter((e) => e.event === 'capitalBoss:mawSwallowed').at(-1)?.payload;
  assert.equal(meal?.credit, 'none');
  assert.equal(meal?.damage, 0);
});

test('credit: a body on the Line pays the full open bite; a shot-knocked body pays 0.35', () => {
  const h = openMawOnWave(SPEC_WAVE);
  h.fight.mawStunUntil = h.fight.clock + 400;
  const line = rockInOpenMouth(h, 200);
  h.state.player = h.state.player || {};
  h.state.player.tether = { active: true, targetId: line.id, attachmentId: 'credit-line' };
  h.capSys.scanSwarmMawIntake(DT);
  assert.equal(line.alive, false);
  assert.ok(Math.abs(h.helpers.routed.at(-1).packet.channels.kinetic - h.boss.hullMax * bitesOpen) < 1e-9);
  h.state.player.tether = null;
  const shot = rockInOpenMouth(h, 200);
  stampAssistChain(shot, { rootActorId: h.state.playerId, rootVerb: 'weapon_hit',
    startedAt: h.state.simTime, startedTick: h.state.tick, hops: 0 });
  h.capSys.scanSwarmMawIntake(DT);
  assert.equal(shot.alive, false);
  assert.ok(Math.abs(h.helpers.routed.at(-1).packet.channels.kinetic - h.boss.hullMax * bitesOpen * 0.35) < 1e-9);
});

test('credit: one player hit at 9.5 s then 90 s idle: acts arrive at hit + 1800 and hit + 4500', () => {
  const h = openMawOnWave(SPEC_WAVE);
  stepSys(h, 570);
  playerHit(h);
  const hullAfterHit = h.boss.hull;
  stepSys(h, 1); // the step that consumes the hit resets the clock
  const hitTick = h.state.tick;
  let act2 = null, act3 = null;
  for (let i = 0; i < 5400 && act3 == null; i++) {
    stepSys(h, 1);
    // drift keeps feeding the jaw all along: it must change nothing
    if (i % 60 === 0) { h.fight.mawStunUntil = h.fight.clock + 400; rockInOpenMouth(h, 200); h.capSys.scanSwarmMawIntake(DT); }
    assert.equal(h.boss.hull, hullAfterHit, 'the Maw never loses hull after the hit');
    if (act2 == null && h.fight.actIndex >= 1) act2 = h.state.tick - hitTick;
    if (act3 == null && h.fight.actIndex >= 2) act3 = h.state.tick - hitTick;
  }
  assert.ok(Math.abs(act2 - 1800) <= 1, `act II at hit + 1800 (got ${act2})`);
  assert.ok(Math.abs(act3 - 4500) <= 1, `act III at hit + 4500 (got ${act3})`);
});

test('credit: room-caused collision damage is refused on the Maw, player-caused collision damage is not', () => {
  const h = openMawOnWave(SPEC_WAVE);
  stepSys(h, 5);
  const drift = h.ctx.helpers.spawnEntity({ type: 'wreck', team: 1, mass: 40, radius: 10, pos: { x: 5, z: 0 }, data: {} });
  const roomHit = { provenance: { actorId: drift.id, tag: 'direct_contact' } };
  assert.equal(mawCollisionDamageAllowed(h.state, h.boss, drift, roomHit), false,
    'the room grinding a loose hull into the Maw never takes boss hull');
  stampAssistChain(drift, { rootActorId: h.state.playerId, rootVerb: 'tether_throw', startedAt: h.state.simTime, startedTick: h.state.tick, hops: 0 });
  assert.equal(mawCollisionDamageAllowed(h.state, h.boss, drift, roomHit), true,
    'the same hull remains damage-worthy when the player put it there');

  const roomDrift = h.ctx.helpers.spawnEntity({ type: 'wreck', team: 1, mass: 40, radius: 10, pos: { x: 8, z: 0 }, data: {} });
  const routed = [];
  const kernel = { routeDamage(request) { routed.push(request); return { hullDamage: request.packet?.channels?.kinetic || 0 }; } };
  collisionConsequences.init({ state: h.state, bus: h.bus, helpers: h.helpers, registry: { get: () => ({ kernel }) } });
  const impact = { aId: roomDrift.id, bId: h.boss.id, pos: { x: 0, z: 0 }, normal: { x: 1, z: 0 }, preSolveClosingSpeed: 150 };
  const roomCause = { actorId: roomDrift.id, tag: 'direct_contact', appliedTick: h.state.tick };
  // A blow this hull feels, whatever it weighs: a speed change of 12, over the 8 that begins to hurt.
  const blow = 12 * h.boss.mass;
  collisionConsequences._resolveTarget(h.boss, roomDrift, impact, blow, h.state.tick, roomCause, false);
  assert.equal(routed.length, 0, 'the room-caused slam never reaches the combat kernel');
  stampAssistChain(roomDrift, { rootActorId: h.state.playerId, rootVerb: 'tether_throw', startedAt: h.state.simTime, startedTick: h.state.tick, hops: 0 });
  collisionConsequences._resolveTarget(h.boss, roomDrift, impact, blow, h.state.tick, roomCause, false);
  assert.equal(routed.length, 1, 'the same slam routes when the player put the hull there');
  collisionConsequences.destroy();
});

test('clock: hull damage by a player-owned actor resets the pressure clock', () => {
  const h = openMawOnWave(SPEC_WAVE);
  stepSys(h, 60);
  assert.ok(h.fight.mawStallTicks > 0);
  const owned = h.ctx.helpers.spawnEntity({ type: 'drone', team: 0, ownerId: h.state.playerId, pos: { x: 0, z: 0 }, data: {} });
  h.boss.hull -= 1;
  h.bus.emit('combat:damage', { targetId: h.boss.id, attackerId: owned.id, hullDamage: 1, hullHit: true, origin: { kind: 'weapon' } });
  stepSys(h, 1);
  assert.equal(h.fight.mawStallTicks, 0);
});

test('credit: a player hit at tick T makes act II wait until T + 1800', () => {
  const h = openMawOnWave(SPEC_WAVE);
  stepSys(h, 1500);
  assert.equal(h.fight.actIndex, 0);
  playerHit(h);
  stepSys(h, 1);
  const t = h.state.tick;
  stepSys(h, 1790);
  assert.equal(h.fight.actIndex, 0, 'the hit pushed act II back');
  stepSys(h, 20);
  assert.ok(h.fight.actIndex >= 1);
  assert.ok(h.state.tick - t <= 1815);
});
