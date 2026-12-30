// SpaceFace Flight V3 — propulsion catalog and profile resolution.
//
// Coordinate convention: gameplay lies on XZ, +Y is up, +X is ship-forward at yaw 0.

import { positive } from '../math.js';
import { hullFeelOf } from '../../data/hullFeel.js';
import { hullIdFromEntity } from '../../data/flightFeelEnvelopes.js';

export const PROPULSION_SCHEMA_VERSION = 1;

export const DRIVE_FAMILIES = Object.freeze({
  REACTION: 'reaction',              // force-limited, momentum-conserving thrusters
  GRAVIMETRIC: 'gravimetric',        // target-velocity field drive, hard envelope
  PULSE_PLATE: 'pulse_plate',        // discrete high-impulse Orion-like plate drive
  TORCH: 'torch',                    // high-acceleration axial drive with spool + heat
  SAIL: 'field_sail',                // low-force environmental / magnetic sail
});

const INF = Number.POSITIVE_INFINITY;
const DRIVE_FAMILY_SET = new Set(Object.values(DRIVE_FAMILIES));
const DERIVED_RUNTIME_PROFILE_CACHE = new WeakMap();
const PLAYER_TRANSLATION_PROFILE_CACHE = new WeakMap();
// Cruise-phase derivations are pure functions of the base profile; cached so the player's
// flight tick does not allocate a fresh profile every step while cruising or stumbling.
const CRUISE_PROFILE_CACHE = new WeakMap();

/**
 * Player-only translation feel. The ship reaches its existing speed ceiling sooner and
 * kills speed sooner; top speed stays on the authored drive. Cached per frozen
 * profile so a flight tick does not allocate.
 */
export const PLAYER_TRANSLATION_RESPONSIVENESS = 1.15;

/**
 * Player-only yaw authority (Gap Report F3): acceleration and braking double so the nose
 * answers the stick, while the yaw-rate ceiling stays authored — a nimble helm, not a
 * faster spin. Applied to player craft only; NPCs keep the authored drive values.
 */
export const PLAYER_YAW_AUTHORITY = 2;

/**
 * External profile scalers — a run-modifier seam. Core cannot reach gameplay
 * ledgers, so a system-side owner (src/systems/playerDriveModifiers.js) registers a
 * pure `(profile, entity, state) -> profile` hook; resolvers apply every scaler
 * to the resolved profile AFTER merge and translation feel, before cruise
 * derivation. A scaler that returns the input profile allocates nothing.
 */
const PROPULSION_SCALERS = [];
const NPC_SCALERS = [];

export function registerPropulsionScaler(scaler, { playerOnly = false } = {}) {
  if (typeof scaler !== 'function' || PROPULSION_SCALERS.includes(scaler)) return;
  PROPULSION_SCALERS.push(scaler);
  if (!playerOnly) NPC_SCALERS.push(scaler);
}

const TRANSLATION_ACCEL_KEYS = Object.freeze([
  'mainAccel',
  'reverseAccel',
  'strafeAccel',
  'brakeAccel',
  'brakeStrafeAccel',
  'maxAccel',
  'maxBrakeAccel',
  'rcsForwardAccel',
  'rcsReverseAccel',
  'rcsStrafeAccel',
  'fieldAccel',
  'trimAccel',
]);

// Responsiveness shrinks RESPONSE horizons only (governor catch-up, pilot brake bite).
// The settle horizons (stopHorizonS / driftStopHorizonS) stay authored: shrinking them is
// what turned an off-throttle release into braking (Gap Report F1).
const ASSIST_HORIZON_KEYS = Object.freeze([
  'governorResponseS',
  'pilotBrakeHorizonS',
]);

const DEFAULT_PILOT_BRAKE_HORIZON_S = 0.72;

/**
 * Canonical drive definitions. Values are gameplay-scale world units, not claims
 * about real-world engine performance. The physics contract is nevertheless real:
 * force changes momentum, mass matters, and a reaction drive has no hidden drag or
 * terminal velocity.
 */
