import { FEATHER_BAND } from '../data/combatDefs.js';

export { FEATHER_BAND as HEAT_AMBER_BAND };

// One mount pass for the gauge, its label and the optional six-slot strip.
// A forced vent outlives the falling bar. Its timer takes priority over
// the hottest unlocked gun, which still owns the aggregate percentage.
export function weaponHeatSummary(weapons, out = null, simTime = null, slots = null) {
  const summary = out || {};
  const hasClock = Number.isFinite(simTime);
  let hottest = 0, hotIndex = -1, lockedIndex = -1, lockRemainingS = 0;
  let mounted = 0, lockedCount = 0;
  const n = Array.isArray(weapons) ? weapons.length : 0;
  for (let i = 0; i < n; i++) {
    const w = weapons[i];
    if (!w) continue;
    const max = Number.isFinite(w.heatMax) ? w.heatMax : 100;
    const raw = max > 0 ? (w._heat || 0) / max : 0;
    const until = Number(w._lockUntil);
    const remaining = hasClock && Number.isFinite(until) && until > simTime ? until - simTime : 0;
    const locked = remaining > 0 || raw >= 1;
    if (locked) lockedCount++;
    if (remaining > lockRemainingS) { lockRemainingS = remaining; lockedIndex = i; }
    if (raw > hottest) { hottest = raw; hotIndex = i; }
    if (slots && mounted < 6) {
      const slot = slots[mounted] ??= {};
      slot.index = i;
      slot.defId = w.defId || null;
      slot.frac = Math.min(1, Math.max(0, raw));
      slot.pct = Math.round(slot.frac * 100);
      slot.amber = raw >= FEATHER_BAND;
      slot.locked = locked;
      slot.lockRemainingS = remaining;
    }
    mounted++;
  }
  if (slots) slots.length = Math.min(mounted, 6);
  summary.frac = Math.min(1, hottest);
  summary.pct = Math.round(summary.frac * 100);
  summary.amber = hottest >= FEATHER_BAND;
  summary.locked = summary.overheated = lockedCount > 0;
  summary.lockedWeaponId = lockedIndex >= 0 ? weapons[lockedIndex].defId || null : null;
  summary.lockRemainingS = lockRemainingS;
  summary.armed = mounted > 0;
  summary.partialLock = lockedCount > 0 && lockedCount < mounted;
  summary.displayIndex = lockedIndex >= 0 ? lockedIndex : summary.amber ? hotIndex : -1;
  return summary;
}

export function weaponHeatSlots(weapons, simTime = null, out = null) {
  const slots = out || [];
  weaponHeatSummary(weapons, null, simTime, slots);
  return slots;
}
