import assert from 'node:assert/strict';
import test from 'node:test';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import {
  SWARM_ROSTER, SWARM_BOSS_ROTATION, SWARM_WAVE_MAX, bossPackagesFor, swarmBossFor, swarmEligibleEnemyIds,
} from '../src/data/swarmMode.js';
import { swarmCastIdsFor } from '../src/data/swarmCourseCast.js';
import {
  swarmContentManifest, adventureOpeningManifest, swarmRunEnemyIds, noteUnmanifestedFamily, manifestFamily,
  manifestProofLedger, manifestStrict, setManifestStrict,
} from '../src/render/contentManifest.js';
import { resetRenderPathForTests } from '../src/runtime/renderPath.js';
import '../src/render/precompile.js'; // installs the manifest's lean probe, as the renderer does
import { swarmRosterShipExemplarSpecs, shipArchetypeKeyForDefId } from '../src/render/partsLibrary.js';
import { allShipSpecsForPrecompile, shipSpecsForSector } from '../src/render/precompile.js';
import { SECTORS } from '../src/data/sectors.js';
import { TRAFFIC_ROLES } from '../src/data/trafficPresentationReads.js';

const manifest = swarmContentManifest();
const hullIds = new Set(manifestFamily(manifest, 'enemy-hull').map((entry) => entry.id));
const KNOWN = new Set(ENEMY_TYPES.map((enemy) => enemy.id));

test('the manifest is deterministic', () => {
  assert.deepEqual(swarmContentManifest().entries, manifest.entries);
  assert.deepEqual(swarmRunEnemyIds(), swarmRunEnemyIds());
  assert.deepEqual(adventureOpeningManifest().entries, adventureOpeningManifest().entries);
});

test('every archetype a Swarm spawn table can produce is in the manifest (missing = 0)', () => {
  const missing = [];
  const need = (id, why) => { if (!hullIds.has(id)) missing.push(`${id} (${why})`); };
  for (const entry of SWARM_ROSTER) need(entry.enemyId, 'roster');
  for (let wave = 1; wave <= 150; wave += 1) {
    for (const id of swarmEligibleEnemyIds(wave)) need(id, `eligible w${wave}`);
    for (const id of swarmCastIdsFor(wave)) need(id, `cast w${wave}`);
    for (const arena of [null, ...COMBAT_LAB_ARENAS.map((a) => a.id)]) {
      const boss = swarmBossFor(wave, arena);
      if (boss) for (const pkg of bossPackagesFor(boss)) need(pkg.enemyId, `boss w${wave}`);
    }
  }
  for (const boss of SWARM_BOSS_ROTATION) for (const pkg of bossPackagesFor(boss)) need(pkg.enemyId, boss.id);
  assert.deepEqual(missing, [], 'spawnable archetypes missing from the manifest');
  assert.ok(SWARM_WAVE_MAX <= 150);
});

test('every manifest hull is a real enemy def and has a wreck family', () => {
  for (const id of hullIds) assert.ok(KNOWN.has(id), `${id} is unknown to ENEMY_TYPES`);
  const wrecks = new Set(manifestFamily(manifest, 'enemy-wreck').map((entry) => entry.id));
  for (const id of hullIds) assert.ok(wrecks.has(id), `${id} lacks a wreck entry`);
  assert.ok(manifestFamily(manifest, 'pickup').length > 0);
  assert.ok(manifestFamily(manifest, 'arena-set').length >= COMBAT_LAB_ARENAS.length);
});

test('load-time prewarm feeds consume the whole manifest', () => {
  const exemplars = new Set(swarmRosterShipExemplarSpecs('t:').map((spec) => spec.data.lootTableId));
  const notWarmed = [...hullIds].filter((id) => !exemplars.has(id));
  assert.deepEqual(notWarmed, [], 'swarm exemplar warm misses manifest hulls');
  // Hulls sharing a (ship, silhouette) program family share one spec, so compare by program key.
  const keys = new Set(allShipSpecsForPrecompile().map((spec) => spec.key));
  const byId = new Map(ENEMY_TYPES.map((enemy) => [enemy.id, enemy]));
  const cold = [...hullIds].filter((id) => !keys.has(shipArchetypeKeyForDefId(byId.get(id).shipId, byId.get(id).silhouette || id)));
  assert.deepEqual(cold, [], 'global precompile misses manifest hull program families');
});

test('old launch prewarm baseline: wave-1 eligibility left most of the run cold', () => {
  const old = swarmEligibleEnemyIds(1);
  const before = [...hullIds].filter((id) => !old.has(id));
  console.log(`manifest hulls ${hullIds.size}; missing from the old wave-1 launch warm: ${before.length}`);
  assert.ok(before.length > 20);
});