export const PROPULSION_PROFILES = Object.freeze({
  drive_reaction_s: freezeProfile({
    id: 'drive_reaction_s',
    family: DRIVE_FAMILIES.REACTION,
    label: 'Vector Reaction Drive S',
    mainAccel: 124,
    reverseAccel: 96,
    strafeAccel: 86,
    yawAccel: 12,
    yawBrake: 18,
    maxYawRate: 3.1,
    boostAccelMult: 2.15,
    boostSpeedMult: 2.0,
    solverSpeedLimit: INF,
    precisionSpeed: 125,
    combatSpeed: 210,
    travelCeiling: 472.5,
    assist: {
      settleTimeConstantS: 10,
      settleFloorAccel: 2.0,
      lateralKillFraction: 0.36,
      commandedAxisDamping: 0.08,
      stopHorizonS: 2.20,
      driftStopHorizonS: 7.5,
      deadSpeed: 0.18,
      deadInput: 0.025,
      governorResponseS: 0.26,
      overspeedBrakeFraction: 0.28,
    },
    resources: {
      energyPerAccel: 0.010,
      heatPerAccel: 0.014,
      boostHeatMult: 1.9,
      coolingPerS: 3.2,
    },
  }),

  drive_reaction_m: freezeProfile({
    id: 'drive_reaction_m',
    family: DRIVE_FAMILIES.REACTION,
    label: 'Vector Reaction Drive M',
    mainAccel: 100,
    reverseAccel: 78,
    strafeAccel: 68,
    yawAccel: 8.8,
    yawBrake: 14,
    maxYawRate: 2.45,
    boostAccelMult: 2.05,
    boostSpeedMult: 2.0,
    solverSpeedLimit: INF,
    precisionSpeed: 115,
    combatSpeed: 195,
    travelCeiling: 438.75,
    assist: {
      settleTimeConstantS: 12,
      settleFloorAccel: 1.5,
      lateralKillFraction: 0.32,
      commandedAxisDamping: 0.07,
      stopHorizonS: 4.0,
      driftStopHorizonS: 8.5,
      deadSpeed: 0.20,
      deadInput: 0.025,
      governorResponseS: 0.30,
      overspeedBrakeFraction: 0.24,
    },
    resources: {
      energyPerAccel: 0.009,
      heatPerAccel: 0.012,
      boostHeatMult: 1.8,
      coolingPerS: 3.0,
    },
  }),

  drive_reaction_l: freezeProfile({
    id: 'drive_reaction_l',
    family: DRIVE_FAMILIES.REACTION,
    label: 'Vector Reaction Drive L',
    mainAccel: 60,
    reverseAccel: 40,
    strafeAccel: 28,
    yawAccel: 4.3,
    yawBrake: 7.0,
    maxYawRate: 1.38,
    boostAccelMult: 1.85,
    boostSpeedMult: 2.0,
    solverSpeedLimit: INF,
    precisionSpeed: 92,
    combatSpeed: 170,
    travelCeiling: 382.5,
    assist: {
      settleTimeConstantS: 15,
      settleFloorAccel: 1.2,
      lateralKillFraction: 0.27,
      commandedAxisDamping: 0.05,
      stopHorizonS: 3.10,
      driftStopHorizonS: 10.0,
      deadSpeed: 0.24,
      deadInput: 0.025,
      governorResponseS: 0.42,
      overspeedBrakeFraction: 0.16,
    },
    resources: {
      energyPerAccel: 0.008,
      heatPerAccel: 0.010,
      boostHeatMult: 1.7,
      coolingPerS: 2.5,
    },
  }),

  drive_gravimetric_s: freezeProfile({
    id: 'drive_gravimetric_s',
    family: DRIVE_FAMILIES.GRAVIMETRIC,
    label: 'Gravimetric Vector Drive S',
    maxSpeed: 168,
    boostMaxSpeed: 245,
    maxAccel: 160,
    maxBrakeAccel: 190,
    responseHz: 4.8,
    yawAccel: 10,
    yawBrake: 14,
    maxYawRate: 2.75,
    solverSpeedLimit: 550,
    travelCeiling: 252,
    resources: {
      idleEnergyPerS: 0.35,
      energyPerAccel: 0.026,
      heatPerAccel: 0.023,
      coolingPerS: 4.0,
    },
  }),

  // TUNE-2 — the mid field drive is rated for a hull that HAULS. It entered the catalog at
  // accel 120 / brake 142: on its reference hull that out-pushed the 18 t starter (100), so the
  // 80 t Bastion and the 150 t Warden out-accelerated the ship the player learns in, which is the
  // exact inversion of the owner's law (mass decides who moves; a heavy ship hauls). The pair is
  // scaled together to 92 / 109 so the drive keeps its authored 1.18 brake:accel ratio — the field
  // still plants harder than it pulls, it just plants a heavy ship — and the shared hull-shape law
  // then steps the Warden down again (79.5) for its extra 70 t. Turn values are untouched: a
  // gunship still aims like a gunship, it just does not launch like a fighter.
  drive_gravimetric_m: freezeProfile({
    id: 'drive_gravimetric_m',
    family: DRIVE_FAMILIES.GRAVIMETRIC,
    label: 'Gravimetric Vector Drive M',
    maxSpeed: 150,
    boostMaxSpeed: 215,
    maxAccel: 92,
    maxBrakeAccel: 109,
    responseHz: 4.1,
    yawAccel: 6,
    yawBrake: 10,
    maxYawRate: 1.75,
    solverSpeedLimit: 480,
    travelCeiling: 225,
    resources: {
      idleEnergyPerS: 0.55,
      energyPerAccel: 0.024,
      heatPerAccel: 0.020,
      coolingPerS: 3.6,
    },
  }),

  // The saucer's inertialess field drive (design/FLYING_SAUCER_DESIGN.md): a gravimetric
  // envelope tuned so far past the fleet that the hull reads as inertia-free — right-angle
  // turns inside ~0.3 s and a 340→0 stop in a fraction of a second. The field drive's boost
  // envelope is its cheat code: the whole hull hard-sprints near three times cruise inside
  // the solver's own ceiling. There is no assist object because the servo IS the assist.
  drive_inertialess_s: freezeProfile({
    id: 'drive_inertialess_s',
    family: DRIVE_FAMILIES.GRAVIMETRIC,
    label: 'Inertialess Field Drive S',
    maxSpeed: 240,
    boostMaxSpeed: 420,
    maxAccel: 280,
    maxBrakeAccel: 380,
    responseHz: 8,
    yawAccel: 16,
    yawBrake: 24,
    maxYawRate: 3.4,
    solverSpeedLimit: 700,
    // Restored: the design doc's authored 420 (design/FLYING_SAUCER_DESIGN.md). Cross-map travel
    // is not a combat-derived number, so the combat rescale must not move it.
    travelCeiling: 420,
    resources: {
      idleEnergyPerS: 0.9,
      energyPerAccel: 0.034,
      heatPerAccel: 0.028,
      coolingPerS: 7.0,
    },
  }),

  drive_pulse_plate_m: freezeProfile({
    id: 'drive_pulse_plate_m',
    family: DRIVE_FAMILIES.PULSE_PLATE,
    label: 'Medusa Pulse Plate M',
    rcsForwardAccel: 31,
    rcsReverseAccel: 23,
    rcsStrafeAccel: 18,
    yawAccel: 7.5,
    yawBrake: 9.5,
    maxYawRate: 1.95,
    minChargeS: 0.14,
    maxChargeS: 2.2,
    baseImpulseDv: 32,
    maxImpulseDv: 235,
    chargeCurve: 1.75,
    fireAlignmentRad: 0.10,
    flipBurnLeadS: 0.15,
    pulseCooldownS: 0.34,
    solverSpeedLimit: INF,
    precisionSpeed: 55.5,
    combatSpeed: 185,
    // Cross-map travel is its own authored axis (D5): combat got tighter in SWARM-TUNE-1, transit
    // did not. Keep this at the pre-tune value so a halved combat cruise does not halve the map.
    travelCeiling: 715,
    resources: {
      energyPerChargeS: 2.0,
      heatPerChargeS: 8.5,
      heatPerPulse: 18,
      coolingPerS: 2.2,
    },
  }),

  drive_torch_l: freezeProfile({
    id: 'drive_torch_l',
    family: DRIVE_FAMILIES.TORCH,
    label: 'Open-Cycle Torch Drive L',
    mainAccel: 100,
    reverseAccel: 31,
    strafeAccel: 14,
    yawAccel: 5.2,
    yawBrake: 7.0,
    maxYawRate: 1.45,
    spoolUpS: 2.8,
    spoolDownS: 1.6,
    ignitionFloor: 0.18,
    boostAccelMult: 1.55,
    boostSpeedMult: 2.0,
    solverSpeedLimit: INF,
    precisionSpeed: 55,
    combatSpeed: 200,
    // Travel is its own authored axis (D5): cross-map transit is a fixed distance in world units,
    // so a combat retune must not shrink the map. 1120 is the authored absolute; the tuned combat
    // cruise (200) only makes the burn read larger, which is the torch's identity.
    travelCeiling: 1120,
    resources: {
      idleFuelPerS: 0.02,
      fuelPerAccel: 0.018,
      heatPerAccel: 0.035,
      coolingPerS: 1.8,
    },
  }),

  drive_torch_xl: freezeProfile({
    id: 'drive_torch_xl',
    family: DRIVE_FAMILIES.TORCH,
    label: 'Capital Open-Cycle Torch Drive XL',
    mainAccel: 48,
    reverseAccel: 24,
    strafeAccel: 10,
    yawAccel: 1.8,
    yawBrake: 2.5,
    maxYawRate: 0.65,
    spoolUpS: 3.5,
    spoolDownS: 2.0,
    ignitionFloor: 0.18,
    boostAccelMult: 1.45,
    boostSpeedMult: 2.0,
    solverSpeedLimit: INF,
    precisionSpeed: 35,
    combatSpeed: 140,
    // Travel is its own axis: the capital torch keeps its authored 980 so the heaviest hulls do
    // not take twice as long to cross the map because their combat cruise was tightened.
    travelCeiling: 980,
    resources: {
      idleFuelPerS: 0.03,
      fuelPerAccel: 0.024,
      heatPerAccel: 0.045,
      coolingPerS: 1.5,
    },
  }),

  drive_field_sail_m: freezeProfile({
    id: 'drive_field_sail_m',
    family: DRIVE_FAMILIES.SAIL,
    label: 'Magnetoplasma Field Sail M',
    fieldAccel: 65,
    trimAccel: 16,
    yawAccel: 5.2,
    yawBrake: 8.0,
    maxYawRate: 1.6,
    deploymentS: 2.5,
    collapseS: 0.9,
    solverSpeedLimit: INF,
    precisionSpeed: 87,
    combatSpeed: 165,
    // TUNE-3 — travel is its own authored axis (D5), and the sail's identity is LONG-RANGE CRUISE:
    // it is the slowest hull in a knife fight and one of the fastest to cross a map. 300 is
    // authored here, not derived: 1.82x this drive's own 165 combat cruise and 1.43x the fastest
    // combat cruise in the catalogue (reaction S, 210), so a sail ship out-travels every drive's
    // fight speed while a torch still out-travels it by miles (D5 ship identity). Do not rescale it
    // with combatSpeed — that is exactly what put the sail at 190 next to a 165 fight and took the
    // long-range identity away from the one hull (the Ranger surveyor) that exists for it.
    travelCeiling: 300,
    resources: {
      idleEnergyPerS: 0.08,
      heatPerAccel: 0.004,
      coolingPerS: 2.8,
    },
  }),
});

