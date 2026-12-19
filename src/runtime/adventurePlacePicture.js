import { isLatchActor } from '../data/latchNineIdentity.js';
import { TALLY_THREE } from '../data/tallyThree.js';
import { adventureReactivePlaceKeyForEntity } from './adventureReactivePlaceReserve.js';
import { adventureSpectrumRecipeForEntity } from './adventureSpectrumRecipes.js';

export const ADVENTURE_PLACE_PICTURE_LIMIT = 1024;
const SOURCE_SCAN_LIMIT = 16384;

// Match the input to the ordinary place builder. The renderer still resolves
// the published file against its own registry and must admit that exact file.
const PLACE_DATA_FIELDS = [
  'activityObjectSlotId', 'archetypeGlb', 'assetId', 'authoredAssetId', 'berthId', 'claimOwned',
  'claimSpecId', 'closedRefineryProp', 'defId', 'everydaySpaceKit', 'hidden', 'homeSectorId',
  'lanternWardId', 'lanternWardRole', 'lanternWardWhiteSide',
  'landmark', 'landmarkGlb', 'name', 'paletteClass', 'placeId', 'placeRadius', 'placeScale',
  'placeTargetRadius', 'poi', 'poiId', 'role', 'scale', 'sectorId', 'storyPropKind',
  'siteStage', 'visualRadius', 'worldDressing', 'worldObjectId', 'worldOneOff', 'worldRecordId', 'worldSiteId', 'wreckAftermath',
  'rescue', 'onboardingTraining', '_liveColdStartActivated', 'scenarioActorId', 'assetRef',
];
const APPEARANCE_FIELDS = ['hullColor', 'accentColor', 'finish', 'wear', 'decalId', 'variantId', 'version'];

const positiveId = value => Number.isSafeInteger(value) && value > 0;
const unavailable = reason => Object.freeze({ status: 'unavailable', reason });

function ownSector(row) {
  return row.homeSectorId || row.data?.homeSectorId || row.data?.sectorId || null;
}

function ownsPlaceVisual(row) {
  const data = row?.data;
  if (!data || row.alive === false || (row.type !== 'fx' && row.type !== 'prop')) return false;
  return data.storyPropKind === 'runaway_kiln' || data.storyPropKind === 'eighth_bell'
    || isLatchActor(row)
    || (data.worldRecordId === TALLY_THREE.assessorId && data.role === 'claim_assessor')
    || (row.type === 'prop' && data.closedRefineryProp === true)
    || (row.type === 'fx' && (typeof data.placeId === 'string' || typeof data.landmarkGlb === 'string'));
}

function copyVisualFields(source, keys) {
  const result = {};
  for (const key of keys) {
    const value = source[key];
    if (value === undefined) continue;
    if (value !== null && typeof value !== 'boolean'
      && !Number.isFinite(value) && !(typeof value === 'string' && value.length <= 256)) return null;
    result[key] = value;
  }
  return result;
}

function copySitePresentation(recipe) {
  if (recipe.schemaVersion !== 1 || !Array.isArray(recipe.fixtures) || recipe.fixtures.length > 12
    || !Array.isArray(recipe.animations) || recipe.animations.length > 12) return null;
  // The native site manifest already validates socket, geometry and animation data.
  // Copy its bounded projection so later gameplay statuses cannot mutate a published revision.
  try {
    const encoded = JSON.stringify(recipe);
    return encoded && encoded.length <= 16_384 ? JSON.parse(encoded) : null;
  } catch {
    return null;
  }
}

