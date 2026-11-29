// SWARM-TRUTH-1 — production Rapier & unit verification that nothing dies, explodes or pays
// in Swarm unless the player started it, while player-started chains still kill and pay.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  ASSIST_CHAIN_MAX_HOPS,
  ASSIST_CHAIN_TUMBLE_BONUS_S,
  ASSIST_CHAIN_WINDOW_S,
  isPlayerCreditedKill,
  propagateAssistChain,
  readAssistChain,
  readPlayerAssistChain,
  recordImpulseProvenance,
  stampAssistChain,
} from '../src/combat/impulseKernel.js';
import { TUMBLE_STATUS_ID } from '../src/combat/tumbleStatus.js';
import { LIGHT_COOKOFF } from '../src/combat/lightCookoff.js';
import { scalarHitToDamagePacket } from '../src/combat/damage.js';
import { DAMAGE_MODEL } from '../src/data/combatDefs.js';
import { WEAPONS } from '../src/data/weapons.js';
import { SWARM_FEEL_PROFILE } from '../src/data/swarmFeelProfile.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { applySwarmFeelSpec } from '../src/systems/waveMaterialization.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation } from '../src/core/sim.js';
import { combat } from '../src/systems/combat.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { mines } from '../src/systems/mines.js';
import { impulseCharges } from '../src/systems/impulseCharges.js';
import { noteSwarmPilotAction } from '../src/systems/swarmSafety.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';
import { applyFeatureConfigToMaps, restoreFeatureMaps, snapshotFeatureMaps } from '../src/data/featureFlags.js';
import { runSwarmCausalityScenario } from '../scripts/check-swarm-causality.mjs';

const DT = 1 / 60;

function withProdFeatures(fn) {
  const prior = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  try { return fn(); } finally { restoreFeatureMaps(prior); }
}

// ---- Unit invariants: assist-chain window, hops, fodder HP, hazards, dart IFF ----

test('assist-chain stamps only deliberate verbs, propagates up to 3 hops, and honors 4s (+2s tumbling) window', () => {
  const state = createGameState(4242);
  state.playerId = 1;
  state.simTime = 10;
  state.tick = 600;
  const a = { id: 10, type: 'ship', alive: true };
  const b = { id: 11, type: 'ship', alive: true };
  const c = { id: 12, type: 'ship', alive: true };
  const d = { id: 13, type: 'ship', alive: true };
  const e = { id: 14, type: 'ship', alive: true };

  // Passive bump tags never open an assist chain.
  recordImpulseProvenance(a, { actorId: 1, tag: 'direct_contact', appliedTick: 600, at: 10 });
  assert.equal(readPlayerAssistChain(a, state), null, 'direct_contact must not open an assist chain');
  recordImpulseProvenance(a, { actorId: 1, tag: 'environment', appliedTick: 600, at: 10 });
  assert.equal(readPlayerAssistChain(a, state), null, 'environment must not open an assist chain');

  // Deliberate player verb stamps hop 0.
  const root = stampAssistChain(a, { rootActorId: 1, rootVerb: 'weapon_hit', startedAt: 10, startedTick: 600, hops: 0 });
  assert.equal(root.rootActorId, 1);
  assert.equal(root.rootVerb, 'weapon_hit');
  assert.equal(root.hops, 0);

  // Propagates hops 1, 2, 3 and stops at hop 4.
  const h1 = propagateAssistChain(root, b);
  const h2 = propagateAssistChain(h1, c);
  const h3 = propagateAssistChain(h2, d);
  const h4 = propagateAssistChain(h3, e);
  assert.equal(h1.hops, 1);
  assert.equal(h2.hops, 2);
  assert.equal(h3.hops, ASSIST_CHAIN_MAX_HOPS);
  assert.equal(h4, null, 'chain stops past hop 3');
  assert.equal(readPlayerAssistChain(e, state), null);

  // Window: live at 4.0 s, expired at 4.1 s when not tumbling.
  state.simTime = 10 + ASSIST_CHAIN_WINDOW_S;
  assert.ok(readPlayerAssistChain(d, state, { observeOnly: true }), 'live at 4.0 s');
  state.simTime = 10 + ASSIST_CHAIN_WINDOW_S + 0.1;
  assert.equal(readPlayerAssistChain(d, state, { observeOnly: true }), null, 'expired past 4.0 s when not tumbling');

  // Tumbling extends the window by +2 s (to 6.0 s total).
  state.combat = { entities: { [String(d.id)]: { statuses: { [TUMBLE_STATUS_ID]: { id: TUMBLE_STATUS_ID } } } } };
  state.simTime = 10 + ASSIST_CHAIN_WINDOW_S + ASSIST_CHAIN_TUMBLE_BONUS_S - 0.1;
  assert.ok(readPlayerAssistChain(d, state, { observeOnly: true }), 'tumbling holds credit to 6.0 s');
  state.simTime = 10 + ASSIST_CHAIN_WINDOW_S + ASSIST_CHAIN_TUMBLE_BONUS_S + 0.1;
  assert.equal(readAssistChain(d, state), null, 'expires past 6.0 s even while tumbling');
});

