// The one answer to "which station does E fly me to?" (2026-11-20, fly-to-berth from any distance).
// input.js acts on it and the flight helm (flightHelm.js) prints the same station on its prompt, so
// the words on screen can never name a different berth than the key flies to. Pure reads only.

import { resolveEntitySelection } from './sim/stableSelection.js';
import { resolveWaypointPresentationEntity, resolveWaypointPresentationPosition } from './navigationWaypoint.js';
import { objectiveIsOffSector } from './objectiveSector.js';
import { travelFromPose } from './units.js';
import { isSwarmGlass } from './swarmGlass.js';
import { berthAnchorFor } from '../data/collisionProxyManifests.js';

// The berth-anchor read lives in src/data/collisionProxyManifests.js because the simulation
// (onboarding's objective distance) and this UI module must measure to the same point. Re-exported
// here so the helm and its existing callers keep one import site.
export { berthAnchorFor };

/** A station the ship may be flown to: alive, placed, not hostile, not a gate, not a body with
 *  no berth doors. A Customs Gate is a normal dockable body (toll, scan and refuel doors; missions
 *  send pilots there), so it is offered like any other station. */
export function isDockableStation(e) {
  return !!(e && e.alive !== false && e.type === 'station' && e.pos
    && !(e.data && (e.data.hostile === true || e.data.dockable === false || e.data.isGate === true || e.data.dockless === true)));
}

function entityById(state, id) {
  if (id == null || !state || !state.entities || typeof state.entities.get !== 'function') return null;
  return state.entities.get(id) || null;
}

// Live position resolvers for goals bound to a moving target. Kept off the view record so the
// public shape stays plain, and created once per flight-guidance resolve rather than per frame.
const livePositionResolvers = new WeakMap();

/** True when the station stands in the sector the ship is in. A waypoint that names a station
 *  three sectors away is a jump order, not a berth: the chip must not promise a fly-to-berth
 *  run the autopilot cannot make. A station with no sector stamp counts as local (fixtures and
 *  hand-built states predate the stamp). */
function stationInCurrentSector(state, station) {
  if (!station) return false;
  const currentSectorId = state && state.world && state.world.currentSectorId;
  if (!currentSectorId) return true;
  const home = station.homeSectorId
    || (station.data && (station.data.homeSectorId || station.data.sectorId))
    || null;
  return !home || home === currentSectorId;
}

function dockableStationsList(state) {
  if (!state) return [];
  const raw = (state.entityIndex && (state.entityIndex.dockStations || state.entityIndex.stations)) || state.entityList || [];
  const out = [];
  for (const e of raw) {
    if (isDockableStation(e)) out.push(e);
  }
  return out;
}

/** The dockable station with this catalogue id in the sector the ship is in, or null. */
export function stationByStationId(state, stationId) {
  if (!stationId || !state) return null;
  const byId = state.entityIndex && state.entityIndex.byStationId;
  const indexed = byId && typeof byId.get === 'function' ? byId.get(stationId) : null;
  if (isDockableStation(indexed) && stationInCurrentSector(state, indexed)) return indexed;
  for (const e of dockableStationsList(state)) {
    if (e.data && e.data.stationId === stationId && stationInCurrentSector(state, e)) return e;
  }
  return null;
}

/** Dockable stations of the sector the ship is in; a name fallback must never match a berth
 *  across a sector line. */
function localDockableStations(state) {
  return dockableStationsList(state).filter((e) => stationInCurrentSector(state, e));
}

// Only an identity can merge two cues. A job may mention a port or carry its
// receiving stationId while the current physical target is still a moving hull.
function waypointStation(state, wp) {
  if (!wp || objectiveIsOffSector(state, wp)) return null;
  const bound = wp.stable ? resolveEntitySelection(state, wp.stable)
    : wp.presentationEntityId != null ? resolveWaypointPresentationEntity(state, wp)
    : entityById(state, wp.targetEntityId);
  if (isDockableStation(bound)) return stationInCurrentSector(state, bound) ? bound : null;
  if (wp.stationId && !wp.pos) return stationByStationId(state, wp.stationId);
  if (!wp.berthAutopilot && (wp.stable || wp.presentationEntityId != null || wp.targetEntityId != null)) return null;
  return stationByStationId(state, wp.berthStationId || wp.stationId || wp.destStationId || wp.targetStationId);
}

function stationMatchingWaypoint(state, wp, station) {
  if (station) return station;
  if (!wp || !state || objectiveIsOffSector(state, wp) || wp.stable || wp.targetEntityId != null
    || wp.presentationEntityId != null || wp.stationId || wp.berthStationId) return null;
  // Keep legacy name-only courses selectable by E, without merging their captions.
  const stations = localDockableStations(state);
  const text = `${wp.label || ''} ${wp.reason || ''}`.toLowerCase();
  if (text.trim()) {
    for (const s of stations) {
      const sName = stationDisplayName(s).toLowerCase();
      if (sName && sName !== 'station' && text.includes(sName)) return s;
    }
  }
  return null;
}

