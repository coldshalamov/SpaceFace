// The first five rounds offer a useful play without making it compulsory. The course cast is the
// one debut clock; the room hands the player a latchable rock inside rope reach of the spawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { createPilotProgress, createRunState } from '../src/core/runState.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { swarmArena, SWARM_DEBRIS_TAG } from '../src/systems/swarmArena.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { mines } from '../src/systems/mines.js';
import { mining } from '../src/systems/mining.js';
import { ENEMY_BY_ID } from '../src/data/enemies.js';
import { WEAPONS } from '../src/data/weapons.js';
import { swarmRunRank, swarmRankAttackStacks, SWARM_RANK_SHOT_ID } from '../src/data/swarmRanks.js';
import { combat } from '../src/systems/combat.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { actions } from '../src/systems/actions.js';
import { createTacticalAISystem, PRODUCTION_ENEMY_MIND_CONFIG } from '../src/systems/tacticalAI.js';
import { capitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { resetCrucibleMetaForTests, loadCrucibleMeta, normalizeSwarmResume, settleCrucibleRun } from '../src/systems/survivalRecords.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
import { swarmBossTricks } from '../src/systems/swarmBossTricks.js';
import { compileAttackSpec } from '../src/combat/attackSpec.js';
import { describeVolley } from '../src/combat/attackPropagation.js';
import { spawnBudget } from '../src/systems/spawnBudget.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { swarmCourseFor } from '../src/data/swarmCourse.js';

import { SWARM_COURSE_CAST, swarmCastFirstWaveFor, swarmCastIdsFor } from '../src/data/swarmCourseCast.js';
import { swarmCastDebutWaveFor } from '../src/data/swarmMode.js';
import { SWARM_CHARACTER_SHEET } from '../src/data/swarmCharacter.js';
import { SWARM_TEACHING_LADDER_ROUNDS } from '../src/data/swarmTeaching.js';
import { foundryGatehouseBay, planFoundryHall, FOUNDRY_HALL_START } from '../src/data/foundryHall.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { planFoundryRockStockpiles } from '../src/data/foundryArenaPlan.js';
import { planSwarmLessonObjects, SWARM_ANSWER_ROCK } from '../src/data/swarmOpeningTerrain.js';
import { ENEMY_JOB_WORDS, enemyJobFor } from '../src/data/enemyJobs.js';
import {
  OPENING_POCKET_FLY_WU, SWARM_ARENA_LADDER, planOpeningThrowables,
} from '../src/data/swarmArenaLadder.js';

// Rope plus the fly-to: the same 300 WU pocket the opening-throwable guarantee is written in.
const ROPE_REACH_WU = OPENING_POCKET_FLY_WU;
const ROUNDS = [1, 2, 3, 4, 5];
const ROUND_VERBS = ['rope', 'rope', 'shove', 'throw'];
const NEW_KIND_BY_ROUND = { 1: ['wasp_swarmer'], 2: ['corsair_raider'], 3: ['detonator_dart', 'reaver_pirate'], 4: ['bruiser_brawler', 'load_tug'], 5: [] };

test('Foundry from launch through the Maw to round six uses the earned hand, real hits and one bank', t => {
  const seed = 99;
  resetCrucibleMetaForTests();
  const sim = createSimulation({ seed, systems: [
    runSession, spawnBudget, combat, survivalWave, survivalRewards, survivalResults, mines, mining,
    survivalArena, swarmArena, survivalRun, capitalBossEncounters, swarmBossTricks,
    aiPorts, createTacticalAISystem({ seed, config: { enemyMind: PRODUCTION_ENEMY_MIND_CONFIG } }), actions, swarmJuice,
  ] });
  t.after(() => { sim.dispose(); resetCrucibleMetaForTests(); });
  const { state, bus } = sim;
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, radius: 14, hull: 300, hullMax: 300,
    pos: { x: 825, z: -350 }, vel: { x: 0, z: 0 } });
  state.playerId = pilot.id;
  const watch = event => {
    const rows = [];
    bus.on(event, p => rows.push(p));
    return rows;
  };
  const starts = watch('run:waveStarted'), clears = watch('run:waveCleared');
  const awards = watch('run:awarded'), choices = watch('run:pilotCardChosen');
  const sweeps = watch('swarm:scrapSwept');
  const payouts = watch('combat:rewardPaid');
  const changes = watch('capitalBoss:actChanged'), downs = watch('swarm:bossDown');
  const warnings = watch('capitalBoss:telegraph'), cancels = watch('capitalBoss:telegraphEnd');
  const phases = watch('ai:doctrinePhase'), results = watch('run:resultsReady');
  const gun = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s');
  state.mode = 'loading';
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: 'swarm', seed, arenaId: FOUNDRY_ARENA_ID });
  bus.emit('run:loadoutReady', {});
  bus.emit('run:openingPrepareRequested', {});
  state.mode = 'flight';
  state.input.fire = true;
  const enemies = () => state.entityList.filter(e => e.type === 'ship' && e.alive && e.data?.runCohort === 'survival');
  const volley = () => describeVolley(compileAttackSpec({ weapon: gun, modifiers: swarmRankAttackStacks(state.run) }).spec).rootCount;
  let bolts = volley();
  assert.equal(bolts, 1);
  const fought = new Set();
  let struckRock = false;
  for (let step = 0; step < 9000 && state.run.wave <= 6; step++) {
    sim.step();
    const { wave, phase, pilot: build } = state.run;
    if (phase === 'ended') break;
    if (phase === 'draft' && build.offer) {
      const shot = build.offer.cards.indexOf(SWARM_RANK_SHOT_ID);
      if (!choices.length) assert.ok(shot >= 0);
      bus.emit('run:pilotCardRequested', { index: shot >= 0 ? shot : 0 });
      bolts = volley();
      continue;
    }
    if (phase === 'draft') bus.emit('run:breathEndRequested', { wave, runToken: state.run.retireToken });
    if (phase !== 'active') continue;
    const pack = enemies();
    if (!pack.length) continue;
    fought.add(wave);
    if (wave === 6) break;
    if (wave === 1 && !struckRock) {
      const attacking = new Set(phases.filter(p => p.fireWindow).map(p => p.entityId));
      // Nothing flies in this harness, and nobody shoots from outside the picture: bring the pack in.
      if (step === 200) pack.forEach((e, i) => { e.pos.x = pilot.pos.x - 90; e.pos.z = pilot.pos.z + (i - 1) * 30; });
      if (attacking.size < 2 && step < 1200) continue;
      assert.ok(attacking.size >= 2, 'two Wasps have committed in the opening pack');
      const rock = state.entityList.find(e => e.alive && e.data?.[SWARM_DEBRIS_TAG]);
      assert.ok(rock);
      const victim = pack[0], before = victim.hull + victim.shield;
      bus.emit('tether:whipImpact', { targetId: rock.id, victimId: victim.id,
        rating: 'crushing', momentum: 12000, pos: victim.pos });
      assert.ok(victim.hull + victim.shield < before, 'the Foundry rock damages a live attacker');
      struckRock = true;
      continue;
    }
    if (wave === 2) assert.ok(bolts > 1);
    const victim = pack.find(e => e.data.boss) || pack[0];
    if (wave === 5 && victim.data.boss && !warnings.length) continue;
    for (let i = 0; i < bolts && victim.alive; i++) {
      // A blow that finishes one part of the Maw is spent there; the next part opens on the next tick.
      if (victim.hull === victim.data.hullPartEnd) break;
      const hit = sim.registry.get('combat').onHit({ targetId: victim.id, ownerId: pilot.id, pos: victim.pos,
        weaponId: gun.id, damagePacket: scalarHitToDamagePacket({ damage: gun.dmg, damageType: gun.damageType,
          // The round-four lesson is a flank shot, outside the plated bow.
          approach: wave === 4 ? { x: Math.cos(victim.rot), z: Math.sin(victim.rot) } : undefined }) });
      assert.ok(hit.ok && hit.totalApplied > 0, `round ${wave} hit on ${victim.data.lootTableId}`);
    }
  }
  assert.deepEqual([...fought], [1, 2, 3, 4, 5, 6]);
  assert.ok(struckRock);
  assert.deepEqual(starts.map(p => p.wave), [...fought]);
  assert.deepEqual(clears.map(p => p.wave), ROUNDS);
  assert.equal(choices[0].nodeId, SWARM_RANK_SHOT_ID);
  assert.equal(starts[1].firstUpgradeId, choices[0].nodeId);
  assert.deepEqual(sweeps, [], 'current kills leave no deferred entitlement at clear');
  assert.ok(payouts.length > 0 && payouts.every(p => p.wallet === 'run'));
  const paidKills = awards.filter(p => p.reason === 'kill' || p.reason === 'brood');
  assert.equal(payouts.reduce((sum, p) => sum + p.credits, 0),
    paidKills.reduce((sum, p) => sum + p.credits, 0));
  assert.equal(awards.filter(p => p.reason === 'wave_cleared').length, 5);
  assert.ok(changes.length >= 2, 'ordinary hits change the Maw act');
  assert.ok(cancels.some(p => p.castId === warnings[0].castId), 'act change closes its warning');
  assert.deepEqual(downs.map(p => p.wave), [5]);
  assert.equal(state.run.telemetry.firstBossDown.wave, 5);
  const purse = state.run.credits;
  assert.ok(purse > 0);
  const attacker = enemies()[0];
  // 765e08551b (Easy Swarm calm opening): a round's pack cannot hurt the pilot until the
  // pilot's first act of that round. The held trigger is that act — note it so the bank
  // loop exercises real hits instead of the swarm_waiting_for_player refusal.
  noteSwarmPilotAction(state);
  for (let i = 0; i < 100 && pilot.alive && pilot.hull > 0; i++) {
    const hit = sim.helpers.routeCombatDamage({ attackerId: attacker.id, targetId: pilot.id, origin: { kind: 'weapon' },
      packet: scalarHitToDamagePacket({ damage: gun.dmg, damageType: 'kinetic' }) });
    assert.ok(hit.totalApplied > 0);
  }
  sim.runTicks(40);
  assert.equal(results.length, 1);
  assert.equal(results[0].scrapKept, purse, 'nothing was spent, and a death keeps it all');
  const settled = loadCrucibleMeta();
  assert.equal(settled.scrap.earned, results[0].scrapKept);
  const repeat = settleCrucibleRun({ result: results[0], run: state.run });
  assert.equal(repeat.result.scrapKept, 0);
  assert.deepEqual(loadCrucibleMeta(), settled, 'no second filing of the same result');
  bus.emit('run:awardRequested', { credits: 50 });
  assert.equal(state.run.credits, purse, 'the settled wallet is closed');
});

