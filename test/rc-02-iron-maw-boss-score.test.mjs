// RC-02 — the Iron Maw runs its AUTHORED score, not a stock dreadnought carrying
// a hunter trick. The `iron_maw` rotation row now wires `enemyId`+`scoreId` like every other
// capital row (FB-024), so the wave owner materializes the same one dreadnought_boss hull it
// always fielded and hands it to `capital_boss_hulk`: `capitalBoss:start` opens the fight, the
// score's orders gate its fire, the acts advance on hull thresholds, and the named beats
// (SOUNDING SHOT, PORT BATTERY, KEELBREAKER) telegraph and fire on the roster clock.
// FIX-05 — the stale wave pin moved to the current course: C01-01 (ca74e15f33) compressed the
// Pit to six champions at 5/10/15/20/25/30 (deep course fields them on decades), so the Iron
// Maw holds wave 5 — the row, hull and score are unchanged from the round-10 era this test
// was written against (the FIX-05 packet referenced 2065539416, the wing's five-ace body).
// Same seed-4242 harness as fb-024-swarm-capital-champions — the real wave owner and the real
// production ports, no stub score.

import test from 'node:test';
import assert from 'node:assert/strict';

import { applyDomainPathUpdate, createDomainDiffer } from '../src/sim/runtime/simReadModel.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { circleIntersectsBossShape, readIronMawMouth } from '../src/combat/capitalBossGeometry.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { stampAssistChain } from '../src/combat/impulseKernel.js';
import { capitalBossReadouts } from '../src/presentation/capitalBossPresentation.js';
import { combat } from '../src/systems/combat.js';
import { physics } from '../src/core/physics.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { contextualAttachmentWorlds, tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineImpacts } from '../src/systems/masslineImpacts.js';
import { masslineImpactDamage } from '../src/systems/masslineImpactDamage.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { makeBudgetApi, spawnBudget } from '../src/systems/spawnBudget.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { aiEncounter } from '../src/systems/aiEncounter.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { createProductionCapitalBossEncounters } from '../src/systems/capitalBossRuntime.js';
import { capitalOrderKey } from '../src/ai/capitalBossOrders.js';
import {
  SWARM_MIN_ARRIVAL_WU, SWARM_RULESET, swarmBossFor, bossPackagesFor, swarmCatalogIssues, swarmEligibleEnemyIds,
  SWARM_BREATH_TICKS, resetSwarmPressureState, swarmPressureSuppressing, swarmReinforceCount,
} from '../src/data/swarmMode.js';
import { requireCapitalBossEncounter } from '../src/data/encounters/capital-boss.js';
import { materializeWaveBatch, SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';
import { isMasslineObstructed } from '../src/world/asteroidField.js';
import { noteSwarmPilotAction, SWARM_SPAWN_RETRY_TICKS } from '../src/systems/swarmSafety.js';

const DT = 1 / 60;
const SEED = 4242;
const ARENA = 'helios_core';
const IRON_MAW_BEATS = new Set(requireCapitalBossEncounter('capital_boss_hulk').score.beats.map((b) => b.id));

function boot(wave) {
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
  const budget = makeBudgetApi(state);
  const spawned = [];
  const helpers = {
    spawnBudget: budget,
    routeCombatDamage(packet) { return packet; },
    spawnEntityBatch(specs, settle) {
      const group = specs.map(spec => this.spawnEntity(spec));
      settle(group);
      return group;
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
  const capSys = createProductionCapitalBossEncounters();
  capSys.init(ctx);
  return { state, bus, emitted, spawned, capSys, ctx };
}

function tick(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.tick += 1;
    h.state.simTime += DT;
    survivalWave.update(DT);
    h.capSys.update(DT);
  }
}

function planFor(wave) {
  const plan = planWave({ seed: SEED, arenaId: ARENA, wave, ruleset: SWARM_RULESET });
  assert.ok(!plan.error, `wave ${wave} plans`);
  return plan;
}

function startWave(h, wave) {
  h.bus.emit('run:wavePlanned', { wave, plan: planFor(wave) });
  h.bus.emit('run:waveStarted', { wave });
  tick(h, 2);
}

function capitalBody(h) {
  return h.spawned.find((e) => e.data && e.data.runCohort === SURVIVAL_COHORT_TAG
    && e.data.missionTag === 'capital_boss');
}
function fightStore(h) {
  return h.state.capitalBossEncounters;
}
function named(h, event) {
  return h.emitted.filter((e) => e.event === event);
}

test('the wave-5 row resolves the authored script id and the same single hull', () => {
  const boss = swarmBossFor(5);
  assert.equal(boss.id, 'iron_maw');
  assert.equal(boss.scoreId, 'capital_boss_hulk');
  assert.equal(boss.enemyId, 'dreadnought_boss', 'the Iron Maw hull def, unchanged');
  assert.equal(boss.trickId, undefined, 'a capital row never carries a hunter trick');
  assert.equal(boss.packages, undefined, 'capital rows carry enemyId, not packages');
  // The implied package is exactly what the old compositional row fielded: one elite hull.
  assert.deepEqual(bossPackagesFor(boss), [{ enemyId: 'dreadnought_boss', count: 1, role: 'elite' }]);

  const plan = planFor(5);
  const swarm = plan.swarm;
  assert.equal(swarm.bossScoreId, 'capital_boss_hulk');
  assert.equal(swarm.bossEnemyId, 'dreadnought_boss');
  assert.equal(swarm.bossTrickId, null);
  const champions = plan.packages.filter((p) => p.champion === true);
  assert.equal(champions.length, 1, 'wave 10 fields one capital hull');
  assert.equal(champions[0].enemyId, 'dreadnought_boss');
  assert.equal(champions[0].count, 1);

  // The score id must name a shipped encounter and the hull a catalog id — the validator
  // is the tripwire a typo'd wiring trips on.
  assert.equal(requireCapitalBossEncounter('capital_boss_hulk').score.name, 'IRON MAW');
  assert.ok(swarmEligibleEnemyIds(5).has('dreadnought_boss'), 'the boss hull stays prewarmed');
  assert.deepEqual(swarmCatalogIssues(), [], 'the whole swarm catalog still resolves');
});

test('the landed champion opens the Iron Maw score and the script moves', () => {
  const h = boot(5);
  startWave(h, 5);
  const boss = capitalBody(h);
  assert.ok(boss, 'the dreadnought hull is a real cohort body stamped capital_boss');
  assert.equal(boss.data.lootTableId, 'dreadnought_boss');
  assert.equal(boss.data.runWave, 5);
  assert.equal(boss.data.bountyHunt, undefined, 'no hunter trick on a capital champion');

  const start = named(h, 'capitalBoss:start');
  assert.equal(start.length, 1, 'capitalBoss:start fired exactly once');
  assert.equal(start[0].payload.encounterId, 'capital_boss_hulk');
  const fight = fightStore(h).fights[MAW_FIGHT_ID];
  assert.ok(fight, 'the fight record opened under the wave fight id');
  assert.equal(fight.encounterId, 'capital_boss_hulk');
  assert.equal(fight.bossId, boss.id);
  assert.equal(fight.targetId, h.state.playerId);

  // The score owns the hull's trigger before its first AI tick — stock fire is suppressed.
  const order = fightStore(h).orders[capitalOrderKey(boss.id)];
  assert.ok(order, 'the boss hull is under a capital order');
  assert.equal(order.scoreOwnsAttacks, true);
  assert.equal(order.suppressStockFire, true);

  // Drive through the intro (180) and act-I transition (150): the authored pattern must be
  // what telegraphs and fires — the script's own named moves, not generic AI shots.
  tick(h, 700);
  assert.equal(fight.started, true, 'the score is running on the live pair');
  assert.equal(fight.actIndex, 0, 'act I · THE BEARING is the entered act');
  const [started] = named(h, 'capitalBoss:started');
  const telegraphs = named(h, 'capitalBoss:telegraph');
  const attacks = named(h, 'capitalBoss:attack');
  assert.ok(telegraphs.length > 0, 'the script telegraphs');
  assert.equal(started?.payload.lesson, 'Rope and throw debris');
  assert.ok(h.emitted.indexOf(started) < h.emitted.indexOf(telegraphs[0]),
    'the pilot receives the throw hint before the sounding shot');
  assert.ok(attacks.length > 0, 'the script fires authored beats');
  const beatIds = new Set([...telegraphs, ...attacks].map((e) => e.payload.beatId));
  assert.ok(beatIds.size > 0 && [...beatIds].every((id) => IRON_MAW_BEATS.has(id)),
    `every move is an Iron Maw beat, saw ${[...beatIds].join(', ')}`);
  assert.ok(beatIds.has('sounding_shot'), 'the lesson shot is the opener the score authored');
  assert.ok(fight.telemetry.casts > 0, 'the fight ledger counts real casts');
});

function advanceToFirstMawHeavyTell(h) {
  const fight = fightStore(h).fights[MAW_FIGHT_ID];
  for (let i = 0; i < 650 && fight.recovery?.beatId !== 'sounding_shot'; i++) tick(h);
  assert.equal(fight.recovery?.beatId, 'sounding_shot');
  tick(h, fight.nextAt - fight.clock);
  return fight;
}

test('the first heavy warning waits for the normal reserved Dart admission after a wipe break', (t) => {
  resetSwarmPressureState();
  t.after(() => resetSwarmPressureState());
  const h = boot(5);
  h.state.run.retireToken = 1;
  t.after(() => h.capSys.destroy());
  startWave(h, 5);
  const fight = advanceToFirstMawHeavyTell(h);
  const warnings = () => named(h, 'capitalBoss:telegraph').filter(e => e.payload.beatId === 'port_battery');
  const receipts = () => named(h, 'run:waveMaterialized').filter(e => e.payload.mawSupply);
  assert.equal(swarmReinforceCount(3), 0, 'a real replenishment deficit earns a wipe break');
  assert.equal(swarmPressureSuppressing(), true);
  tick(h, 12);
  assert.equal(warnings().length, 0, 'the heavy warning cannot spend its lead while the reserve is held');
  assert.equal(receipts().length, 0, 'the arrival respects the earned wipe break');

  for (let i = 0; i <= SWARM_BREATH_TICKS + SWARM_SPAWN_RETRY_TICKS && !warnings().length; i++) tick(h);
  assert.equal(swarmPressureSuppressing(), false);
  const admission = receipts()[0];
  const warning = warnings()[0];
  assert.ok(admission && warning, 'the normal gate admits the reserve and the held beat starts');
  assert.equal(receipts().length, 1);
  assert.ok(h.emitted.indexOf(admission) < h.emitted.indexOf(warning), 'the exact life exists before the first warning');
  assert.equal(admission.payload.mawSupply.runToken, 1);
  assert.equal(admission.payload.mawSupply.bossId, fight.bossId);
  const body = h.state.entities.get(admission.payload.mawSupply.entityId);
  assert.equal(body?.data?.lootTableId, 'detonator_dart');
  assert.equal(body?.alive, true);
  const beat = requireCapitalBossEncounter(fight.encounterId).score.beats.find(b => b.id === 'port_battery');
  assert.equal(warning.payload.fireAt - warning.payload.startedAt, beat.tellTicks, 'the warning keeps its full authored lead');

  h.bus.emit('run:ended', { reason: 'retry' });
  assert.equal(fightStore(h).fights[MAW_FIGHT_ID], undefined, 'retiring the run clears the old request and receipt');
  h.state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
  Object.assign(h.state.run, { arenaId: ARENA, wave: 5, phase: 'active', retireToken: 2 });
  resetSwarmPressureState();
  const missing = structuredClone(planFor(5));
  missing.schedule = missing.schedule.filter(entry => !entry.staged);
  h.bus.emit('run:wavePlanned', { wave: 5, plan: missing });
  h.bus.emit('run:waveStarted', { wave: 5 });
  tick(h, 2);
  const retryFight = advanceToFirstMawHeavyTell(h);
  const priorWarnings = warnings().length;
  tick(h);
  h.bus.emit('run:waveMaterialized', admission.payload);
  assert.equal(retryFight.mawSupplyAdmission, undefined);
  const timeout = SWARM_BREATH_TICKS + SWARM_SPAWN_RETRY_TICKS + 1;
  tick(h, timeout - 1);
  assert.equal(warnings().length, priorWarnings, 'an obsolete receipt cannot admit a cast in a Retry');
  tick(h);
  assert.equal(warnings().length, priorWarnings + 1, 'an unavailable reserve cannot stall this fight');
  assert.equal(receipts().some(e => e.payload.mawSupply.runToken === 2), false);
  for (let i = 0; i < 630 && !named(h, 'capitalBoss:telegraph').some(e => e.payload.beatId === 'starboard_battery'); i++) tick(h);
  assert.ok(named(h, 'capitalBoss:telegraph').some(e => e.payload.beatId === 'starboard_battery'),
    'later heavy attacks do not repeat the admission wait');
});

test('the reserved Dart seats outside the arrival floor along a legal latch lane', (t) => {
  const stock = boot(5);
  const req = { ownerId: 'survival-wave:5', seed: SEED, wave: 5, enemyId: 'detonator_dart', count: 1,
    swarm: true, gateGroup: 'sw', distance: SWARM_MIN_ARRIVAL_WU, packageIndex: 2, batchIndex: 2 };
  const stockId = materializeWaveBatch(stock.ctx, req).spawnedIds[0];
  const stockDart = stock.state.entities.get(stockId);
  assert.ok(stockDart, 'stock produced a real Dart candidate');
  const h = boot(5);
  t.after(() => { stock.capSys.destroy(); h.capSys.destroy(); });
  const player = h.state.entities.get(h.state.playerId);
  h.ctx.helpers.spawnEntity({ type: 'asteroid', radius: 32, mass: 120, collides: true,
    pos: { x: stockDart.pos.x * 0.5, z: stockDart.pos.z * 0.5 } });
  const blocked = target => isMasslineObstructed({ state: h.state, player, target,
    ...contextualAttachmentWorlds(player, target, target.pos) });
  assert.equal(blocked({ ...stockDart, id: null }), true, 'the rock intersects the stock line while leaving the stock hull seat clear');
  const receipt = materializeWaveBatch(h.ctx, { ...req, requireClearMassline: true });
  assert.equal(receipt.admitted, 1, 'the legal search admits exactly the one owed hull');
  const dart = h.state.entities.get(receipt.spawnedIds[0]);
  assert.equal(blocked(dart), false);
  assert.ok(Math.hypot(dart.pos.x - player.pos.x, dart.pos.z - player.pos.z) >= SWARM_MIN_ARRIVAL_WU);
  assert.deepEqual(dart.data.detonator, stockDart.data.detonator);
});

test('the Iron Maw bow avoids the locked broadside and recovery opens a mass window', () => {
  const capital = createProductionCapitalBossEncounters();
  const sim = createSimulation({ seed: SEED, systems: [spawnBudget, combat, survivalWave, capital] });
  try {
    const { state, bus, helpers } = sim;
    state.mode = 'flight';
    state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
    Object.assign(state.run, { arenaId: ARENA, wave: 5, phase: 'active' });
    const player = sim.spawn({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, hull: 200, hullMax: 200, radius: 8 });
    state.playerId = player.id;
    noteSwarmPilotAction(state);

    let tell, attack, recovery;
    bus.on('capitalBoss:telegraph', event => { if (event.beatId === 'port_battery' && event.locked) tell = event; });
    bus.on('capitalBoss:attack', event => { if (event.beatId === 'port_battery') attack = event; });
    bus.on('capitalBoss:recovery', event => { if (event.beatId === 'port_battery') recovery = event; });
    const plan = planFor(5);
    assert.ok(plan.packages.some(row => row.enemyId === 'detonator_dart'), 'the room still supplies the authored darts');
    bus.emit('run:wavePlanned', { wave: 5, plan });
    bus.emit('run:waveStarted', { wave: 5 });
    const scores = sim.registry.get('capitalBossEncounters');
    const wave = sim.registry.get('survivalWave');
    const kernel = sim.registry.get('combat').kernel;
    const step = () => {
      state.tick++;
      state.simTime += DT;
      kernel.prePhysics(DT);
      wave.update(DT, state);
      scores.update(DT, state);
    };
    step(); step();
    const boss = state.entityList.find(entity => entity.data?.missionTag === 'capital_boss');
    assert.equal(boss?.data?.lootTableId, 'dreadnought_boss');
    const response = () => state.combat.entities[boss.id].physicsResponse.massScale;
    const shot = () => helpers.routeCombatDamage({
      attackerId: player.id, targetId: boss.id, packet: scalarHitToDamagePacket({ damage: 12 }),
      origin: { kind: 'weapon', id: 'pulse' },
    });
    Object.assign(player.pos, { x: boss.pos.x + 120, z: boss.pos.z });
    const normal = shot();
    assert.ok(normal.totalApplied > 0, 'ordinary fire can damage the boss immediately');
    for (let i = 0; i < 1200 && !tell; i++) step();
    assert.match(tell?.counter, /Leave the port wedge/);
    const wedge = tell.shapes[0];
    const atBearing = heading => ({ x: wedge.x + Math.cos(heading) * 120, z: wedge.z + Math.sin(heading) * 120 });
    assert.ok(circleIntersectsBossShape(atBearing(wedge.heading), player.radius, wedge));
    const bow = atBearing(boss.rot);
    assert.equal(circleIntersectsBossShape(bow, player.radius, wedge), false);
    Object.assign(player.pos, bow);
    const beforeAttack = player.hull;
    assert.equal(shot().totalApplied, normal.totalApplied);
    assert.equal(response(), 1);
    for (let i = 0; i < 300 && !recovery; i++) step();
    assert.deepEqual(attack?.shapes, tell.shapes, 'the locked warning uses the live shot geometry');
    assert.equal(player.hull, beforeAttack, 'the bow stays clear while the battery fires');
    assert.deepEqual(recovery?.exposure, { status: 'status_unmoored', durationTicks: 450 });

    step();
    assert.equal(response(), 0.3, 'the combat owner applies the lighter recovery window');
    assert.equal(shot().totalApplied, normal.totalApplied, 'recovery does not gate ordinary damage');
    for (let i = 0; i < 450; i++) step();
    assert.equal(response(), 1, 'the window closes on the authored status clock');
  } finally { sim.dispose(); }
});

test('a rock let go away from Iron Maw leaves it intact and a physical recovery hit pays once', async (t) => {
  const capital = createProductionCapitalBossEncounters();
  const sim = createSimulation({ seed: SEED, systems: [spawnBudget, physics, combat, survivalWave, masslineThrow, capital] });
  try {
    const { state, bus } = sim;
    state.mode = 'flight';
    state.settings.gameplay.physicsBackend = 'rapier-dynamic';
    state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
    Object.assign(state.run, { arenaId: ARENA, wave: 5, phase: 'active' });
    const player = sim.spawn({
      type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
      radius: 12, mass: 90, hull: 200, hullMax: 200, data: { defId: 'ship_hornet' },
    });
    state.playerId = player.id;
    noteSwarmPilotAction(state);
    const bodies = sim.registry.get('physics');
    const kernel = sim.registry.get('combat').kernel;
    const wave = sim.registry.get('survivalWave');
    const scores = sim.registry.get('capitalBossEncounters');
    let recovery;
    bus.on('capitalBoss:recovery', (event) => { if (event.beatId === 'port_battery') recovery = event; });
    bus.emit('run:wavePlanned', { wave: 5, plan: planFor(5) });
    bus.emit('run:waveStarted', { wave: 5 });
    function step(withPhysics = false) {
      state.tick++;
      state.simTime += DT;
      kernel.prePhysics(DT);
      if (withPhysics) bodies.update(DT, state);
      wave.update(DT, state);
      scores.update(DT, state);
    }
    step(); step();
    const boss = state.entityList.find((entity) => entity.data?.missionTag === 'capital_boss');
    assert.equal(boss?.data.lootTableId, 'dreadnought_boss');
    const hits = [];
    bus.on('combat:damage', (event) => {
      if (event.targetId === boss.id && (event.origin?.kind === 'thrown_mass'
          || event.origin?.kind === 'iron_maw_hull')) {
        hits.push({ tick: state.tick, kind: event.origin.kind, part: event.origin.subsystemId ?? null });
      }
    });
    let release;
    bus.on('massline:throw', (event) => { release = event; });
    const range = Math.hypot(boss.pos.x, boss.pos.z);
    const away = { x: -boss.pos.x / range, z: -boss.pos.z / range };
    const rock = sim.spawn({
      type: 'asteroid', pos: { x: away.x * 50, z: away.z * 50 }, vel: { x: away.x * 120, z: away.z * 120 },
      radius: 15, mass: 50, hull: 200, hullMax: 200, data: {},
    });
    assert.equal(await bodies.prepareBackend(state), true);
    // Owner ruling 2026-12-13: the Rope only lets go. The line is cut through the attachment owner
    // and the tether owner's cut receipt announces the release; the rock keeps its own velocity.
    function throwRock() {
      const made = kernel.attachments.create({ defId: 'tether_standard', ownerId: player.id, targetId: rock.id });
      assert.equal(made.ok, true, made.reason);
      Object.assign(state.player.tether ??= {}, { active: true, targetId: rock.id, attachmentId: made.attachment.id });
      const before = { x: rock.vel.x, z: rock.vel.z };
      assert.equal(kernel.attachments.cut(made.attachment.id, player.id, 'tether_cut')?.ok, true);
      bus.emit('tether:cut', { targetId: rock.id, attachmentId: made.attachment.id });
      assert.equal(release.payloadId, rock.id);
      assert.deepEqual({ x: rock.vel.x, z: rock.vel.z }, before, 'letting go adds nothing to the rock');
      state.player.tether.active = false;
    }
    for (let i = 0; i < 1200 && !recovery; i++) step();
    assert.equal(recovery?.beatId, 'port_battery');
    step(true);
    assert.equal(state.combat.entities[boss.id].physicsResponse.massScale, 0.3);
    const startingShield = boss.shield;
    const startingHull = boss.hull;
    throwRock();
    for (let i = 0; i < 5; i++) step(true);
    assert.equal(hits.length, 0, 'a release directly away from the boss leaves its parts alone');
    assert.equal(boss.shield, startingShield);

    const bow = { x: Math.cos(boss.rot), z: Math.sin(boss.rot) };
    const startDistance = boss.radius * 2.2 + rock.radius + 16;
    Object.assign(rock.pos, { x: boss.pos.x + bow.x * startDistance, z: boss.pos.z + bow.z * startDistance });
    Object.assign(rock.vel, { x: -bow.x * 160, z: -bow.z * 160 });
    Object.assign(player.pos, { x: rock.pos.x + bow.z * 60, z: rock.pos.z - bow.x * 60 });
    step(true);
    let impact;
    bus.on('physics:impact', (event) => {
      if (event.backend === 'rapier-dynamic' && [event.aId, event.bId].includes(boss.id)
          && [event.aId, event.bId].includes(rock.id) && event.causalActorId === rock.id) {
        impact ??= { tick: event.tick, massScale: state.combat.entities[boss.id].physicsResponse.massScale };
      }
    });
    throwRock();
    assert.equal(hits.length, 0, 'the on-target release still waits for physical contact');
    for (let i = 0; i < 54; i++) step(true);
    assert.ok(impact, 'Rapier settles the live rock against the same boss');
    assert.equal(impact.massScale, 0.3, 'the native hit lands during the visible recovery opening');
    assert.deepEqual(hits, [{ tick: impact.tick, kind: 'iron_maw_hull', part: null }],
      'one contact pays one closed-jaw hull bite per throw, not a repeated subsystem strike');
    assert.ok(boss.hull < startingHull, 'the closed-jaw bite is real hull loss');
  } finally { sim.dispose(); }
});

test('the shared jaw consumes ordinary throws, spent Darts, and live Darts across its openings', async (t) => {
  for (const { enemyId, spent, lethal = false, opening = 'recovery' } of [
    { enemyId: 'wasp_swarmer', spent: false },
    { enemyId: 'detonator_dart', spent: false },
    { enemyId: 'detonator_dart', spent: true },
    { enemyId: 'detonator_dart', spent: false, lethal: true },
    { enemyId: 'detonator_dart', spent: false, opening: 'stun' },
    { enemyId: 'detonator_dart', spent: false, opening: 'stuck' },
  ]) {
    const sim = createSimulation({ seed: SEED, systems: [
      spawnBudget, physics, combat, impulseCharges, survivalWave, tetherGameplay,
      masslineImpacts, masslineThrow, masslineImpactDamage, createProductionCapitalBossEncounters(),
    ] });
    try {
      const { state, bus, registry } = sim;
      const differ = createDomainDiffer();
      const mirror = new Map();
      const paintedState = () => {
        for (const update of differ.diff(state, state.tick).updates) {
          applyDomainPathUpdate(mirror, update, new WeakSet());
        }
        return {
          run: mirror.get('run'), capitalBossEncounters: mirror.get('capitalBossEncounters'),
          player: mirror.get('player'), combat: mirror.get('combat'), masslineAcquisition: mirror.get('masslineAcquisition'),
          entities: state.entities, playerId: state.playerId, simTime: state.simTime,
        };
      };
      state.mode = 'flight';
      state.settings.gameplay.physicsBackend = 'rapier-dynamic';
      state.input.actions = {};
      state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, seed: SEED });
      Object.assign(state.run, { arenaId: ARENA, wave: 5, phase: 'active' });
      const player = sim.spawn({
        type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
        radius: 12, mass: 90, hull: 200, hullMax: 200, data: { defId: 'ship_hornet' },
      });
      state.playerId = player.id;
      noteSwarmPilotAction(state);
      const bodies = registry.get('physics');
      const charges = registry.get('impulseCharges');
      const tether = registry.get('tetherGameplay');
      const swings = registry.get('masslineImpacts');
      const thrower = registry.get('masslineThrow');
      const wave = registry.get('survivalWave');
      const scores = registry.get('capitalBossEncounters');
      const kernel = registry.get('combat').kernel;
      const step = (flight = false) => {
        state.tick++;
        state.simTime += DT;
        kernel.prePhysics(DT);
        if (flight) {
          for (const entity of state.entityList) {
            entity.prevPos.copy(entity.pos);
            entity.prevRot = entity.rot;
          }
          charges.update(DT, state);
          bodies.update(DT, state);
          tether.update(DT, state);
          swings.update(DT, state);
          thrower.update(DT, state);
        }
        wave.update(DT, state);
        scores.update(DT, state);
        bus.flush();
      };
      let latch, release, recovery;
      const blasts = [];
      const swallows = [];
      const whipHits = [];
      bus.on('tether:latched', (event) => { latch = event; });
      bus.on('massline:throw', (event) => { release = event; });
      bus.on('capitalBoss:recovery', (event) => { if (event.beatId === 'port_battery') recovery = event; });
      bus.on('detonator:detonated', (event) => blasts.push(event));
      bus.on('capitalBoss:mawSwallowed', (event) => swallows.push(event));
      bus.on('tether:whipImpact', (event) => whipHits.push(event));
      const darts = () => state.entityList.filter((entity) => entity.data?.lootTableId === 'detonator_dart');
      bus.emit('run:wavePlanned', { wave: 5, plan: planFor(5) });
      bus.emit('run:waveStarted', { wave: 5 });
      let body;
      for (let i = 0; i < 300 && !body; i++) {
        step();
        body = state.entityList.find((entity) => entity.data?.lootTableId === enemyId);
      }
      assert.ok(body?.alive);
      assert.equal(darts().length, 4, 'one scheduled Dart is held for the first heavy tell');
      assert.equal(await bodies.prepareBackend(state), true);
      state.input.aimIntentActive = true;
      state.input.aimWorld = { ...body.pos };
      tether.update(DT, state);
      assert.equal(state.masslineAcquisition.selected.targetId, body.id);
      state.input.actions.tetherFire = true;
      step(true);
      state.input.actions.tetherFire = false;
      step(true);
      assert.equal(latch?.targetId, body.id);
      assert.equal(readIronMawMouth(state), null, 'the aperture is closed before the heavy broadside');
      for (let i = 0; i < 1200 && !recovery; i++) step();
      const expectedCounter = 'Throw anything in.';
      assert.equal(recovery?.mouthLine, `Jaw open. ${expectedCounter}`);
      assert.ok(darts().length >= 5, 'the staged Dart arrives by the opening');

      // Put the normally acquired body on a valid incoming line to isolate the outcome.
      let mouth = readIronMawMouth(state);
      const { boss, fight, forwardX, forwardZ } = mouth;
      assert.equal(mouth.radius, 30, 'W-2 2026-12-06: the mouth is radius 30, refit to the 28-radius body');
      assert.ok(Math.abs(Math.hypot(mouth.x - boss.pos.x, mouth.z - boss.pos.z) - 58) < 1e-8, 'W-2 2026-12-06: its centre is 58 ahead, so its near edge is the bow');
      const facade = paintedState();
      const painted = readIronMawMouth(facade);
      assert.deepEqual([painted?.x, painted?.z, painted?.radius], [mouth.x, mouth.z, mouth.radius],
        'the worker publishes the same live aperture the throw owner uses');
      assert.equal(capitalBossReadouts(facade)[0]?.move?.counter, expectedCounter,
        'the mirrored attachment life gives the same instruction as the authoritative recovery');
      if (spent) {
        // Mark the Dart spent through the owner's own ledger. The line-held fuse is deliberately
        // inert (detonator-dart.test pins that), so this is the state a Dart leaves behind after
        // its one blast; the swallow must then pay the 10% wreck row, not the live-Dart 25%.
        charges._detonatedEnts.add(body);
        assert.equal(charges.isDetonatorSpent(body), true);
        assert.ok(body.alive && state.player.tether.targetId === body.id);
        assert.equal(capitalBossReadouts(state)[0]?.move?.counter, expectedCounter);
        assert.equal(capitalBossReadouts(paintedState())[0]?.move?.counter, expectedCounter);
      }
      if (opening !== 'recovery') {
        fight.recovery = null;
        if (opening === 'stun') {
          fight.mawStunUntil = fight.clock + IRON_MAW.swarmMouth.keelbreakerStunTicks;
          fight.nextAt = fight.mawStunUntil;
        } else {
          fight.clock = IRON_MAW.swarmMouth.stuckOpenTicks;
          fight.nextAt = fight.clock + IRON_MAW.swarmMouth.openTicks;
        }
        mouth = readIronMawMouth(state);
        assert.equal(mouth?.jawOpen, false);
        assert.equal(mouth?.stunnedOpen, opening === 'stun');
        assert.equal(mouth?.stuckOpen, opening === 'stuck');
      }
      const previousStunEnd = fight.mawStunUntil;
      const previousRecoveryEnd = fight.nextAt;
      const openedRecovery = fight.recovery;
      const previousRecoveryDuration = openedRecovery?.durationTicks;
      if (lethal) boss.hull = boss.hullMax * 0.25;
      const incomingSpeed = 160;
      // W-2 2026-12-06: the body starts on the far rim of the refit mouth (58 + 30 ahead), the same
      // 'already at the lip' place 110 was for the old 70/40 mouth, so the lethal row swallows before the act change.
      const startAhead = IRON_MAW.swarmMouth.centerAhead + IRON_MAW.swarmMouth.radius;
      Object.assign(body.pos, { x: boss.pos.x + startAhead * forwardX, z: boss.pos.z + startAhead * forwardZ });
      Object.assign(body.vel, { x: -incomingSpeed * forwardX, z: -incomingSpeed * forwardZ });
      Object.assign(player.pos, { x: body.pos.x + 126 * forwardZ, z: body.pos.z - 126 * forwardX });
      state.input.aimWorld = { x: mouth.x, z: mouth.z };
      state.input.actions.throwTap = true;
      thrower.update(DT, state);
      state.input.actions.throwTap = false;
      assert.equal(release?.payloadId, body.id);
      assert.equal(release.mode, 'snap');
      assert.equal(release.prediction.onSolution, true);
      assert.equal(release.aimSynthetic, true, 'the shared jaw geometry drives throw prediction');
      assert.equal(blasts.length, 0, 'release alone never spends the Dart');
      assert.doesNotThrow(() => {
        for (let i = 0; i < 100 && body.alive; i++) step(true);
      });
      assert.equal(whipHits.some((event) => event.targetId === body.id && event.victimId === boss.id), false);
      const liveDart = enemyId === 'detonator_dart' && !spent;
      assert.equal(blasts.length, 0, 'the swallowed Dart does not also strike through blast damage');
      assert.equal(body.alive, false, 'the swallow commits the Dart removal');
      const meals = swallows.filter(event => event.bodyId === body.id);
      assert.equal(meals.length, 1);
      assert.equal(meals[0].credit, 'full', 'a body released from the player\'s Line is the full feed');
      assert.ok(Math.abs(meals[0].damage - boss.hullMax * (lethal ? 0.25 : (liveDart ? 0.25 : 0.10) * 3)) < 1e-8);
      if (lethal) {
        step(true);
        assert.equal(swallows.filter(event => event.bodyId === meals[0].bodyId).length, 1);
        assert.equal(boss.hull, 0);
        assert.equal(boss.alive, false);
        assert.equal(fight.terminal, 'victory');
        assert.equal(fight.recovery, null);
        assert.equal(fight.nextAt, previousRecoveryEnd);
        assert.equal(openedRecovery.durationTicks, previousRecoveryDuration);
        assert.equal(readIronMawMouth(state), null);
        continue;
      }
      // A triple feed can advance the score to its next act immediately.
      if (fight.phase !== 'recovery' || (opening === 'recovery' && fight.recovery !== openedRecovery)) continue;
      if (opening !== 'recovery') {
        const extension = opening === 'stun' ? IRON_MAW.swarmMouth.liveDartExtensionTicks : 0;
        assert.equal(fight.mawStunUntil, opening === 'stun' ? previousStunEnd + extension : previousStunEnd);
        assert.equal(fight.nextAt, previousRecoveryEnd + extension);
        assert.equal(fight.phase, 'recovery');
        assert.equal(fight.recovery, null);
        assert.equal(readIronMawMouth(state)?.stuckOpen, opening === 'stuck');
        assert.equal(readIronMawMouth(state)?.stunnedOpen, opening === 'stun');
        continue;
      }
      assert.equal(fight.nextAt, previousRecoveryEnd + (liveDart ? 120 : 0));
      assert.ok(readIronMawMouth(paintedState()), 'eating does not close the jaw');

      if (enemyId === 'wasp_swarmer') {
        // Two laterally shoved bodies cross the jaw in one step. Neither body ever touched the Line.
        const jaw = readIronMawMouth(state);
        const shove = (data, speed = 8000) => {
          const payload = sim.spawn({ type: 'asteroid', mass: 20, radius: 8,
            pos: { x: jaw.x + jaw.forwardZ * speed * DT * 0.5, z: jaw.z - jaw.forwardX * speed * DT * 0.5 },
            data });
          payload.prevPos.set(jaw.x - jaw.forwardZ * speed * DT * 0.5, 0, jaw.z + jaw.forwardX * speed * DT * 0.5);
          return payload;
        };
        const slag = shove({});
        const plate = shove({ capitalPlate: { plateId: 'fixture_plate' } });
        const creeping = shove({}, 79);
        boss.prevPos.copy(boss.pos);
        boss.prevRot = boss.rot;
        swings.update(DT, state);
        swings.update(DT, state);
        assert.deepEqual(swallowBites(swallows, [slag, plate]), [0, 0]);
        assert.ok(!slag.alive && !plate.alive && creeping.alive, 'swept crossings are eaten without a Line at drift credit (zero damage); slow bodies stay');

        const stationary = shove({ ironMawSlug: true }, 0);
        boss.prevPos.set(boss.pos.x - 100 * jaw.forwardX, 0, boss.pos.z - 100 * jaw.forwardZ);
        swings.update(DT, state);
        assert.ok(stationary.alive && creeping.alive, 'the Maw passing over slow bodies does not supply their intake speed');
        assert.deepEqual(swallowBites(swallows, [stationary, creeping]), []);
      }
    } finally { sim.dispose(); }
  }
});

