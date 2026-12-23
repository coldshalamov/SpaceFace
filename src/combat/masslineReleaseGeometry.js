/**
 * Exact free-flight contact and a bounded, explicitly conditional COAST-window forecast.
 * A window is evidence about the current exit vector, never permission to steer a payload.
 * Radii are physical world radii; no minimum angle or inflated aim-assist hitbox is used.
 */
const TAU = Math.PI * 2;
const finite = (v, fallback = 0) => Number.isFinite(v) ? v : fallback;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const radius = v => Math.max(0, finite(v));
const validPoint = p => !!p && Number.isFinite(p.x) && Number.isFinite(p.z);
const wrap = a => ((a + Math.PI) % TAU + TAU) % TAU - Math.PI;
const invalid = () => ({ valid: false, onSolution: false, hit: false, errorRad: Math.PI,
  tolRad: 0, interceptAngle: 0, payloadSpeed: 0, relativeSpeed: 0,
  timeToSolution: null, timeOfFlight: 0, impactTime: null, closestTime: 0,
  missDistance: null, clearance: null, predicted: null, fieldAware: false,
  projectedPath: null, fieldDistortionRad: 0, model: 'invalid' });

/** Relative ray against a disk, including contact between fixed samples. */
export function sweptDiskContact(px, pz, vx, vz, contactRadius, horizon = 6) {
  if (![px, pz, vx, vz, contactRadius, horizon].every(Number.isFinite) || contactRadius < 0 || horizon < 0) {
    return { valid: false, hit: false, impactTime: null, closestTime: 0, distance: null };
  }
  const vv = vx * vx + vz * vz, dot = px * vx + pz * vz;
  if (!Number.isFinite(vv) || !Number.isFinite(dot)) return { valid: false, hit: false, impactTime: null, closestTime: 0, distance: null };
  const closestTime = vv > 1e-14 ? clamp(-dot / vv, 0, horizon) : 0;
  const distance = Math.hypot(px + vx * closestTime, pz + vz * closestTime);
  const c = px * px + pz * pz - contactRadius * contactRadius;
  if (!Number.isFinite(c) || !Number.isFinite(distance)) return { valid: false, hit: false, impactTime: null, closestTime: 0, distance: null };
  let impactTime = c <= 0 ? 0 : null;
  if (impactTime == null && vv > 1e-14 && dot < 0) {
    const discriminant = dot * dot - vv * c;
    if (!Number.isFinite(discriminant)) return { valid: false, hit: false, impactTime: null, closestTime: 0, distance: null };
    // Roundoff tolerance is scale-relative and only affects tangency, not gameplay grace.
    const eps = Number.EPSILON * 16 * Math.max(1, dot * dot, Math.abs(vv * c));
    if (discriminant >= -eps) {
      const root = Math.sqrt(Math.max(0, discriminant));
      // c / (-dot + root) is the cancellation-resistant form of the entry root.
      const t = c / (-dot + root);
      if (t >= 0 && t <= horizon + 1e-10) impactTime = Math.min(t, horizon);
    }
  }
  return { valid: true, hit: impactTime != null, impactTime, closestTime, distance };
}

// PLAY-SWING (director 12-20): release adds at most 130 m/s along the flight
// path, capped at 45% of speed, rising with actual orbital angular speed — a
// full fast orbit throws clearly further than a lazy half turn.
const LINE_DETACH_BOOST_DV = 130;
const LINE_DETACH_SHARE = 0.45;
const LINE_DETACH_MIN_SPEED = 8;

/**
 * How much faster the pilot flies on, the way he is going, for letting go of a loaded line. `x`, `z` is
 * where he is as his load sees it, `vx`, `vz` his own speed, `loadVx`, `loadVz` the load's. Pure.
 */
export function lineLaunchDv(x, z, vx, vz, loadVx, loadVz, mult = 1) {
  const speed = Math.hypot(vx, vz);
  if (!(speed > LINE_DETACH_MIN_SPEED)) return 0;
  const cross = x * (vz - loadVz) - z * (vx - loadVx);
  const omega = Math.abs(cross) / Math.max(1, x * x + z * z);
  return mult * Math.min(speed * LINE_DETACH_SHARE, LINE_DETACH_BOOST_DV * Math.tanh(omega / 2.8));
}

