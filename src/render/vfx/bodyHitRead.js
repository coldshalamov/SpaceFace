// OVH-06b — the body that was hit carries the read (03_COMBAT §6.1, §7; ruling R10).
//
// Pure, presentation-only decisions for "every hit reads on the hull it lands on". No THREE, no
// pools, no sim reads, no state.rng and no Math.random: every number is a pure function of an
// entity id, a tick or sim-second, and a salt, so the same moment draws the same picture and
// fifty hits a second cost fifty array scans and zero allocations.
//
//   bodyDamageTier     — the 60 / 30 / 10 % hull ladder, independent of port failures;
//   hitFlashLevel      — the two-frame emissive flash curve on the struck hull, reduced-flash dimmed;
//   createHitFlashBook — fixed-slot per-entity flash timers (a per-instance uniform's source);
//   plumeStutter       — the drive's flicker (tier 2) and cut-out stutter (tier 3);
//   lampFlicker        — running-light / hull-lamp flicker for a damaged or helm-less body;
//   reflectAxis        — a shot's reflection off the surface it struck (the spark spray axis);
//   seed01 / seedSigned— deterministic presentation seeds from ids and ticks.

import { IMPACT_CHAIN } from '../../data/killBeat.js';

export const BODY_TIER_CLEAN = 0;
export const BODY_TIER_SMOKE = 1;   // <= 60 % hull: a smoke trail
export const BODY_TIER_SPARKS = 2;  // <= 30 % hull: critical contour
export const BODY_TIER_FIRE = 3;    // <= 10 % hull: deep critical

export const BODY_TIER_FRACTIONS = Object.freeze([0.6, 0.3, 0.1]);

/** Hull fraction to tier. A dead or unknown hull reads as clean here; death has its own owner. */
export function bodyDamageTier(hull, hullMax) {
  const max = Number(hullMax);
  const now = Number(hull);
  if (!(max > 0) || !Number.isFinite(now) || now <= 0) return BODY_TIER_CLEAN;
  const frac = now / max;
  if (frac <= BODY_TIER_FRACTIONS[2]) return BODY_TIER_FIRE;
  if (frac <= BODY_TIER_FRACTIONS[1]) return BODY_TIER_SPARKS;
  if (frac <= BODY_TIER_FRACTIONS[0]) return BODY_TIER_SMOKE;
  return BODY_TIER_CLEAN;
}

/**
 * The named hull states the ship-body drivers (shipDamage.js, kestrelDamage.js) present, folded
 * onto the one ladder above — there is no second threshold table. Mapping:
 *   frac <= 0        -> 'destruction' (checked first: bodyDamageTier reads a dead hull as clean,
 *                       and destruction is terminal — the entity-death path owns the breakup)
 *   tier FIRE/SPARKS -> 'critical'    (<= 30 %: severe body cue — shed parts, dead lamps, plume
 *                       stutter; the old critical band opened at <25 %)
 *   tier SMOKE       -> 'damaged'     (30–60 %: moderate body cue — displaced armor, flickering
 *                       lamps; the old damaged band opened at <50 %)
 *   tier CLEAN       -> 'operational' (> 60 %: no body damage cue)
 * The old 'stressed' state (50–75 %, visually identical to operational) is retired: the smoke
 * tier carries the first body cue instead. Particle rates stay with tierEmitRates below.
 */
export function bodyDamageStateName(hullFrac) {
  if (hullFrac <= 0) return 'destruction';
  const tier = bodyDamageTier(hullFrac, 1);
  if (tier >= BODY_TIER_SPARKS) return 'critical';
  if (tier >= BODY_TIER_SMOKE) return 'damaged';
  return 'operational';
}

/** At most this many damaged hulls emit smoke/sparks/fire at once — the ones nearest the camera. */
export const DAMAGE_EMIT_CAP = 12;

// ---- seeds -----------------------------------------------------------------------------------

/** Integer hash of (id, tick, salt) -> [0, 1). Same inputs, same number, on every machine. */
export function seed01(id, tick = 0, salt = 0) {
  let h = 2166136261 >>> 0;
  const s = typeof id === 'string' ? id : String(id);
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  h = Math.imul(h ^ (tick | 0), 2246822519) >>> 0;
  h = Math.imul(h ^ (salt | 0), 3266489917) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}

export function seedSigned(id, tick = 0, salt = 0) {
  return seed01(id, tick, salt) * 2 - 1;
}

// ---- the two-frame flash -----------------------------------------------------------------------

