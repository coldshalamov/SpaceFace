// Pure, deterministic vocabulary for the professional mining presentation loop.
// This module describes shipped event authorities; it does not recreate mining gameplay.

export function classifyDrillWarning(text) {
  const value = String(text || '');
  if (value.startsWith('DRILL OVERHEATED!') || value.startsWith('Drill cooling down')) return 'overheated';
  if (value.startsWith('Drill system cooled.')) return 'vent_ready';
  if (value.startsWith('Cargo holds are full!')) return 'cargo_full';
  return null;
}

export function fieldDepletionBand(value) {
  const depletion = clamp01(value);
  if (depletion >= 0.72) return 'depleted';
  if (depletion >= 0.42) return 'thin';
  if (depletion >= 0.12) return 'worked';
  return 'rich';
}

export function seamQualityTag(payload = {}) {
  return payload.seamHit || Number(payload.yieldMult) >= 0.99 ? 'on_seam' : 'off_seam';
}

export function drillHardnessBand(value) {
  const hardness = Math.max(0, Number(value) || 0);
  if (hardness >= 1.45) return 'hard';
  if (hardness >= 0.9) return 'firm';
  return 'soft';
}

function clamp01(value) {
  const n = Number.isFinite(value) ? value : 0;
  return n < 0 ? 0 : n > 1 ? 1 : n;
}