/** Current exit vector. Translation/velocity-frame invariant for a moving target. */
export function solveCadenceRelease(payload, aim, opts = {}) {
  if (!validPoint(payload?.pos) || !validPoint(payload?.vel) || !validPoint(aim?.pos)
      || aim.vel != null && !validPoint(aim.vel)) return invalid();
  const av = aim.vel || { x: 0, z: 0 };
  const px = aim.pos.x - payload.pos.x, pz = aim.pos.z - payload.pos.z;
  const vx = av.x - payload.vel.x, vz = av.z - payload.vel.z;
  const relativeSpeed = Math.hypot(vx, vz), payloadSpeed = Math.hypot(payload.vel.x, payload.vel.z);
  const combinedRadius = radius(payload.radius) + radius(aim.radius);
  const horizon = clamp(finite(opts.horizon, 6), 0, 6);
  const contact = sweptDiskContact(px, pz, vx, vz, combinedRadius, horizon);
  if (!contact.valid) return invalid();
  // The disk sweep also reports existing overlaps. A payload already leaving
  // the target's footprint has no upcoming contact to release into.
  const departingOverlap = contact.impactTime === 0 && px * vx + pz * vz > 0;
  const ballisticImpactTime = departingOverlap ? null : contact.impactTime;
  const ballisticHit = ballisticImpactTime != null;
  const valid = relativeSpeed > 1e-6;
  const distance = Math.hypot(px, pz);
  const errorRad = valid ? wrap(Math.atan2(pz, px) - Math.atan2(-vz, -vx)) : Math.PI;
  const tolRad = distance > 0 ? Math.asin(Math.min(1, combinedRadius / distance)) : Math.PI;
  const time = ballisticImpactTime ?? contact.closestTime;
  const targetX = aim.pos.x + av.x * time, targetZ = aim.pos.z + av.z * time;
  const heading = Math.atan2(payload.vel.z, payload.vel.x);
  const interceptAngle = Math.atan2(targetZ - payload.pos.z, targetX - payload.pos.x);
  const result = {
    valid, onSolution: valid && ballisticHit, hit: ballisticHit, errorRad, tolRad,
    interceptAngle, payloadSpeed, relativeSpeed,
    timeToSolution: ballisticHit ? 0 : null, // A ray has no future orbital clock. Only the coast model supplies one.
    timeOfFlight: time, impactTime: ballisticImpactTime, closestTime: contact.closestTime,
    missDistance: Math.max(0, contact.distance - combinedRadius),
    clearance: combinedRadius - contact.distance,
    predicted: { x: payload.pos.x + payload.vel.x * time, z: payload.pos.z + payload.vel.z * time },
    fieldAware: false, projectedPath: null, fieldDistortionRad: 0,
    model: 'constant_velocity', predictionHorizon: horizon,
  };
  if (typeof opts.fieldSampler !== 'function') return result;

  // Field-assisted prediction uses the same semi-implicit shape as the existing predictor,
  // but sweeps relative segments instead of testing vertices (thin targets cannot tunnel).
  // The sampler is a snapshot; this is not a promise about a manoeuvring target or future fields.
  const dt = clamp(finite(opts.fieldDt, 1 / 60), 1 / 240, 1 / 15);
  const steps = clamp(Math.ceil(finite(opts.fieldSteps, 90)), 1, 360);
  let x = payload.pos.x, z = payload.pos.z, ux = payload.vel.x, uz = payload.vel.z;
  let closest = Infinity, closestTime = 0, closestX = x, closestZ = z, impactTime = null;
  let impactPosition = null, impactPathIndex = null;
  const path = [{ x, z }];
  for (let i = 0; i < steps; i++) {
    const acc = opts.fieldSampler(x, z, ux, uz);
    if (!Number.isFinite(acc?.ax) || !Number.isFinite(acc?.az)) return { ...invalid(), model: 'invalid_field' };
    ux += acc.ax * dt; uz += acc.az * dt;
    const t0 = i * dt;
    const rx = aim.pos.x + av.x * t0 - x, rz = aim.pos.z + av.z * t0 - z;
    const seg = sweptDiskContact(rx, rz, av.x - ux, av.z - uz, combinedRadius, dt);
    if (!seg.valid || !Number.isFinite(ux) || !Number.isFinite(uz)) return { ...invalid(), model: 'invalid_field' };
    if (seg.distance < closest) {
      closest = seg.distance; closestTime = t0 + seg.closestTime;
      closestX = x + ux * seg.closestTime; closestZ = z + uz * seg.closestTime;
    }
    // A bending path can still make a new entry after leaving that overlap.
    if (impactTime == null && seg.hit && (!departingOverlap || seg.impactTime > 0)) {
      impactTime = t0 + seg.impactTime;
      impactPosition = { x: x + ux * seg.impactTime, z: z + uz * seg.impactTime };
      // The preview replaces this sample with the contact point; the full path
      // retains every fixed-time sample for route advisories.
      impactPathIndex = seg.impactTime === 0 ? i : i + 1;
    }
    x += ux * dt; z += uz * dt; path.push({ x, z });
  }
  const hit = impactTime != null;
  return { ...result, valid: true, hit, onSolution: hit,
    timeToSolution: hit ? 0 : null, // an orbital ETA is not valid inside an accelerating field
    timeOfFlight: impactTime ?? closestTime, impactTime, impactPathIndex, closestTime,
    missDistance: Math.max(0, closest - combinedRadius), clearance: combinedRadius - closest,
    predicted: impactPosition ?? { x: closestX, z: closestZ }, fieldAware: true, projectedPath: path,
    fieldClosestDist: closest, fieldClosestTime: closestTime,
    fieldDistortionRad: wrap(Math.atan2(closestZ - payload.pos.z, closestX - payload.pos.x) - heading),
    model: 'frozen_field', predictionHorizon: steps * dt };
}

