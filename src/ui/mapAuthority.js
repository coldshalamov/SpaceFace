// src/ui/mapAuthority.js — single normal-player map open path.
//
// All player-facing map openers (keyboard N/M, gamepad View, touch Local/Star, Mission Log,
// station route CTAs) route through openGalaxyMap(). Semantic LOCAL vs SYSTEM vs GALAXY
// intent is preserved as explicit focus/zoom data consumed by galaxyMap onShow.

import {
  resolveDeepSpaceAddress,
  formatAddressLabel,
} from '../core/deepSpaceAddress.js';
import { frameBoth, framePreset, MAP_PRESET_SPAN_WU } from './chart/chartInput.js';
import { sectorGlobalOrigin } from '../data/sectorCoordinates.js';
import { formatDistance } from './units.js';
import { counted } from './numberFormat.js';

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

export const MAP_NAV_CONTEXT_SCHEMA = 'map_nav_context_v1';

/**
 * The four questions, in fixed order. Exported so the draw site cannot invent a fifth row or
 * reorder them, and so a test can assert the set is exactly this.
 */
export const NAV_CONTEXT_ROW_KEYS = Object.freeze(['location', 'objective', 'destination', 'leg']);

/**
 * Row tone. Deliberately NOT a colour — the identity reserves bright gold for the tracked
 * objective and the active route, and "never rely on colour alone" is a hard constraint. The draw
 * site maps tone to colour AND to line weight/glyph, so the rows stay distinguishable in
 * forced-colors and for colour-blind players.
 */
export const NAV_ROW_TONE = Object.freeze({
  /** Neutral fact. Ink, no accent. */
  PLAIN: 'plain',
  /** The tracked objective or the active route — the ONLY tone allowed to spend bright gold. */
  TRACKED: 'tracked',
  /** Present but not actionable — dimmed ink plus an explicit reason. */
  MUTED: 'muted',
});

// ---------------------------------------------------------------------------------------------
// Scalars
// ---------------------------------------------------------------------------------------------