export const HIT_FLASH_S = IMPACT_CHAIN.flashEndS;
/** Reduced flashing keeps the hit readable (a dim, slightly longer glint) and never strobes. */
export const HIT_FLASH_REDUCED_SCALE = 0.28;
export const HIT_FLASH_REDUCED_S = IMPACT_CHAIN.reducedFlashEndS;

/**
 * Emissive boost on the struck hull, 0..1, from the age of the last hit.
 * Normal: full on both frames, then gone. Reduced flash: a low, smooth, longer glint.
 */
export function hitFlashLevel(ageS, strength = 1, reducedFlash = false) {
  if (!(ageS >= IMPACT_CHAIN.contactS)) return 0;
  const k = strength < 0 ? 0 : strength > 1 ? 1 : strength;
  if (reducedFlash) {
    if (ageS >= HIT_FLASH_REDUCED_S) return 0;
    return HIT_FLASH_REDUCED_SCALE * k * (1 - ageS / HIT_FLASH_REDUCED_S);
  }
  return ageS < HIT_FLASH_S ? k : 0;
}

export const HIT_TONE_PLAYER = 0;
export const HIT_TONE_ARMOR = 1;
export const HIT_TONE_HULL = 2;
const STRUCK_HULL_REST = 0.12;
/** Linear light of a struck spot, by tone. */
export const STRIKE_COLORS = Object.freeze([
  Object.freeze([1, 0.82, 0.55]), Object.freeze([1, 0.64, 0.15]), Object.freeze([1, 0.095, 0.037]),
]);

/**
 * Fixed-capacity flash timers. Index on hit so each displayed hull can read
 * its own life without scanning the entire impact ring every frame.
 *
 * A hit that knows where it landed keeps that spot, `{ x, z, r, tone }`: the offset from the hull's
 * centre on the table, how wide it glows, and whose hit it was. The struck plates take the strong
 * flash (`strike`) and the rest of the hull only a faint one.
 */
export function createHitFlashBook(capacity = 64) {
  const ids = new Array(capacity).fill(null);
  const generations = new Array(capacity);
  const slots = new Map();
  const born = new Float64Array(capacity).fill(-1e9);
  const power = new Float32Array(capacity);
  const seen = new Uint8Array(capacity);
  const spotX = new Float32Array(capacity);
  const spotZ = new Float32Array(capacity);
  const spotR = new Float32Array(capacity);
  const spotTone = new Uint8Array(capacity);
  let cursor = 0;
  return {
    capacity,
    noteHit(id, now, strength = 1, generation = null, spot = null) {
      if (id == null) return;
      let slot = slots.get(id);
      if (slot === undefined) {
        // Prefer a dead slot, else the oldest.
        let oldest = 0;
        for (let i = 0; i < capacity; i += 1) {
          if (ids[i] == null) { oldest = i; break; }
          if (born[i] < born[oldest]) oldest = i;
        }
        slot = oldest;
        cursor = slot;
        if (ids[slot] != null) slots.delete(ids[slot]);
        ids[slot] = id;
        slots.set(id, slot);
      }
      generations[slot] = generation;
      born[slot] = now;
      power[slot] = strength;
      seen[slot] = 0;
      spotR[slot] = spot && spot.r > 0 ? spot.r : 0;
      if (spotR[slot]) { spotX[slot] = spot.x; spotZ[slot] = spot.z; spotTone[slot] = spot.tone; }
    },
    /** The struck spot of the hit `level` is showing, written into `out`; false when it has none. */
    strike(id, level, reducedFlash, out) {
      const slot = level > 0 ? slots.get(id) : undefined;
      if (slot === undefined || !spotR[slot]) return false;
      out.x = spotX[slot]; out.z = spotZ[slot]; out.r = spotR[slot]; out.tone = spotTone[slot];
      // Reduced flash never puts the spot above what the whole hull shows.
      out.power = reducedFlash ? level : level / STRUCK_HULL_REST;
      return true;
    },
    level(id, now, reducedFlash = false, generation = null) {
      const slot = slots.get(id);
      if (slot === undefined || (generation != null && generations[slot] != null && generations[slot] !== generation)) return 0;
      const age = now - born[slot];
      if (age < 0) { ids[slot] = null; slots.delete(id); return 0; }
      let out = hitFlashLevel(age, power[slot], reducedFlash);
      // A slow frame must still show the flash once: the first read after a hit never returns 0.
      if (out === 0 && seen[slot] === 0) out = hitFlashLevel(IMPACT_CHAIN.contactS, power[slot], reducedFlash);
      if (out > 0) seen[slot] = 1;
      if (spotR[slot]) out *= STRUCK_HULL_REST;
      if (out === 0 && age > HIT_FLASH_REDUCED_S + 0.05) { ids[slot] = null; slots.delete(id); }
      return out;
    },
    clear() { ids.fill(null); born.fill(-1e9); cursor = 0; slots.clear(); },
    /** Slots currently holding an entity; 0 lets a caller skip its whole pass. */
    get occupied() { return slots.size; },
    get lastSlot() { return cursor; },
    live(now) {
      let n = 0;
      for (let i = 0; i < capacity; i += 1) if (ids[i] != null && now - born[i] < HIT_FLASH_REDUCED_S) n += 1;
      return n;
    },
  };
}

