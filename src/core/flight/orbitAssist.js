// The engine pushes along the nose. About the anchor, torque = r × F, so
// tangential thrust in the direction of angular momentum builds spin fastest.
// Radial thrust goes into tension. Inward thrust can lose the constraint
// entirely, so lean slightly outward, especially while the radius is shrinking.
import { numberOr } from '../math.js';

const DEG = Math.PI / 180;
const MIN_TANGENTIAL_SPEED = 1; // m/s relative to the anchor
// Nose this close to straight away from the load, and barely crossing it, is a haul, not a swing.
const HAUL_NOSE_COS = Math.cos(32 * DEG);
const HAUL_MAX_CROSS_SPEED = 45; // m/s relative to the anchor
// A stick nudged less than this is trimming a tow, not asking to swing. Against a swing it still countersteers.
const HELD_TURN_MIN = 0.2;
const OUTWARD_BASE = 4 * DEG;
const OUTWARD_MAX = 15 * DEG;
// A taut spring breathes even on a steady burn. At a 10% inward component
// add just over half a degree, reserving the full tilt for a collapsing orbit.
const RADIAL_GAIN = 0.1;
// a = -3.5 / rad gives a rising, saturating exponential. At 10° of error
// it already asks for 46% of the fitted yaw rate, with no dead zone.
const EXPONENT = -3.5;
const EXP_RANGE = Math.expm1(EXPONENT * Math.PI);

export const ORBIT_ASSIST_STRENGTH = Object.freeze({
  full: 1,
  standard: 1,
  light: 0.5,
  off: 0,
});

// PLAY-SWING (director 12-20): while the assist is engaged the forward drive runs
// this much above free flight, so a held plain thrust holds a round orbit on a
// loaded line. The headroom ceiling in orbitDriveHeadroom is unchanged — the
// bonus spends headroom up to the same limit, never past it. Brake or aim-steer
// disengages the assist upstream, so the bonus leaves with it.
export const ORBIT_ON_LINE_ACCEL_MULT = 1.15;

// Held thrust keeps winding a swing up to this many times cruise, measured between the two bodies.
export const SWING_SPEED_OF_CRUISE = 2.7;

// The line's drive pushes the load the other way round the shared centre, so the pair is a couple:
// it spins up like a binary star instead of dragging its middle sideways. Heavier loads draw a
// bigger share of the drive, up to a limit, and still answer slower. Force per unit of ship push.
export const LINE_DRIVE = Object.freeze({ maxShare: 2.6, maxLoadAccel: 240, massRatioLimit: 45, fadeSpeed: 60 });

/** Push the load round the swing. Writes the planar force to `out` and returns its size, 0 for none. */
export function lineDriveForce(orbit, profile, { hostMass, loadMass, throttle, boost }, out) {
  if (!(hostMass > 0) || !(loadMass > 0) || !(throttle > 0) || loadMass > hostMass * LINE_DRIVE.massRatioLimit) return 0;
  const room = clamp(orbitDriveHeadroom(orbit, profile, boost) / LINE_DRIVE.fadeSpeed, 0, 1);
  const aligned = Math.max(0, Math.cos(orbit.headingError));
  const share = clamp(loadMass / (hostMass * 2), 1, LINE_DRIVE.maxShare);
  const force = Math.min(loadMass * LINE_DRIVE.maxLoadAccel,
    hostMass * positive(profile.mainAccel, positive(profile.maxAccel)) * share) * Math.min(1, throttle) * room * aligned;
  if (!(force > 0)) return 0;
  out.x = -Math.cos(orbit.tangent) * force;
  out.z = -Math.sin(orbit.tangent) * force;
  return force;
}

export const ORBIT_LINE_YAW_LOCK = Object.freeze({
  absoluteYawCap: 6.0, // SANE_MAX_YAW_RATE in sg02DynamicBodyOwner
  hullShare: 1.3,      // a taut line helps haul the nose round, past what the hull's own jets manage
  floor: 3.6,          // so a slow-nosed hauler can still wind up a swing
  governorMargin: 0.95,
});

// Keep both current swing and requested cruise/boost trackable. The ship's
// radius around the centre of mass is only its share of the full line.
export function orbitSwingThrottleScale(telemetry, commandedSpeed) {
  const t = telemetry || {};
  const share = Math.min(positive(t.armShare, 1), 1);
  const trackable = positive(t.yawCeiling) * positive(t.radius) * ORBIT_LINE_YAW_LOCK.governorMargin * share;
  const demand = Math.max(Math.abs(numberOr(t.tangentialSpeed)) * share, numberOr(commandedSpeed));
  return trackable > 0 && demand > trackable ? trackable / demand : 1;
}

