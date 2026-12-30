// Per-hull player feel envelopes for the assisted governor.
//
// Hitch and Drifter share drive_reaction_m. The propulsion kernel commands acceleration
// (force = a * mass), so hull mass cancels and an empty-fit Hitch is identical to an empty-fit
// Drifter. These envelopes are the player-only shaping seam (§21A.5): they do not change
// combatSpeed / maxSpeed, and they are not applied to NPC propulsion. The Hitch, Mule and Shiv
// rows live on their cards in hullFeel.js. Enemy maneuver *planning* derives hull-relative scales
// via deriveEnemyMotionScale, from ENEMY_MOTION_ROWS where the pilot's row has moved on and from
// the rows below otherwise.

import { clampNumber } from '../core/math.js';
import { HULL_FEEL } from './hullFeel.js';

const IDENTITY = Object.freeze({
  id: 'identity',
  identity: true,
  translation: 1,
  strafe: 1,
  yawAccel: 1,
  yawBrake: 1,
  yawRate: 1,
  lateralKill: 1,
  stopHorizon: 1,
  governor: 1,
  brakeHorizon: 1,
  neutralBrake: 1,
});

const TRANSLATION_KEYS = Object.freeze([
  'mainAccel',
  'reverseAccel',
  'brakeAccel',
  'maxAccel',
  'maxBrakeAccel',
  'rcsForwardAccel',
  'rcsReverseAccel',
  'fieldAccel',
  'trimAccel',
]);

const STRAFE_KEYS = Object.freeze([
  'strafeAccel',
  'brakeStrafeAccel',
  'rcsStrafeAccel',
]);

const YAW_ACCEL_KEYS = Object.freeze(['yawAccel', 'angularAccel']);
const YAW_BRAKE_KEYS = Object.freeze(['yawBrake', 'angularBrake']);

// How long a drive takes to answer the throttle.
const SPOOL_KEYS = Object.freeze(['spoolUpS', 'spoolDownS', 'deploymentS', 'collapseS']);

const ASSIST_HORIZON_KEYS = Object.freeze([
  'stopHorizonS',
  'driftStopHorizonS',
]);

// Read by the kernel and the flight step as they are (src/data/hullFeel.js says what each one does).
const HULL_FEEL_KEYS = Object.freeze(['driveFirstShare', 'driveSteps', 'slipLeadRad', 'brakeFinish']);

const ENVELOPE_CACHE = new WeakMap();

// Stock industrial motor.
const CAPITAL = freezeEnv({
  id: 'capital', translation: 1.10, strafe: 0.70, yawAccel: 0.66,
  yawBrake: 0.98, yawRate: 0.74, lateralKill: 0.72, stopHorizon: 1.22,
  governor: 1.24, brakeHorizon: 1.16, neutralBrake: 0.86,
});

