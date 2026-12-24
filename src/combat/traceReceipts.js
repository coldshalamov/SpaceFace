// A target counts as recently damaged by its attacker for this long after the hit (3 s).
const RECENT_DAMAGE_TICKS = 180;
// One cursor on the finite trace. Each new damage receipt is read once for every caller,
// including a hit appended between two reads on one tick.
const RECENT_DAMAGE_BY_TRACE = new WeakMap();

// Both the fire gate and sensors read the same finite trace. Keep the last
// attacker verdict and the ordered incoming receipts under one target key.
function damageIndex(trace) {
  const events = trace.events;
  const next = trace.nextSeq;
  // Minimal or restored traces may not yet have an append watermark. Never
  // reuse a verdict for these, even if the number of events has not changed.
  const ordered = Number.isInteger(next) && events[events.length - 1]?.seq === next - 1
    && events[0]?.seq === next - events.length;
  let index = ordered && RECENT_DAMAGE_BY_TRACE.get(events);
  if (!index || next < index.next || next >= index.rotateAt) {
    // Rebuild at most once per ring of appends. Limits retained keys (including
    // retired pilots) to two rings without a cleanup walk on every shot.
    index = { next: 0, rotateAt: next + (trace.capacity || events.length), ordered, byTarget: new Map() };
    if (ordered) RECENT_DAMAGE_BY_TRACE.set(events, index);
  }
  if (!ordered || next !== index.next) {
    const first = ordered ? Math.max(0, events.length - (next - index.next)) : 0;
    for (let i = first; i < events.length; i++) {
      const event = events[i];
      if (event?.kind !== 'damage.routed' && event?.kind !== 'subsystem.disabled') continue;
      let target = index.byTarget.get(event.targetId);
      if (!target) index.byTarget.set(event.targetId, target = { attackers: new Map(), events: [] });
      target.events.push(event);
      if (event.kind === 'damage.routed') target.attackers.set(event.actorId, event);
    }
    index.next = next;
  }
  return index;
}

// A sensor turn observes the trace as of the first pilot's read. The attacker
// gate may append to this same index later in the tick, so capture both ends
// of the retained sequence independently of the live cursor.
export function combatReceiptWindow(state) {
  const trace = state.combat?.trace;
  if (!Array.isArray(trace?.events) || !trace.events.length) return null;
  const index = damageIndex(trace);
  return { byTarget: index.byTarget, first: index.ordered ? trace.events[0].seq : -Infinity,
    next: index.ordered ? index.next : Infinity };
}

/**
 * True while the trace still shows `attackerId` routing damage into `targetId` inside the
 * recent-damage window. The fire gate (an unaware ship may answer the player that just hit it)
 * and the Adventure senses (your own gunfire gives you away) read this one verdict.
 */
export function recentlyDamagedBy(state, targetId, attackerId) {
  const trace = state?.combat?.trace;
  const events = trace?.events;
  if (!events?.length) return false;
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  const index = damageIndex(trace);
  const hit = index.byTarget.get(targetId)?.attackers.get(attackerId);
  if (!hit || (index.ordered && hit.seq <= (trace.dropped || 0))) return false;
  return !Number.isInteger(hit.tick) || tick - hit.tick <= RECENT_DAMAGE_TICKS;
}