function bootOpenMawCredit() {
  const h = boot(5);
  const boss = {
    id: 900, alive: true, type: 'ship', pos: { x: 0, z: 0 }, prevPos: { x: 0, z: 0 },
    vel: { x: 0, z: 0 }, rot: 0, prevRot: 0, radius: 28, mass: 420,
    hull: 680, hullMax: 680, occupantGeneration: 1,
    data: { lootTableId: 'dreadnought_boss' },
  };
  h.state.entities.set(boss.id, boss);
  h.state.entityList.push(boss);
  fightStore(h).fights[MAW_FIGHT_ID] = {
    fightId: MAW_FIGHT_ID, mode: 'swarm', wave: 5, encounterId: 'capital_boss_hulk', bossId: boss.id,
    terminal: null, bossKilled: false, suspended: false, phase: 'recovery', clock: 10,
    recovery: { beatId: 'port_battery', startedAt: 10, durationTicks: 300 },
    nextAt: 310, wings: {},
  };
  const routed = [];
  h.ctx.helpers.routeCombatDamage = (request) => {
    routed.push(request);
    return { hullDamage: request.packet.channels.kinetic };
  };
  h.ctx.helpers.removeEntity = (id) => {
    const entity = h.state.entities.get(id);
    if (!entity || entity.alive === false) return false;
    entity.alive = false;
    h.state.entities.delete(id);
    return true;
  };
  h.state.player = h.state.player || {};
  const mouth = readIronMawMouth(h.state);
  assert.ok(mouth, 'the authored aperture is open for the intake credit fixture');
  return { ...h, boss, mouth, routed, fight: fightStore(h).fights[MAW_FIGHT_ID] };
}

