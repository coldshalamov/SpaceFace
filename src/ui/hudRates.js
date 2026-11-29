// HUD-RATE-1 — one table that says how often each part of the flight HUD may repaint.
//
// The HUD used to run every readout on whatever cadence its call site happened to use, and several
// of those call sites ran on every rendered frame at 30 Hz in a fight. The owner's rule (2026-11-29):
// "the speed gauge is really the only thing you'd even notice if it wasn't updating faster than 5
// times a second." So the rates live here, in one place, and the frame reads them instead of
// carrying its own clocks:
//
//   every frame   the speed gauge, the aim/target reticle and lock, the Line state, the hit flash
//   10 Hz         the scope (radar / minimap)
//   4-5 Hz        everything else: counters, readouts, the tether block, glance chrome, objectives
//   on change     text and labels — written when the value differs, never on the clock
//
// The slow groups are spread across frames: each owns a fixed offset inside its own interval, so
// three 5 Hz families never land on the same frame and spike one frame's budget. Because the offset
// is a phase (not an accumulator that resets), the stagger survives every paint and every frame rate.
//
// This module is pure: the HUD owns the DOM, this owns the arithmetic. `HUD_RATES` is the one place
// a rate is written down; test/hud-rates.test.mjs pins the table itself, so a later pass cannot
// quietly put the objective text back on a 30 Hz clock.

/** The owner's rates, in Hz. `0` means every rendered frame (not 60). */
export const HUD_RATES = Object.freeze({
  // Every frame: the picture the eye tracks continuously.
  speedGauge: 0,
  reticle: 0,
  lock: 0,
  lineState: 0,
  hitFlash: 0,
  // The scope keeps its sensor sweep at 10 Hz.
  scope: 10,
  // Everything else the owner named.
  readouts: 5,
  tetherBlock: 5,
  glanceChrome: 4,
  counters: 5,
  objectiveText: 5,
  missionTracker: 5,
  contextRow: 5,
  contactRoster: 5,
  // Two families the packet leaves to taste. The contact roster, the counters and the objective
  // text are facts the player reads at leisure; these two are read *while steering*:
  //  · targetCard — the selected hull's bars, which the eye watches while shooting. 10 Hz, not 20;
  //  · overlayGeometry — world-anchored overlay positions (floaters, damage arcs, the objective
  //    chevron). These move with the picture, so they belong with the reticle, not with the text.
  targetCard: 10,
  contactMarks: 10,
  overlayGeometry: 30,
});

/** A stable name for each rate group, in the order the frame should run them. */
export const HUD_RATE_GROUPS = Object.freeze([
  'speedGauge', 'reticle', 'lock', 'lineState', 'hitFlash',
  'scope',
  'overlayGeometry',
  'readouts', 'tetherBlock', 'counters', 'objectiveText',
  'missionTracker', 'contextRow', 'targetCard', 'contactRoster', 'contactMarks',
  'glanceChrome',
]);

/**
 * Stagger offset for a group, as a fraction of one interval. The golden ratio keeps any two
 * neighbouring groups apart at every frame rate the HUD runs at (30-144 fps).
 */
export function hudRatePhase(group, index = HUD_RATE_GROUPS.indexOf(group)) {
  const at = Number.isInteger(index) && index >= 0 ? index : 0;
  return (at * 0.61803398875) % 1;
}

/**
 * Build the frame's rate table.
 *
 * `beginFrame(dt)` advances the shared clock once; `due(group)` answers whether the group may
 * paint on that clock. The first frame paints every group so the HUD arrives complete, then each
 * group settles onto its own phase.
 *
 * A long frame is one paint opportunity: a group that fell several intervals behind paints once
 * and rejoins its phase, so a stall is never repaid with a burst of catch-up frames.
 */
export function createHudRateTable(rates = HUD_RATES, { startReady = true } = {}) {
  const groups = new Map();
  let clock = 0;
  let firstFrame = true;
  let index = 0;
  for (const group of HUD_RATE_GROUPS) {
    const hz = Number(rates[group]);
    const interval = Number.isFinite(hz) && hz > 0 ? 1 / hz : 0;
    groups.set(group, {
      hz: interval > 0 ? hz : 0,
      interval,
      offset: interval * hudRatePhase(group, index),
      // The bucket index already painted. -Infinity = nothing painted yet.
      lastBucket: startReady ? -Infinity : Math.floor(-hudRatePhase(group, index)),
      forced: false,
      paints: 0,
    });
    index += 1;
  }

  const bucketOf = (entry) => Math.floor((clock - entry.offset) / entry.interval + 1e-9);

  return {
    /** The rate a group is pinned to, in Hz (0 = every frame). */
    hz(group) { return groups.get(group)?.hz ?? 0; },
    /** Every group name this table knows. */
    groups() { return HUD_RATE_GROUPS.filter((group) => groups.has(group)); },
    /** Advance the frame clock. Call once per rendered frame, before any due(). */
    beginFrame(dt) {
      const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 1 / 60;
      if (firstFrame) { firstFrame = false; clock = 0; return; }
      clock += step;
    },
    /**
     * May this group paint on the current frame's clock?
     * An unknown group is every-frame, which fails open rather than silently dropping a readout a
     * later pass added.
     */
    due(group) {
      const entry = groups.get(group);
      if (!entry) return true;
      if (entry.interval === 0) { entry.paints += 1; return true; }
      if (entry.forced) { entry.forced = false; entry.lastBucket = bucketOf(entry); entry.paints += 1; return true; }
      const bucket = bucketOf(entry);
      if (bucket === entry.lastBucket) return false;
      entry.lastBucket = bucket;
      entry.paints += 1;
      return true;
    },
    /** Force a group due on the next due() call (a value just changed and must not wait). */
    request(group) {
      const entry = groups.get(group);
      if (entry) entry.forced = true;
    },
    /** Put every group back to its first-frame state (a forced refresh: dock, undock, resize). */
    reset() {
      firstFrame = true;
      clock = 0;
      for (const entry of groups.values()) { entry.lastBucket = -Infinity; entry.forced = false; }
    },
    /** Diagnostics: what the table did this session, for a probe to print. */
    stats() {
      const out = {};
      for (const [group, entry] of groups) out[group] = { hz: entry.hz, paints: entry.paints };
      return out;
    },
  };
}
