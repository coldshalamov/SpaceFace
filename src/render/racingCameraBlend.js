// Render-only stern (third-person) camera. Relative offsets survive floating-origin changes and
// teleports. Polar eye interpolation goes AROUND the hull, never through it. No FOV or simulation
// writes: everything here is where the eye sits and what it looks at.
//
// What the rig does, and why:
//   • It sits behind where the ship is GOING, not only where the nose points. This ship drifts —
//     the nose swings first and the travel line follows — so a camera locked to the nose shows the
//     pilot the inside of the corner while the hull slides toward the outside wall. As speed builds
//     the heading the eye follows is pulled toward the velocity direction.
//   • It trails the heading by a short lag, so a turn reads as the hull moving in the frame before
//     the frame comes round. A rigid follow hides the turn the pilot just made.
//   • The look point runs ahead of a turn (by the hull's own yaw rate), opening the corner.
//   • It pulls back and lifts with speed. The course ahead spreads out exactly when there is less
//     time to read it, and the widening view is the sense of speed.
// Reduced motion keeps the plain rig: nose-locked, fixed distance, no lead.
import { lerp, clamp } from '../core/math.js';

const TAU = Math.PI * 2;
const angleDelta = (a, b) => ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI;
const smooth = (t) => { const x = clamp(t, 0, 1); return x * x * (3 - 2 * x); };

export const RACING_CAMERA = Object.freeze({
  switchS: 0.60,
  halfTurnExtraS: 0.32,  // allow time to come around when flying toward the viewer
  yawFollowS: 0.13,       // lag of the eye behind the followed heading
  yawFollowReducedS: 0.075,
  driftBlendMax: 0.5,     // share of the travel direction in the followed heading at speed
  driftSpeedLo: 60,       // below this the nose alone is followed
  driftSpeedHi: 260,
  driftMaxAngle: 1.75,    // a ship flying backwards is not "drifting"; the nose wins
  pullBack: 0.3,          // extra distance at top speed, as a fraction of the rig distance
  lift: 0.22,             // extra height at top speed, as a fraction of the rig height
  speedTop: 460,
  speedLead: 0.045,        // metres of look-ahead per m/s
  speedLeadMax: 21,       // a long lead flattens the pitch and drops the ship under the instruments
  turnLeadS: 0.2,         // seconds of hull yaw rate the look point runs ahead by
  turnLeadMax: 0.26,      // rad
  turnRateSmoothS: 0.18,
});

// Lift with the presented hull. Tilt only a fraction of a climb around the
// pilot's centre. Retain useful deck in the shot at the top of a climb and
// a level horizon during rolls. The roof solver consumes eyeY - lookY.
export function followFlightHeight(pose, anchor, pitch, mix, reduced) {
  if (!(mix > 0)) return 0;
  const h = (anchor.y || 0) * mix;
  const tilt = reduced || !Number.isFinite(pitch) || Math.abs(pitch) > .65 ? 0 : pitch;
  if (h === 0 && tilt === 0) return 0;
  const arm = Math.hypot(pose.eyeX - anchor.x, pose.eyeZ - anchor.z);
  const lead = Math.hypot(pose.lookX - anchor.x, pose.lookZ - anchor.z);
  const slope = reduced ? 0 : clamp((tilt * .31 - h * .0019) * mix * mix,
    -.18, .58 * pose.eyeY / Math.max(1, arm + lead));
  pose.eyeY += h - slope * arm;
  return h + slope * lead;
}

export function createRacingCameraBlend() {
  return { mix: 0, phase: 0, arc: 0, duration: 0, yaw: NaN, nose: NaN, rate: 0, launch: 0, reach: 0, turned: 0, swing: null };
}

/**
 * On a launch totem the ship turns four times a second, and an eye behind it would too. So the eye hangs behind
 * the post instead, further out, and comes round to the arrow at an easy pace; when he lets go it runs after him
 * the way he is going. `ride` is state.player.launchTotem and `origin` the drawn frame's. Moves `anchor` and
 * `rig`, and returns the heading to follow, or null for the ship's own.
 */