function mawCrossingBody(h, data = {}) {
  const { mouth } = h;
  const id = h.state.nextEntityId++;
  const body = {
    id, alive: true, type: 'asteroid', mass: 20, radius: 8, occupantGeneration: 1,
    pos: { x: mouth.x - mouth.forwardX * 2, z: mouth.z - mouth.forwardZ * 2 },
    prevPos: { x: mouth.x + mouth.forwardX * 2, z: mouth.z + mouth.forwardZ * 2 },
    vel: { x: -mouth.forwardX * 120, z: -mouth.forwardZ * 120 },
    data,
  };
  h.state.entities.set(id, body);
  h.state.entityList.push(body);
  return body;
}

function swallowCreditFixture(bodySetup = null, data = {}) {
  const h = bootOpenMawCredit();
  const body = mawCrossingBody(h, data);
  if (bodySetup) bodySetup(h, body);
  const before = { durationTicks: h.fight.recovery.durationTicks, nextAt: h.fight.nextAt };
  h.capSys.scanSwarmMawIntake(DT);
  const event = named(h, 'capitalBoss:mawSwallowed').at(-1)?.payload;
  return { ...h, body, event, before };
}

test('Maw intake credit: drift is eaten for nothing, never extends the jaw, and owns no kill', () => {
  const h = swallowCreditFixture(null, { detonator: true });
  assert.equal(h.event?.bite, 'liveDart');
  assert.equal(h.event?.credit, 'none');
  assert.equal(h.event?.rootVerb, null);
  assert.equal(h.event?.damage, 0, 'W2-MAW-CREDIT: drift deals the Maw no hull damage');
  assert.equal(h.routed.length, 0, 'drift routes no damage packet at all');
  assert.equal(h.fight.recovery.durationTicks, h.before.durationTicks, 'drift does not extend the open jaw');
  assert.equal(h.fight.nextAt, h.before.nextAt);
  assert.equal(named(h, 'toast').length, 0, 'drift earns no Kiln lesson line');
  assert.equal(h.body.alive, false, 'the jaw still eats the drifting body');
});

