// Where a working ship points when it is not simply on its route: getting back under control after it was thrown,
// and running from a threat.
import { NPC_JOB_KIND } from './npcJobs.js';
import { queryNearbyPhysicalObstacles } from '../core/physicalObstacleQuery.js';
import { computeAutopilotGuidance } from './flightV3.js';
import { playerAttached } from './plantSupport.js';
import { openingLessonRock, openingQuiet } from '../onboarding/openingQuiet.js';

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

// A new pilot is still reading the first Rope lesson when the morning traffic leaves Helios. Until their first job
// is in, a ship at work goes round them: near enough to read the hull, never near enough to touch. It also keeps
// off the side where the lesson's rock and wreck are waiting.
const OPENING_ROOM_WU = 40;
const OPENING_LOOK_WU = 400;
/** The heading that takes a working ship wide of the new pilot. A course that already misses comes back unchanged. */
export function openingCourse(state, entity, aim) {
  const pilot = openingQuiet(state) ? state.entities?.get?.(state.playerId) : null;
  if (!pilot?.pos || pilot.alive === false || !entity.pos || playerAttached(state, entity)) return aim;
  const dx = pilot.pos.x - entity.pos.x, dz = pilot.pos.z - entity.pos.z, far = Math.hypot(dx, dz);
  if (!(far > 0) || far > OPENING_LOOK_WU) return aim;
  const wide = Math.asin(Math.min(1, ((entity.radius || 0) + (pilot.radius || 0) + OPENING_ROOM_WU) / far));
  const toward = Math.atan2(dz, dx), off = Math.atan2(Math.sin(aim - toward), Math.cos(aim - toward));
  if (Math.abs(off) >= wide) return aim;
  let side = off < 0 ? -1 : 1;
  const rock = openingLessonRock(state)?.pos;
  if (rock && Math.hypot(rock.x - pilot.pos.x, rock.z - pilot.pos.z) < 150
    && side * (dx * (rock.z - pilot.pos.z) - dz * (rock.x - pilot.pos.x)) > 0) side = -side;
  return toward + side * wide;
}
