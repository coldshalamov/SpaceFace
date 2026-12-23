// Mercy Service clocks and budgets.
//
// The rescue loop is not a second simulation. It advances only on the authoritative
// 60 Hz fixed step (SIM_DT). Rescue props integrate here because the mission
// adapter is withheld; the player hull never takes a reaction impulse.

export { SIM_DT as MERCY_DT } from '../../core/clock.js';
export const MERCY_SCHEMA = 1;

export const MAX_ACTIVE = 2;
export const MAX_CHAIN_DEPTH = 1;

export const REEL_SPEED = 16;
export const REST_MIN = 8;
export const REST_MAX = 40;

export const CLAMP_RANGE = 16;
export const CLAMP_REL_SPEED = 12;
export const STAB_RANGE = 16;
export const STAB_RATE = 9;
export const RIG_RANGE = 16;

export const PLAYER_RADIUS = 3.2;
export const PLAYER_MASS = 12;

export const LIFE_CREDIT = 450;
export const CARGO_RATE = 0.12;
export const CARGO_CAP = 2000;
export const EVIDENCE_CREDIT = 300;
export const UNLAWFUL_FINE = 400;
export const UNLAWFUL_REP = -8;

export const CLEANUP_TICKS = 45;

export const PHASES = Object.freeze([
  'distress',
  'approach',
  'assess',
  'stabilize',
  'secure',
  'extraction',
  'settlement',
  'aftermath',
]);

export function clamp(v, lo, hi) {
  if (!Number.isFinite(v)) return lo;
  return Math.max(lo, Math.min(hi, v));
}
