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

import { ENEMY_BY_ID, ENEMY_TYPES } from '../data/enemies.js';
import { SECTORS, SECTOR_BY_ID } from '../data/sectors.js';
import { CREDIT_CHIP_KIND } from '../data/killRewards.js';
import { PICKUP_KIND } from '../core/pickupKind.js';
import { SWARM_FLOOR_PAD_KIND, swarmPadBody } from '../data/swarmFloor.js';
import { SWARM_DROP_DEFS } from '../data/swarmDrops.js';
import { SWARM_ARENA_LADDER } from '../data/swarmArenaLadder.js';
import { arenaBossIdentityFor } from '../data/arenaBossIdentities.js';
import { COMBAT_LAB_ARENAS } from '../data/combatLabSetups.js';
import { CAPITAL_BOSS_ENCOUNTERS } from '../data/encounters/capital-boss.js';
import { ENCOUNTER_PRESENTATION_METADATA } from '../data/encounters/presentation.generated.js';
import { NEMESIS_KITS } from '../data/nemesisRival.js';
import {
  NAMED_ACES, REACH_CULTURE_ACES, VARIETY_ACES, RIVAL_ACES, MECHANIC_ACES,
} from '../data/namedAces.js';
import * as ADVENTURE_DOCTRINES from '../data/adventureDoctrines.js';
import * as BOUNTY_MARKS from '../data/bountyMarks.js';
import * as AMBUSH_SIGNATURES from '../data/ambushSignatures.js';
import * as ENCOUNTER_IDENTITY from '../data/encounterIdentity.js';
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
import { SWARM_BROOD_FAMILIES } from '../data/swarmBrood.js';
import { SWARM_BROOD_LATE_FAMILIES } from '../data/swarmBroodLate.js';
import { SWARM_MACHINE_FAMILIES } from '../data/swarmMachine.js';
import { isSurvivorPodEntity, SURVIVOR_POD_PAYLOAD_TYPE } from './survivorPodVisual.js';
import { cargoPayloadVisualId, combatPayloadVisualId } from './bodyAdmissionFamilies.js';
import { HELIOS_ROPE_CACHE } from '../data/worldOneOffs.js';
import { registerManifestSource, manifestSourceKinds, manifestSourceRows } from '../core/manifestRegistry.js';
import {
  BOSS_HULL_BY_DRESSING_KIND,
  WHOLE_SHIP_FILE_BY_DEF_ID,
  WHOLE_SHIP_LOD_FAMILY_BY_FILE,
  WHOLE_SHIP_FILE_BY_HOSTILE_ID,
  WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE,
} from '../data/wholeShipVisualIdentity.js';
import {
  EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID, POSTCARD_LANDMARK_PLACE_FILE_BY_ID, everydaySpaceKitPoolForSector,
} from '../data/everydaySpaceKitDressing.js';
import { HEIST_LAUNCH_VARIANTS, PQ019_HEIST_SECTOR_ID } from '../data/heistFacilities.js';
import { SHIPS, SHIP_BY_ID } from '../data/ships.js';
import { TRAFFIC_ROLES } from '../data/trafficRoles.js';
import { CERES_ACTIVITY_SECTOR_ID, CERES_SLOTS } from '../data/openingTrafficSlots.js';
import { WRECK_AFTERMATH_PLACE_FILE_BY_ID, wreckAftermathPoolForSector } from '../data/wreckAftermathDressing.js';
import { LAST_SHIFT } from '../data/lastShift.js';
import { STRANGE_KINDS, STRANGE_SPOTS } from '../data/strangeCargo.js';
import { STATION_KIT_OVERLAY_FILE_BY_FACTION, TRADE_HUB_OVERLAY_FILE_BY_FACTION } from '../data/stationKitOverlays.js';

export const CONTENT_MANIFEST_SCHEMA = 1;

/**
 * The four tiers a level's rows live in: the title shell, a mode (Swarm, Adventure), a sector or
 * arena, and an encounter pack (one boss, one authored encounter). See levelManifest.
 */
export const MANIFEST_TIERS = Object.freeze(['title', 'mode', 'sector', 'pack']);

/** The seam content domains register their rows through (src/core/manifestRegistry.js). */
export { registerManifestSource };

/**
 * One manifest row. `key` stays the string today's ledger and sortEntries read: `family|id`, hull
 * rows `enemy-hull|id|shipId|shape`. Extra fields (shipId, silhouette, unknown) ride along; `tier`,
 * `level` and `files` only exist on rows (the level API), never on the legacy `entries`.
 */
export function makeRow({ family, id, tier = 'mode', level = null, files = [], key = null, ...rest }) {
  return Object.freeze({
    family, id, tier, level, files: Object.freeze([...files]), key: key || `${family}|${id}`, ...rest,
  });
}

/** One wrap of the boss rotation plus its escalated second pass — every champion row and guard. */
export const SWARM_MANIFEST_DEFAULT_MAX_WAVE = 150;

/** Wreck families a kill can mint (visualFactory.wreckVisualExemplarSpecs covers each class). */
export const WRECK_FAMILY_CLASSES = Object.freeze(['battlefield', 'military', 'reactor']);

/** Hulls the Adventure law and traffic systems field in every sector regardless of density. */
const ADVENTURE_LAW_ENEMIES = Object.freeze(['patrol_lawman', 'customs_cutter']);
/** The scripted opening's own cohort (onboarding._warmScriptedCohort). */
const ADVENTURE_OPENING_ENEMIES = Object.freeze(['reaver_pirate', 'patrol_lawman', 'wasp_swarmer']);
const ADVENTURE_LAWFUL_ENEMIES = Object.freeze(['patrol_lawman', 'reaver_pirate']);
const ADVENTURE_PIRATE_ENEMIES = Object.freeze(['reaver_pirate', 'wasp_swarmer', 'corsair_raider']);
const ADVENTURE_FRONTIER_ENEMIES = Object.freeze(['corsair_raider', 'reaver_pirate', 'wasp_swarmer']);
// Every hull the traffic roles can field (trafficRoles.js): a hull missing here
// compiles in flight the first time a surveyor or ore carrier drifts onto the glass.
const ADVENTURE_TRAFFIC_SHIPS = Object.freeze([
  'ship_mule', 'ship_kestrel', 'ship_pelican', 'ship_wasp', 'ship_drifter', 'ship_hornet', 'ship_hawser',
  'ship_ironback', 'ship_ranger',
]);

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

