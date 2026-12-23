// The closed content manifest. Step 2 oracle: the registry-backed readers must return exactly the
// entries the pre-registry builders did (their bodies are kept here, and only here, as the oracle).
import assert from 'node:assert/strict';
import test from 'node:test';
import { ENEMY_TYPES } from '../src/data/enemies.js';
import { SECTORS } from '../src/data/sectors.js';
import { SWARM_DROP_DEFS } from '../src/data/swarmDrops.js';
import { SWARM_ARENA_LADDER } from '../src/data/swarmArenaLadder.js';
import { COMBAT_LAB_ARENAS } from '../src/data/combatLabSetups.js';
import { arenaBossIdentityFor } from '../src/data/arenaBossIdentities.js';
import { BOSS_HULL_BY_DRESSING_KIND } from '../src/data/wholeShipVisualIdentity.js';
import {
  swarmContentManifest, adventureSectorManifest, swarmRunEnemyIds, adventureEnemyPoolForSector,
  adventureTrafficShipIds, WRECK_FAMILY_CLASSES,
} from '../src/render/contentManifest.js';

const ENEMY_BY_ID = new Map(ENEMY_TYPES.map((row) => [row.id, row]));

// ---- ORACLE: the old function bodies, verbatim in behaviour -----------------------------------
function oHull(enemyId) {
  const def = ENEMY_BY_ID.get(enemyId);
  if (!def) return { family: 'enemy-hull', id: enemyId, key: `enemy-hull|${enemyId}|unknown`, unknown: true };
  const shape = def.silhouette || 'base';
  return {
    family: 'enemy-hull', id: enemyId, shipId: def.shipId || null, silhouette: def.silhouette || null,
    key: `enemy-hull|${enemyId}|${def.shipId || ''}|${shape}`,
  };
}
function oWeapons(enemyIds) {
  const weapons = new Set();
  for (const id of enemyIds) {
    const def = ENEMY_BY_ID.get(id);
    for (const weapon of (def && def.weapons) || []) if (weapon && weapon.id) weapons.add(weapon.id);
  }
  return [...weapons].sort().map((id) => ({ family: 'weapon-projectile', id, key: `weapon-projectile|${id}` }));
}
function oSort(entries) {
  const byKey = new Map();
  for (const entry of entries) if (!byKey.has(entry.key)) byKey.set(entry.key, entry);
  return [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}
function oSwarm({ maxWave = 150, arenaId = null, playerShipId = null } = {}) {
  const enemyIds = swarmRunEnemyIds(maxWave);
  const entries = [];
  for (const id of enemyIds) entries.push(oHull(id));
  for (const id of enemyIds) entries.push({ family: 'enemy-wreck', id, key: `enemy-wreck|${id}` });
  entries.push(...oWeapons(enemyIds));
  for (const drop of SWARM_DROP_DEFS) entries.push({ family: 'pickup', id: drop.id, key: `pickup|${drop.id}` });
  for (const cls of WRECK_FAMILY_CLASSES) entries.push({ family: 'wreck-class', id: cls, key: `wreck-class|${cls}` });
  for (const tier of SWARM_ARENA_LADDER) {
    for (const id of tier.rockTypeIds || []) entries.push({ family: 'debris-rock', id, key: `debris-rock|${id}` });
    for (const id of tier.bodyIds || []) entries.push({ family: 'debris-body', id, key: `debris-body|${id}` });
    for (const id of tier.placeIds || []) entries.push({ family: 'arena-prop', id, key: `arena-prop|${id}` });
  }
  const arenas = arenaId ? [arenaId] : COMBAT_LAB_ARENAS.map((arena) => arena.id);
  for (const id of arenas) {
    entries.push({ family: 'arena-set', id, key: `arena-set|${id}` });
    // Arena boss skins with their own whole-ship hull ride the manifest as enemy-hull rows.
    const dressing = arenaBossIdentityFor(id)?.dressing;
    if (dressing && Object.hasOwn(BOSS_HULL_BY_DRESSING_KIND, dressing)) {
      entries.push({ family: 'enemy-hull', id: dressing, key: `enemy-hull|${dressing}` });
    }
  }
  if (playerShipId) entries.push({ family: 'player-hull', id: playerShipId, key: `player-hull|${playerShipId}` });
  return oSort(entries);
}
function oAdventure(sector) {
  const law = ['patrol_lawman', 'customs_cutter'];
  const opening = ['reaver_pirate', 'patrol_lawman', 'wasp_swarmer'];
  const enemyIds = new Set([...law, ...opening]);
  const density = Number(sector && sector.enemyDensity) || 0;
  if (density > 0) {
    for (const id of adventureEnemyPoolForSector(sector)) enemyIds.add(id);
    if (Number(sector && sector.security) < 0.6) enemyIds.add('patrol_lawman');
  }
  if (((sector && sector.pois) || []).some((poi) => poi && poi.type === 'anomaly' && poi.id === 'poi_boss')) {
    enemyIds.add('dreadnought_boss');
  }
  const sorted = [...enemyIds].sort();
  const entries = [];
  for (const id of sorted) entries.push(oHull(id));
  for (const id of sorted) entries.push({ family: 'enemy-wreck', id, key: `enemy-wreck|${id}` });
  entries.push(...oWeapons(sorted));
  const trafficPerMin = sector && sector.trafficPerMin;
  const traffic = typeof trafficPerMin === 'number' ? Math.min(6, Math.round(trafficPerMin / 4)) : 3;
  if (traffic > 0) for (const id of adventureTrafficShipIds()) entries.push({ family: 'traffic-hull', id, key: `traffic-hull|${id}` });
  for (const cls of WRECK_FAMILY_CLASSES) entries.push({ family: 'wreck-class', id: cls, key: `wreck-class|${cls}` });
  return { enemyIds: sorted, entries: oSort(entries) };
}

test('swarm entries are byte-identical to the pre-registry builder (every option shape)', () => {
  const shapes = [
    {}, { maxWave: 30 }, { maxWave: 30, playerShipId: 'ship_kestrel' },
    { arenaId: COMBAT_LAB_ARENAS[0].id }, { arenaId: 'arena_not_in_the_lab', playerShipId: 'ship_wasp' },
  ];
  for (const opts of shapes) {
    const now = swarmContentManifest(opts);
    assert.deepEqual([...now.entries], oSwarm(opts), `swarm entries moved for ${JSON.stringify(opts)}`);
    assert.deepEqual([...now.enemyIds], swarmRunEnemyIds(opts.maxWave ?? 150));
  }
});

test('adventure entries are byte-identical to the pre-registry builder for every sector, null and a synthetic one', () => {
  const synthetic = { id: 'sector_synthetic', security: 0.2, tier: 3, enemyDensity: 0.5, trafficPerMin: 1, pois: [{ type: 'anomaly', id: 'poi_boss' }] };
  for (const sector of [...SECTORS, null, synthetic]) {
    const now = adventureSectorManifest(sector);
    const old = oAdventure(sector);
    assert.deepEqual([...now.entries], old.entries, `adventure entries moved for ${sector ? sector.id : 'null'}`);
    assert.deepEqual([...now.enemyIds], old.enemyIds);
  }
});

// =============================================================================================
// STEP 6: THE CLOSURE TEST. For every quality preset's need set, every spawn the content can name
// in Swarm waves 1-30 (every arena) and in the Helios opening must land on a manifest row. A spawn
// that names a family outside the need set fails the run, naming the source, the family and the
// preset (I18; the scope widens with F11). The spawn enumeration walks the real spawn tables and
// planners, never the manifest's own builders, so it cannot agree with the manifest by construction.
// =============================================================================================
import { readFileSync } from 'node:fs';
import { mulberry32 } from '../src/core/rng.js';
import {
  SWARM_ROSTER, SWARM_BOSS_ROTATION, SWARM_WAVE_MAX, bossPackagesFor, swarmBossFor, swarmEligibleEnemyIds,
} from '../src/data/swarmMode.js';
import { swarmCastIdsFor } from '../src/data/swarmCourseCast.js';
import { swarmBroodPlan, swarmBroodRosterFor } from '../src/data/swarmBrood.js';
import { foldBroodLatePlan } from '../src/data/swarmBroodLate.js';
import { foldMachinePlan } from '../src/data/swarmMachine.js';
import { planWave } from '../src/systems/survivalWavePlanner.js';
import { TRAFFIC_ROLES, CERES_ACTIVITY_CAST } from '../src/data/trafficPresentationReads.js';
import openingRaid from '../src/data/encounters/344-opening-hauler-raid.js';
import { SHIPS } from '../src/data/ships.js';
import { WHOLE_SHIP_FILE_BY_DEF_ID, WHOLE_SHIP_FILE_BY_HOSTILE_ID } from '../src/data/wholeShipVisualIdentity.js';
import { PRESET_NEED_SETS, levelStackFor } from '../src/render/contentManifest.js';

const ARENA_IDS = COMBAT_LAB_ARENAS.map((arena) => arena.id);
const HELIOS = 'sector_helios_prime';

/** What a need set names: family -> Set(id), plus every file. */
function needIndex(stack) {
  const byFamily = new Map();
  const files = new Set();
  for (const level of stack) {
    for (const row of level.rows) {
      if (!byFamily.has(row.family)) byFamily.set(row.family, new Set());
      byFamily.get(row.family).add(row.id);
    }
    for (const file of level.files) files.add(file.toLowerCase());
  }
  return { byFamily, files, has: (family, id) => !!byFamily.get(family) && byFamily.get(family).has(id) };
}

/** Every archetype id a plan object names, by walking `enemyId` / `archetype` fields. */
function planArchetypes(node, out, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 8) return;
  if (Array.isArray(node)) { for (const item of node) planArchetypes(item, out, depth + 1); return; }
  for (const key of Object.keys(node)) {
    const value = node[key];
    if ((key === 'enemyId' || key === 'archetype') && typeof value === 'string') out.add(value);
    else if (value && typeof value === 'object') planArchetypes(value, out, depth + 1);
  }
}

