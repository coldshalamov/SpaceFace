// PQ-154.00 — authored fracture seams for wrecking-ball hull breakup.
//
// Purpose: data for wrecking-ball fracture (PQ-154.00). Extreme collisions above fractureThresholdWU
// split a ship hull along an authored structural seam instead of swapping to a flat wreck sprite.
// Model coordinates are +x starboard and -z forward. The sim flies down local +x.
//
// Pure data catalog and deterministic readers: no UI, no Math.random, no ambient randomness.

/**
 * Closing speed (wu/s) above which an extreme slam / wrecking-ball collision may split a hull.
 * Cites and reuses the terrain crumple scale (~30+ wu/s, TERRAIN_CRUMPLE_LAW.threshold = 30 wu/s
 * in src/combat/impulseKernel.js; SCAR_CONTACT_HEAVY_SPEED = 30 in src/combat/hullScars.js).
 */
export const fractureThresholdWU = 30;
export const FRACTURE_THRESHOLD_WU = fractureThresholdWU;

// The same event carries the gameplay outcome and a presentation snapshot.
// The bridge promotes this snapshot to wire fields without changing the
// gameplay record that deterministic consumers already persist.
export const FRACTURE_PRESENTATION = Symbol('fracturePresentation');

// THE FIGHT packet A — gun/bomb overkill fracture shares the slam seam catalog.
// A kill fractures without a slam note when the hull is driven deep past zero
// (hull <= -0.5 * hullMax) or the killing blow itself is massive
// (blow >= 2 * hullMax). Slam threshold above stays 30; these live beside it.
export const OVERKILL_HULL_FRAC = 0.5;
export const OVERKILL_BLOW_MULT = 2;
export const OVERKILL_ORIGIN_KINDS = Object.freeze(['weapon', 'bomb', 'mine']);

/**
 * Authored fracture seams keyed by coarse class: light, medium, heavy.
 * Each class provides 3–5 seams with id, human-readable label, mass fraction,
 * and an outward unit-ish impulse direction {x, z} in the gameplay plane.
 * massFrac sums to ~1 per class.
 */
export const HULL_FRACTURE_SEAMS = Object.freeze({
  light: Object.freeze([
    Object.freeze({
      id: 'light_forward_canopy',
      label: 'Forward Canopy Shear',
      massFrac: 0.34,
      impulseDir: Object.freeze({ x: 0, z: -1 }),
    }),
    Object.freeze({
      id: 'light_port_spar',
      label: 'Port Stabilizer Break',
      massFrac: 0.33,
      impulseDir: Object.freeze({ x: -0.866, z: 0.5 }),
    }),
    Object.freeze({
      id: 'light_starboard_spar',
      label: 'Starboard Stabilizer Break',
      massFrac: 0.33,
      impulseDir: Object.freeze({ x: 0.866, z: 0.5 }),
    }),
  ]),

  medium: Object.freeze([
    Object.freeze({
      id: 'medium_forward_prow',
      label: 'Forward Prow Cleave',
      massFrac: 0.34,
      impulseDir: Object.freeze({ x: 0, z: -1 }),
    }),
    Object.freeze({
      id: 'medium_port_outrigger',
      label: 'Port Outrigger Shear',
      massFrac: 0.33,
      impulseDir: Object.freeze({ x: -0.866, z: 0.5 }),
    }),
    Object.freeze({
      id: 'medium_starboard_outrigger',
      label: 'Starboard Outrigger Shear',
      massFrac: 0.33,
      impulseDir: Object.freeze({ x: 0.866, z: 0.5 }),
    }),
  ]),

  heavy: Object.freeze([
    Object.freeze({
      id: 'heavy_prow_cleave',
      label: 'Forward Prow Cleave',
      massFrac: 0.25,
      impulseDir: Object.freeze({ x: 0, z: -1 }),
    }),
    Object.freeze({
      id: 'heavy_port_sponson',
      label: 'Port Sponson Shear',
      massFrac: 0.25,
      impulseDir: Object.freeze({ x: -1, z: 0 }),
    }),
    Object.freeze({
      id: 'heavy_starboard_sponson',
      label: 'Starboard Sponson Shear',
      massFrac: 0.25,
      impulseDir: Object.freeze({ x: 1, z: 0 }),
    }),
    Object.freeze({
      id: 'heavy_aft_engines',
      label: 'Aft Drive Bulkhead Shear',
      massFrac: 0.25,
      impulseDir: Object.freeze({ x: 0, z: 1 }),
    }),
  ]),
});

/**
 * Classify a ship mass into a coarse hull class:
 * - light: mass < 30
 * - medium: 30 <= mass < 80
 * - heavy: mass >= 80
 *
 * @param {number} mass
 * @returns {'light'|'medium'|'heavy'}
 */
export function hullClassForMass(mass) {
  const m = Number(mass);
  if (!Number.isFinite(m) || m < 30) {
    return 'light';
  }
  if (m < 80) {
    return 'medium';
  }
  return 'heavy';
}

// All seam sockets sit on the same normalized ring. Maximizing the dot
// product gives the closest socket without measuring the distance twice.
// Keep the authored first socket on an exact tie. A centre hit has no side.
export function seamAtContact(classId, local) {
  if (!Number.isFinite(local?.x) || !Number.isFinite(local.z)
      || local.x * local.x + local.z * local.z < 1e-8) return null;
  let best = null, score = -Infinity;
  for (const seam of HULL_FRACTURE_SEAMS[classId] || []) {
    const { x, z } = seam.impulseDir;
    const dot = (local.z * x - local.x * z) / Math.hypot(x, z);
    if (dot > score) { best = seam; score = dot; }
  }
  return best;
}

/**
 * Deterministically pick one fracture seam for a given coarse class from rng01 in [0, 1).
 *
 * @param {string|number} classId - Hull class name ('light'|'medium'|'heavy') or numeric ship mass.
 * @param {number|function} [rng01=0] - Number in [0, 1) or rng function returning [0, 1).
 * @returns {object|null} The chosen seam definition.
 */
export function seamFor(classId, rng01) {
  let key = classId;
  if (typeof key === 'number') {
    key = hullClassForMass(key);
  } else if (typeof key === 'string') {
    key = key.toLowerCase();
  }
  const seams = HULL_FRACTURE_SEAMS[key] || HULL_FRACTURE_SEAMS.medium;
  if (!seams || seams.length === 0) {
    return null;
  }

  const raw = typeof rng01 === 'function' ? rng01() : rng01;
  const r = typeof raw === 'number' && Number.isFinite(raw)
    ? Math.max(0, Math.min(0.999999999, raw))
    : 0;

  let acc = 0;
  for (let i = 0; i < seams.length; i++) {
    acc += seams[i].massFrac;
    if (r < acc || i === seams.length - 1) {
      return seams[i];
    }
  }
  return seams[seams.length - 1];
}

export default HULL_FRACTURE_SEAMS;
