// Sound and presentation resolve the same separation cause on their respective threads.

// INF-018 — break-reason → presentation cue. A chosen cut, a handoff, and leaving
// the line behind (dock, flight exit, sector) stay quiet: releaseRated owns the
// deliberate cut, and a boundary is not a snap. Overload is the line failing under
// its own load; severed is an external action interposed across it (hostile blade or
// specialist cut); endpoint is the far end ceasing to exist. Anything else unlisted
// keeps the generic break cue rather than going silent.
export const TETHER_BREAK_OVERLOAD_REASONS = Object.freeze(new Set([
  'threshold', 'overload', 'sustained-overload', 'catastrophic-overload', 'snap', 'integrity-failure',
]));

export const TETHER_BREAK_SEVERED_REASONS = Object.freeze(new Set([
  'ace_cut', 'specialist_cut', 'monofilament_sweep',
]));

export const TETHER_BREAK_ENDPOINT_REASONS = Object.freeze(new Set([
  'target_lost', 'controller_lost', 'endpoint_lost',
]));

// Not snaps: a chosen cut, a receiver taking the load, or the line left behind.
export const TETHER_BREAK_QUIET_REASONS = Object.freeze(new Set([
  'tether_cut', 'accepted', 'pilot', 'controller_attachment_limit',
  'controller_unavailable', 'flight_exit',
  'sector_exit', 'sector_enter', 'sector_changed',
  // Row 448: a capital plate tear hands the line to the freed slab (cut + re-latch) — the
  // tether:attached latch voices it; it is not a failed cable.
  'capital_plate_tear',
]));

export function tetherBreakCueForReason(reason) {
  if (TETHER_BREAK_QUIET_REASONS.has(reason)) return null;
  if (TETHER_BREAK_OVERLOAD_REASONS.has(reason)) return 'tether.break.overload';
  if (TETHER_BREAK_SEVERED_REASONS.has(reason)) return 'tether.break.severed';
  if (TETHER_BREAK_ENDPOINT_REASONS.has(reason)) return 'tether.break.endpoint';
  return 'tether.break';
}

/** Who the break cue is about. A sever's actorId is the cutter, not the line. */
export function tetherBreakCueSourceId(state, payload) {
  const pid = state && state.playerId;
  const sever = !!(payload && TETHER_BREAK_SEVERED_REASONS.has(payload.reason));
  if (payload && pid != null && (
    payload.ownerId === pid || payload.controllerId === pid || payload.targetId === pid
  )) return pid;
  if (sever && payload && (payload.ownerId != null || payload.controllerId != null)) {
    return payload.ownerId != null ? payload.ownerId : payload.controllerId;
  }
  return payload && payload.actorId;
}
