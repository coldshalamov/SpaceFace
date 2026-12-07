// Regression suite for Swarm intentional calm, arena fairness, and honest kill credit.
// Verifies BOTH halves of the contract:
//   1. Ambient room fields, enemy anchor snares, uncaused navigation bumps, passive player drift,
//      and unowned environmental deaths never create chaotic self-kills or unearned power-ups/XP.
//   2. Deliberate player actions (Pull/Shove/Cone powers, Massline throws, weapon kicks, active
//      rams, freight/hazard feeds, and player-owned turrets) remain 100% lethal and pay full XP,
//      2.5x Swarm room pay, chain, and power-up drops.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createRunState } from '../src/core/runState.js';
import { createSimulation } from '../src/core/sim.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { PRODUCTION_FEATURES } from '../src/runtime/runtimeProfiles.js';
import { snapshotFeatureMaps, applyFeatureConfigToMaps, restoreFeatureMaps } from '../src/data/featureFlags.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SWARM_BROOD_MAX, BROOD_PLAYER_RAM_SPEED } from '../src/data/swarmBrood.js';
import { recordImpulseProvenance } from '../src/combat/impulseKernel.js';
import { fields } from '../src/systems/fields.js';
import { collisionConsequences } from '../src/systems/collisionConsequences.js';
import { combat } from '../src/systems/combat.js';
import { createBroodEngine } from '../src/systems/swarmBrood.js';
import { survivalRewards, SWARM_ROOM_KILL_PAY } from '../src/systems/survivalRewards.js';
import { swarmDrops } from '../src/systems/swarmDrops.js';
import { planArenaInstall } from '../src/systems/survivalArena.js';
import { SWARM_EVENT_BY_ID } from '../src/data/swarmEvents.js';
import { createSwarmEventDirector, swarmEventFrame } from '../src/systems/swarmEvents.js';
import { SURVIVAL_COHORT_TAG } from '../src/systems/waveMaterialization.js';

const DT = 1 / 60;

function withProdFeatures(fn) {
  const prior = snapshotFeatureMaps();
  applyFeatureConfigToMaps(PRODUCTION_FEATURES);
  try {
    return fn();
  } finally {
    restoreFeatureMaps(prior);
  }
}

