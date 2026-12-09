// Who runs a station, as the paint and the station screens read it. The ONE class lookup:
// STATION_SURFACE_CLASS (palettes.js) holds the table; this resolves a station id (or a station
// entity) to its owning faction's personality and returns the row's owner class.
// Lives beside palettes.js, not in it: the faction rows import palettes.js, so palettes.js cannot import them.
import { FACTION_PERSONALITY_BY_ID } from './factions/index.js';
import { STATION_BY_ID } from './sectors.js';
import { stationSurfaceFor } from './palettes.js';

/** 'civil' | 'institutional' | 'yard' (outlaw stations resolve to yard). Accepts a station id or an entity/row
 * carrying `factionId`; an unknown station is civil. */
export function stationOwnerClass(stationOrId) {
  const row = stationOrId && typeof stationOrId === 'object' ? stationOrId : STATION_BY_ID.get(stationOrId);
  const factionId = row && (row.factionId || row.data?.factionId);
  return stationSurfaceFor(factionId ? FACTION_PERSONALITY_BY_ID.get(factionId) : null).owner;
}
