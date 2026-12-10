// src/ui/map/mapRouteRibbon.js — the route ribbon, as a pure model (Wave 2, Slice C).
//
// WHY THIS EXISTS
// ---------------
// The map-experience brief asks the chart to show, for a plotted or flying route: its legs, the
// resources it will cost, where it can be interrupted, and where it arrives. Those facts already
// exist in state and were simply never assembled: `world.computeRoute` returns per-leg
// `{from, to, fuel, charge, interdict}` plus `totalFuel`/`totalHops` (`world.js:2168`), and
// `routeFollower` owns live progress in `nav.executor` (`status`, `legIndex`, `legs[]`).
//
// This module joins the two — the PLAN and the EXECUTION — into one frozen record so the ribbon,
// the inspector's Travel tab and anything added later cannot disagree about which leg is live.
//
// ─── THE TWO RULES THIS MODULE EXISTS TO ENFORCE ──────────────────────────────────────────────
//
// 1. **CONTEXTUAL, NOT PERMANENT (ADR D9.9).** `visible` is false whenever there is no route. The
//    ribbon is an instrument that appears exactly when its information becomes load-bearing and
//    goes away again — the ruling D5 Amendment 2 reached for the velocity tape, applied here. A
//    ribbon that is always on screen is a new permanent panel with extra steps, and the reported
//    density paradox ("too little useful information, yet crowded") gets worse, not better.
//
// 2. **NEVER FAKE AN ACTION.** Every action carries `available` + a populated `reason` + the bus
//    event that will actually fire. An action with no runtime consumer is reported UNAVAILABLE
//    with the reason saying so — it is never rendered as an enabled control that does nothing.
//    Concretely: `routeFollower` subscribes to `nav:engageRoute` and `nav:abortRoute` and to
//    NOTHING ELSE, so engage / resume / disengage are real and **pause is not**. Pause therefore
//    ships permanently unavailable, explaining that disengage-then-resume is the shipped
//    equivalent (an interrupted executor keeps its legs and its legIndex, so resuming picks the
//    same trip up on the same leg — `routeFollower.engage`'s resume branch).
//
// ─── HONEST ETA ───────────────────────────────────────────────────────────────────────────────
// There is no route-wide time-of-arrival anywhere in state, and inventing one would be exactly the
// fabricated field this packet is forbidden to ship. Two REAL time facts are published instead:
//   * `eta` — time to the next waypoint AT THE SHIP'S CURRENT SPEED. A standard instrument
//     reading, derived from a real distance and a real velocity. When the ship is not making way
//     the estimate is genuinely undefined, so it reports `available:false` with a reason rather
//     than a number.
//   * `totals.chargeS` — the summed authored `charge` (jump align time) of the remaining legs.
//     Real authored seconds, labelled as align time, never passed off as trip time.
//
// THE FRAME CONTRACT (ADR D2.1): every coordinate in and out of here is GLOBAL (`global_v1`).
// There is no `drawPos` in this module and there must never be one — distances and addresses are
// actionable-frame concepts. Projection is the draw site's job.
//
// PURITY — no DOM, no canvas, no import of galaxyMap.js, no module-level mutable state, inputs
// never mutated. Unit-testable under `node --test` with no browser. Deliberately NOT reachable
// from `scripts/sf-sim.mjs`'s import graph, so it is structurally incapable of moving the 47a
// golden.

import { formatDistanceWU } from './mapNavContext.js';
import { counted } from '../numberFormat.js';
import { ADVENTURE_EPISODES, validateEpisode } from '../../data/adventureEpisodes.js';
import { ADVENTURE_ARENA_SITES } from '../../data/adventureArenaSites.js';


export const MAP_ROUTE_RIBBON_SCHEMA = 'map_route_ribbon_v1';

/** Per-leg progress state. Non-colour semantics: the draw site maps these to glyph and line style
 *  as well as tone, so the ribbon still reads in forced-colors and for colour-blind players. */