// Additional multipliers on top of the catalog's player translation feel (1.15).
// Combat / precision / solver speed ceilings are never scaled.
export const PLAYER_FEEL_ENVELOPES = Object.freeze({
  // Teaching hull: answers immediately, still carries like a small hauler-adjacent scout.
  ship_kestrel: freezeEnv({ id: 'hitch', ...HULL_FEEL.ship_kestrel.helm }),
  // Nervous and eager. Higher yaw brake than rate so it snaps onto a heading without spinning faster.
  ship_wasp: freezeEnv({ id: 'wasp', ...HULL_FEEL.ship_wasp.helm }),
  // The delta has a velocity servo. Lead most of one response interval into
  // powered turns and leave room for a drifting shot on release.
  ship_hornet: freezeEnv({
    id: 'hornet', translation: 1.92, yawAccel: 1.34, yawBrake: 1.58,
    yawRate: 1.16, brakeHorizon: 0.58, yawRiseS: 0.13,
    turnLeadS: 0.078, coastTimeS: 1.65,
  }),
  // A loaded industrial motor: slow to build, slow to come round.
  ship_mule: freezeEnv({ id: 'mule', ...HULL_FEEL.ship_mule.helm }),
  // Same drive as Hitch; planted and capable, not a second Hitch.
  ship_drifter: freezeEnv({
    id: 'drifter',
    translation: 1.08,
    strafe: 0.90,
    yawAccel: 0.82,
    yawBrake: 0.96,
    yawRate: 0.88,
    lateralKill: 0.86,
    stopHorizon: 1.14,
    governor: 1.10,
    brakeHorizon: 1.12,
    neutralBrake: 0.94,
  }),
  // Immediate acknowledgement; trajectory still takes time. Do not buy crispness by deleting inertia.
  // brakeHorizon sits clearly above Drifter's 1.12: with reaction_l's low reverse authority the two
  // hulls' stop times otherwise land on the same tick and the heavy hull loses its stopping-mass
  // signature (M1 pins hitch < drifter < atlas on stopTimeS). 1.20 keeps the Atlas full stop
  // inside the M1 brake tape (~3.9 s of a 4.0 s phase) while ordering it after Drifter's 3.65.
  ship_atlas: freezeEnv({
    id: 'atlas',
    translation: 1.22,
    strafe: 0.78,
    yawAccel: 0.74,
    yawBrake: 1.04,
    yawRate: 0.82,
    lateralKill: 0.78,
    stopHorizon: 1.16,
    governor: 1.18,
    brakeHorizon: 1.20,
    neutralBrake: 0.90,
  }),
  // Working tug: the torch answers straight ahead and nowhere else. Axial commitment,
  // dead lateral, early governor — you aim the load, not the dogfight.
  ship_hawser: freezeEnv({
    id: 'hawser',
    translation: 1.30,
    strafe: 0.68,
    yawAccel: 0.66,
    yawBrake: 1.00,
    yawRate: 0.76,
    lateralKill: 0.70,
    stopHorizon: 1.22,
    governor: 1.24,
    brakeHorizon: 1.16,
    neutralBrake: 0.88,
    spool: 0.22,   // a tug takes up the slack at once; it is the turn that is slow
  }),
  // Dead weight: slow to start, slow to come round, and it stops by planting itself.
  ship_ironback: freezeEnv({
    id: 'ironback', translation: 1.50, strafe: 0.80, yawAccel: 0.72, yawBrake: 1.00,
    yawRate: 0.80, lateralKill: 0.80, stopHorizon: 1.22, governor: 1.16, brakeHorizon: 1.16, neutralBrake: 0.88,
  }),
  // The long hull that rides like a bike: the sail fills at once and the nose leads it into the corner.
  ship_ranger: freezeEnv({
    id: 'ranger', translation: 1.75, strafe: 1.30, yawAccel: 1.60, yawBrake: 1.70,
    yawRate: 1.85, lateralKill: 1.40, stopHorizon: 0.80, governor: 0.80, brakeHorizon: 0.76, spool: 0.12, trim: 3.7,
  }),
  // The saucer's field answers in every direction at once. Translation stays 1.0 — the
  // inertialess drive profile already sits past sanity, and translation scales responseHz
  // on top of it. Only yaw carries envelope shaping: drive_inertialess_s authors no `assist`
  // block (the servo IS the assist), so stopHorizon/brakeHorizon/lateralKill/neutralBrake/
  // governor would be dead keys here — the stop-on-a-dime feel comes from the drive's own
  // maxBrakeAccel and responseHz, not the envelope.
  ship_saucer: freezeEnv({
    id: 'saucer',
    translation: 1.0,
    strafe: 1.0,
    yawAccel: 1.30,
    yawBrake: 1.40,
    yawRate: 1.30,
  }),
});

const CLASS_FALLBACK = Object.freeze({
  scout: PLAYER_FEEL_ENVELOPES.ship_kestrel,
  fighter: PLAYER_FEEL_ENVELOPES.ship_wasp,
  interceptor: PLAYER_FEEL_ENVELOPES.ship_wasp,
  miner: freezeEnv({
    id: 'miner',
    translation: 1.05,
    strafe: 0.86,
    yawAccel: 0.80,
    yawBrake: 0.94,
    yawRate: 0.84,
    lateralKill: 0.88,
    stopHorizon: 1.10,
    governor: 1.08,
    brakeHorizon: 1.08,
    neutralBrake: 0.96,
  }),
  hauler: PLAYER_FEEL_ENVELOPES.ship_atlas,
  exotic: PLAYER_FEEL_ENVELOPES.ship_saucer,
  capital: CAPITAL,
});

// Patrol craft keep their existing manoeuvre doctrine when the player helm changes.
// Do not map ship_mule: 47-A recovery/thief actors fly that hull and must keep identity scale.
const ENEMY_HULL_FEEL_ALIASES = Object.freeze({
  ship_hornet: 'ship_wasp',
  ship_ranger: 'ship_kestrel',
  ship_bastion: 'capital',
  ship_warden: 'capital',
  ship_colossus: 'capital',
  ship_leviathan: 'capital',
  ship_saucer: 'ship_saucer',
  ship_ironback: 'miner',
  ship_pelican: 'miner',
});

// Enemies were tuned against these two rows. They stay put when the pilot's own Hitch or Shiv changes.
const ENEMY_MOTION_ROWS = Object.freeze({
  ship_kestrel: Object.freeze({
    id: 'hitch', translation: 1.55, strafe: 1.22, yawAccel: 1.18, yawBrake: 1.42, yawRate: 1.08,
    stopHorizon: 0.72, governor: 0.66,
  }),
  ship_wasp: Object.freeze({
    id: 'wasp', translation: 1.92, strafe: 1.68, yawAccel: 1.34, yawBrake: 1.58, yawRate: 1.16,
    stopHorizon: 0.60, governor: 0.52,
  }),
});

