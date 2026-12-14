// fh2-look-world-arena-rock-themes: the rocks you throw belong to the room. The one
// arena-to-body table is complete for every Swarm arena, every id is an existing authored
// rock body with a release GLB, and the tier body lists now cover the themed families so
// the content manifest warms what the spawner mints.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { survivalArena } from '../src/systems/survivalArena.js';
import { SWARM_DEBRIS_TAG, swarmArena } from '../src/systems/swarmArena.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import {
  ARENA_ROCK_BODY_IDS,
  SWARM_ARENA_LADDER,
  rockBodyIdsFor,
  themedRockBodyFor,
} from '../src/data/swarmArenaLadder.js';
import { ROCK_BODIES } from '../src/data/rockSubstances.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';

const rockBodyById = new Map(ROCK_BODIES.map((body) => [body.id, body]));
const releaseManifest = JSON.parse(
  readFileSync(new URL('../assets/ships/release/release_manifest.json', import.meta.url), 'utf8'),
);
const releaseIds = new Set((releaseManifest.assets || []).map((row) => row.id));
const releasePaths = new Set((releaseManifest.assets || []).map((row) => row.release));

function manifestHasPlace(id) {
  return releaseIds.has(`place_${id}`) && releasePaths.has(`assets/ships/release/parts/places/place_${id}.glb`);
}

test('every Swarm arena has a row in the one theme table', () => {
  for (const arena of COMBAT_LAB_ARENAS) {
    assert.ok(Object.hasOwn(ARENA_ROCK_BODY_IDS, arena.id), `${arena.id} has a row`);
  }
  assert.deepEqual(Object.keys(ARENA_ROCK_BODY_IDS).sort(), COMBAT_LAB_ARENAS.map((a) => a.id).sort(),
    'the table names exactly the Swarm arena catalog, no Adventure-only key');
});

test('every themed id is a real ROCK_BODIES body with a release GLB', () => {
  for (const [arenaId, ids] of Object.entries(ARENA_ROCK_BODY_IDS)) {
    for (const id of ids) {
      const body = rockBodyById.get(id);
      assert.ok(body, `${arenaId}: ${id} is a ROCK_BODIES id`);
      assert.ok(manifestHasPlace(id), `${arenaId}: ${id} has places/place_${id}.glb in the release manifest`);
    }
  }
});

test('the three rooms carry the brief’s families', () => {
  const foundry = ARENA_ROCK_BODY_IDS.helios_core;
  assert.ok(foundry.includes('rock_slag_pebble'), 'Foundry pebbles are slag');
  assert.ok(foundry.includes('rock_junk_pebble'), 'Foundry offers junk as the second family');
  assert.ok(foundry.includes('rock_slag_boulder') && foundry.includes('rock_slag_monolith'),
    'Foundry boulders and monoliths are slag');

  const lagrange = ARENA_ROCK_BODY_IDS.lagrange_crucible;
  assert.ok(lagrange.includes('rock_reef_metal_pebble'), 'Lagrange pebbles are dark reef metal');
  assert.ok(lagrange.includes('rock_crystal_pebble'), 'Lagrange offers crystal');
  assert.ok(lagrange.includes('rock_reef_metal_boulder') && lagrange.includes('rock_reef_metal_monolith'),
    'Lagrange boulders and monoliths are reef metal');

  const cryo = ARENA_ROCK_BODY_IDS.cryo_drift;
  assert.ok(cryo.includes('rock_ice_pebble'), 'Cryo pebbles are ice');
  assert.ok(cryo.includes('rock_silicate_pebble'), 'Cryo offers silicate');
  assert.ok(cryo.includes('rock_ice_boulder') && cryo.includes('rock_ice_monolith'),
    'Cryo boulders and monoliths are ice');
});

test('rockBodyIdsFor answers only the tier’s allowed classes', () => {
  const [pebble, boulder, monolith, wreck] = SWARM_ARENA_LADDER;
  const foundryPebble = rockBodyIdsFor('helios_core', pebble);
  assert.ok(foundryPebble.length > 0);
  assert.ok(foundryPebble.every((id) => rockBodyById.get(id).sizeClass === 'pebble'));

  const foundryBoulder = rockBodyIdsFor('helios_core', boulder);
  assert.ok(foundryBoulder.some((id) => rockBodyById.get(id).sizeClass === 'boulder'));
  assert.ok(foundryBoulder.some((id) => rockBodyById.get(id).sizeClass === 'pebble'),
    'the boulder tier keeps the pebbles it can still field');

  const foundryMonolith = rockBodyIdsFor('helios_core', monolith);
  assert.ok(foundryMonolith.some((id) => rockBodyById.get(id).sizeClass === 'monolith'));

  assert.deepEqual(rockBodyIdsFor('helios_core', wreck), rockBodyIdsFor('helios_core', null),
    'the wreck tier can field every class');
  assert.deepEqual(rockBodyIdsFor('lagrange_crucible', 'pebble_field'), rockBodyIdsFor('lagrange_crucible', pebble),
    'a tier id answers like the tier object');
});

