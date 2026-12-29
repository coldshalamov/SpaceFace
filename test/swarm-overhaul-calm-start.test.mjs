// swarm-overhaul — CALM START. Owner playtest 2026-10-11 (Ricochet Foundry): about four seconds
// after spawning, having done nothing, the round paid a 100-kill chain. Causes found on the
// rendered route: the brood cohort spawned at wave start through the opening-lesson hold, some
// bodies were born inside rocks, self-steered bodies died on still rocks, and the wave's sag well
// dragged the arena furniture before any input. This suite drives the same door idle.
//
// (boot harness copied from round-zero-teaching-bodies.test.mjs)
// Phase 5.3 — ROUND ZERO (build_map §25 / ZERO_TO_HERO Phase 5.3).
//
// Ordinary Swarm opens with its generated horde immediately, even on a pristine profile. The
// one-enemy lesson remains available only when the launch explicitly selects openingLesson.
//
// These tests drive the REAL door (requestCrucibleRun -> game:started -> applySandboxSetup ->
// run:beginRequested), the REAL phase machine, the REAL wave owner through the REAL spawn budget,
// and the REAL arena/fields systems — the same seams the game runs.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { combat } from '../src/systems/combat.js';
import { fields } from '../src/systems/fields.js';
import { makeBudgetApi } from '../src/systems/spawnBudget.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalResults } from '../src/systems/survivalResults.js';
import { survivalRewards } from '../src/systems/survivalRewards.js';
import {
  SURVIVAL_ARENA_INTRO_TICKS,
  SURVIVAL_WAVE_INTRO_TICKS,
  survivalRun,
} from '../src/systems/survivalRun.js';
import { survivalWave } from '../src/systems/survivalWave.js';
import { swarmArena } from '../src/systems/swarmArena.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import {
  resetCrucibleMetaForTests,
  useCrucibleMetaStorage,
} from '../src/systems/survivalRecords.js';
import { buildCrucibleRetryRequest, clearCrucibleSetup, CRUCIBLE_ARENA_ID, crucibleSetupFor, requestCrucibleRun } from '../src/ui/crucibleLaunch.js';
import { installSandboxGameStartedHook } from '../src/ui/sandbox/sandboxSetup.js';
import { SHIPS } from '../src/data/ships.js';
import { COMBAT_LAB_STARTER_PACKAGES } from '../src/data/combatLabSetups.js';
import { swarmRosterFor } from '../src/data/swarmMode.js';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { noteSwarmPilotAction, swarmPilotHasActed } from '../src/systems/swarmSafety.js';
import { activeFoundryHall } from '../src/systems/foundryHallRuntime.js';
import { fakeBroodRows } from './helpers/broodRows.mjs';
import { quietWellCenter } from '../src/systems/swarmArena.js';

const DT = 1 / 60;
const SEED = 4242;
const LESSON_WELL_ID = 'swarm-opening-lesson-well';