test('ambient room fields and enemy anchor snares do not energise or launch loose rocks; player fields keep full power', () => {
  withProdFeatures(() => {
    const sim = createSimulation({ seed: 4242, systems: [fields], updateOrder: [] });
    try {
      const state = sim.state;
      state.mode = 'flight';
      state.input.actions = {};
      const fsys = sim.registry.get('fields');
      const hitstuns = [];
      const grinds = [];
      sim.bus.on('combat:hitstunImpulse', (p) => hitstuns.push(p));
      sim.bus.on('well:grind', (p) => grinds.push(p));

      const player = sim.spawn({
        type: 'ship', alive: true, team: 0, pos: { x: 800, z: 0 }, vel: { x: 0, z: 0 },
        rot: 0, angVel: 0, radius: 14, mass: 120, hull: 200, hullMax: 200, flags: {}, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 120, radius: 14, inertiaY: 600, revision: 0 },
        data: {},
      });
      state.playerId = player.id;

      const rock = sim.spawn({
        type: 'asteroid', alive: true, pos: { x: 120, z: 0 }, vel: { x: 0, z: 0 },
        rot: 0, angVel: 0, radius: 16, mass: 40, hull: 120, hullMax: 120, flags: {}, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 40, radius: 16, inertiaY: 800, revision: 0 },
        data: { material: 'rock' },
      });
      const wasp = sim.spawn({
        type: 'ship', alive: true, team: 1, pos: { x: 90, z: 0 }, vel: { x: 0, z: 0 },
        rot: 0, angVel: 0, radius: 12, mass: 16, hull: 50, hullMax: 50, flags: {}, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, inertiaY: 200, revision: 0 },
        data: { combatProfileId: 'combat_profile_standard_ship' },
      });

      const integrateImpulses = (bodies) => {
        for (const body of bodies) {
          const cmd = consumePhysicsCommand(body);
          if (cmd && Array.isArray(cmd.impulses)) {
            for (const imp of cmd.impulses) {
              body.vel.x += (imp.x || 0) / body.mass;
              body.vel.z += (imp.z || 0) / body.mass;
            }
          }
        }
      };

      // 1) Ambient environmental cone (e.g., shutter_lane_close) never energises rocks or tumbles ships.
      fsys.registerEnvironmental({
        id: 'test_ambient_cone',
        kind: 'cone',
        center: { x: 0, z: 0 },
        dir: { x: 1, z: 0 },
        radius: 500,
        strength: 120,
        falloff: 1.1,
        halfAngleRad: 0.6,
        edgeSoftRad: 0.14,
      });
      for (let i = 0; i < 40; i++) {
        state.tick += 1;
        state.simTime = state.tick * DT;
        fsys.update(DT, state);
        integrateImpulses([rock, wasp]);
      }
      assert.equal(rock.data.energisedUntil, undefined, 'ambient cone must not energise rocks');
      assert.equal(wasp.data.energisedUntil, undefined, 'ambient cone must not energise ships');
      assert.equal(hitstuns.length, 0, 'ambient cone must not fire ship tumble hitstun');
      const coneRockSpd = Math.hypot(rock.vel.x, rock.vel.z);
      assert.ok(coneRockSpd > 5 && coneRockSpd <= 25, `ambient cone rock drift should be gentle & capped (got ${coneRockSpd.toFixed(1)})`);

      // 2) Enemy anchorSnare well damps & caps rocks without energising them into self-destruct missiles.
      fsys.unregisterExternal('test_ambient_cone');
      rock.pos = { x: 110, z: 0 };
      rock.vel = { x: 0, z: 0 };
      const bruiser = sim.spawn({
        type: 'ship', alive: true, team: 1, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
        rot: 0, angVel: 0, radius: 22, mass: 200, hull: 300, hullMax: 300, flags: {}, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 200, radius: 22, inertiaY: 2000, revision: 0 },
        data: { fieldAnchor: { defKey: 'anchorSnare', spinupTicks: 0, radius: 235, strength: 185, damping: 3.2 } },
      });
      for (let i = 0; i < 60; i++) {
        state.tick += 1;
        state.simTime = state.tick * DT;
        fsys.update(DT, state);
        integrateImpulses([rock]);
      }
      assert.equal(rock.data.energisedUntil, undefined, 'enemy anchorSnare must not energise loose terrain rocks');
      const snareRockSpd = Math.hypot(rock.vel.x, rock.vel.z);
      assert.ok(snareRockSpd > 2 && snareRockSpd <= 15, `enemy anchorSnare must damp/cap rock drift (got ${snareRockSpd.toFixed(1)})`);

      // 3) Player-owned Well DOES energise rocks and pulls them uncapped!
      fsys._kernel.unregister(`field_anchor_${bruiser.id}`);
      rock.pos = { x: 110, z: 0 };
      rock.vel = { x: 0, z: 0 };
      fsys._kernel.register({
        id: 'player_test_well',
        kind: 'well',
        center: { x: 0, z: 0 },
        radius: 300,
        strength: 240,
        falloff: 1.2,
        durationS: 9,
        ownerId: player.id,
        team: player.team,
        createdAt: state.simTime,
      });
      for (let i = 0; i < 30; i++) {
        state.tick += 1;
        state.simTime = state.tick * DT;
        fsys.update(DT, state);
        integrateImpulses([rock]);
      }
      assert.ok(rock.data.energisedUntil > state.simTime, 'player Well MUST energise rocks');
      const playerWellRockSpd = Math.hypot(rock.vel.x, rock.vel.z);
      assert.ok(playerWellRockSpd > 25, `player Well pulls rocks uncapped above ambient drift (got ${playerWellRockSpd.toFixed(1)})`);
    } finally {
      sim.dispose();
    }
  });
});