test('a pre-room-cut checkpoint keeps its build and seed and seats the Maw in the gatehouse', t => {
  const resume = normalizeSwarmResume({
    arenaId: 'the_hive', ruleset: 'scored', seed: 99, wave: 5, ship: { defId: 'ship_hornet' },
    run: { wave: 4, credits: 135, pilot: { nodes: [SWARM_RANK_SHOT_ID] } },
  });
  assert.equal(resume.arenaId, 'helios_core');
  const sim = createSimulation({ seed: resume.seed, systems: [
    runSession, spawnBudget, combat, survivalWave, survivalArena, swarmArena, survivalRun, capitalBossEncounters,
  ] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, radius: 14, hull: 300, hullMax: 300,
    pos: { x: -1900, z: -2200 }, vel: { x: 0, z: 0 } });
  state.playerId = pilot.id;
  state.mode = 'loading';
  let install;
  bus.on('survivalArena:installed', payload => { install = payload; });
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: resume.ruleset, seed: resume.seed,
    arenaId: resume.arenaId, resume });
  bus.emit('run:loadoutReady', {});
  bus.emit('run:openingPrepareRequested', {});
  assert.equal(state.run.wavePlanId, 'swarm:w5:63');
  assert.deepEqual(state.run.pilot.nodes, [SWARM_RANK_SHOT_ID]);
  assert.equal(state.run.credits, 135);
  assert.equal(install.waveId, 'swarm:r5');
  assert.equal(install.arenaPhase, 'boss');
  assert.ok(install.toyIds.includes('foundry_furnace'));
  const boss = state.entityList.find(e => e.alive && e.type === 'ship' && e.data?.boss);
  assert.ok(boss && foundryGatehouseBay(activeFoundryHall(state), boss.pos.x, boss.pos.z, boss.radius));
});

