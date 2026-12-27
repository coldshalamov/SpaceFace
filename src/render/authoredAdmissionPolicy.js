// Pure authored-presentation runway policy shared by the renderer and performance evidence.
// Keep this module free of Three.js and browser globals so focused contract tests can exercise the
// same prediction used by the live renderer.

import {
  authoredImmediateRadius,
  authoredLookaheadSeconds,
  authoredPrefetchRadius,
  glassCornerWu,
  isCriticalStartingHub,
  TABLE_DECODE_RUNWAY_SECONDS,
  TABLE_PROMOTE_HORIZON_SECONDS,
  tableLookAtDelta,
  tablePrefetchZoomFromState,
  tableTravelSpeed,
} from './tabletopPolicy.js';
import { WORLD_SITE_MANIFESTS } from '../data/worldSiteManifests.js';
import { entityIndexObject } from '../core/entityIndexRead.js';
import { isPresentationLedgerRow } from '../world/presentationSources.js';
import { entityVisualCullRadius } from './visualCullRadius.js';
import { worldNowFor } from './worldFrame.js';
import { itineraryVelocityInto } from '../world/worldCatchup.js';

const _authoredLookDelta = { x: 0, z: 0 };
const _rowSchedVel = { x: 0, z: 0 };

// Ledger rows carry their motion in the itinerary schedule — advanceWorldRecord zeroes the
// stored vel — so the closing-speed clause must read the cruise velocity there, else inbound
// traffic predicts as static and the runway fires ~2-4 s late.
export function closingVelocity(entity, state) {
  if (isPresentationLedgerRow(entity) && entity.intent && Number.isFinite(entity.lastExactT)) {
    const simTime = Number.isFinite(state && state.simTime)
      ? state.simTime
      : ((state && state.tick) | 0) / 60;
    const along = itineraryVelocityInto(entity.intent, simTime, _rowSchedVel);
    if (along) return along;
  }
  return { x: Number(entity.vel?.x) || 0, z: Number(entity.vel?.z) || 0 };
}

export const AUTHORED_ASSET_PREFETCH_RADIUS = authoredPrefetchRadius();
export { isCriticalStartingHub };


// One ladder for "how far out is inbound" — stations ride the longer decode runway while
// hulls ride the promote horizon. The renderer's isInboundDecodeHull, the hold-exempt
// ladder, and the serial-release/bypass predicates in partsLibrary all grade through this
// so no consumer can call an entity inbound on one horizon while another holds it to the
// wrong one.
export function authoredRunwayHorizonSeconds(entity) {
  return entity && entity.type === 'station' ? TABLE_DECODE_RUNWAY_SECONDS : TABLE_PROMOTE_HORIZON_SECONDS;
}

// A chart course ends outside a landmark's collision envelope. Use its published
// stopping point to start the visual root at commitment, without pulling in its
// payloads, other sites, or changing the position the pilot will actually fly to.
const courseSites = WORLD_SITE_MANIFESTS.filter(s => s.placement?.coordinateSpace === 'global_v1')
  .map(s => ({ sector: s.sectorId, id: s.id, record: s.worldObjectId + '/root',
    point: s.mapAnnotation?.coursePos || s.placement.pos }));

function courseSite(state, target) {
  if (!target) return null;
  const sector = state.world?.currentSectorId;
  for (let i = 0; i < courseSites.length; i++) {
    const site = courseSites[i];
    if (site.sector === sector && Math.abs(target.x - site.point.x) < 0.01
        && Math.abs(target.z - site.point.z) < 0.01) return site;
  }
  return null;
}

const courseRootByPicture = new WeakMap();

