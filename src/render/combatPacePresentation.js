import {
  combatPaceEffectiveIntensity,
} from '../core/timeEffects.js';

export const COMBAT_PACE_PRESENTATION = Object.freeze({
  vignette: 0.08,
  vignetteSoft: 0.035,
  thrusterStretch: 0.18,
  boltStreakStretch: 0.14,
});

function clamp01(value) {
  return Math.min(1, Math.max(0, value));
}

/**
 * Unsmoothed depth of the slowdown this source is actually contributing. A deeper held
 * bullet-time or game-speed request masks the cue instead of doubling its evidence.
 */
export function combatPaceSourceIntensity(state) {
  return combatPaceEffectiveIntensity(state);
}

/** Smoothed 0..1 heavy-fight pace cue depth for presentation owners. */
export function combatPaceEffect(state) {
  const published = state?.render?.combatPaceEffect;
  if (Number.isFinite(published)) return clamp01(published);
  return combatPaceSourceIntensity(state);
}

export function combatPaceThrusterStretch(state) {
  return 1 + combatPaceEffect(state) * COMBAT_PACE_PRESENTATION.thrusterStretch;
}

export function combatPaceBoltStreakScale(state) {
  return 1 + combatPaceEffect(state) * COMBAT_PACE_PRESENTATION.boltStreakStretch;
}
