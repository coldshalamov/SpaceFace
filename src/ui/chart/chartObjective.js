// Chart objective — one route source for the chart's objective, its route polyline and
// its travel estimate, folded from the three map route modules it replaces
// (chartObjectiveLine.js, mapRouteRibbon.js, routePreview.js) plus the chart-open fit.
//
// The objective, the route polyline and the travel estimate come from the one route
// source the autopilot already uses: a plotted `nav.route` when one exists, else the
// shipped planner's preview path (`_previewPathTo` in galaxyMap.js, which prefers
// `world.computeRoute` and falls back to `computePreviewRoute` below), else — when no
// charted path to the goal exists yet — the straight dashed way to the goal sector, so
// the player still sees which way the job points. Drawing is the chart screen's job:
// this module returns plain points/records and never touches canvas, DOM or state.
// The dashed objective stroke is 2 px in the objective colour with static [6, 6]
// dashes (the screen's `_drawGalaxy`), so reduced motion needs no special case: the
// line never animates.
//
// The contamination read and the faction-front nudges are two more layers on the same
// chart-layer table (chartLayers.js registers the two layer records at the bottom of
// this file): contamination marks are surveyed sectors tinted by their saved survey
// note, front marks are the border posts where a lane crosses between holders.

import { counted, pluralWord } from '../numberFormat.js';
import { formatDistanceWU } from '../map/mapNavContext.js';
import { ADVENTURE_EPISODES, validateEpisode } from '../../data/adventureEpisodes.js';
import { ADVENTURE_ARENA_SITES } from '../../data/adventureArenaSites.js';
import { contaminationBandFor } from '../../data/alienEcology.js';
import { CONTESTED_SECTOR_BY_PAIR } from '../../data/conflictZones.js';
import { sectorGlobalOrigin } from '../../data/sectorCoordinates.js';
import { SECTORS } from '../../data/sectors.js';
import { MAP_PRESET_SPAN_WU, MAP_SPAN_MAX_WU } from './chartInput.js';
import { chartBandRank } from './chartLod.js';

