import { entityIndexVersion } from '../world/livingWorldViews.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
import { entityIndexFresh, queryMapCandidates, queryTypes } from '../core/entityQuery.js';
import { queryStepRadius } from '../core/spatialQuery.js';

const EMPTY = Object.freeze([]);
const mapOrderByState = new WeakMap();

// Bounded plant cursors use Map insertion order. The core entityList
// swap-pops on removal, so using that array would change who gets a cue first.
export function plantMapOrder(state) {
  const entities = state?.entities;
  if (!entities) return state?.entityList || EMPTY;
  if (Array.isArray(entities)) return entities;
  if (typeof entities.values !== 'function') return EMPTY;
  const version = entityIndexVersion(state);
  if (version === null) {
    mapOrderByState.delete(state);
    return Array.from(entities.values());
  }
  const prior = mapOrderByState.get(state);
  if (prior?.entities === entities && prior.version === version && prior.list.length === entities.size) {
    return prior.list;
  }
  const list = Array.from(entities.values());
  mapOrderByState.set(state, { entities, version, list });
  return list;
}

// The order a caller's prior entity walk used: Map insertion order for loops over
// state.entities.values(), entityList order for list-only legacy fixtures.
export function plantWalkOrder(state) {
  const entities = state?.entities;
  if (entities && typeof entities.values === 'function') {
    if (typeof entities.size === 'number' && entities.size === 0
      && Array.isArray(state.entityList) && state.entityList.length) return 'list';
    return 'map';
  }
  return 'list';
}

// The live room roster in the exact source order the Map/list walks above use:
// Map values first (insertion order), then an Array entities roster, then the
// entityList fallback. Returns a live iterator/array for ONE caller scope —
// callers must consume it in that scope and never store it: a transferred room
// or a just-spawned body is seen by the next call, and a body removed before
// its visit is skipped by the live iterator exactly as a direct walk skipped it.
export function plantRoomBodies(state) {
  const ents = state?.entities;
  if (ents && typeof ents.values === 'function') return ents.values();
  if (Array.isArray(ents)) return ents;
  return Array.isArray(state?.entityList) ? state.entityList : EMPTY;
}

// An indexed game owns every body by id. Legacy stations-only inputs can
// lack the map entry, but a different occupant always invalidates the row.
export function plantOwnsBody(state, body) {
  if (!body || body.alive === false) return false;
  const current = state.entities?.get?.(body.id);
  return current === body || (current == null && !entityIndexMarked(state.entityIndex));
}

export function isPlantPort(state, entity) {
  return entity?.type === 'station' && !entity.data?.isGate && !entity.data?.isWormhole
    && plantOwnsBody(state, entity);
}

// The sector publishes the actor id. During materialization or in a standalone
// plant, search the relevant types in the original list order.
const POI_TYPES = Object.freeze(['fx', 'anomaly', 'derelict', 'beacon', 'wreck']);
export function plantPoiById(state, poiId, scratch) {
  if (!state || !poiId) return null;
  const rows = state.world?.activeSector?.pois;
  if (Array.isArray(rows)) {
    for (const row of rows) {
      if (row?.poiId !== poiId || row.id == null) continue;
      const body = state.entities?.get?.(row.id);
      if (body?.data?.poiId === poiId && plantOwnsBody(state, body)) return body;
    }
  }
  const list = entityIndexFresh(state) ? queryTypes(state, POI_TYPES, scratch, 'list')
    : state.entityList || EMPTY;
  let found = null;
  for (const body of list) {
    if (body?.data?.poiId === poiId && plantOwnsBody(state, body)) { found = body; break; }
  }
  scratch.length = 0;
  if (!found && list !== scratch && state.entities?.values) {
    for (const body of state.entities.values()) {
      if (body?.data?.poiId === poiId && plantOwnsBody(state, body)) return body;
    }
  }
  return found;
}

// A scene can outlive its props. Recycled ids no longer belong to it.
export function removePlantProp(plant, id, plId) {
  const body = plant.state?.entities?.get?.(id);
  if (body?.data?.plants?.[plId]) plant.helpers?.removeEntity?.(id);
}

function isStation(state, entity, stationId, portOnly) {
  return entity?.type === 'station' && (entity.data?.stationId || entity.id) === stationId
    && (portOnly ? isPlantPort(state, entity) : plantOwnsBody(state, entity));
}

export function plantStationById(state, stationId, portOnly = false) {
  const index = state?.entityIndex;
  if (entityIndexFresh(state)) {
    const indexed = index.byStationId?.get?.(stationId);
    if (isStation(state, indexed, stationId, portOnly)) return indexed;
  }
  // A dead first row can coexist with a second live row until the sweep.
  const stations = plantStations(state);
  for (const station of stations) {
    if (isStation(state, station, stationId, portOnly)) return station;
  }
  return null;
}

// A station's replacement can share its stationId, and a pooled body can
// even share its object. Retire the old encounter before placing its props.
export function syncPlantAnchor(plant, station, retire = plant._drop) {
  if (plant._anchor && (plant._anchor !== station || plant._anchorGeneration !== station?.occupantGeneration)) {
    retire.call(plant);
  }
  plant._anchor = station;
  plant._anchorGeneration = station?.occupantGeneration;
  return station;
}

// Challenges that accept arbitrary cargo need a local query, not a list of
// today's body types. A stale index or a Map-only fixture takes the same test.
const radiusCandidates = [];
export function plantBodiesInRadius(state, center, radius, out) {
  const rows = entityIndexFresh(state) ? queryStepRadius(state, center, radius + 1e-6, radiusCandidates) : null;
  queryMapCandidates(state, rows, body => body.pos &&
    Math.hypot(body.pos.x - center.x, body.pos.z - center.z) <= radius, out);
  radiusCandidates.length = 0;
  return out;
}

export function plantRoomSolid(state, kind, scratch) {
  const solids = queryTypes(state, 'station', scratch, 'map');
  for (const body of solids) {
    if (body.pos && body.data?.roomKind === kind && plantOwnsBody(state, body)) {
      solids.length = 0;
      return body;
    }
  }
  solids.length = 0;
  return null;
}

/**
 * Every live station body: the live entity index/list in game, or the legacy `state.stations`
 * array that older fixtures supplied. Never returns a sector-local or authored row.
 */
export function plantStations(state) {
  const index = state?.entityIndex;
  if (entityIndexFresh(state) && Array.isArray(index.stations)) return index.stations;
  if (!entityIndexMarked(index)) {
    if (Array.isArray(index?.stations) && index.stations.length) return index.stations;
    if (Array.isArray(state?.stations) && state.stations.length) return state.stations;
  }
  // Ignore a previous sector's buckets while the index is rebuilding.
  const out = [];
  const rows = state?.entityList?.length ? state.entityList : state?.entities?.values?.() || EMPTY;
  for (const entity of rows) {
    if (entity?.type === 'station' && plantOwnsBody(state, entity)) out.push(entity);
  }
  return out;
}