test('the planner gives every arena a file, a clear flank, a lone Dart, a plated bow and its own champion', () => {
  for (const { id: arenaId } of COMBAT_LAB_ARENAS) {
    const rounds = ROUNDS.map(wave => planWave({ seed: 73311, arenaId, wave, mode: 'swarm' }));
    const [file, flank, volley, armor, boss] = rounds;
    for (const [i, plan] of rounds.entries()) {
      assert.ok(plan.schedule, arenaId + ' round ' + (i + 1));
      const round = swarmCourseFor(i + 1, arenaId);
      assert.equal(plan.arenaId, arenaId);
      assert.equal(plan.waveId, round.cast.plan.id);
      assert.equal(plan.arenaPhase, round.room.phase);
      assert.equal(plan.roomMachines, round.room.machines);
      if (arenaId !== FOUNDRY_ARENA_ID) assert.deepEqual(plan.roomMachines, [], 'no furnace in space');
    }
    assert.deepEqual(file.schedule.map(e => [e.enemyId, e.count, !!e.afterOpeningBeat]),
      [['wasp_swarmer', 3, false], ['wasp_swarmer', 7, true]]);
    assert.equal(file.schedule[0].gateGroup, file.schedule[1].gateGroup);
    assert.deepEqual(flank.schedule.filter(e => !e.atOwedLeft).map(e => [e.enemyId, e.count]),
      [['wasp_swarmer', 5], ['wasp_swarmer', 5]], 'round 2 opens in two packs of five Wasps');
    assert.deepEqual(flank.schedule.filter(e => !e.atOwedLeft).map(e => e.gateGroup), ['front', 'rear']);
    assert.deepEqual(flank.schedule.filter(e => e.atOwedLeft).map(e => [e.enemyId, e.count]), [['corsair_raider', 1]], 'then the Corsair');
    assert.deepEqual(volley.schedule.filter(e => e.atTick === 0 && !e.atOwedLeft).map(e => [e.enemyId, e.count, e.debut]),
      [['detonator_dart', 1, true]]);
    const heavy = armor.schedule.find(e => e.enemyId === 'bruiser_brawler');
    assert.ok(heavy.count === 1 && heavy.atOwedLeft === 10 && heavy.weaponDamageMult < 1, 'the heaviest ship comes last');
    assert.equal(boss.objective.kind, 'boss');
    assert.ok(boss.swarm.bossLabel.includes(swarmCourseFor(5, arenaId).name));
    assert.ok(boss.schedule.some(e => e.champion && e.enemyId === boss.swarm.bossEnemyId));
    const dart = boss.schedule.find(e => e.staged && e.enemyId === 'detonator_dart');
    assert.ok(dart && dart.count === 1 && boss.schedule.every(e => e === dart || e.gateGroup !== dart.gateGroup));
  }
});

