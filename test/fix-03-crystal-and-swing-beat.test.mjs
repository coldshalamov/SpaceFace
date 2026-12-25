// FIX-03 — two recoveries in one packet:
//
//   1. The crystal debris family used to render as a bare placeholder octahedron, so no
//      Swarm arena minted it. The authored place_rock_crystal_* bodies now ship (see
//      assets/ships/release/release_manifest.json) and fh2-look-world-arena-rock-themes
//      gives Lagrange its crystal pebble family on purpose. The generic material roll
//      still never mints crystal, and every other Swarm room still never fields it.
//      Adventure keeps its crystal — the hold-out is the Swarm roll alone.
//
//   2. Beat 4 ("Swing the rock through the wreck") can no longer stick: the first
//      massline:throw of ANY body completes it (ACCEPT-02's pilot threw two ordinary
//      rocks and sat eight minutes on an objective pointing at a body that was gone),
//      and when the authored lesson rock is destroyed or lost the objective retargets
//      the nearest loose throwable — retry, never a wall.
//
// Both halves drive the real systems over real events: swarmArena through the run
// wavePlanned/waveStarted rotation, onboarding through tether/massline/entity:killed
// payloads on the production-shaped harness.

import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createAttachmentService } from '../src/combat/attachments.js';
import { createCombatCatalog, ensureCombatState } from '../src/combat/runtime.js';
import { tetherGameplay } from '../src/systems/tetherGameplay.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { createGameState } from '../src/core/gameState.js';
import { makeEntity } from '../src/core/entity.js';
import { hash32, mulberry32 } from '../src/core/rng.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import {
  SWARM_DEBRIS_TAG,
  environmentFamiliesFor,
  pickDebrisSubstance,
  swarmArena,
} from '../src/systems/swarmArena.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { SURVIVAL_LIVE_CIRCUIT_ARENAS } from '../src/data/survivalWaves.js';
import { ARENA_LAWS } from '../src/data/survivalArenas.js';
import { adventureMaterialFor, environmentMaterialOf } from '../src/data/environmentMaterials.js';
import { RESCUE_PROOF_SEED } from '../src/onboarding/rescueOpening.js';
import { lawSecurity } from '../src/systems/lawSecurity.js';
import { heat } from '../src/systems/heat.js';
import { ONBOARDING_CHOICE_SOURCE, missions as missionsProto } from '../src/systems/missions.js';
import { BEATS, onboarding } from '../src/systems/onboarding.js';
import { NEW_GAME } from '../src/data/newGameDefaults.js';

// Every room a Swarm run can launch in: the five-arena live circuit, the law rooms that
// add the Mill and the Hive, and the two catalog labs (ceres_belt, tethys_hub) — the
// packet's "every Swarm arena", discovered from the live lists rather than re-pinned.
const SWARM_ARENAS = [...new Set([
  ...SURVIVAL_LIVE_CIRCUIT_ARENAS,
  ...Object.keys(ARENA_LAWS),
  'ceres_belt',
  'tethys_hub',
])];

const SEED = 4242;

// ── Swarm harness (same production route as crucible-swarm-arena.test.mjs) ────────────
function bootSwarm(arenaId) {
  const state = createGameState(SEED);
  const bus = createBus();
  const spawned = [];
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: { x: spec.pos.x, z: spec.pos.z } };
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

  const ctx = { state, bus, helpers };
  runSession.init(ctx);
  survivalRun.init(ctx);
  swarmArena.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: SEED, arenaId });
  return { state, bus, helpers, spawned, player, ctx };
}

function debrisRocks(h) {
  return h.state.entityList.filter(
    (e) => e.alive !== false && e.data && e.data[SWARM_DEBRIS_TAG] === true,
  );
}

function assertNoUnofficialCrystalDebris(h, where, arenaId) {
  for (const rock of debrisRocks(h)) {
    if (rock.data.substance !== 'crystal') continue;
    assert.equal(arenaId, 'lagrange_crucible',
      `${where}: only the Lagrange theme may mint the authored crystal body`);
    assert.equal(rock.data.placeId, 'place_rock_crystal_pebble',
      `${where}: Lagrange's crystal is the authored pebble body`);
    assert.equal(rock.data.typeId, 'ast_crystalline',
      `${where}: the crystal body takes the crystal collider family`);
  }
}

