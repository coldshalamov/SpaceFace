import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { entityIndexFresh, queryTypes } from '../src/core/entityQuery.js';
import { swarmArenaTierForRun, swarmArenaDebrisLayout, rockBodyIdsFor, themedRockBodyFor } from '../src/data/swarmArenaLadder.js';
import {
  swarmOpeningTerrainStage as stageFor, planSwarmOpeningTerrain as plan, planSwarmLessonObjects, LESSON_OBJECTS_PER_ROUND,
} from '../src/data/swarmOpeningTerrain.js';
import { planSwarmTerrainStock, SWARM_DEBRIS_MAX } from '../src/systems/swarmArena.js';
import { FOUNDRY_ARENA_ID } from '../src/data/swarmArenaLayout.js';
import { haulKeepIds } from '../src/combat/haulState.js';
import { ROCK_BODIES, ROCK_SUBSTANCES } from '../src/data/rockSubstances.js';

const layout = swarmArenaDebrisLayout(swarmArenaTierForRun({ wave: 1, ratingT: 0 }));
const stage = wave => stageFor({ arenaId: 'helios_core', wave, lineTier: 0 });
const options = wave => ({ stage: stage(wave), anchor: { x: 0, z: 0 }, layout, want: 14 });

test('ordinary Foundry refill stock covers the ladder tiers a wave can enter', () => {
  const stock = (wave) => new Map(
    planSwarmTerrainStock({ arenaId: 'helios_core', wave })
      .map(({ placeId, refillLimit }) => [placeId, refillLimit]),
  );
  const late = stock(12);
  // fh2-look-world-arena-rock-themes: the Foundry mass is slag with junk scrap as its second
  // family; boulders and monoliths are slag. RED-TESTS-4 also restores the arena's declared
  // metal family as its own themed pebble (the opener is where a new pilot first ropes metal).
  // Every place carries the greatest allowance an ordinary tier grants.
  assert.equal(late.size, 5);
  assert.equal(Array.from(late.values()).reduce((sum, limit) => sum + limit, 0), 40);
  assert.ok(Array.from(late.values()).reduce((sum, limit) => sum + limit, 0) >= SWARM_DEBRIS_MAX,
    'the authored stock covers one full arena batch');
  for (const recipe of ['slag_pebble', 'slag_boulder', 'slag_monolith', 'junk_pebble', 'metallic_ore_pebble']) {
    assert.equal(late.get(`place_rock_${recipe}`), 8, recipe);
  }
  for (const wave of [1, 2, 3]) {
    assert.ok(stage(wave), 'the wave starts in an authored court');
    assert.deepEqual(stock(wave), late, 'a line upgrade can switch to ordinary refills mid-wave');
  }
  assert.deepEqual(stock(4), late, 'ordinary tiers share stock at the highest applicable allowance');
});

test('first three courts add distinct banks inside the tier and leave the bank-only escape strip', () => {
  for (const [wave, count] of [[1, 8], [2, 11], [3, 14]]) {
    const spots = plan(options(wave));
    assert.equal(spots.length, count);
    assert.deepEqual(spots, plan(options(wave)), 'authored replay, no RNG lottery');
    for (const p of spots) {
      assert.ok(Math.abs(p.z) - p.radius >= 48);
      assert.ok(Math.hypot(p.x, p.z) >= layout.safeRadius + p.radius);
      assert.ok(Math.hypot(p.x, p.z) <= layout.outer);
      assert.equal(p.radius, layout.sizeMaxWu, 'line rating owns movable mass class');
    }
  }
  const near = plan(options(1));
  // The Foundry court is slag, ore and scrap: crystal is a placeholder octahedron until the asset thread
  // replaces it, so six of the seven surface verbs are in the court (see swarmOpeningTerrain.js).
  assert.equal(new Set(near.map(p => p.material)).size, 6, 'every surface verb except the placeholder crystal remains available');
  assert.ok(!near.some(p => p.material === 'crystal'), 'no crystal in the Foundry court');
  const flank = plan({ ...options(2), existing: near });
  assert.equal(flank.length, 3, 'surviving first room is not duplicated or relocated');
  const outer = plan({ ...options(3), existing: near.concat(flank) });
  assert.equal(outer.length, 3);
  assert.equal(new Set(near.concat(flank, outer).map(p => p.openingTerrainSlot)).size, 14);
  assert.ok(near.concat(flank, outer).every(p => Math.hypot(p.x, p.z) <= 300),
    'expansion adds reachable banks, rather than moving their centers outside the T0 band');
});