// TUNE-3 — the two rules a fodder hull has to satisfy at once, measured through the runtime.
//
//   * a stray 14-damage light cook-off never one-shots a pack (SWARM-TRUTH-1), and
//   * the starter guns POP fodder (TUNE-3, the owner's Crimsonland-fast Swarm).
//
// SWARM-TRUTH-1 bought the first with hull ~25, which cost the second: the review measured
// shots-to-kill doubling (autocannon 1 -> 2, pulse 2 -> 3, bank stream 3 -> 5) and kills per heat
// bar roughly halving. The band that holds both is 15-17 — above the cook-off, inside one
// autocannon round (the S slug is 16 damage after SWARM-TUNE-1; the M slug is 18).
test('Swarm fodder hull sits in the 15-17 band: survives one light cook-off, dies to one autocannon round', () => {
  const byId = new Map(ENEMY_TYPES.map((e) => [e.id, e]));
  const pulse = WEAPONS.find((w) => w.id === 'wpn_pulse_laser_s');
  const auto = WEAPONS.find((w) => w.id === 'wpn_autocannon_s');
  assert.ok(pulse && auto, 'the starter guns resolve from the real weapon table');
  // One round's hull-side damage, the same shield -> armor -> hull ladder routeDamage walks; fodder
  // spawns shieldless and armourless, so this is exactly what it eats.
  const hullPerShot = (weapon) => {
    const packet = scalarHitToDamagePacket({ damage: weapon.dmg, damageType: weapon.damageType });
    let total = 0;
    for (const channel of DAMAGE_MODEL.channelOrder) total += (packet.channels[channel] || 0) * DAMAGE_MODEL.hullMultipliers[channel];
    return total;
  };
  const autoShot = hullPerShot(auto);
  const pulseShot = hullPerShot(pulse);
  assert.ok(autoShot >= 16, `the autocannon S round is the band's upper edge (${autoShot.toFixed(2)} hull damage)`);

  assert.ok(SWARM_FEEL_PROFILE.fodder.minHull > LIGHT_COOKOFF.damage,
    `the fodder hull floor ${SWARM_FEEL_PROFILE.fodder.minHull} stays above the ${LIGHT_COOKOFF.damage}-damage light_cookoff`);
  for (const id of SWARM_FEEL_PROFILE.fodder.ids) {
    const def = byId.get(id);
    // The live runtime rule (waveMaterialization.applySwarmFeelSpec): floor, then scaled hull.
    const spec = { hull: def.hull, hullMax: def.hull, shield: 20, shieldMax: 20, armorHp: 10, armorMax: 10, data: {} };
    applySwarmFeelSpec(spec, id, SWARM_FEEL_PROFILE);
    assert.ok(spec.hull >= 15 && spec.hull <= 17,
      `${id} hull ${spec.hull} lands in the 15-17 fodder band (above the ${LIGHT_COOKOFF.damage} cook-off, inside one ${autoShot.toFixed(0)}-damage autocannon round)`);
    assert.ok(spec.hull > LIGHT_COOKOFF.damage,
      `${id} hull ${spec.hull} survives one light_cookoff (${LIGHT_COOKOFF.damage}): a cook-off never starts a pack wipe`);
    if (id !== 'detonator_dart') {
      // Wasp and Zealot: the heavy slugs and the starter autocannon each pop in ONE round.
      assert.ok(spec.hull <= autoShot, `${id} hull ${spec.hull} dies to ONE autocannon round (${autoShot.toFixed(2)} hull damage)`);
    } else {
      // Dart may sit a point lower — it is the lightest body — but never at or under the cook-off.
      assert.ok(spec.hull > LIGHT_COOKOFF.damage, `dart hull ${spec.hull} is still above the cook-off`);
      assert.ok(spec.hull <= autoShot, `dart hull ${spec.hull} dies to ONE autocannon round`);
    }
    // The pulse laser is the starter pistol: at most two bolts, so a heat bar still clears a pack.
    const pulseShots = Math.ceil(spec.hull / pulseShot);
    assert.ok(pulseShots <= 2, `${id} dies to <= 2 pulse bolts (hull ${spec.hull} / ${pulseShot.toFixed(2)} per bolt = ${pulseShots})`);
  }

  // The named consequences, stated as the review measured them.
  const hullOf = (id) => {
    const def = byId.get(id);
    const spec = { hull: def.hull, hullMax: def.hull, data: {} };
    applySwarmFeelSpec(spec, id, SWARM_FEEL_PROFILE);
    return spec.hull;
  };
  assert.ok(hullOf('wasp_swarmer') <= autoShot, 'Wasp dies to a single autocannon round');
  assert.ok(hullOf('wasp_swarmer') > LIGHT_COOKOFF.damage, 'Wasp survives a single light cook-off');
});