function placeSpec(row, source) {
  const data = copyVisualFields(row.data, PLACE_DATA_FIELDS);
  if (!data || !positiveId(row.id)
    || !Number.isFinite(row.pos?.x) || !Number.isFinite(row.pos?.z)
    || !Number.isFinite(row.rot ?? 0) || !(Number.isFinite(row.radius) && row.radius > 0)
    || (source === 'entity' && !positiveId(row.occupantGeneration))) return null;
  if (row.data.appearance != null) {
    const appearance = copyVisualFields(row.data.appearance, APPEARANCE_FIELDS);
    if (!appearance) return null;
    data.appearance = Object.freeze(appearance);
  }
  if (row.data.worldSitePresentation != null) {
    const presentation = copySitePresentation(row.data.worldSitePresentation);
    if (!presentation) return null;
    data.worldSitePresentation = presentation;
  }
  if (row.data.ai?.liveColdStartSafe === true) data.ai = Object.freeze({ liveColdStartSafe: true });
  const reactivePlaceKey = source === 'entity' && adventureReactivePlaceKeyForEntity(row);
  if (reactivePlaceKey) data.reactivePlaceKey = reactivePlaceKey;
  const flags = {};
  if (row.flags?.forceRender === true) flags.forceRender = true;
  if (row.flags?.neverCull === true) flags.neverCull = true;
  return Object.freeze({
    source,
    id: row.id,
    type: row.type,
    alive: true,
    pos: Object.freeze({ x: row.pos.x, z: row.pos.z }),
    rot: row.rot ?? 0,
    radius: row.radius,
    ...(source === 'dressing' ? { dressingResident: true, collides: row.collides === true }
      : (typeof row.collides === 'boolean' ? { collides: row.collides } : {})),
    ...(row.flags?.forceRender === true || row.flags?.neverCull === true ? { flags: Object.freeze(flags) } : {}),
    ...(typeof row.homeSectorId === 'string' && row.homeSectorId.length <= 128 ? { homeSectorId: row.homeSectorId } : {}),
    ...(source === 'entity' ? { occupantGeneration: row.occupantGeneration } : {}),
    ...(typeof row.factionId === 'string' && row.factionId.length <= 128 ? { factionId: row.factionId } : {}),
    ...(Number.isSafeInteger(row.team) ? { team: row.team } : {}),
    ...(Number.isFinite(row.placeTargetRadius) ? { placeTargetRadius: row.placeTargetRadius } : {}),
    data: Object.freeze(data),
  });
}

function collectRows(rows, sectorId, allowUnhomed = false) {
  const selected = [];
  let count = 0;
  for (const row of rows) {
    if (++count > SOURCE_SCAN_LIMIT) return { reason: 'Adventure place source overflow' };
    if (!ownsPlaceVisual(row) || row._noMesh === true) continue;
    const owner = ownSector(row);
    if (owner !== sectorId && !(allowUnhomed && owner === null)) continue;
    if (adventureSpectrumRecipeForEntity(row)) continue;
    if (row.physicsBody?.dynamic === true || row.data.warmFreighterHostMarkerId
      || row.data.role === 'latch_nine' || row.data.role === 'claim_assessor') {
      return { reason: `Adventure place ${row.id} requires a live presentation owner` };
    }
    if (selected.length === ADVENTURE_PLACE_PICTURE_LIMIT) return { reason: 'Adventure place picture overflow' };
    selected.push(row);
  }
  return { rows: selected };
}

function copyPlaces(rows, source) {
  const places = [];
  for (const row of rows) {
    if (row.alive === false) continue;
    const spec = placeSpec(row, source);
    if (!spec) return { reason: `Adventure place ${row.id} has invalid visual data` };
    places.push(spec);
  }
  return { places, key: JSON.stringify(places) };
}

