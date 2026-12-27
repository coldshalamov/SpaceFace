// The seams of a hull are its gauge. A loaded rope heats four joints. A failing
// hull splits across two of them and the hot metal shows through scorched paint.
//   charge - an attack winding up: the seams light one after another from the stern, all four at the
//            catch, and go dark as it lets fly.
// The value rides one float of the hull's own instance row (`packSeam`), so it costs no draw and no
// material. Presentation only: it reads the hull the page was sent and the tracker's own pose record.
import { BODY_TIER_SPARKS, bodyDamageTier, seed01 } from './vfx/bodyHitRead.js';

const STRAIN_FROM = 0.35;
const STRAIN_PULSE_BELOW = 0.15;
const LOAD_FROM = 0.55;
const LOAD_LEVEL = 0.6;
const TICK_S = 0.12;
/** A flown hull is 1.72 radii long. */
const HALF_LENGTH_RADII = 0.86;

/** Seam light from the hull left: 0 at 35 % and above, 1 at none, breathing below 15 %. */
export function hullStrainLevel(hullFrac, nowS, { reducedMotion = false, reducedFlash = false } = {}) {
  if (!(hullFrac < STRAIN_FROM)) return 0;
  const u = 1 - Math.max(0, hullFrac) / STRAIN_FROM;
  let level = u * u * (3 - 2 * u);
  if (hullFrac < STRAIN_PULSE_BELOW && !reducedMotion) {
    level *= 0.85 + 0.15 * Math.sin(2 * Math.PI * 1.2 * nowS);
  }
  return reducedFlash ? level * 0.5 : level;
}

/** The ember tick of a badly hurt ship, once a second, each ship on its own beat. */
export function woundTickLevel(tier, now, entityId, reducedFlash = false) {
  if (!(tier >= BODY_TIER_SPARKS)) return 0;
  const t = now + seed01(entityId);
  return t - Math.floor(t) < TICK_S ? (reducedFlash ? 0.10 : 0.25) : 0;
}

/** Seam light from the pull on the Rope, 0..1 of a taut line. */
export function hullLoadLevel(load) {
  if (!(load > LOAD_FROM)) return 0;
  const u = Math.min(1, (load - LOAD_FROM) / (1 - LOAD_FROM));
  return LOAD_LEVEL * u * u * (3 - 2 * u);
}

/**
 * What the seams of this ship show now, written into `out` as `{ level, torn, charge, dim, half }`.
 * `rec` is the ship's micro-motion record. Null when they are dark.
 */
export function readHullSeam(entity, rec, now, a11y, out) {
  if (!entity || entity.alive === false || !(entity.hullMax > 0)) return null;
  const strain = hullStrainLevel(entity.hull / entity.hullMax, now, a11y);
  const load = rec ? hullLoadLevel(rec.lineLean) * (a11y.reducedFlash ? 0.5 : 1) : 0;
  const tick = woundTickLevel(bodyDamageTier(entity.hull, entity.hullMax), now, entity.id, a11y.reducedFlash);
  out.level = Math.min(1, Math.max(strain, load) + tick);
  out.torn = strain > 0 || tick > 0;
  out.charge = rec ? rec.windupCharge || 0 : 0;
  if (!(out.level > 0.02) && !(out.charge > 0)) return null;
  out.dim = a11y.reducedFlash === true;
  out.half = (entity.radius || 1) * HALF_LENGTH_RADII;
  return out;
}

/** One exact float, zero for a dark hull: 4 low bits free for the row's own kind, 5 for the level, one for a tear,
 *  5 for the charge and one for its dimmer, 8 for the half length in half units. */
export function packSeam(seam) {
  if (!seam) return 0;
  const level = Math.round(Math.max(0, Math.min(1, seam.level)) * 31);
  const charge = Math.round(Math.max(0, Math.min(1, seam.charge)) * 31) + (seam.dim ? 32 : 0);
  if (!level && !(charge & 31)) return 0;
  const half = Math.max(1, Math.min(255, Math.round(seam.half * 2)));
  return 16 * (level + (seam.torn ? 32 : 0) + 64 * (charge + 64 * half));
}