function trackedMissionDockableStation(state) {
  if (!state) return null;
  const active = Array.isArray(state.missions && state.missions.active) ? state.missions.active : [];
  if (!active.length) return null;
  const trackedId = (state.ui && state.ui.trackedMissionId) ?? (state.missions && state.missions.trackedId);
  const ordered = [];
  if (trackedId != null) {
    const t = active.find((m) => m && m.id === trackedId && m.status !== 'failed' && m.status !== 'completed');
    if (t) ordered.push(t);
  }
  for (const m of active) {
    if (m && m.status !== 'failed' && m.status !== 'completed' && !ordered.includes(m)) ordered.push(m);
  }
  const currentSectorId = state.world && state.world.currentSectorId;
  for (const m of ordered) {
    const sid = m.destStationId || m.targetStationId || (m.params && (m.params.destStationId || m.params.stationId)) || m.stationId || m.boardStationId;
    const st = stationByStationId(state, sid);
    if (st && (!currentSectorId || !st.homeSectorId || st.homeSectorId === currentSectorId)) return st;
  }
  return null;
}

/** The station the pilot or the tracked waypoint picked: the pilot's own selected target first,
 *  else the waypoint's station. Pressing E after targeting a station must not fly somewhere else
 *  because a mission marker names a different berth. An active mission's destination is not a
 *  pick: the 47-A contract names Helios for the whole opening, and counting it as chosen kept
 *  "Fly to berth" on the glass through the raid fight. */
export function chosenDockableStation(state, station = waypointStation(state, state?.nav?.waypoint)) {
  const picked = entityById(state, state && state.player && state.player.targetId);
  if (isDockableStation(picked) && stationInCurrentSector(state, picked)) return picked;
  const fromWaypoint = stationMatchingWaypoint(state, state?.nav?.waypoint, station);
  if (fromWaypoint) return fromWaypoint;
  return null;
}

/** The nearest dockable station in the sector the ship is in. A body another sector owns is a
 *  jump destination, not a berth: without a local station there is no fly-to-berth offer. */
export function nearestDockableStation(state) {
  const me = entityById(state, state && state.playerId);
  if (!me || !me.pos) return null;
  const stations = dockableStationsList(state);
  const currentSectorId = state && state.world && state.world.currentSectorId;
  let bestLocal = null;
  let bestLocalD = Infinity;
  for (const e of stations) {
    const d = Math.hypot(e.pos.x - me.pos.x, e.pos.z - me.pos.z);
    const eSector = e.homeSectorId || (e.data && e.data.sectorId) || null;
    if (!currentSectorId || !eSector || eSector === currentSectorId) {
      if (d < bestLocalD) { bestLocalD = d; bestLocal = e; }
    }
  }
  return bestLocal;
}

/**
 * The berth E flies to and why: `{ station, chosen }` (chosen = the pilot selected it or the
 * tracked waypoint names it), or null when there is no dockable station in the sector. An active
 * job's local destination outranks a merely nearer station but is a suggestion (chosen false), so
 * a fight or a timed run still hides it.
 */
export function berthOfferStation(state, station) {
  const chosen = chosenDockableStation(state, station);
  if (chosen) return { station: chosen, chosen: true };
  const fromMission = trackedMissionDockableStation(state);
  if (fromMission) return { station: fromMission, chosen: false };
  const nearest = nearestDockableStation(state);
  return nearest ? { station: nearest, chosen: false } : null;
}

/** True while the nav autopilot is flying the berth run E started (a stale flag never counts). */
export function berthAutopilotStation(state) {
  const ap = state && state.nav && state.nav.autopilot;
  const id = state && state.ui && state.ui.berthAutopilotStationId;
  if (!ap || ap.active !== true || id == null || ap.targetEntityId !== id) return null;
  const station = entityById(state, id);
  return isDockableStation(station) ? station : null;
}

/** Display name of a station for prompts ("Helios Station"), never an id. */
export function stationDisplayName(station) {
  const raw = station && (station.name || (station.data && (station.data.displayName || station.data.name)));
  return typeof raw === 'string' && raw.trim() ? raw.trim() : 'Station';
}

/** Identity changes take effect between normal tracker samples, even when a
 * tutorial reissues a waypoint under the same marker or a pilot changes hull. */
export function flightGuidanceKey(state) {
  const wp = state.nav?.waypoint, ap = state.nav?.autopilot;
  const hull = entityById(state, state.playerId);
  return [state.world?.currentSectorId, state.playerId, hull?.occupantGeneration, hull?.radius,
    state.ui?.trackedMissionId, wp?.missionId, wp?.markerId, wp?.kind, wp?.label, wp?.reason,
    wp?.stable?.key, wp?.targetEntityId, wp?.presentationEntityId, wp?.presentationEntityGeneration,
    wp?.stationId, wp?.berthStationId, wp?.destStationId, wp?.targetStationId, wp?.sectorId,
    wp?.stationId && wp.pos?.x, wp?.stationId && wp.pos?.z, state.player?.targetId,
    ap?.active, ap?.targetEntityId, state.ui?.berthAutopilotStationId,
    state.ui?.dockInRange, state.ui?.dockInRangeStationId].join('|');
}