export function stepAnchorRelativeOrbitAssist(options = {}) {
  const { host, anchor, tether, flightIntent, input = {} } = options;
  const strength = normalizeStrength(options.strength);
  const scale = ORBIT_ASSIST_STRENGTH[strength];
  const inactive = reason => ({ active: false, input, telemetry: { strength, reason } });

  if (!scale) return inactive('assist-off');
  if (!tether?.active || tether.targetId == null) return inactive('not-tethered');
  const turnAsked = numberOr(input.turn) || numberOr(flightIntent?.lateral);
  const heldTurn = Math.abs(turnAsked) >= HELD_TURN_MIN ? Math.sign(turnAsked) : 0;
  // A brief loss of tension during a turn must not hand yaw back to free flight.
  const winding = heldTurn && tether.phase === 'slack' && tether.restLength > 0;
  if (!winding && tether.phase !== 'capture' && tether.phase !== 'loaded' && tether.phase !== 'overload') {
    return inactive('line-slack');
  }
  if (options.controlsBlocked || input.brake || (input.aimSteered && turnAsked)) {
    return inactive('manual-override');
  }
  if (!(numberOr(flightIntent?.forward ?? input.throttle) > 0)) return inactive('no-thrust');
  if (!finiteBody(host) || !finiteBody(anchor) || anchor.alive === false) return inactive('invalid-body');

  const anchorMass = positive(anchor.mass, positive(anchor.physicsBody?.mass));
  const hostMass = positive(host.mass, positive(host.physicsBody?.mass, 1));
  const armShare = anchor.physicsBody?.dynamic === false || !anchorMass ? 1 : anchorMass / (anchorMass + hostMass);
  if (!heldTurn && armShare < 0.5) return inactive('towing');

  const x = host.pos.x - anchor.pos.x;
  const z = host.pos.z - anchor.pos.z;
  const radius = Math.hypot(x, z);
  if (!(radius > 1e-6)) return inactive('degenerate-radius');
  const vx = host.vel.x - anchor.vel.x;
  const vz = host.vel.z - anchor.vel.z;
  const signedSpeed = (x * vz - z * vx) / radius;
  const tangentialSpeed = Math.abs(signedSpeed);
  // W+A/D selects the tangent even from rest or against a lighter enemy.
  // Once swinging, let the opposite key countersteer immediately.
  const swinging = tangentialSpeed > MIN_TANGENTIAL_SPEED;
  if (!heldTurn && !swinging) return inactive('not-orbiting');
  // Point away to haul, point across to swing. A swing's own nose never comes this near the line.
  if (!heldTurn && tangentialSpeed < HAUL_MAX_CROSS_SPEED
      && (x * Math.cos(numberOr(host.rot)) + z * Math.sin(numberOr(host.rot))) / radius > HAUL_NOSE_COS) {
    return inactive('hauling');
  }
  const asked = Math.sign(turnAsked);
  const direction = asked || Math.sign(signedSpeed);
  const radialSpeed = (x * vx + z * vz) / radius;
  const tilt = clamp(OUTWARD_BASE - RADIAL_GAIN * radialSpeed / Math.max(MIN_TANGENTIAL_SPEED, tangentialSpeed), 0, OUTWARD_MAX);
  const tangent = Math.atan2(direction * x, -direction * z);
  // Countersteer freely until thrust points into the requested swing. Then
  // track that tangent through zero speed, even if the enemy still drifts against it.
  if (asked && swinging && asked !== Math.sign(signedSpeed)
      && Math.cos(tangent - numberOr(host.rot)) <= 0) return inactive('manual-override');
  const desiredHeading = wrapAngle(tangent - direction * tilt);
  const headingError = wrapAngle(desiredHeading - numberOr(host.rot));
  const hullMaxYawRate = positive(options.profile?.maxYawRate, 2.5);
  const yawCeiling = Math.min(Math.max(hullMaxYawRate * ORBIT_LINE_YAW_LOCK.hullShare, ORBIT_LINE_YAW_LOCK.floor),
    ORBIT_LINE_YAW_LOCK.absoluteYawCap);

  // The tangent rotates at v_t / r even with perfect aim. Only scale the
  // extra yaw needed to close the shortest signed angle to that moving target.
  const orbitalYawRate = signedSpeed / radius;
  const alignmentYawRate = scale * Math.sign(headingError) * yawCeiling
    * Math.expm1(EXPONENT * Math.abs(headingError)) / EXP_RANGE;
  const request = orbitalYawRate + alignmentYawRate;
  const desiredYawRate = clamp(request, -yawCeiling, yawCeiling);
  const turn = desiredYawRate / hullMaxYawRate;
  return {
    active: true,
    input: { ...input, turn, orbitYawRate: desiredYawRate },
    telemetry: {
      reason: 'engaged', strength, direction, tangent, radius, armShare, radialSpeed, tangentialSpeed,
      onLineAccelMult: ORBIT_ON_LINE_ACCEL_MULT,
      desiredHeading, headingError, tilt, orbitalYawRate, alignmentYawRate, desiredYawRate,
      hullMaxYawRate, yawCeiling, maxYawRate: yawCeiling, saturated: request !== desiredYawRate,
    },
  };
}

// Speed still available along the chosen tangent in the anchor frame.
export function orbitDriveHeadroom(orbit, profile, boost) {
  // A pilot still has to see and shoot through the spin, so a short line stops winding sooner.
  const tracking = Math.min((boost ? .97 : .88) * orbit.yawCeiling, boost ? 5.2 : 4.3) * orbit.radius;
  const cruise = positive(profile.combatSpeed, positive(profile.maxSpeed, 195));
  const limit = Math.min(tracking, cruise * SWING_SPEED_OF_CRUISE * (boost ? positive(profile.boostSpeedMult, 1.55) : 1));
  return Math.max(0, limit - orbit.direction * orbit.orbitalYawRate * orbit.radius);
}

function normalizeStrength(value) {
  const key = String(value || 'standard').toLowerCase();
  return Object.prototype.hasOwnProperty.call(ORBIT_ASSIST_STRENGTH, key) ? key : 'standard';
}

function finiteBody(body) {
  return !!(body && body.pos && body.vel
    && Number.isFinite(Number(body.pos.x)) && Number.isFinite(Number(body.pos.z))
    && Number.isFinite(Number(body.vel.x)) && Number.isFinite(Number(body.vel.z)));
}

function positive(value, fallback = 0) {
  const n = numberOr(value, fallback);
  return n > 0 ? n : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, numberOr(value)));
}

function wrapAngle(value) {
  let angle = numberOr(value) % (Math.PI * 2);
  if (angle <= -Math.PI) angle += Math.PI * 2;
  if (angle > Math.PI) angle -= Math.PI * 2;
  return angle;
}