/** Build an Adventure descriptor from the simulation's committed place owners. */
export function createAdventurePlacePictureCollector() {
  let dressingCache;
  let liveCache;
  let previous;
  let previousResult;
  const emptyBucket = Object.freeze([]);

  return function collect(state) {
    const world = state?.world;
    const sectorId = world?.currentSectorId;
    const enterSerial = world?.enterSerial;
    if (state?.run?.kind !== 'adventure' || typeof sectorId !== 'string' || !sectorId
      || !Number.isSafeInteger(enterSerial) || enterSerial < 0) return unavailable('No committed Adventure sector');
    const dressing = world.dressing;
    if (dressing && !Array.isArray(dressing.rows)) return unavailable('Adventure dressing table is unavailable');
    const index = state.entityIndex;
    const list = state.entityList;
    const listLength = Array.isArray(list) ? list.length : -1;
    // The bySectorId lane covers every eligible row only while the index still
    // describes this list. Mirror the published freshness test (entityIndexFresh
    // in entityQuery.js): a marked index whose source stamp lags the list — a
    // foreign push past _sourceLength — has never seen the late spawn, so the
    // walk must serve it instead of the lane silently narrowing eligibility.
    // Unmarked hand-built indexes have no source stamp; their lane stays the
    // only source they publish.
    const marked = index?.__spacefaceEntityIndexV1 === true;
    const sourceSynced = marked && listLength >= 0 && index._sourceList === list
      && index._sourceLength === listLength
      && index.byType instanceof Map && index.byTag instanceof Map && index._indexedIds instanceof Set;
    const liveIndex = index?.ready === true && index.bySectorId instanceof Map && (!marked || sourceSynced);
    const liveRows = liveIndex ? index.bySectorId.get(sectorId) ?? emptyBucket : list;
    const unhomed = liveIndex ? index.bySectorId.get(null) ?? emptyBucket : emptyBucket;
    if (!liveRows) return unavailable('Adventure live place source is unavailable');

    // Registered dressing writes tick the table version. Only refresh this source
    // when the table changes. Live membership has a per-sector indexed bucket;
    // keep the small matching cohort and read its mutable pose on every call.
    const dressingVersion = dressing?.version ?? 0;
    if (dressingCache?.table !== dressing || !dressingCache || dressingCache.sectorId !== sectorId
      || dressingCache.enterSerial !== enterSerial || dressingCache.version !== dressingVersion) {
      const picked = collectRows(dressing?.rows ?? emptyBucket, sectorId, true);
      dressingCache = {
        table: dressing, sectorId, enterSerial, version: dressingVersion,
        ...(picked.reason ? picked : copyPlaces(picked.rows, 'dressing')),
      };
    }
    const liveVersion = index?.classifiableVersion;
    const membershipVersion = index?.laneVersions?.sectorMemberships;
    if (!liveIndex || liveCache?.index !== index || liveCache?.rowsSource !== liveRows
      || liveCache?.unhomedSource !== unhomed || liveCache?.enterSerial !== enterSerial
      || liveCache?.version !== liveVersion || liveCache?.membershipVersion !== membershipVersion
      || liveCache?.sourceLength !== listLength) {
      const home = collectRows(liveRows, sectorId, !liveIndex);
      const other = collectRows(unhomed, sectorId, true);
      liveCache = {
        index, rowsSource: liveRows, unhomedSource: unhomed, enterSerial,
        version: liveVersion, membershipVersion, sourceLength: listLength,
        reason: home.reason ?? other.reason,
        rows: home.rows && other.rows ? home.rows.concat(other.rows) : [],
      };
    }

    const failure = dressingCache.reason ?? liveCache.reason;
    if (failure) return unavailable(failure);
    if (dressingCache.places.length + liveCache.rows.length > ADVENTURE_PLACE_PICTURE_LIMIT) {
      return unavailable('Adventure place picture overflow');
    }
    const live = copyPlaces(liveCache.rows, 'entity');
    if (live.reason) return unavailable(live.reason);
    if (previous?.sectorId === sectorId && previous.enterSerial === enterSerial
      && previous.dressingKey === dressingCache.key && previous.liveKey === live.key) return previousResult;
    const places = dressingCache.places.concat(live.places);
    const usedIds = new Set();
    for (const place of places) {
      if (usedIds.has(place.id)) return unavailable(`Adventure place ID ${place.id} has two owners`);
      usedIds.add(place.id);
    }
    previous = { sectorId, enterSerial, dressingKey: dressingCache.key, liveKey: live.key };
    previousResult = Object.freeze({ status: 'ready', places: Object.freeze(places) });
    return previousResult;
  };
}