// ---- spark spray -------------------------------------------------------------------------------

/**
 * Reflect the shot's travel axis (ax, az) off the surface normal (nx, nz). Writes a unit vector
 * into `out` ({x, z}) and returns it. A degenerate normal returns the reversed travel axis.
 */
export function reflectAxis(ax, az, nx, nz, out) {
  const al = Math.hypot(ax, az) || 1;
  const nl = Math.hypot(nx, nz);
  const tx = ax / al;
  const tz = az / al;
  if (nl < 1e-6) { out.x = -tx; out.z = -tz; return out; }
  const ux = nx / nl;
  const uz = nz / nl;
  const dot = tx * ux + tz * uz;
  let rx = tx - 2 * dot * ux;
  let rz = tz - 2 * dot * uz;
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl; rz /= rl;
  out.x = rx; out.z = rz;
  return out;
}

// ---- drive and lamps ---------------------------------------------------------------------------

/**
 * Drive multiplier 0..1. Tier 2: a quick flicker that never drops below 0.55. Tier 3: a stutter,
 * gated bursts that cut the drive to 0.12 about a third of the time. Reduced flash dims the swing
 * (a gentle breathing) so there is no strobe. Deterministic in (entityId, simSeconds).
 */
export function plumeStutter(entityId, simSeconds, tier, reducedFlash = false) {
  if (tier < BODY_TIER_SPARKS) return 1;
  const step = Math.floor(simSeconds * (tier >= BODY_TIER_FIRE ? 9 : 14));
  const r = seed01(entityId, step, 11);
  if (reducedFlash) return 0.82 + 0.18 * seed01(entityId, 0, 11);
  if (tier >= BODY_TIER_FIRE) return r < 0.34 ? 0.12 : 0.55 + 0.45 * seed01(entityId, step, 12);
  return 0.55 + 0.45 * r;
}

export function lampFlickerStep(simSeconds, reducedFlash) {
  return reducedFlash ? 0 : Math.floor(simSeconds * 11);
}

/**
 * Lamp brightness multiplier 0..1 for a damaged or helm-less body's running lights.
 * `severity` 0..1 (tier or tumble); at 0 the lamp is steady.
 */
export function lampFlicker(entityId, simSeconds, severity, reducedFlash = false) {
  if (!(severity > 0)) return 1;
  const r = seed01(entityId, lampFlickerStep(simSeconds, reducedFlash), 21);
  const swing = (reducedFlash ? 0.15 : 0.7) * (severity > 1 ? 1 : severity);
  return r < 0.3 ? 1 - swing : 1 - swing * 0.2 * r;
}

// ---- tumble corkscrew --------------------------------------------------------------------------

/**
 * One corkscrew trail point: offset across the body's travel axis as it rolls. Returns the
 * lateral offset in wu for a given age along the trail; the caller rotates it by the heading.
 */
export function corkscrewOffset(entityId, simSeconds, spin, radius) {
  const phase = seed01(entityId, 0, 31) * Math.PI * 2;
  return Math.sin(simSeconds * (4 + Math.min(10, Math.abs(spin))) + phase) * radius * 0.55;
}

// ---- smoke / spark cadence ----------------------------------------------------------------------

// vfx.js still emits its centre fallback gated only by bodyDamageTier > 0.
// Hull thresholds describe the contour. Only a live port can supply particles.
const quiet = Object.freeze({ smoke: 0, spark: 0, fire: 0 });
export function tierEmitRates(tier, source = null) {
  if (!source?.destroyed && !source?.effectiveDisabled) return quiet;
  const fed = source.subsystemId === 'subsystem_drive' || source.subsystemId === 'subsystem_power';
  return { smoke: 1, spark: fed && source.fault ? 2 : 0,
    fire: fed && source.destroyed && source.fuelFed && source.ageS >= 0.6 ? 3 : 0 };
}

export function sleepingHull(e, subsystemDamaged = false) {
  return !e || e.alive === false || e.hidden || e.docked || e.flags?.hidden || e.flags?.docked
    || e.visible === false || e.hull <= 0 || (!subsystemDamaged && e.hullMax > 0 && e.hull >= e.hullMax);
}
