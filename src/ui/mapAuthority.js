// src/ui/mapAuthority.js — single normal-player map open path.
//
// All player-facing map openers (keyboard N/M, gamepad View, touch Local/Star, Mission Log,
// station route CTAs) route through openGalaxyMap(). Semantic LOCAL vs SYSTEM vs GALAXY
// intent is preserved as explicit focus/zoom data consumed by galaxyMap onShow.

export const MAP_SCREEN_ID = 'galaxyMap';

/** Discrete initial focus levels consumed by galaxyMap (see levelForZoom thresholds). */
export const MAP_FOCUS = Object.freeze({
  LOCAL: 'local',
  SYSTEM: 'system',
  GALAXY: 'galaxy',
});

/**
 * Normalize a free-form focus token to MAP_FOCUS.
 * Accepts product vocabulary: local / near / sector-local, system / sector, galaxy / star / nav / chart / sector-graph.
 */
export function normalizeMapFocus(focus) {
  const f = String(focus || '').toLowerCase().trim();
  if (f === MAP_FOCUS.LOCAL || f === 'near' || f === 'sector-local') {
    return MAP_FOCUS.LOCAL;
  }
  if (f === MAP_FOCUS.SYSTEM || f === 'sector') {
    return MAP_FOCUS.SYSTEM;
  }
  if (
    f === MAP_FOCUS.GALAXY
    || f === 'star'
    || f === 'nav'
    || f === 'chart'
    || f === 'sector-graph'
  ) {
    return MAP_FOCUS.GALAXY;
  }
  return MAP_FOCUS.SYSTEM;
}

function copyPos(pos) {
  if (!pos || typeof pos !== 'object') return null;
  const x = Number(pos.x);
  const z = Number(pos.z != null ? pos.z : pos.y);
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  return { x, z };
}

/** Normalize an open-intent payload for galaxyMap.onShow. */
export function normalizeMapOpenIntent(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    focus: normalizeMapFocus(src.focus),
    sectorId: src.sectorId != null ? String(src.sectorId) : null,
    missionId: src.missionId != null ? String(src.missionId) : null,
    stationId: src.stationId != null ? String(src.stationId) : null,
    pos: copyPos(src.pos),
    label: src.label != null ? String(src.label) : null,
    source: src.source != null ? String(src.source) : null,
    ...(['active-waypoint', '47a-recovery-fix'].includes(src.selectionTarget) ? { selectionTarget: src.selectionTarget } : {}),
  };
}

/** Write intent onto state.ui for galaxyMap.onShow to consume (one-shot). */
export function setMapOpenIntent(state, intent) {
  if (!state) return null;
  if (!state.ui) state.ui = {};
  const normalized = normalizeMapOpenIntent(intent || {});
  state.ui.mapOpenIntent = normalized;
  return normalized;
}

/**
 * X5 #7 — the map's presence latch. `src/data/inputContexts.js` resolves the map context from
 * this bit (and from the top of `state.ui.screenStack`); before this writer existed, nothing in
 * live play set it and the map context could not resolve outside a test. The map owner writes it
 * on show/hide, so a docked pilot with the chart open reads Map, not Station.
 */
export function setMapOpen(state, open) {
  if (!state) return false;
  if (!state.ui) state.ui = {};
  state.ui.mapOpen = open === true;
  return state.ui.mapOpen;
}

/** Read and clear the pending open intent. */
export function takeMapOpenIntent(state) {
  if (!state || !state.ui) return null;
  const intent = state.ui.mapOpenIntent || null;
  state.ui.mapOpenIntent = null;
  return intent ? normalizeMapOpenIntent(intent) : null;
}

/** Peek without clearing (tests / debug). */
export function peekMapOpenIntent(state) {
  if (!state || !state.ui || !state.ui.mapOpenIntent) return null;
  return normalizeMapOpenIntent(state.ui.mapOpenIntent);
}

function resolveScreenManager(ctx) {
  if (!ctx) return null;
  if (ctx.screenManager && typeof ctx.screenManager.pushScreen === 'function') return ctx.screenManager;
  if (ctx.screens && typeof ctx.screens.pushScreen === 'function') return ctx.screens;
  return null;
}