function num(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function pointXZ(p) {
  if (!p) return null;
  const x = num(p.x, NaN);
  const z = num(p.z != null ? p.z : p.y, NaN);
  return Number.isFinite(x) && Number.isFinite(z) ? { x, z } : null;
}

// ---------------------------------------------------------------------------------------------
// Route preview — the folded routePreview.js: a shortest-hop walk through charted
// sectors (an uncharted final destination allowed) and the honest cost line. This is
// the fallback the shipped planner's preview falls back to, so the chart's preview
// polyline and the flown course share one source instead of two.
// ---------------------------------------------------------------------------------------------

/** Find a shortest-hop preview through charted sectors, allowing an uncharted final destination. */
export function computePreviewRoute(sectors, startSectorId, targetSectorId, isCharted) {
  if (!startSectorId || !targetSectorId || startSectorId === targetSectorId) return null;
  const records = Array.isArray(sectors) ? sectors : [];
  const charted = typeof isCharted === 'function' ? isCharted : () => false;
  const nodeById = new Map(records.map((sector) => [sector.id, sector]));

  const dist = new Map();
  const prev = new Map();
  const visited = new Set();
  const pq = [startSectorId];

  dist.set(startSectorId, 0);

  while (pq.length) {
    let bi = 0;
    for (let i = 1; i < pq.length; i += 1) {
      if ((dist.get(pq[i]) ?? Infinity) < (dist.get(pq[bi]) ?? Infinity)) bi = i;
    }
    const u = pq.splice(bi, 1)[0];
    if (visited.has(u)) continue;
    visited.add(u);
    if (u === targetSectorId) break;

    const sector = nodeById.get(u);
    if (!sector) continue;

    const neighbors = Array.isArray(sector.neighbors) ? sector.neighbors : [];
    for (const v of neighbors) {
      const next = nodeById.get(v);
      if (!next) continue;
      if (!charted(next) && v !== targetSectorId) continue;

      const alt = (dist.get(u) ?? 0) + 1;
      if (alt < (dist.get(v) ?? Infinity)) {
        dist.set(v, alt);
        prev.set(v, u);
        pq.push(v);
      }
    }
  }

  if (!prev.has(targetSectorId)) return null;

  const path = [];
  let curr = targetSectorId;
  while (curr) {
    path.push(curr);
    curr = prev.get(curr);
  }
  return path.reverse();
}

/**
 * Format a world-owned route cost, or a local fallback path's hop count without guessing fuel.
 */
export function formatRoutePlanCost(route, fallbackPath = null) {
  if (route && typeof route === 'object') {
    const legs = Array.isArray(route.legs) ? route.legs : [];
    const reportedHops = Number(route.totalHops);
    const hops = Number.isFinite(reportedHops) && reportedHops >= 0
      ? Math.floor(reportedHops)
      : legs.length;
    let fuel = Number(route.totalFuel);
    if (!Number.isFinite(fuel) && legs.length && legs.every((leg) => Number.isFinite(Number(leg && leg.fuel)))) {
      fuel = legs.reduce((sum, leg) => sum + Number(leg.fuel), 0);
    }
    if (hops > 0 && Number.isFinite(fuel) && fuel >= 0) {
      return `${hops} ${pluralWord(hops, 'Jump', 'Jumps')} (Fuel: ${Math.round(fuel)} Units)`;
    }
  }

  if (Array.isArray(fallbackPath) && fallbackPath.length > 1) {
    const hops = fallbackPath.length - 1;
    return `${hops} ${pluralWord(hops, 'Jump', 'Jumps')} (Fuel unavailable)`;
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Objective route — the folded chartObjectiveLine.js, grown from a straight
// ship->goal segment to the route polyline: ship, then each sector token on the
// route the autopilot would fly, then the goal. Suppression rules are the folded
// module's, unchanged: no tracked goal, goal in this sector, a plotted route that
// already reaches the goal while the route layer is on (the Hand beam shows it), a
// line being laid right now, or both route and mission layers off all draw nothing.
// ---------------------------------------------------------------------------------------------

function finitePoint(p) {
  if (!p || !Number.isFinite(Number(p.x)) || !Number.isFinite(Number(p.y))) return null;
  return { x: Number(p.x), y: Number(p.y) };
}

function pointAt(pointForSector, sectorId) {
  if (!pointForSector || !sectorId) return null;
  if (typeof pointForSector.get === 'function') return finitePoint(pointForSector.get(sectorId));
  if (typeof pointForSector === 'function') return finitePoint(pointForSector(sectorId));
  return null;
}

function chainIds(ids, here, goalSectorId) {
  if (!Array.isArray(ids) || !here || !goalSectorId || ids.length < 2) return null;
  const clean = [];
  for (const id of ids) {
    if (typeof id !== 'string' || !id) continue;
    if (clean[clean.length - 1] !== id) clean.push(id);
  }
  if (clean.length < 2 || clean[clean.length - 1] !== goalSectorId) return null;
  if (clean[0] !== here) clean.unshift(here);
  return clean;
}

function legsToChainIds(route, here, goalSectorId) {
  const legs = route && Array.isArray(route.legs) ? route.legs : [];
  if (!legs.length) return null;
  const ids = [legs[0].from, ...legs.map((leg) => leg && leg.to)];
  return chainIds(ids, here, goalSectorId);
}

/**
 * The objective route record for the chart layer: screen points (ship first, goal
 * last), the sector chain they run through, the travel estimate from the same route
 * source, and the objective marker at the goal end.
 *
 * @param {object} input
 * @param {object|null} input.goal  live goal record (`activeMapGoal`: {sectorId, label, pos, ...})
 * @param {string} input.currentSectorId  the sector the ship is standing in
 * @param {object|null} [input.route]  plotted `nav.route` ({legs:[{from,to}]}) or null
 * @param {string[]|null} [input.routeSectorIds]  preview/plotted sector chain from the
 *   one route source (the planner preview); wins over the plotted legs when supplied
 * @param {object|null} [input.routePlan]  the planner's route record for the estimate
 * @param {boolean} [input.routeLayer]  chart route layer on
 * @param {boolean} [input.missionLayer]  chart mission layer on
 * @param {boolean} [input.layingLine]  a course line is being laid (Hand preview showing)
 * @param {{x:number,y:number}|null} [input.shipPoint]  ship's screen point (falls back to
 *   its home sector's token point)
 * @param {Map|Function} [input.pointForSector]  sector id -> screen point (Map or function)
 * @returns {Readonly<object>|null} {points, sectorIds, hops, estimate, straight, marker} or null
 */
export function chartObjectiveRoute(input = {}) {
  const {
    goal,
    currentSectorId: here,
    route = null,
    routeSectorIds = null,
    routePlan = null,
    routeLayer = false,
    missionLayer = false,
    layingLine = false,
    shipPoint = null,
    pointForSector = null,
  } = input || {};
  if (!goal || !goal.sectorId) return null;
  if (!(routeLayer || missionLayer)) return null;
  if (layingLine) return null;
  if (!here || goal.sectorId === here) return null;
  const legs = route && Array.isArray(route.legs) ? route.legs : [];
  const routeDest = legs.length ? legs[legs.length - 1].to : null;
  if (routeLayer && routeDest && routeDest === goal.sectorId) return null;
  const ship = finitePoint(shipPoint) || pointAt(pointForSector, here);
  const dest = pointAt(pointForSector, goal.sectorId);
  if (!ship || !dest) return null;
  if (Math.hypot(dest.x - ship.x, dest.y - ship.y) < 1) return null;

  const sectorIds = chainIds(routeSectorIds, here, goal.sectorId)
    || legsToChainIds(route, here, goal.sectorId)
    || [here, goal.sectorId];
  const points = [ship];
  for (const id of sectorIds.slice(1)) {
    const p = pointAt(pointForSector, id);
    if (p) points.push(p);
  }
  const lastPoint = points[points.length - 1];
  if (!lastPoint || Math.hypot(lastPoint.x - dest.x, lastPoint.y - dest.y) >= 1) points.push(dest);

  return Object.freeze({
    points: Object.freeze(points),
    sectorIds: Object.freeze([...sectorIds]),
    hops: sectorIds.length - 1,
    estimate: formatRoutePlanCost(routePlan || route, sectorIds.length > 1 ? sectorIds : null),
    straight: sectorIds.length === 2 && points.length === 2,
    marker: Object.freeze({
      kind: goal.markerKind || null,
      sectorId: goal.sectorId,
      label: goal.label != null ? String(goal.label) : null,
      missionId: goal.missionId || null,
      pos: goal.pos && Number.isFinite(Number(goal.pos.x)) && Number.isFinite(Number(goal.pos.z))
        ? Object.freeze({ x: Number(goal.pos.x), z: Number(goal.pos.z) }) : null,
    }),
  });
}

/**
 * Screen points for the dashed objective stroke (ship first, goal last), or null
 * when some other line already shows the way. `chartObjectiveRoute` without the
 * record around it; the polyline runs through the route's sectors when a chain is
 * supplied (or plotted), and straight ship->goal when no charted path exists yet.
 */
export function chartObjectiveLinePoints(input = {}) {
  const record = chartObjectiveRoute(input);
  return record ? record.points : null;
}

// ---------------------------------------------------------------------------------------------
// Chart-open fit — where a plain chart open frames itself: fitted to the ship and
// the objective together, or on the ship at local zoom when there is no objective
// point. Points are GLOBAL {x, z} (sector origins for an off-sector objective, the
// objective fix for an in-sector one); the caller converts legacy galaxy graph
// coords where its frame needs them. Span is the minor-axis span (mapCamera's
// convention), so span >= the ship-objective distance frames both points.
// ---------------------------------------------------------------------------------------------

export const CHART_OPEN_LOCAL_SPAN_WU = MAP_PRESET_SPAN_WU.local;

/**
 * @param {object} [input]
 * @param {{x:number,z:number}|{x:number,y:number}|null} [input.ship]  ship point (global)
 * @param {{x:number,z:number}|{x:number,y:number}|null} [input.objective]  objective point (global)
 * @param {number} [input.pad]  headroom multiplier on the ship-objective distance (default 1.35)
 * @param {number|null} [input.minSpanWU]  span floor (default the local preset span)
 * @param {number|null} [input.maxSpanWU]  span ceiling (default MAP_SPAN_MAX_WU)
 * @param {number|null} [input.localSpanWU]  the no-objective local span (default the local preset)
 * @returns {Readonly<object>|null} {focusGlobal, spanWU, hasObjective, fitsBoth, points} or null with no ship point
 */
export function chartOpenFit(input = {}) {
  const src = input || {};
  const ship = pointXZ(src.ship);
  if (!ship) return null;
  const objective = pointXZ(src.objective);
  const localSpan = Math.max(1, num(src.localSpanWU, CHART_OPEN_LOCAL_SPAN_WU) || CHART_OPEN_LOCAL_SPAN_WU);
  const minSpan = Math.max(1, num(src.minSpanWU, localSpan) || localSpan);
  const maxSpanRaw = num(src.maxSpanWU, MAP_SPAN_MAX_WU);
  const maxSpan = Math.max(minSpan, Number.isFinite(maxSpanRaw) && maxSpanRaw > 0 ? maxSpanRaw : MAP_SPAN_MAX_WU);
  const clampSpan = (span) => Math.max(minSpan, Math.min(maxSpan, span));
  if (!objective) {
    return Object.freeze({
      focusGlobal: Object.freeze({ ...ship }),
      spanWU: clampSpan(localSpan),
      hasObjective: false,
      fitsBoth: false,
      points: Object.freeze([Object.freeze({ ...ship })]),
    });
  }
  const pad = Math.max(1, num(src.pad, 1.35) || 1.35);
  const distance = Math.hypot(objective.x - ship.x, objective.z - ship.z);
  const spanWU = clampSpan(Math.max(localSpan, distance * pad));
  return Object.freeze({
    focusGlobal: Object.freeze({ x: (ship.x + objective.x) / 2, z: (ship.z + objective.z) / 2 }),
    spanWU,
    hasObjective: true,
    fitsBoth: spanWU >= distance,
    points: Object.freeze([Object.freeze({ ...ship }), Object.freeze({ ...objective })]),
  });
}

// ---------------------------------------------------------------------------------------------
// Route ribbon model — the folded mapRouteRibbon.js, verbatim below the imports: the
// plotted route joined to live execution (legs, totals, honest ETA, the engage /
// pause / resume / disengage action matrix) plus the accepted-episode ring markers
// and the plotted-route teach line the HUD reads.
// ---------------------------------------------------------------------------------------------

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

// ---------------------------------------------------------------------------------------------
// Contamination and faction-front layers — the two reads the old chart add-on jobs
// wanted, as layers on the same table (chartLayers.js). Contamination is the saved
// survey note only (`contaminationBandFor`): a surveyed sector tints clean, traces
// or heavy, and an unsurveyed one shows nothing. A front is the border post where a
// lane crosses from one holder to another (`factionFrontFor` reads the war/tense
// stance for the lane dressing; the marks here are the posts themselves).
// ---------------------------------------------------------------------------------------------

export const CONTAMINATION_FILL = Object.freeze({
  heavy: 'rgba(255, 77, 61, 0.34)',
  traces: 'rgba(242, 185, 80, 0.26)',
  clean: 'rgba(155, 216, 160, 0.20)',
});

/** The plain chart read of one sector's surveyed contamination, or null when unsurveyed. */
export function contaminationMarkFor(state, sectorId) {
  if (!state || !sectorId) return null;
  const band = contaminationBandFor(state, sectorId);
  if (!band) return null;
  return Object.freeze({
    sectorId,
    band,
    label: `contamination ${band}`,
    fill: CONTAMINATION_FILL[band] || CONTAMINATION_FILL.clean,
  });
}

/** War / tense / null for a holder pair, from the factions' own conflict record. */
export function factionFrontFor(state, ownerA, ownerB) {
  if (!ownerA || !ownerB || ownerA === ownerB) return null;
  const key = ownerA < ownerB ? `${ownerA}:${ownerB}` : `${ownerB}:${ownerA}`;
  if (!Object.prototype.hasOwnProperty.call(CONTESTED_SECTOR_BY_PAIR, key)) return null;
  const rec = state && state.conflicts ? state.conflicts[key] : null;
  const tension = Number(rec && rec.tension) || 0;
  const stance = String((rec && rec.state) || 'cold').toLowerCase();
  if (stance === 'war' || tension >= 75) return 'war';
  if (stance === 'tense' || tension >= 40) return 'tense';
  return null;
}

function chartLayerMark(layerId, markKind, fields) {
  const name = fields.name != null ? String(fields.name) : null;
  return Object.freeze({
    layerId,
    markKind,
    kind: fields.kind,
    featureId: fields.featureId,
    x: num(fields.x),
    z: num(fields.z),
    radius: Math.max(0, num(fields.radius)),
    name,
    label: fields.label != null ? String(fields.label) : name,
    showLabel: !!fields.showLabel,
    sectorId: fields.sectorId || null,
    factionId: fields.factionId || null,
    hostile: !!fields.hostile,
    stance: fields.stance || null,
    role: fields.role || null,
    ghost: !!fields.ghost,
    remembered: !!fields.remembered,
    confidence: fields.confidence != null ? num(fields.confidence, 1) : null,
    count: fields.count != null ? num(fields.count) : 0,
    hazardType: fields.hazardType || null,
    vx: num(fields.vx),
    vz: num(fields.vz),
    rot: num(fields.rot),
    fromSectorId: fields.fromSectorId || null,
    toSectorId: fields.toSectorId || null,
    targetSectorId: fields.targetSectorId || null,
    current: !!fields.current,
    focusable: true,
    focusId: String(fields.featureId),
  });
}

function svgMark(paths) {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
}

function sectorFeaturesOf(model, opts) {
  if (model && typeof model.featuresForBand === 'function') {
    return model.featuresForBand('system').filter((f) => f && f.kind === 'sector');
  }
  if (opts && Array.isArray(opts.features)) {
    return opts.features.filter((f) => f && f.kind === 'sector');
  }
  return SECTORS.filter((s) => s && s.id).map((record) => {
    const origin = sectorGlobalOrigin(record.id);
    return {
      id: `sector:${record.id}`,
      kind: 'sector',
      name: record.name || record.id,
      x: origin.x,
      z: origin.z,
      radius: num(record.worldRadius, 4096) || 4096,
      sectorId: record.id,
      factionId: record.owner || record.factionId || null,
    };
  });
}

/** Contamination marks over a chart model (or the sector catalog) at the system band and closer. */
export function contaminationMarks(model, band, _camera, opts = {}) {
  if (chartBandRank(band) < chartBandRank('system')) return [];
  const state = opts.state || null;
  if (!state) return [];
  const out = [];
  for (const f of sectorFeaturesOf(model, opts)) {
    const mark = contaminationMarkFor(state, f.sectorId);
    if (!mark) continue;
    out.push(chartLayerMark('contamination', `contamination-${mark.band}`, {
      kind: 'contamination',
      featureId: `contamination:${f.sectorId}`,
      x: f.x,
      z: f.z,
      radius: f.radius,
      name: f.name,
      label: `${f.name || f.sectorId} · ${mark.label}`,
      sectorId: f.sectorId,
      factionId: f.factionId,
      current: f.current,
    }));
  }
  return out;
}

/** Faction-front posts over a chart model at the system band and closer. */
export function factionFrontMarks(model, band, _camera, opts = {}) {
  if (chartBandRank(band) < chartBandRank('system')) return [];
  const features = model && typeof model.featuresForBand === 'function'
    ? model.featuresForBand('system')
    : Array.isArray(opts.features) ? opts.features : [];
  const out = [];
  for (const f of features) {
    if (!f || f.kind !== 'front') continue;
    out.push(chartLayerMark('faction-fronts', 'front', {
      kind: 'front',
      featureId: f.id,
      x: f.x,
      z: f.z,
      radius: f.radius,
      name: f.name,
      label: f.name,
      sectorId: f.sectorId,
      factionId: f.factionId,
      fromSectorId: f.fromSectorId,
      toSectorId: f.toSectorId,
    }));
  }
  return out;
}

function defineChartObjectiveLayer(def) {
  const minRank = chartBandRank(def.minBand);
  return Object.freeze({
    id: def.id,
    label: def.label,
    meaning: def.meaning,
    minBand: def.minBand,
    kinds: Object.freeze([...def.kinds]),
    legend: Object.freeze(def.legend.map((row) => Object.freeze({ ...row }))),
    visibleAt(band) {
      return chartBandRank(band) >= minRank;
    },
    marksFor(model, band, camera, opts = {}) {
      if (chartBandRank(band) < minRank) return [];
      return def.marks(model, band, camera, opts);
    },
  });
}

/** The contamination layer record chartLayers.js registers on the one layer table. */
export const CHART_CONTAMINATION_LAYER = defineChartObjectiveLayer({
  id: 'contamination',
  label: 'Contamination',
  meaning: 'Surveyed contamination, read off your saved survey note: clean, traces or heavy. Unsurveyed space shows nothing.',
  minBand: 'system',
  kinds: ['contamination'],
  legend: [
    { markKind: 'contamination-clean', label: 'Contamination — clean', meaning: 'You surveyed this sector and it read clean.', svg: svgMark('<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>') },
    { markKind: 'contamination-traces', label: 'Contamination — traces', meaning: 'You surveyed this sector and found traces — growth confirmed, keep your distance.', svg: svgMark('<circle cx="12" cy="12" r="8.5"/><circle cx="10" cy="10" r="1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="13.5" r="1.4" fill="currentColor" stroke="none"/>') },
    { markKind: 'contamination-heavy', label: 'Contamination — heavy', meaning: 'You surveyed this sector and it read heavy — bloom or deep traces. Keep clear, or go in ready.', svg: svgMark('<circle cx="12" cy="12" r="8.5"/><path d="M12 7v6M12 16.5v.5"/>') },
  ],
  marks: contaminationMarks,
});

/** The faction-front layer record chartLayers.js registers on the one layer table. */
export const CHART_FACTION_FRONT_LAYER = defineChartObjectiveLayer({
  id: 'faction-fronts',
  label: 'Faction fronts',
  meaning: 'Where a lane crosses from one holder to another — expect trouble there.',
  minBand: 'system',
  kinds: ['front'],
  legend: [
    { markKind: 'front', label: 'Faction front', meaning: 'Where a lane crosses from one holder to another — expect trouble there.', svg: svgMark('<circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="7.5" stroke-dasharray="3 3"/>') },
  ],
  marks: factionFrontMarks,
});
