// Older saves can contain an anonymous copy of a watch ship or anchored
// wreck for every distant update. Only the timetable owner can restore the
// actual resident. Recognize intact, stationary copies at the original mark,
// in either the serialized far table or the already promoted live list.
import { WORLD_EVENT_BY_ID } from '../data/worldEvents.js';
import { sectorLocalToGlobalForSector } from '../data/sectorCoordinates.js';

const anchors = new Map();
const wrecks = {
  320: ['helios_spine_grab', 30],
  260: ['ceres_walkout', 28],
  400: ['vesta_blow_down', 34],
  340: ['vesta_scrap_bell', 32],
};

export function isStrippedEventResident(body, state) {
  if (!body || body.team !== 0 || body.isPlayer || body.id === state.playerId
      || body.type !== 'ship' && body.type !== 'wreck'
      || body.homeSectorId || body.jobId || body.trafficRole || body.route || body.intent
      || body.flags?.persistent || body.flags?.missionPinned || body.flags?.tethered
      || state.player?.tether?.targetId === body.id || body.rot !== 0 || body.angVel !== 0
      || body.vel?.x !== 0 || body.vel.z !== 0) return false;
  const data = body.data;
  if (!data || data.nextEventAtT !== -1 && body.nextEventAtT !== -1) return false;
  let id;
  if (body.type === 'ship') {
    if (body.factionId !== 'faction_scn' || body.radius !== 16 || body.mass !== 32
        || body.hull !== 180 || body.shield !== 60 || data.defId !== 'ship_pelican'
        || data.hullDefId !== data.defId || (data.collisionProxy && data.collisionProxy !== 'skin:ship_pelican')) return false;
    for (const key in data) {
      if (key !== 'hullDefId' && key !== 'defId' && key !== 'nextEventAtT' && key !== 'collisionProxy') return false;
    }
    id = 'ceres_long_change';
  } else {
    const spec = wrecks[body.mass];
    if (!spec || body.radius !== spec[1] || body.hull !== 1 || body.factionId) return false;
    for (const key in data) if (key !== 'nextEventAtT') return false;
    id = spec[0];
  }
  let pos = anchors.get(id);
  if (!pos) {
    const row = WORLD_EVENT_BY_ID[id];
    if (!row?.anchor) return false;
    anchors.set(id, pos = sectorLocalToGlobalForSector(row.anchor, row.sectorId));
  }
  return body.pos?.x === pos.x && body.pos.z === pos.z;
}
