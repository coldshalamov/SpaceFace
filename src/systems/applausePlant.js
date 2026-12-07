// Station sight helper for the plant family (PL-08's applause and PL-360's rain check).
// Deterministic geometry only: finds every real station within range of a point.
// The old traffic-mixin copy of the applause reaction is gone; pl08Applause owns the
// surviving lamp flash and its station-side event.

export const APPLAUSE_PLANT_TUNING = Object.freeze({
  maxSightRangeWu: 1500,       // packet PL-08: a station within 1500 WU of the kill
});

/**
 * Finds all real stations (excluding transit gates/wormholes) within sight range of the given position.
 */
export function findStationsInSight(state, pos, maxRange = APPLAUSE_PLANT_TUNING.maxSightRangeWu) {
  if (!state || !pos || !Number.isFinite(pos.x) || !Number.isFinite(pos.z)) return [];

  const candidates = [];
  const entities = state.entities;

  if (entities) {
    if (typeof entities.values === 'function') {
      for (const e of entities.values()) {
        candidates.push(e);
      }
    } else if (Array.isArray(entities)) {
      for (const e of entities) {
        candidates.push(e);
      }
    }
  }

  // Also check state.stations if present
  if (Array.isArray(state.stations)) {
    for (const s of state.stations) {
      if (!candidates.includes(s)) candidates.push(s);
    }
  }

  const results = [];
  const maxRangeSq = maxRange * maxRange;

  for (const ent of candidates) {
    if (!ent || ent.alive === false) continue;
    if (ent.type !== 'station') continue;

    const data = ent.data || {};
    // Gates are transit collars, not stations
    if (data.isGate === true || data.isWormhole === true) continue;

    const epos = ent.pos;
    if (!epos || !Number.isFinite(epos.x) || !Number.isFinite(epos.z)) continue;

    const dx = epos.x - pos.x;
    const dz = epos.z - pos.z;
    const distSq = dx * dx + dz * dz;

    if (distSq <= maxRangeSq) {
      results.push({
        station: ent,
        distanceWu: Math.sqrt(distSq),
      });
    }
  }

  return results;
}
