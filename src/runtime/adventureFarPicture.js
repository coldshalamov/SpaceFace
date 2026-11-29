import { FAR_ACTOR_SCHEMA } from '../world/farActorTable.js';
import { collectNearbyFarPresentationRows } from '../world/presentationSources.js';

const NATIVE_TYPES = new Set(['ship', 'drone', 'wreck']);
const EMPTY_ACTORS = Object.freeze({ status: 'ready', actors: Object.freeze([]) });
const ACTOR_FIELDS = [
  'hull', 'hullMax', 'shield', 'shieldMax', 'team', 'factionId', 'homeSectorId',
  'hullDefId', 'trafficRole', 'jobId', 'collides', 'lastExactT', 'angVel',
];
// These native keys select hull families, faction kits, palette, and wreck
// profiles. Keep the ledger's spelling, including the hullDefId alias and the
// original numeric ID used by the ordinary wreck factory to seed its variant.
const VISUAL_FIELDS = [
  'assetId', 'assetRef', 'authoredAssetId', 'authoredScanLabel', 'archetypeGlb',
  'callsign', 'ceresWorkfleetPlace', 'collisionTearOff', 'defId', 'durable',
  'enemyTypeId', 'factionId', 'fracturePiece', 'generalSalvor',
  'homeSectorId', 'hulkFactionId', 'hulkOfDefId', 'hullDefId', 'jobId', 'kind',
  'lastShiftSiteId', 'lootTableId', 'name', 'named', 'namedLaneContactId', 'orchardId',
  'parentType', 'persistenceOwner', 'placeId', 'placeScale', 'role', 'salvagePointId',
  'salvageSourceKey', 'salvorTargetKey', 'scanLabel', 'sectorId', 'shipDefId',
  'silhouette', 'sortPocketId', 'trafficLabel', 'trafficRole', 'typeId',
  'visualRadius', 'worldObjectId', 'worldRecordId', 'worldSiteComponentId',
  'worldSiteId', 'worldSiteStructural', 'wreckClass', 'wreckEcologyRole', 'wreckFieldId',
];
const APPEARANCE_FIELDS = ['hullColor', 'accentColor', 'finish', 'wear', 'decalId', 'variantId', 'version'];
const VISUAL_RECORD_FIELDS = [
  ['appearance', APPEARANCE_FIELDS],
  ['itinerary', ['kind', 'role']],
  ['fractureVisual', ['partId', 'label']],
  ['hulkVisual', VISUAL_FIELDS],
];
const INTENT_FIELDS = ['kind', 'startT', 'endT'];

function isVector(value) {
  return Number.isFinite(value?.x) && Number.isFinite(value?.z);
}

function copyVector(value) {
  return isVector(value)
    ? Object.freeze({ x: value.x, z: value.z })
    : null;
}

function sameVector(a, b) {
  return a?.x === b?.x && a?.z === b?.z;
}

function sameScalars(a, b, keys) {
  return keys.every(key => a?.[key] === b?.[key]);
}

function isRecord(value) {
  return value != null && typeof value === 'object' && !Array.isArray(value);
}

function sameActor(row, spec) {
  if (!spec || row.id !== spec.id || row.type !== spec.type || row.rot !== spec.rot
    || row.radius !== spec.radius || !sameVector(row.pos, spec.pos) || !sameVector(row.vel, spec.vel)
    || !sameScalars(row, spec, ACTOR_FIELDS) || !sameScalars(row.data, spec.data, VISUAL_FIELDS)) return false;
  for (const [key, fields] of VISUAL_RECORD_FIELDS) {
    const value = row.data?.[key];
    if (value == null && spec.data[key] == null) continue;
    if (!isRecord(value) || !spec.data[key] || !sameScalars(value, spec.data[key], fields)) return false;
  }
  const intent = row.intent;
  if (intent == null) return spec.intent == null;
  if (!isRecord(intent) || !spec.intent) return false;
  const from = intent.parameters?.from;
  const to = intent.parameters?.to;
  const priorParameters = spec.intent?.parameters;
  return sameScalars(intent, spec.intent, INTENT_FIELDS)
    && sameVector(isVector(from) ? from : null, priorParameters.from)
    && sameVector(isVector(to) ? to : null, priorParameters.to);
}