// Per-entity memo for the partial-authored merge below. The merge itself depends only on
// (authored, base); both are stored and compared by reference, so a fitting rewrite or a role/mass
// re-inference invalidates cleanly. The win is a stable profile identity per tick: callers stop
// paying three spread objects, and downstream WeakMap caches (player feel, cruise) finally hit.
const MERGED_PROFILE_CACHE = new WeakMap();

const ROLE_DEFAULTS = Object.freeze({
  starter: 'drive_reaction_m',
  scout: 'drive_reaction_s',
  fighter: 'drive_reaction_s',
  interceptor: 'drive_reaction_s',
  multirole: 'drive_reaction_m',
  mining: 'drive_reaction_m',
  miner: 'drive_reaction_m',
  freighter: 'drive_reaction_l',
  hauler: 'drive_reaction_l',
  frigate: 'drive_reaction_l',
  capital: 'drive_torch_l',
  cruiser: 'drive_torch_l',
});

const ROLE_PROFILES = Object.entries(ROLE_DEFAULTS).map(([needle, id]) => [needle, PROPULSION_PROFILES[id]]);

/** Resolve an entity's authored propulsion profile without mutating it. */
export function resolvePropulsionProfile(entity, state = null) {
  const derived = entity && entity.data && entity.data.derived;
  const authored =
    (entity && entity.propulsion) ||
    (entity && entity.flightModel && entity.flightModel.propulsion) ||
    (derived && derived.propulsion) ||
    null;

  let profile = null;
  let completeDerivedProfile = false;
  if (authored && typeof authored === 'object') {
    // ships.js publishes a complete, frozen derived profile once per fitting/mass recompute. Reuse
    // it directly: rebuilding three spread objects on every flight tick would turn an upgrade into
    // a steady heap/GC tax. Partial authored profiles still take the merge path below.
    const completeDerived = derived
      && authored === derived.propulsion
      && authored.schemaVersion === PROPULSION_SCHEMA_VERSION
      && PROPULSION_PROFILES[authored.id]
      && Number.isFinite(authored.travelCeiling);
    if (completeDerived) {
      profile = hydrateDerivedRuntimeProfile(authored);
      completeDerivedProfile = true;
    } else {
      const base = authored.id && PROPULSION_PROFILES[authored.id]
        ? PROPULSION_PROFILES[authored.id]
        : inferProfile(entity);
      let entry = MERGED_PROFILE_CACHE.get(entity);
      if (!entry || entry.authored !== authored || entry.base !== base) {
        entry = {
          authored,
          base,
          profile: normalizeProfile({
            ...base,
            ...authored,
            resources: { ...(base.resources || {}), ...(authored.resources || {}) },
            assist: { ...(base.assist || {}), ...(authored.assist || {}) },
          }),
        };
        MERGED_PROFILE_CACHE.set(entity, entry);
      }
      profile = entry.profile;
    }
  }

  const isPilot = !!(state && entity && entity.id === state.playerId);
  if (!profile) {
    const driveId = entity?.driveId || derived?.driveId || entity?.data?.driveId;
    if (driveId) profile = PROPULSION_PROFILES[driveId];
  }
  if (isPilot && (!profile || completeDerivedProfile)) {
    const override = state.settings?.gameplay?.flightLabDrive;
    if (override && PROPULSION_PROFILES[override]) profile = PROPULSION_PROFILES[override];
  }
  if (!profile) profile = inferProfile(entity);
  if (isPilot || entity?.isPlayer === true) {
    profile = withHullSpeed(withPlayerTranslationFeel(profile), hullFeelOf(hullIdFromEntity(entity)));
  }

  // Select on live pilot identity. Transferring the helm changes the next read.
  const scalers = isPilot ? PROPULSION_SCALERS : NPC_SCALERS;
  for (let i = 0; i < scalers.length; i++) {
    const scale = scalers[i];
    profile = scale(profile, entity, state) || profile;
  }

  // Cruise engagement multipliers (spec2/02 §1): player only.
  if (isPilot) {
    const c = state.player && state.player.cruise;
    if (c && c.phase === 'cruising') return cachedDerivedProfile(CRUISE_PROFILE_CACHE, profile, cruisingProfile);
  }
  return profile;
}