test('the Adventure opening sector is covered', () => {
  const opening = adventureOpeningManifest();
  const sector = SECTORS.find((row) => row.id === 'sector_helios_prime');
  const specs = shipSpecsForSector(sector);
  const keys = new Set(specs.map((spec) => spec.key));
  const byId = new Map(ENEMY_TYPES.map((enemy) => [enemy.id, enemy]));
  for (const id of opening.enemyIds) {
    const enemy = byId.get(id);
    assert.ok(keys.has(shipArchetypeKeyForDefId(enemy.shipId, enemy.silhouette || enemy.id)), `${id} missing from the sector precompile`);
  }
  const specIds = new Set(specs.map((spec) => spec.defId));
  for (const id of ['reaver_pirate', 'patrol_lawman']) assert.ok(opening.enemyIds.includes(id), 'scripted opening cohort');
  for (const entry of manifestFamily(opening, 'traffic-hull')) assert.ok(specIds.has(entry.id));
});

test('every hull a traffic role can field is manifested and prewarmed for Adventure', () => {
  // Roles are the spawn truth (trafficPresentationReads.js): a surveyor or ore carrier that
  // drifts onto the glass unmanifested compiles its whole hull in flight, mid-route.
  const opening = adventureOpeningManifest();
  const trafficIds = new Set(manifestFamily(opening, 'traffic-hull').map((entry) => entry.id));
  const sector = SECTORS.find((row) => row.id === 'sector_helios_prime');
  const specIds = new Set(shipSpecsForSector(sector).map((spec) => spec.defId));
  const missing = [];
  const cold = [];
  for (const [role, def] of Object.entries(TRAFFIC_ROLES)) {
    if (!def || typeof def.ship !== 'string') continue;
    if (!trafficIds.has(def.ship)) missing.push(`${def.ship} (${role})`);
    if (!specIds.has(def.ship)) cold.push(`${def.ship} (${role})`);
  }
  assert.deepEqual(missing, [], 'traffic hulls missing from the adventure manifest');
  assert.deepEqual(cold, [], 'traffic hulls missing from the sector precompile');
});

// C2 rule: node --test runs the manifest strict, so a gap fails the suite that found it. Outside
// strict (the dev browser) an unmanifested body warns once per key; under lean every repeat also
// latches a miss on the load-proof ledger, and legacy records nothing.
test('under node --test an unmanifested body is a failure; a manifest body never is', () => {
  assert.equal(manifestStrict(), true, 'node --test defaults the manifest to strict');
  assert.throws(() => noteUnmanifestedFamily('ship|y', { data: { lootTableId: 'no_such_hull' } }, () => {}), /strict/);
  assert.equal(noteUnmanifestedFamily('ship|x', { data: { lootTableId: 'wasp_swarmer' } }, () => {}), false);
});

test('outside strict mode an unmanifested body warns once; only lean records a miss', () => {
  const was = manifestStrict();
  const before = process.env.SF_RENDER_PATH;
  setManifestStrict(false);
  try {
    const lines = [];
    assert.equal(noteUnmanifestedFamily('ship|x', { data: { lootTableId: 'wasp_swarmer' } }, (m) => lines.push(m)), false);
    assert.equal(noteUnmanifestedFamily('ship|y', { data: { lootTableId: 'no_such_hull' } }, (m) => lines.push(m)), true);
    noteUnmanifestedFamily('ship|y', { data: { lootTableId: 'no_such_hull' } }, (m) => lines.push(m));
    assert.equal(lines.length, 1);
    const ledger = manifestProofLedger();
    ledger.consumeMisses();
    process.env.SF_RENDER_PATH = 'legacy';
    resetRenderPathForTests();
    noteUnmanifestedFamily('ship|y', { data: { lootTableId: 'no_such_hull' } }, (m) => lines.push(m));
    assert.equal(ledger.missPending(), false, 'legacy records nothing');
    process.env.SF_RENDER_PATH = 'lean';
    resetRenderPathForTests();
    noteUnmanifestedFamily('ship|y', { data: { lootTableId: 'no_such_hull' } }, (m) => lines.push(m));
    assert.equal(lines.length, 1, 'the warning stays once per key');
    assert.equal(ledger.missPending(), true, 'but under lean every repeat latches a miss');
    ledger.consumeMisses();
  } finally {
    setManifestStrict(was);
    if (before === undefined) delete process.env.SF_RENDER_PATH; else process.env.SF_RENDER_PATH = before;
    resetRenderPathForTests();
  }
});
