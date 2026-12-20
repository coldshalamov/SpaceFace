// HUD-RATE-1 — one table that says how often each part of the flight HUD may repaint.
//
// The HUD used to run every readout on whatever cadence its call site happened to use, and several
// of those call sites ran on every rendered frame at 30 Hz in a fight. The owner's rule (2026-11-29):
// "the speed gauge is really the only thing you'd even notice if it wasn't updating faster than 5
// times a second." So the rates live here, in one place, and the HUD frame scheduler reads them:
//
//   every frame   the speed gauge, the aim/target reticle and lock, the Line state, the hit flash
//   10 Hz         the scope (radar / minimap)
//   4-5 Hz        everything else: counters, readouts, the tether block, glance chrome, objectives
//   on change     text and labels — written when the value differs, never on the clock
//
// This module is pure: the HUD owns the DOM and frameTaskScheduler owns the stagger and budget.
// `HUD_RATES` is the one place a rate is written down; test/hud-rates.test.mjs pins the table
// itself, so a later pass cannot quietly put the objective text back on a 30 Hz clock.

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
  derelict: 8,
  openScreen: 3,
  watchlist: 1,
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
  'scope', 'derelict', 'openScreen', 'watchlist',
  'overlayGeometry',
  'readouts', 'tetherBlock', 'counters', 'objectiveText',
  'missionTracker', 'contextRow', 'targetCard', 'contactRoster', 'contactMarks',
  'glanceChrome',
]);

// These jobs outlive flight visibility. Resolve the current mounts at execution time.
export function registerRootHudTasks(ui) {
  const tasks = ui.hud.frameTasks;
  const derelict = tasks.register('derelict', () => {
    if (ui._derelictHidden === false) ui.derelictExpeditionHud?.update({ visible: true });
  }, { hz: HUD_RATES.derelict });
  tasks.register('open-screen', () => {
    const manager = ui.screenManager;
    if (manager?.isOpen()) manager.getActiveScreenDef?.()?.refresh?.(ui.ctx, { periodic: true });
  }, { hz: HUD_RATES.openScreen });
  tasks.register('watchlist', () => ui.watchlistHud?.refresh(), { hz: HUD_RATES.watchlist });
  return derelict;
}
