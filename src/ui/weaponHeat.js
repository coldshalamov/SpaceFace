// Aggregate weapon-instance heat for HUD vitals (not WANTED heat — see heat.js).
// Matches FEATHER_BAND in src/systems/weapons.js (OVH-08b / W2-1).
export const HEAT_AMBER_BAND = 0.6;

export function weaponHeatSummary(weapons, out = null, simTime = null) {
  const summary = out || {};
  if (!Array.isArray(weapons) || !weapons.length) {
    summary.frac = 0;
    summary.pct = 0;
    summary.amber = false;
    summary.locked = false;
    summary.overheated = false;
    summary.lockedWeaponId = null;
    summary.lockRemainingS = 0;
    summary.armed = false;
    return summary;
  }
  const hasClock = Number.isFinite(simTime);
  let maxFrac = 0;
  let overheated = false;
  let locked = false;
  let lockedWeaponId = null;
  let lockRemainingS = 0;
  for (const w of weapons) {
    if (!w) continue;
    const hMax = Number.isFinite(w.heatMax) ? w.heatMax : 100;
    const hCur = w._heat || 0;
    if (hMax > 0) {
      const frac = hCur / hMax;
      if (frac > maxFrac) maxFrac = frac;
      if (hCur >= hMax) overheated = true;
    }
    const lockUntil = Number(w._lockUntil);
    if (hasClock && Number.isFinite(lockUntil) && simTime < lockUntil) {
      locked = true;
      const rem = lockUntil - simTime;
      if (rem > lockRemainingS) {
        lockRemainingS = rem;
        lockedWeaponId = w.defId || null;
      }
    }
  }
  const frac = maxFrac < 0 ? 0 : maxFrac > 1 ? 1 : maxFrac;
  summary.frac = frac;
  summary.pct = Math.round(frac * 100);
  summary.amber = frac >= HEAT_AMBER_BAND;
  summary.locked = locked || overheated;
  summary.overheated = summary.locked;
  summary.lockedWeaponId = lockedWeaponId;
  summary.lockRemainingS = lockRemainingS;
  summary.armed = true;
  return summary;
}

/**
 * Per-mount heat descriptors for the cluster's per-gun strip — the exact arithmetic of
 * `weaponHeatSummary` (heatMax fallback 100, `_heat`, the shared amber band, `_lockUntil`
 * against simTime), per gun instead of aggregated. Up to 6 mounted slots. Pass `out` to reuse
 * one scratch array across frames: entries are mutated in place, never freshly allocated.
 */
export function weaponHeatSlots(weapons, simTime = null, out = null) {
  const slots = out || [];
  let count = 0;
  if (Array.isArray(weapons)) {
    const hasClock = Number.isFinite(simTime);
    for (let i = 0; i < weapons.length && count < 6; i++) {
      const w = weapons[i];
      if (!w) continue;
      const hMax = Number.isFinite(w.heatMax) ? w.heatMax : 100;
      const hCur = w._heat || 0;
      let frac = hMax > 0 ? hCur / hMax : 0;
      if (frac < 0) frac = 0; else if (frac > 1) frac = 1;
      const lockUntil = Number(w._lockUntil);
      const locked = hasClock && Number.isFinite(lockUntil) && simTime < lockUntil;
      const desc = slots[count] || (slots[count] = {});
      desc.index = i;
      desc.defId = w.defId || null;
      desc.frac = frac;
      desc.pct = Math.round(frac * 100);
      desc.amber = frac >= HEAT_AMBER_BAND;
      desc.locked = locked || (hMax > 0 && hCur >= hMax);
      desc.lockRemainingS = locked ? lockUntil - simTime : 0;
      count++;
    }
  }
  slots.length = count;
  return slots;
}
