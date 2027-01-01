// Where a working ship points when it is not simply on its route: getting back under control after it was thrown,
// and running from a threat.
import { NPC_JOB_KIND } from './npcJobs.js';
import { physicalObstacleRadius, queryNearbyPhysicalObstacles } from '../core/physicalObstacleQuery.js';
import { resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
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

// The course finder looks along the way a hull wants to go, not the way its momentum is taking it. A worker bolting
// at 170 WU/s through its own seam was carried into the rocks beside it. So a hull in a hurry flies its next two
// seconds in its head first, turn and drift included, and takes the nearest heading that stays clear.
const CLEAR_STEP_S = 0.15;
const CLEAR_STEPS = 14;
const CLEAR_ROOM_WU = 10;
const CLEAR_TURNS = [0, 0.35, -0.35, 0.7, -0.7, 1.05, -1.05, 1.4, -1.4];
const FLEE_LOOK_WU = 600;
const SOLIDS = [];
/** Seconds until the hull meets something solid, Infinity if it stays clear. `heading` null means it brakes. */
function timeToSolid(entity, heading, drive, count) {
  let x = entity.pos.x, z = entity.pos.z, vx = entity.vel?.x || 0, vz = entity.vel?.z || 0, rot = entity.rot || 0;
  for (let i = 1; i <= CLEAR_STEPS; i++) {
    const v = Math.hypot(vx, vz);
    if (heading === null) {
      const keep = v > 0 ? Math.max(0, 1 - drive.reverse * CLEAR_STEP_S / v) : 0;
      vx *= keep; vz *= keep;
    } else {
      const turn = Math.atan2(Math.sin(heading - rot), Math.cos(heading - rot)), most = drive.yaw * CLEAR_STEP_S;
      rot += Math.max(-most, Math.min(most, turn));
      vx += Math.cos(rot) * drive.main * CLEAR_STEP_S; vz += Math.sin(rot) * drive.main * CLEAR_STEP_S;
      const over = Math.hypot(vx, vz) / Math.max(v, drive.top);
      if (over > 1) { vx /= over; vz /= over; }
    }
    x += vx * CLEAR_STEP_S; z += vz * CLEAR_STEP_S;
    for (let k = 0; k < count; k++) {
      const body = SOLIDS[k], reach = (entity.radius || 0) + physicalObstacleRadius(body) + CLEAR_ROOM_WU;
      const now = Math.hypot(body.pos.x - entity.pos.x, body.pos.z - entity.pos.z);
      // One it already leans on only counts while it is pushing further in.
      if (Math.hypot(body.pos.x - x, body.pos.z - z) < Math.min(reach, now - 1)) return i * CLEAR_STEP_S;
    }
  }
  return Infinity;
}

/** The heading nearest `aim` that keeps a hull in a hurry off everything solid. `brake`: none does, so slow down. */
export function clearHeading(state, entity, aim) {
  const profile = resolvePropulsionProfile(entity, state);
  const drive = { main: Math.max(1, profile.mainAccel || 0), reverse: Math.max(1, profile.reverseAccel || 0),
    yaw: Math.max(0.2, profile.maxYawRate || 0), top: Math.max(1, profile.combatSpeed || 100) };
  const look = Math.hypot(entity.vel?.x || 0, entity.vel?.z || 0) * 2.1 + drive.main * 2.2 + 60;
  let count = 0;
  for (const body of queryNearbyPhysicalObstacles(state, entity.pos, look, SOLIDS)) {
    if (body?.pos && body !== entity && body.type !== 'ship' && body.type !== 'drone'
      && physicalObstacleRadius(body) != null) SOLIDS[count++] = body;
  }
  let turn = 0, longest = -1;
  for (const option of count ? CLEAR_TURNS : []) {
    const time = timeToSolid(entity, aim + option, drive, count);
    if (time > longest) { longest = time; turn = option; }
    if (time === Infinity) break;
  }
  const brake = longest >= 0 && longest < Infinity && timeToSolid(entity, null, drive, count) > longest;
  SOLIDS.length = 0;
  return { aim: aim + turn, turned: turn !== 0, brake };
}

/** Away from the threat and round whatever solid lies that way. `blocked` means: turn first, do not boost. */
export function fleeCourse(state, entity, dx, dz) {
  const away = Math.max(1, Math.hypot(dx, dz));
  const wide = computeAutopilotGuidance(state, entity, { x: entity.pos.x + dx / away * FLEE_LOOK_WU,
    z: entity.pos.z + dz / away * FLEE_LOOK_WU }, FLEE_LOOK_WU, 0, null);
  const clear = clearHeading(state, entity, Math.atan2(wide.z, wide.x));
  // A hull still drifting at the threat must turn and burn away. Dodging along that drift pointed it at the gun.
  const safe = Math.cos(clear.aim) * dx + Math.sin(clear.aim) * dz > 0;
  return { aim: safe ? clear.aim : Math.atan2(wide.z, wide.x), blocked: wide.avoiding || clear.turned || clear.brake };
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
