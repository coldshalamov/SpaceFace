// Math helpers. 2D math operates on the XZ plane (see ARCHITECTURE §0.1):
// where you see (x, z) it is (world.x, world.z); +Y is up and held at 0 in sim.
import { wrapAngle } from './rng.js';

export const TAU = Math.PI * 2;
export const DEG = Math.PI / 180;

// Simulation values use finite. Only use numberOr at a boundary that
// accepts numeric strings, booleans or null as numbers.
export function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

export function numberOr(value, fallback = 0) {
  return finite(Number(value), fallback);
}

export function positive(value, fallback) {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const clampNumber = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const clamp01Number = (v) => Math.max(0, Math.min(1, v));
export const finiteOr = (value, fallback) => (Number.isFinite(value) ? value : fallback);
export const round2 = (value) => Math.round(value * 100) / 100;
export const lerp = (a, b, t) => a + (b - a) * t;
export const sign = (v) => (v < 0 ? -1 : v > 0 ? 1 : 0);
export const approach = (cur, tgt, maxDelta) => {
  const d = tgt - cur;
  if (Math.abs(d) <= maxDelta) return tgt;
  return cur + Math.sign(d) * maxDelta;
};

export const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
export const smoothstep = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };

// Frame-rate-independent damping toward a target (lambda = rate/sec).
export const damp = (cur, tgt, lambda, dt) => lerp(cur, tgt, 1 - Math.exp(-lambda * dt));

// --- XZ-plane (2D) helpers ---
export const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);
export const len2 = (x, z) => Math.hypot(x, z);
/** True when p has a finite x and z. */
export const finiteXZ = (p) => !!p && Number.isFinite(p.x) && Number.isFinite(p.z);
export const distXZ = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const distSqXZ = (a, b) => { const dx = a.x - b.x, dz = a.z - b.z; return dx * dx + dz * dz; };
/** Infinity when either point is missing. */
export const distXZOrInfinity = (a, b) => (a && b ? Math.hypot(a.x - b.x, a.z - b.z) : Infinity);
/** A missing coordinate counts as zero. */
export const distXZDefaulted = (a, b) => Math.hypot((a.x || 0) - (b.x || 0), (a.z || 0) - (b.z || 0));
export const angleTo = (fromX, fromZ, toX, toZ) => Math.atan2(toZ - fromZ, toX - fromX);
/** wrapAngle's atan2 twin. Kept apart: the two differ in the last float digits, which replays notice. */
export const wrapAngleAtan2 = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** Interpolate between two angles along the shortest arc. */
export function lerpAngle(a, b, t) {
  return a + wrapAngle(b - a) * t;
}

// --- RNG convenience (take a () => [0,1) stream) ---
export const rand = (rng, lo, hi) => lo + (hi - lo) * rng();
export const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
export const chance = (rng, p) => rng() < p;

export { wrapAngle };