export const ENEMY_MOTION_IDENTITY_SCALE = Object.freeze({
  id: 'identity',
  identity: true,
  speed: 1,
  closing: 1,
  yaw: 1,
  yawAccel: 1,
  yawBrake: 1,
  strafe: 1,
  slew: 1,
  turnBeforeBurn: 1,
  track: 1,
  damp: 1,
  accel: 1,
});

const ENEMY_MOTION_SCALE_CACHE = new Map();
let forcedSharedEnemyMotionScale = null;

export function hullIdFromEntity(entity) {
  if (!entity || typeof entity !== 'object') return null;
  const data = entity.data;
  const derived = data && data.derived;
  const id = (data && data.defId)
    || (derived && (derived.shipId || derived.defId))
    || entity.defId
    || null;
  return id == null ? null : String(id);
}

export function resolveFeelEnvelope(hullId, flightClass = null) {
  if (hullId && PLAYER_FEEL_ENVELOPES[hullId]) return PLAYER_FEEL_ENVELOPES[hullId];
  const cls = String(flightClass || '').toLowerCase();
  if (cls && CLASS_FALLBACK[cls]) return CLASS_FALLBACK[cls];
  return IDENTITY;
}

/**
 * Return a cached, non-mutating scaled copy of a propulsion or legacy flight profile.
 * Identity envelopes return the input object.
 */
export function applyFeelEnvelope(profile, hullId, flightClass = null) {
  if (!profile || typeof profile !== 'object') return profile;
  const env = resolveFeelEnvelope(hullId, flightClass);
  if (!env || env.identity) return profile;
  let byEnv = ENVELOPE_CACHE.get(profile);
  if (!byEnv) {
    byEnv = Object.create(null);
    ENVELOPE_CACHE.set(profile, byEnv);
  }
  const cached = byEnv[env.id];
  if (cached) return cached;
  const felt = freezeScaled(scaleProfile(profile, env));
  byEnv[env.id] = felt;
  return felt;
}

/**
 * Enemy maneuver scales, derived from hull feel rows. Wasp is the reference so a Wasp
 * raider keeps the historical global caps (identity) and a heavier hull commits slower.
 * Unknown hulls stay identity — they do not borrow hauler/capital class fallbacks.
 */
export function deriveEnemyMotionScale(hullId, flightClass = null) {
  if (forcedSharedEnemyMotionScale) return forcedSharedEnemyMotionScale;
  const id = hullId == null ? '' : String(hullId);
  const cls = flightClass == null ? '' : String(flightClass);
  const cacheKey = id + '|' + cls;
  const cached = ENEMY_MOTION_SCALE_CACHE.get(cacheKey);
  if (cached) return cached;
  const feel = feelForEnemyHull(id);
  const scale = scaleFromFeel(feel);
  ENEMY_MOTION_SCALE_CACHE.set(cacheKey, scale);
  return scale;
}

/**
 * Test/mutation hook. Pass true (or the identity scale) to force every hull onto one envelope.
 * Pass null/false to restore live derivation. Never call from gameplay.
 */
export function forceSharedEnemyMotionEnvelope(scale = true) {
  if (scale == null || scale === false) {
    forcedSharedEnemyMotionScale = null;
    return null;
  }
  forcedSharedEnemyMotionScale = scale === true ? ENEMY_MOTION_IDENTITY_SCALE : freezeMotionScale(scale);
  return forcedSharedEnemyMotionScale;
}

function feelForEnemyHull(hullId) {
  if (hullId === 'ship_mule') return IDENTITY;
  const alias = hullId ? ENEMY_HULL_FEEL_ALIASES[hullId] : null;
  const own = ENEMY_MOTION_ROWS[alias || hullId];
  if (own) return own;
  if (alias && PLAYER_FEEL_ENVELOPES[alias]) return PLAYER_FEEL_ENVELOPES[alias];
  if (alias && CLASS_FALLBACK[alias]) return CLASS_FALLBACK[alias];
  if (hullId && PLAYER_FEEL_ENVELOPES[hullId]) return PLAYER_FEEL_ENVELOPES[hullId];
  return IDENTITY;
}