test('place references resolve only known areas and keep encounter ids independent of the run', () => {
  assert.equal(swarmCourseFor(1, 'missing_room'), null);
  assert.equal(planWave({ seed: 99, wave: 1, mode: 'swarm', arenaId: 'missing_room' }).ok, false);
  const input = { arenaId: 'cryo_drift', mode: 'swarm', wave: 12 };
  const a = planWave({ ...input, seed: 99 });
  const b = planWave({ ...input, seed: 100 });
  const round = swarmCourseFor(input.wave, input.arenaId);
  assert.equal(a.waveId, 'swarm:r12');
  assert.equal(b.waveId, a.waveId);
  assert.notEqual(a.id, b.id);
  assert.equal(a.roomMachines, round.room.machines);
  assert.ok(Object.isFrozen(round.room.machines));
  assert.notEqual(a.schedule[0], b.schedule[0]);
  assert.match(round.twist, /front/);
});

test('the live round-four Bruiser presents its bow and pays off circling, deflections and throws', t => {
  const seed = 73311;
  const sim = createSimulation({ seed, systems: [spawnBudget, combat, survivalWave] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, radius: 14, pos: { x: 300, z: -260 },
    vel: { x: 0, z: 0 }, hull: 300, hullMax: 300 });
  state.playerId = pilot.id;
  const arenaId = 'the_hive';
  const wave = 4;
  state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed }), arenaId, phase: 'active', wave };
  const plan = planWave({ seed, arenaId, wave, mode: 'swarm', playerOrigin: pilot.pos });
  bus.emit('run:wavePlanned', { wave, plan });
  bus.emit('run:waveStarted', { wave });
  noteSwarmPilotAction(state);
  const ship = kind => [...state.entities.values()].find(e => e.alive && e.data?.lootTableId === kind);
  assert.equal(ship('bruiser_brawler'), undefined, 'the heaviest ship comes last');
  for (let i = 0; i < 60 * 60 && !ship('bruiser_brawler'); i++) {
    if (i % 20 === 19 && ship('wasp_swarmer')) {
      sim.registry.get('combat').onHit({ targetId: ship('wasp_swarmer').id, ownerId: pilot.id, pos: pilot.pos,
        damagePacket: scalarHitToDamagePacket({ damage: 9999, damageType: 'kinetic' }) });
    }
    sim.step();
  }
  const bruiser = ship('bruiser_brawler');
  assert.ok(bruiser);
  const nose = { x: Math.cos(bruiser.rot), z: Math.sin(bruiser.rot) };
  const dx = pilot.pos.x - bruiser.pos.x, dz = pilot.pos.z - bruiser.pos.z;
  assert.ok(nose.x * dx + nose.z * dz > Math.hypot(dx, dz) * 0.99);
  const hit = (kind, approach) => sim.helpers.routeCombatDamage({
    attackerId: pilot.id, targetId: bruiser.id, origin: { kind },
    packet: scalarHitToDamagePacket({ damage: 20, damageType: 'kinetic', approach }),
  }).rawTotal;
  const front = hit('weapon');
  const returned = hit('weapon', nose);
  assert.ok(front > 0 && returned > 5 * front, 'the incoming ray can come from behind the shooter');
  assert.ok(hit('collision', { x: -nose.x, z: -nose.z }) > 5 * front, 'the bow does not blunt throws');
  pilot.pos.x = bruiser.pos.x - dx;
  pilot.pos.z = bruiser.pos.z - dz;
  assert.equal(hit('weapon'), returned, 'a clean shot from astern gets full damage');
});

