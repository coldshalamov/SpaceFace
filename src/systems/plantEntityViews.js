import { entityIndexVersion } from '../world/livingWorldViews.js';
import { entityIndexReady } from '../core/entityIndexRead.js';

const EMPTY = Object.freeze([]);
const mapOrderByState = new WeakMap();

// The two bounded plant cursors use Map insertion order. The core entityList
// swap-pops on removal, so using that array would change who gets a cue first.
export function plantMapOrder(state) {
  const entities = state?.entities;
  if (!entities) return EMPTY;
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

function isStation(entity, stationId) {
  return entity && entity.alive !== false && entity.type === 'station'
    && (entity.data?.stationId || entity.id) === stationId;
}

export function plantStationById(state, stationId) {
  const index = state?.entityIndex;
  if (entityIndexReady(state)) {
    const indexed = index.byStationId?.get?.(stationId);
    if (isStation(indexed, stationId)) return indexed;
  }
  // A dead first row can coexist with a second live row until the sweep.
  return plantStations(state).find(entity => isStation(entity, stationId)) || null;
}

/**
 * Every live station body: the live entity index/list in game, or the legacy `state.stations`
 * array that older fixtures supplied. Never returns a sector-local or authored row.
 */
export function plantStations(state) {
  const index = state?.entityIndex;
  if (entityIndexReady(state) && Array.isArray(index.stations)) return index.stations;
  // During a sector change the previous station lane can still exist until the rebuild.
  if (Array.isArray(state?.stations)) return state.stations;
  const out = [];
  for (const entity of state?.entityList || state?.entities?.values?.() || EMPTY) {
    if (entity && entity.alive !== false && entity.type === 'station') out.push(entity);
  }
  return out;
}