function boot() {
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
  const player = { id: state.nextEntityId++, alive: true, pos: { x: 0, z: 0 }, type: 'ship' };
  state.entities.set(player.id, player);
  state.entityList.push(player);
  state.playerId = player.id;
  raw.on('entity:destroyed', (p) => budget.releaseEntity(p && p.id));

  // swarmArena asks the registry for the fields system when it plants the lesson well;
  // everything else the door touches (world/economy) is absent on purpose, which turns
  // those guarded setup steps into no-ops while the run events still fire for real.
  // The ships writer is stubbed, not absent: since the native-boot hardening the door
  // fails the loadout closed without a hull on the player (no hull, no run:loadoutReady,
  // no wave ever plans). The stub grants + fits through the same writer seam production uses.
  const shipsStub = {
    buyShip({ defId, setActive } = {}) {
      if (!defId) return false;
      const p = state.player;
      if (!Array.isArray(p.ownedShips)) p.ownedShips = [];
      let idx = p.ownedShips.findIndex((s) => s && s.defId === defId);
      if (idx < 0) {
        idx = p.ownedShips.length;
        p.ownedShips.push({ defId, fittings: [] });
      }
      if (setActive) p.activeShipIndex = idx;
      return true;
    },
    grantModule({ defId } = {}) {
      if (!defId) return false;
      const p = state.player;
      if (!Array.isArray(p.moduleInventory)) p.moduleInventory = [];
      const inst = { defId, instanceId: `stub-${p.moduleInventory.length + 1}` };
      p.moduleInventory.push(inst);
      return true;
    },
    fitModule({ slotIndex, instanceId, defId } = {}) {
      const p = state.player;
      const owned = Array.isArray(p.ownedShips) ? p.ownedShips[p.activeShipIndex] : null;
      if (!owned || !Number.isInteger(slotIndex) || slotIndex < 0) return false;
      if (!Array.isArray(owned.fittings)) owned.fittings = [];
      const want = instanceId != null
        ? (p.moduleInventory || []).find((m) => m && m.instanceId === instanceId)
        : (p.moduleInventory || []).find((m) => m && m.defId === defId);
      if (!want) return false;
      owned.fittings[slotIndex] = want.defId;
      return true;
    },
  };
  const registry = {
    get: (name) => (name === 'fields' ? fields : name === 'ships' ? shipsStub : null),
  };
  const ctx = { state, bus, helpers, registry };
  fields.init(ctx);
  runSession.init(ctx);
  survivalWave.init(ctx);
  survivalRun.init(ctx);
  helpers.broodRows = fakeBroodRows();
  swarmArena.init(ctx);
  survivalArena.init(ctx);
  return { state, bus, emitted, helpers, budget, spawned, ctx, player, fieldsSys: fields };
}

function tick(h, n = 1) {
  for (let i = 0; i < n; i++) {
    h.state.simTime += DT;
    h.state.tick += 1;
    survivalWave.update(DT);
    survivalRun.update(DT);
    swarmArena.update(DT);
  }
}

function named(emitted, event) {
  return emitted.filter((entry) => entry.event === event);
}

// The sandbox game:started hook is a module singleton: the first bus it binds to keeps the
// subscription, so every launch arm reuses that bus while `launchCtx` repoints the ctx.
let launchBus = null;
let launchCtx = null;
function armLaunch(h) {
  launchCtx = h.ctx;
  if (launchBus) return;
  launchBus = h.bus;
  installSandboxGameStartedHook(h.bus, () => launchCtx);
}

function fakeStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(String(key), String(value)),
    removeItem: (key) => map.delete(key),
  };
}

/** Drive the real door: launch config -> game:new -> game:started -> run:beginRequested. */
function launchCrucible(h, starterId = 'kinetic_baseline', arenaId = CRUCIBLE_ARENA_ID, openingLesson = false) {
  const setup = crucibleSetupFor({ starterId, seed: SEED, arenaId });
  assert.equal(setup.ok, true, 'the Crucible starter validates');
  if (openingLesson) setup.value.openingLesson = true;
  requestCrucibleRun(h.bus, setup.value);
  launchBus.emit('game:started');
}

function reachWaveOneActive(h) {
  tick(h, 1);                            // loadout -> arena_intro
  tick(h, SURVIVAL_ARENA_INTRO_TICKS);   // arena_intro -> wave_intro (plans wave 1)
  tick(h, SURVIVAL_WAVE_INTRO_TICKS);    // wave_intro -> active (dispatches tick-0 batches)
}

// ---------------------------------------------------------------------------