test('the tactical card stays off the glass through round twelve, past the first boss and the last lesson', () => {
  assert.equal(SWARM_TEACHING_LADDER_ROUNDS, 12);
});

test('rounds 1-4 answer with the Rope, the Rope, a Shove (the Darts back) and a throw (eight aboard, let go); round 5 teaches nothing new', () => {
  const verbs = ROUNDS.slice(0, 4).map((r) => SWARM_COURSE_CAST[r - 1].answerVerb);
  assert.deepEqual(verbs, ROUND_VERBS);
  const seen = new Set(ROUNDS.slice(0, 4).flatMap((r) => swarmCastIdsFor(r)));
  for (const id of swarmCastIdsFor(5)) assert.ok(seen.has(id), `round 5 fields ${id}, a kind it has not been taught`);
});

test('one debut clock: the course cast debuts each kind, and the sheet carries no second clock', () => {
  for (const r of ROUNDS) {
    const fresh = swarmCastIdsFor(r).filter((id) => swarmCastFirstWaveFor(id) === r).sort();
    assert.deepEqual(fresh, NEW_KIND_BY_ROUND[r].slice().sort(), `round ${r} debuts exactly its own kinds`);
    for (const id of swarmCastIdsFor(r)) {
      assert.ok(swarmCastFirstWaveFor(id) <= r, `${id} fielded in round ${r} before its debut`);
      assert.equal(swarmCastDebutWaveFor(id), swarmCastFirstWaveFor(id), `${id}: swarmMode and the cast agree`);
    }
  }
  for (const row of SWARM_CHARACTER_SHEET) {
    assert.ok(!('debutWave' in row), `${row.enemyId} still carries its own debut wave`);
  }
});

