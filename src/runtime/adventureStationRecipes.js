import { ensurePhysicsBodySpec } from '../core/physicsAuthority.js';
import { BORROWED_SUN, BORROWED_SUN_BERTHS, BORROWED_SUN_PHASES } from '../data/borrowedSun.js';
import { TETHYS_BLACK_MARKET_RUN } from '../data/tethysBlackMarket.js';
import { isModelTruthCensusLoaded, modelTruthProxyManifest } from '../data/modelTruth.js';
import { SECTORS } from '../data/sectors.js';
import { SECTOR_GLOBAL_ORIGINS, sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';
import { makeBorrowedSunStationSpawnSpec, makeCatalogStationSpawnSpec } from '../systems/catalogStationSpawnSpec.js';

export const FIRST_ADVENTURE_STATION_KEY = 1_150_000_000;
const STATION_KEY_PAIRS = 5_000_000;
const byKey = new Map();
const byStationId = new Map();
let catalogInitialized = false;

// Identity-based keys keep existing rows stable when stations are added or moved in the catalog.
function stationKey(stationId) {
  let hash = 2166136261;
  for (let index = 0; index < stationId.length; index++) {
    hash = Math.imul(hash ^ stationId.charCodeAt(index), 16777619);
  }
  return FIRST_ADVENTURE_STATION_KEY + 2 * ((hash >>> 0) % STATION_KEY_PAIRS);
}

function immutableCatalogCopy(value) {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return Object.freeze(value.map(immutableCatalogCopy));
  return Object.freeze(Object.fromEntries(Object.entries(value)
    .map(([key, member]) => [key, immutableCatalogCopy(member)])));
}

function matchesCatalogData(actual, expected, allowStationReadouts = false) {
  if (actual === expected) return true;
  if (!actual || !expected || typeof actual !== 'object' || typeof expected !== 'object'
      || Array.isArray(actual) !== Array.isArray(expected)
      || (Array.isArray(expected) && actual.length !== expected.length)) return false;
  for (const key of Object.keys(actual)) {
    if (allowStationReadouts && key === 'poiBehavior' && actual.poiBehavior?.sectorId === expected.sectorId) {
      const { familyId, zoneId } = actual.poiBehavior;
      if (familyId === 'lawful_station_yard'
          || (expected.stationId === 'station_ceres' && familyId === 'convoy_industrial_route'
            && zoneId === 'zone_ceres_refinery')) continue;
    }
    if (allowStationReadouts && key === 'borrowedSunVisit' && expected.stationId === BORROWED_SUN.stationId) {
      const visit = actual.borrowedSunVisit;
      if (Number.isSafeInteger(visit?.visitId) && visit.visitId > 0
          && Number.isSafeInteger(visit.phaseStartTick) && visit.phaseStartTick >= 0
          && BORROWED_SUN_PHASES.includes(visit.phase)
          && Object.keys(visit).length === 3) continue;
    }
    // Far Berth writes sim-time deadlines to real dockable stations; the chalk
    // prop and tug are separate lives. Neither deadline selects station art.
    if (allowStationReadouts && expected.stationId
        && (key === 'farPierUntil' || key === 'farPierChalkUntil')
        && Number.isFinite(actual[key]) && actual[key] >= 0) continue;
    if (allowStationReadouts && expected.stationId === 'station_ceres' && key === 'plantsPl245HushUntil'
        && (actual[key] === null || Number.isFinite(actual[key]))) continue;
    if (!Object.hasOwn(expected, key) && actual[key] !== undefined) return false;
  }
  for (const key of Object.keys(expected)) {
    if (!matchesCatalogData(actual[key], expected[key])) return false;
  }
  return true;
}

function registerStationRecipe(spec, key) {
  const { type, factionId, radius, data } = spec;
  // Native spawn upgrades the two legacy station proxies to measured skins.
  if (data.collisionProxy === 'station_ring_hub' || data.collisionProxy === 'helios_trade_hub') {
    data.collisionProxy = modelTruthProxyManifest(spec)?.id ?? data.collisionProxy;
  }
  if (byKey.has(key)) throw new Error(`Duplicate Adventure station recipe key for ${data.stationId}`);
  const recipe = Object.freeze({
    key, type, factionId: factionId ?? null, radius, isPlayer: false, team: 0,
    data: immutableCatalogCopy(data),
  });
  byKey.set(key, recipe);
  return { recipe, canonicalBody: ensurePhysicsBodySpec(spec) };
}

function initializeCatalog() {
  // The simulation and picture workers fetch the measured census after their imports run.
  if (catalogInitialized || !isModelTruthCensusLoaded()) return;
  for (const sector of SECTORS) {
    const sectorOrigin = SECTOR_GLOBAL_ORIGINS[sector.id];
    if (!sectorOrigin) continue;
    for (const station of sector.stations || []) {
      if (!station.id || !station.archetypeGlb
          || !Number.isFinite(station.pos?.x) || !Number.isFinite(station.pos?.z)) continue;
      const key = stationKey(station.id);
      const pos = sectorLocalToGlobalForSector(station.pos, sector.id);
      const variants = station.id === TETHYS_BLACK_MARKET_RUN.stationId ? [false, true] : [false];
      const stationRecipes = variants.map((privateDock) => {
        const spec = makeCatalogStationSpawnSpec(station, sector, pos, sectorOrigin, { privateDock });
        return registerStationRecipe(spec, key + Number(privateDock));
      });
      byStationId.set(station.id, stationRecipes);
    }
  }
  const carrierKey = stationKey(BORROWED_SUN.stationId);
  byStationId.set(BORROWED_SUN.stationId, BORROWED_SUN_BERTHS.map((berth, index) =>
    registerStationRecipe(makeBorrowedSunStationSpawnSpec(berth), carrierKey + index)));
  catalogInitialized = true;
}

export function adventureStationRecipe(key) {
  initializeCatalog();
  return byKey.get(key);
}

export function adventureStationRecipeForEntity(entity) {
  if (entity?.type !== 'station' || entity.alive === false || entity.isPlayer === true
      || entity.collides !== true || entity.ownerId != null) return undefined;
  const data = entity.data;
  if (!data?.stationId) return undefined;
  initializeCatalog();
  const variant = data.stationId === BORROWED_SUN.stationId
    ? BORROWED_SUN_BERTHS.findIndex((berth) => berth.sectorId === data.sectorId)
    : Number(data.dockDeny === 'private');
  const entry = byStationId.get(data.stationId)?.[variant];
  if (!entry) return undefined;
  const { recipe, canonicalBody } = entry;
  if (entity.radius !== recipe.radius || (entity.factionId ?? null) !== recipe.factionId
      || (entity.team ?? 0) !== recipe.team || (entity.homeSectorId ?? data.homeSectorId) !== recipe.data.homeSectorId
      || (entity.physicsBody != null && !matchesCatalogData(entity.physicsBody, canonicalBody))
      // The live station remains the source of its HUD readouts.
      || !matchesCatalogData(data, recipe.data, true)) return undefined;
  return recipe;
}