export function autopilotStructureId(state) {
  const course = state?.nav?.autopilot;
  if (course?.active !== true) return null;
  if (course.targetEntityId != null) return course.targetEntityId;
  const site = courseSite(state, course.target);
  if (!site) return null;
  const index = entityIndexObject(state);
  if (index?.ready) return index.byWorldRecordId?.get(site.record)?.id ?? null;
  // The worker's player picture omits the simulation index. Resolve once at
  // course selection, then validate that life by ID. Retry a missing root on a
  // roster change or a bounded beat while the arrival packet is still filling.
  const list = state.entityList;
  if (!list) return null;
  let last = courseRootByPicture.get(state);
  const now = worldNowFor(state);
  if (last?.site === site) {
    if (last.id != null) {
      const root = state.entities?.get(last.id);
      if (root && root.alive !== false && root.data?.worldRecordId === site.record) return last.id;
    } else if (last.count === list.length && now >= last.time && now - last.time < 0.5) return null;
  } else {
    last = { site };
    courseRootByPicture.set(state, last);
  }
  last.count = list.length;
  last.time = now;
  last.id = null;
  for (let i = 0; i < list.length; i++) {
    const root = list[i];
    if (root?.type === 'fx' && root.alive !== false && root.data?.worldRecordId === site.record) {
      last.id = root.id;
      break;
    }
  }
  return last.id;
}

export function isAutopilotStructure(entity, state) {
  if (!entity || entity.alive === false) return false;
  const gate = entity.type === 'station' && entity.data?.isGate === true;
  if (!gate && !(entity.type === 'fx' && entity.data?.role === 'world_site_root')) return false;
  const course = state?.nav?.autopilot;
  if (course?.active !== true) return false;
  if (course.targetEntityId != null) return course.targetEntityId === entity.id;
  const target = course.target;
  if (gate) return !!(target && entity.pos && target.x === entity.pos.x && target.z === entity.pos.z);
  const site = courseSite(state, target);
  return !!site && site.id === entity.data.worldSiteId && site.record === entity.data.worldRecordId;
}

// Declared drawn footprint — the single read for both stamp slots: live writers go through
// entity.data.placeTargetRadius while makeEntity spec keys land top-level. Reading only one
// under-covers whichever carrier carries the other; top-level wins when both stamp.
export function declaredPlaceTargetRadius(entity) {
  const top = Number(entity && entity.placeTargetRadius);
  if (Number.isFinite(top) && top > 0) return top;
  const bag = Number(entity && entity.data && entity.data.placeTargetRadius);
  if (Number.isFinite(bag) && bag > 0) return bag;
  return NaN;
}

/**
 * True when an entity is already eligible for authored admission, or will become eligible inside
 * a bounded observation horizon. The renderer passes a zero horizon; performance capture passes
 * its upcoming sample duration so an inbound boundary cannot begin decoding inside measurement.
 *
 * This is the grade-side predicate and is deliberately the tighter one: it requires the
 * projected position to reach BOTH the prefetch radius by the horizon and the smaller
 * immediate radius by horizon+lookahead (two-point closing-speed gate below). The request
 * side (renderer.js entityTimeToGlassSeconds, feeding isInboundDecodeHull) is the superset —
 * any crossing of glassR+visual inside the horizon requests the work. Request broad, grade
 * tight: the queue only re-ranks work the request already committed.
 */
