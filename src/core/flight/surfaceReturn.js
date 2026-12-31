// A view request can ask the ship to fly back to the shared plane. Never
// assume an empty column just because the pilot left a charted passage.
import { holdPassageHeight } from '../../world/flightPassageRun.js';
import { resolveCollisionProxyManifest } from '../../data/collisionProxyManifests.js';
import { physicalObstacleRadius, queryNearbyPhysicalObstacles } from '../physicalObstacleQuery.js';
import { heightSweep } from '../physics/projectileSweep.js';

const candidates = [];
const hit = {};
const end = { x: 0, y: 0, z: 0 };
const checks = new WeakMap();

function blocked(state, ship) {
  const at = ship.pos;
  const radius = ship.physicsBody?.radius || ship.radius || 14;
  end.x = at.x;
  end.z = at.z;
  queryNearbyPhysicalObstacles(state, at, radius, candidates);
  for (const e of candidates) {
    if (!e?.pos || e === ship || e.alive === false || e.collides === false || e.flags?.docked
      || e.physicsBody?.material === 'sensor') continue;
    // Only solid cover delays the camera. Passing fighters and towable
    // pickups remain ordinary contacts under the physics solver.
    if (e.type !== 'asteroid' && e.type !== 'station' && e.type !== 'wreck' && !e.dressingResident) continue;
    // Cold rows can outlive the active sector's mounting references.
    if ((e.data?.passageId || e.data?.vaultId)
        && !state.world?.activeSector?.dressing?.some(ref => ref.id === e.id)) continue;
    const r = physicalObstacleRadius(e);
    if (!(r > 0)) continue;
    const dx = at.x - e.pos.x, dz = at.z - e.pos.z;
    const reach = r + radius;
    if (dx * dx + dz * dz > reach * reach) continue;
    // Use the same gaps, height and keel as a gun crossing the cover.
    if (!heightSweep(hit, e, resolveCollisionProxyManifest(e), at, end, radius, reach, false)) continue;
    if (hit.t === 0 && (e.pos.y || 0) * Math.sign(at.y) >= Math.abs(at.y)) continue;
    return true;
  }
  return false;
}

export function returnBlocked(state, ship) {
  if (!(Math.abs(ship.pos?.y) > 0.025)) return false;
  if (holdPassageHeight(state, ship)) return true;
  if (state.run?.kind !== 'adventure') return false;
  // Input, aim and camera can all ask in one tick. Cache only one pose on
  // one host, and release the borrowed entity references immediately.
  const { x, y, z } = ship.pos;
  let memo = checks.get(ship);
  if (memo && memo.state === state && memo.tick === state.tick && memo.x === x && memo.y === y && memo.z === z
    && memo.sector === state.world?.activeSector && memo.count === state.entityList?.length
    && memo.refs === state.world?.activeSector?.dressing) return memo.result;
  if (!memo) checks.set(ship, memo = {});
  memo.state = state;
  memo.tick = state.tick;
  memo.x = x;
  memo.y = y;
  memo.z = z;
  memo.sector = state.world?.activeSector;
  memo.count = state.entityList?.length;
  memo.refs = state.world?.activeSector?.dressing;
  memo.result = blocked(state, ship);
  candidates.length = 0;
  return memo.result;
}