test('swarm-overhaul: a fresh ordinary opening fields its horde immediately without idle rewards', () => {
  resetCrucibleMetaForTests();
  const h = boot();
  armLaunch(h);
  useCrucibleMetaStorage(fakeStorage());
  launchCrucible(h);
  reachWaveOneActive(h);
  assert.equal(h.state.run.phase, 'active');
  const gate = activeFoundryHall(h.state).gateDoor.pos;
  const bearing = Math.atan2(gate.z - h.player.pos.z, gate.x - h.player.pos.x);
  assert.equal(h.player.rot, bearing, 'the first real wave aims the pilot through the gate');
  assert.equal(h.player.prevRot, bearing, 'interpolation preserves the opening heading');
  h.player.rot = 0.35;
  const plan = named(h.emitted, 'run:wavePlanned').at(-1).payload.plan;
  assert.notEqual(plan.openingLesson, true, 'first-run history does not switch to training');
  const openingCohort = h.spawned.filter((e) => e && e.data && e.data.runCohort && e.alive !== false);
  assert.ok(openingCohort.length > 1, `ordinary horde arrives immediately (${openingCohort.length} bodies)`);
  const openingKinds = new Set(plan.packages.map((pkg) => pkg.enemyId));
  assert.ok(openingKinds.size <= 3,
    `round 1's authored cohort is a calm start: at most 3 distinct kinds, not ${openingKinds.size} (${[...openingKinds].join(', ')})`);

  tick(h, 10 * 60); // ten idle seconds into the ordinary horde
  assert.equal(h.player.rot, 0.35, "the pilot keeps control of heading after setup");
  assert.equal(named(h.emitted, 'swarm:broodKills').length, 0, 'no brood died while the pilot idled');
  assert.equal(named(h.emitted, 'entity:killed').length, 0, 'nothing died while the pilot idled');
  assert.equal(h.state.run.score, 0, 'reward before input stays +0');
  assert.equal(swarmPilotHasActed(h.state), false, 'an idle stick has not latched a pilot act');
  assert.equal(named(h.emitted, 'run:waveCleared').length, 0, 'the round did not resolve itself');
  assert.ok(swarmArena.helpers.broodRows.count() > 0, 'ordinary brood remains live while the pilot idles');
  const arenaFields = fields._kernel && typeof fields._kernel.list === 'function'
    ? fields._kernel.list().filter((f) => String(f.id).startsWith('survival_arena_field'))
    : [];
  assert.equal(arenaFields.some((f) => f.id === LESSON_WELL_ID), false, 'ordinary horde does not install the optional lesson well');
  survivalArena.reset?.();
});

test('the practice and resume doors keep the pilot heading on round one', () => {
  for (const extras of [{ practice: true }, { resume: { run: { wave: 0 } } }]) {
    resetCrucibleMetaForTests();
    const h = boot();
    armLaunch(h);
    useCrucibleMetaStorage(fakeStorage());
    const setup = crucibleSetupFor({ starterId: 'kinetic_baseline', seed: SEED, arenaId: CRUCIBLE_ARENA_ID });
    assert.equal(requestCrucibleRun(h.bus, { ...setup.value, ...extras }), true);
    launchBus.emit('game:started');
    h.player.rot = 0.42;
    reachWaveOneActive(h);
    assert.equal(h.state.run.phase, 'active');
    assert.equal(h.state.run.wave, 1);
    assert.equal(h.player.rot, 0.42);
    survivalArena.reset?.();
  }
});

// Wave-1 cohort doctrine does not ram. swarmDoctrineStamp rewrites wasp_swarmer onto
// pack_pursuit: an orbit at 130 WU with guns on the press phase (combatDoctrine.js),
// not a body impact. explicitRamAuthorization needs intent.ramPlate plus a heavy or
// capital band (operational mass >= 140, aiPorts.operationalBandsFor). The lesson and
// the wave-1 roster are wasp_swarmer, mass 16. detonator_run is a kamikaze and unlocks
// at fromWave 5. Held guns do not hold bodies; this stub has no physics, so a rock
// grind or a hive-wall collision cannot show up here.
const HEAVY_MASS = 140;

function zeroInput(state) {
  const input = state.input || (state.input = {});
  input.fire = false;
  input.moveX = 0;
  input.moveZ = 0;
  input.turnIntent = 0;
  input.boost = false;
  input.brake = false;
  input.autoFire = false;
}

