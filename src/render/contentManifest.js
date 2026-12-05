// The content manifest: every (geometry family, program family) pair a run can ever draw,
// computed from DATA (roster tables, boss rotation, authored casts, drop tables, arena ladder,
// sector rules), never from what a previous frame happened to show.
//
// Load-time prewarm consumes this list, so a program that a spawn table can produce is compiled
// behind the loading shell instead of mid-fight. A program that compiles in flight and is not
// named here is a gap in this file; `noteUnmanifestedFamily` names it loudly in dev so a test
// finds it, not a player.
//
// Pure data. No Three.js, no DOM, no randomness: the same inputs give the same manifest.

import { ENEMY_TYPES } from '../data/enemies.js';
import { SECTORS } from '../data/sectors.js';
import { SWARM_DROP_DEFS } from '../data/swarmDrops.js';
import { SWARM_ARENA_LADDER } from '../data/swarmArenaLadder.js';
import { COMBAT_LAB_ARENAS } from '../data/combatLabSetups.js';
import { CAPITAL_BOSS_ENCOUNTERS } from '../data/encounters/capital-boss.js';
import {
  SWARM_ROSTER,
  SWARM_BOSS_ROTATION,
  SWARM_BOSS_ENEMY_ID,
  SWARM_WRAP_ESCORT_ENEMY,
  SWARM_WAVE_MAX,
  bossPackagesFor,
  swarmBossFor,
  swarmEligibleEnemyIds,
} from '../data/swarmMode.js';
import { swarmCastIdsFor } from '../data/swarmCourseCast.js';

export const CONTENT_MANIFEST_SCHEMA = 1;

/** One wrap of the boss rotation plus its escalated second pass — every champion row and guard. */
export const SWARM_MANIFEST_DEFAULT_MAX_WAVE = 150;

/** Wreck families a kill can mint (visualFactory.wreckVisualExemplarSpecs covers each class). */
export const WRECK_FAMILY_CLASSES = Object.freeze(['battlefield', 'military', 'reactor']);

/** Hulls the Adventure law and traffic systems field in every sector regardless of density. */
const ADVENTURE_LAW_ENEMIES = Object.freeze(['patrol_lawman', 'customs_cutter']);
/** The scripted opening's own cohort (onboarding._warmScriptedCohort). */
const ADVENTURE_OPENING_ENEMIES = Object.freeze(['reaver_pirate', 'patrol_lawman']);
const ADVENTURE_LAWFUL_ENEMIES = Object.freeze(['patrol_lawman', 'reaver_pirate']);
const ADVENTURE_PIRATE_ENEMIES = Object.freeze(['reaver_pirate', 'wasp_swarmer', 'corsair_raider']);
const ADVENTURE_FRONTIER_ENEMIES = Object.freeze(['corsair_raider', 'reaver_pirate', 'wasp_swarmer']);
// Every hull the traffic roles can field (trafficPresentationReads.js): a hull missing here
// compiles in flight the first time a surveyor or ore carrier drifts onto the glass.
const ADVENTURE_TRAFFIC_SHIPS = Object.freeze([
  'ship_mule', 'ship_kestrel', 'ship_pelican', 'ship_wasp', 'ship_drifter', 'ship_hornet', 'ship_hawser',
  'ship_ironback', 'ship_ranger',
]);

const ENEMY_BY_ID = new Map(ENEMY_TYPES.map((row) => [row.id, row]));

/** Sector rules that pick the hostile pool; one copy, shared with precompile's sector tier. */
export function adventureEnemyPoolForSector(sector) {
  if (Number(sector && sector.security) >= 0.6) return ADVENTURE_LAWFUL_ENEMIES;
  if (Number(sector && sector.tier) >= 3) return ADVENTURE_FRONTIER_ENEMIES;
  return ADVENTURE_PIRATE_ENEMIES;
}

export function adventureTrafficShipIds() {
  return ADVENTURE_TRAFFIC_SHIPS;
}

