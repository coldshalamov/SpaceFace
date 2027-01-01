// T15: input edge-verb buffering. When flight input is briefly neutralized — a UI transition,
// a dock beat, an overlay claiming the frame — a discrete verb press used to die silently.
// This buffer remembers the press for a short, honest window and replays it the first tick
// flight owns input again. Deterministic: the only clock is the caller's simTime; no wall
// time, no randomness, nothing written to sim state.
//
// Presses keep their own slot and their physical order. A second press of the same verb is a
// second intent — two cruise taps cancel out, two bombs are two throws — so it must never
// replace or re-time the first one.

export const INPUT_EDGE_BUFFER_WINDOW_S = 0.15;

export const BUFFERED_FLIGHT_VERBS = Object.freeze([
  'tether', 'pull', 'shove', 'pin', 'bomb', 'rig', 'scanPulse', 'cruise', 'deployShieldPylon',
]);

const VERB_SET = new Set(BUFFERED_FLIGHT_VERBS);

export function createInputEdgeBuffer({ windowS = INPUT_EDGE_BUFFER_WINDOW_S, maxQueued = 4 } = {}) {
  // Oldest-first presses: { action, at, code, cursorWorld? }. Repeats stay distinct entries; the cap drops the
  // oldest press, never the newest.
  const entries = [];

  function record(action, nowS, code = null, cursorWorld = null, linePress = null) {
    if (!VERB_SET.has(action) || !Number.isFinite(nowS)) return false;
    const entry = { action, at: nowS, code };
    if (cursorWorld) entry.cursorWorld = cursorWorld;
    // The pilot pressed on this mark or this line, even if it disappears during the transition.
    if (action === 'tether' && linePress) {
      entry.attachment = linePress.attachment;
      entry.tetherPreview = linePress.tetherPreview;
    }
    entries.push(entry);
    while (entries.length > maxQueued) entries.shift();
    return true;
  }

  function purgeExpired(nowS) {
    let write = 0;
    for (const entry of entries) {
      if (nowS - entry.at > windowS || nowS < entry.at) continue;
      entries[write++] = entry;
    }
    entries.length = write;
  }

  /**
   * Drain the presses still inside their window, oldest first. Each entry returns at most once —
   * consumed entries are cleared, so a press can never double-fire. `activeSet` skips verbs
   * already firing on this tick (those entries are consumed too: the press DID land).
   */
  function consumeDue(nowS, activeSet = null) {
    if (!Number.isFinite(nowS)) return [];
    purgeExpired(nowS);
    const out = [];
    for (const entry of entries) {
      if (activeSet && activeSet.has(entry.action)) continue;
      const press = { action: entry.action, code: entry.code };
      if (entry.cursorWorld) press.cursorWorld = entry.cursorWorld;
      if ('attachment' in entry) {
        press.attachment = entry.attachment;
        press.tetherPreview = entry.tetherPreview;
      }
      out.push(press);
    }
    entries.length = 0;
    return out;
  }

  function clear() {
    entries.length = 0;
  }

  function size() {
    return entries.length;
  }

  return { record, consumeDue, clear, size };
}