// fh2-x-swarm-rooms-cut: the Hive left Swarm; the Cryo Graveyard is the law room checked beside
// the Foundry.
test('an idle 120s on seed 4242 does not win wave 1 in the Foundry or the Cryo Graveyard', () => {
  const starter = COMBAT_LAB_STARTER_PACKAGES.find((p) => p.id === 'ricochet_runner');
  const ship = SHIPS.find((row) => row.id === starter.hullId);
  assert.ok(ship && ship.hull > 0, 'ricochet runner has a hull');
  const waveOne = swarmRosterFor(1).map((entry) => entry.enemyId);
  assert.deepEqual(waveOne, ['wasp_swarmer']);
  for (const id of waveOne) {
    const def = ENEMY_TYPES.find((row) => row.id === id);
    assert.ok(def, id);
    assert.ok(def.mass < HEAVY_MASS, `${id} is not a heavy ram band`);
    assert.notEqual(def.combatDoctrineId, 'detonator_run');
  }

  for (const arenaId of [CRUCIBLE_ARENA_ID, 'cryo_drift']) {
    resetCrucibleMetaForTests();
    const h = boot();
    armLaunch(h);
    useCrucibleMetaStorage(fakeStorage());
    launchCrucible(h, 'ricochet_runner', arenaId);
    reachWaveOneActive(h);
    assert.equal(h.state.run.phase, 'active', arenaId);
    assert.equal(h.state.run.wave, 1, arenaId);
    assert.equal(h.state.run.arenaId, arenaId);
    zeroInput(h.state);
    // The door's dummy player has no hull field. Stamp the starter's authored full
    // hull; ships.js derivation is not on this stub.
    h.player.hull = ship.hull;
    h.player.hullMax = ship.hull;
    const resolvedAtActive = survivalWave._resolved;
    const cohort = h.spawned.filter((e) => e && e.data && e.data.runCohort);
    assert.ok(cohort.length >= 1, `${arenaId} fields the lesson cohort`);
    for (const body of cohort) {
      const mass = Number(body.mass) || 0;
      const doctrine = body.data.ai && body.data.ai.combatDoctrineId;
      const ramPlate = !!(body.data.intent && body.data.intent.ramPlate === true);
      const ace = body.data.gimmickTag === 'ram-plate';
      assert.equal(doctrine, 'pack_pursuit', `${arenaId} cohort doctrine`);
      assert.ok(mass < HEAVY_MASS, `${arenaId} cohort mass ${mass} is not a ram band`);
      assert.equal(ramPlate, false, `${arenaId} cohort has no ram plate`);
      assert.equal(ace, false, `${arenaId} cohort is not a ram-plate ace`);
      assert.notEqual(doctrine, 'detonator_run');
    }

    tick(h, 120 * 60);
    assert.equal(named(h.emitted, 'run:waveCleared').length, 0, `${arenaId} wave 1 did not clear`);
    assert.equal(h.state.run.wave, 1, arenaId);
    assert.equal(h.state.run.phase, 'active', arenaId);
    assert.equal(survivalWave._resolved, resolvedAtActive, `${arenaId} _resolved stayed put`);
    // Gate rows kills_before_input and reward_before_input. The stub has no
    // solver, so a parked-rock ram cannot show up here; room-settle pins that
    // wave 1 is not parked. This pins the door: nothing died, the latch is
    // still quiet, and a slingshot bank in that gap pays no score.
    assert.equal(named(h.emitted, 'entity:killed').length, 0, `${arenaId} kills before input are 0`);
    assert.equal(swarmPilotHasActed(h.state), false, `${arenaId} idle has no pilot act`);
    assert.equal(h.state.run.score, 0, `${arenaId} reward before input is +0`);
    assert.equal(runSession.award({ score: 202, reason: 'stunt_bank', bankActs: ['Slingshot'] }), false);
    assert.equal(h.state.run.score, 0, `${arenaId} a bank during the idle still pays +0`);
    assert.equal(h.player.hull, ship.hull, `${arenaId} player hull stayed full`);
    assert.equal(h.player.hullMax, ship.hull, arenaId);
    const later = h.spawned.filter((e) => e && e.alive !== false && e.data && e.data.runCohort);
    for (const body of later) {
      const doctrine = body.data.ai && body.data.ai.combatDoctrineId;
      const mass = Number(body.mass) || 0;
      const ramPlate = !!(body.data.intent && body.data.intent.ramPlate === true);
      assert.notEqual(doctrine, 'detonator_run', arenaId);
      assert.ok(mass < HEAVY_MASS && ramPlate !== true, `${arenaId} late cohort does not ram`);
    }
    survivalArena.reset?.();
  }
});