test('occupiedSlots reserves departed banks without minting clones or accepting garbage', () => {
  const wave1 = stage(1).count;
  const wave2 = stage(2).count;
  const first = plan(options(1));
  const held = plan({ ...options(1), occupiedSlots: [0] });
  assert.equal(held.length, wave1 - 1);
  assert.ok(held.every(p => p.openingTerrainSlot !== 0), 'a reserved station is not a vacancy');
  // Only integers are identities: lookalikes cannot hold a station.
  for (const noise of [['0'], [0.5], [null], [NaN], [{}]]) {
    const spots = plan({ ...options(1), occupiedSlots: noise });
    assert.equal(spots.length, wave1, JSON.stringify(noise));
    assert.equal(spots[0].openingTerrainSlot, first[0].openingTerrainSlot);
  }
  assert.deepEqual(plan({ ...options(1), occupiedSlots: 'nope' }), [], 'non-array census refused');
  // The reservation list merges with slot identity already on surviving bodies.
  const merged = plan({ ...options(2), existing: first, occupiedSlots: [wave1] });
  assert.deepEqual(merged.map(p => p.openingTerrainSlot).sort((a, b) => a - b),
    Array.from({ length: wave2 - wave1 - 1 }, (_, i) => wave1 + 1 + i),
    'round two adds banks only where stations are free; the departed body still owns its slot');
  // A census bigger than the guard is invalid input, not a cleared court.
  assert.deepEqual(plan({ ...options(1), occupiedSlots: Array(4097).fill(0) }), []);
});

test('variants, upgraded lines and later rounds retain their established director', () => {
  for (const override of [{ arenaId: 'the_hive' }, { lineTier: 1 }, { altered: true }, { wave: 4 }, { wave: 0 }]) {
    assert.equal(stageFor({ arenaId: 'helios_core', lineTier: 0, wave: 1, ...override }), null);
  }
  assert.deepEqual(plan({ ...options(1), existing: [{ x: NaN, z: 0, radius: 1 }] }), []);
  assert.deepEqual(plan({ ...options(1), existing: [{ x: 0, z: 0, radius: 1000 }] }), []);
  assert.equal(plan({ ...options(1), want: 2 }).length, 2);
});

