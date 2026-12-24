// Shared motion for passing horns and the closer lamp-flash response.
import { hash32 } from '../core/rng.js';

export const TRAFFIC_PASS_TUNING = Object.freeze({
  minRelSpeedWu: 110,   // closing speed that reads as a buzz, not a careful pass
  minPlayerSpeedWu: 80, // the player must be the one moving — a parked pilot buzzes nobody
  lookAheadS: 0.9,      // react to a pass about to happen...
  lookBackS: 0.25,      // ...or one that just did, so the owner's cadence cannot miss it
  maxRangeWu: 260,      // never consider a hull farther than this right now
  swerveS: 1.2,         // the jink lasts a beat, then the route takes the hull back
  swerveYawRad: 0.75,   // nose turned off the route toward the open side
  hullCooldownS: 3.5,   // one pass, one reaction
  memoryS: 45,          // repeats inside this window escalate
});

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function reachOf(entity) {
  return Math.max(0, finite(entity && entity.radius, 0));
}

function wrapAngle(a) {
  let x = a;
  while (x > Math.PI) x -= Math.PI * 2;
  while (x < -Math.PI) x += Math.PI * 2;
  return x;
}

/**
 * The player's predicted pass of a hull, or null when it is not a buzz. Pure: reads only the two
 * poses. `cx/cz` is the player's offset from the hull at the closest approach.
 */
export function predictTrafficPass(player, hull, tuning, narrow) {
  if (!player || !hull || !player.pos || !hull.pos) return null;
  const pvx = finite(player.vel && player.vel.x);
  const pvz = finite(player.vel && player.vel.z);
  // Stationary and docking players account for most routine traffic ticks.
  if (Math.abs(pvx) + Math.abs(pvz) < tuning.minPlayerSpeedWu) return null;
  const playerSpeed = Math.hypot(pvx, pvz);
  if (!(playerSpeed >= tuning.minPlayerSpeedWu)) return null;
  const rx = finite(player.pos.x) - finite(hull.pos.x);
  const rz = finite(player.pos.z) - finite(hull.pos.z);
  const dist = Math.hypot(rx, rz);
  if (!(dist <= tuning.maxRangeWu)) return null;
  const vx = pvx - finite(hull.vel && hull.vel.x);
  const vz = pvz - finite(hull.vel && hull.vel.z);
  const rel2 = vx * vx + vz * vz;
  const relSpeed = Math.sqrt(rel2);
  if (!(relSpeed >= tuning.minRelSpeedWu)) return null;
  const tca = -(rx * vx + rz * vz) / rel2;
  if (!(tca >= -tuning.lookBackS && tca <= tuning.lookAheadS)) return null;
  const cx = rx + vx * tca;
  const cz = rz + vz * tca;
  const missWu = Math.hypot(cx, cz);
  const reach = reachOf(hull) + reachOf(player);
  // Preserve each reaction's exact floating-point boundary.
  if (!(narrow ? missWu - reach <= tuning.shipLengthWu : missWu <= reach + tuning.marginWu)) return null;
  return { relSpeed, playerSpeed, tca, missWu, clearanceWu: missWu - reach, cx, cz, vx, vz, dist };
}

/**
 * The jink a hull takes away from a predicted pass: nose turned toward the open side by at most
 * `swerveYawRad`, full lateral kick away from the player's line. Dead-center passes pick a side
 * from the hull's identity, never from a random stream.
 */
export function trafficPassSwerve(hull, pass, seed, tuning, sideKey) {
  const heading = finite(hull && hull.rot, 0);
  let ex = -finite(pass && pass.cx);
  let ez = -finite(pass && pass.cz);
  let len = Math.hypot(ex, ez);
  if (!(len > 1e-3)) {
    // Head-on: break perpendicular to the closing line, side fixed by the hull's identity.
    const vx = finite(pass && pass.vx);
    const vz = finite(pass && pass.vz);
    const vlen = Math.hypot(vx, vz) || 1;
    const side = (hash32(seed == null ? 0 : seed, sideKey, String(hull && hull.id)) & 1) ? 1 : -1;
    ex = (-vz / vlen) * side;
    ez = (vx / vlen) * side;
    len = 1;
  }
  ex /= len;
  ez /= len;
  const escape = Math.atan2(ez, ex);
  const turn = Math.max(-tuning.swerveYawRad, Math.min(tuning.swerveYawRad, wrapAngle(escape - heading)));
  // Ship-local lateral axis: positive strafe runs along (-sin h, cos h).
  const lateral = ex * -Math.sin(heading) + ez * Math.cos(heading);
  return { aim: heading + turn, strafe: lateral >= 0 ? 1 : -1 };
}