export function launchCameraHeading(memory, dt, ride, anchor, origin, rig) {
  const spinning = ride?.phase === 'spin';
  if (!spinning && !(memory.launch > 0.001)) { memory.launch = 0; return null; }
  const step = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
  memory.launch += ((spinning ? 1 : 0) - memory.launch) * -Math.expm1(-step * 5);
  if (ride) { memory.postX = ride.x; memory.postZ = ride.z; memory.reach = ride.reach || 0; }
  const k = memory.launch;
  anchor.x += (memory.postX - origin.x - anchor.x) * k;
  anchor.z += (memory.postZ - origin.z - anchor.z) * k;
  rig.distance = rig.distance * (1 + 1.1 * k) + memory.reach * 0.9 * k;
  rig.height = rig.height * (1 + 1.6 * k) + memory.reach * 0.6 * k;
  if (!ride) return null;
  const way = Math.atan2(ride.dz, ride.dx);
  return spinning && Number.isFinite(memory.yaw) ? memory.yaw + angleDelta(memory.yaw, way) * 0.3 : way;
}

// A swing this quick would whirl the view, rad/s. It stops counting as one below the second figure.
const SWING_FAST = 1.9, SWING_SLOW = 1.2;
// Turn a swing must make at that pace first, rad. A slingshot round a rock is let go before then.
const SWING_SETTLED = 3.5;

/**
 * The Rope spins ship and load round each other as fast as a totem does. Past a half turn of that the eye stops
 * going round with the ship: it stands back from the point they turn about and holds the way it was looking, so
 * the room stays still and the pilot can see where a let-go will send them. Returns a ride for
 * launchCameraHeading, or null.
 */
export function swingRide(memory, state, pilot, alpha, dt) {
  const tether = state?.player?.tether;
  const load = tether?.active === true && tether.phase !== 'slack' ? state.entities.get(tether.targetId) : null;
  const held = memory.swing;
  if (!pilot?.pos || !load?.pos || !load.vel || !Number.isFinite(memory.yaw)) {
    memory.turned = 0;
    return memory.swing = null;
  }
  const at = (body, axis) => (body.prevPos ? lerp(body.prevPos[axis], body.pos[axis], alpha) : body.pos[axis]);
  const x = at(pilot, 'x'), z = at(pilot, 'z'), dx = at(load, 'x') - x, dz = at(load, 'z') - z;
  const gap = Math.hypot(dx, dz) || 1;
  const rate = Math.abs(dx * (load.vel.z - pilot.vel.z) - dz * (load.vel.x - pilot.vel.x)) / (gap * gap);
  memory.turned = rate > (held ? SWING_SLOW : SWING_FAST) ? memory.turned + rate * Math.min(0.1, dt || 0) : 0;
  if (memory.turned < SWING_SETTLED) return memory.swing = null;
  const mass = body => body.physicsBody?.mass || body.mass || 1;
  const share = mass(load) / (mass(load) + mass(pilot));
  const ride = held || { phase: 'spin', dx: Math.cos(memory.yaw), dz: Math.sin(memory.yaw) };
  ride.x = x + dx * share;
  ride.z = z + dz * share;
  ride.reach = gap * Math.max(share, 1 - share);
  return memory.swing = ride;
}