export const RIBBON_LEG_STATE = Object.freeze({
  /** Flown. */
  DONE: 'done',
  /** The leg the executor is on right now. */
  ACTIVE: 'active',
  /** Not yet started. */
  AHEAD: 'ahead',
});

/** Interdiction bands. A WORD, not a colour — `interdict` is an authored probability and the
 *  identity forbids relying on hue alone. */
export const RIBBON_HAZARD = Object.freeze({
  CALM: 'calm',
  WATCHED: 'watched',
  CONTESTED: 'contested',
});

/** Action order, fixed so the draw site cannot reorder or invent a fifth control. */
export const RIBBON_ACTION_IDS = Object.freeze(['engage', 'pause', 'resume', 'disengage']);

/** Speed below which a time-to-waypoint estimate is meaningless rather than merely large. */
const ETA_MIN_SPEED_WU_S = 1;

/** Interdiction thresholds. Authored `interdict` is a 0..1 chance (`world._interdictChance`). */
const HAZARD_WATCHED_AT = 0.15;
const HAZARD_CONTESTED_AT = 0.35;

function finite(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function hasXZ(p) {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.z);
}

function distanceWU(a, b) {
  if (!hasXZ(a) || !hasXZ(b)) return null;
  return Math.hypot(a.x - b.x, a.z - b.z);
}

/** Look a sector name up out of either a Map or a plain object; fall back to the raw id. */
function sectorName(names, id) {
  if (!id) return '';
  if (names && typeof names.get === 'function') {
    const hit = names.get(id);
    if (hit) return String(hit);
  } else if (names && typeof names === 'object') {
    const hit = names[id];
    if (hit) return String(hit);
  }
  return String(id);
}

/** True while the executor's decomposed legs describe this exact plotted itinerary — the same
 *  from/to contract routeFollower's legsMatchRoute enforces on the sim side. When it fails, the
 *  executor is a leftover from an abandoned or completed trip and must not shadow the live route. */
function executorLegsMatchRoute(executor, planLegs) {
  const stored = executor && Array.isArray(executor.legs) ? executor.legs : null;
  if (!stored || stored.length !== planLegs.length) return false;
  for (let i = 0; i < stored.length; i++) {
    const plan = planLegs[i], leg = stored[i];
    if (!plan || !leg) return false;
    if (plan.from !== leg.fromSectorId || plan.to !== leg.toSectorId) return false;
  }
  return true;
}

export function hazardBandFor(interdict) {
  const p = finite(interdict, 0);
  if (p >= HAZARD_CONTESTED_AT) return RIBBON_HAZARD.CONTESTED;
  if (p >= HAZARD_WATCHED_AT) return RIBBON_HAZARD.WATCHED;
  return RIBBON_HAZARD.CALM;
}

/** Plain-language hazard label. Text, so the band never depends on colour to be understood. */
export function hazardLabelFor(band) {
  if (band === RIBBON_HAZARD.CONTESTED) return 'Contested';
  if (band === RIBBON_HAZARD.WATCHED) return 'Watched';
  return 'Calm';
}