// The bank owns the whole run's files. Only build the visual families the player
// can reach before the next two intermissions. Keep champions already on the field,
// including the extra ships a capital can launch outside the ordinary cast.
export function swarmOpeningFamilies(wave, arenaId) {
  const through = Math.min(SWARM_MANIFEST_DEFAULT_MAX_WAVE, Math.max(1, Math.trunc(wave) || 1) + 2);
  const ids = swarmEligibleEnemyIds(through);
  for (let round = 1; round <= through; round++) {
    const boss = swarmBossFor(round, arenaId);
    if (!boss) continue;
    for (const pkg of bossPackagesFor(boss)) ids.add(pkg.enemyId);
    if (boss.scoreId) walkArchetypes(CAPITAL_BOSS_ENCOUNTERS[boss.scoreId], ids);
  }
  return ids;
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

// ---------------------------------------------------------------------------------------------
// ROWS AND SOURCES. The manifest is a closed list of rows. Each row names one family of content
// (`family`, `id`), the tier and level it belongs to, and the files (GLB refs) it needs resident.
// Domains register sources through src/core/manifestRegistry.js; the legacy readers below
// (`swarmContentManifest`, `adventureSectorManifest`) and the level API read those rows.
// ---------------------------------------------------------------------------------------------

/** The families the legacy `entries` carry (the lean ledger and the launch warm read these). */
const LEGACY_ENTRY_FAMILIES = new Set([
  'enemy-hull', 'enemy-wreck', 'weapon-projectile', 'pickup', 'wreck-class', 'debris-rock',
  'debris-body', 'arena-prop', 'arena-set', 'player-hull', 'traffic-hull',
]);

export const LEVEL_MODE_SWARM = 'mode:swarm';
export const LEVEL_MODE_ADVENTURE = 'mode:adventure';
export const LEVEL_TITLE_SHELL = 'title:shell';
export const swarmArenaLevelId = (arenaId) => `swarm:arena:${arenaId}`;
export const swarmPackLevelId = (bossId) => `swarm:pack:${bossId}`;
export const sectorLevelId = (sectorId) => `sector:${sectorId}`;
export const adventurePackLevelId = (shapeId) => `adventure:pack:${shapeId}`;

/** The hulls a sector's ambient traffic always shows (the cast preload's default traffic set). */
const DEFAULT_TRAFFIC_SHIP_DEF_IDS = Object.freeze([
  'ship_wasp', 'ship_kestrel', 'ship_mule', 'ship_pelican', 'ship_drifter', 'ship_hornet', 'ship_hawser',
]);
const SHIP_FILE_BY_DEF = WHOLE_SHIP_FILE_BY_DEF_ID || {};
const HOSTILE_FILE = WHOLE_SHIP_FILE_BY_HOSTILE_ID || {};
const ROLE_FILE = WHOLE_SHIP_FILE_BY_TRAFFIC_ROLE || {};

const fileOrNone = (file) => (typeof file === 'string' && file !== '' ? [file] : []);

/** The whole-ship GLB a hull ship def draws, as a ref list (empty when it has no packaged file). */
export function shipDefFiles(shipId) {
  return fileOrNone(SHIP_FILE_BY_DEF[shipId]);
}

/** The GLB an enemy archetype draws: its own hostile-id file, else its ship def's file. */
export function enemyHullFiles(enemyId) {
  const def = ENEMY_BY_ID.get(enemyId);
  return fileOrNone(HOSTILE_FILE[enemyId] || (def && SHIP_FILE_BY_DEF[def.shipId]));
}

/** A place id (station, gate ring, rock, dressing) resolved to its packaged file ref. */
export function placeFiles(placeId) {
  if (typeof placeId !== 'string' || placeId === '') return [];
  const ref = EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID[placeId]
    || WRECK_AFTERMATH_PLACE_FILE_BY_ID[placeId]
    || SHIP_FILE_BY_DEF[placeId]
    || HOSTILE_FILE[placeId]
    || ROLE_FILE[placeId]
    || placeId;
  return /^(alien_growth_|machine_)/.test(ref) ? [] : [ref];
}

function hullRow(enemyId, tier, level) {
  const def = ENEMY_BY_ID.get(enemyId);
  if (!def) return makeRow({ family: 'enemy-hull', id: enemyId, tier, level, key: `enemy-hull|${enemyId}|unknown`, unknown: true });
  const shape = def.silhouette || 'base';
  return makeRow({
    family: 'enemy-hull',
    id: enemyId,
    tier,
    level,
    files: enemyHullFiles(enemyId),
    shipId: def.shipId || null,
    silhouette: def.silhouette || null,
    key: `enemy-hull|${enemyId}|${def.shipId || ''}|${shape}`,
  });
}

/** Hull, wreck and hostile-weapon rows for a list of enemy ids. */
function enemyRows(enemyIds, tier, level) {
  const rows = [];
  const weapons = new Set();
  for (const id of enemyIds) {
    rows.push(hullRow(id, tier, level));
    rows.push(makeRow({ family: 'enemy-wreck', id, tier, level }));
    const def = ENEMY_BY_ID.get(id);
    for (const weapon of (def && def.weapons) || []) if (weapon && weapon.id) weapons.add(weapon.id);
  }
  for (const id of [...weapons].sort()) rows.push(makeRow({ family: 'weapon-projectile', id, tier, level }));
  return rows;
}

function wreckClassRows(tier, level) {
  return WRECK_FAMILY_CLASSES.map((id) => makeRow({ family: 'wreck-class', id, tier, level }));
}

function sortEntries(entries) {
  const byKey = new Map();
  for (const entry of entries) if (!byKey.has(entry.key)) byKey.set(entry.key, entry);
  return [...byKey.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** A row as the legacy `entries` shape: family, id, key (+ shipId, silhouette, unknown on hulls). */
function rowToEntry(row) {
  const entry = { family: row.family, id: row.id, key: row.key };
  if ('shipId' in row) entry.shipId = row.shipId;
  if ('silhouette' in row) entry.silhouette = row.silhouette;
  if (row.unknown === true) entry.unknown = true;
  return entry;
}

/** Context every source reads: the Swarm wave horizon and the caller's own hull. */
function sourceContext({ maxWave = SWARM_MANIFEST_DEFAULT_MAX_WAVE, playerShipId = null } = {}) {
  return { maxWave, playerShipId: playerShipId || null };
}

/** Rows of the given levels from every registered source, in source-kind then source order. */
function levelRows(levels, ctx) {
  const index = sourceIndex(ctx);
  return levels.flatMap(level => index.levels.get(level) || []);
}

// The wall and the doors are painted plates. The spray tag is one file.
// These are UI textures, so they never enter a level's GLB file list.
registerManifestSource('title.shell', () => [
  ...['hangar', 'swarm', 'adventure'].map(id => [id, 'assets/ui/generated/title/' + id + '-x3.webp']),
  ['mark', 'assets/ui/brand/punk-mark.webp'],
].map(([id, texture]) => makeRow({
  tier: 'title', level: LEVEL_TITLE_SHELL, family: 'title-plate', id, texture,
})));

// The title content leg fetches these two GLBs into the HTTP cache on dwell.
registerManifestSource('title.prefetch', () => ['ship_hornet', 'ship_kestrel'].map(id => makeRow({
  tier: 'title', level: LEVEL_TITLE_SHELL, family: 'title-prefetch', id, files: shipDefFiles(id),
})));

// --- Swarm sources -----------------------------------------------------------------------------

registerManifestSource('swarm.hulls', (ctx) => [
  ...enemyRows(swarmRunEnemyIds(ctx.maxWave), 'mode', LEVEL_MODE_SWARM),
  ...wreckClassRows('mode', LEVEL_MODE_SWARM),
]);

// The release cook adds these bodies to each Swarm place, outside the legacy
// reward drop list. Its independent coverage check reads the actual spawn constants.
export const SWARM_EXTRA_PICKUP_KINDS = Object.freeze([
  'swarm_repair', 'swarm_supply_pod', SWARM_FLOOR_PAD_KIND, CREDIT_CHIP_KIND, PICKUP_KIND.SCRAP,
]);

registerManifestSource('swarm.drops', () => SWARM_DROP_DEFS.map(
  (drop) => makeRow({ family: 'pickup', id: drop.id, tier: 'mode', level: LEVEL_MODE_SWARM }),
));

// The spawnable batch in warmPaths cooks these procedural bodies together.
// Keep them out of the legacy drop list and its per-drop pickup rules.
registerManifestSource('swarm.payloads', () => [
  makeRow({ family: 'payload', id: 'charge_cell', level: LEVEL_MODE_SWARM }),
  ...SWARM_BROOD_FAMILIES.concat(SWARM_BROOD_LATE_FAMILIES)
    .filter(family => family.remains?.kind)
    .map(family => makeRow({ family: 'payload', id: `brood_remains:${family.remains.kind}`, level: LEVEL_MODE_SWARM })),
]);

// Both modes eject a player memorial on death. Adventure crew use the same lifeboat.
registerManifestSource('shared.lifeboat', () => [LEVEL_MODE_SWARM, LEVEL_MODE_ADVENTURE].map(
  level => makeRow({ family: 'payload', id: SURVIVOR_POD_PAYLOAD_TYPE, level }),
));

registerManifestSource('swarm.arenas', () => {
  const rows = [];
  for (const tier of SWARM_ARENA_LADDER) {
    for (const id of tier.rockTypeIds || []) rows.push(makeRow({ family: 'debris-rock', id, tier: 'mode', level: LEVEL_MODE_SWARM }));
    for (const id of tier.bodyIds || []) rows.push(makeRow({ family: 'debris-body', id, tier: 'mode', level: LEVEL_MODE_SWARM }));
    for (const id of tier.placeIds || []) {
      rows.push(makeRow({ family: 'arena-prop', id, tier: 'mode', level: LEVEL_MODE_SWARM, files: placeFiles(id) }));
    }
  }
  for (const arena of COMBAT_LAB_ARENAS) {
    const level = swarmArenaLevelId(arena.id);
    rows.push(makeRow({ family: 'arena-set', id: arena.id, tier: 'sector', level }));
    const bossKind = arenaBossIdentityFor(arena.id)?.dressing;
    const hull = BOSS_HULL_BY_DRESSING_KIND[bossKind];
    if (hull) {
      rows.push(makeRow({
        family: 'enemy-hull', id: bossKind, tier: 'sector', level,
        files: Object.values(WHOLE_SHIP_LOD_FAMILY_BY_FILE[hull.file]),
      }));
    }
  }
  return rows;
});

registerManifestSource('swarm.player', (ctx) => (ctx.playerShipId
  ? [makeRow({ family: 'player-hull', id: ctx.playerShipId, tier: 'mode', level: LEVEL_MODE_SWARM, files: shipDefFiles(ctx.playerShipId) })]
  : []));

// The Brood, its late families and the Machine are crowd bodies drawn by the instance layer
// (broodPresentation), not enemy hulls: each family is a `brood-body` row (own lane, level API
// only, no files) and never an enemy-hull. Every family any wave up to `maxWave` can field.
registerManifestSource('swarm.brood', (ctx) => {
  const rows = [];
  for (const family of [...SWARM_BROOD_FAMILIES, ...SWARM_BROOD_LATE_FAMILIES, ...SWARM_MACHINE_FAMILIES]) {
    if (family && typeof family.id === 'string' && (Number(family.fromWave) || 1) <= ctx.maxWave) {
      rows.push(makeRow({ family: 'brood-body', id: family.id, tier: 'mode', level: LEVEL_MODE_SWARM }));
    }
  }
  return rows;
});

// One encounter pack per boss: the champion and every package it brings (a boss is a pack tier).
registerManifestSource('swarm.bosses', () => SWARM_BOSS_ROTATION.map((boss) => {
  const ids = new Set(typeof boss.enemyId === 'string' ? [boss.enemyId] : []);
  for (const pkg of bossPackagesFor(boss)) ids.add(pkg.enemyId);
  if (boss.scoreId) walkArchetypes(CAPITAL_BOSS_ENCOUNTERS[boss.scoreId], ids);
  return { bossId: boss.id, ids: [...ids].filter((id) => typeof id === 'string').sort() };
}).flatMap(({ bossId, ids }) => ids.map((id) => hullRow(id, 'pack', swarmPackLevelId(bossId)))));

// --- Adventure sources -------------------------------------------------------------------------

// The generic tow capsule is already part of the opening spawnable warm.
// The cache and yard freight use explicit place packages in their home sector.
// Keep their loader slots intact. A row never grants a successful GPU admission.
registerManifestSource('adventure.cargo', () => {
  function place(payloadType, sectorId, placeId) {
    const file = `places/${placeId}.glb`;
    return makeRow({
      family: 'payload', id: `${payloadType}:place:${file}`,
      tier: 'sector', level: sectorLevelId(sectorId), files: [file], slot: 'place',
    });
  }
  return [
    makeRow({ family: 'payload', id: 'jettisoned_cargo:tow', level: LEVEL_MODE_ADVENTURE,
      files: ['pods/pod_cargo_container.glb'], slot: 'pod' }),
    // Adventure's opening cohort builds the procedural pressure bottle. It has no loader slot.
    makeRow({ family: 'payload', id: 'jettisoned_cargo:volatile', level: LEVEL_MODE_ADVENTURE }),
    place('jettisoned_cargo', HELIOS_ROPE_CACHE.sectorId, HELIOS_ROPE_CACHE.placeId),
    ...SECTORS.flatMap(sector => (sector.openingFreight || []).map(row => place('yard_freight', sector.id, row.placeId))),
  ];
});

registerManifestSource('adventure.law', () => [
  ...enemyRows([...new Set([...ADVENTURE_LAW_ENEMIES, ...ADVENTURE_OPENING_ENEMIES])].sort(), 'mode', LEVEL_MODE_ADVENTURE),
  ...wreckClassRows('mode', LEVEL_MODE_ADVENTURE),
]);

/** The sector-tier rows the rules of one sector produce: pool hostiles, boss anomaly, traffic. */
function adventureSectorRows(sector) {
  const level = sectorLevelId((sector && sector.id) || null);
  const fixed = new Set([...ADVENTURE_LAW_ENEMIES, ...ADVENTURE_OPENING_ENEMIES]);
  const pool = new Set();
  const density = Number(sector && sector.enemyDensity) || 0;
  if (density > 0) {
    for (const id of adventureEnemyPoolForSector(sector)) pool.add(id);
    if (Number(sector && sector.security) < 0.6) pool.add('patrol_lawman');
  }
  if (((sector && sector.pois) || []).some((poi) => poi && poi.type === 'anomaly' && poi.id === 'poi_boss')) {
    pool.add('dreadnought_boss');
  }
  const rows = [];
  // Hulls the mode tier already carries are not repeated at sector level.
  const own = [...pool].filter((id) => !fixed.has(id)).sort();
  rows.push(...enemyRows(own, 'sector', level));
  const trafficPerMin = sector && sector.trafficPerMin;
  const traffic = typeof trafficPerMin === 'number' ? Math.min(6, Math.round(trafficPerMin / 4)) : 3;
  if (traffic > 0) {
    for (const id of ADVENTURE_TRAFFIC_SHIPS) rows.push(makeRow({ family: 'traffic-hull', id, tier: 'sector', level, files: shipDefFiles(id) }));
  }
  return rows;
}

registerManifestSource('adventure.sectors', () => SECTORS.flatMap((sector) => adventureSectorRows(sector)));

// --- Adventure cast sources: places, ambient cast, traffic roles, docks, packs ------------------

/** The place ref a sector station draws (its own placeId, else the place of its type). */
function stationPlaceId(station) {
  return (station && station.placeId) || (station && station.type ? `place_station_${station.type}` : null);
}

/**
 * Everything one sector's static cast can show beyond hulls, as rows with the files they need:
 * the gate ring, every station place, the landmarks, the ambient traffic and hostile pool the
 * sector's own rules field, and the field rock kinds. (This is the closed list the sector
 * archetype bank preloads behind the jump veil.)
 */
function adventureCastRows(sector) {
  const level = sectorLevelId(sector.id);
  const rows = [];
  const place = (family, id, ref) => rows.push(makeRow({ family, id, tier: 'sector', level, files: placeFiles(ref) }));
  if ((sector.gates || []).length > 0) place('sector-place', 'place_gate_jump_ring', 'place_gate_jump_ring');
  for (const station of sector.stations || []) {
    const placeId = stationPlaceId(station);
    if (placeId) place('sector-place', placeId, placeId);
  }
  for (const poi of sector.pois || []) {
    if (poi && typeof poi.landmarkGlb === 'string') {
      rows.push(makeRow({
        family: 'sector-place', id: poi.landmarkGlb, tier: 'sector', level,
        files: fileOrNone(POSTCARD_LANDMARK_PLACE_FILE_BY_ID[poi.landmarkGlb] || placeFiles(poi.landmarkGlb)[0]),
      }));
    }
  }
  for (const field of sector.fields || []) {
    if (field && typeof field.type === 'string') rows.push(makeRow({ family: 'sector-field', id: field.type, tier: 'sector', level }));
    for (const boulder of (field && field.boulders) || []) {
      if (boulder && typeof boulder.type === 'string') rows.push(makeRow({ family: 'sector-field', id: boulder.type, tier: 'sector', level }));
    }
  }
  if ((Number(sector.trafficPerMin) || 0) > 0) {
    for (const defId of DEFAULT_TRAFFIC_SHIP_DEF_IDS) {
      rows.push(makeRow({ family: 'sector-ambient', id: `traffic:${defId}`, tier: 'sector', level, files: shipDefFiles(defId) }));
    }
    for (const [role, file] of Object.entries(ROLE_FILE)) {
      if (typeof file === 'string') rows.push(makeRow({ family: 'sector-ambient', id: `role:${role}`, tier: 'sector', level, files: [file] }));
    }
    for (const [role, def] of Object.entries(TRAFFIC_ROLES)) {
      rows.push(makeRow({ family: 'traffic-role', id: role, tier: 'sector', level, files: [...shipDefFiles(def.ship), ...fileOrNone(ROLE_FILE[role])] }));
    }
  }
  if ((Number(sector.enemyDensity) || 0) > 0) {
    for (const enemy of ENEMY_TYPES) {
      const defId = enemy.shipDefId || enemy.shipId || enemy.defId;
      if (defId && SHIP_BY_ID.has(defId)) {
        rows.push(makeRow({ family: 'sector-ambient', id: `enemy:${enemy.id}`, tier: 'sector', level, files: shipDefFiles(defId) }));
      }
    }
  }
  // A yard shows every hull it sells in the dock preview and the buy rail (shipworks.js lists SHIPS).
  if ((sector.stations || []).some((station) => station && (station.services || []).includes('shipyard'))) {
    for (const ship of SHIPS) {
      rows.push(makeRow({ family: 'dock-preview', id: ship.id, tier: 'sector', level, files: shipDefFiles(ship.id) }));
    }
  }
  return rows;
}

registerManifestSource('adventure.cast', () => SECTORS.flatMap((sector) => adventureCastRows(sector)));

// Every hull an Adventure encounter can field in any sector: authored encounter squads, nemesis kits,
// named aces and their style loadouts, doctrines, bounty marks and ambush signatures. These used to
// be decoded one by one by about twenty runtime warmers (nemesis announce, encounter pending,
// reinforcements, ace return, ...); the sector tier now names them so they load with the sector.
// Rows are `sector-ambient` (not `enemy-hull`) so no legacy entry or lean-flight proof is owed.
const ENCOUNTER_ENEMY_SOURCES = Object.freeze([
  ENCOUNTER_PRESENTATION_METADATA, CAPITAL_BOSS_ENCOUNTERS, NEMESIS_KITS, NAMED_ACES, REACH_CULTURE_ACES, VARIETY_ACES,
  RIVAL_ACES, MECHANIC_ACES, ADVENTURE_DOCTRINES, BOUNTY_MARKS, AMBUSH_SIGNATURES, ENCOUNTER_IDENTITY,
]);

/** Every enemy-catalog id any Adventure encounter source names, sorted. */
export function adventureEncounterEnemyIds() {
  const known = new Set(ENEMY_TYPES.map((row) => row.id));
  const out = new Set();
  const seen = new Set();
  const walk = (node) => {
    if (typeof node === 'string') { if (known.has(node)) out.add(node); return; }
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    for (const key of Object.keys(node)) {
      if (known.has(key)) out.add(key);
      walk(node[key]);
    }
  };
  for (const source of ENCOUNTER_ENEMY_SOURCES) walk(source);
  return [...out].sort();
}

registerManifestSource('adventure.encounters', () => {
  const ids = adventureEncounterEnemyIds().filter((id) => enemyHullFiles(id).length > 0);
  return SECTORS.flatMap((sector) => {
    const level = sectorLevelId(sector.id);
    return ids.map((id) => makeRow({ family: 'sector-ambient', id: `encounter:${id}`, tier: 'sector', level, files: enemyHullFiles(id) }));
  });
});

// A station carries its owner faction's garnish kit (and, on a trade hub, the authored overlay):
// they are drawn with the station itself, so they load with the sector, not at the glass.
registerManifestSource('adventure.stationKits', () => SECTORS.flatMap((sector) => {
  const level = sectorLevelId(sector.id);
  return (sector.stations || []).flatMap((station) => {
    const files = new Set();
    const kit = STATION_KIT_OVERLAY_FILE_BY_FACTION[station.factionId];
    if (kit) files.add(kit);
    const hub = station.type === 'trade_hub' ? TRADE_HUB_OVERLAY_FILE_BY_FACTION[station.factionId] : null;
    if (hub) files.add(hub);
    return files.size ? [makeRow({ family: 'sector-place', id: `kit:${station.id}`, tier: 'sector', level, files: [...files] })] : [];
  });
}));

// The kit and wreck props a sector's world dressing can place are a closed pool (the picker chooses
// from it by seed), so the whole pool is a row of its sector and decodes behind the jump veil with the
// rest, never at the glass when the seed happens to pick a body nobody warmed.
registerManifestSource('adventure.dressing', () => SECTORS.flatMap((sector) => {
  const level = sectorLevelId(sector.id);
  const rows = [];
  for (const model of everydaySpaceKitPoolForSector(sector.id)) {
    // An authored-only body (Veil's locker) has no kit map entry; its own model names its file.
    const files = EVERYDAY_SPACE_KIT_PLACE_FILE_BY_ID[model.id] ? placeFiles(model.id) : (model.file ? [model.file] : placeFiles(model.id));
    rows.push(makeRow({ family: 'sector-place', id: `dressing:${model.id}`, tier: 'sector', level, files }));
  }
  for (const model of wreckAftermathPoolForSector(sector.id)) {
    rows.push(makeRow({ family: 'sector-place', id: `dressing:${model.id}`, tier: 'sector', level, files: placeFiles(model.id) }));
  }
  return rows;
}));

/**
 * The file and loader slot of each authored heist payload body. partsLibrary's authoredPayloadFileForEntity /
 * authoredPayloadSlotForEntity choose the same pair at draw time (partsLibrary imports this module, so it cannot be
 * read from here); test/residency-plan.test.mjs pins the two together for every launch variant.
 */
export const HEIST_PAYLOAD_FILE_BY_ASSET = Object.freeze({
  pod_cargo_container: Object.freeze({ file: 'pods/pod_cargo_container.glb', slot: 'pod' }),
  place_breakaway_sp07: Object.freeze({ file: 'places/place_breakaway_sp07.glb', slot: 'place' }),
});

// The Tethys launcher throws one of two payload bodies; both are rows of the Tethys sector, so the
// countdown's set-piece never decodes its star prop at the glass.
registerManifestSource('adventure.heistPayload', () => {
  const level = sectorLevelId(PQ019_HEIST_SECTOR_ID);
  const seen = new Set();
  const rows = [];
  for (const variant of Object.values(HEIST_LAUNCH_VARIANTS)) {
    const assetId = variant.payload && variant.payload.authoredPayloadAssetId;
    const body = assetId && HEIST_PAYLOAD_FILE_BY_ASSET[assetId];
    if (!body || seen.has(assetId)) continue;
    seen.add(assetId);
    rows.push(makeRow({ family: 'sector-place', id: `heist-payload:${assetId}`, tier: 'sector', level, files: [body.file], slot: body.slot }));
  }
  return rows;
});

// The Last Shift recorder is the one authored story prop the old save-envelope warm named by hand;
// it is a closed row of its sector now, so a jump or Continue into Ceres decodes it with the rest.
registerManifestSource('adventure.lastShift', () => [
  makeRow({
    family: 'sector-place', id: 'last-shift:recorder', tier: 'sector', level: sectorLevelId(LAST_SHIFT.sectorId),
    files: ['wholeships/thimble_recorder.glb'],
  }),
]);

// Strange cargo and the wreck or rack it lies beside, in the sector it is found in.
registerManifestSource('adventure.strangeCargo', () => STRANGE_SPOTS.map((spot) => makeRow({
  family: 'sector-place', id: `strange:${spot.id}`, tier: 'sector', level: sectorLevelId(spot.sectorId),
  files: [STRANGE_KINDS[spot.kind].file, ...(spot.host ? placeFiles(spot.host.placeId) : [])],
})));

// Ceres' authored activity pockets field their own work hulls (CERES_ACTIVITY_CAST).
registerManifestSource('adventure.activity', () => {
  const level = sectorLevelId(CERES_ACTIVITY_SECTOR_ID);
  // The refinery tender is a dedicated site, outside ambient traffic.
  return Object.values(CERES_SLOTS).filter(slot => slot !== CERES_SLOTS.refineryTender).map(slot => {
    const def = TRAFFIC_ROLES[slot.presentationRole];
    return makeRow({
      family: 'traffic-role', id: `activity:${slot.id}`, tier: 'sector', level,
      files: [...shipDefFiles(def && def.ship), ...fileOrNone(ROLE_FILE[slot.presentationRole])],
      role: slot.presentationRole,
    });
  });
});

/** Authored encounter packs that fire in one sector: the raider cast and the civilian it preys on. */
const ADVENTURE_PACKS = Object.freeze([
  Object.freeze({
    shapeId: 'opening_hauler_raid',
    sectorId: 'sector_helios_prime',
    enemyIds: Object.freeze(['reaver_pirate', 'wasp_swarmer', 'mule_trader']),
    roles: Object.freeze(['hauler', 'ore_carrier']),
  }),
]);

registerManifestSource('adventure.packs', () => ADVENTURE_PACKS.flatMap((pack) => {
  const level = adventurePackLevelId(pack.shapeId);
  const rows = enemyRows(pack.enemyIds, 'pack', level).map((row) => makeRow({ ...row, sectorId: pack.sectorId }));
  for (const role of pack.roles) {
    const def = TRAFFIC_ROLES[role];
    rows.push(makeRow({
      family: 'traffic-role', id: role, tier: 'pack', level, sectorId: pack.sectorId,
      files: [...shipDefFiles(def && def.ship), ...fileOrNone(ROLE_FILE[role])],
    }));
  }
  return rows;
}));


// --- Legacy readers ------------------------------------------------------------------------------

/**
 * The Swarm manifest: hulls for every archetype any round, boss or escort can field, plus the
 * drops, wreck classes, arena debris and the arena sets themselves. `arenaId` narrows the arena
 * sets and their dedicated champion hulls when the run's room is already chosen.
 */
export function swarmContentManifest({ maxWave = SWARM_MANIFEST_DEFAULT_MAX_WAVE, arenaId = null, playerShipId = null } = {}) {
  const enemyIds = swarmRunEnemyIds(maxWave);
  const ctx = sourceContext({ maxWave, playerShipId });
  const arenaIds = arenaId ? [arenaId] : COMBAT_LAB_ARENAS.map((arena) => arena.id);
  const rows = levelRows([LEVEL_MODE_SWARM, ...arenaIds.map(swarmArenaLevelId)], ctx);
  const entries = rows.filter((row) => LEGACY_ENTRY_FAMILIES.has(row.family)).map(rowToEntry);
  // A room the lab does not list still names its set (the renderer asks by the run's own arena id).
  if (arenaId && !entries.some((entry) => entry.family === 'arena-set')) {
    entries.push({ family: 'arena-set', id: arenaId, key: `arena-set|${arenaId}` });
  }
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
  const known = sector && SECTORS.includes(sector);
  const rows = [
    ...levelRows([LEVEL_MODE_ADVENTURE, ...(known ? [sectorLevelId(sector.id)] : [])], sourceContext()),
    ...(known ? [] : adventureSectorRows(sector)),
  ];
  const entries = rows.filter((row) => LEGACY_ENTRY_FAMILIES.has(row.family)).map(rowToEntry);
  const enemyIds = [...new Set(rows.filter((row) => row.family === 'enemy-hull').map((row) => row.id))].sort();
  return Object.freeze({
    schema: CONTENT_MANIFEST_SCHEMA,
    mode: 'adventure',
    sectorId: (sector && sector.id) || null,
    enemyIds: Object.freeze(enemyIds),
    entries: Object.freeze(sortEntries(entries)),
  });
}

/** The opening Adventure sector's manifest (the sector a new game starts in). */
export function adventureOpeningManifest(startingSectorId = 'sector_helios_prime') {
  const sector = SECTOR_BY_ID.get(startingSectorId) || null;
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
let payloadIds = null;

/** Every id any manifest names: the whole Swarm run plus every Adventure sector's rules. */
function allManifestIds() {
  if (allIdsCache) return allIdsCache;
  const ids = new Set();
  for (const entry of swarmContentManifest().entries) ids.add(entry.id);
  for (const sector of SECTORS) for (const entry of adventureSectorManifest(sector).entries) ids.add(entry.id);
  allIdsCache = ids;
  return ids;
}

// dropId: a Swarm drop's kind is the generic 'swarm_drop'; its manifest id is the drop it carries.
const BODY_ID_FIELDS = ['lootTableId', 'enemyId', 'defId', 'dropId', 'kind', 'typeId', 'payloadType'];

/** True when a live body's archetype identity is named by some manifest. */
export function manifestCoversBody(entity) {
  const data = entity && entity.data;
  if (!data) return true;
  // The cooked Swarm cast also names supplies, chips and floor shops. The
  // legacy pickup list only contains reward drops (see swarmExtras in the cook).
  if (entity.type === 'pickup' && SWARM_EXTRA_PICKUP_KINDS.includes(data.kind)) {
    if (data.kind !== SWARM_FLOOR_PAD_KIND) return true;
    const body = swarmPadBody(data.swarmFloorPad?.kind);
    return !!body && body.file === data.packagedPropFile
      && (data.packagedPropSlot ?? body.slot) === body.slot;
  }
  const payload = entity.type === 'payload' && (combatPayloadVisualId(data) || cargoPayloadVisualId(data)
    || (data.kind === 'payload' && isSurvivorPodEntity(entity) && data.payloadType));
  if (payload) {
    payloadIds ??= new Set(['swarm.payloads', 'shared.lifeboat', 'adventure.cargo'].flatMap(kind =>
      manifestSourceRows(kind, sourceContext()).map(row => row.id)));
    return payloadIds.has(payload);
  }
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
 * Strict manifest (C2): an unmanifested family is an error, not a warning, so a missing family
 * fails the test run that found it instead of being paced into a fight. On by default under
 * `node --test` (its runner sets NODE_TEST_CONTEXT in every test process); the browser and the
 * plain node tools keep the dev warn-once line. setManifestStrict overrides either way.
 */
function strictByDefault() {
  try {
    return typeof process !== 'undefined' && !!process.env && typeof process.env.NODE_TEST_CONTEXT === 'string'
      && process.env.NODE_TEST_CONTEXT !== '';
  } catch (_) {
    return false;
  }
}
let strictManifest = strictByDefault();
export function setManifestStrict(on) {
  strictManifest = on === true;
  return strictManifest;
}
export function manifestStrict() {
  return strictManifest;
}

/**
 * Whether the lean pass path is on, for the miss ledger (legacy records nothing). This file stays
 * pure data with no renderer imports, so the render side installs the probe (precompile.js wires
 * leanDrawProof.leanPassesEnabled at module load). With no probe installed: legacy.
 */
let leanProbe = null;
export function setManifestLeanProbe(probe) {
  leanProbe = typeof probe === 'function' ? probe : null;
}
function leanRecording() {
  if (!leanProbe) return false;
  try { return leanProbe() === true; } catch (_) { return false; }
}

/**
 * Dev-only: a body of a family the manifest never named is about to compile in flight. One loud
 * line per key so a gap is found by a test run, not by a player. Production builds stay silent.
 * Under the strict switch it throws instead (every time, not once). Under lean every call latches
 * a miss on the load-proof ledger, so the lean residency service knows it has work; legacy
 * records nothing. Returns true when the key is a gap.
 */
export function noteUnmanifestedFamily(key, entity, warn = console.warn) {
  if (key == null || manifestCoversBody(entity)) return false;
  if (leanRecording()) defaultLedger.noteMiss(key, 'unmanifested');
  if (strictManifest) {
    throw new Error(`[contentManifest] body family "${key}" is not in the content manifest (strict)`);
  }
  if (warnedUnmanifested.has(key)) return true;
  warnedUnmanifested.add(key);
  if (developmentBuild() && typeof warn === 'function') {
    warn(`[contentManifest] body family "${key}" is not in the content manifest; it will compile in flight`);
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// LEAN PASSES C2: the load proof ledger.
//
// The manifest says what a run can draw; the ledger says which of those families were actually
// compiled (and their buffers made resident) behind the loading shell, for which pass variants,
// on which GPU context. In lean flight a body whose family is proven owes no admission work: no
// compile slice, no residency poll. A body whose family is not proven (an unmanifested family,
// or a family whose load warm failed) is a MISS: it keeps today's guarded path for that one
// admission and is recorded for this frame, which is the only thing that wakes the lean residency
// service. Pure data like the rest of this file: no Three.js, no DOM, no clocks.
// ---------------------------------------------------------------------------------------------

/** Pass variants a load proof can cover (three keys a program on the target's colour space). */
export const MANIFEST_PASS_SCREEN = 'screen';
export const MANIFEST_PASS_OFFSCREEN = 'offscreen';
export const MANIFEST_PASSES = Object.freeze([MANIFEST_PASS_SCREEN, MANIFEST_PASS_OFFSCREEN]);

/**
 * Who proves each family the in-flight decision reads (BODY_FAMILY_ROUTES below), at load. The
 * PRIMARY feeder; any owner may also call noteProven. A routed family with no feeder would read
 * "unproven" forever and send every body of it down the miss path.
 *   renderer.body-family-warm   renderer.js _noteBodyFamilyWarmed: every exemplar whose production
 *                               admission (decode, compose, program link on the live post route,
 *                               upload) settled with a claimed outcome. Fed by the Swarm launch
 *                               roster warm (swarmRosterShipExemplarSpecs over swarmRunEnemyIds,
 *                               plus the player hull exemplar), the flight-stock reserve (Swarm
 *                               rounds and the Adventure deferred reserve: traffic and sector
 *                               hulls). The proof is recorded for the pass variant that route
 *                               draws (manifestProofIdsForWarmedBody names the entry). precompile.js
 *                               feedManifestProofFromPrecompile adds per-hull proofs too whenever
 *                               precompilePipelines links the screen and off-screen variants.
 * Only routed families are listed: a proof for a family flight never reads would vouch for
 * nothing (MANIFEST_OWN_LANE_FAMILIES below).
 */
export const MANIFEST_BODY_FAMILY_FEEDER = 'renderer.body-family-warm';
export const MANIFEST_FAMILY_FEEDERS = Object.freeze({
  'enemy-hull': MANIFEST_BODY_FAMILY_FEEDER,
  'traffic-hull': MANIFEST_BODY_FAMILY_FEEDER,
  'player-hull': MANIFEST_BODY_FAMILY_FEEDER,
});

/**
 * Families a manifest names that the in-flight decision never reads: each has its own admission
 * lane, or no per-id completion point a load proof could be fed from. Projectiles are pooled (the
 * manifest names only hostile weapons, so a per-weapon route would make every player shot a miss);
 * rocks draw through the rock instance pool; wrecks through the hulk/wreck cook; debris bodies,
 * arena props and the set through the arena set; Swarm drops (pickup) are cooked together in the
 * launch warm's spawnable batch, which reports no per-drop outcome. Their bodies read 'no-family'
 * and keep today's path (the per-subject linked-program check still spares a drop whose programs
 * are already linked its compile); the proof receipt lists them apart, never proven or missing.
 */
export const MANIFEST_OWN_LANE_FAMILIES = Object.freeze([
  'weapon-projectile', 'debris-rock', 'enemy-wreck', 'wreck-class', 'debris-body', 'arena-prop', 'arena-set',
  'title-plate', 'title-prefetch', 'pickup', 'payload', 'brood-body', 'sector-place', 'sector-field', 'sector-ambient', 'traffic-role', 'dock-preview',
]);

/** Families a feeder proves, inverted from the table above. */
export function manifestFamiliesForFeeder(feeder) {
  const out = [];
  for (const family of Object.keys(MANIFEST_FAMILY_FEEDERS)) {
    if (MANIFEST_FAMILY_FEEDERS[family] === feeder) out.push(family);
  }
  return out;
}

const OWN_LANE = new Set(MANIFEST_OWN_LANE_FAMILIES);

/**
 * Families of a manifest that neither a feeder proves nor an own lane owns: a family nobody
 * accounted for (a new manifest family must be routed and fed, or named as an own lane).
 */
export function manifestFamiliesWithoutFeeder(manifest) {
  const missing = new Set();
  for (const entry of (manifest && manifest.entries) || []) {
    if (!MANIFEST_FAMILY_FEEDERS[entry.family] && !OWN_LANE.has(entry.family)) missing.add(entry.family);
  }
  return [...missing].sort();
}

/** The ledger's identity for an entry: family and id (hull keys also carry ship/shape). */
export function manifestEntryId(family, id) {
  return `${family}|${id}`;
}

/**
 * Which manifest families a live body of this type can belong to, and which of its data fields
 * name the id. Ordered: the first field that resolves to a manifest entry wins.
 */
const BODY_FAMILY_ROUTES = Object.freeze({
  ship: Object.freeze([
    ['lootTableId', 'enemy-hull'], ['enemyId', 'enemy-hull'],
    ['defId', 'player-hull'], ['defId', 'traffic-hull'],
  ]),
  drone: Object.freeze([['lootTableId', 'enemy-hull'], ['enemyId', 'enemy-hull']]),
  // Every other manifest family is an own-lane family (MANIFEST_OWN_LANE_FAMILIES): its bodies
  // read 'no-family' and keep today's path until that lane reports per id.
});

/** The families the in-flight decision can read (each must name a feeder), sorted. */
export function manifestRoutedFamilies() {
  const families = new Set();
  for (const routes of Object.values(BODY_FAMILY_ROUTES)) for (const [, family] of routes) families.add(family);
  return [...families].sort();
}

/**
 * The manifest entry ids (manifestEntryId) a live body would be drawn as, or [] when its type has
 * no manifest family (a lean decision then leaves the body on today's path).
 */
export function manifestEntryIdsForBody(entity) {
  const routes = entity && BODY_FAMILY_ROUTES[entity.type];
  const data = entity && entity.data;
  if (!routes || !data) return [];
  const out = [];
  for (const [field, family] of routes) {
    const value = data[field];
    if (typeof value !== 'string' || value === '') continue;
    out.push(manifestEntryId(family, value));
  }
  return out;
}

/**
 * The single manifest entry a WARMED exemplar proves, as [family, id] pairs (0 or 1). Narrower
 * than manifestEntryIdsForBody on purpose: an enemy exemplar proves its own enemy hull only (never
 * the traffic hull that shares its ship id: the silhouette makes a different program family), the
 * player exemplar (spec.isPlayer) its player hull, any other ship its traffic hull.
 */
export function manifestProofIdsForWarmedBody(spec) {
  const data = spec && spec.data;
  if (!data || (spec.type !== 'ship' && spec.type !== 'drone')) return [];
  const enemy = typeof data.lootTableId === 'string' && data.lootTableId ? data.lootTableId
    : typeof data.enemyId === 'string' && data.enemyId ? data.enemyId : null;
  if (enemy) return [['enemy-hull', enemy]];
  if (spec.type !== 'ship' || typeof data.defId !== 'string' || data.defId === '') return [];
  return [[spec.isPlayer === true || data.isPlayer === true ? 'player-hull' : 'traffic-hull', data.defId]];
}

/**
 * One ledger per GPU context. `context` is any token the caller changes when the programs and
 * buffers it proved are gone (the residency context generation). A write under a new token
 * starts over (the old proofs died with their context); a read under a token other than the
 * ledger's own reads unproven. Feeders may report before the run's manifest is known (title-dwell
 * precompile): proofs are kept by entry id, and `begin` only names which manifest is being proven.
 * Misses LATCH: `noteMiss` raises a pending count on every call (the warn-once dedupe must not hide
 * a repeat miss), and only the residency service clears it, by consuming it when it runs. A
 * per-frame flag would not work: the miss is raised inside the mesh-build drain, which runs inside
 * the very service it has to wake, so a frame-start clear would erase it before anyone read it.
 */
export function createManifestProofLedger() {
  let manifest = null;
  let manifestIds = new Set();
  let context = null;
  /** entry id -> Set of proven pass variants. */
  const proven = new Map();
  /** feeder -> { ok, reason } for every feeder that reported under this context. */
  const feeders = new Map();
  let pendingMisses = 0;
  const missCounts = new Map();
  let totalMisses = 0;

  const clearProofs = () => {
    proven.clear();
    feeders.clear();
  };
  /** A writer under a different token starts a new context. */
  const adopt = (contextToken) => {
    if (contextToken === context) return;
    clearProofs();
    context = contextToken;
  };
  const addPasses = (set, passes) => {
    const list = Array.isArray(passes) && passes.length ? passes : MANIFEST_PASSES;
    for (const pass of list) set.add(pass);
  };

  const ledger = {
    /** Name the manifest being proven for this run under `context`. Keeps same-context proofs. */
    begin(nextManifest, { context: contextToken = context } = {}) {
      adopt(contextToken);
      manifest = nextManifest || null;
      manifestIds = new Set();
      for (const entry of (manifest && manifest.entries) || []) manifestIds.add(manifestEntryId(entry.family, entry.id));
      return ledger;
    },
    /** Forget every proof (context loss, renderer swap, precompile invalidation). */
    invalidate() {
      clearProofs();
      context = null;
      return ledger;
    },
    /** The token the current proofs were made under. */
    context() { return context; },
    manifest() { return manifest; },
    /** True when the current run's manifest names this entry. */
    names(entryId) { return manifestIds.has(entryId); },
    /** Record one entry proven for the given pass variants (default: both). */
    noteProven(family, id, passes = MANIFEST_PASSES, contextToken = context) {
      if (family == null || id == null) return false;
      adopt(contextToken);
      const key = manifestEntryId(family, id);
      let set = proven.get(key);
      if (!set) { set = new Set(); proven.set(key, set); }
      addPasses(set, passes);
      return true;
    },
    /**
     * A feeder finished. `ok` false (a failed or superseded warm) proves nothing new; the
     * families it owns stay as they were and their unproven bodies take the miss path.
     */
    noteFeeder(feeder, { ok = true, reason = null, context: contextToken = context } = {}) {
      adopt(contextToken);
      feeders.set(feeder, { ok: ok === true, reason: reason || null });
      return ledger;
    },
    /** Proven for `pass` (or any pass when omitted) under `context` (default: the ledger's). */
    isProven(entryId, { pass = null, context: contextToken = context } = {}) {
      if (contextToken !== context || context === null) return false;
      const set = proven.get(entryId);
      if (!set || set.size === 0) return false;
      return pass == null || set.has(pass);
    },
    /** A body needed admission work in flight. Raises the latch, every call. */
    noteMiss(key, reason = 'unproven') {
      pendingMisses += 1;
      totalMisses += 1;
      const row = `${reason}:${key}`;
      missCounts.set(row, (missCounts.get(row) || 0) + 1);
      return totalMisses;
    },
    /** True while a miss is latched and the residency service has not consumed it yet. */
    missPending() { return pendingMisses > 0; },
    /** The residency service ran for the latched misses: clear the latch, return how many. */
    consumeMisses() {
      const count = pendingMisses;
      pendingMisses = 0;
      return count;
    },
    /**
     * The proof receipt a loading gate or a census reads. Counts only the entries the in-flight
     * decision reads (fed families); own-lane entries are listed apart, never proven or missing.
     * `pass` (optional) asks for one variant: the flight world reads MANIFEST_PASS_OFFSCREEN.
     */
    receipt({ pass = null } = {}) {
      const all = (manifest && manifest.entries) || [];
      const missing = [];
      const ownLane = new Set();
      let routed = 0;
      let provenCount = 0;
      for (const entry of all) {
        if (!MANIFEST_FAMILY_FEEDERS[entry.family]) {
          ownLane.add(entry.family);
          continue;
        }
        routed += 1;
        const id = manifestEntryId(entry.family, entry.id);
        if (ledger.isProven(id, { pass })) provenCount += 1;
        else missing.push(id);
      }
      return {
        mode: manifest ? manifest.mode : null,
        context,
        entries: routed,
        proven: provenCount,
        missing,
        complete: routed > 0 && missing.length === 0,
        ownLaneFamilies: [...ownLane].sort(),
        feeders: Object.fromEntries(feeders),
        misses: totalMisses,
        missRows: Object.fromEntries(missCounts),
      };
    },
  };
  return ledger;
}

const defaultLedger = createManifestProofLedger();

/** The realm's ledger (one game renderer per realm). */
export function manifestProofLedger() {
  return defaultLedger;
}

export { SWARM_WAVE_MAX };

// ---------------------------------------------------------------------------------------------
// THE LEVEL API: tiers, levels, preset need sets and the stable manifest id.
// ---------------------------------------------------------------------------------------------

/**
 * What each quality preset must hold resident. Presets change picture settings, never what a level
 * can contain (lead ruling): every `dropFamilies` is empty and `lodCap` is null, so all four need
 * the same rows. The day a preset drops a family, the closure test runs per preset and shows what
 * it breaks. `byteBudgetMB` is the GPU budget the level's resident bytes must fit; the phone's 180
 * is the design number (I18), the desktop ceilings are provisional headroom.
 */
export const PRESET_NEED_SETS = Object.freeze({
  low: Object.freeze({ id: 'low', byteBudgetMB: 512, passes: MANIFEST_PASSES, dropFamilies: Object.freeze([]), lodCap: null }),
  medium: Object.freeze({ id: 'medium', byteBudgetMB: 512, passes: MANIFEST_PASSES, dropFamilies: Object.freeze([]), lodCap: null }),
  high: Object.freeze({ id: 'high', byteBudgetMB: 512, passes: MANIFEST_PASSES, dropFamilies: Object.freeze([]), lodCap: null }),
  phone: Object.freeze({ id: 'phone', byteBudgetMB: 180, passes: MANIFEST_PASSES, dropFamilies: Object.freeze([]), lodCap: null }),
});

/** Every quality preset id (adaptiveQuality QUALITY_PRESETS) mapped to its need set. */
const NEED_SET_ID_BY_PRESET = Object.freeze({
  low: 'low', medium: 'medium', high: 'high', phone: 'phone', igpu60: 'medium', integrated: 'low',
});

export function needSetIdForPreset(presetId) {
  return NEED_SET_ID_BY_PRESET[presetId] || 'medium';
}

export function needSetFor(presetId) {
  return PRESET_NEED_SETS[needSetIdForPreset(presetId)];
}

/** The mode a level id belongs to: 'swarm', 'adventure' or 'title'. */
export function levelMode(levelId) {
  const id = String(levelId || '');
  if (id.startsWith('mode:swarm') || id.startsWith('swarm:')) return 'swarm';
  if (id.startsWith('mode:adventure') || id.startsWith('sector:') || id.startsWith('adventure:')) return 'adventure';
  return 'title';
}

/** Every row of every registered source for this context, in source-kind order. */
// Sources freeze at their first read. Index one launch context at a time so
// every tier and boss pack can read its own level without flattening all
// sectors again. A different ship or wave ceiling gets its own source rows.
let indexedCast;
function sourceIndex(ctx) {
  if (indexedCast && indexedCast.maxWave === ctx.maxWave && indexedCast.playerShipId === ctx.playerShipId) return indexedCast;
  const levels = new Map();
  const all = [];
  for (const kind of manifestSourceKinds()) {
    for (const row of manifestSourceRows(kind, ctx)) {
      let rows = levels.get(row.level);
      if (!rows) levels.set(row.level, rows = []);
      rows.push(row);
      all.push(row);
    }
  }
  return indexedCast = { ...ctx, levels, all };
}

/** Every level id the registered sources name, sorted. */
export function manifestLevelIds({ maxWave = SWARM_MANIFEST_DEFAULT_MAX_WAVE } = {}) {
  const ids = new Set();
  for (const level of sourceIndex(sourceContext({ maxWave })).levels.keys()) if (level) ids.add(level);
  return [...ids].sort();
}

/**
 * The rows of one tier, optionally narrowed to one mode or one level.
 */
export function manifestTierRows(tier, { mode = null, levelId = null, maxWave = SWARM_MANIFEST_DEFAULT_MAX_WAVE, playerShipId = null } = {}) {
  const index = sourceIndex(sourceContext({ maxWave, playerShipId }));
  const candidates = levelId == null ? index.all : index.levels.get(levelId) || [];
  const rows = candidates.filter((row) => row.tier === tier
    && (mode == null || levelMode(row.level) === mode));
  return Object.freeze(sortEntries(rows));
}

function fnv1a32(text) {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

/**
 * A stable name for one level's content: `<mode>:<levelId>@<hash8>`, the hash an FNV-1a over the
 * sorted row keys and files. Same rows, same id, in any process; one row more or less changes it.
 * (Not the freight cargo `manifestId` of economy/freightCausality.)
 */
export function contentManifestId(level) {
  const keys = (level.rows || []).map((row) => row.key).sort();
  const files = [...(level.files || [])].sort();
  const hash = fnv1a32(`${keys.join('\n')}\u0000${files.join('\n')}`).toString(16).padStart(8, '0');
  return `${level.mode}:${level.levelId}@${hash}`;
}

/**
 * One tier of one level, filtered by the preset's need set. `files` is the sorted, unique list of
 * GLB refs those rows need resident; `manifestId` is its stable name (load(manifestId) and
 * prefetch(manifestId) are keyed on it).
 */
export function levelManifest({
  tier, mode = null, levelId = null, presetId = 'medium',
  maxWave = SWARM_MANIFEST_DEFAULT_MAX_WAVE, playerShipId = null,
} = {}) {
  const needSet = needSetFor(presetId);
  const resolvedLevel = levelId || (tier === 'title' ? LEVEL_TITLE_SHELL : null);
  const resolvedMode = mode || levelMode(resolvedLevel);
  const drop = new Set(needSet.dropFamilies);
  const rows = manifestTierRows(tier, { mode: resolvedMode, levelId: resolvedLevel, maxWave, playerShipId })
    .filter((row) => !drop.has(row.family));
  const files = [...new Set(rows.flatMap((row) => row.files))].sort();
  const out = {
    tier, mode: resolvedMode, levelId: resolvedLevel, presetId, needSetId: needSet.id,
    rows: Object.freeze(rows), files: Object.freeze(files), manifestId: '',
  };
  out.manifestId = contentManifestId(out);
  return Object.freeze(out);
}

/**
 * Every level that loads together for one place: the mode, then the sector or arena, then the
 * encounter packs authored for it. This is the stack a level load must have resident.
 */
export function levelStackFor({ mode, sectorId = null, arenaId = null, bossIds = null, presetId = 'medium', maxWave = SWARM_MANIFEST_DEFAULT_MAX_WAVE, playerShipId = null } = {}) {
  const common = { presetId, maxWave, playerShipId };
  if (mode === 'swarm') {
    const stack = [levelManifest({ ...common, tier: 'mode', mode, levelId: LEVEL_MODE_SWARM })];
    const arenas = arenaId ? [arenaId] : COMBAT_LAB_ARENAS.map((arena) => arena.id);
    for (const id of arenas) stack.push(levelManifest({ ...common, tier: 'sector', mode, levelId: swarmArenaLevelId(id) }));
    for (const boss of bossIds || SWARM_BOSS_ROTATION.map((row) => row.id)) {
      stack.push(levelManifest({ ...common, tier: 'pack', mode, levelId: swarmPackLevelId(boss) }));
    }
    return Object.freeze(stack);
  }
  const stack = [levelManifest({ ...common, tier: 'mode', mode: 'adventure', levelId: LEVEL_MODE_ADVENTURE })];
  if (sectorId) {
    stack.push(levelManifest({ ...common, tier: 'sector', mode: 'adventure', levelId: sectorLevelId(sectorId) }));
    for (const pack of ADVENTURE_PACKS) {
      if (pack.sectorId === sectorId) {
        stack.push(levelManifest({ ...common, tier: 'pack', mode: 'adventure', levelId: adventurePackLevelId(pack.shapeId) }));
      }
    }
  }
  return Object.freeze(stack);
}

// Offscreen HDR and direct screen programs have independent warmup evidence.
export function leanFlightAdmission(entity, {
  lean = false, ledger = manifestProofLedger(), pass = MANIFEST_PASS_OFFSCREEN, context,
} = {}) {
  if (lean !== true) return { owed: true, reason: 'legacy' };
  const ids = manifestEntryIdsForBody(entity);
  if (ids.length === 0) return { owed: true, reason: 'no-family' };
  // The most specific named entry decides (an enemy's own hull, never a traffic hull that happens
  // to share its ship id: the silhouette makes a different program family).
  let named = null;
  for (const id of ids) {
    if (ledger.names(id)) { named = id; break; }
  }
  if (named !== null && ledger.isProven(named, context === undefined ? { pass } : { pass, context })) {
    return { owed: false, reason: 'proven', entryId: named };
  }
  if (named === null) {
    // Not in THIS run's manifest. The same coverage noteUnmanifestedFamily uses decides whether it
    // is a true gap (no manifest anywhere names it) or a family another mode names that this run
    // never proved.
    if (!manifestCoversBody(entity)) {
      if (manifestStrict()) {
        throw new Error(`[contentManifest] body family "${ids[0]}" is not in the content manifest (strict)`);
      }
      ledger.noteMiss(ids[0], 'unmanifested');
      return { owed: true, reason: 'unmanifested', entryId: ids[0] };
    }
    ledger.noteMiss(ids[0], 'unproven');
    return { owed: true, reason: 'unproven', entryId: ids[0] };
  }
  ledger.noteMiss(named, 'unproven');
  return { owed: true, reason: 'unproven', entryId: named };
}