test('Swarm furnace and arena mines spare unplaced enemies and kill/credit player-placed enemies', () => {
  withProdFeatures(() => {
    const sim = createSimulation({
      seed: 4242,
      systems: [combat, collisionConsequences, mines],
      updateOrder: [],
    });
    try {
      const state = sim.state;
      state.mode = 'flight';
      state.tick = 120;
      state.simTime = 2.0;
      state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, arenaId: 'helios_core', seed: 4242 });
      state.run.phase = 'active';
      state.run.wave = 1;
      noteSwarmPilotAction(state);

      const player = sim.spawn({
        type: 'ship', alive: true, team: 0, pos: { x: -400, z: 0 }, vel: { x: 0, z: 0 },
        rot: 0, angVel: 0, radius: 14, mass: 120, hull: 200, hullMax: 200, flags: {}, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 120, radius: 14, inertiaY: 600, revision: 0 },
        data: {},
      });
      state.playerId = player.id;

      // 1) Furnace contact: unplaced enemy survives; player-thrown enemy dies & credits player.
      const furnace = sim.spawn({
        type: 'station', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
        radius: 34, mass: 50000, hull: 50000, hullMax: 50000, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: false, mass: 50000, radius: 34, material: 'station', revision: 0 },
        data: { roomKind: 'furnace', hazard: true },
      });
      const unplaced = sim.spawn({
        type: 'ship', alive: true, team: 1, pos: { x: 40, z: 0 }, vel: { x: -90, z: 0 },
        rot: 0, angVel: 0, radius: 12, mass: 16, hull: 25, hullMax: 25, flags: {}, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, inertiaY: 200, revision: 0 },
        data: { runCohort: 'survival', lootTableId: 'wasp_swarmer' },
      });
      sim.bus.emit('physics:impact', {
        consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
        aId: unplaced.id, bId: furnace.id, aGeneration: unplaced.occupantGeneration, bGeneration: furnace.occupantGeneration,
        impulse: 1800, preSolveClosingSpeed: 100, pos: { x: 34, z: 0 }, normal: { x: 1, z: 0 },
      });
      assert.equal(unplaced.alive, true, 'unplaced enemy bumping Swarm furnace must survive');

      const thrown = sim.spawn({
        type: 'ship', alive: true, team: 1, pos: { x: 40, z: 10 }, vel: { x: -90, z: 0 },
        rot: 0, angVel: 0, radius: 12, mass: 16, hull: 25, hullMax: 25, flags: {}, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, inertiaY: 200, revision: 0 },
        data: { runCohort: 'survival', lootTableId: 'wasp_swarmer' },
      });
      recordImpulseProvenance(thrown, { actorId: player.id, tag: 'line_throw', appliedTick: state.tick, at: state.simTime, magnitude: 2000 });
      const kills = [];
      sim.bus.on('entity:killed', (p) => kills.push(p));
      sim.bus.emit('physics:impact', {
        consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
        aId: thrown.id, bId: furnace.id, aGeneration: thrown.occupantGeneration, bGeneration: furnace.occupantGeneration,
        impulse: 1800, preSolveClosingSpeed: 100, pos: { x: 34, z: 10 }, normal: { x: 1, z: 0 },
      });
      assert.equal(thrown.alive, false, 'player-thrown enemy slammed into Swarm furnace dies');
      assert.ok(isPlayerCreditedKill(state, kills.at(-1), thrown), 'furnace throw kill credits player');

      // 2) Arena mine: ignores unplaced enemy, triggers & credits player-thrown enemy.
      const mineSys = sim.registry.get('mines');
      const mine = mineSys.placeMine({
        ownerId: 'survival-arena', team: 0, pos: { x: 250, z: 0 }, armDelayS: 0, telegraph: false,
      });
      const wanderer = sim.spawn({
        type: 'ship', alive: true, team: 1, pos: { x: 260, z: 0 }, vel: { x: 0, z: 0 },
        radius: 12, mass: 16, hull: 25, hullMax: 25, flags: {}, collides: true,
        data: { runCohort: 'survival', lootTableId: 'wasp_swarmer' },
      });
      state.tick += 1; state.simTime = state.tick * DT;
      mineSys.update(DT, state);
      assert.equal(mine.alive, true, 'Swarm arena mine ignores unplaced wandering enemy');
      assert.equal(wanderer.alive, true);

      stampAssistChain(wanderer, { rootActorId: player.id, rootVerb: 'tether_throw', startedAt: state.simTime, startedTick: state.tick, hops: 0 });
      state.tick += 1; state.simTime = state.tick * DT;
      mineSys.update(DT, state);
      assert.equal(mine.alive, false, 'Swarm arena mine triggers when player put enemy there');
      assert.equal(wanderer.alive, false, 'player-placed enemy dies to arena mine');
      assert.equal(kills.at(-1)?.killerId, player.id, 'arena mine kill credits player');
    } finally {
      sim.dispose();
    }
  });
});