function finite(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function hasXZ(p) {
  return !!p && Number.isFinite(Number(p.x)) && Number.isFinite(Number(p.z));
}

function readXZ(p) {
  return hasXZ(p) ? { x: Number(p.x), z: Number(p.z) } : null;
}

function distanceWU(a, b) {
  if (!a || !b) return null;
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/**
 * Distance for display. Whole units below 1k, then thousands — a surveyor's table does not
 * print six significant figures for a number the pilot reads at a glance. The shared idiom
 * lives in ui/units.js (owner 2026-10-28); the WU name stays for existing callers.
 */
export function formatDistanceWU(wu) {
  return formatDistance(wu);
}

function sectorDisplayName(sectorId, sectorNames) {
  if (!sectorId) return null;
  if (sectorNames && typeof sectorNames.get === 'function') {
    const found = sectorNames.get(sectorId);
    if (found) return String(found);
  }
  if (sectorNames && typeof sectorNames === 'object' && sectorNames[sectorId]) {
    return String(sectorNames[sectorId]);
  }
  return String(sectorId);
}

/** True while the executor's decomposed legs describe this exact plotted itinerary — the same
 *  from/to contract routeFollower's legsMatchRoute enforces on the sim side. When it fails, the
 *  executor is a leftover from an abandoned or completed trip and must not shadow the live route. */
function executorLegsMatchRoute(executor, plottedLegs) {
  const stored = executor && Array.isArray(executor.legs) ? executor.legs : null;
  if (!stored || stored.length !== plottedLegs.length) return false;
  for (let i = 0; i < stored.length; i++) {
    const plan = plottedLegs[i], leg = stored[i];
    if (!plan || !leg) return false;
    if (plan.from !== leg.fromSectorId || plan.to !== leg.toSectorId) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------------------------
// Row copy
// ---------------------------------------------------------------------------------------------

/**
 * The DESTINATION detail line.
 *
 * Four genuinely different states, four different sentences. The one that matters is the second: a
 * contract destination with no course laid must say BOTH where you are going and that nothing is
 * plotted, or the row reads as a plotted route and the pilot wonders why the ribbon is empty.
 *
 * `local` comes before `unreachable` on purpose. When the contract sends you to a station in the
 * sector you are already flying in there is nothing to plot and no charted path to find, so
 * "no known route from here yet" was a plain falsehood about a berth a few minutes away.
 */
function destinationDetail(destination) {
  if (!destination) return 'Accept a contract, click a station or gate on the chart, or double-click a sector';
  if (destination.planned) {
    const n = destination.legCount;
    return `${destination.legsRemaining} of ${counted(n, 'leg', 'legs')} remaining`;
  }
  if (destination.local) {
    return 'Contract destination — in this sector, no jump route to plan';
  }
  if (destination.unreachable) {
    // Never a silent absence: the row states the blocker rather than leaving a dash.
    return 'Contract destination — no known route from here yet';
  }
  return 'Contract destination — press Plot Course to plan the route';
}

/**
 * What NEXT LEG says when there is no leg to name.
 *
 * Deliberately still the bare placeholder "None". A destination we cannot path to has no next leg,
 * and dressing that up as an answer would be exactly the fake-success this readout exists to
 * prevent — the reason belongs in the detail line, where it does not masquerade as a leg.
 */
function nextLegAbsentValue() {
  return 'None';
}

function nextLegDetail(nextLeg, destination) {
  if (!nextLeg) {
    // No jump leg is the whole truth for a destination in this sector: it is not a missing answer.
    if (destination && destination.local) return 'In this sector — follow the marker, no jump leg';
    if (destination && destination.unreachable) return 'No known path — explore the space between first';
    if (destination && !destination.planned) return 'Press Plot Course to plan the route';
    return '';
  }
  const where = Number.isFinite(nextLeg.distanceWU)
    ? `${formatDistanceWU(nextLeg.distanceWU)} · leg ${nextLeg.index + 1}/${nextLeg.count}`
    : `leg ${nextLeg.index + 1}/${nextLeg.count}`;
  // A suggested route is an estimate until it is plotted, and says so.
  return nextLeg.planned ? where : `${where} · suggested — press Plot Course to commit`;
}

// ---------------------------------------------------------------------------------------------
// The readout
// ---------------------------------------------------------------------------------------------

/**
 * Resolve the four always-present navigation facts.
 *
 * Inputs are passed explicitly rather than dug out of `state` so this module stays independent of
 * the 7,000-line map screen and unit-testable without one. The caller (chartScreen.js) already owns
 * `playerEntity` / `activeMapGoal` / `currentSectorId` and hands their results in.
 *
 * @param {{
 *   playerGlobal?: {x:number,z:number}|null,
 *   playerSectorId?: string|null,
 *   goal?: {label?:string, pos?:{x:number,z:number}|null, sectorId?:string|null, markerKind?:string}|null,
 *   route?: {legs?:Array<{from:string,to:string}>}|null,
 *   executor?: {status?:string, engaged?:boolean, legIndex?:number, legCount?:number,
 *               destinationSectorId?:string|null, legLabel?:string|null,
 *               legFrom?:string|null, legTo?:string|null}|null,
 *   missionDestination?: {sectorId?:string|null, stationId?:string|null, label?:string|null,
 *                         missionId?:string|null}|null,
 *   previewRoute?: {legs?:Array<{from:string,to:string}>, totalFuel?:number}|null,
 *   sectorNames?: Map<string,string>|Record<string,string>|null,
 *   atlas?: object|null,
 * }} [input]
 * @returns {Readonly<object>} never null; `rows` is always exactly NAV_CONTEXT_ROW_KEYS.length long
 */
export function resolveMapNavContext(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const playerGlobal = readXZ(src.playerGlobal);
  const sectorNames = src.sectorNames || null;

  // ---- 1. WHERE AM I -------------------------------------------------------------------------
  // Delegated wholesale to the addressing module. Re-deriving it here is explicitly forbidden by
  // the packet and would reintroduce exactly the disagreement D4 exists to remove: the HUD and the
  // chart must consume the SAME string.
  const address = playerGlobal
    ? resolveDeepSpaceAddress(playerGlobal, src.atlas ? { atlas: src.atlas } : {})
    : null;
  const locationLabel = address ? formatAddressLabel(address) : 'POSITION UNKNOWN';
  // The sector the pilot is actually in — the address when the caller did not name one. A contract
  // whose destination sector is this one needs no jump, which the destination row must say.
  const playerSectorId = src.playerSectorId || (address ? address.sectorId : null) || null;

  // ---- 2. WHAT AM I TRACKING ----------------------------------------------------------------
  const goal = src.goal && typeof src.goal === 'object' ? src.goal : null;
  const goalPos = goal ? readXZ(goal.pos) : null;
  const objective = goal
    ? Object.freeze({
      label: String(goal.label || 'Tracked objective').trim() || 'Tracked objective',
      globalPos: goalPos ? Object.freeze({ x: goalPos.x, z: goalPos.z }) : null,
      sectorId: goal.sectorId || null,
      sectorName: sectorDisplayName(goal.sectorId, sectorNames),
      markerKind: goal.markerKind || 'navigation',
      // A goal in another sector has a sector but no local fix — the distance is honestly null
      // rather than a fabricated number measured to a position that does not exist.
      distanceWU: goalPos && playerGlobal ? distanceWU(playerGlobal, goalPos) : null,
    })
    : null;

  // ---- 3. WHERE AM I ULTIMATELY GOING --------------------------------------------------------
  //
  // THE "NEVER LOST" CONTRACT DOES NOT START AT THE PLOT. This originally answered only from
  // `nav.route` / `nav.executor`, so a pilot carrying an accepted cargo contract — who knows
  // perfectly well where they are going, and whose station screen already told them — opened the
  // chart and read "No route plotted / None". The chart was the one surface in the game that did
  // not know the destination it exists to help you reach.
  //
  // So the destination resolves from a PLOTTED route first (it is the committed answer and
  // outranks intent), and falls back to the accepted contract's own destination. The fallback is
  // labelled as such and never dressed up as a plotted route: `planned` is false, the tone stays
  // PLAIN (bright gold is reserved for the tracked objective and the ACTIVE route), and the detail
  // row says in words that no course is laid yet.
  const route = src.route && typeof src.route === 'object' ? src.route : null;
  const plottedLegs = route && Array.isArray(route.legs) ? route.legs.filter(Boolean) : [];
  const executor = src.executor && typeof src.executor === 'object' ? src.executor : null;

  // A non-committal planner preview toward the mission destination. It is DISPLAY-ONLY: this
  // module never writes `nav.route`, and the caller must not either — auto-plotting on map open
  // would collapse the plot/engage separation ADR D6 makes unqualified.
  const preview = src.previewRoute && typeof src.previewRoute === 'object' ? src.previewRoute : null;
  const previewLegs = preview && Array.isArray(preview.legs) ? preview.legs.filter(Boolean) : [];

  const missionDest = src.missionDestination && typeof src.missionDestination === 'object'
    ? src.missionDestination
    : null;
  const missionDestSectorId = missionDest && missionDest.sectorId ? String(missionDest.sectorId) : null;

  // A replot rewrites nav.route while nav.executor still names the abandoned (or already-flown)
  // itinerary — the follower's route-changed interrupt clears engagement but keeps the old
  // destination stamped. When both exist and disagree, the plotted route is the committed answer:
  // the executor may speak for progress only while its legs still describe this itinerary. A
  // routeless executor (arrival already consumed the route) keeps its own stamped answers.
  const routeTerminal = plottedLegs.length ? plottedLegs[plottedLegs.length - 1].to : null;
  const executorForRoute = executor
    && (!routeTerminal
      || (executor.destinationSectorId === routeTerminal
        && (!Array.isArray(executor.legs) || executorLegsMatchRoute(executor, plottedLegs))))
    ? executor
    : null;
  const plottedDestSectorId = routeTerminal
    || (executor && executor.destinationSectorId)
    || null;
  const destSectorId = plottedDestSectorId || missionDestSectorId;
  const planned = !!plottedDestSectorId;

  // The legs that answer "next leg". Plotted legs are truth; preview legs are intent, and are used
  // only when there is no plotted route AND the preview actually leads to the destination we are
  // reporting — a stale preview aimed somewhere else is worse than no answer.
  const previewUsable = !planned
    && previewLegs.length > 0
    && !!missionDestSectorId
    && previewLegs[previewLegs.length - 1].to === missionDestSectorId;
  const legs = planned ? plottedLegs : (previewUsable ? previewLegs : []);

  let destination = null;
  if (destSectorId) {
    const origin = sectorGlobalOrigin(destSectorId);
    const destGlobal = origin && Number.isFinite(origin.x)
      ? { x: origin.x, z: origin.z }
      : null;
    const legIndex = planned && executorForRoute && Number.isFinite(executorForRoute.legIndex) ? executorForRoute.legIndex : 0;
    const legCount = planned && executorForRoute && Number.isFinite(executorForRoute.legCount) && executorForRoute.legCount > 0
      ? executorForRoute.legCount
      : legs.length;
    // An unplotted mission destination in the pilot's own sector: there is no jump to find, so it
    // is a LOCAL destination rather than an unreachable one.
    const local = !planned && !!missionDestSectorId && !!playerSectorId
      && String(playerSectorId) === missionDestSectorId;
    destination = Object.freeze({
      sectorId: destSectorId,
      sectorName: sectorDisplayName(destSectorId, sectorNames),
      globalPos: destGlobal ? Object.freeze({ x: destGlobal.x, z: destGlobal.z }) : null,
      distanceWU: destGlobal && playerGlobal ? distanceWU(playerGlobal, destGlobal) : null,
      legCount,
      // Remaining counts the leg you are ON as remaining — you have not finished it yet. An
      // itinerary that reads "0 legs remaining" while the ship is still flying is a lie the pilot
      // notices immediately.
      legsRemaining: Math.max(0, legCount - legIndex),
      engaged: !!(planned && executorForRoute && executorForRoute.engaged),
      status: (planned && executorForRoute && executorForRoute.status) || null,
      /** True only when a real course is laid. False means "this is where the contract sends you". */
      planned,
      source: planned ? 'route' : 'mission',
      missionId: !planned && missionDest ? (missionDest.missionId || null) : null,
      stationId: !planned && missionDest ? (missionDest.stationId || null) : null,
      /** Set when a mission destination is in the sector the pilot is already in — no jump needed. */
      local,
      /** Set when a mission destination is known but no charted path to it could be previewed. */
      unreachable: !planned && !previewUsable && !local,
    });
  }

  // ---- 4. WHAT IS THE NEXT REACHABLE LEG -----------------------------------------------------
  let nextLeg = null;
  if (legs.length) {
    const idx = planned && executorForRoute && Number.isFinite(executorForRoute.legIndex)
      ? Math.max(0, Math.min(legs.length - 1, executorForRoute.legIndex))
      : 0;
    const leg = legs[idx];
    if (leg && leg.to) {
      const toOrigin = sectorGlobalOrigin(leg.to);
      const toGlobal = toOrigin && Number.isFinite(toOrigin.x)
        ? { x: toOrigin.x, z: toOrigin.z }
        : null;
      nextLeg = Object.freeze({
        index: idx,
        count: legs.length,
        fromSectorId: leg.from || null,
        toSectorId: leg.to,
        fromSectorName: sectorDisplayName(leg.from, sectorNames),
        toSectorName: sectorDisplayName(leg.to, sectorNames),
        label: (planned && executor && executor.legLabel)
          || `${sectorDisplayName(leg.from, sectorNames)} → ${sectorDisplayName(leg.to, sectorNames)}`,
        globalPos: toGlobal ? Object.freeze({ x: toGlobal.x, z: toGlobal.z }) : null,
        distanceWU: toGlobal && playerGlobal ? distanceWU(playerGlobal, toGlobal) : null,
        /** False when this leg comes from the preview rather than from a laid course. */
        planned,
      });
    }
  }

  // ---- Rows ----------------------------------------------------------------------------------
  // Always four, always in NAV_CONTEXT_ROW_KEYS order, `value` never empty. An absent answer says
  // so in words — "None tracked" — because a blank row reads as a broken instrument, and the whole
  // point of this readout is that the chart never looks broken in empty space.
  const rows = [
    Object.freeze({
      key: 'location',
      label: 'POSITION',
      value: locationLabel,
      detail: address && address.kind === 'transit' && address.transit
        ? `${formatDistanceWU(address.transit.remainingWU)} to ${address.transit.to.callSign}`
        : (address && Number.isFinite(address.distanceFromOriginWU)
          ? `${formatDistanceWU(address.distanceFromOriginWU)} from origin`
          : ''),
      tone: NAV_ROW_TONE.PLAIN,
    }),
    Object.freeze({
      key: 'objective',
      label: 'TRACKING',
      value: objective ? objective.label : 'None tracked',
      detail: objective
        ? (Number.isFinite(objective.distanceWU)
          ? formatDistanceWU(objective.distanceWU)
          : (objective.sectorName
            && (!destination || objective.sectorName !== destination.sectorName)
            ? `in ${objective.sectorName}`
            : (objective.sectorName ? 'course laid' : '')))
        : 'Select a mission or mark to track it',
      tone: objective ? NAV_ROW_TONE.TRACKED : NAV_ROW_TONE.MUTED,
    }),
    Object.freeze({
      key: 'destination',
      label: 'DESTINATION',
      value: destination ? destination.sectorName : 'No destination set',
      detail: destinationDetail(destination),
      // Gold is reserved for the tracked objective and the ACTIVE route. A contract destination
      // that nobody has plotted a course to yet is a plain fact, not a live course, so it reads in
      // ink — and the detail line, not the colour, is what says which of the two it is.
      tone: destination
        ? (destination.planned ? NAV_ROW_TONE.TRACKED : NAV_ROW_TONE.PLAIN)
        : NAV_ROW_TONE.MUTED,
    }),
    Object.freeze({
      key: 'leg',
      label: 'NEXT LEG',
      value: nextLeg ? nextLeg.label : nextLegAbsentValue(destination),
      detail: nextLegDetail(nextLeg, destination),
      tone: nextLeg
        ? (nextLeg.planned ? NAV_ROW_TONE.TRACKED : NAV_ROW_TONE.PLAIN)
        : NAV_ROW_TONE.MUTED,
    }),
  ];

  return Object.freeze({
    schema: MAP_NAV_CONTEXT_SCHEMA,
    playerGlobal: playerGlobal ? Object.freeze({ x: playerGlobal.x, z: playerGlobal.z }) : null,
    playerSectorId,
    address,
    locationLabel,
    objective,
    destination,
    nextLeg,
    rows: Object.freeze(rows),
  });
}

// ---------------------------------------------------------------------------------------------
// Accepted-episode goal (fh2-content-first-hour-episode-goal-marker)
//
// An accepted, uncleared episode has no objective op arming a waypoint, so the flight HUD used
// to have nothing to point at: same-sector it hid the marker, cross-sector only the generic
// mission-destination gate fallback fired (and the episode offer's destination sector is Helios,
// not the ring's). The board-card seam (`episodeRingMarkers` on the ribbon record) already names
// each such episode and its authored site centre; this resolves ONE of those records into the
// physical fix the HUD arrow can fly at, using the same first-leg rule the chart's NEXT LEG row
// uses: same sector -> the site centre itself; another sector -> the first hop toward it (the
// first leg of the plotted `world.computeRoute` record when the caller hands one in, else the
// caller's live gate fix). Pure model: no DOM, no route planning, no invented positions — a
// cross-sector goal with no resolvable hop still returns its record with `pos: null`, honestly
// unpointable, exactly like `resolveCrossSectorGateFix` with no live gate entity.
// ---------------------------------------------------------------------------------------------

/**
 * @param {{
 *   markers?: readonly object[],          episodeRingMarkers records, first usable one wins
 *   currentSectorId?: string|null,
 *   legs?: readonly {from?:string,to?:string}[]|null,  plotted computeRoute legs, if any
 *   gateFix?: {pos?:{x:number,z:number}|null, label?:string, sectorId?:string|null}|null,
 *   sectorNames?: Map<string,string>|Record<string,string>|null,
 * }} [input]
 * @returns {Readonly<object>|null} never throws; null when no marker can be a goal here
 */
export function resolveEpisodeGoal(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const markers = Array.isArray(src.markers) ? src.markers : [];
  const currentSectorId = src.currentSectorId ? String(src.currentSectorId) : null;
  if (!markers.length || !currentSectorId) return null;
  const marker = markers[0];
  if (!marker || typeof marker !== 'object' || !marker.episodeId || !marker.sectorId) return null;
  const sectorNames = src.sectorNames || null;
  const base = {
    episodeId: String(marker.episodeId),
    label: String(marker.label || marker.placeName || 'Episode'),
    placeName: marker.placeName ? String(marker.placeName) : null,
    sectorId: String(marker.sectorId),
    radiusWu: Number.isFinite(Number(marker.radiusWu)) ? Number(marker.radiusWu) : null,
  };
  if (String(marker.sectorId) === currentSectorId) {
    const center = readXZ(marker.center);
    // No authored centre, no invented fix: a same-sector episode we cannot point at stays absent.
    if (!center) return null;
    return Object.freeze({
      ...base,
      kind: 'episode-site',
      pos: Object.freeze(center),
      gateSectorId: null,
      gateLabel: null,
    });
  }
  const gateFix = src.gateFix && typeof src.gateFix === 'object' ? src.gateFix : null;
  const legs = (Array.isArray(src.legs) ? src.legs : []).filter(Boolean);
  const firstLeg = legs.length ? legs[0] : null;
  const firstLegTo = firstLeg && firstLeg.to
    && (!firstLeg.from || String(firstLeg.from) === currentSectorId)
    ? String(firstLeg.to)
    : null;
  let gateSectorId = null;
  let gateLabel = null;
  let gatePos = null;
  if (gateFix && gateFix.sectorId && (!firstLegTo || String(gateFix.sectorId) === firstLegTo)) {
    gateSectorId = String(gateFix.sectorId);
    gateLabel = gateFix.label ? String(gateFix.label) : null;
    gatePos = readXZ(gateFix.pos);
  }
  if (!gateSectorId && firstLegTo) gateSectorId = firstLegTo;
  if (!gateLabel && gateSectorId) gateLabel = `Gate → ${sectorDisplayName(gateSectorId, sectorNames)}`;
  return Object.freeze({
    ...base,
    kind: 'episode-gate',
    pos: gatePos ? Object.freeze(gatePos) : null,
    gateSectorId,
    gateLabel,
  });
}

// ---------------------------------------------------------------------------------------------
// Framing controls
// ---------------------------------------------------------------------------------------------

/**
 * "Return to ship" and "Frame ship and destination".
 *
 * Both are resolved as {available, reason, framing} rather than as functions, because the brief's
 * fourth requirement is absolute: an unavailable action must be VISIBLY unavailable and must
 * EXPLAIN WHY. Returning a no-op closure would let the draw site render an enabled-looking button
 * that silently does nothing — the exact failure being legislated against. A caller cannot render
 * these without also having the reason string in hand.
 *
 * `framing` is a DESCRIPTOR ({focusGlobal, spanWU}), never a camera — same convention as
 * `framePreset`/`frameBoth` in mapCamera.js, so the draw site owns camera application.
 *
 * @param {ReturnType<typeof resolveMapNavContext>} context
 * @param {{marginFactor?:number, minSpanWU?:number, maxSpanWU?:number}} [opts]
 */
export function resolveMapFramingActions(context, opts = {}) {
  const ctx = context && typeof context === 'object' ? context : null;
  const player = ctx ? readXZ(ctx.playerGlobal) : null;

  const span = opts.camera?.spanWU;
  const focus = opts.camera?.focusGlobal;
  const hasSpan = Number.isFinite(span) && span > 0;
  const returnToShip = player
    ? {
      centred: hasSpan && !!focus && distanceWU(player, focus) <= span * 1e-4,
      id: 'return-to-ship',
      label: 'Return to ship',
      available: true,
      reason: 'Centre the chart on your ship',
      framing: hasSpan ? { focusGlobal: player, spanWU: span }
        : framePreset('local', { playerGlobal: player, sectorId: ctx.playerSectorId }),
    }
    : {
      id: 'return-to-ship',
      label: 'Return to ship',
      available: false,
      // Not "unavailable" — WHY. The player has no ship entity, which happens between a death and
      // a respawn and while a save is loading, and is worth saying out loud.
      reason: 'No ship position available yet',
      framing: null,
    };

  // "Frame ship and destination" prefers the tracked objective's actual fix over the route's
  // terminal sector origin: the objective is the thing the pilot opened the chart to find, and a
  // sector origin can be thousands of WU from the station inside it.
  let far = null;
  let farLabel = '';
  if (ctx && ctx.objective && ctx.objective.globalPos) {
    far = readXZ(ctx.objective.globalPos);
    farLabel = ctx.objective.label;
  } else if (ctx && ctx.destination && ctx.destination.globalPos) {
    far = readXZ(ctx.destination.globalPos);
    farLabel = ctx.destination.sectorName || ctx.destination.sectorId;
  } else if (ctx && ctx.nextLeg && ctx.nextLeg.globalPos) {
    far = readXZ(ctx.nextLeg.globalPos);
    farLabel = ctx.nextLeg.toSectorName || ctx.nextLeg.toSectorId;
  }

  let frameShipAndDestination;
  if (!player) {
    frameShipAndDestination = {
      id: 'frame-both',
      label: 'Zoom: ship and destination',
      available: false,
      reason: 'No ship position available yet',
      framing: null,
    };
  } else if (!far) {
    frameShipAndDestination = {
      id: 'frame-both',
      label: 'Zoom: ship and destination',
      available: false,
      reason: 'Nothing tracked — set a destination or track a mission first',
      framing: null,
    };
  } else {
    frameShipAndDestination = {
      id: 'frame-both',
      label: 'Zoom: ship and destination',
      available: true,
      reason: `Fit your ship and ${farLabel} in one view`,
      framing: frameBoth(player, far, {
        marginFactor: finite(opts && opts.marginFactor, 1.35),
        minSpanWU: opts && opts.minSpanWU !== undefined ? opts.minSpanWU : undefined,
        maxSpanWU: opts && opts.maxSpanWU !== undefined ? opts.maxSpanWU : undefined,
      }),
    };
  }

  // A degenerate frameBoth (ship and target coincident) would clamp to the minimum span and read
  // as an unexplained slam to maximum zoom. Floor it at the LOCAL preset so "frame both" always
  // produces a legible chart even when both marks are the same point.
  if (frameShipAndDestination.framing
    && frameShipAndDestination.framing.spanWU < MAP_PRESET_SPAN_WU.local) {
    frameShipAndDestination = {
      ...frameShipAndDestination,
      framing: {
        focusGlobal: frameShipAndDestination.framing.focusGlobal,
        spanWU: MAP_PRESET_SPAN_WU.local,
      },
    };
  }

  return Object.freeze({
    schema: MAP_NAV_CONTEXT_SCHEMA,
    order: Object.freeze(['return-to-ship', 'frame-both']),
    returnToShip: Object.freeze(returnToShip),
    frameShipAndDestination: Object.freeze(frameShipAndDestination),
  });
}
