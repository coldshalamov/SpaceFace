import { clamp } from '../../core/math.js';

/**
 * CX-086 — Presentation-only hull banking into turns (up to 25°), for every ship but your own.
 * Your ship is drawn at entity.bank, the lean src/core/flight/hullLean.js solved.
 *
 * Pure, THREE-free, zero-allocation helper consumed by shipMicroMotion.js.
 * Never writes entity.bank (which is sim-owned and snapshot-hashed).
 *
 * Sign convention (Three.js right-handed, +X nose, +Y up, +Z starboard):
 *   yawRate > 0 (turning starboard) → positive hull.rotation.x (starboard wing dips down,
 *   dorsal surface tilts into the turn — crisp read from the top-down chase camera).
 */

export const MAX_HULL_BANK_DEG = 25;
export const MAX_HULL_BANK_RAD = (MAX_HULL_BANK_DEG * Math.PI) / 180; // ~0.43633 rad

const BANK_RISE_RATE = 7.2;     // rad/s ease-in into a turn
const BANK_RETURN_RATE = 9.8;   // rad/s ease-out back to wings-level
const YAW_RATE_FULL_RAD_S = 1.9; // yaw rate at which agile hulls approach full 25° bank
const YAW_CMD_WEIGHT = 0.55;    // commanded yaw contribution so bank starts on turn initiation
const LAT_CARVE_WEIGHT = 0.28;  // lateral strafe/carve lean contribution
export const REDUCED_MOTION_SCALE = 0.32;

// Per-hull bank authority scale (1.0 = full 25°, heavy capitals lean slightly less to convey mass).
const HULL_BANK_AUTHORITY = Object.freeze({
  ship_kestrel: 1.0,
  ship_wasp: 1.0,
  ship_hornet: 1.0,
  ship_drifter: 0.96,
  ship_ranger: 0.94,
  ship_pelican: 0.86,
  ship_hawser: 0.88,
  ship_mule: 0.80,
  ship_ironback: 0.78,
  ship_bastion: 0.86,
  ship_atlas: 0.72,
  ship_warden: 0.76,
  ship_colossus: 0.68,
  ship_leviathan: 0.62,
  ship_saucer: 0.06,
});

export function hullBankAuthorityFor(entity) {
  if (!entity) return 1.0;
  const data = entity.data || null;
  const defId = (data && (data.shipId || data.defId || data.hullId)) || entity.defId || entity.shipId || null;
  if (defId && HULL_BANK_AUTHORITY[defId] != null) return HULL_BANK_AUTHORITY[defId];
  if (Number.isFinite(entity.radius) && entity.radius > 22) return 0.74;
  return 1.0;
}

/**
 * Compute target presentation-only roll angle (radians, strictly in [-MAX_HULL_BANK_RAD, +MAX_HULL_BANK_RAD]).
 *
 * @param {{
 *   yawRate?: number,
 *   yawCommand?: number,
 *   lateralCommand?: number,
 *   bankAuthority?: number,
 *   pathTurn?: number,
 *   speedSq?: number,
 *   reducedMotion?: boolean,
 * }} input
 */
export function targetHullBankRad(input) {
  if (!input) return 0;
  const yawRate = Number.isFinite(input.yawRate) ? input.yawRate : 0;
  const yawCmd = Number.isFinite(input.yawCommand) ? clamp(input.yawCommand, -1, 1) : 0;
  const latCmd = Number.isFinite(input.lateralCommand) ? clamp(input.lateralCommand, -1, 1) : 0;
  const authority = Number.isFinite(input.bankAuthority) ? clamp(input.bankAuthority, 0, 1) : 1;

  // A loaded wing leads the turn. Torque reverses when the helm checks its
  // yaw, well before the ship reverses. Don't let the braking jet tip it back.
  const rateNorm = clamp(yawRate / YAW_RATE_FULL_RAD_S, -1.2, 1.2);
  const bend = clamp((input.pathTurn || 0) / YAW_RATE_FULL_RAD_S, -1.4, 1.4);
  const speedSq = input.speedSq ?? 3600;
  const loading = speedSq / (speedSq + 225);
  const torque = yawCmd * rateNorm < 0 ? 0 : yawCmd;
  const lateral = latCmd * (1 - Math.min(1, Math.abs(rateNorm) + Math.abs(bend)));
  const combined = (rateNorm * 0.76 + torque * YAW_CMD_WEIGHT) * (0.24 + 0.76 * loading)
    + bend * loading * 0.91 + lateral * LAT_CARVE_WEIGHT;
  // Soft saturation via tanh so gentle turns are crisp and hard turns approach 25° smoothly.
  const shaped = Math.tanh(combined * 1.15);
  const scale = input.reducedMotion ? REDUCED_MOTION_SCALE : 1.0;
  return clamp(shaped * MAX_HULL_BANK_RAD * authority * scale, -MAX_HULL_BANK_RAD, MAX_HULL_BANK_RAD);
}

/**
 * Advance smoothed presentation bank angle by `dt` seconds.
 * Returns the new bank angle in radians (strictly bounded to ±25°).
 */
export function integrateHullBank(currentRad, targetRad, dt, authority = 1) {
  const cur = Number.isFinite(currentRad) ? currentRad : 0;
  const tgt = clamp(Number.isFinite(targetRad) ? targetRad : 0, -MAX_HULL_BANK_RAD, MAX_HULL_BANK_RAD);
  const d = Math.max(0, Math.min(0.1, Number.isFinite(dt) ? dt : 0));
  if (d <= 0) return clamp(cur, -MAX_HULL_BANK_RAD, MAX_HULL_BANK_RAD);
  const rollingIn = Math.abs(tgt) > Math.abs(cur);
  // A light wing rolls in fast enough to precede the yaw. A work boat
  // takes longer to load its suspension and unloads at the same mass scale.
  const response = clamp(1 + (authority - 0.9) * 3.5, 0.55, 1.35);
  const rate = (rollingIn ? BANK_RISE_RATE : BANK_RETURN_RATE) * response;
  let next = cur + (tgt - cur) * (1 - Math.exp(-rate * d));
  if (Math.abs(tgt) < 0.001 && Math.abs(next) < 0.001) next = 0;
  return clamp(next, -MAX_HULL_BANK_RAD, MAX_HULL_BANK_RAD);
}