function dist(a, b) { return Math.hypot(a.x - b.x, a.z - b.z); }

// Rounds 6-9 (content-first-hour-rounds-6-9-answer-rocks): each round names its answer in the
// cast, Kiln asks the brief's question, and the room hands over the tool — an authored rock
// inside rope reach (rounds 6, 7, 9) or the drifting mines (round 8) — even with the pile spent.
const ANSWER_ROUND_QUESTIONS = Object.freeze({
  6: 'Straight lines, darling. Stand sideways.',
  7: 'Rocks are cover. Use every one.',
  8: 'Dinner is served. Mind your feet.',
  9: 'Attached already? Pull, darling. Pull.',
});
function assertRound6To9Words(wave, arenaId) {
  const castRow = SWARM_COURSE_CAST[wave - 1];
  assert.ok(castRow.round === wave && typeof castRow.answer === 'string' && castRow.answer.length > 0,
    `round ${wave} names its answer in the cast`);
  assert.equal(swarmCourseFor(wave, arenaId)?.question, ANSWER_ROUND_QUESTIONS[wave],
    `round ${wave} Kiln question in ${arenaId}`);
  if (wave === 9) {
    // Tug of War's plain answer rides the seize job words — no new mechanic.
    assert.equal(enemyJobFor('tether_control_raider')?.job, 'seize');
    assert.ok(ENEMY_JOB_WORDS.seize.one.length > 0 && ENEMY_JOB_WORDS.seize.answer.length > 0);
  }
}
function spendPile(sim, state, pilot) {
  for (const e of state.entityList.filter(e => e.alive && e.data?.[SWARM_DEBRIS_TAG]
    && dist(pilot.pos, e.pos) <= ROPE_REACH_WU)) sim.helpers.removeEntity(e.id);
}
function authoredAnswerRock(state, pilot, wave) {
  return state.entityList.find(e => e.alive && e.data?.[SWARM_DEBRIS_TAG]
    && e.data.lessonObject === SWARM_ANSWER_ROCK[wave]
    && e.physicsBody?.mass <= 20 && e.radius >= 10 && dist(pilot.pos, e.pos) <= ROPE_REACH_WU);
}

test('Foundry: a latchable rock sits inside rope reach of the spawn in every round 1-5', () => {
  const hall = planFoundryHall({ at: { x: 720, z: -980 } });
  const gate = planFoundryRockStockpiles(hall).find((p) => p.id === 'gate_court');
  const near = gate.spots.filter((s) => dist(s, hall.start) <= ROPE_REACH_WU);
  assert.ok(near.length >= 3, `only ${near.length} gate-court rocks within ${ROPE_REACH_WU} WU of the start`);
  assert.equal(hall.start.x - hall.at.x, FOUNDRY_HALL_START.x);
  // Rounds 3 and 4 also place the rock their verb needs: round 3's heavy rope target sits in reach.
  const heavy = planSwarmLessonObjects({ wave: 3, anchor: hall.start, layout: null });
  assert.ok(heavy.length > 0 && heavy.every((s) => dist(s, hall.start) <= ROPE_REACH_WU), 'round 3 rope rock is in reach');
});

