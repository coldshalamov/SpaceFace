// Shared range query owned by core/physics.updateDockRange. This is geometry/range only;
// station access refusals and the flight UI command fence remain separate gates.
// Keep the nearest-station and gate selection identical for every consumer.
import { resolveCollisionProxyManifest, resolveDockAnchor } from '../data/collisionProxyManifests.js';
import { INPUT_WINDOWS } from '../data/inputWindows.js';

// T6: exit hysteresis. A prompt that strobes at the range boundary reads as a broken control,
// so a station/gate the pilot is already in range of stays live out to `exitFactor` times its
// entry band — entry is unchanged, and a closer station inside its own normal band always wins.
// The margin is the one forgiveness table's range margin (the same 'a little past' the Line's
// reach forgives), not a second constant.
export const DOCK_PROMPT_EXIT_HYSTERESIS = 1 + INPUT_WINDOWS.rangeMarginFrac;

/** A station's authored dock radius, or the size rule when it declares none. */
export function dockRadiusOf(station) {
  if (!station) return 72;
  const d = station.data || {};
  if (Number.isFinite(d.dockRadius) && d.dockRadius > 0) return d.dockRadius;
  const size = station.size || d.size;
  return size === 'L' ? 90 : size === 'S' ? 60 : 72; // bountyMarks.js:165 size rule
}

export function resolveDockRange(state, out = {}, options = null) {
  const player = state.entities.get(state.playerId);
  let nextStationId = null;
  let nextStation = null;
  let nextDist = Infinity;
  let nextGate = null;
  let nextGateDist = Infinity;

  const hysteresis = options != null && typeof options === 'object';
  const prevStationId = hysteresis ? options.prevStationId : null;
  const prevGateId = hysteresis ? options.prevGateId : null;
  const exitFactor = hysteresis && Number.isFinite(options.exitFactor) && options.exitFactor >= 1
    ? options.exitFactor : DOCK_PROMPT_EXIT_HYSTERESIS;
  let prevDist = Infinity;
  let prevStationMatch = null;
  let prevGateDist = Infinity;
  let prevGateMatch = null;
  // The prev-gate comparison rides entity identity when we can resolve it, falling back to the
  // stored stationId so either caller bookkeeping style holds.
  let prevGateEntity = null;
  if (hysteresis && prevGateId != null && state.entities && typeof state.entities.get === 'function') {
    const g = state.entities.get(prevGateId);
    if (g) prevGateEntity = g;
  }

  if (player && player.alive) {
    const stations = (state.entityIndex && state.entityIndex.stations) || state.entityList;
    const playerSpeed = Math.hypot(
      player.vel && Number.isFinite(player.vel.x) ? player.vel.x : 0,
      player.vel && Number.isFinite(player.vel.z) ? player.vel.z : 0,
    );
    for (const st of stations) {
      if (!st.alive || st.type !== 'station') continue;
      const data = st.data || {};
      if (data.isGate) {
        const range = ((data.dockRadius || st.radius || 80) + (player.radius || 0)) * 1.5;
        const d = Math.hypot(st.pos.x - player.pos.x, st.pos.z - player.pos.z);
        const isPrevGate = hysteresis && (prevGateEntity ? st === prevGateEntity : data.stationId === prevGateId);
        const band = isPrevGate ? (range + 28) * exitFactor : range + 28;
        if (d <= band && (isPrevGate ? d < prevGateDist : d < nextGateDist)) {
          if (isPrevGate) { prevGateDist = d; prevGateMatch = st; }
          else { nextGateDist = d; nextGate = st; }
        }
        continue;
      }
      if (!data.stationId) continue;
      // PQ-008 truthful exterior docking: stations declaring a collisionProxyManifest dock at
      // their berth, not at a forgiving center radius. The berth gate requires proximity AND a
      // slow approach; everything else about the dock:range seam is unchanged.
      // SF-130: the anchor is the berth for hulls whose planar envelope clears the pocket,
      // or the corridor-axis mooring standoff for hulls too deep for it — the same prompt
      // and gates, resolved from the station's real collision geometry each tick.
      const manifest = resolveCollisionProxyManifest(st);
      if (manifest && manifest.docking) {
        const anchor = resolveDockAnchor(st, manifest, player);
        if (!anchor) continue;
        const dAnchor = Math.hypot(anchor.x - player.pos.x, anchor.z - player.pos.z);
        const isPrevStation = hysteresis && data.stationId === prevStationId;
        const berthRadius = isPrevStation ? anchor.dockRadius * exitFactor : anchor.dockRadius;
        const berthSpeed = isPrevStation ? anchor.speedGate * exitFactor : anchor.speedGate;
        if (dAnchor <= berthRadius && playerSpeed <= berthSpeed) {
          if (isPrevStation) {
            if (dAnchor < prevDist) { prevDist = dAnchor; prevStationMatch = st; }
          } else if (dAnchor < nextDist) {
            nextDist = dAnchor;
            nextStationId = data.stationId;
            nextStation = st;
          }
        }
        continue;
      }
      const range = ((data.dockRadius || st.radius || 80) + (player.radius || 0)) * 1.5;
      const d = Math.hypot(st.pos.x - player.pos.x, st.pos.z - player.pos.z);
      const isPrevStation = hysteresis && data.stationId === prevStationId;
      const band = isPrevStation ? range * exitFactor : range;
      if (d <= band) {
        if (isPrevStation) {
          if (d < prevDist) { prevDist = d; prevStationMatch = st; }
        } else if (d < nextDist) {
          nextDist = d;
          nextStationId = data.stationId;
          nextStation = st;
        }
      }
    }
  }

  // Hysteresis resolution: the widened previous station/gate holds unless a different candidate
  // inside its normal entry band is closer — entry geometry is never widened for newcomers.
  if (prevStationMatch && (!nextStation || nextDist >= prevDist)) {
    nextStation = prevStationMatch;
    nextStationId = prevStationMatch.data && prevStationMatch.data.stationId;
  }
  if (prevGateMatch && (!nextGate || nextGateDist >= prevGateDist)) {
    nextGate = prevGateMatch;
  }

  out.player = player;
  out.station = nextStation;
  out.stationId = nextStationId;
  out.gate = nextGate;
  return out;
}
