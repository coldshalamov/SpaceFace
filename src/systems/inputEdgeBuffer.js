// T15: input edge-verb buffering. When flight input is briefly neutralized — a UI transition,
// a dock beat, an overlay claiming the frame — a discrete verb press used to die silently.
// This buffer remembers the press for a short, honest window and replays it the first tick
// flight owns input again. Deterministic: the only clock is the caller's simTime; no wall
// time, no randomness, nothing written to sim state.

export const INPUT_EDGE_BUFFER_WINDOW_S = 0.15;

export const BUFFERED_FLIGHT_VERBS = Object.freeze([
  'tether', 'pull', 'shove', 'pin', 'bomb', 'rig', 'scanPulse', 'cruise', 'deployShieldPylon',
]);

const VERB_SET = new Set(BUFFERED_FLIGHT_VERBS);

export function createInputEdgeBuffer({ windowS = INPUT_EDGE_BUFFER_WINDOW_S, maxQueued = 4 } = {}) {
  // action -> { at, code } — one outstanding press per verb; a re-press re-times it.
  const entries = new Map();

  function record(action, nowS, code = null) {
    if (!VERB_SET.has(action) || !Number.isFinite(nowS)) return false;
    if (entries.has(action)) entries.delete(action); // re-insert at the tail as the newest
    entries.set(action, { at: nowS, code });
    while (entries.size > maxQueued) {
      // evict the oldest outstanding press, not the newest
      entries.delete(entries.keys().next().value);
    }
    return true;
  }

  function purgeExpired(nowS) {
    for (const [action, entry] of entries) {
      if (nowS - entry.at > windowS || nowS < entry.at) entries.delete(action);
    }
  }

  /**
   * Drain the presses still inside their window. Each action returns at most once — consumed
   * entries are cleared, so a press can never double-fire. `activeSet` skips verbs already
   * firing on this tick (those entries are consumed too: the press DID land).
   */
  function consumeDue(nowS, activeSet = null) {
    if (!Number.isFinite(nowS)) return [];
    purgeExpired(nowS);
    const out = [];
    for (const [action, entry] of entries) {
      if (activeSet && activeSet.has(action)) {
        entries.delete(action);
        continue;
      }
      out.push({ action, code: entry.code });
      entries.delete(action);
    }
    return out;
  }

  function clear() {
    entries.clear();
  }

  function size() {
    return entries.size;
  }

  return { record, consumeDue, clear, size };
}