test('collisionConsequences spares uncaused bumps (static walls, resting rocks with post-solve vel, parked player, wrecks) while keeping player throws & rams lethal', () => {
  withProdFeatures(() => {
    const sim = createSimulation({
      seed: 4242,
      systems: [combat, collisionConsequences],
      updateOrder: [],
    });
    try {
      const state = sim.state;
      state.mode = 'flight';
      state.tick = 120;
      state.simTime = 2.0;

      const receipts = [];
      const hitstuns = [];
      sim.bus.on('combat:collisionConsequence', (r) => receipts.push(r));
      sim.bus.on('combat:hitstunImpulse', (h) => hitstuns.push(h));

      const player = sim.spawn({
        type: 'ship', alive: true, team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
        rot: 0, angVel: 0, radius: 14, mass: 120, hull: 200, hullMax: 200, flags: {}, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 120, radius: 14, inertiaY: 600, revision: 0 },
        data: {},
      });
      state.playerId = player.id;

      const spawnWasp = (x, z, hull = 55) => sim.spawn({
        type: 'ship', alive: true, team: 1, pos: { x, z }, vel: { x: 0, z: 0 },
        rot: 0, angVel: 0, radius: 12, mass: 16, hull, hullMax: hull, flags: {}, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 16, radius: 12, inertiaY: 200, revision: 0 },
        data: { combatProfileId: 'combat_profile_standard_ship', lootTableId: 'wasp_swarmer' },
      });

      // 1) Wasp bumping static Foundry rim plate (hazardType: 'debris', roomKind: 'plate') -> uncaused, no tumble, survives.
      const rimPlate = sim.spawn({
        type: 'station', alive: true, pos: { x: 200, z: 0 }, vel: { x: 0, z: 0 },
        radius: 30, mass: 10000, hull: 10000, hullMax: 10000, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: false, mass: 10000, radius: 30, material: 'station', revision: 0 },
        data: { roomKind: 'plate', hazardType: 'debris' },
      });
      const w1 = spawnWasp(170, 0);
      sim.bus.emit('physics:impact', {
        consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
        aId: w1.id, bId: rimPlate.id, aGeneration: w1.occupantGeneration, bGeneration: rimPlate.occupantGeneration,
        impulse: 1600, preSolveClosingSpeed: 95,
        pos: { x: 182, z: 0 }, normal: { x: 1, z: 0 },
      });
      assert.equal(receipts.at(-1)?.uncaused, true, 'static Foundry plate bump without cause is uncaused');
      assert.equal(hitstuns.length, 0, 'uncaused bump must not publish collision hitstun');
      assert.equal(w1.alive, true, 'uncaused plate bump must not kill');

      // 2) Wasp bumping resting rock that Rapier already kicked post-solve to 80 WU/s -> still uncaused!
      const restingRock = sim.spawn({
        type: 'asteroid', alive: true, pos: { x: 300, z: 0 }, vel: { x: 80, z: 0 },
        radius: 16, mass: 60, hull: 120, hullMax: 120, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 60, radius: 16, material: 'rock', revision: 0 },
        data: { material: 'rock' },
      });
      const w2 = spawnWasp(275, 0);
      sim.bus.emit('physics:impact', {
        consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
        aId: w2.id, bId: restingRock.id, aGeneration: w2.occupantGeneration, bGeneration: restingRock.occupantGeneration,
        impulse: 1600, preSolveClosingSpeed: 95,
        pos: { x: 288, z: 0 }, normal: { x: 1, z: 0 },
      });
      assert.equal(receipts.at(-1)?.uncaused, true, 'rock without player/field cause stays uncaused despite post-solve bounce vel');
      assert.equal(hitstuns.length, 0, 'uncaused rock bump must not publish hitstun');
      assert.equal(w2.alive, true);

      // 3) Wasp gently bumping parked player hull (speed 0, no boost/Ram Plate) -> uncaused!
      const w3 = spawnWasp(20, 0);
      sim.bus.emit('physics:impact', {
        consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
        aId: w3.id, bId: player.id, aGeneration: w3.occupantGeneration, bGeneration: player.occupantGeneration,
        impulse: 1400, preSolveClosingSpeed: 85,
        pos: { x: 12, z: 0 }, normal: { x: -1, z: 0 },
      });
      assert.equal(receipts.at(-1)?.uncaused, true, 'bumping parked player hull is uncaused');
      assert.equal(w3.alive, true);

      // 4) Untouched wreck brushed by drifting Wasp stays intact.
      const wreck = sim.spawn({
        type: 'wreck', alive: true, pos: { x: 400, z: 0 }, vel: { x: 0, z: 0 },
        radius: 14, mass: 30, hull: 30, hullMax: 30, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 30, radius: 14, material: 'debris', revision: 0 },
        data: { kind: 'wreck' },
      });
      const w4 = spawnWasp(380, 0);
      sim.bus.emit('physics:impact', {
        consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
        aId: wreck.id, bId: w4.id, aGeneration: wreck.occupantGeneration, bGeneration: w4.occupantGeneration,
        impulse: 1500, preSolveClosingSpeed: 90,
        pos: { x: 390, z: 0 }, normal: { x: 1, z: 0 },
      });
      assert.equal(wreck.hull, 30, 'uncaused brush leaves untouched wreck intact');

      // 5) POSITIVE: Player-thrown rock hitting a Wasp IS caused and lethal!
      state.tick += 20;
      state.simTime = state.tick * DT;
      const thrownRock = sim.spawn({
        type: 'asteroid', alive: true, pos: { x: 500, z: 0 }, vel: { x: 110, z: 0 },
        radius: 16, mass: 60, hull: 120, hullMax: 120, collides: true,
        physicsBody: { schemaVersion: 1, dynamic: true, mass: 60, radius: 16, material: 'rock', revision: 0 },
        data: { material: 'rock', energisedUntil: state.simTime + 3 },
      });
      recordImpulseProvenance(thrownRock, { actorId: player.id, tag: 'massline', appliedTick: state.tick, magnitude: 6000 });
      const w5 = spawnWasp(520, 0);
      sim.bus.emit('physics:impact', {
        consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
        aId: w5.id, bId: thrownRock.id, aGeneration: w5.occupantGeneration, bGeneration: thrownRock.occupantGeneration,
        impulse: 2400, preSolveClosingSpeed: 120,
        pos: { x: 510, z: 0 }, normal: { x: -1, z: 0 },
      });
      assert.notEqual(receipts.at(-1)?.uncaused, true, 'player-thrown rock must be caused');
      assert.equal(w5.alive, false, 'player-thrown rock slam must kill Wasp');
      assert.ok(hitstuns.length >= 1, 'caused slam publishes hitstun');

      // 6) POSITIVE: Actively flying player (speed 75 WU/s) ramming a Wasp IS caused and lethal!
      state.tick += 20;
      state.simTime = state.tick * DT;
      player.vel = { x: 75, z: 0 };
      const w6 = spawnWasp(22, 0);
      sim.bus.emit('physics:impact', {
        consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: state.tick,
        aId: w6.id, bId: player.id, aGeneration: w6.occupantGeneration, bGeneration: player.occupantGeneration,
        impulse: 2000, preSolveClosingSpeed: 110,
        pos: { x: 14, z: 0 }, normal: { x: -1, z: 0 },
        causalActorId: player.id,
      });
      assert.notEqual(receipts.at(-1)?.uncaused, true, 'active moving player ram must be caused');
      assert.equal(w6.alive, false, 'active moving player ram must kill Wasp');
    } finally {
      sim.dispose();
    }
  });
});

