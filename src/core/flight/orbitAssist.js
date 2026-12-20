// The engine pushes along the nose. About the anchor, torque = r × F, so
// tangential thrust in the direction of angular momentum builds spin fastest.
// Radial thrust goes into tension. Inward thrust can lose the constraint
// entirely, so lean slightly outward, especially while the radius is shrinking.
const DEG = Math.PI / 180;
const MIN_TANGENTIAL_SPEED = 1; // m/s relative to the anchor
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

export const ORBIT_LINE_YAW_LOCK = Object.freeze({
  absoluteYawCap: 6.0, // SANE_MAX_YAW_RATE in sg02DynamicBodyOwner
  governorMargin: 0.95,
});

// Keep both current swing and requested cruise/boost trackable. The ship's
// radius around the centre of mass is only its share of the full line.
export function orbitSwingThrottleScale(telemetry, commandedSpeed) {
  const t = telemetry || {};
  const share = Math.min(positive(t.armShare, 1), 1);
  const trackable = positive(t.yawCeiling) * positive(t.radius) * ORBIT_LINE_YAW_LOCK.governorMargin * share;
  const demand = Math.max(Math.abs(finite(t.tangentialSpeed)) * share, finite(commandedSpeed));
  return trackable > 0 && demand > trackable ? trackable / demand : 1;
}

export function stepAnchorRelativeOrbitAssist(options = {}) {
  const { host, anchor, tether, flightIntent, input = {} } = options;
  const strength = normalizeStrength(options.strength);
  const scale = ORBIT_ASSIST_STRENGTH[strength];
  const inactive = reason => ({ active: false, input, telemetry: { strength, reason } });

  if (!scale) return inactive('assist-off');
  if (!tether?.active || tether.targetId == null) return inactive('not-tethered');
  const heldTurn = Math.sign(finite(input.turn) || finite(flightIntent?.lateral));
  // A brief loss of tension during a turn must not hand yaw back to free flight.
  const winding = heldTurn && tether.phase === 'slack' && tether.restLength > 0;
  if (!winding && tether.phase !== 'capture' && tether.phase !== 'loaded' && tether.phase !== 'overload') {
    return inactive('line-slack');
  }
  if (options.controlsBlocked || input.brake || (input.aimSteered && heldTurn)) {
    return inactive('manual-override');
  }
  if (!(finite(flightIntent?.forward ?? input.throttle) > 0)) return inactive('no-thrust');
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
  const direction = heldTurn || Math.sign(signedSpeed);
  const radialSpeed = (x * vx + z * vz) / radius;
  const tilt = clamp(OUTWARD_BASE - RADIAL_GAIN * radialSpeed / Math.max(MIN_TANGENTIAL_SPEED, tangentialSpeed), 0, OUTWARD_MAX);
  const tangent = Math.atan2(direction * x, -direction * z);
  // Countersteer freely until thrust points into the requested swing. Then
  // track that tangent through zero speed, even if the enemy still drifts against it.
  if (heldTurn && swinging && heldTurn !== Math.sign(signedSpeed)
      && Math.cos(tangent - finite(host.rot)) <= 0) return inactive('manual-override');
  const desiredHeading = wrapAngle(tangent - direction * tilt);
  const headingError = wrapAngle(desiredHeading - finite(host.rot));
  const hullMaxYawRate = positive(options.profile?.maxYawRate, 2.5);
  const yawCeiling = Math.min(hullMaxYawRate, ORBIT_LINE_YAW_LOCK.absoluteYawCap);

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
  const tracking = (boost ? .95 : .8) * orbit.yawCeiling * orbit.radius;
  const cruise = positive(profile.combatSpeed, 195);
  const limit = Math.min(tracking, cruise * 1.55 * (boost ? positive(profile.boostSpeedMult, 1.55) : 1));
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

function finite(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function positive(value, fallback = 0) {
  const n = finite(value, fallback);
  return n > 0 ? n : fallback;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, finite(value)));
}

function wrapAngle(value) {
  let angle = finite(value) % (Math.PI * 2);
  if (angle <= -Math.PI) angle += Math.PI * 2;
  if (angle > Math.PI) angle -= Math.PI * 2;
  return angle;
}
