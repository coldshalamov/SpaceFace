// Content that no longer exists in the live catalogs refuses a save cleanly, the same
// way an out-of-window version does: reason older_version ("Older version, can't be
// continued"), never a half-load with a missing hull, sector or pilot-tree node.
import { SHIPS } from '../data/ships.js';
import { SECTOR_BY_ID } from '../data/sectors.js';
import { PILOT_NODES, PILOT_EVOLUTIONS } from '../data/pilotTree.js';

const LIVE_SHIP_IDS = new Set(SHIPS.map((ship) => ship.id));
const LIVE_PILOT_NODE_IDS = new Set([
  ...PILOT_NODES.map((node) => node.id),
  ...PILOT_EVOLUTIONS.map((evolution) => evolution.id),
]);

function retiredHullIn(data) {
  if (!data || typeof data !== 'object') return false;
  const owned = data.player && Array.isArray(data.player.ownedShips) ? data.player.ownedShips : [];
  for (const ship of owned) {
    const id = ship && typeof ship === 'object' ? ship.defId : null;
    if (typeof id === 'string' && id && !LIVE_SHIP_IDS.has(id)) return true;
  }
  const entity = data.entities && data.entities.player;
  const entityHull = entity && ((entity.data && typeof entity.data === 'object' && entity.data.defId) || entity.defId);
  if (typeof entityHull === 'string' && entityHull && !LIVE_SHIP_IDS.has(entityHull)) return true;
  return false;
}

function retiredSectorIn(data) {
  if (!data || typeof data !== 'object') return false;
  const current = data.world && data.world.currentSectorId;
  if (typeof current === 'string' && current && !SECTOR_BY_ID.has(current)) return true;
  const missions = data.missions && Array.isArray(data.missions.active) ? data.missions.active : [];
  for (const mission of missions) {
    if (!mission || typeof mission !== 'object') continue;
    for (const id of [mission.sectorId, mission.destSectorId]) {
      if (typeof id === 'string' && id && !SECTOR_BY_ID.has(id)) return true;
    }
  }
  return false;
}

function retiredPilotNodeIn(data) {
  const pilot = data && data.player && data.player.pilot;
  const nodes = pilot && Array.isArray(pilot.nodes) ? pilot.nodes : [];
  return nodes.some((id) => typeof id === 'string' && id && !LIVE_PILOT_NODE_IDS.has(id));
}

/** Pre-migration check: hulls and sectors are never renamed by a migration. */
export function preMigrationSaveIssue(data) {
  if (data && typeof data === 'object' && (retiredHullIn(data) || retiredSectorIn(data))) return 'older_version';
  return null;
}

/** Post-migration check: retired pilot-tree nodes left in a record are refused too. */
export function savedContentIssue(data) {
  if (data && typeof data === 'object'
      && (retiredHullIn(data) || retiredSectorIn(data) || retiredPilotNodeIn(data))) {
    return 'older_version';
  }
  return null;
}