test('brood plow requires boost ram to pay: parked spares mites, non-boost cruise pays nothing, boost ram credits (SWARM-TRUTH-1)', () => {
  const state = createGameState(4242);
  const bus = createBus();
  const broodEvents = [];
  const awards = [];
  bus.on('swarm:broodKills', (p) => broodEvents.push(p));
  bus.on('run:awardRequested', (p) => awards.push(p));

  const player = {
    id: state.nextEntityId++, alive: true, type: 'ship', team: 0,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 14, mass: 120,
    hull: 200, hullMax: 200, flags: {}, data: {},
  };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.entityIndex = { shipLike: [player], asteroids: [], wrecks: [], payloads: [] };
  state.playerId = player.id;
  state.mode = 'flight';
  state.player = { tether: null };
  state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, arenaId: 'helios_core', seed: 4242 });
  state.run.phase = 'active';
  state.run.wave = 1;

  const engine = createBroodEngine({ bus, getState: () => state, helpers: {} });
  engine.prepareWave(state.run, 1);
  engine.spawnWave(state);

  // Pick two live mites; park all others far away.
  const live = [];
  for (let i = 0; i < SWARM_BROOD_MAX; i++) {
    if (engine.census().body.alive[i]) live.push(i);
  }
  assert.ok(live.length >= 2);
  const [slot, boostSlot] = live;
  for (let i = 0; i < SWARM_BROOD_MAX; i++) {
    if (i !== slot && i !== boostSlot && engine.census().body.alive[i]) {
      engine.census().body.px[i] = 1000 + i * 5;
      engine.census().body.pz[i] = 1000;
    }
  }
  engine.census().body.px[boostSlot] = 1000;
  engine.census().body.pz[boostSlot] = 1000;

  for (const driftSpeed of [0, 15]) {
    player.vel.x = driftSpeed;
    player.vel.z = 0;
    engine.census().body.px[slot] = player.pos.x + 4;
    engine.census().body.pz[slot] = player.pos.z;
    engine.census().body.vx[slot] = -44;
    engine.census().body.vz[slot] = 0;
    state.tick += 1;
    state.simTime = state.tick * DT;
    engine.step(state, DT);
    assert.equal(engine.census().body.alive[slot], 1, `diving mite must not suicide-plow player at ${driftSpeed} WU/s`);
  }
  assert.equal(broodEvents.filter((e) => e.count > 0).length, 0);

  // Non-boost cruising plow pays NOTHING (0 XP, 0 Scrap, count === 0).
  player.flags.boosting = false;
  player.vel.x = BROOD_PLAYER_RAM_SPEED + 22;
  player.vel.z = 0;
  engine.census().body.px[slot] = player.pos.x + 4;
  engine.census().body.pz[slot] = player.pos.z;
  engine.census().body.vx[slot] = 0;
  engine.census().body.vz[slot] = 0;
  state.tick += 1;
  state.simTime = state.tick * DT;
  engine.step(state, DT);
  assert.equal(engine.census().body.alive[slot], 0, 'non-boost cruise physically clears touched mite');
  assert.equal(broodEvents.filter((e) => e.count > 0).length, 0, 'SWARM-TRUTH-1: non-boost Brood plowing pays nothing');
  assert.equal(awards.length, 0, 'non-boost Brood plowing emits no XP/Scrap award');

  // Deliberate boost ram plows with full credit!
  player.flags.boosting = true;
  engine.census().body.px[boostSlot] = player.pos.x + 4;
  engine.census().body.pz[boostSlot] = player.pos.z;
  engine.census().body.vx[boostSlot] = 0;
  engine.census().body.vz[boostSlot] = 0;
  state.tick += 1;
  state.simTime = state.tick * DT;
  engine.step(state, DT);
  assert.equal(engine.census().body.alive[boostSlot], 0, 'boost-ramming player plows mite');
  assert.ok(broodEvents.some((e) => e.count >= 1 && e.cause === 'collision'), 'boost ram earns credited collision brood kill');
  assert.ok(awards.some((a) => a.reason === 'brood' && a.xp > 0), 'boost ram pays brood XP/Scrap');
});