/** `137` -> `2m 17s`. Seconds only below a minute; never returns a bare number. */
export function formatDurationS(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const total = Math.round(seconds);
  if (total < 60) return `${total}s`;
  const m = Math.floor(total / 60);
  const s = total % 60;
  if (m < 60) return s ? `${m}m ${s}s` : `${m}m`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function makeAction(id, label, available, reason, event) {
  return Object.freeze({ id, label, available: !!available, reason, event: available ? event : null });
}

/**
 * Resolve the ribbon's actions from real executor status.
 *
 * Availability comes from what `routeFollower` actually subscribes to, never from what would make
 * a tidy button row. The follower's `init` binds exactly `nav:engageRoute` and `nav:abortRoute`.
 */
function resolveRibbonActions(hasRoute, status, engaged) {
  const live = !!status && status !== 'idle' && status !== 'arrived';

  const engage = !hasRoute
    ? makeAction('engage', 'Engage', false, 'Click a destination on the chart, then Plot Course', 'nav:engageRoute')
    : live
      ? makeAction('engage', 'Engage', false, 'Already flying this route — Disengage to take back control', 'nav:engageRoute')
      : makeAction('engage', 'Engage', true, 'Fly the plotted route automatically', 'nav:engageRoute');

  // PAUSE HAS NO RUNTIME CONSUMER AND IS REPORTED AS SUCH. The route follower exposes engage and
  // abort; there is no hold-position verb. Shipping this as an enabled button that emits an event
  // nothing listens to is precisely the faked action this packet forbids, so it ships disabled
  // with the shipped equivalent named in the reason.
  const pause = makeAction(
    'pause',
    'Pause',
    false,
    'A route cannot be paused. Disengage keeps it, and Resume picks it up on the same leg.',
    null,
  );

  const resume = status === 'interrupted'
    ? makeAction('resume', 'Resume', true, 'Continue the route on the same leg', 'nav:engageRoute')
    : makeAction('resume', 'Resume', false,
      live ? 'Route is already running' : 'Nothing to resume — the route is not interrupted', 'nav:engageRoute');

  const disengage = live
    ? makeAction('disengage', 'Disengage', true, 'Stop flying — the route is kept for later', 'nav:abortRoute')
    : makeAction('disengage', 'Disengage', false, 'No route is being flown', 'nav:abortRoute');

  return Object.freeze({ order: RIBBON_ACTION_IDS, engage, pause, resume, disengage });
}

/**
 * Ring markers for accepted, uncleared Adventure episodes (fh2-content-first-hour-episode-board-card):
 * one marker per episode the pilot has taken whose fight has not been cleared, at its site centre,
 * in the same `mission-objective` marker kind the chart's objective target already uses — no new
 * marker system, and no teleport: the marker only says where to fly. Pure model like the ribbon:
 * the chart draw site reads it, this module never touches canvas. The shipped episode table is
 * empty today, so this is an empty list on the ordinary route; rows a validator rejects upstream
 * never mark. Site centres are sector-local (adventureArenaSites owns them); `center` is null when
 * the site has no authored centre, never invented.
 *
 * @param {object} [input]
 * @param {readonly object[]} [input.rows] episode table rows (default the shipped table)
 * @param {object|null} [input.state] live state, for accepted missions and cleared episodes
 * @param {readonly string[]} [input.acceptedIds] episode ids taken (union with state's active)
 * @param {readonly string[]|object} [input.cleared] cleared episode ids or the save's episodes map
 */
export function episodeRingMarkers(input = {}) {
  const src = input && typeof input === 'object' ? input : {};
  const rows = Array.isArray(src.rows) ? src.rows : ADVENTURE_EPISODES;
  const state = src.state && typeof src.state === 'object' ? src.state : null;
  const accepted = new Set();
  const addAccepted = (value) => { if (typeof value === 'string' && value) accepted.add(value); };
  for (const list of [src.acceptedIds, src.activeIds]) {
    if (Array.isArray(list)) for (const entry of list) addAccepted(typeof entry === 'string' ? entry : entry && (entry.episodeId || entry.id));
  }
  const active = state && state.missions && Array.isArray(state.missions.active) ? state.missions.active : [];
  for (const job of active) {
    if (!job) continue;
    addAccepted(job.episodeId || (job.params && job.params.episodeId));
    addAccepted(job.id != null ? String(job.id) : null);
    addAccepted(job.missionId != null ? String(job.missionId) : null);
    addAccepted(job.sourceOfferId);
  }
  const cleared = new Set();
  const addCleared = (id) => { if (typeof id === 'string' && id) cleared.add(id); };
  if (Array.isArray(src.cleared)) {
    for (const entry of src.cleared) addCleared(typeof entry === 'string' ? entry : entry && entry.episodeId || (entry && entry.id));
  } else if (src.cleared && typeof src.cleared === 'object') {
    for (const [id, value] of Object.entries(src.cleared)) if (value && (value.clearedAt != null || value === true)) addCleared(id);
  }
  const savedEpisodes = state && state.missions && state.missions.episodes;
  if (savedEpisodes && typeof savedEpisodes === 'object') {
    for (const [id, value] of Object.entries(savedEpisodes)) if (value && (value.clearedAt != null || value === true)) addCleared(id);
  }
  const markers = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object' || !accepted.has(row.id) || cleared.has(row.id)) continue;
    if (validateEpisode(row).length) continue;
    const site = ADVENTURE_ARENA_SITES.find((entry) => entry.siteId === row.siteId);
    markers.push(Object.freeze({
      kind: 'episode',
      markerKind: 'mission-objective',
      episodeId: row.id,
      label: row.name,
      siteId: row.siteId,
      sectorId: row.sectorId,
      placeName: (site && site.name) || row.siteId,
      center: site && site.center ? Object.freeze({ x: site.center.x, z: site.center.z }) : null,
      radiusWu: row.ring.radiusWu,
    }));
  }
  return Object.freeze(markers);
}