// Execute the actual arena module and its registered event callback. External physics,
// field and material owners are ports here, not a claim about a rendered browser run.
// Keeping imports as injected ports avoids requiring WebGL/Rapier for this narrow test.
function arenaHarness({ source, clearance = true, pocket = false } = {}) {
  source ||= fs.readFileSync(new URL('../src/systems/swarmArena.js', import.meta.url), 'utf8');
  const bindings = {};
  source = source.replace(/import\s*\{([\s\S]*?)\}\s*from\s*['"][^'"]+['"];?/g, (_, names) => {
    for (const name of names.split(',').map(s => s.trim()).filter(Boolean)) bindings[name] = () => {};
    return '';
  });
  // Re-exports are module surface, not harness work: drop them before the `export ` strip would
  // turn `export { X } from '...'` into a bare (syntax-error) object literal.
  source = source.replace(/export\s*\{[\s\S]*?\}\s*from\s*['"][^'"]+['"];?/g, '');
  const entities = new Map();
  const player = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, radius: 8, rot: 0, data: {} };
  entities.set(1, player);
  const state = { run: { kind: 'survival', phase: 'active', ruleset: 'swarm', arenaId: 'helios_core', seed: 73311, wave: 1 },
    entities, entityList: [player], playerId: 1, simTime: 0, rockCore: { ratingT: 0 } };
  const events = new Map();
  const emitted = [];
  Object.assign(bindings, {
    swarmOpeningTerrainStage: stageFor, planSwarmOpeningTerrain: plan, planSwarmLessonObjects,
    liveSwarmRun: (st) => (st.run && st.run.ruleset === 'swarm' && st.run.phase === 'active' ? st.run : null),
    swarmArenaTierForRun, swarmArenaDebrisLayout: () => layout, rockBodyIdsFor, themedRockBodyFor,
    mulberry32: () => () => 0.5, validateRunState: () => ({ ok: true }),
    validateRunStateForTick: () => ({ ok: true }), isSwarmRuleset: x => x === 'swarm',
    entityIndexFresh, queryTypes, haulKeepIds,
    ENVIRONMENT_FAMILIES: ['rock', 'metal', 'crystal', 'volatile', 'debris', 'cryo', 'calcite'],
    environmentMaterialOf: e => e.data?.material,
    environmentSurfaceData: (material, data) => ({ ...data, material }),
    withBankStone: x => x, applyRockSubstance: () => 1, asteroidColliderRadius: (_, r) => r,
    ROCK_PLACE_SUBSTANCES: ['basalt'], ROCK_BODIES, ROCK_SUBSTANCES,
    swarmPlacementIsClear: () => clearance,
    SWARM_DEBRIS_MAX, FOUNDRY_ARENA_ID,
    OPENING_LESSON_RELEASE_TICKS: 180,
    createBroodEngine: () => ({ clear() {}, prepareWave() {}, spawnWave() {} }),
    BROOD_EXPLOSION_EVENTS: [], planOpeningThrowables: () => pocket
      ? [{ x: 72, z: 0, radiusWu: 6.75 }, { x: 66, z: 50, radiusWu: 6.75 }, { x: 66, z: -50, radiusWu: 6.75 }] : [],
  });
  const arena = vm.runInNewContext(source.replace(/export\s+/g, '') + '\n;swarmArena;', bindings);
  arena.init({ state, bus: { on(name, fn) { events.set(name, fn); return () => {}; }, emit(name, payload) { emitted.push({ name, payload }); } },
    registry: { get: () => null }, helpers: { spawnEntity(spec) {
      const e = { ...spec, id: entities.size + 1, alive: true };
      entities.set(e.id, e); state.entityList.push(e); return e;
    } } });
  // Unrelated arena machinery remains with its owning tests; placement, spawn shape,
  // census and lifecycle below are the real production methods.
  for (const name of ['_syncOpticLattice', '_raiseCapacity', '_cullWrecks', '_installSlalomWells', '_installMassGapWall', '_installLawRoom', '_settleRoom']) arena[name] = () => {};
  return { arena, state, events, emitted, planWave(wave, wavePlan = {}) {
    state.run.wave = wave;
    events.get('run:wavePlanned')({ wave, plan: wavePlan });
    return state.entityList.filter(e => e.data?.openingTerrainSlot != null);
  } };
}

test('ordinary wavePlanned event installs visible physical assets, extends the court, never duplicates', () => {
  const h = arenaHarness();
  const first = h.planWave(1);
  assert.equal(first.length, 8);
  assert.equal(h.arena.debrisCount(), 8);
  for (const e of first) {
    assert.ok(e.collides && e.physicsBody.radius > 0 && e.mass > 0);
    assert.ok(e.data.terrainAnchor && e.data.swarmArenaDebris && e.data.despawnAt > 0);
    if (e.type !== 'wreck') assert.ok(e.data.authoredGeologySkin && e.data.placeId.startsWith('place_rock_'));
  }
  assert.equal(h.planWave(1).length, 8);
  assert.equal(h.planWave(2).length, 11);
  assert.equal(h.planWave(3).length, 14);
  assert.equal(h.arena.debrisCount(), 14);
  assert.equal(h.emitted.filter(e => e.name === 'swarmArena:debris').length, 3);
});