test('space rooms: every arena tier a round 1-5 can open in places three or more rocks inside reach', () => {
  const tiers = SWARM_ARENA_LADDER.filter((t) => t.waveMin <= 5);
  assert.ok(tiers.length >= 2, 'both space rooms are on the ladder');
  for (const tier of tiers) {
    const rocks = planOpeningThrowables({ anchor: { x: 0, z: 0 }, headingRad: 0, tier });
    assert.ok(rocks.length >= 3, `${tier.id}: ${rocks.length} opening rocks`);
    for (const rock of rocks) assert.ok(dist(rock, { x: 0, z: 0 }) <= ROPE_REACH_WU + 1e-6, `${tier.id} rock out of reach`);
  }
});

for (const arenaId of ['helios_core', 'lagrange_crucible', 'cryo_drift']) {
  test(`${arenaId}: use the earned build before the counter arrives, even with the pile spent`, t => {
    const seed = 73311;
    const sim = createSimulation({ seed, systems: [mines, survivalArena, swarmArena], updateOrder: [] });
    t.after(() => sim.dispose());
    const { state, bus } = sim;
    state.mode = 'flight';
    const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, radius: 14,
      pos: { x: 720, z: -980 }, vel: { x: 0, z: 0 }, hull: 300, hullMax: 300 });
    state.playerId = pilot.id;
    const run = state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed }), arenaId, phase: 'active' };
    run.pilot = { ...createPilotProgress(), nodes: Array.from({ length: 3 }, () => [SWARM_RANK_SHOT_ID, 'gunner_pierce', 'gunner_bounce', 'juggernaut_shield']).flat() };
    const volley = WEAPONS.find(w => w.id === 'wpn_pulse_laser_s').dmg * (1 + swarmRunRank(run, SWARM_RANK_SHOT_ID));
    for (const wave of [6, 7, 8, 9, 11, 12, 13, 14]) {
      run.wave = wave;
      const plan = planWave({ seed, arenaId, wave, mode: 'swarm', playerOrigin: pilot.pos });
      const cast = new Set(plan.schedule.map(p => p.enemyId));
      assert.deepEqual(cast, new Set(swarmCastIdsFor(wave)), 'cast in round ' + wave);
      for (const id of cast) assert.ok(swarmCastFirstWaveFor(id) <= wave);
      if (wave === 6) {
        assert.ok(plan.schedule.some(p => p.enemyId === 'wasp_swarmer' && p.atTick === 0 && p.count >= 3));
        assert.ok(plan.schedule.filter(p => p.enemyId === 'bruiser_brawler' && !p.atOwedLeft).every(p => p.atTick >= 240));
      }
      if (wave === 11) {
        assert.ok(cast.has('warden_escort'));
        const warden = ENEMY_BY_ID.get('warden_escort');
        assert.ok(warden.hull >= 420 && warden.hull > volley);
      }
      if (wave >= 6 && wave <= 9) assertRound6To9Words(wave, arenaId);
      // Rounds 6, 7 and 9 must bring their own answer rock: spend the pile first, then plan.
      if (wave === 6 || wave === 7 || wave === 9) spendPile(sim, state, pilot);
      bus.emit('run:wavePlanned', { wave, plan });
      bus.emit('run:waveStarted', { wave });
      if (wave === 8) {
        state.simTime += 5.1;
        sim.registry.get('survivalArena').update(1 / 60, state);
        // The Foundry also lays fixed lane mines. The drift takes the remaining owner slots.
        const drift = state.entityList.filter(e => e.type === 'mine' && e.alive && e.data.armedAt > state.simTime);
        assert.ok(drift.length > 0);
        assert.ok(drift.every(e => dist(pilot.pos, e.pos) <= ROPE_REACH_WU));
      } else if (wave === 6 || wave === 7 || wave === 9) {
        const rock = authoredAnswerRock(state, pilot, wave);
        assert.ok(rock, `the authored '${SWARM_ANSWER_ROCK[wave]}' answer rock in round ${wave} (${arenaId}) among ` +
          state.entityList.filter(e => e.alive && e.data?.[SWARM_DEBRIS_TAG]).length + ' rocks, lessonObjects: ' +
          state.entityList.filter(e => e.alive && e.data?.lessonObject).map(e => e.data.lessonObject).join(','));
        sim.helpers.removeEntity(rock.id);
      } else {
        const rock = state.entityList.find(e => e.alive && e.data?.[SWARM_DEBRIS_TAG]
          && e.physicsBody?.mass <= 20 && e.radius >= 10 && dist(pilot.pos, e.pos) <= ROPE_REACH_WU);
        assert.ok(rock, 'a class-I throw in round ' + wave + ' among ' +
          state.entityList.filter(e => e.alive && e.data?.[SWARM_DEBRIS_TAG]).length + ' rocks');
        sim.helpers.removeEntity(rock.id);
      }
      bus.emit('run:waveCleared', { wave });
    }
  });
}