test('Maw intake credit: a weapon-hit feed pays 0.35 and keeps its player chain', () => {
  const h = swallowCreditFixture((hh, body) => {
    stampAssistChain(body, {
      rootActorId: hh.state.playerId, rootVerb: 'weapon_hit',
      startedAt: hh.state.simTime, startedTick: hh.state.tick, hops: 0,
    });
  }, { ironMawSlug: true });
  assert.equal(h.event?.bite, 'slugOrSlag');
  assert.equal(h.event?.credit, 'shot');
  assert.equal(h.event?.rootVerb, 'weapon_hit');
  assert.equal(h.event?.damage, h.boss.hullMax * 0.14 * 0.35, 'a shot-in slug is 4.9% of the bar');
  assert.equal(h.routed[0]?.attackerId, h.state.playerId, 'the shot-in body remains the player\'s damage');
});

test('Maw intake credit: a latched feed pays full even after a weapon-hit stamp', () => {
  const h = swallowCreditFixture((hh, body) => {
    stampAssistChain(body, {
      rootActorId: hh.state.playerId, rootVerb: 'weapon_hit',
      startedAt: hh.state.simTime, startedTick: hh.state.tick, hops: 0,
    });
    hh.state.player.tether = { active: true, targetId: body.id, attachmentId: 'line-fixture' };
  }, { capitalPlate: { plateId: 'fixture_plate' } });
  assert.equal(h.event?.bite, 'palletOrPlate');
  assert.equal(h.event?.credit, 'full');
  assert.equal(h.event?.rootVerb, 'weapon_hit', 'the freshest chain is reported while the Line decides credit');
  assert.equal(h.event?.damage, h.boss.hullMax * 0.20, 'a latched pallet is the full 20% feed');
  assert.equal(h.routed[0]?.attackerId, h.state.playerId);
});