function cachedDerivedProfile(cache, profile, derive) {
  let derived = cache.get(profile);
  if (!derived) {
    derived = Object.freeze(derive(profile));
    cache.set(profile, derived);
  }
  return derived;
}

function cruisingProfile(profile) {
  return {
    ...profile,
    maxSpeed: Number.isFinite(profile.maxSpeed) ? profile.maxSpeed * 4.0 : profile.maxSpeed,
    mainAccel: Number.isFinite(profile.mainAccel) ? profile.mainAccel * 2.5 : profile.mainAccel,
    maxAccel: Number.isFinite(profile.maxAccel) ? profile.maxAccel * 2.5 : profile.maxAccel,
    maxYawRate: Number.isFinite(profile.maxYawRate) ? profile.maxYawRate * 0.25 : profile.maxYawRate,
    yawAccel: Number.isFinite(profile.yawAccel) ? profile.yawAccel * 0.25 : profile.yawAccel,
    yawBrake: Number.isFinite(profile.yawBrake) ? profile.yawBrake * 0.25 : profile.yawBrake,
  };
}

/**
 * The hull's governed combat speed — the speed the assisted governor actually holds the ship at
 * (`applySpeedGovernor`'s `baseCap` at full throttle), independent of how far the throttle is open.
 *
 * This is the reference PRESENTATION must key to. `entity.maxSpeed` is the LEGACY derived stat
 * (`src/systems/ships.js`: engine topSpeed x SPEED_SCALE x handling x speedMass); it does not move
 * with this catalog. It reads ~172 for the starter, whose governed cruise is 195, so a camera keyed
 * to it saturates its frame far above the speed the ship actually fights at, and the frame closes
 * exactly where the fight happens (FEEL_CONTRACT B3).
 */