/** Each need as { source, family, id }: what a spawn or a draw names. */
function swarmNeeds() {
  const needs = [];
  const enemy = (source, id) => {
    needs.push({ source, family: 'enemy-hull', id });
    needs.push({ source, family: 'enemy-wreck', id });
    const def = ENEMY_BY_ID.get(id);
    for (const weapon of (def && def.weapons) || []) if (weapon && weapon.id) needs.push({ source: `${source} weapon`, family: 'weapon-projectile', id: weapon.id });
  };
  for (const entry of SWARM_ROSTER) enemy('swarm roster', entry.enemyId);
  for (const boss of SWARM_BOSS_ROTATION) {
    if (typeof boss.enemyId === 'string') enemy(`boss ${boss.id}`, boss.enemyId);
    for (const pkg of bossPackagesFor(boss)) enemy(`boss ${boss.id} package`, pkg.enemyId);
  }
  for (let wave = 1; wave <= SWARM_WAVE_MAX; wave += 1) {
    for (const id of swarmEligibleEnemyIds(wave)) enemy(`eligible w${wave}`, id);
    for (const id of swarmCastIdsFor(wave)) enemy(`course cast w${wave}`, id);
    for (const arena of [null, ...ARENA_IDS]) {
      const boss = swarmBossFor(wave, arena);
      if (boss) {
        if (typeof boss.enemyId === 'string') enemy(`boss w${wave} ${arena}`, boss.enemyId);
        for (const pkg of bossPackagesFor(boss)) enemy(`boss package w${wave} ${arena}`, pkg.enemyId);
      }
    }
    for (const family of swarmBroodRosterFor(wave)) needs.push({ source: `brood roster w${wave}`, family: 'brood-body', id: family.id });
    for (let seed = 1; seed <= 5; seed += 1) {
      const rng = mulberry32(seed * 7919 + wave);
      for (const part of foldMachinePlan(foldBroodLatePlan(swarmBroodPlan(wave, rng), wave), wave)) {
        needs.push({ source: `brood plan w${wave} seed${seed}`, family: 'brood-body', id: part.id });
      }
    }
    for (const arenaId of ARENA_IDS) {
      for (const seed of [47, 1234]) {
        const ids = new Set();
        planArchetypes(planWave({ seed, arenaId, wave }), ids);
        for (const id of ids) enemy(`planWave ${arenaId} w${wave} seed${seed}`, id);
      }
    }
  }
  for (const drop of SWARM_DROP_DEFS) needs.push({ source: 'swarm drops', family: 'pickup', id: drop.id });
  for (const tier of SWARM_ARENA_LADDER) {
    for (const id of tier.rockTypeIds || []) needs.push({ source: 'arena ladder', family: 'debris-rock', id });
    for (const id of tier.bodyIds || []) needs.push({ source: 'arena ladder', family: 'debris-body', id });
    for (const id of tier.placeIds || []) needs.push({ source: 'arena ladder', family: 'arena-prop', id });
  }
  for (const id of ARENA_IDS) needs.push({ source: 'combat lab arenas', family: 'arena-set', id });
  return needs;
}