test('swarm-overhaul: explicit training well only plants at a quiet furniture-free center', () => {
  resetCrucibleMetaForTests();
  const h = boot();
  armLaunch(h);
  useCrucibleMetaStorage(fakeStorage());
  launchCrucible(h, 'kinetic_baseline', CRUCIBLE_ARENA_ID, true);
  assert.equal(named(h.emitted, 'run:started').at(-1)?.payload.openingLesson, true,
    'the explicit training choice reaches the run state');
  reachWaveOneActive(h);
  assert.equal(named(h.emitted, 'run:wavePlanned').at(-1).payload.plan.openingLesson != null, true,
    'the explicit training run uses the lesson planner');
  const lesson = named(h.emitted, 'run:wavePlanned').at(-1).payload.plan.openingLesson;
  const center = quietWellCenter(h.state, h.player.pos, lesson.well, lesson.well.radius);
  const well = fields._kernel.list().find((f) => f.id === LESSON_WELL_ID);
  if (center == null) {
    assert.equal(well, undefined, 'no safe placement means no free-running debris blender');
    assert.equal(swarmArena._lessonWellPlacement, null);
    return;
  }
  assert.ok(well, 'a safe authored disc installs the lesson well');
  assert.deepEqual(well.center, center);
  for (const e of h.state.entities.values()) {
    if (!e || e.alive === false || e.type !== 'asteroid' || e.collides === false) continue;
    if (e.data && e.data.openingLesson) continue;
    const reach = well.radius + (Number.isFinite(e.radius) ? e.radius : 0);
    assert.ok(Math.hypot(e.pos.x - well.center.x, e.pos.z - well.center.z) >= reach,
      `furniture ${e.id} sits outside the lesson well`);
  }
});

test('a one-enemy start continues the scored Swarm round and Retry reopens the same lesson', () => {
  resetCrucibleMetaForTests();
  useCrucibleMetaStorage(fakeStorage());
  const h = boot();
  armLaunch(h);
  const combatSystem = Object.create(combat);
  combatSystem.init(h.ctx);
  survivalRewards.init(h.ctx);
  survivalResults.init(h.ctx);
  const liveShips = (playing) => playing.state.entityList.filter(e =>
    e.type === 'ship' && e.alive !== false && e.data?.runCohort === 'survival');
  try {
    launchCrucible(h, 'kinetic_baseline', CRUCIBLE_ARENA_ID, true);
    reachWaveOneActive(h);
    assert.equal(h.state.run.practice, false);
    assert.equal(liveShips(h).length, 1);
    noteSwarmPilotAction(h.state);
    combatSystem.kill(liveShips(h)[0], h.player.id, { origin: { kind: 'weapon' } });
    assert.ok(h.state.run.score > 0, 'the lesson kill scores through the normal run reward owner');
    tick(h, 4 * 60);
    assert.equal(h.state.run.wave, 1);
    assert.equal(h.state.run.phase, 'active');
    assert.ok(liveShips(h).length > 1, 'the ordinary pack follows the lesson in Round 1');

    h.player.vel = { x: 0, z: 0 };
    combatSystem.kill(h.player, null, { context: 'collision_terrain' });
    const result = survivalResults.lastResult();
    assert.equal(result.stopReason, 'player_death');
    assert.equal(result.recordRules.mode, 'swarm');
    assert.ok(result.score > 0);

    const retry = buildCrucibleRetryRequest();
    assert.equal(retry.setup.seed, SEED);
    const replay = boot();
    armLaunch(replay);
    assert.equal(requestCrucibleRun(replay.bus, retry.setup, retry.ruleset), true);
    launchBus.emit('game:started');
    reachWaveOneActive(replay);
    assert.equal(liveShips(replay).length, 1);
    assert.equal(replay.state.run.score, 0);
  } finally {
    survivalRewards.destroy();
    survivalResults.destroy();
    survivalArena.reset?.();
    clearCrucibleSetup();
    useCrucibleMetaStorage(null);
  }
});