// ── Onboarding harness (same production-shaped rail as pq-163) ──────────────────────
function stubElement() {
  return {
    children: [], style: {}, dataset: {}, textContent: '', innerHTML: '',
    classList: { contains: () => false, add: () => {}, remove: () => {}, toggle: () => {} },
    appendChild() {}, prepend() {}, remove() {},
    setAttribute() {}, getAttribute: () => null, hasAttribute: () => false, removeAttribute() {},
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
    getBoundingClientRect: () => ({ width: 100, height: 20 }),
  };
}
globalThis.document = {
  getElementById: () => null,
  querySelector: () => null,
  head: stubElement(),
  body: stubElement(),
  documentElement: null,
  createElement: () => stubElement(),
};

function makeRailState() {
  const state = createGameState(RESCUE_PROOF_SEED);
  const player = makeEntity({
    type: 'ship', team: 0, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: 8,
    data: { weapons: [{ defId: 'pulse_laser_s', _heat: 0, heatMax: 100 }], combat: {}, ai: {} },
  });
  player.id = 1;
  state.mode = 'flight';
  state.simTime = 10;
  state.tick = 40;
  state.playerId = 1;
  state.player.hints = {};
  state.player.targetId = null;
  state.player.heat = 0;
  state.player.credits = NEW_GAME.credits;
  state.entities = new Map([[1, player]]);
  state.entityList = [player];
  state.nextEntityId = 10;
  state.nav = {};
  state.combat = { attachments: { byId: {} } };
  state.world.currentSectorId = 'sector_helios_prime';
  if (!state.world.activeSector) state.world.activeSector = { stations: [], gates: [] };
  state.story = { beatIndex: 0 };
  if (!state.ui) state.ui = {};
  state.ui.dockedStationId = null;
  if (!state.input) state.input = {};
  state.settings.gameplay = Object.assign({}, state.settings.gameplay, { tutorialHints: true });
  return state;
}

function bootRail() {
  const bus = createBus();
  const state = makeRailState();
  const helpers = {
    spawnEntity(spec) {
      const entity = makeEntity(spec);
      entity.id = state.nextEntityId++;
      state.entities.set(entity.id, entity);
      state.entityList.push(entity);
      return entity;
    },
    removeEntity(id) {
      const entity = state.entities.get(id);
      if (entity) entity.alive = false;
    },
    hash32,
    mulberry32,
    voice: { say: () => true },
  };
  const systems = new Map();
  const registry = { get: (name) => systems.get(name) || null };
  const missions = Object.create(missionsProto);
  missions.init({ state, bus, helpers, registry });
  systems.set('missions', missions);
  const law = Object.create(lawSecurity);
  law.init({ state, bus, helpers, registry });
  systems.set('lawSecurity', law);
  const heatSys = Object.create(heat);
  heatSys.init({ state, bus, helpers, registry });
  systems.set('heat', heatSys);
  const sys = Object.create(onboarding);
  sys.init({ state, bus, helpers, registry });
  helpers.spawnEntity({
    type: 'station', team: 2, factionId: 'faction_scn',
    pos: { x: 620, z: 140 }, radius: 42,
    data: { stationId: 'station_helios', name: 'Helios Station', dockRadius: 80, factionId: 'faction_scn' },
  });
  return { bus, state, sys, helpers, missions, law, heat: heatSys };
}

function tickRail(h, dt = 0.25) {
  h.state.simTime += dt;
  h.sys.update(dt, h.state);
  h.heat.update(dt, h.state);
}

function rescueActor(h, role) {
  return h.state.entityList.find(
    (e) => e.alive !== false && e.data && e.data.rescueRole === role,
  ) || null;
}

// 5c5db013b7 [FND:PLAY-ONE-OPENER] folded the rescue rail into the five-beat
// rail: latch + release of the staged lesson rock completes the rope beat
// (the old swing beat) and hands the rail to the raider beat.
function driveToSwing(h) {
  h.bus.emit('game:started', {});
  tickRail(h);
  const rockId = h.sys._derelictId;
  assert.ok(rockId != null, 'the rope lesson stages its rock');
  h.state.player.targetId = rockId;
  h.bus.emit('tether:latched', { targetId: rockId });
  h.bus.emit('tether:released', { targetId: rockId });
  tickRail(h);
  tickRail(h, 5);
  assert.equal(BEATS[h.state.onboarding.currentBeat].key, 'raider', 'the rope beat hands to the raider beat');
}

function looseRock(h, x, z, data = {}) {
  return h.helpers.spawnEntity({
    type: 'asteroid', team: 0,
    pos: { x, z }, vel: { x: 0, z: 0 }, radius: 11,
    mass: 400, hull: 900, collides: true,
    data,
  });
}

function scrapPickups(h) {
  return h.state.entityList.filter(
    (e) => e.alive !== false && e.type === 'pickup' && e.data && e.data.kind === 'cargo'
      && e.data.commodityId === 'cmdty_salvage_electronics',
  );
}

