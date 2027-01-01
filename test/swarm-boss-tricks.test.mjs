// SWARM-BOSSES-1 — one deterministic sim test per authored trick.
//
// Each test drives the real wave owner and the real capital score system through the ordinary
// `run:wavePlanned` / `run:waveStarted` seams. The trick system is the only new production
// piece; every assertion reads the state the player's fight would run on (entity stamps, the
// fight record, sim-ticked windows) or a named receipt the system emits.
//
//   round 10 Corsair Wing      formation holds at 60 WU; a tie breaks every member inside 2 s;
//                              a downed raider leaves heavy throwable chunks.
//   round 15 Mirrorjaw Foreman a gun hit is copied (packet built from its authored damage);
//                              a rock hit never is; collision damage is 3x.
//   round 20 The Yardmaster    the scripted lane reversals turn the crane; a container at
//                              speed staggers it for exactly 3 s and opens the core.
//   round 25 The Anvil         8 % gun response; a 40 t rock at 300 WU/s pays >= 8 % hull.
//   round 30 The Forge Regent  stages at 66 % / 33 %; stage one drags bodies in; the crack
//                              opens the weak spot for 4 s.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { capitalOrderKey } from '../src/ai/capitalBossOrders.js';
import { combat } from '../src/systems/combat.js';
import { stampPlayerThrow } from '../src/systems/collisionConsequences.js';
import { makeBudgetApi, spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { swarmCourseTwists } from '../src/systems/swarmCourseTwists.js';
import {
  activeSwarmBossBody,
  activeSwarmBossTrick,
  swarmBossTricks,
} from '../src/systems/swarmBossTricks.js';
import {
  SWARM_BOSS_TRICKS,
  ANVIL_GUN_DAMAGE_MULT,
  CORSAIR_WING_BREAK_TICKS,
  CORSAIR_WING_SPACING_WU,
  MIRRORJAW_COLLISION_MULT,
  REGENT_CRACK_TICKS,
  REGENT_STAGE2_HULL,
  REGENT_STAGE3_HULL,
  YARDMASTER_STAGGER_TICKS,
  anvilThrownDamage,
  corsairFormationSlots,
  nearestSlotSpacing,
  regentDragImpulse,
  regentStageFor,
  weaponBurst,
  yardmasterStaggerTicks,
} from '../src/data/swarmBossTricks.js';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import { SWARM_RULESET, swarmBossFor } from '../src/data/swarmMode.js';
import { SWARM_YARDMASTER_REVERSALS } from '../src/data/swarmTwists.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';

const DT = 1 / 60;
const SEED = 4242;
const ARENA = 'helios_core';

function createBoot(wave, { twists = false } = {}) {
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
  const routed = [];
  const helpers = {
    spawnBudget: budget,
    routeCombatDamage(request) {
      routed.push(request);
      const channels = (request && request.packet && request.packet.channels) || {};
      const totalApplied = Object.values(channels).reduce((sum, value) => sum + (Number(value) || 0), 0);
      return { ok: true, totalApplied };
    },
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = {
        ...spec,
        id,
        alive: true,
        pos: spec.pos ? { x: spec.pos.x, z: spec.pos.z } : { x: 0, z: 0 },
      };
      state.entities.set(id, entity);
      state.entityList.push(entity);
      spawned.push(entity);
      return entity;
    },
    spawnEntityBatch(specs, settle) {
      const group = specs.map((spec) => this.spawnEntity(spec));
      settle(group);
      return group;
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
  const cap = createProductionCapitalBossEncounters();
  cap.init(ctx);
  const tricks = Object.create(swarmBossTricks);
  tricks.init(ctx);
  const twist = twists ? Object.create(swarmCourseTwists) : null;
  if (twist) twist.init(ctx);
  return { state, bus, emitted, spawned, routed, ctx, player, cap, tricks, twist };
}

function step(h, n = 1) {
  for (let i = 0; i < n; i += 1) {
    h.state.tick += 1;
    h.state.simTime += DT;
    survivalWave.update(DT, h.state);
    h.cap.update(DT, h.state);
    h.tricks.update(DT, h.state);
    if (h.twist) h.twist.update(DT, h.state);
  }
}

function startWave(h, wave) {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
  assert.ok(!plan.error, `wave ${wave} plans`);
  h.bus.emit('run:wavePlanned', { wave, plan });
  h.bus.emit('run:waveStarted', { wave });
  step(h, 2);
}

function cohort(h) {
  return h.spawned.filter((entity) => entity.data && entity.data.runCohort === SURVIVAL_COHORT_TAG);
}
function capitalBody(h) {
  return cohort(h).find((entity) => entity.data.missionTag === 'capital_boss');
}
function named(h, event) {
  return h.emitted.filter((entry) => entry.event === event);
}
function fightOf(h, wave) {
  return h.state.capitalBossEncounters.fights[`swarm:w${wave}`];
}

// ---------------------------------------------------------------------------------------------
// round 10 · Corsair Wing
// ---------------------------------------------------------------------------------------------

test('Corsair Wing: one squad, 60 WU slots, and every member leaves formation inside 2 s of a tie', () => {
  const slots = corsairFormationSlots(5);
  assert.equal(slots.length, 5);
  assert.ok(nearestSlotSpacing(slots) <= CORSAIR_WING_SPACING_WU + 1e-9,
    `the five slots sit one 60 WU spacing apart (got ${nearestSlotSpacing(slots)})`);

  const h = createBoot(10);
  startWave(h, 10);
  const wing = cohort(h).filter((entity) => entity.data.lootTableId === 'corsair_raider');
  assert.equal(wing.length, 5, 'five raider aces land');
  for (const entity of wing) {
    assert.equal(entity.data.swarmBossWing, 'corsair_wing', 'the wing stamp is the boss row');
    assert.equal(entity.data.ai.squadId, 'swarm:boss:corsair_wing', 'one squad id — one mind');
    assert.equal(entity.data.ai.formationSpacing, 60, 'the authored hold spacing');
    assert.equal(entity.data.ai.focusTargetId, h.state.playerId, 'one shared aim');
    assert.equal(entity.data.swarmBossWingBroken, false);
  }

  // Two members tied together through the attachment authority tears the formation.
  const before = h.state.tick;
  h.state.combat = h.state.combat || {};
  h.state.combat.attachments = h.state.combat.attachments || { byId: {} };
  h.state.combat.attachments.byId.tie1 = {
    state: 'active', ownerId: wing[0].id, targetId: wing[1].id,
  };
  h.bus.emit('tether:latched', { targetId: wing[0].id });
  step(h, 1);
  const broken = named(h, 'swarmBoss:formationBroken');
  assert.equal(broken.length, 1, 'the tie breaks the wing exactly once');
  assert.equal(broken[0].payload.reason, 'tied');
  assert.equal(broken[0].payload.memberIds.length, 5, 'every member is out of the formation');
  assert.ok(h.state.tick - before <= 120, 'the whole wing breaks inside the authored 2 s');
  for (const entity of wing) {
    assert.equal(entity.data.swarmBossWingBroken, true);
    assert.notEqual(entity.data.ai.squadId, 'swarm:boss:corsair_wing',
      'a broken member flies its own pursuit');
  }

  // The break holds for its authored window, then the wing re-forms on the sim clock.
  step(h, CORSAIR_WING_BREAK_TICKS - 2);
  assert.equal(named(h, 'swarmBoss:formationReformed').length, 0, 'no early re-form');
  delete h.state.combat.attachments.byId.tie1; // the pilot lets the two go
  step(h, 4);
  assert.equal(named(h, 'swarmBoss:formationReformed').length, 1);
  for (const entity of wing) {
    assert.equal(entity.data.ai.squadId, 'swarm:boss:corsair_wing');
    assert.equal(entity.data.swarmBossWingBroken, false);
  }
});

test('Corsair Wing: heavy wreckage keeps the original throw credit without restarting its clock', () => {
  const h = createBoot(10);
  startWave(h, 10);
  const wing = cohort(h).filter((entity) => entity.data.lootTableId === 'corsair_raider');
  const victim = wing[0];
  stampPlayerThrow(h.state, victim);
  step(h, 3);
  const before = h.spawned.length;
  victim.alive = false;
  h.bus.emit('entity:killed', { id: victim.id });
  step(h, 1);
  const chunks = h.spawned.slice(before).filter((entity) => entity.data && entity.data.swarmBossChunk);
  assert.equal(chunks.length, 2, 'a raider breaks into heavy chunks, not a puff');
  for (const chunk of chunks) {
    assert.equal(chunk.type, 'wreck');
    assert.equal(chunk.data.tetherable, true);
    assert.equal(chunk.data.masslineTetherable, true);
    assert.equal(chunk.data.physicalRole, 'throw_mass');
    assert.ok(chunk.mass >= 90 && chunk.mass <= 140, 'hand-sized throw mass');
    assert.equal(chunk.data.lastThrowerId, h.player.id);
    assert.equal(chunk.data.thrownByPlayerUntil, victim.data.thrownByPlayerUntil);
    assert.equal(chunk.carry.expiresTick, victim.carry.expiresTick);
    assert.notEqual(chunk.carry, victim.carry, 'each piece spends its own carry');
  }
  assert.equal(named(h, 'swarmBoss:chunks').length, 1);
});

// ---------------------------------------------------------------------------------------------
// round 15 · Mirrorjaw Foreman
// ---------------------------------------------------------------------------------------------

test('Mirrorjaw warns once when a gun reaches the hull, even after a shield or armor hit', () => {
  const h = createBoot(15);
  startWave(h, 15);
  step(h, 260);
  const boss = capitalBody(h), fight = fightOf(h, 15);
  const pulse = 'wpn_pulse_laser_s';
  const hit = (weaponId, damage) => h.bus.emit('combat:damage', {
    targetId: boss.id, attackerId: h.state.playerId, weaponId,
    origin: { kind: 'weapon', id: weaponId, weaponId }, hullDamage: 0, ...damage,
  });
  hit(pulse, { shieldDamage: 4 });
  hit(pulse, { armorDamage: 3 });
  hit('unknown_gun', { hullDamage: 2 });
  assert.equal(fight.mirrorEcho, undefined);
  assert.equal(named(h, 'swarmBoss:mirrorCopied').length, 0);
  hit(pulse, { hullDamage: 1 });
  hit(pulse, { hullDamage: 1 });
  assert.equal(fight.mirrorEcho.weaponId, pulse);
  assert.deepEqual(named(h, 'swarmBoss:mirrorCopied').map(e => e.payload.weaponId), [pulse]);
});

test('Mirrorjaw Foreman: copies the last gun that hit it, never a rock, and the next echo is that gun', () => {
  const h = createBoot(15);
  startWave(h, 15);
  const boss = capitalBody(h);
  assert.ok(boss, 'the Foreman hull lands');
  step(h, 260); // intro (180) + transition (150) leaves the score running
  const fight = fightOf(h, 15);
  assert.ok(fight && fight.started, 'the score is live');
  assert.equal(h.tricks._boss?.id, boss.id, 'the trick stamped the same hull');
  assert.equal(boss.data.swarmBossTrick, 'mirrorjaw_foreman');
  assert.equal(boss.data.collisionDamageMult, MIRRORJAW_COLLISION_MULT);

  // A rock first: a collision is not a gun, so nothing is copied.
  h.bus.emit('combat:damage', {
    targetId: boss.id, attackerId: h.state.playerId,
    origin: { kind: 'collision', id: 'craft' }, weaponId: null,
  });
  assert.equal(fight.mirrorEcho, undefined, 'a thrown body is never copied');

  // A pulse hit: the fight record now carries that gun's own burst packet. The real producer
  // (combat/damage.js) always carries hullDamage; only a hit that reached the hull is copied.
  h.bus.emit('combat:damage', {
    targetId: boss.id, attackerId: h.state.playerId,
    origin: { kind: 'weapon', id: 'wpn_pulse_laser_s', weaponId: 'wpn_pulse_laser_s' },
    weaponId: 'wpn_pulse_laser_s', hullDamage: 1,
  });
  assert.equal(fight.mirrorEcho?.weaponId, 'wpn_pulse_laser_s');
  const burst = weaponBurst('wpn_pulse_laser_s', 1);
  assert.ok(burst && burst.damage > 0);
  assert.ok(fight.mirrorEcho.packet.channels.thermal > 0, 'pulse is thermal-led, copied as such');
  assert.ok(fight.mirrorEcho.packet.channels.ion > 0, 'the energy split rides with it');
  assert.equal(named(h, 'swarmBoss:mirrorCopied').at(-1)?.payload.weaponId, 'wpn_pulse_laser_s');

  // Sit in the echo's line and let the authored beat fire. The score's own packet is the
  // copy, so the capital damage command carries the pulse channels.
  Object.assign(h.player.pos, { x: boss.pos.x + 120, z: boss.pos.z });
  let echoed = null;
  for (let i = 0; i < 1800 && !echoed; i += 1) {
    step(h, 1);
    echoed = named(h, 'capitalBoss:damage').find((entry) =>
      entry.payload.origin?.kind === 'capital_score'
      && (entry.payload.packet?.channels?.thermal || 0) > 0
      && (entry.payload.packet?.channels?.ion || 0) > 0);
  }
  assert.ok(echoed, 'the mirror echo fires the copied pulse channels back');
  const scoreBeat = requireCapitalBossEncounter('capital_boss_foreman').score.beats
    .find((beat) => beat.id === 'mirror_echo');
  assert.equal(scoreBeat.packetSource, 'mirror', 'the beat names the copy seam');
});

test('Mirrorjaw Foreman: a thrown body lands three times a collision', () => {
  const sim = createSimulation({ seed: SEED, systems: [spawnBudget, combat] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    const player = sim.spawn({
      type: 'ship', team: 0, pos: { x: -400, z: 0 }, hull: 200, hullMax: 200, radius: 10,
    });
    state.playerId = player.id;
    const target = sim.spawn({
      type: 'ship', team: 2, pos: { x: 200, z: 0 }, hull: 100000, hullMax: 100000,
      shield: 0, armor: 0, radius: 20, mass: 420, data: {},
    });
    const packet = () => scalarHitToDamagePacket({ damage: 100, damageType: 'kinetic' });
    const plain = sim.helpers.routeCombatDamage({
      attackerId: player.id, targetId: target.id, packet: packet(),
      origin: { kind: 'collision', id: 'craft' },
    });
    target.data.collisionDamageMult = MIRRORJAW_COLLISION_MULT;
    const mirrored = sim.helpers.routeCombatDamage({
      attackerId: player.id, targetId: target.id, packet: packet(),
      origin: { kind: 'collision', id: 'craft' },
    });
    assert.ok(plain.totalApplied > 0);
    assert.ok(Math.abs(mirrored.totalApplied - plain.totalApplied * MIRRORJAW_COLLISION_MULT) <= 1e-6,
      `collision ${plain.totalApplied} x ${MIRRORJAW_COLLISION_MULT} = ${mirrored.totalApplied}`);
    const burst = weaponBurst('wpn_pulse_laser_s', 1);
    assert.ok(mirrored.totalApplied >= burst.damage * 3,
      `the thrown hit (${mirrored.totalApplied}) out-pays a 1-s pulse burst (${burst.damage}) threefold`);
  } finally {
    sim.dispose();
  }
});

// ---------------------------------------------------------------------------------------------
// round 20 · The Yardmaster
// ---------------------------------------------------------------------------------------------

test('Yardmaster: the scripted lane beat turns the crane; a container at speed staggers it for 3 s', () => {
  const h = createBoot(20, { twists: true });
  startWave(h, 20);
  const boss = capitalBody(h);
  assert.ok(boss, 'the crane hull lands');
  assert.equal(boss.data.lootTableId, 'yardmaster');
  assert.equal(swarmBossFor(20).scoreId, 'capital_boss_crane');
  step(h, 240);
  assert.equal(h.tricks._boss?.id, boss.id);
  assert.equal(boss.data.swarmBossTrick, 'yardmaster');
  assert.equal(boss.data.swarmWeakSpotMult, 2, 'the core opening is authored');

  // A container arriving under the threshold is just freight; at the authored speed it
  // derails the crane and opens its core.
  const container = h.ctx.helpers.spawnEntity({
    type: 'container', team: 2, pos: { x: boss.pos.x + 30, z: boss.pos.z },
    vel: { x: -140, z: 0 }, radius: 18, mass: 400, hull: 100000, hullMax: 100000,
    data: { roomOwner: 'survival-freight', freightString: 'string-1' },
  });
  h.bus.emit('physics:impact', {
    aId: boss.id, bId: container.id, causalActorId: container.id, preSolveClosingSpeed: 40,
  });
  step(h, 1);
  assert.equal(named(h, 'swarmBoss:stagger').length, 0, 'a slow brush is not a derail');
  h.bus.emit('physics:impact', {
    aId: boss.id, bId: container.id, causalActorId: container.id, preSolveClosingSpeed: 140,
  });
  step(h, 1);
  const stagger = named(h, 'swarmBoss:stagger');
  assert.equal(stagger.length, 1, 'the fast container derails the crane');
  assert.equal(stagger[0].payload.durationTicks, YARDMASTER_STAGGER_TICKS);
  const seconds = boss.data.swarmWeakSpotUntil - h.state.simTime;
  assert.ok(Math.abs(seconds - 3) <= DT + 1e-9, `the core stays open three seconds (got ${seconds})`);

  step(h, YARDMASTER_STAGGER_TICKS - 2);
  assert.equal(named(h, 'swarmBoss:staggerEnded').length, 0);
  step(h, 4);
  assert.equal(named(h, 'swarmBoss:staggerEnded').length, 1);
  assert.equal(boss.data.swarmWeakSpotUntil, 0);

  // The course's own scripted beats flip the lane; the crane answers the same clock. The
  // first authored turn is at 25 s of sim time (the existing twists test pins the second).
  step(h, 1500);
  const reversals = named(h, 'freight:reverseRequested');
  assert.ok(reversals.length >= 1, 'the first scripted beat fired inside the fight');
  assert.equal(SWARM_YARDMASTER_REVERSALS[0], 25 * 60, 'the first turn is at 25 s');
  const directions = named(h, 'swarmBoss:craneDirection');
  assert.equal(directions.length, reversals.length, 'every lane throw answers on the crane');
  assert.equal(directions.at(-1).payload.direction, -1, 'the crane turns with the lane');
});

// ---------------------------------------------------------------------------------------------
// round 25 · The Anvil
// ---------------------------------------------------------------------------------------------

test('Anvil: a stationary 1,200 hull; a 40 t rock at 300 WU/s pays at least 8 %', () => {
  const ANVIL_HULL = 1200;
  const damage = anvilThrownDamage({ massT: 40, speedWu: 300, hullMax: ANVIL_HULL });
  assert.ok(damage >= ANVIL_HULL * 0.08, `40 t x 300 WU/s pays ${damage} on ${ANVIL_HULL}`);
  assert.ok(damage <= ANVIL_HULL * 0.25, 'one contact cannot delete the boss');

  const h = createBoot(25);
  startWave(h, 25);
  const boss = capitalBody(h);
  assert.ok(boss, 'the Anvil hull lands');
  assert.equal(boss.data.lootTableId, 'the_anvil');
  assert.equal(swarmBossFor(25).scoreId, 'capital_boss_anvil');
  step(h, 240);
  assert.equal(h.tricks._boss?.id, boss.id);
  assert.equal(boss.data.swarmBossTrick, 'the_anvil');
  assert.equal(boss.data.weaponDamageMult, ANVIL_GUN_DAMAGE_MULT);
  const order = h.state.capitalBossEncounters.orders[capitalOrderKey(boss.id)];
  assert.ok(order, 'the score owns the hull');
  assert.equal(order.forward, 0, 'no drive order — it does not move');
  assert.equal(order.brake, true);

  const rock = h.ctx.helpers.spawnEntity({
    type: 'asteroid', team: 2, pos: { x: boss.pos.x + 80, z: boss.pos.z },
    vel: { x: -300, z: 0 }, radius: 15, mass: 40, hull: 200, hullMax: 200, data: {},
  });
  const routedBefore = h.routed.length;
  h.bus.emit('physics:impact', {
    aId: boss.id, bId: rock.id, causalActorId: rock.id, preSolveClosingSpeed: 300,
  });
  step(h, 1);
  const hit = named(h, 'swarmBoss:anvilHit');
  assert.equal(hit.length, 1, 'the contact is paid through the trick');
  assert.ok(hit[0].payload.damage >= ANVIL_HULL * 0.08);
  const routed = h.routed.slice(routedBefore).find((entry) => entry.origin?.kind === 'thrown_mass');
  assert.ok(routed, 'the momentum packet goes through the one damage writer');
  assert.ok(routed.packet.channels.kinetic >= ANVIL_HULL * 0.08);

  // One touch pays once, not every tick of the same contact.
  h.bus.emit('physics:impact', {
    aId: boss.id, bId: rock.id, causalActorId: rock.id, preSolveClosingSpeed: 300,
  });
  step(h, 1);
  assert.equal(named(h, 'swarmBoss:anvilHit').length, 1, 'a repeat receipt does not farm the same touch');
});

test('Anvil: a thrown Wasp that dies on the plate still pays for the hit', () => {
  const h = createBoot(25);
  startWave(h, 25);
  const boss = capitalBody(h);
  step(h, 240);
  const wasp = h.ctx.helpers.spawnEntity({
    type: 'ship', team: 2, pos: { x: boss.pos.x + 80, z: boss.pos.z },
    vel: { x: -108, z: 0 }, radius: 12, mass: 17, hull: 16, hullMax: 16, data: {},
  });
  const contact = {
    aId: boss.id, bId: wasp.id, causalActorId: wasp.id, preSolveClosingSpeed: 108,
    bGeneration: wasp.occupantGeneration,
  };
  // The collision owner hears the contact first and kills the Wasp on it.
  wasp.hull = 0;
  wasp.alive = false;
  h.bus.emit('physics:impact', { ...contact, bGeneration: wasp.occupantGeneration + 1 });
  assert.equal(named(h, 'swarmBoss:anvilHit').length, 0, 'a receipt for another body with that id pays nothing');
  h.bus.emit('physics:impact', contact);
  const hit = named(h, 'swarmBoss:anvilHit');
  assert.equal(hit.length, 1);
  assert.equal(hit[0].payload.damage, anvilThrownDamage({ massT: 17, speedWu: 108, hullMax: boss.hullMax }));
});

test('Anvil: guns land at 8 % of the same burst on a Wasp', () => {
  const sim = createSimulation({ seed: SEED, systems: [spawnBudget, combat] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    const player = sim.spawn({
      type: 'ship', team: 0, pos: { x: -300, z: 0 }, hull: 200, hullMax: 200, radius: 10,
    });
    state.playerId = player.id;
    const wasp = sim.spawn({
      type: 'ship', team: 2, pos: { x: 100, z: 0 }, hull: 100000, hullMax: 100000,
      shield: 0, armor: 0, radius: 8, mass: 16, data: {},
    });
    const anvil = sim.spawn({
      type: 'ship', team: 2, pos: { x: 300, z: 0 }, hull: 100000, hullMax: 100000,
      shield: 0, armor: 0, radius: 38, mass: 2400, data: {},
    });
    const shot = (target) => sim.helpers.routeCombatDamage({
      attackerId: player.id, targetId: target.id,
      packet: scalarHitToDamagePacket({ damage: 100, damageType: 'kinetic' }),
      origin: { kind: 'weapon', id: 'wpn_pulse_laser_s' },
    });
    const onWasp = shot(wasp);
    anvil.data.weaponDamageMult = ANVIL_GUN_DAMAGE_MULT;
    const onAnvil = shot(anvil);
    assert.ok(onWasp.totalApplied > 0);
    assert.ok(onAnvil.totalApplied <= onWasp.totalApplied * 0.1 + 1e-9,
      `Anvil takes ${onAnvil.totalApplied}, a Wasp takes ${onWasp.totalApplied}`);
  } finally {
    sim.dispose();
  }
});

// ---------------------------------------------------------------------------------------------
// round 30 · The Forge Regent
// ---------------------------------------------------------------------------------------------

test('Forge Regent: stages land at 66 % / 33 %, the intake draws only on cue, the crack opens for 4 s', () => {
  assert.equal(regentStageFor(1), 1);
  assert.equal(regentStageFor(REGENT_STAGE2_HULL), 2, '66 % is the stage-two door');
  assert.equal(regentStageFor(REGENT_STAGE3_HULL), 3, '33 % is the stage-three door');
  const score = requireCapitalBossEncounter('capital_boss_regent').score;
  assert.deepEqual(score.acts.map((act) => act.enter.hullAtMost), [1.01, 0.66, 0.33],
    'the authored act ladder is the three-stage ladder');

  const h = createBoot(30);
  startWave(h, 30);
  const boss = capitalBody(h);
  assert.ok(boss, 'the Regent hull lands');
  assert.equal(boss.data.lootTableId, 'forge_regent');
  step(h, 240);
  assert.equal(h.tricks._boss?.id, boss.id);
  assert.equal(boss.data.swarmBossTrick, 'forge_regent');
  const stages = named(h, 'swarmBoss:stage');
  assert.ok(stages.some((entry) => entry.payload.stage === 1), 'stage one is live');

  // Only the working intake draws mass. Set the next locked bearing along +X.
  h.player.pos = { x: boss.pos.x + 190, z: boss.pos.z };
  const rock = h.ctx.helpers.spawnEntity({
    type: 'asteroid', team: 2, pos: { x: boss.pos.x + 160, z: boss.pos.z },
    vel: { x: 0, z: 0 }, radius: 16, mass: 40, hull: 200, hullMax: 200, data: {},
  });
  const impulse = regentDragImpulse(rock, boss.pos, 0.2);
  assert.ok(impulse && impulse.x < 0, 'the drag points from the body at the furnace mouth');
  const aft = h.ctx.helpers.spawnEntity({ ...rock, pos: { x: boss.pos.x - 90, z: boss.pos.z } });
  step(h, 30);
  assert.equal(named(h, 'swarmBoss:drag').length, 0, 'no permanent room-wide pull');
  for (let i = 0; i < 2200 && fightOf(h, 30).cast?.beatId !== 'feed_pull'; i++) step(h);
  const drag = named(h, 'swarmBoss:drag').at(-1);
  assert.ok(drag?.payload.ids.includes(rock.id), 'the locked intake draws the wreck in its lane');
  assert.ok(!drag.payload.ids.includes(aft.id), 'the same mass behind the furnace stays free');

  // Stage two at 66 %.
  boss.hull = boss.hullMax * 0.6;
  step(h, 2);
  assert.equal(named(h, 'swarmBoss:stage').at(-1).payload.stage, 2);
  // Stage three at 33 %; the crown overheats and the crack opens four seconds.
  boss.hull = boss.hullMax * 0.3;
  step(h, 2);
  assert.equal(named(h, 'swarmBoss:stage').at(-1).payload.stage, 3);
  let crack = null;
  for (let i = 0; i < 120 && !crack; i += 1) {
    step(h, 1);
    crack = named(h, 'swarmBoss:crack').at(-1) || null;
  }
  assert.ok(crack, 'the overheat crack opens');
  assert.equal(crack.payload.durationTicks, REGENT_CRACK_TICKS);
  const openFor = boss.data.swarmWeakSpotUntil - h.state.simTime;
  assert.ok(Math.abs(openFor - 4) <= DT + 1e-9, `the weak spot stays open four seconds (got ${openFor})`);
});

test('Forge Regent: the open crack doubles the hull response through the real damage writer', () => {
  const sim = createSimulation({ seed: SEED, systems: [spawnBudget, combat] });
  try {
    const { state } = sim;
    state.mode = 'flight';
    const player = sim.spawn({
      type: 'ship', team: 0, pos: { x: -300, z: 0 }, hull: 200, hullMax: 200, radius: 10,
    });
    state.playerId = player.id;
    const boss = sim.spawn({
      type: 'ship', team: 2, pos: { x: 200, z: 0 }, hull: 100000, hullMax: 100000,
      shield: 0, armor: 0, radius: 32, mass: 420, data: { swarmWeakSpotMult: 2 },
    });
    const shot = () => sim.helpers.routeCombatDamage({
      attackerId: player.id, targetId: boss.id,
      packet: scalarHitToDamagePacket({ damage: 100, damageType: 'kinetic' }),
      origin: { kind: 'capital_score', id: 'crack-test' },
    });
    state.simTime = 10;
    boss.data.swarmWeakSpotUntil = 8;
    const closed = shot();
    boss.data.swarmWeakSpotUntil = 14;
    const cracked = shot();
    assert.ok(closed.totalApplied > 0);
    assert.ok(Math.abs(cracked.totalApplied - closed.totalApplied * 2) <= 1e-6,
      `crack ${cracked.totalApplied} vs closed ${closed.totalApplied}`);
  } finally {
    sim.dispose();
  }
});

// ---------------------------------------------------------------------------------------------
// wiring
// ---------------------------------------------------------------------------------------------

test('the five authored tricks are the five course champions — the Iron Maw is not one', () => {
  assert.deepEqual(Object.keys(SWARM_BOSS_TRICKS), [
    'corsair_wing', 'mirrorjaw_foreman', 'yardmaster', 'the_anvil', 'forge_regent',
  ]);
  for (const trick of Object.values(SWARM_BOSS_TRICKS)) {
    assert.equal(swarmBossFor(trick.wave)?.id, trick.id, `round ${trick.wave} names ${trick.id}`);
  }
  assert.equal(swarmBossFor(5)?.id, 'iron_maw');
  assert.equal(swarmBossFor(5).scoreId, 'capital_boss_hulk');
  assert.equal(activeSwarmBossTrick(swarmBossTricks), null, 'a fresh system arms no trick');
  assert.equal(activeSwarmBossBody(swarmBossTricks), null);
  assert.equal(yardmasterStaggerTicks(89), 0);
  assert.equal(yardmasterStaggerTicks(90), YARDMASTER_STAGGER_TICKS);
});

test('a champion row that returns in the deep rotation keeps its trick', () => {
  // Follow the endless rotation to the returning wing. Wave 40 now fields the Foreman.
  const wave = Array.from({ length: 30 }, (_, i) => 35 + i * 5)
    .find(w => swarmBossFor(w)?.id === 'corsair_wing');
  assert.ok(wave);
  const h = createBoot(wave);
  startWave(h, wave);
  const wing = cohort(h).filter((entity) => entity.data.lootTableId === 'corsair_raider'
    && entity.data.boss?.kind === 'swarm');
  assert.equal(wing.length, 5, 'the deep decade fields the wing');
  for (const entity of wing) {
    assert.equal(entity.data.swarmBossWing, 'corsair_wing');
    assert.equal(entity.data.ai.squadId, 'swarm:boss:corsair_wing');
  }
  assert.equal(activeSwarmBossTrick(h.tricks)?.id, 'corsair_wing');
});