test('unknown arenas and unknown tiers are safe and keep the fallback path', () => {
  assert.deepEqual(rockBodyIdsFor('sector_helios_prime', SWARM_ARENA_LADDER[0]), []);
  assert.deepEqual(rockBodyIdsFor(null, SWARM_ARENA_LADDER[0]), []);
  assert.deepEqual(rockBodyIdsFor('helios_core', { capClass: 'nonsense' }), []);
  assert.deepEqual(rockBodyIdsFor('helios_core', { capClass: 'pebble' }).length > 0, true);
  for (const arenaId of ['ceres_belt', 'tethys_hub', 'cinder_sluice', 'storm_lattice', 'asteroid_mill', 'the_hive']) {
    assert.deepEqual(rockBodyIdsFor(arenaId, SWARM_ARENA_LADDER[0]), [],
      `${arenaId} keeps its existing arena mass cast`);
  }
});

test('the tier body lists now warm every themed family the spawner can mint', () => {
  const tierIds = new Set(SWARM_ARENA_LADDER.flatMap((tier) => tier.bodyIds));
  for (const ids of Object.values(ARENA_ROCK_BODY_IDS)) {
    for (const id of ids) assert.ok(tierIds.has(id), `${id} is a ladder body row`);
  }
});

test('a themed pick matches the spawned size class and is deterministic', () => {
  const ids = ARENA_ROCK_BODY_IDS.helios_core;
  const pebble = themedRockBodyFor(ids, 'pebble', 0.99);
  assert.equal(pebble.sizeClass, 'pebble');
  assert.equal(themedRockBodyFor(ids, 'pebble', 0.99), pebble, 'same roll, same body');
  assert.equal(themedRockBodyFor(ids, 'wreck', 0.5), null, 'no rock body is wreck class');
  assert.equal(themedRockBodyFor([], 'pebble', 0.5), null);
});

// ── The ordinary Swarm route: real wave plans, the real arena system ───────────────────
const SEED = 4242;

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
  // The room owner installs the Lagrange/Cryo space level (its pockets are the rocks the
  // player actually gets); swarmArena then fills them.
  survivalArena.init(ctx);
  swarmArena.init(ctx);
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed: SEED, arenaId });
  return { state, bus };
}

function debrisRocks(h) {
  return h.state.entityList.filter(
    (entity) => entity.alive !== false && entity.data && entity.data[SWARM_DEBRIS_TAG] === true,
  );
}

test('the real wave-1 field mints only the room’s themed bodies', () => {
  for (const arenaId of ['helios_core', 'lagrange_crucible', 'cryo_drift']) {
    const h = bootSwarm(arenaId);
    assert.ok(h.state.run && h.state.run.kind === 'survival', `${arenaId}: the run launches`);
    h.state.run.wave = 1;
    h.bus.emit('run:wavePlanned', {
      wave: 1,
      plan: planWave({ seed: SEED, arenaId, wave: 1, ruleset: SWARM_RULESET }),
    });
    h.bus.emit('run:waveStarted', { wave: 1 });
    h.state.simTime += 1;
    swarmArena.update();

    const rocks = debrisRocks(h);
    assert.ok(rocks.length > 0, `${arenaId}: the field is not empty`);
    const themed = new Set(ARENA_ROCK_BODY_IDS[arenaId]);
    const authored = rocks.filter((rock) => typeof rock.data.placeId === 'string'
      && rock.data.placeId.startsWith('place_rock_'));
    assert.ok(authored.length > 0, `${arenaId}: the field carries authored rock bodies`);
    for (const rock of authored) {
      const bodyId = rock.data.placeId.slice('place_'.length);
      assert.ok(themed.has(bodyId), `${arenaId}: ${bodyId} belongs to the room's family table`);
    }
    // The space rooms' pocket planner mints boulders at wave 1 even though the debris tier
    // caps at pebble; the room's family must still cover them (the old tier filter let the
    // Lagrange boulders fall back to silicate). The Foundry keeps its pebble opening.
    if (arenaId === 'helios_core') continue;
    const boulders = authored.filter((rock) => (rock.radius || 0) >= 14);
    assert.ok(boulders.length > 0, `${arenaId}: wave 1 has boulder-class pocket rocks`);
    for (const rock of boulders) {
      const bodyId = rock.data.placeId.slice('place_'.length);
      const row = ARENA_ROCK_BODY_IDS[arenaId];
      assert.ok(row.includes(bodyId) && rockBodyById.get(bodyId).sizeClass !== 'pebble',
        `${arenaId}: boulder ${bodyId} is one of the room's boulder families`);
    }
  }
});