export function resolveGovernedCombatSpeed(entity, state = null, fallback = 0) {
  const direct = entity && entity.combatSpeed;
  if (Number.isFinite(direct) && direct > 0) return direct;
  const profile = resolvePropulsionProfile(entity, state);
  const combat = profile && profile.combatSpeed;
  if (Number.isFinite(combat) && combat > 0) return combat;
  const top = profile && profile.maxSpeed;
  if (Number.isFinite(top) && top > 0) return top;
  return Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
}

export function getPropulsionProfile(id) {
  return PROPULSION_PROFILES[id] || null;
}

export function normalizeProfile(profile) {
  // Identity fast path: an object already stamped with the current schema version and a valid
  // family/id/label/solverSpeedLimit is by construction normalized — normalizeProfile is
  // idempotent, so re-spreading it (stepPropulsion does this every tick) buys nothing.
  if (profile
    && profile.schemaVersion === PROPULSION_SCHEMA_VERSION
    && typeof profile.id === 'string'
    && typeof profile.label === 'string'
    && (Number.isFinite(profile.solverSpeedLimit) || profile.solverSpeedLimit === INF)
    && DRIVE_FAMILY_SET.has(profile.family)) {
    return profile;
  }
  const family = DRIVE_FAMILY_SET.has(profile && profile.family)
    ? profile.family
    : DRIVE_FAMILIES.REACTION;
  const out = {
    schemaVersion: PROPULSION_SCHEMA_VERSION,
    id: String((profile && profile.id) || 'drive_custom'),
    label: String((profile && profile.label) || 'Custom Drive'),
    family,
    ...profile,
  };
  if (!Number.isFinite(out.solverSpeedLimit) && out.solverSpeedLimit !== INF) out.solverSpeedLimit = INF;
  return out;
}