/**
 * Build the ribbon record.
 *
 * @param {object} [input]
 * @param {object|null} [input.route]        `nav.route` — `{legs:[{from,to,fuel,charge,interdict}], totalFuel, totalHops}`
 * @param {object|null} [input.executor]     the map's executor adapter output (`readRouteExecutorForMap`)
 * @param {{x:number,z:number}|null} [input.playerGlobal]
 * @param {number} [input.playerSpeedWUs]    current ship speed, for an honest at-current-speed ETA
 * @param {Map|object|null} [input.sectorNames]
 * @param {object} [input.episodes] episode marker inputs, see `episodeRingMarkers`
 * @returns {Readonly<object>} never null
 */
export function resolveRouteRibbon(input = {}) {
  const src = input || {};
  const route = src.route && typeof src.route === 'object' ? src.route : null;
  const executor = src.executor && typeof src.executor === 'object' ? src.executor : null;
  const names = src.sectorNames || null;
  const playerGlobal = hasXZ(src.playerGlobal) ? { x: src.playerGlobal.x, z: src.playerGlobal.z } : null;
  const speed = finite(src.playerSpeedWUs, 0);

  const planLegs = route && Array.isArray(route.legs) ? route.legs : [];
  // A replot rewrites nav.route while nav.executor still names the abandoned (or already-flown)
  // itinerary — interrupt clears engagement but keeps the old destination stamped. When both
  // exist and disagree, the plotted route is the committed answer and the executor is treated
  // as absent; a routeless executor (arrival already consumed the route) keeps its own answers.
  const routeTerminal = planLegs.length ? planLegs[planLegs.length - 1].to : null;
  const exec = executor
    && (!routeTerminal
      || (executor.destinationSectorId === routeTerminal
        && (!Array.isArray(executor.legs) || executorLegsMatchRoute(executor, planLegs))))
    ? executor
    : null;

  const status = exec && exec.status ? String(exec.status) : null;
  const engaged = !!(exec && exec.engaged);
  const live = !!status && status !== 'idle' && status !== 'arrived';

  // The PLAN. Prefer the executor's own decomposed legs once it exists — those are the legs
  // actually being flown, and they carry resolved targets — but keep the planned legs as the
  // source of fuel/charge/interdict, which the executor does not copy.
  const execLegs = exec && Array.isArray(exec.legs) ? exec.legs : [];
  const legCount = Math.max(planLegs.length, execLegs.length,
    Number.isFinite(exec && exec.legCount) ? exec.legCount : 0);

  const hasRoute = legCount > 0;
  const actions = resolveRibbonActions(hasRoute, status, engaged);
  // Accepted-episode ring markers ride the same record the chart already reads every draw;
  // empty unless the caller passes episode state (the shipped table has no rows today).
  const episodeMarkers = episodeRingMarkers(src.episodes);

  if (!hasRoute) {
    // CONTEXTUAL: no route, no ribbon. The reason is still published so a caller that wants to
    // explain the absence (the Travel tab does) has words to use rather than rendering a blank.
    return Object.freeze({
      schema: MAP_ROUTE_RIBBON_SCHEMA,
      visible: false,
      reason: 'No route yet — click a destination on the chart, then Plot Course.',
      status,
      engaged: false,
      live: false,
      legs: Object.freeze([]),
      activeLegIndex: -1,
      destination: null,
      arrival: null,
      totals: Object.freeze({ legs: 0, legsRemaining: 0, fuel: 0, fuelRemaining: 0, chargeS: 0 }),
      nextWaypoint: null,
      eta: Object.freeze({ available: false, seconds: null, label: '—', reason: 'No route is plotted yet' }),
      interruption: null,
      actions,
      episodeMarkers,
    });
  }

  const activeLegIndex = live && Number.isFinite(exec && exec.legIndex)
    ? Math.max(0, Math.min(legCount - 1, exec.legIndex))
    : -1;

  const legs = [];
  let fuelRemaining = 0;
  let chargeRemaining = 0;
  let fuelTotal = 0;

  for (let i = 0; i < legCount; i++) {
    const plan = planLegs[i] || null;
    const exec = execLegs[i] || null;
    const fromSectorId = (plan && plan.from) || (exec && exec.fromSectorId) || null;
    const toSectorId = (plan && plan.to) || (exec && exec.toSectorId) || null;
    const fuel = finite(plan && plan.fuel, 0);
    const chargeS = finite(plan && plan.charge, 0);
    const interdict = finite(plan && plan.interdict, 0);
    const band = hazardBandFor(interdict);

    const state = activeLegIndex < 0
      ? RIBBON_LEG_STATE.AHEAD
      : i < activeLegIndex
        ? RIBBON_LEG_STATE.DONE
        : i === activeLegIndex
          ? RIBBON_LEG_STATE.ACTIVE
          : RIBBON_LEG_STATE.AHEAD;

    fuelTotal += fuel;
    if (state !== RIBBON_LEG_STATE.DONE) {
      fuelRemaining += fuel;
      chargeRemaining += chargeS;
    }

    legs.push(Object.freeze({
      index: i,
      state,
      fromSectorId,
      toSectorId,
      fromName: sectorName(names, fromSectorId),
      toName: sectorName(names, toSectorId),
      // The executor's label names the physical object being flown to (a gate); the plan only
      // knows sectors. Prefer the concrete one when the executor has decomposed the leg.
      label: (exec && exec.label) || (toSectorId ? sectorName(names, toSectorId) : `Leg ${i + 1}`),
      fuel,
      chargeS,
      interdict,
      hazard: band,
      hazardLabel: hazardLabelFor(band),
      // `resolved:false` means the atlas found no flyable endpoint for this leg. Surfacing it lets
      // the ribbon warn BEFORE the follower turns it into an interruption.
      resolved: exec ? exec.resolved !== false : true,
      target: exec && hasXZ(exec.target) ? Object.freeze({ x: exec.target.x, z: exec.target.z }) : null,
    }));
  }

  const finalLeg = legs[legs.length - 1] || null;
  const destinationSectorId = (exec && exec.destinationSectorId)
    || (finalLeg && finalLeg.toSectorId)
    || null;

  const activeLeg = activeLegIndex >= 0 ? legs[activeLegIndex] : null;

  // NEXT WAYPOINT — the concrete thing the ship is flying at right now, in the global frame.
  let nextWaypoint = null;
  if (activeLeg) {
    const target = activeLeg.target
      || (hasXZ(exec && exec.legTarget) ? { x: exec.legTarget.x, z: exec.legTarget.z } : null);
    if (target) {
      const d = distanceWU(playerGlobal, target);
      nextWaypoint = Object.freeze({
        label: activeLeg.label,
        sectorId: activeLeg.toSectorId,
        globalPos: Object.freeze({ x: target.x, z: target.z }),
        distanceWU: d,
        distanceLabel: d == null ? '—' : formatDistanceWU(d),
      });
    } else {
      nextWaypoint = Object.freeze({
        label: activeLeg.label,
        sectorId: activeLeg.toSectorId,
        globalPos: null,
        distanceWU: null,
        distanceLabel: '—',
      });
    }
  }

  // ETA — real distance over real speed, or an explicit refusal. Never a fabricated number.
  let eta;
  if (!activeLeg) {
    eta = { available: false, seconds: null, label: '—', reason: 'Engage the route to estimate arrival' };
  } else if (!nextWaypoint || nextWaypoint.distanceWU == null) {
    eta = { available: false, seconds: null, label: '—', reason: 'Next waypoint has no resolved position' };
  } else if (speed < ETA_MIN_SPEED_WU_S) {
    eta = { available: false, seconds: null, label: '—', reason: 'Hold way on to estimate — the ship is not making speed' };
  } else {
    const seconds = nextWaypoint.distanceWU / speed;
    eta = {
      available: true,
      seconds,
      label: formatDurationS(seconds),
      reason: 'To next waypoint at current speed',
    };
  }

  const interruption = status === 'interrupted'
    ? Object.freeze({
      active: true,
      reason: (exec && exec.interruptReason) ? String(exec.interruptReason) : 'unknown',
      label: (exec && exec.interruptReason)
        ? `Interrupted — ${String(exec.interruptReason).replace(/[-_]+/g, ' ')}`
        : 'Interrupted',
      // Interruption never orphans an itinerary: the executor keeps its legs and its legIndex.
      resumable: true,
    })
    : null;

  const legsRemaining = activeLegIndex < 0 ? legCount : legCount - activeLegIndex;

  return Object.freeze({
    schema: MAP_ROUTE_RIBBON_SCHEMA,
    visible: true,
    // An INTERRUPTED executor is technically still "live" (it is neither idle nor arrived, and it
    // keeps its legs so it can resume), but reporting it as "Flying leg 2 of 2" would be a plain
    // lie to the pilot — the ship is not flying it. Interruption owns the headline.
    reason: interruption
      ? `${interruption.label} — leg ${activeLegIndex + 1} of ${legCount}`
      : live
        ? `Flying leg ${activeLegIndex + 1} of ${legCount}`
        : `${counted(legCount, 'leg', 'legs')} plotted — not engaged`,
    status,
    engaged,
    live,
    legs: Object.freeze(legs),
    activeLegIndex,
    destination: destinationSectorId
      ? Object.freeze({ sectorId: destinationSectorId, name: sectorName(names, destinationSectorId) })
      : null,
    arrival: finalLeg
      ? Object.freeze({
        sectorId: finalLeg.toSectorId,
        name: finalLeg.toName,
        label: `Arrive ${finalLeg.toName}`,
      })
      : null,
    totals: Object.freeze({
      legs: legCount,
      legsRemaining,
      fuel: finite(route && route.totalFuel, fuelTotal),
      fuelRemaining,
      chargeS: chargeRemaining,
      chargeLabel: formatDurationS(chargeRemaining),
    }),
    nextWaypoint,
    eta: Object.freeze(eta),
    interruption,
    actions,
    episodeMarkers,
  });
}

function routeCrossesSectors(route) {
  const legs = route && Array.isArray(route.legs) ? route.legs : [];
  const sectors = new Set();
  for (const leg of legs) {
    if (!leg) continue;
    if (leg.from) sectors.add(leg.from);
    if (leg.to) sectors.add(leg.to);
  }
  return sectors.size >= 2;
}

/** One line for a plotted, not-yet-engaged cross-sector route. Empty when there is nothing to teach. */
export function plottedRouteEngageTeach(route, { engaged = false, mapHome = 'Star Map', mapLabel = '' } = {}) {
  if (engaged || !routeCrossesSectors(route)) return '';
  const where = String(mapHome || 'Star Map');
  const key = String(mapLabel || '').trim();
  return key ? `Open the ${where} ${key} to jump.` : `Open the ${where} to jump.`;
}