test('a rock is cast in a themed body of its own material family', () => {
  const spawnRocks = (arenaId, material, count = 24) => {
    const h = bootSwarm(arenaId);
    const out = [];
    for (let i = 0; i < count; i += 1) {
      const roll = (i + 0.5) / count;
      const id = swarmArena._spawnDebrisRock(40 * i, 0, 10, () => roll, h.state.simTime || 0, { material });
      const rock = h.state.entities.get(id);
      assert.ok(rock, `${arenaId}: rock ${i} spawns`);
      out.push(rock);
    }
    return out;
  };
  // Foundry: the metal slot is real metal (the opener is where a new pilot first ropes it),
  // cast in the room's metallic-ore body; slag answers the rock slot. The old themed pick
  // rolled any body and silently deleted the material the arena's mass table declares.
  const foundryMetal = spawnRocks('helios_core', 'metal');
  for (const rock of foundryMetal) {
    const d = rock.data;
    assert.equal(d.substance, 'metallic_ore', 'the Foundry metal slot casts metallic ore');
    assert.equal(d.material, 'metal');
    assert.equal(d.reflectivity, 1, 'metal reflects');
    assert.equal(d.opticMaterial, 'metal');
    assert.equal(d.conductivity, 1, 'metal conducts');
    assert.equal(rock.type, 'asteroid', 'the type decision stays on the rolled material');
  }
  const foundryRock = spawnRocks('helios_core', 'rock');
  assert.ok(foundryRock.every((rock) => rock.data.substance === 'slag'),
    'the Foundry rock slot casts its slag body');
  // Lagrange: every declared family answers with its own body. Crystal is a future body in
  // the room's row, but FIX-03's placeholder hold-out keeps it out of every spawned rock.
  const lagrangeRock = spawnRocks('lagrange_crucible', 'rock');
  assert.ok(lagrangeRock.every((rock) => rock.data.substance === 'silicate'),
    'the Lagrange rock slot casts silicate');
  const lagrangeMetal = spawnRocks('lagrange_crucible', 'metal');
  assert.ok(lagrangeMetal.every((rock) => rock.data.substance === 'reef_metal'),
    'the Lagrange metal slot casts reef metal');
  for (const rock of lagrangeMetal) assert.equal(rock.data.reflectivity, 1, 'reef metal reflects');
  const lagrangeVolatile = spawnRocks('lagrange_crucible', 'volatile');
  assert.ok(lagrangeVolatile.every((rock) => rock.data.substance === 'cooked_rock'),
    'the Lagrange volatile slot casts cooked rock');
  // Cryo: ice and its second pebble family answer their own slots.
  const cryoIce = spawnRocks('cryo_drift', 'cryo');
  assert.ok(cryoIce.every((rock) => rock.data.substance === 'ice'));
  const cryoRock = spawnRocks('cryo_drift', 'rock');
  assert.ok(cryoRock.every((rock) => rock.data.substance === 'silicate'));
});

// fh2-look-world-arena-rock-themes-preload: each arena's stage set makes its themed rocks
// resident before the round opens (through the stage set's own residency owner).
test('each themed arena preloads exactly its themed rock place files', async () => {
  const { preloadThemedRocks } = await import('../src/render/arenaSets/spaceStageSet.js');
  for (const [arenaId, ids] of Object.entries(ARENA_ROCK_BODY_IDS)) {
    const asked = [];
    await preloadThemedRocks({
      arenaId, renderer: {}, isActive: () => true,
      loadPart: async (url, opts) => { asked.push({ url, opts }); return null; },
    });
    const want = ids.map((id) => `place_${id}.glb`).sort();
    assert.deepEqual(asked.map((a) => a.url.split('/').pop()).sort(), want, `${arenaId} preloads its row`);
    for (const a of asked) assert.equal(a.opts.slot, 'place');
  }
});