test('Swarm rewards & power-up drops pay zero XP/Scrap/chips/drops on unowned deaths, and full pay on player-rooted kills (SWARM-TRUTH-1)', () => {
  const state = createGameState(4242);
  const raw = createBus();
  const awards = [];
  const drops = [];
  const bus = {
    on: raw.on.bind(raw),
    off: raw.off.bind(raw),
    once: raw.once.bind(raw),
    emit(event, payload) {
      if (event === 'run:awardRequested') awards.push(payload);
      if (event === 'loot:drop') drops.push(payload);
      raw.emit(event, payload);
    },
  };
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const e = { ...spec, id, alive: true, pos: { ...(spec.pos || { x: 0, z: 0 }) } };
      state.entities.set(id, e);
      state.entityList.push(e);
      return e;
    },
    removeEntity(id) {
      const e = state.entities.get(id);
      if (e) { e.alive = false; state.entities.delete(id); }
      return !!e;
    },
  };
  const player = helpers.spawnEntity({ type: 'ship', team: 0, pos: { x: 0, z: 0 }, data: { weapons: [] } });
  state.playerId = player.id;
  state.mode = 'flight';
  state.tick = 100;
  state.simTime = 100 * DT;
  state.run = createRunState({ kind: 'survival', ruleset: SWARM_RULESET, arenaId: 'helios_core', seed: 4242 });
  state.run.phase = 'active';
  state.run.wave = 1;

  const ctx = { state, bus, helpers, registry: { get: () => null } };
  survivalRewards.init(ctx);
  swarmDrops.init(ctx);
  try {
    bus.emit('run:wavePlanned', { wave: 1, plan: { ok: true, rewards: { xp: 90, credits: 20 } } });
    // 1) Unowned arena death (no player assist chain) -> 0 XP, 0 score, 0 Scrap chips, 0 drop progress.
    const unowned = helpers.spawnEntity({
      type: 'ship', team: 1, pos: { x: 100, z: 0 },
      data: { runCohort: SURVIVAL_COHORT_TAG, runWave: 1, lootTableId: 'wasp_swarmer' },
    });
    unowned.alive = false;
    bus.emit('entity:killed', { id: unowned.id, killerId: 'survival-arena', cause: 'explosive' });
    assert.equal(awards.length, 0, 'unowned Swarm death must emit no XP/score award');
    assert.equal(drops.length, 0, 'SWARM-TRUTH-1: unowned Swarm death must drop zero Scrap chips');
    assert.equal(swarmDrops.killsSinceDrop(), 0, 'unowned Swarm death must not advance power-up drop counter');

    // 2) Player-owned turret kill -> full XP, 1x base Scrap chip, +1 drop progress.
    const turret = helpers.spawnEntity({
      type: 'drone', team: 0, ownerId: player.id, pos: { x: 40, z: 0 },
      data: { swarmDropTurret: true, ownerId: player.id },
    });
    const shotByTurret = helpers.spawnEntity({
      type: 'ship', team: 1, pos: { x: 140, z: 0 },
      data: { runCohort: SURVIVAL_COHORT_TAG, runWave: 1, lootTableId: 'wasp_swarmer' },
    });
    shotByTurret.alive = false;
    bus.emit('entity:killed', { id: shotByTurret.id, killerId: turret.id, cause: 'weapon' });
    assert.ok(awards.at(-1).xp > 0, 'player-owned turret kill awards XP');
    const baseChipCredits = drops.at(-1)?.items?.[0]?.credits || 0;
    assert.ok(baseChipCredits > 0, 'player-owned turret kill drops 1x base Scrap chip');
    assert.equal(swarmDrops.killsSinceDrop(), 1, 'player-owned turret kill advances drop counter');

    // 3) Player-thrown hazard death (player assist chain on victim + arena killer) -> full XP, 2.5x room pay chip, +1 drop progress.
    const thrown = helpers.spawnEntity({
      type: 'ship', team: 1, pos: { x: 120, z: 0 },
      data: { runCohort: SURVIVAL_COHORT_TAG, runWave: 1, lootTableId: 'wasp_swarmer' },
    });
    recordImpulseProvenance(thrown, { actorId: player.id, tag: 'massline', appliedTick: state.tick, magnitude: 4000 });
    thrown.alive = false;
    bus.emit('entity:killed', { id: thrown.id, killerId: 'survival-arena', cause: 'terrain_collision' });
    const thrownAward = awards.at(-1);
    assert.ok(thrownAward && thrownAward.xp > 0, 'player-thrown hazard kill must award XP');
    const thrownChipCredits = drops.at(-1)?.items?.[0]?.credits || 0;
    assert.equal(thrownChipCredits, Math.round(baseChipCredits * SWARM_ROOM_KILL_PAY), 'player-thrown hazard kill earns 2.5x Swarm room pay');
    assert.equal(swarmDrops.killsSinceDrop(), 2, 'player-thrown hazard kill advances power-up drop counter');

    // 4) A kamikaze dart that spent itself on its own fuse names itself as killer: it pays nothing
    //    and stays out of the clear share, so surviving a dart run does not cut the clear purse.
    const kamikaze = helpers.spawnEntity({
      type: 'ship', team: 1, pos: { x: 160, z: 0 },
      data: { runCohort: SURVIVAL_COHORT_TAG, runWave: 1, lootTableId: 'detonator_dart' },
    });
    kamikaze.alive = false;
    const awardsBeforeKamikaze = awards.length;
    bus.emit('entity:killed', { id: kamikaze.id, killerId: kamikaze.id, cause: 'explosive' });
    assert.equal(awards.length, awardsBeforeKamikaze, 'a self-popped kamikaze pays no kill XP');

    // 5) wave_cleared XP scales by credited kill share (2 credited of 3 counted -> 60 of 90 XP).
    bus.emit('run:waveCleared', { wave: 1, runWave: 1, completionKind: 'cohort', admitted: 4, killed: 4, starved: false });
    const clearAward = awards.find((a) => a.reason === 'wave_cleared');
    assert.ok(clearAward, 'wave clear with credited kills emits scaled wave_cleared XP');
    assert.equal(clearAward.xp, 60, 'SWARM-TRUTH-1: wave_cleared XP scales by credited share (2/3 of 90)');
  } finally {
    survivalRewards.destroy();
    swarmDrops.destroy();
  }
});