function heliosNeeds() {
  const needs = [];
  const sector = SECTORS.find((row) => row.id === HELIOS);
  const enemy = (source, id) => {
    needs.push({ source, family: 'enemy-hull', id });
    needs.push({ source, family: 'enemy-wreck', id });
  };
  // The scripted opening cohort: every literal onboarding spawns by id (a density-0 sector still fields it).
  const onboarding = readFileSync(new URL('../src/systems/onboarding.js', import.meta.url), 'utf8');
  const literals = new Set([...onboarding.matchAll(/makeEnemySpawnSpec\('([a-z_0-9]+)'/g)].map((m) => m[1]));
  assert.ok(literals.size >= 3, 'the onboarding spawn scan found its cohort');
  for (const id of literals) enemy('onboarding spawn', id);
  // The opening hauler raid: raiders, the civilian they hit, the freight carriers.
  const archetypes = new Set();
  planArchetypes({ squad: openingRaid.squad, civilian: openingRaid.civilian }, archetypes);
  for (const key of ['anchorArchetype']) if (openingRaid.squad && openingRaid.squad[key]) archetypes.add(openingRaid.squad[key]);
  for (const id of [...(openingRaid.squad.archetypes || []), ...(openingRaid.civilian.archetypes || [])]) archetypes.add(id);
  for (const id of archetypes) enemy('opening_hauler_raid', id);
  needs.push({ source: 'opening_hauler_raid freight', family: 'traffic-role', id: 'hauler' });
  needs.push({ source: 'opening_hauler_raid freight', family: 'traffic-role', id: 'ore_carrier' });
  // Traffic: every role's hull, every role's own whole-ship binding.
  for (const [role, def] of Object.entries(TRAFFIC_ROLES)) {
    needs.push({ source: `traffic role ${role}`, family: 'traffic-hull', id: def.ship });
    needs.push({ source: `traffic role ${role}`, family: 'traffic-role', id: role });
  }
  // Places: the gate ring and every station the sector lists.
  if ((sector.gates || []).length > 0) needs.push({ source: 'sector gates', family: 'sector-place', id: 'place_gate_jump_ring' });
  for (const station of sector.stations) needs.push({ source: `station ${station.id}`, family: 'sector-place', id: station.placeId || `place_station_${station.type}` });
  for (const poi of sector.pois) if (poi.landmarkGlb) needs.push({ source: `poi ${poi.id}`, family: 'sector-place', id: poi.landmarkGlb });
  for (const field of sector.fields) needs.push({ source: `field ${field.id}`, family: 'sector-field', id: field.type });
  // The yard's dock previews: every hull the buy rail lists.
  for (const ship of SHIPS) needs.push({ source: 'shipyard dock preview', family: 'dock-preview', id: ship.id });
  // The hostile hulls' files, and the player's own hull file.
  return needs;
}

function missing(needs, index, presetId) {
  const out = [];
  for (const need of needs) {
    if (!index.has(need.family, need.id)) out.push(`${need.source}: ${need.family} "${need.id}" is outside the ${presetId} need set`);
  }
  return [...new Set(out)];
}

function fileGaps(index, presetId) {
  const gaps = [];
  for (const id of [...index.byFamily.get('enemy-hull') || []]) {
    const file = WHOLE_SHIP_FILE_BY_HOSTILE_ID[id] || (ENEMY_BY_ID.get(id) && WHOLE_SHIP_FILE_BY_DEF_ID[ENEMY_BY_ID.get(id).shipId]);
    if (file && !index.files.has(file.toLowerCase())) gaps.push(`hull ${id}: file ${file} missing (${presetId})`);
  }
  return gaps;
}

for (const presetId of Object.keys(PRESET_NEED_SETS)) {
  test(`closure (${presetId}): every Swarm wave 1-${SWARM_WAVE_MAX} spawn, in every arena, lands on a manifest row`, () => {
    const index = needIndex(levelStackFor({ mode: 'swarm', presetId, maxWave: SWARM_WAVE_MAX }));
    const needs = swarmNeeds();
    assert.ok(needs.length > 500, `the enumeration is real (${needs.length} spawns)`);
    assert.deepEqual(missing(needs, index, presetId), []);
    assert.deepEqual(fileGaps(index, presetId), []);
  });

  test(`closure (${presetId}): the Helios opening (cohort, raid, traffic, places, previews) lands on a manifest row`, () => {
    const index = needIndex(levelStackFor({ mode: 'adventure', sectorId: HELIOS, presetId }));
    const needs = heliosNeeds();
    assert.deepEqual(missing(needs, index, presetId), []);
    assert.deepEqual(fileGaps(index, presetId), []);
  });
}

test('Ceres: the authored activity cast has a row for every slot', () => {
  const index = needIndex(levelStackFor({ mode: 'adventure', sectorId: 'sector_ceres_belt' }));
  const needs = CERES_ACTIVITY_CAST.map(({ slot }) => ({ source: 'ceres activity cast', family: 'traffic-role', id: `activity:${slot.id}` }));
  assert.deepEqual(missing(needs, index, 'medium'), []);
});

test('negative: a family the content never listed fails the closure, and so does a row removed', () => {
  const stack = levelStackFor({ mode: 'swarm', presetId: 'medium', maxWave: SWARM_WAVE_MAX });
  const index = needIndex(stack);
  const fake = [{ source: 'fake spawn', family: 'enemy-hull', id: 'not_a_real_enemy' }];
  assert.equal(missing(fake, index, 'medium').length, 1, 'a fake id is outside the need set');
  // Remove one real hull row from a copy: the enumeration must now fail on it.
  const victim = swarmNeeds().find((need) => need.family === 'enemy-hull');
  const trimmed = stack.map((level) => ({ ...level, rows: level.rows.filter((row) => !(row.family === 'enemy-hull' && row.id === victim.id)) }));
  const gaps = missing(swarmNeeds(), needIndex(trimmed), 'medium');
  assert.ok(gaps.some((line) => line.includes(`"${victim.id}"`)), 'removing a row is caught');
  // And the guard is not vacuous for Helios either.
  const helios = levelStackFor({ mode: 'adventure', sectorId: HELIOS }).map((level) => ({ ...level, rows: level.rows.filter((row) => row.family !== 'dock-preview') }));
  assert.ok(missing(heliosNeeds(), needIndex(helios), 'medium').length > 0);
});