export const SEAM_HURT = Object.freeze([1, 0.10, 0.02]);
export const SEAM_WOUND_UP = Object.freeze([1, 0.42, 0.03]);
const vec3 = (c) => `vec3(${c.map((v) => v.toFixed(3)).join(', ')})`;

// `seamKind` holds the packed value, `seamCentre` the hull's place on the table, `bodyAt` this vertex
// and `bodyAxis` the part's own forward, both on the table. The same three lanes
// carry the forward and lateral positions in seam widths plus the 12 state bits.
export const SEAM_VERTEX = `
  vec3 seam = vec3(0.0);
  if (seamKind > 15.5) {
    float seamBits = floor(seamKind / 16.0);
    float seamHalf = floor(seamBits / 4096.0);
    seam.z = seamBits - seamHalf * 4096.0;
    vec2 seamAxis = normalize(bodyAxis.xz + vec2(0.00001, 0.0));
    vec2 seamPoint = (bodyAt.xz - seamCentre) * (4.0 / seamHalf);
    seam.x = clamp(dot(seamPoint, seamAxis) + 2.0, 0.0, 3.999);
    seam.y = dot(seamPoint, vec2(-seamAxis.y, seamAxis.x));
  }
`;
export const SEAM_FRAGMENT = `
  if (vBodyWear.w > 0.5) {
    float seamBits = floor(vBodyWear.w + 0.5);
    float seamLevel = mod(seamBits, 32.0) / 31.0;
    float seamCharge = mod(floor(seamBits / 64.0), 32.0) / 31.0;
    float seamDim = step(2047.5, seamBits);
    float seamAt = abs(fract(vBodyWear.y) - 0.5);
    float seamPx = fwidth(vBodyWear.y);
    float seamCut = 1.0 - smoothstep(max(0.035, seamPx * 0.4), max(0.07, seamPx * 1.1), seamAt);
    float seamLit = step((floor(vBodyWear.y) + 0.4) * 0.25, seamCharge) * (1.0 - 0.55 * seamDim);
    float seamHeat = seamLevel * (seamCut * 1.6 + 0.03);
    float seamShade = seamCut * seamLevel;
    if (mod(seamBits, 64.0) > 31.5) {
      // The forward starboard joint unzips first. A smaller, opposing
      // fracture opens aft. Neither the grain nor the edge wanders in flight.
      vec2 p = vBodyWear.zy - vec2(0.34, 2.36);
      vec2 q = vBodyWear.zy - vec2(-0.27, 1.29);
      bool aft = dot(p,p) > dot(q,q) * 1.7;
      if (aft) p = q * vec2(-1.30, 1.30);
      vec3 chips = abs(fract(p.xxx * vec3(3.7, 10.3, 24.2) + vec3(.44,.12,.38)) - .5);
      float fold = p.y + p.x * .41 + dot(chips - .25, vec3(.21,.12,.068));
      float ash = length(vec2(p.x * .89, fold * 1.64)) + .12 * chips.z;
      float openWidth = .019 + .081 * chips.x + .048 * chips.z;
      float aa = min(.09, max(.006, seamPx * .64));
      float split = 1.0 - smoothstep(openWidth - aa, openWidth + aa, abs(fold));
      float fork = 1.0 - smoothstep(.006, .024 + aa, abs(fold - p.x * .54 + .09));
      float vent = 1.0 - smoothstep(.09, .52, ash);
      float hot = (split + .54 * fork) * vent * (.64 + 1.7 * chips.y);
      seamHeat = seamLevel * (hot * (aft ? 1.85 : 3.65) + vent * .24);
      seamShade = (1.0 - smoothstep(.08, .58, ash)) * min(.96, 1.82 * seamLevel);
    }
    // The four-step attack cue remains independent of the damaged skin.
    diffuseColor.rgb *= 1.0 - max(seamShade, seamCut * seamLit);
    totalEmissiveRadiance += ${vec3(SEAM_HURT)} * seamHeat
      + ${vec3(SEAM_WOUND_UP)} * (seamLit * (seamCut * 1.7 + 0.02));
  }
`;