/**
 * Open the single normal-player map surface with optional focus/target intent.
 * Does not mutate sim owners — only writes transient ui.mapOpenIntent + pushes the screen.
 */
export function openGalaxyMap(ctx, intent = {}) {
  if (!ctx) return false;
  setMapOpenIntent(ctx.state, { source: intent && intent.source, ...intent });
  // ONE latch, set only after the push that can fail has succeeded. It used to be taken first, so a chart
  // that threw while mounting left ui.mapOpen true and every ship control dead (the input context read
  // 'map'). A failed open now hands input back to flight and says so in one plain line.
  const mgr = resolveScreenManager(ctx);
  if (mgr) {
    if (typeof mgr.top === 'function' && mgr.top() === MAP_SCREEN_ID) {
      // Re-apply focus when the map is already topmost (e.g. Mission Log CTA while map is open).
      const def = typeof mgr.getActiveScreenDef === 'function' ? mgr.getActiveScreenDef() : null;
      if (def && typeof def.onShow === 'function') {
        try { def.onShow(ctx); } catch (e) { console.error('[mapAuthority] re-show galaxyMap', e); }
      }
      if (def && typeof def.refresh === 'function') {
        try { def.refresh(ctx); } catch (e) { console.error('[mapAuthority] refresh galaxyMap', e); }
      }
      return true;
    }
    // screenManager.pushScreen returns false when the screen could not be built (and throws on a bad mount).
    let pushed;
    try { pushed = mgr.pushScreen(MAP_SCREEN_ID); } catch (e) { return failMapOpen(ctx, e); }
    if (pushed === false) return failMapOpen(ctx, null);
    setMapOpen(ctx.state, true);
    return true;
  }
  if (ctx.bus && typeof ctx.bus.emit === 'function') {
    try { ctx.bus.emit('ui:pushScreen', { id: MAP_SCREEN_ID }); } catch (e) { return failMapOpen(ctx, e); }
    setMapOpen(ctx.state, true);
    return true;
  }
  return false;
}

const MAP_OPEN_FAILED_LINE = 'The chart would not open. Flight controls are back.';

/** A chart that failed to mount: release input back to flight, drop the intent, write ONE plain line. */
function failMapOpen(ctx, error) {
  setMapOpen(ctx.state, false);
  if (ctx.state && ctx.state.ui) ctx.state.ui.mapOpenIntent = null;
  console.error('[mapAuthority] chart failed to open', error || '(screen could not be built)');
  const voice = ctx.helpers && ctx.helpers.voice;
  if (voice && typeof voice.say === 'function') {
    try { voice.say({ channel: 'comms', text: MAP_OPEN_FAILED_LINE, kind: 'info' }); } catch (_) { /* the log line above is the record */ }
  }
  return false;
}

/**
 * Build a player-facing map handoff action that always targets galaxyMap while retaining
 * LOCAL MAP / STAR MAP labels from the existing product vocabulary.
 */
export function mapHandoffAction({
  focus,
  label,
  title,
  body,
  missionId = null,
  sectorId = null,
  stationId = null,
  pos = null,
  source = null,
  selectionTarget = null,
} = {}) {
  const f = normalizeMapFocus(focus);
  const isLocal = f === MAP_FOCUS.LOCAL;
  return {
    screenId: MAP_SCREEN_ID,
    focus: f,
    label: label || (isLocal ? 'LOCAL MAP' : 'STAR MAP'),
    title: title || (isLocal ? 'Open Local Map' : 'Open Star Map'),
    body: body || (isLocal
      ? 'Show the live objective marker and nearby contacts.'
      : 'Plot or review the jump route to this objective.'),
    missionId: missionId != null ? String(missionId) : null,
    sectorId: sectorId != null ? String(sectorId) : null,
    stationId: stationId != null ? String(stationId) : null,
    pos: copyPos(pos),
    source: source || null,
    ...(['active-waypoint', '47a-recovery-fix'].includes(selectionTarget) ? { selectionTarget } : {}),
  };
}

/** True when a screen id is the chart screen. */
export function isMapScreenId(id) {
  return id === MAP_SCREEN_ID;
}