function hydrateDerivedRuntimeProfile(profile) {
  let hydrated = DERIVED_RUNTIME_PROFILE_CACHE.get(profile);
  if (hydrated) return hydrated;
  // ships.js keeps its derived descriptor serializable by omitting the unbounded Infinity sentinel.
  // Normalize once per immutable descriptor, then reuse the runtime shape on every flight tick.
  hydrated = Object.freeze(normalizeProfile(profile));
  DERIVED_RUNTIME_PROFILE_CACHE.set(profile, hydrated);
  return hydrated;
}

// Only the role match is static. Unknown roles still select by live mass.
const ROLE_MATCHES = new Map();
function inferProfile(entity) {
  const role = entity?.flightClass || entity?.data?.role || entity?.data?.flightClass;
  if (role) {
    const key = String(role);
    let match = ROLE_MATCHES.get(key);
    if (match === undefined) {
      const text = key.toLowerCase();
      match = ROLE_PROFILES.find(([needle]) => text.includes(needle))?.[1] ?? null;
      if (ROLE_MATCHES.size < 128) ROLE_MATCHES.set(key, match);
    }
    if (match) return match;
  }
  const mass = positive(entity && entity.mass, 18);
  if (mass < 24) return PROPULSION_PROFILES.drive_reaction_s;
  if (mass > 85) return PROPULSION_PROFILES.drive_reaction_l;
  return PROPULSION_PROFILES.drive_reaction_m;
}