export function willEntityEnterAuthoredUpgradeRunway(entity, state, {
  radius = null,
  horizonSeconds = 0,
  // Optional per-walk constants a caller already paid for (decode-runway picks):
  // {player, travel, prefetch, immediate, lookahead, glass, lookOriginX, lookOriginZ}.
  // Every term is entity-independent; omitting ctx keeps the per-call derivation.
  ctx = null,
} = {}) {
  if (!entity || entity.alive === false) return false;
  if (entity.id === state?.playerId || entity.isPlayer === true) return true;
  if (entity.flags?.forceRender || entity.flags?.neverCull) return true;
  if (isAutopilotStructure(entity, state)) return true;

  const player = ctx ? ctx.player : playerEntity(state);
  const targetId = state?.player?.targetId != null
    ? state.player.targetId
    : player?.targetId;
  if (targetId != null && entity.id === targetId) return true;
  if (isCriticalStartingHub(entity)) return true;
  if (!player?.pos || !entity.pos) return false;

  const travel = ctx ? ctx.travel : tableTravelSpeed(state);
  const numericRadius = Number(radius);
  const prefetch = radius == null || !Number.isFinite(numericRadius)
    ? (ctx ? ctx.prefetch : authoredPrefetchRadius(travel))
    : numericRadius;
  const immediate = ctx ? ctx.immediate : authoredImmediateRadius(travel);
  const lookahead = ctx ? ctx.lookahead : authoredLookaheadSeconds();

  const look = ctx ? null : tableLookAtDelta(state, player.pos, entity.pos, _authoredLookDelta);
  const dx = ctx
    ? (Number.isFinite(entity.pos.x) ? entity.pos.x : 0) - ctx.lookOriginX
    : Number(look.x);
  const dz = ctx
    ? (Number.isFinite(entity.pos.z) ? entity.pos.z : 0) - ctx.lookOriginZ
    : Number(look.z);
  const distance = Math.hypot(dx, dz);
  if (!Number.isFinite(distance)) return false;
  // Grade the stamped drawn envelope, not the collider: a pending boundary whose authored
  // body draws 2-8x its presence radius enters the runway while its envelope is on-glass,
  // and unstamped entities classify at presence exactly as before. An authored place row
  // declares its drawn footprint up front (placeTargetRadius), matching the renderer's
  // admissionVisualRadiusWu union — a pending prop with no mesh yet must not under-grade.
  const declaredRadius = declaredPlaceTargetRadius(entity);
  const visual = Number.isFinite(declaredRadius) && declaredRadius > 0
    ? Math.max(entityVisualCullRadius(entity, entity.mesh), declaredRadius * Math.SQRT2)
    : entityVisualCullRadius(entity, entity.mesh);
  const surface = Math.max(0, distance - visual);
  if (surface <= immediate) return true;
  const glass = ctx ? ctx.glass : (() => {
    const camera = state && state.camera || {};
    const video = state && state.settings && state.settings.video || {};
    // Same prefetch-zoom convention as ctx glassR (live ∪ requested ∪ composed) —
    // a zoom-out compose widens the runway here exactly as it does for ctx callers.
    const zoom = tablePrefetchZoomFromState(state);
    const tilt = Number.isFinite(Number(camera.tilt)) ? Number(camera.tilt) : 60;
    const fov = Number.isFinite(Number(camera.fov))
      ? Number(camera.fov)
      : (Number.isFinite(Number(video.fov)) ? Number(video.fov) : 50);
    const aspect = Number.isFinite(Number(camera.aspect)) && Number(camera.aspect) > 0
      ? Number(camera.aspect)
      : 16 / 9;
    return glassCornerWu(zoom, fov, aspect, tilt);
  })();
  if (surface <= glass) return true;
  if (distance <= 0) return false;
  // Crossing traffic inside decode range needs its mesh even at zero closing speed.
  if (surface <= prefetch) return true;

  const entityVel = closingVelocity(entity, state);
  const relativeX = (Number(player.vel?.x) || 0) - entityVel.x;
  const relativeZ = (Number(player.vel?.z) || 0) - entityVel.z;
  const closingSpeed = (dx * relativeX + dz * relativeZ) / distance;
  if (closingSpeed <= 1) return false;

  const horizon = Math.max(0, Number(horizonSeconds) || 0);
  const futureDistance = Math.max(0, distance - closingSpeed * horizon);
  return futureDistance <= prefetch
    && futureDistance - closingSpeed * lookahead <= immediate;
}

function playerEntity(state) {
  if (state?.entities && typeof state.entities.get === 'function') {
    const player = state.entities.get(state.playerId);
    if (player) return player;
  }
  return (state?.entityList || []).find((candidate) => candidate?.id === state?.playerId) || null;
}