function scaleFromFeel(feel) {
  if (!feel || feel.identity) return ENEMY_MOTION_IDENTITY_SCALE;
  const ref = ENEMY_MOTION_ROWS.ship_wasp;
  const speed = ratio(feel.translation, ref.translation);
  const yawAccel = ratio(feel.yawAccel, ref.yawAccel);
  return freezeMotionScale({
    id: feel.id,
    identity: false,
    speed,
    closing: clampNumber(speed * 0.55 + ratio(feel.governor, ref.governor) * 0.45, 0.42, 1.2),
    yaw: ratio(feel.yawRate, ref.yawRate),
    yawAccel,
    yawBrake: ratio(feel.yawBrake, ref.yawBrake),
    strafe: ratio(feel.strafe, ref.strafe),
    slew: yawAccel,
    turnBeforeBurn: yawAccel,
    track: ratio(ref.stopHorizon, feel.stopHorizon),
    damp: ratio(feel.governor, ref.governor),
    accel: speed,
  });
}

function freezeMotionScale(scale) {
  return Object.freeze({
    id: 'identity',
    identity: false,
    speed: 1,
    closing: 1,
    yaw: 1,
    yawAccel: 1,
    yawBrake: 1,
    strafe: 1,
    slew: 1,
    turnBeforeBurn: 1,
    track: 1,
    damp: 1,
    accel: 1,
    ...scale,
  });
}

function ratio(value, reference) {
  const num = Number(value);
  const den = Number(reference);
  if (!(num > 0) || !(den > 0)) return 1;
  return num / den;
}

function scaleProfile(profile, env) {
  const next = { ...profile };
  scaleKeys(next, TRANSLATION_KEYS, env.translation);
  scaleKeys(next, STRAFE_KEYS, env.strafe);
  scaleKeys(next, YAW_ACCEL_KEYS, env.yawAccel);
  scaleKeys(next, YAW_BRAKE_KEYS, env.yawBrake);
  if (Number.isFinite(next.maxYawRate)) next.maxYawRate *= env.yawRate;
  scaleKeys(next, SPOOL_KEYS, env.spool);
  // Out of the field wind a sail hull has only its trim jets, and those are the fight.
  scaleKeys(next, ['trimAccel'], env.trim);
  if (env.yawRiseS && next.maxYawRate > 0 && next.yawAccel > 0) {
    // Stock acceleration can reach full lock in two ticks. Keep the first
    // input immediate, spread the wind-up and retain full aim braking.
    next.yawAccel = Math.min(next.yawAccel, next.maxYawRate / env.yawRiseS);
    next.turnLeadS = env.turnLeadS;
    if (env.coastTimeS) next.coastTimeS = env.coastTimeS;
  }
  if (env.noseStopS && next.maxYawRate > 0 && next.yawBrake > 0) {
    next.yawBrake = Math.min(next.yawBrake, next.maxYawRate / env.noseStopS);
  }
  for (const key of HULL_FEEL_KEYS) if (env[key] !== undefined) next[key] = env[key];
  if (Number.isFinite(next.responseHz)) next.responseHz *= env.translation;
  if (Number.isFinite(next.assistStrength)) next.assistStrength *= env.lateralKill;
  if (Number.isFinite(next.reverseBrake)) next.reverseBrake *= env.translation;
  if (profile.assist && typeof profile.assist === 'object') {
    const assist = { ...profile.assist };
    scaleKeys(assist, ASSIST_HORIZON_KEYS, env.stopHorizon);
    if (Number.isFinite(assist.governorResponseS)) assist.governorResponseS *= env.governor;
    if (Number.isFinite(assist.pilotBrakeHorizonS)) assist.pilotBrakeHorizonS *= env.brakeHorizon;
    if (Number.isFinite(assist.lateralKillFraction)) {
      assist.lateralKillFraction = clampNumber(assist.lateralKillFraction * env.lateralKill, 0, 0.85);
    }
    if (Number.isFinite(assist.settleFloorAccel)) assist.settleFloorAccel *= env.neutralBrake;
    if (Number.isFinite(assist.settleTimeConstantS) && env.neutralBrake > 0) {
      assist.settleTimeConstantS /= env.neutralBrake;
    }
    next.assist = assist;
  }
  return next;
}

function scaleKeys(target, keys, scale) {
  if (!(scale > 0) || scale === 1) return;
  for (const key of keys) {
    if (Number.isFinite(target[key])) target[key] *= scale;
  }
}

function freezeEnv(env) {
  return Object.freeze({
    identity: false,
    translation: 1,
    strafe: 1,
    yawAccel: 1,
    yawBrake: 1,
    yawRate: 1,
    lateralKill: 1,
    stopHorizon: 1,
    governor: 1,
    brakeHorizon: 1,
    neutralBrake: 1,
    spool: 1,
    trim: 1,
    ...env,
  });
}

function freezeScaled(profile) {
  if (profile.assist && typeof profile.assist === 'object') Object.freeze(profile.assist);
  return Object.freeze(profile);
}