/**
 * Advisory collateral corridor (INF-078). Names the nearest known body inside the danger
 * region of the CURRENT predicted throw — the corridor from the payload along the
 * projected path (or the straight ray to the predicted point) with a readability pad.
 *
 * Pure presentation geometry: it never authorizes, prevents, or prices anything. Stale or
 * degraded solutions, missing predictions, and unmeasurable spots all return null rather
 * than a certainty the prediction cannot support.
 *
 * @param {object} solution mirrored throw solution (predicted, projectedPath, degraded,
 *   decisionStale, valid).
 * @param {{x,z}} payloadPos current payload position.
 * @param {number} payloadRadius physical payload radius.
 * @param {Array<{x,z,r,label}>} spots known candidate bodies with finite positions/radii.
 * @returns {{label:string, clearance:number}|null} nearest intersecting spot, if any.
 */
export const THROW_COLLATERAL_PAD = 6; // wu — corridor readability tolerance, not aim assist

/**
 * First release aperture within 1.5 s, sampled at fixed ticks. The pair coasts about its measured
 * COM; the aim continues linearly. This forecast is only offered for a settled, near-taut swing.
 * It teaches WHEN to cut. The actual cut is ALWAYS checked against solveCadenceRelease NOW.
 * No autopilot, no reversal, no retargeting, and no authorisation based on an old forecast.
 */
export function forecastCadenceWindow(owner, payload, aim, opts = {}) {
  const none = reason => ({ model: 'coast', reliable: false, reason, enterS: null, exitS: null, widthS: null });
  if (!validPoint(owner?.pos) || !validPoint(owner?.vel) || !validPoint(payload?.pos)
      || !validPoint(payload?.vel) || !validPoint(aim?.pos)) return none('missing_state');
  const rx = payload.pos.x - owner.pos.x, rz = payload.pos.z - owner.pos.z;
  const vx = payload.vel.x - owner.vel.x, vz = payload.vel.z - owner.vel.z;
  const rr = rx * rx + rz * rz, distance = Math.sqrt(rr);
  if (!(distance > 1e-6)) return none('coincident');
  const omega = (rx * vz - rz * vx) / rr;
  const radial = (rx * vx + rz * vz) / distance, tangent = Math.abs(omega) * distance;
  if (Math.abs(omega) < 0.02 || Math.abs(radial) > Math.max(2, tangent * 0.25)) return none('settle_swing');
  if (finite(opts.restLength, distance) - distance > Math.max(0.5, distance * 0.025)) return none('slack');
  if (opts.fieldAware) return none('field');
  const ma = Math.max(0.1, finite(owner.physicsBody?.mass, finite(owner.mass, 1)));
  const mb = Math.max(0.1, finite(payload.physicsBody?.mass, finite(payload.mass, 1)));
  const share = ma / (ma + mb);
  const cx = owner.pos.x + rx * (1 - share), cz = owner.pos.z + rz * (1 - share);
  const cvx = owner.vel.x + vx * (1 - share), cvz = owner.vel.z + vz * (1 - share);
  const av = aim.vel || { x: 0, z: 0 };
  const dt = 1 / 60, ticks = clamp(Math.floor(finite(opts.horizon, 1.5) / dt), 1, 120);
  const p = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, radius: radius(payload.radius) };
  const a = { pos: { x: 0, z: 0 }, vel: av, radius: radius(aim.radius) };
  const releaseOpts = { horizon: finite(opts.flightHorizon, 6) };
  // The current cut uses the measured velocity, including allowed radial motion.
  // The tangent-only coast approximation starts one tick in the future.
  let enterS = solveCadenceRelease(payload, aim, releaseOpts).onSolution ? 0 : null;
  let exitS = null;
  for (let tick = 1; tick <= ticks; tick++) {
    const t = tick * dt, c = Math.cos(omega * t), s = Math.sin(omega * t);
    const qx = (rx * c - rz * s) * share, qz = (rx * s + rz * c) * share;
    p.pos.x = cx + cvx * t + qx; p.pos.z = cz + cvz * t + qz;
    p.vel.x = cvx - omega * qz; p.vel.z = cvz + omega * qx;
    a.pos.x = aim.pos.x + av.x * t; a.pos.z = aim.pos.z + av.z * t;
    const shot = solveCadenceRelease(p, a, releaseOpts);
    if (shot.onSolution && enterS == null) enterS = t;
    if (!shot.onSolution && enterS != null) { exitS = t; break; }
  }
  return { model: 'coast', reliable: true, reason: enterS == null ? 'no_window' : null,
    enterS, exitS, widthS: enterS != null && exitS != null ? exitS - enterS : null,
    horizonS: ticks * dt, resolutionS: dt, omega };
}
