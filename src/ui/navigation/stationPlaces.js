// Where a station is and which sector it belongs to, for every chart and trade reading.
// Positions are galaxy-wide whether or not the station's sector is loaded: a live body already
// carries one, and the catalogue anchor is local to its sector until the sector origin is added.

import { sectorLocalToGlobalForSector } from '../../data/sectorCoordinates.js';
import { stationInfoFor } from '../../systems/missionShared.js';
import { indexedTypeScan } from '../../world/livingWorldViews.js';

function liveStation(state, stationId) {
  const byStationId = state.entityIndex && state.entityIndex.byStationId;
  const indexed = byStationId && typeof byStationId.get === 'function' ? byStationId.get(stationId) : null;
  if (indexed && indexed.alive !== false && indexed.pos) return indexed;
  for (const e of indexedTypeScan(state, 'stations')) {
    if (!e || e.alive === false || e.type !== 'station' || !e.pos) continue;
    if (e.id === stationId || (e.data && e.data.stationId === stationId)) return e;
  }
  return null;
}

export function stationSectorIdById(state, stationId) {
  const info = stationInfoFor(state, stationId);
  return (info && info.sectorId) || null;
}

/** A berth with no authored anchor (the Long Berth before its sector loads) reads as its sector's centre. */
export function stationPositionById(state, stationId) {
  if (!state || !stationId) return null;
  const live = liveStation(state, stationId);
  if (live) return { x: Number(live.pos.x) || 0, z: Number(live.pos.z) || 0 };
  const info = stationInfoFor(state, stationId);
  if (!info || !info.sectorId) return null;
  return sectorLocalToGlobalForSector(info.record && info.record.pos, info.sectorId);
}
