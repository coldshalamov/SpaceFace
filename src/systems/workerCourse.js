// Where a working ship points when it is not simply on its route: getting back under control after it was thrown,
// and running from a threat.
import { NPC_JOB_KIND } from './npcJobs.js';
import { queryNearbyPhysicalObstacles } from '../core/physicalObstacleQuery.js';
import { computeAutopilotGuidance } from './flightV3.js';
import { playerAttached } from './plantSupport.js';

// A working hull this much over the speed it was asked for has been thrown, not driven. The speed governor only
// coasts above its cap, so it has to brake first: an Ironback shooed from its seam drifted 14,000 WU away and
// never cut again. A patrol comes off a chase fast on purpose. A hull on the pilot's Rope goes where he drags it
// and brakes only once he lets go.
const THROWN_OFF_WU_S = 30;
export function thrownOff(state, entry, entity, speed) {
  return entry.kind !== NPC_JOB_KIND.PATROL && entry.towAttachmentId == null
    && Math.hypot(entity.vel?.x || 0, entity.vel?.z || 0) > speed + THROWN_OFF_WU_S
    && !playerAttached(state, entity);
}

// The course finder looks along the way a hull wants to go, not the way its momentum is taking it. A cutter running
// at 160 WU/s was killed by loose cargo that way, so a fleeing hull checks that path for cargo pods and wrecks too.
const FLEE_LOOSE_LOOK_S = 2;
const FLEE_LOOSE_TURN = 0.9;
const FLEE_LOOK_WU = 600;
const FLEE_LOOSE = [];
/** The heading that misses the nearest loose body ahead, or null for a clear way. */
function dodgeLoose(state, entity, aimX, aimZ) {
  const vx = entity.vel?.x || 0, vz = entity.vel?.z || 0, v = Math.hypot(vx, vz);
  const ux = v > 40 ? vx / v : aimX, uz = v > 40 ? vz / v : aimZ;
  const reach = Math.max(120, v * FLEE_LOOSE_LOOK_S);
  let nearest = Infinity, side = 0;
  for (const body of queryNearbyPhysicalObstacles(state, entity.pos, reach, FLEE_LOOSE)) {
    if (!body?.pos || body === entity || (body.type !== 'cargo' && body.type !== 'wreck')) continue;
    const dx = body.pos.x - entity.pos.x, dz = body.pos.z - entity.pos.z;
    const along = dx * ux + dz * uz, off = dz * ux - dx * uz;
    if (along <= 0 || along >= nearest || Math.abs(off) > (entity.radius || 0) + (body.radius || 0) + 10) continue;
    nearest = along; side = off > 0 ? -1 : 1;
  }
  FLEE_LOOSE.length = 0;
  return side ? Math.atan2(uz, ux) + side * FLEE_LOOSE_TURN : null;
}

/** Away from the threat and round whatever solid lies that way. `blocked` means: turn first, do not boost. */
export function fleeCourse(state, entity, dx, dz) {
  const away = Math.max(1, Math.hypot(dx, dz));
  const clear = computeAutopilotGuidance(state, entity, { x: entity.pos.x + dx / away * FLEE_LOOK_WU,
    z: entity.pos.z + dz / away * FLEE_LOOK_WU }, FLEE_LOOK_WU, 0, null);
  const dodge = dodgeLoose(state, entity, clear.x, clear.z);
  // A hull still drifting at the threat must turn and burn away. Dodging along that drift pointed it at the gun.
  const loose = dodge !== null && Math.cos(dodge) * dx + Math.sin(dodge) * dz > 0;
  return { aim: loose ? dodge : Math.atan2(clear.z, clear.x), blocked: clear.avoiding || loose };
}

/** The Helios cutter's way home runs past the seam's other rocks. Knocked behind one, it pushed at it for minutes. */
export function courseHome(entry, waypoint) {
  if (entry._cutterCourse?.waypointId !== waypoint.id) entry._cutterCourse = { waypointId: waypoint.id };
  return entry._cutterCourse;
}