export function stepRacingCameraBlend(memory, dt, enabled, anchor, yaw, speed, rig,
  overhead, reducedMotion, out = {}, forceOverhead = false, motion = null) {
  const C = RACING_CAMERA;
  const step = Number.isFinite(dt) ? Math.max(0, Math.min(0.1, dt)) : 0;
  // A cut (death, free camera, building) discards the previous turn as well as the dolly.
  if (forceOverhead) memory.mix = 0;
  const nose = Number.isFinite(yaw) ? yaw : 0;
  const spd = Number.isFinite(speed) ? Math.max(0, speed) : 0;

  let heading = nose;
  if (!reducedMotion && motion && Number.isFinite(motion.vx) && Number.isFinite(motion.vz) && spd > C.driftSpeedLo) {
    const off = angleDelta(nose, Math.atan2(motion.vz, motion.vx));
    const drift = smooth((spd - C.driftSpeedLo) / (C.driftSpeedHi - C.driftSpeedLo));
    const forward = smooth((C.driftMaxAngle - Math.abs(off)) / 0.55);
    heading = nose + off * C.driftBlendMax * drift * forward;
  }
  if (!Number.isFinite(memory.yaw) || memory.mix === 0) {
    memory.yaw = heading;
    memory.rate = 0;
  } else {
    memory.yaw += angleDelta(memory.yaw, heading)
      * -Math.expm1(-step / (reducedMotion ? C.yawFollowReducedS : C.yawFollowS));
    if (step > 0 && Number.isFinite(memory.nose)) {
      const instant = angleDelta(memory.nose, nose) / step;
      memory.rate = (memory.rate || 0) + (instant - (memory.rate || 0)) * -Math.expm1(-step / C.turnRateSmoothS);
    }
  }
  memory.nose = nose;
  if (forceOverhead || (!enabled && memory.mix === 0)) return Object.assign(out, overhead);

  const x = anchor.x, z = anchor.z;
  const pace = reducedMotion ? 0 : smooth(spd / C.speedTop);
  const distance = rig.distance * (1 + C.pullBack * pace);
  const height = rig.height * (1 + C.lift * pace);
  const lead = rig.lookAhead + (reducedMotion ? 0 : Math.min(C.speedLeadMax, spd * C.speedLead));
  const lookYaw = memory.yaw + (reducedMotion ? 0
    : clamp((memory.rate || 0) * C.turnLeadS, -C.turnLeadMax, C.turnLeadMax));

  out.eyeX = x - Math.cos(memory.yaw) * distance;
  out.eyeZ = z - Math.sin(memory.yaw) * distance;
  out.eyeY = height;
  out.lookX = x + Math.cos(lookYaw) * lead;
  out.lookZ = z + Math.sin(lookYaw) * lead;
  if (enabled && memory.mix === 1) return out;

  // Orbit the viewing direction. An overhead focus can lead the hull by more than
  // the eye's horizontal setback, so orbiting the eye alone can flip the horizon.
  const ax = overhead.lookX - overhead.eyeX, az = overhead.lookZ - overhead.eyeZ;
  const bx = out.lookX - out.eyeX, bz = out.lookZ - out.eyeZ;
  const start = Math.atan2(az, ax), end = Math.atan2(bz, bx);
  if (memory.mix === 0 || memory.mix === 1) {
    memory.phase = memory.mix;
    memory.arc = angleDelta(start, end);
    memory.duration = C.switchS + C.halfTurnExtraS * Math.abs(memory.arc) / Math.PI;
  } else {
    // Stay on the chosen arc even when the pilot steers across the +/- pi seam.
    memory.arc += angleDelta(start + memory.arc, end);
  }
  memory.phase = clamp(memory.phase + (enabled ? step : -step) / memory.duration, 0, 1);
  const mix = memory.mix = smooth(memory.phase);
  if (mix === 0) return Object.assign(out, overhead);
  if (mix === 1) return out;

  // Interpolate the ship's projected position, not two unrelated world-space
  // look points. Reconstruct a level eye and its intersection with the flight
  // plane so the existing roof glide can still dolly along this exact ray.
  const a = Math.hypot(ax, az), b = Math.hypot(bx, bz);
  const pitchA = Math.atan2(overhead.eyeY, a), pitchB = Math.atan2(height, b);
  const ca = Math.cos(start), sa = Math.sin(start), cb = Math.cos(end), sb = Math.sin(end);
  const ux = overhead.lookX - x, uz = overhead.lookZ - z;
  const vx = out.lookX - x, vz = out.lookZ - z;
  const alongA = ca * ux + sa * uz, alongB = cb * vx + sb * vz;
  const depthA = Math.hypot(a, overhead.eyeY) - alongA * Math.cos(pitchA);
  const depthB = Math.hypot(b, height) - alongB * Math.cos(pitchB);
  const depth = lerp(depthA, depthB, mix);
  const side = depth * lerp((ca * uz - sa * ux) / depthA, (cb * vz - sb * vx) / depthB, mix);
  const pitch = lerp(pitchA, pitchB, mix);
  const along = depth * lerp(alongA * Math.sin(pitchA) / depthA,
    alongB * Math.sin(pitchB) / depthB, mix) / Math.sin(pitch);
  const angle = start + memory.arc * mix;
  const fx = Math.cos(angle), fz = Math.sin(angle);
  const ray = depth + along * Math.cos(pitch);
  out.lookX = x + fx * along - fz * side;
  out.lookZ = z + fz * along + fx * side;
  out.eyeX = out.lookX - fx * ray * Math.cos(pitch);
  out.eyeZ = out.lookZ - fz * ray * Math.cos(pitch);
  out.eyeY = ray * Math.sin(pitch);
  return out;
}