/** One flight sample. The E course, tracker, edge and scope share a fix by
 * reference only when the current objective really is that hull's berth. */
export function projectFlightGuidance(state, waypoint = state.nav?.waypoint) {
  const hull = entityById(state, state.playerId);
  const pilot = hull?.pos && hull.alive !== false
    ? { id: hull.id, pos: { x: hull.pos.x, y: hull.pos.y || 0, z: hull.pos.z },
      vel: { x: hull.vel?.x || 0, z: hull.vel?.z || 0 } } : null;
  const swarm = isSwarmGlass(state);
  const local = objectiveIsOffSector(state, waypoint) || (swarm && !waypoint?.swarmObjective) ? null : waypoint;
  const station = waypointStation(state, local);
  const autopilot = berthAutopilotStation(state);
  const offer = pilot && !swarm && !state.ui?.docked && !state.ui?.dockInRange && !state.nav?.autopilot?.active
    ? berthOfferStation(state, waypoint === state.nav?.waypoint ? station : undefined) : null;
  const berthStation = autopilot || offer?.station;
  function fix(body, pos) {
    if (!Number.isFinite(pos?.x) || !Number.isFinite(pos?.z)) return null;
    const point = { x: pos.x, z: pos.z };
    if (Number.isFinite(pos.y)) point.y = pos.y;
    return { station: body, pos: point, travel: travelFromPose(pilot, point) };
  }
  const anchor = station && berthAnchorFor(station, hull);
  // An authored work site at the same port remains a distinct destination.
  // Only the dock lesson and E's own course can outlive their hull's old anchor.
  const authored = local?.pos;
  const separate = anchor && authored && !local.berthAutopilot
    && (authored.x !== station.pos.x || authored.z !== station.pos.z)
    && (authored.x !== anchor.x || authored.z !== anchor.z)
    && !(local.markerId === 'onboarding:berth' && (anchor.x !== station.pos.x || anchor.z !== station.pos.z));
  const stationGoal = !!(station && !separate);
  const goal = stationGoal ? fix(station, anchor)
    : fix(null, resolveWaypointPresentationPosition(state, local));
  if (goal && !stationGoal && local) {
    const stateRef = state;
    const waypointRef = local;
    livePositionResolvers.set(goal, () => resolveWaypointPresentationPosition(stateRef, waypointRef));
  }
  const berth = !berthStation ? null : berthStation === goal?.station ? goal
    : fix(berthStation, berthStation === station ? anchor : berthAnchorFor(berthStation, hull));
  const inputKey = flightGuidanceKey(state);
  const key = [inputKey, local?.kind, local?.label, station?.id, station?.occupantGeneration,
    berthStation?.id, berthStation?.occupantGeneration, berth?.pos.x, berth?.pos.z].join('|');
  return { key, inputKey, pilot, waypoint: local, goal, berth, offer, autopilot };
}

// Keep the lane attached to a moving ship between mission ticks. Selection
// and hull geometry are unchanged. All instruments read this same HUD sample.
export function refreshFlightPose(view, hull) {
  const { pilot, goal, berth } = view;
  if (!pilot || !hull?.pos || pilot.id !== hull.id) return;
  pilot.pos.x = hull.pos.x;
  pilot.pos.y = hull.pos.y || 0;
  pilot.pos.z = hull.pos.z;
  pilot.vel.x = hull.vel?.x || 0;
  pilot.vel.z = hull.vel?.z || 0;
  if (goal) {
    const resolveLive = livePositionResolvers.get(goal);
    if (resolveLive) {
      const live = resolveLive();
      if (Number.isFinite(live?.x) && Number.isFinite(live?.z)) {
        goal.pos.x = live.x;
        goal.pos.z = live.z;
        // The chart and travel clock remain planar. The windshield points
        // at the moving contact, including a return to a flat authored fix.
        if (Number.isFinite(live.y)) goal.pos.y = live.y;
        else if (goal.pos.y !== undefined) delete goal.pos.y;
      }
    }
    travelFromPose(pilot, goal.pos, goal.travel);
  }
  if (berth && berth !== goal) {
    const resolveLive = livePositionResolvers.get(berth);
    if (resolveLive) {
      const live = resolveLive();
      if (Number.isFinite(live?.x) && Number.isFinite(live?.z)) {
        berth.pos.x = live.x;
        berth.pos.z = live.z;
      }
    }
    travelFromPose(pilot, berth.pos, berth.travel);
  }
}