function freezeProfile(profile) {
  const normalized = normalizeProfile(profile);
  if (normalized.assist) Object.freeze(normalized.assist);
  if (normalized.resources) Object.freeze(normalized.resources);
  return Object.freeze(normalized);
}

function withPlayerTranslationFeel(profile) {
  if (!profile) return profile;
  let felt = PLAYER_TRANSLATION_PROFILE_CACHE.get(profile);
  if (felt) return felt;
  felt = freezeProfile(applyPlayerYawAuthority(applyTranslationResponsiveness(profile)));
  PLAYER_TRANSLATION_PROFILE_CACHE.set(profile, felt);
  return felt;
}

const HULL_SPEED_KEYS = Object.freeze(['combatSpeed', 'maxSpeed', 'precisionSpeed', 'reverseMaxSpeed']);
const HULL_SPEED_PROFILE_CACHE = new WeakMap();

/** The pilot's own cruise and boost ceiling for this hull (src/data/hullFeel.js). Upgrades multiply after. */
function withHullSpeed(profile, card) {
  if (!profile || !card) return profile;
  let byCard = HULL_SPEED_PROFILE_CACHE.get(profile);
  if (!byCard) HULL_SPEED_PROFILE_CACHE.set(profile, byCard = new Map());
  let felt = byCard.get(card);
  if (felt) return felt;
  felt = { ...profile, boostSpeedMult: card.boostTop };
  for (const key of HULL_SPEED_KEYS) {
    if (Number.isFinite(felt[key])) felt[key] *= card.cruise;
  }
  byCard.set(card, Object.freeze(felt));
  return felt;
}

/** Double yaw acceleration and braking for player craft; the rate ceiling is untouched. */
export function applyPlayerYawAuthority(profile, scale = PLAYER_YAW_AUTHORITY) {
  if (!profile || !(scale > 0) || scale === 1) return profile;
  const next = { ...profile };
  for (const key of ['yawAccel', 'yawBrake', 'angularAccel', 'angularBrake']) {
    if (Number.isFinite(next[key])) next[key] *= scale;
  }
  return next;
}

/** Scale translation authority and shrink stop horizons by the same factor. */
export function applyTranslationResponsiveness(profile, scale = PLAYER_TRANSLATION_RESPONSIVENESS) {
  if (!profile || !(scale > 0) || scale === 1) return profile;
  const next = { ...profile };
  for (const key of TRANSLATION_ACCEL_KEYS) {
    if (Number.isFinite(next[key])) next[key] *= scale;
  }
  if (Number.isFinite(next.responseHz)) next.responseHz *= scale;
  const assist = { ...(profile.assist || {}) };
  const horizonScale = 1 / scale;
  for (const key of ASSIST_HORIZON_KEYS) {
    if (Number.isFinite(assist[key])) assist[key] *= horizonScale;
  }
  if (!Number.isFinite(assist.pilotBrakeHorizonS)) {
    assist.pilotBrakeHorizonS = DEFAULT_PILOT_BRAKE_HORIZON_S * horizonScale;
  }
  next.assist = assist;
  return next;
}