function copyScalars(source, keys) {
  const copy = {};
  for (const key of keys) {
    const value = source?.[key];
    if (value === undefined) continue;
    if (value !== null && typeof value !== 'string' && typeof value !== 'boolean'
      && !Number.isFinite(value)) return null;
    copy[key] = value;
  }
  return copy;
}

function visualData(source) {
  const data = copyScalars(source, VISUAL_FIELDS);
  if (!data) return null;
  for (const [key, fields] of VISUAL_RECORD_FIELDS) {
    if (source?.[key] == null) continue;
    if (!isRecord(source[key])) return null;
    const copy = copyScalars(source[key], fields);
    if (!copy) return null;
    data[key] = Object.freeze(copy);
  }
  return Object.freeze(data);
}

function unavailable(reason) {
  return Object.freeze({ status: 'unavailable', reason });
}

/** Publish the ordinary far candidates. The receiver owns mesh admission and
 * projected LOD. In the native renderer only non-ship-family LOD2 is a far
 * speck, so ledger residency by itself never selects speck geometry. */
export function createAdventureFarPictureCollector() {
  const rows = [];
  let previous = EMPTY_ACTORS;

  return function collect(state) {
    const sectorId = state?.world?.currentSectorId;
    if (state?.run?.kind !== 'adventure' || typeof sectorId !== 'string' || !sectorId) {
      return unavailable('No committed Adventure sector');
    }
    const player = state.entities?.get?.(state.playerId);
    if (!isVector(player?.pos)) {
      return unavailable('Adventure far picture requires a player pose');
    }
    const table = state.world.farActors;
    // A fresh world and an empty restored table both legitimately start null.
    if (table == null) return previous = EMPTY_ACTORS;
    if (table.schema !== FAR_ACTOR_SCHEMA || !Array.isArray(table.rows)
      || !(table.byId instanceof Map) || !(table.grid instanceof Map)
      || (table.rows.length > 0 && table.grid.size === 0)) {
      return unavailable('Adventure far ledger is unavailable');
    }
    if (!table.rows.length) return previous = EMPTY_ACTORS;
    if (!collectNearbyFarPresentationRows(state, rows)) {
      return unavailable('Adventure far presentation runway is unavailable');
    }
    if (rows.length === previous.actors.length
      && rows.every((row, index) => sameActor(row, previous.actors[index]))) return previous;
    const actors = [];
    for (const [index, row] of rows.entries()) {
      const cached = previous.actors[index];
      if (sameActor(row, cached)) {
        actors.push(cached);
        continue;
      }
      if (!NATIVE_TYPES.has(row.type)) {
        return unavailable(`Adventure far actor ${row.id} has unsupported type ${row.type}`);
      }
      const pos = copyVector(row.pos);
      const vel = copyVector(row.vel);
      const identity = copyScalars(row, ACTOR_FIELDS);
      const data = visualData(row.data);
      if (!identity || !data || !Number.isSafeInteger(row.id) || row.id <= 0
        || !pos || !vel || !Number.isFinite(row.rot) || !Number.isFinite(row.radius) || row.radius <= 0) {
        return unavailable(`Adventure far actor ${row.id} has invalid presentation data`);
      }
      let intent = null;
      if (row.intent != null) {
        const anchor = isRecord(row.intent) && copyScalars(row.intent, INTENT_FIELDS);
        if (!anchor) return unavailable(`Adventure far actor ${row.id} has invalid itinerary data`);
        intent = Object.freeze({
          ...anchor,
          parameters: Object.freeze({
            from: copyVector(row.intent.parameters?.from),
            to: copyVector(row.intent.parameters?.to),
          }),
        });
      }
      actors.push(Object.freeze({
        source: 'far',
        id: row.id,
        type: row.type,
        alive: true,
        farResident: true,
        pos,
        vel,
        rot: row.rot,
        radius: row.radius,
        ...identity,
        intent,
        data,
      }));
    }
    previous = actors.length ? Object.freeze({ status: 'ready', actors: Object.freeze(actors) }) : EMPTY_ACTORS;
    return previous;
  };
}