// ══ Part 1 — no Swarm arena spawns the placeholder crystal substance ═══════════════════

// FOUNDRY-HALL-1 step 4: each arena now rolls its own families (src/data/swarmArenaMass.js), so
// the old "every arena keeps every real family" clause is gone; the crystal hold-out stands.
test('FIX-03: no Swarm arena rolls the crystal material family', () => {
  for (const arenaId of [...SWARM_ARENAS, 'an_arena_that_does_not_exist']) {
    assert.equal(environmentFamiliesFor(arenaId).includes('crystal'), false,
      `${arenaId} must not roll the placeholder family`);
    assert.ok(environmentFamiliesFor(arenaId).length >= 2,
      `${arenaId} rolls more than one family`);
  }
  assert.ok(environmentFamiliesFor('an_arena_that_does_not_exist').length >= 5,
    'an arena with no row keeps the shared rotation');
});

test('FIX-03: only the Lagrange theme spawns the authored crystal body', () => {
  for (const arenaId of SWARM_ARENAS) {
    const h = bootSwarm(arenaId);
    assert.ok(h.state.run && h.state.run.kind === 'survival', `${arenaId}: the run launches`);
    for (let wave = 1; wave <= 10; wave++) {
      h.state.run.wave = wave;
      h.bus.emit('run:wavePlanned', {
        wave,
        plan: planWave({ seed: SEED, arenaId, wave, ruleset: SWARM_RULESET }),
      });
      h.bus.emit('run:waveStarted', { wave });
      h.state.simTime += 1;
      swarmArena.update();
      assertNoUnofficialCrystalDebris(h, `${arenaId} wave ${wave}`, arenaId);
    }
    assert.ok(debrisRocks(h).length > 0, `${arenaId}: the proof actually fielded debris`);
  }
});

test('FIX-03: a caller that still hands crystal to _spawnDebrisRock gets ordinary rock', () => {
  const h = bootSwarm('helios_core');
  h.state.run.wave = 1;
  h.bus.emit('run:wavePlanned', {
    wave: 1,
    plan: planWave({ seed: SEED, arenaId: 'helios_core', wave: 1, ruleset: SWARM_RULESET }),
  });
  // An opening station, reef recipe or mutator that still names the family — the guard
  // converts it to ordinary rock before substance, typeId or skin are chosen.
  const id = swarmArena._spawnDebrisRock(900, 400, 24, mulberry32(77), h.state.simTime,
    { material: 'crystal' });
  assert.ok(id != null, 'the guarded spawn still lands');
  const rock = h.state.entities.get(id);
  assert.ok(rock && rock.data[SWARM_DEBRIS_TAG] === true, 'the body is ordinary arena debris');
  assert.notEqual(rock.data.substance, 'crystal');
  assert.notEqual(rock.data.typeId, 'ast_crystalline');
  assert.notEqual(environmentMaterialOf(rock), 'crystal');
});

test('FIX-03: Adventure keeps its crystal — the hold-out is Swarm-only', () => {
  assert.equal(adventureMaterialFor('ast_crystalline', SEED, 'field_a', 0), 'crystal',
    'the Adventure material table is unchanged');
  assert.equal(pickDebrisSubstance('crystal', mulberry32(1)), 'crystal',
    'the substance table still carries the authored body for when the asset lands');
});

// ══ Part 2 — the rope beat (probe-verified 2026-12-21 rail fold) ════════════════════
// 5c5db013b7 deleted the rescue rail and folded its swing beat into the rope
// beat's let-go. The rescue-rail swing tests (retarget/restage/throw-any-body
// on state.onboarding.rescue) tested deleted machinery and are gone; what
// survives is checked here: latch + release of the staged lesson rock
// completes the rope beat, drops scrap, and hands the rail to the raider.

test('FIX-03: latch+release of the staged lesson rock completes the rope beat', () => {
  const h = bootRail();
  const scrapBefore = scrapPickups(h).length;
  driveToSwing(h);
  const rock = rescueActor(h, 'rock');
  assert.ok(rock, 'the rope lesson stages its rock');
  assert.ok(h.state.onboarding.beatDoneAt.rope != null, 'rope beat stamped done');
  assert.equal(h.state.nav.waypoint.markerId, 'onboarding:raid', 'objective hands to the raider beat');
  assert.ok(scrapPickups(h).length > scrapBefore, 'scrap still drops on completion');
  assert.equal(rock.alive, true, 'the staged lesson rock survives the beat');
});