function swallowBites(swallows, bodies) {
  return swallows.filter(event => bodies.some(body => body.id === event.bodyId)).map(event => event.damage);
}

test('the act structure is the authored one: act II calls the maw screen wing', () => {
  const h = boot(5);
  startWave(h, 5);
  const boss = capitalBody(h);
  tick(h, 400);
  const fight = fightStore(h).fights[MAW_FIGHT_ID];
  assert.equal(fight.started, true);

  // Push the hull under act II's authored threshold — II · THE BROKEN RUDDER requests the
  // warden screen the score wrote for itself.
  const plannedBeforeScreen = survivalWave._plannedBodies;
  boss.hull = Math.floor(boss.hullMax * 0.5);
  tick(h, 40);
  assert.equal(fight.actIndex, 1, 'act II entered on the hull threshold');
  const wings = named(h, 'capitalBoss:wingRequested');
  assert.ok(wings.length > 0, 'the score requested its screen');
  assert.equal(wings[0].payload.wing.id, 'maw_screen');

  // The wing materializes through the survival port as real run-cohort bodies.
  const joins = named(h, 'survivalWave:cohortJoined');
  assert.ok(joins.length > 0, 'wing members were registered into the wave cohort');
  const memberIds = joins.flatMap((e) => e.payload.ids);
  assert.equal(memberIds.length, 2, 'the maw screen is the authored two-ship wedge');
  assert.equal(survivalWave._plannedBodies, plannedBeforeScreen + 2,
    'the screen joins the visible round count instead of holding the round open at zero left');
});