test('detonator_dart proximity pop spares same-team enemies; player-killed dart still chains into pack', () => {
  const player = { id: 1, type: 'ship', team: 0, alive: true, mass: 40, radius: 12, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, hull: 200, hullMax: 200, shield: 0, data: {} };
  const dart = {
    id: 7, type: 'ship', team: 1, alive: true, mass: 16, radius: 10, pos: { x: 30, z: 0 }, vel: { x: 0, z: 0 },
    hull: 20, hullMax: 20, shield: 0,
    data: { runCohort: 'survival', detonator: { triggerRange: 56, blastRadius: 96, damage: 60, impulse: 520 } },
  };
  const wing = { id: 8, type: 'ship', team: 1, alive: true, mass: 16, radius: 10, pos: { x: 55, z: 0 }, vel: { x: 0, z: 0 }, hull: 25, hullMax: 25, shield: 0, data: { runCohort: 'survival' } };
  const entities = new Map([[1, player], [7, dart], [8, wing]]);
  const entityList = [player, dart, wing];
  const bus = createBus();
  const routed = [];
  const state = {
    mode: 'flight', tick: 10, simTime: 10 * DT, playerId: 1,
    run: { kind: 'survival', ruleset: SWARM_RULESET, phase: 'active', wave: 5, retireToken: 1 },
    entities, entityList,
    input: { actions: {} },
    player: { cargo: { items: {} } },
  };
  noteSwarmPilotAction(state);
  const sys = Object.create(impulseCharges);
  sys.init({
    state, bus,
    helpers: {
      combatPhysics: { applyImpulse: () => true },
      routeCombatDamage(req) {
        routed.push(req);
        if (req.targetId === 7) dart.alive = false;
        return { ok: true };
      },
    },
    registry: { get: () => null },
  });
  // 1) Unrooted proximity pop near player: hits player (team 0), spares wingman (team 1)!
  sys.update(DT, state);
  assert.ok(routed.some((r) => r.targetId === 1), 'proximity dart still damages the player');
  assert.equal(routed.some((r) => r.targetId === 8), false, 'proximity dart does not chain-kill its own enemy wingman');
  assert.equal(sys.isPrimed(wing, state), false, 'proximity dart does not prime enemy wingman');

  // 2) Player-killed dart still explodes into its own enemy pack and credits player!
  const dart2 = {
    id: 17, type: 'ship', team: 1, alive: false, mass: 16, radius: 10, pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 },
    hull: 0, hullMax: 20, shield: 0,
    data: { runCohort: 'survival', detonator: { triggerRange: 56, blastRadius: 96, damage: 60, impulse: 520 } },
  };
  const wing2 = { id: 18, type: 'ship', team: 1, alive: true, mass: 16, radius: 10, pos: { x: 225, z: 0 }, vel: { x: 0, z: 0 }, hull: 25, hullMax: 25, shield: 0, data: { runCohort: 'survival' } };
  entities.set(17, dart2); entities.set(18, wing2);
  entityList.push(dart2, wing2);
  stampAssistChain(dart2, { rootActorId: 1, rootVerb: 'weapon_hit', startedAt: state.simTime, startedTick: state.tick, hops: 0 });
  routed.length = 0;
  bus.emit('entity:killed', { id: 17, killerId: 1, entity: dart2 });
  state.tick += 1; state.simTime = state.tick * DT;
  sys.update(DT, state);
  assert.ok(routed.some((r) => r.targetId === 18 && r.attackerId === 1), 'player-killed dart chains into nearby enemy wingman with player credit');
});

