// FOUNDRY-HALL-1 step 4 — each Swarm arena throws what belongs there.
//
// The debris family roll used to ignore the arena, so every room threw the same rock. Now the
// Foundry's loose mass is slag, ore and junk (no placeholder crystal anywhere), the Cryo Drift's
// is ice with silicate as its second pebble family, and so on — a fixed data table, seeded like
// every other roll — and the Foundry's bodies are never cast bigger than its floor allows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { runSession } from '../src/systems/runSession.js';
import { survivalRun } from '../src/systems/survivalRun.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { SWARM_RULESET } from '../src/data/swarmMode.js';
import { FOUNDRY_MASS_MAX_RADIUS, SWARM_ARENA_MASS } from '../src/data/swarmArenaMass.js';
import { SWARM_DEBRIS_TAG, arenaDebrisSubstance, environmentFamiliesFor, swarmArena } from '../src/systems/swarmArena.js';
import { ROCK_PLACE_SUBSTANCES } from '../src/data/rockSubstances.js';
import { foundryGeologyRecipes } from '../src/runtime/representativeCombatActors.js';

function bootArena(arenaId, seed = 4242) {
  const state = createGameState(seed);
  const bus = createBus();
  const helpers = {
    spawnEntity(spec) {
      const id = state.nextEntityId++;
      const entity = { ...spec, id, alive: true, pos: { x: spec.pos.x, z: spec.pos.z } };
      state.entities.set(id, entity);
      state.entityList.push(entity);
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
  bus.emit('run:beginRequested', { kind: 'survival', ruleset: SWARM_RULESET, seed, arenaId });
  for (const wave of [1, 4]) bus.emit('run:wavePlanned', { wave, plan: planWave({ seed, arenaId, wave, ruleset: SWARM_RULESET }) });
  return state.entityList.filter((e) => e.alive !== false && e.data?.[SWARM_DEBRIS_TAG]);
}

test('each live arena rolls its own families, from one fixed table', () => {
  // 7f9e528e3b0 retired Cinder Sluice and Storm Lattice. Compare the live rotations.
  const rotations = new Set();
  for (const [arenaId, row] of Object.entries(SWARM_ARENA_MASS)) {
    const families = environmentFamiliesFor(arenaId);
    assert.deepEqual(families, row.families);
    const rotation = families.join(',');
    assert.ok(!rotations.has(rotation), `${arenaId} has a distinct material rotation`);
    rotations.add(rotation);
    assert.ok(!row.families.includes('crystal'), `${arenaId} never rolls the placeholder crystal`);
    for (const substance of Object.values(row.substances)) {
      assert.ok(ROCK_PLACE_SUBSTANCES.includes(substance), `${arenaId}: ${substance} has an authored body`);
    }
  }
  // Every substance an arena casts has a representative recipe, so its body is warmed with the
  // run's stock before the veil.
  const recipeSubstances = new Set([...foundryGeologyRecipes()].map((r) => r.data.substance));
  for (const row of Object.values(SWARM_ARENA_MASS)) {
    for (const substance of Object.values(row.substances)) assert.ok(recipeSubstances.has(substance), substance);
  }
  // Seeded: the same arena, material and stream give the same substance.
  const a = () => { let s = 7; return () => { s = (s * 1103515245 + 12345) >>> 0; return s / 2 ** 32; }; };
  assert.equal(arenaDebrisSubstance('helios_core', 'rock', a()), 'slag');
  assert.equal(arenaDebrisSubstance('cryo_drift', 'cryo', a()), 'ice');
});

test('the Foundry throws slag, ore and junk cast small enough to rest over its floor; the Cryo Drift throws its ice family', () => {
  const foundry = bootArena('helios_core');
  assert.ok(foundry.length > 4, `the Foundry has loose mass (${foundry.length})`);
  for (const rock of foundry) {
    assert.ok(['slag', 'metallic_ore', 'junk'].includes(rock.data.substance),
      `Foundry body is ${rock.data.substance}`);
    assert.ok(rock.radius <= FOUNDRY_MASS_MAX_RADIUS, `Foundry body radius ${rock.radius}`);
    assert.ok(!/crystal/.test(String(rock.data.placeId)), 'no placeholder crystal in the Foundry');
  }
  const cryo = bootArena('cryo_drift');
  const substances = new Set(cryo.map((rock) => rock.data.substance).filter(Boolean));
  assert.ok(substances.has('ice'), `the Cryo Drift throws ice (${[...substances]})`);
  assert.ok(!substances.has('slag'));
});