test('pressure calls one whole Maw screen, gated until ingress and counted through wave clear', () => {
  const h = boot(5);
  const { helpers } = h.ctx;
  aiPorts.init(h.ctx);
  aiEncounter.init(h.ctx);
  startWave(h, 5);
  tick(h, 300);
  const boss = capitalBody(h);
  const fight = fightStore(h).fights[MAW_FIGHT_ID];
  assert.equal(fight.actIndex, 0);
  const budget = helpers.spawnBudget;
  const maximum = budget.max();
  const owner = 'survival-wave:5';
  const occupied = budget.request(budget.available() - 1, owner);
  assert.equal(helpers.capitalScreen().available, false);
  assert.equal(helpers.callCapitalScreen('maw_screen', () => assert.fail('short reserve')), null);
  assert.equal(fight.wings.maw_screen, undefined);
  budget.releaseSome(owner, occupied);
  const screen = helpers.capitalScreen();
  assert.equal(screen.available, true);
  assert.equal(budget.max(), maximum);
  const calledAt = fight.clock;
  helpers.aiEncounter.issue({ type: 'request_reinforcement', tick: h.state.tick, packageId: screen.packageId });
  aiEncounter.update(DT, h.state);
  const wing = fight.wings.maw_screen;
  assert.equal(wing.readyAt, calledAt + 180);
  assert.equal(named(h, 'ai:reinforcementScheduled')[0].payload.reserved, 2);
  assert.deepEqual(named(h, 'ai:reinforcementSpawned').map(e => e.payload.typeId), ['pd_screen_escort', 'reaver_pirate']);
  assert.deepEqual(named(h, 'survivalWave:cohortJoined').flatMap(e => e.payload.ids), wing.ids);
  assert.ok(wing.ids.every(id => budget.ownerForEntity(id) === owner));
  const armed = () => wing.ids.filter(id => !fightStore(h).orders[capitalOrderKey(id)].suppressStockFire);
  boss.hull = Math.floor(boss.hullMax * 0.5);
  for (let i = 0; i < 180; i++) {
    assert.equal(armed().length, 0);
    assert.equal(helpers.capitalScreen().inbound, 2);
    tick(h);
  }
  assert.equal(helpers.capitalScreen().inbound, 0);
  assert.equal(fight.actIndex, 1);
  assert.equal(named(h, 'capitalBoss:wingRequested').length, 1, 'act II cannot call the pressure screen twice');
  for (let i = 0; i < 600 && !armed().length; i++) tick(h);
  assert.equal(fight.phase, 'recovery');
  assert.equal(armed().length, 1, 'one recovery token belongs to the wing');
  for (const entity of h.spawned) {
    if (entity.data?.runCohort !== SURVIVAL_COHORT_TAG || !entity.alive) continue;
    entity.hull = 0;
    entity.alive = false;
    h.bus.emit('entity:killed', { id: entity.id, killerId: h.state.playerId });
    h.bus.emit('entity:destroyed', { id: entity.id });
  }
  tick(h, 6);
  assert.equal(named(h, 'run:waveCleared').length, 1);
  assert.equal(named(h, 'run:waveCleared')[0].payload.survivors, 0);
});

test('killing the champion resolves the score as a victory, not a disappearance', () => {
  const h = boot(5);
  startWave(h, 5);
  const boss = capitalBody(h);
  tick(h, 200);

  boss.alive = false;
  boss.hull = 0;
  h.bus.emit('entity:killed', { id: boss.id });
  tick(h, 3);
  const fight = fightStore(h).fights[MAW_FIGHT_ID];
  assert.equal(fight.terminal, 'victory', 'champion death is the score\u2019s authored ending');

  h.bus.emit('run:wavePlanned', { wave: 6, plan: planFor(6) });
  assert.equal(fightStore(h).fights[MAW_FIGHT_ID], undefined, 'the fight detaches with the wave');
});

// ---------------------------------------------------------------------------------------------
// CX-113 — the Iron Maw's own rules.
// ---------------------------------------------------------------------------------------------