// ---- Production Rapier runtime end-to-end causality scenarios on Foundry ----

test('production Rapier Swarm (Foundry, seed 4242): passive produces 0 paying deaths, 0 XP, 0 Scrap, no level-up, R1 not self-cleared', async () => {
  const r1 = await runSwarmCausalityScenario('passive', { startWave: 1, durationS: 20 });
  assert.equal(r1.payingUnattributedShipDeaths, 0, `R1 passive paying unattributed deaths: ${r1.payingUnattributedShipDeaths}`);
  assert.equal(r1.earnedXp, 0, `R1 passive earned XP: ${r1.earnedXp}`);
  assert.equal(r1.earnedScrap, 0, `R1 passive earned Scrap: ${r1.earnedScrap}`);
  assert.equal(r1.levelUps, 0, `R1 passive level-ups: ${r1.levelUps}`);
  assert.equal(r1.waveCleared, false, `R1 passive self-cleared at ${r1.waveClearedAtS}s`);
  assert.equal(r1.broodCreditedKills, 0, `R1 passive brood credited kills: ${r1.broodCreditedKills}`);
});

test('production Rapier Swarm (Foundry, seed 4242): cruise_nofire (~141+ WU/s, 0 shots) produces 0 paying deaths, 0 XP, 0 Scrap, no level-up, R1 not self-cleared', async () => {
  const r1 = await runSwarmCausalityScenario('cruise_nofire', { startWave: 1, durationS: 20 });
  assert.ok(r1.meanCruiseSpeedWuS >= 110, `cruise_nofire genuinely cruised (mean ${r1.meanCruiseSpeedWuS} WU/s)`);
  assert.equal(r1.payingUnattributedShipDeaths, 0, `R1 cruise_nofire paying unattributed deaths: ${r1.payingUnattributedShipDeaths}`);
  assert.equal(r1.earnedXp, 0, `R1 cruise_nofire earned XP: ${r1.earnedXp}`);
  assert.equal(r1.earnedScrap, 0, `R1 cruise_nofire earned Scrap: ${r1.earnedScrap}`);
  assert.equal(r1.levelUps, 0, `R1 cruise_nofire level-ups: ${r1.levelUps}`);
  assert.equal(r1.waveCleared, false, `R1 cruise_nofire self-cleared at ${r1.waveClearedAtS}s`);
  assert.equal(r1.broodCreditedKills, 0, `R1 cruise_nofire brood credited kills: ${r1.broodCreditedKills}`);
});

test('production Rapier Swarm (Foundry, seed 4242): spark_then_cruise keeps player-started chain kills, blasts and pay', async () => {
  const spark = await runSwarmCausalityScenario('spark_then_cruise', { startWave: 1, durationS: 18 });
  assert.equal(spark.sparkFired, true, 'player fired deliberate spark');
  assert.equal(spark.payingUnattributedShipDeaths, 0, 'even during spark_then_cruise, unattributed deaths pay nothing');
  assert.ok(spark.creditedShipDeaths >= 1, `spark_then_cruise credited kills >= 1 (got ${spark.creditedShipDeaths})`);
  assert.ok(spark.blasts.total >= 1, `spark_then_cruise player-started chain still detonates (got ${spark.blasts.total})`);
  assert.ok(spark.earnedXp > 0, `spark_then_cruise earned XP > 0 (got ${spark.earnedXp})`);
  assert.ok(spark.chipsDropped > 0 || spark.earnedScrap > 0, `spark_then_cruise dropped chips or paid Scrap (chips=${spark.chipsDropped}, scrap=${spark.earnedScrap})`);
  assert.ok(spark.chainPeak >= 1, `spark_then_cruise stepped chain >= 1 (got ${spark.chainPeak})`);
});