test('native clearance denial never receives a random fallback or invisible body', () => {
  const h = arenaHarness({ clearance: false });
  assert.equal(h.planWave(1).length, 0);
  assert.equal(h.state.entities.size, 1);
  assert.equal(h.arena._terrainRetry, true);
});

test('surviving launch pocket does not spend the next room expansion allowance', () => {
  const h = arenaHarness({ pocket: true });
  assert.equal(h.planWave(1).length, 8);
  assert.equal(h.state.entityList.filter(e => e.data?.openingPocket).length, 3);
  assert.equal(h.planWave(2).length, 11);
  assert.equal(h.planWave(3).length, 14);
  assert.equal(h.arena.debrisCount(), 17);
  assert.ok(h.arena.debrisCount() <= 20, 'live room remains below ordinary cap');
});

test('first-run lesson keeps its hold/release seam and its rock does not suppress expansion', () => {
  const h = arenaHarness({ pocket: true });
  h.planWave(1, { openingLesson: { holdTicks: 2700, rock: { x: 78, z: 16, radius: 6 } } });
  h.events.get('run:waveStarted')({ wave: 1 });
  assert.equal(h.arena._broodHeldUntil, 45);
  h.events.get('run:openingLessonReleased')({ wave: 1 });
  assert.equal(h.arena._broodHeldUntil, 3, 'existing release breath, not a new timer');
  assert.equal(h.planWave(2).length, 11);
  assert.equal(h.planWave(3).length, 14);
  assert.equal(h.arena.debrisCount(), 18);
});

test('negative control: removing production planner wiring removes the authored experience', () => {
  const src = fs.readFileSync(new URL('../src/systems/swarmArena.js', import.meta.url), 'utf8');
  const broken = src.replace('const openingStage = spaceLevel ? null : swarmOpeningTerrainStage({', 'const openingStage = spaceLevel ? null : (() => null)({');
  assert.notEqual(broken, src, 'negative control must mutate the real call site');
  assert.equal(arenaHarness({ source: broken }).planWave(1).length, 0);
});

test('lesson objects: rounds 3–5 place their lesson rocks; a spot that does not fit is dropped, never forced', () => {
  const anchor = { x: 0, z: 0 };
  const laneAt = { x: 0, z: 800 };
  assert.deepEqual(planSwarmLessonObjects({ wave: 1, anchor, laneAt }), [], 'round 1 uses the opening pocket, nothing new');
  // dd2b48d0b4d lends one line-sized offcut to a spent court in round 5.
  const offcut = planSwarmLessonObjects({ wave: 5, anchor, laneAt });
  assert.equal(offcut.length, 1);
  assert.equal(offcut[0].lessonObject, 'offcut');
  assert.ok(offcut[0].radius < 14 && offcut[0].material === 'metal');
  assert.deepEqual(planSwarmLessonObjects({ wave: 5, anchor, layout: { accept: () => false } }), []);
  const heavy = planSwarmLessonObjects({ wave: 3, anchor, laneAt });
  assert.ok(heavy.length > 0 && heavy.length <= LESSON_OBJECTS_PER_ROUND);
  assert.ok(heavy.every(s => s.lessonObject === 'heavy' && s.radius < 14), 'heavy = top-of-band pebble the starting line can hold');
  const wall = planSwarmLessonObjects({ wave: 4, anchor, laneAt });
  assert.ok(wall.length > 0 && wall.every(s => s.lessonObject === 'wall' && Math.abs(s.z - laneAt.z) < 200),
    'the wall rocks stand beside the freight lane');
  assert.deepEqual(planSwarmLessonObjects({ wave: 4, anchor }), [], 'no lane, no wall rock');
  // Blocked by a solid or refused by the floor: dropped.
  const blocked = heavy.map(s => ({ x: s.x, z: s.z, radius: 30 }));
  assert.deepEqual(planSwarmLessonObjects({ wave: 3, anchor, laneAt, existing: blocked }), []);
  assert.deepEqual(planSwarmLessonObjects({ wave: 3, anchor, laneAt, layout: { accept: () => false } }), []);
});