import { IRON_MAW, IRON_MAW_THROW_WINDOW, IRON_MAW_JAW_BEATS } from '../src/data/encounters/capital-boss/iron-maw.js';
import { SWARM_MAW_OFFCUT_TAG } from '../src/data/swarmMawOffcut.js';
import { KILN_FIGHT_LINES } from '../src/data/swarmJuice.js';
import { KILN_BOSS_LINES } from '../src/data/swarmJuice.js';
import { createBodyImpactCompressionBook } from '../src/render/bodyImpactCompression.js';
import { MAW_SEAM_FIRE_TICKS, MAW_DEATH_SEAM_TICKS } from '../src/presentation/capitalBossPresentation.js';
import { activeFoundryHall, ensureFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { formatKillFeedEntry, killFeedSentence } from '../src/ui/killFeed.js';
import { swarmCastFor } from '../src/data/swarmCourseCast.js';
// W-2 2026-12-06: this round is wave 5, so the real spawn path keys its fight `swarm:w${wave}`; nothing in src reads that key as the Maw test any more (the record's encounter and `swarm:` prefix do).
const MAW_FIGHT_ID = `swarm:w${5}`;

function mawFight(h) {
  return fightStore(h).fights[MAW_FIGHT_ID];
}

function armMawLine(h, body) {
  const { state } = h;
  state.player ??= {};
  state.player.tether = { active: false, targetId: null, attachmentId: 'maw_test_line' };
  state.combat = state.combat || {};
  state.combat.attachments = state.combat.attachments || { byId: {} };
  const attachment = {
    id: 'maw_test_line', state: 'broken', brokenTick: state.tick,
    ownerId: state.playerId, targetId: body.id,
    targetGeneration: body.occupantGeneration,
  };
  state.combat.attachments.byId[attachment.id] = attachment;
  h.bus.emit('tether:broken', {
    reason: 'tether_cut', actorId: state.playerId, ownerId: state.playerId,
    targetId: body.id, attachmentId: attachment.id,
  });
}

function mawHullImpact(h, boss, body, speed = 260) {
  const { state } = h;
  h.bus.emit('physics:impact', {
    tick: state.tick, aId: boss.id, bId: body.id, causalActorId: body.id,
    preSolveClosingSpeed: speed, backend: 'custom',
    pos: { x: body.pos.x, z: body.pos.z },
  });
}

test('CX-113 the bite table, the 5 s jaw and the 6–10 s verb window are data', () => {
  const mouth = IRON_MAW.swarmMouth;
  assert.deepEqual(mouth.bites, {
    husk: { closed: 0.02, open: 0.10 },
    slugOrSlag: { closed: 0.03, open: 0.14 },
    palletOrPlate: { closed: 0.04, open: 0.20 },
    liveDart: { closed: 0.06, open: 0.25 },
  });
  assert.equal(mouth.openTicks, 300, '5.0 s jaw open');
  assert.equal(IRON_MAW_THROW_WINDOW.durationTicks, 450, '7.5 s verb window: inside the 6–10 s rule');
  assert.equal(mouth.stuckOpenTicks, 7200, '120 s of fight time keeps the weak point open');
  assert.deepEqual([...mouth.openingBeats], ['port_battery', 'starboard_battery', 'last_port', 'last_starboard']);
  assert.equal(mouth.openingBeats.includes('sounding_shot'), false,
    'the sounding shot does not get the 300-tick opening recovery');
  const beats = new Map(IRON_MAW.score.beats.map((beat) => [beat.id, beat]));
  assert.equal(beats.get('port_battery').recoverTicks, 300);
  assert.equal(beats.get('starboard_battery').recoverTicks, 300);
  assert.equal(beats.get('sounding_shot').recoverTicks, 180, 'the lesson shot keeps its short recovery');
  for (const id of IRON_MAW_JAW_BEATS) {
    assert.equal(beats.get(id).expose.durationTicks, 450, `${id} carries the jaw exposure`);
  }
});

test('CX-113 every closed-jaw bite row pays its authored fraction of the bar', () => {
  const rows = [
    { name: 'husk', type: 'wreck', data: {}, fraction: 0.02 },
    { name: 'slugOrSlag', type: 'asteroid', data: {}, fraction: 0.03 },
    { name: 'palletOrPlate', type: 'asteroid', data: { capitalPlate: { plateId: 'maw_test_plate' } }, fraction: 0.04 },
    { name: 'liveDart', type: 'ship', data: { detonator: { triggerRange: 56 } }, fraction: 0.06 },
  ];
  for (const row of rows) {
    const h = boot(5);
    try {
      startWave(h, 5);
      const boss = capitalBody(h);
      const body = h.ctx.helpers.spawnEntity({
        type: row.type, team: 1, pos: { x: boss.pos.x + 180, z: boss.pos.z },
        vel: { x: 0, z: 0 }, radius: 10, mass: 40, hull: 10, hullMax: 10, data: row.data,
      });
      armMawLine(h, body);
      const bites = [];
      h.bus.on('capitalBoss:mawHullBite', (event) => bites.push(event));
      mawHullImpact(h, boss, body);
      assert.equal(bites.length, 1, `${row.name} pays one bite`);
      assert.equal(bites[0].bite, row.name);
      assert.equal(bites[0].damage, boss.hullMax * row.fraction);
      mawHullImpact(h, boss, body);
      assert.equal(bites.length, 1, `${row.name} cannot farm the same contact`);
    } finally { h.capSys.destroy(); }
  }
});

test('CX-113 after 120 s the jaw never shuts, even between beats', () => {
  const h = boot(5);
  try {
    startWave(h, 5);
    const fight = mawFight(h);
    fight.clock = 7199;
    fight.phase = 'tell';
    assert.equal(readIronMawMouth(h.state), null, 'before 120 s an idle jaw is shut');
    fight.clock = 7200;
    const mouth = readIronMawMouth(h.state);
    assert.ok(mouth, 'at 120 s the weak point stays open');
    assert.equal(mouth.stuckOpen, true);
    assert.equal(mouth.radius, 30, 'W-2 2026-12-06: the mouth is radius 30');
    const readout = capitalBossReadouts(h.state)[0];
    assert.equal(readout?.move?.mouth, true, 'the permanent mercy opening still tells the pilot what to do');
    assert.equal(readout?.move?.title, 'Jaw open');
    assert.equal(readout?.move?.counter, 'Ram it while it is open.');
  } finally { h.capSys.destroy(); }
});

test('CX-113 each broadside drops three slugs inside its own wedge', () => {
  const h = boot(5);
  try {
    startWave(h, 5);
    let attack = null;
    for (let i = 0; i < 2000 && !attack; i++) {
      tick(h);
      attack = named(h, 'capitalBoss:attack').find((event) => event.payload.beatId === 'port_battery');
    }
    assert.ok(attack, 'the port battery fires');
    const slugEvents = named(h, 'capitalBoss:mawSlugs');
    const portSlugs = slugEvents.find((event) => event.payload.beatId === 'port_battery');
    assert.ok(portSlugs, 'the broadside hands the pilot ammunition');
    const slugs = portSlugs.payload.ids.map((id) => h.state.entities.get(id));
    assert.equal(slugs.length, 3, 'three slugs per broadside');
    assert.equal(slugEvents.find((event) => event.payload.beatId === 'sounding_shot')?.payload.ids.length, 3,
      'the weak sounding shot also leaves three');
    const shape = attack.payload.shapes[0];
    for (const slug of slugs) {
      assert.equal(slug.mass, 20);
      assert.equal(slug.radius, 8);
      assert.equal(slug.ttl, 20, 'twenty-second life');
      assert.ok(circleIntersectsBossShape(slug.pos, slug.radius, shape), 'the slug lands in the wedge it fired into');
    }
  } finally { h.capSys.destroy(); }
});

test('CX-113 the Keelbreaker queues its authored 560-WU charge before the stun check', () => {
  const h = boot(5);
  try {
    startWave(h, 5);
    tick(h, 200);
    const boss = capitalBody(h);
    boss.hull = Math.floor(boss.hullMax * 0.5);
    let attack = null;
    for (let i = 0; i < 2500 && !attack; i++) {
      tick(h);
      attack = named(h, 'capitalBoss:attack').find((event) => event.payload.beatId === 'keelbreaker');
    }
    assert.ok(attack, 'the keelbreaker fires');
    const fight = mawFight(h);
    assert.equal(IRON_MAW.swarmMouth.keelbreakerLunge.distance, 560);
    assert.equal(IRON_MAW.swarmMouth.keelbreakerLunge.speed, 1120, '560 WU over the 0.5 s active window');
    assert.ok(fight.mawLunge, 'the charge is queued through the physics owner');
    const lane = attack.payload.shapes.find((shape) => shape.kind === 'lane');
    const laneHeading = Math.atan2(lane.b.z - lane.a.z, lane.b.x - lane.a.x);
    assert.ok(Math.abs(fight.mawLunge.heading - laneHeading) < 1e-9, 'the charge follows the telegraphed lane');
  } finally { h.capSys.destroy(); }
});

test('CX-113 the room feeds the pilot: one Wasp per 6 s while under two throwables near', () => {
  const h = boot(5);
  try {
    ensureFoundryHall(h.state);
    startWave(h, 5);
    const { state } = h;
    const fight = mawFight(h);
    const player = state.entities.get(state.playerId);
    // An empty corner of the arena: nothing throwable within 500 WU.
    Object.assign(player.pos, { x: 5000, z: 5000 });
    const foods = () => named(h, 'capitalBoss:mawFood');
    fight.mawFoodAt = fight.clock - 360;
    tick(h);
    assert.equal(foods().length, 1, 'one Wasp arrives after six seconds with nothing to throw');
    const first = state.entities.get(foods()[0].payload.ids[0]);
    assert.ok(first, 'the Wasp is a real body');
    assert.equal(first.data?.mawFood, true);
    assert.ok(Number.isFinite(first.data?.despawnAt), 'an ignored food body leaves on its own clock');
    assert.notEqual(first.team, player.team, 'it arrives hostile');
    const hall = activeFoundryHall(state);
    assert.ok(hall, 'the Foundry hall is live');
    const door = hall.gateDoor;
    assert.ok(Math.hypot(first.pos.x - door.pos.x, first.pos.z - door.pos.z) <= 180,
      'the food comes through the gatehouse door, as the plan says');

    // Two throwables within 500 WU: the guarantee stands down.
    const a = h.ctx.helpers.spawnEntity({ type: 'asteroid', pos: { x: 5060, z: 5000 }, radius: 10, mass: 40 });
    const b = h.ctx.helpers.spawnEntity({ type: 'asteroid', pos: { x: 5000, z: 5060 }, radius: 10, mass: 40 });
    fight.mawFoodAt = fight.clock - 360;
    tick(h);
    assert.equal(foods().length, 1, 'two throwables are enough; no new Wasp');

    a.alive = false;
    b.alive = false;
    fight.mawFoodAt = fight.clock - 360;
    tick(h);
    assert.equal(foods().length, 2, 'the room resumes feeding when the throwables are spent');
  } finally { h.capSys.destroy(); }
});

test('CX-113 a Keelbreaker that ends on the Maw\'s own wreckage stuns it, jaw open', () => {
  const h = boot(5);
  try {
    startWave(h, 5);
    const { state } = h;
    const fight = mawFight(h);
    const boss = capitalBody(h);
    const wreck = h.ctx.helpers.spawnEntity({
      type: 'wreck', team: 2, pos: { x: boss.pos.x + 20, z: boss.pos.z },
      radius: 14, mass: 100, hull: 200, hullMax: 200,
      data: { capitalPlate: { fightId: fight.fightId } },
    });
    fight.cast = {
      id: 'swarm:w3:keelbreaker-test', beatId: 'keelbreaker', startedAt: fight.clock,
      locked: true, fired: true, hitKeys: [], heading: boss.rot, shapes: [],
    };
    const frozenClock = fight.clock;
    mawHullImpact(h, boss, wreck, 220);
    assert.equal(fight.mawStunUntil, frozenClock + 240, 'four seconds of stun');
    const stuns = named(h, 'capitalBoss:keelbreakerStun');
    assert.equal(stuns.length, 1);
    assert.equal(stuns[0].payload.cause, 'wreckage');
    const mouth = readIronMawMouth(state);
    assert.ok(mouth, 'the jaw is open through the stun');
    assert.equal(mouth.stunnedOpen, true);
    tick(h);
    const order = fightStore(h).orders[capitalOrderKey(boss.id)];
    assert.equal(order?.brake, true, 'the hull brakes where it hit');
    assert.equal(order?.forward, 0);
    assert.equal(fight.cast, null, 'the interrupted lunge does not keep its cast');
  } finally { h.capSys.destroy(); }
});

test('CX-113 the death splits the hull, fountains sixty scrap and takes the house lights', () => {
  const h = boot(5);
  try {
    startWave(h, 5);
    tick(h, 200);
    const { state } = h;
    const fight = mawFight(h);
    const boss = capitalBody(h);
    boss.alive = false;
    boss.hull = 0;
    h.bus.emit('entity:killed', { id: boss.id, killerId: state.playerId, presentation: { playerCaused: true } });
    const death = fight.mawDeath;
    assert.ok(death, 'the death ledger is stamped');
    assert.equal(death.halves.length, 2, 'two halves');
    const bodies = [...death.halves, ...fight.swarmAmmoChunks].map(id => state.entities.get(id));
    assert.ok(Math.abs(bodies.reduce((sum, p) => sum + p.mass, 0) - boss.mass) < 1e-6);
    for (const id of death.halves) {
      const half = state.entities.get(id);
      assert.ok(half);
      assert.equal(half.physicsBody.mass, half.mass);
      assert.equal(half.type, 'wreck');
      assert.equal(half.data.mawHalf, true);
      assert.equal(half.data[SWARM_MAW_OFFCUT_TAG], true, 'the cull keeps it through round six');
      assert.equal(half.flags.persistent, true);
    }
    assert.equal(death.scrap.length, 60, 'sixty scrap pieces');
    const scrapStart = death.scrap.map((id) => ({ ...state.entities.get(id).pos }));
    for (const id of death.scrap) {
      const piece = state.entities.get(id);
      assert.equal(piece.type, 'pickup');
      assert.equal(piece.data.kind, 'scrap');
      assert.equal(piece.data.mawScrap, true);
    }
    const events = named(h, 'capitalBoss:mawDeath');
    assert.equal(events.length, 1);
    assert.equal(events[0].payload.houseLightSeconds, 2, 'two seconds of full house light');
    assert.equal(events[0].payload.seamFireSeconds, 0.8, 'the keel seam burns for 0.8 s');
    assert.equal(MAW_DEATH_SEAM_TICKS, 48);
    assert.equal(events[0].payload.killFeedLine, 'Iron Maw · opened for inspection');
    assert.ok(named(h, 'toast').some((event) => event.payload.text === 'Indigestion.'), 'Kiln says Indigestion.');
    tick(h, 2);
    const moved = death.scrap.some((id, index) => {
      const piece = state.entities.get(id);
      return piece && (piece.pos.x !== scrapStart[index].x || piece.pos.z !== scrapStart[index].z);
    });
    assert.ok(moved, 'the scrap fountain is live and drawn toward the pilot');
  } finally { h.capSys.destroy(); }
});

test('CX-113 Kiln has her three fight lines and the round-five answer is the jaw', () => {
  assert.deepEqual({ ...KILN_FIGHT_LINES }, {
    firstSwallow: 'Seconds?', liveDartSwallow: 'Spicy.', death: 'Indigestion.',
  });
  assert.ok(KILN_BOSS_LINES.includes('Somebody feed it.'), 'the shipped intro line stays');
  assert.equal(swarmCastFor(5).answer, 'Throw anything in.');
});

test('CX-113 the kill feed says the Iron Maw line from COPY.md', () => {
  const boss = { id: 7, type: 'ship', alive: false,
    data: { lootTableId: 'dreadnought_boss', scanLabel: 'Iron Maw', runWave: 5 } };
  const state = {
    playerId: 1, mode: 'flight', settings: {}, ui: {},
    run: { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 5 },
    entities: new Map([[7, boss]]),
  };
  const entry = formatKillFeedEntry({ id: 7, killerId: 1, presentation: { playerCaused: true } }, state);
  assert.ok(entry, 'the boss kill earns a feed row');
  assert.equal(killFeedSentence(entry), 'Iron Maw · opened for inspection');
});

test('CX-113 the swallowed hull swells 6% and settles on the CX-018 squash owner', () => {
  const book = createBodyImpactCompressionBook();
  book.recordSwell(7, 0.4, 0.06);
  book.step(0.2);
  assert.ok(Math.abs(book.swellFor(7) - 1.06) < 1e-9, 'peaks at six percent');
  book.step(0.2);
  assert.equal(book.swellFor(7), 1, 'settles back to the authored scale');
  assert.equal(book.swellCount(), 0);
  assert.equal(MAW_SEAM_FIRE_TICKS, 24, 'the seam fire is 0.4 s at 60 Hz');
});