test('Foundry: rounds 6 to 9 hand over their counter even with the pile spent', t => {
  const seed = 73311;
  const sim = createSimulation({ seed, systems: [mines, survivalArena, swarmArena], updateOrder: [] });
  t.after(() => sim.dispose());
  const { state, bus } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', team: 0, isPlayer: true, radius: 14,
    pos: { x: 720, z: -980 }, vel: { x: 0, z: 0 }, hull: 300, hullMax: 300 });
  state.playerId = pilot.id;
  const run = state.run = { ...createRunState({ kind: 'survival', ruleset: 'swarm', seed }), arenaId: FOUNDRY_ARENA_ID, phase: 'active' };
  for (const wave of [6, 7, 8, 9]) {
    run.wave = wave;
    const plan = planWave({ seed, arenaId: FOUNDRY_ARENA_ID, wave, mode: 'swarm', playerOrigin: pilot.pos });
    const cast = new Set(plan.schedule.map(p => p.enemyId));
    assert.deepEqual(cast, new Set(swarmCastIdsFor(wave)), 'cast in round ' + wave);
    for (const id of cast) assert.ok(swarmCastFirstWaveFor(id) <= wave, `${id} fielded in round ${wave} before its debut`);
    assertRound6To9Words(wave, FOUNDRY_ARENA_ID);
    // The authored answer must arrive even with the gate-court pile spent.
    if (wave === 6 || wave === 7 || wave === 9) spendPile(sim, state, pilot);
    bus.emit('run:wavePlanned', { wave, plan });
    bus.emit('run:waveStarted', { wave });
    if (wave === 8) {
      state.simTime += 5.1;
      sim.registry.get('survivalArena').update(1 / 60, state);
      const drift = state.entityList.filter(e => e.type === 'mine' && e.alive && e.data.armedAt > state.simTime);
      assert.ok(drift.length > 0, 'round 8 Foundry drift mines among ' +
        state.entityList.filter(e => e.type === 'mine' && e.alive).length + ' mines');
      assert.ok(drift.every(e => dist(pilot.pos, e.pos) <= ROPE_REACH_WU), 'round 8 drift mines in reach');
    } else {
      const rock = authoredAnswerRock(state, pilot, wave);
      assert.ok(rock, `the authored '${SWARM_ANSWER_ROCK[wave]}' answer rock in Foundry round ${wave} among ` +
        state.entityList.filter(e => e.alive && e.data?.[SWARM_DEBRIS_TAG]).length + ' rocks, lessonObjects: ' +
        state.entityList.filter(e => e.alive && e.data?.lessonObject).map(e => e.data.lessonObject).join(','));
      sim.helpers.removeEntity(rock.id);
    }
    bus.emit('run:waveCleared', { wave });
  }
});