function walkArchetypes(node, out, seen = new Set()) {
  if (!node || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (Array.isArray(node)) {
    for (const item of node) walkArchetypes(item, out, seen);
    return;
  }
  for (const key of Object.keys(node)) {
    const value = node[key];
    if (key === 'archetype' && typeof value === 'string') out.add(value);
    else if (value && typeof value === 'object') walkArchetypes(value, out, seen);
  }
}

/** Archetypes the authored capital-boss scores spawn as members (vented wasps, tenders, wings). */
function capitalEncounterArchetypes() {
  const out = new Set();
  walkArchetypes(CAPITAL_BOSS_ENCOUNTERS, out);
  return out;
}

/** Every enemy id a Swarm run can field through wave `maxWave`, in sorted order. */
export function swarmRunEnemyIds(maxWave = SWARM_MANIFEST_DEFAULT_MAX_WAVE) {
  const ids = new Set();
  for (const entry of SWARM_ROSTER) ids.add(entry.enemyId);
  ids.add(SWARM_BOSS_ENEMY_ID);
  ids.add(SWARM_WRAP_ESCORT_ENEMY);
  for (const boss of SWARM_BOSS_ROTATION) for (const pkg of bossPackagesFor(boss)) ids.add(pkg.enemyId);
  const arenaIds = [null, ...COMBAT_LAB_ARENAS.map((arena) => arena.id)];
  for (let wave = 1; wave <= maxWave; wave += 1) {
    for (const id of swarmEligibleEnemyIds(wave)) ids.add(id);
    for (const id of swarmCastIdsFor(wave)) ids.add(id);
    for (const arenaId of arenaIds) {
      const boss = swarmBossFor(wave, arenaId);
      if (boss) for (const pkg of bossPackagesFor(boss)) ids.add(pkg.enemyId);
    }
  }
  for (const id of capitalEncounterArchetypes()) ids.add(id);
  return [...ids].filter((id) => typeof id === 'string').sort();
}

function hullEntry(enemyId) {
  const def = ENEMY_BY_ID.get(enemyId);
  if (!def) return { family: 'enemy-hull', id: enemyId, key: `enemy-hull|${enemyId}|unknown`, unknown: true };
  const shape = def.silhouette || 'base';
  return {
    family: 'enemy-hull',
    id: enemyId,
    shipId: def.shipId || null,
    silhouette: def.silhouette || null,
    key: `enemy-hull|${enemyId}|${def.shipId || ''}|${shape}`,
  };
}

function weaponEntries(enemyIds) {
  const weapons = new Set();
  for (const id of enemyIds) {
    const def = ENEMY_BY_ID.get(id);
    for (const weapon of (def && def.weapons) || []) if (weapon && weapon.id) weapons.add(weapon.id);
  }
  return [...weapons].sort().map((id) => ({ family: 'weapon-projectile', id, key: `weapon-projectile|${id}` }));
}

function sortEntries(entries) {
  const byKey = new Map();
  for (const entry of entries) if (!byKey.has(entry.key)) byKey.set(entry.key, entry);
  return [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/**
 * The Swarm manifest: hulls for every archetype any round, boss or escort can field, plus the
 * drops, wreck classes, arena debris and the arena sets themselves. `arenaId` narrows the arena
 * sets when the run's room is already chosen; hulls always cover the whole run (the room only
 * dresses a champion, it never adds a hull family).
 */
export function swarmContentManifest({ maxWave = SWARM_MANIFEST_DEFAULT_MAX_WAVE, arenaId = null, playerShipId = null } = {}) {
  const enemyIds = swarmRunEnemyIds(maxWave);
  const entries = [];
  for (const id of enemyIds) entries.push(hullEntry(id));
  for (const id of enemyIds) entries.push({ family: 'enemy-wreck', id, key: `enemy-wreck|${id}` });
  entries.push(...weaponEntries(enemyIds));
  for (const drop of SWARM_DROP_DEFS) entries.push({ family: 'pickup', id: drop.id, key: `pickup|${drop.id}` });
  for (const cls of WRECK_FAMILY_CLASSES) entries.push({ family: 'wreck-class', id: cls, key: `wreck-class|${cls}` });
  for (const tier of SWARM_ARENA_LADDER) {
    for (const id of tier.rockTypeIds || []) entries.push({ family: 'debris-rock', id, key: `debris-rock|${id}` });
    for (const id of tier.bodyIds || []) entries.push({ family: 'debris-body', id, key: `debris-body|${id}` });
    for (const id of tier.placeIds || []) entries.push({ family: 'arena-prop', id, key: `arena-prop|${id}` });
  }
  const arenas = arenaId ? [arenaId] : COMBAT_LAB_ARENAS.map((arena) => arena.id);
  for (const id of arenas) entries.push({ family: 'arena-set', id, key: `arena-set|${id}` });
  if (playerShipId) entries.push({ family: 'player-hull', id: playerShipId, key: `player-hull|${playerShipId}` });
  return Object.freeze({
    schema: CONTENT_MANIFEST_SCHEMA,
    mode: 'swarm',
    maxWave,
    enemyIds: Object.freeze(enemyIds),
    entries: Object.freeze(sortEntries(entries)),
  });
}

/**
 * The Adventure manifest for one sector: traffic and hostile pool by the sector's own rules,
 * the law hulls, the scripted opening cohort and a sector's boss anomaly.
 */
export function adventureSectorManifest(sector) {
  const enemyIds = new Set([...ADVENTURE_LAW_ENEMIES, ...ADVENTURE_OPENING_ENEMIES]);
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
  for (const id of sorted) entries.push(hullEntry(id));
  for (const id of sorted) entries.push({ family: 'enemy-wreck', id, key: `enemy-wreck|${id}` });
  entries.push(...weaponEntries(sorted));
  const trafficPerMin = sector && sector.trafficPerMin;
  const traffic = typeof trafficPerMin === 'number' ? Math.min(6, Math.round(trafficPerMin / 4)) : 3;
  if (traffic > 0) {
    for (const id of ADVENTURE_TRAFFIC_SHIPS) entries.push({ family: 'traffic-hull', id, key: `traffic-hull|${id}` });
  }
  for (const cls of WRECK_FAMILY_CLASSES) entries.push({ family: 'wreck-class', id: cls, key: `wreck-class|${cls}` });
  return Object.freeze({
    schema: CONTENT_MANIFEST_SCHEMA,
    mode: 'adventure',
    sectorId: (sector && sector.id) || null,
    enemyIds: Object.freeze(sorted),
    entries: Object.freeze(sortEntries(entries)),
  });
}

/** The opening Adventure sector's manifest (the sector a new game starts in). */
export function adventureOpeningManifest(startingSectorId = 'sector_helios_prime') {
  const sector = SECTORS.find((row) => row && row.id === startingSectorId) || null;
  return adventureSectorManifest(sector);
}

/** Mode dispatcher: `{ mode, sector, arenaId, playerShipId, maxWave }` -> manifest. */
export function contentManifestFor(options = {}) {
  if (options.mode === 'adventure') return adventureSectorManifest(options.sector || null);
  return swarmContentManifest(options);
}

/** Entries of one family, in manifest order. */
export function manifestFamily(manifest, family) {
  return manifest.entries.filter((entry) => entry.family === family);
}

const warnedUnmanifested = new Set();
let allIdsCache = null;

/** Every id any manifest names: the whole Swarm run plus every Adventure sector's rules. */
function allManifestIds() {
  if (allIdsCache) return allIdsCache;
  const ids = new Set();
  for (const entry of swarmContentManifest().entries) ids.add(entry.id);
  for (const sector of SECTORS) for (const entry of adventureSectorManifest(sector).entries) ids.add(entry.id);
  allIdsCache = ids;
  return ids;
}

const BODY_ID_FIELDS = ['lootTableId', 'enemyId', 'defId', 'kind', 'typeId', 'payloadType'];

/** True when a live body's archetype identity is named by some manifest. */
export function manifestCoversBody(entity) {
  const data = entity && entity.data;
  if (!data) return true;
  const ids = allManifestIds();
  let named = false;
  for (const field of BODY_ID_FIELDS) {
    const value = data[field];
    if (typeof value !== 'string' || value === '') continue;
    named = true;
    if (ids.has(value)) return true;
  }
  return !named;
}

function developmentBuild() {
  if (typeof process !== 'undefined' && process.env) return process.env.NODE_ENV !== 'production';
  const host = typeof location !== 'undefined' && location ? String(location.hostname || '') : '';
  return globalThis.__SF_DEV__ === true || host === 'localhost' || host === '127.0.0.1';
}

/**
 * Dev-only: a body of a family the manifest never named is about to compile in flight. One loud
 * line per key so a gap is found by a test run, not by a player. Production builds stay silent.
 * Returns true when the key is a gap.
 */
export function noteUnmanifestedFamily(key, entity, warn = console.warn) {
  if (key == null || manifestCoversBody(entity)) return false;
  if (warnedUnmanifested.has(key)) return true;
  warnedUnmanifested.add(key);
  if (developmentBuild() && typeof warn === 'function') {
    warn(`[contentManifest] body family "${key}" is not in the content manifest; it will compile in flight`);
  }
  return true;
}

export { SWARM_WAVE_MAX };