test('all 7 Swarm arenas and mine_drift keep shutter_lane_close mines on paired flank berms clear of the center arrival corridor', () => {
  // Live rule (since b3726ec0a): cryo_drift is a space-level arena — its room law is the
  // authored thermal layout (channels, islands, plume) in cryoDriftArena.js, which plants no
  // generic phase mines at all. The generic shutter_lane_close mine berth binds the six
  // phase-driven arenas, not the space-level ones.
  const arenas = [
    'helios_core',
    'cinder_sluice',
    'lagrange_crucible',
    'asteroid_mill',
    'the_hive',
    'storm_lattice',
  ];
  const anchor = { x: 0, z: 0 };
  for (const arenaId of arenas) {
    const install = planArenaInstall({
      arenaId,
      arenaPhase: 'shutter_lane_close',
      wave: 4,
      seed: 4242,
      anchor,
      laneGate: 'front',
    });
    assert.equal(install.mines.length, 4, `${arenaId} shutter_lane_close must keep 4 mines`);
    const frame = swarmEventFrame({ at: anchor, laneGate: 'front', seed: 4242, wave: 4 });
    let leftCount = 0;
    let rightCount = 0;
    for (const m of install.mines) {
      const dx = m.x - anchor.x;
      const dz = m.z - anchor.z;
      const acrossCoord = dx * frame.across.x + dz * frame.across.z;
      assert.ok(
        Math.abs(acrossCoord) >= 100,
        `${arenaId} mine at (${m.x.toFixed(0)}, ${m.z.toFixed(0)}) sits too close to arrival centerline (|across|=${Math.abs(acrossCoord).toFixed(1)})`,
      );
      if (acrossCoord < 0) leftCount++;
      else rightCount++;
    }
    assert.equal(leftCount, 2, `${arenaId} places 2 mines on left berm`);
    assert.equal(rightCount, 2, `${arenaId} places 2 mines on right berm`);
  }

  // Also verify mine_drift event card places its mines on flank berms clear of the spawn centerline.
  const bus = createBus();
  const minesPlaced = [];
  bus.on('mines:placeRequest', (p) => minesPlaced.push(p));
  const state = {
    simTime: 10,
    tick: 600,
    playerId: 1,
    entities: new Map([[1, { id: 1, team: 0, pos: { x: 0, z: 0 } }]]),
    run: { kind: 'survival', ruleset: SWARM_RULESET, arenaId: 'helios_core', seed: 4242, phase: 'active', wave: 8 },
  };
  const director = createSwarmEventDirector({ state, bus, registry: { get: () => null } });
  director.init();
  const card = SWARM_EVENT_BY_ID.mine_drift;
  assert.ok(card);
  const frame = swarmEventFrame({ at: anchor, laneGate: 'front', seed: 4242, wave: 8 });
  director.setFrame(frame);
  bus.emit('run:waveStarted', { wave: 8 });
  state.simTime = 10 + (card.windupS || 0) + 1;
  director.update(DT, state);
  assert.equal(minesPlaced.length, 4, 'mine_drift places 4 mines');
  for (const req of minesPlaced) {
    const acrossCoord = (req.pos.x - anchor.x) * frame.across.x + (req.pos.z - anchor.z) * frame.across.z;
    assert.ok(Math.abs(acrossCoord) >= 100, `mine_drift mine sits clear of spawn centerline (|across|=${Math.abs(acrossCoord).toFixed(1)})`);
  }
  director.destroy();
});
