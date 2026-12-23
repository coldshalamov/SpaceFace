// World-owned activity pass. Classifies every live entity once per tick, then
// names the Rapier/AI active set. Does not despawn, hide, or reroll identities.
// Visibility never equals death; pins and physics-reach decide fidelity.

import { entityIndexLane, entityIndexMarked, entityIndexVersion } from '../core/entityIndexRead.js';
import { entityIndexFresh, isFixedRoomWall } from '../core/entityQuery.js';
import { isDynamicPhysicsBodyEntity, shouldSyncPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { isRedKiteEntity } from '../data/redKiteBody.js';
import { isRoutineConvoy } from './convoyResidency.js';
import { pendingTallyClearanceBody } from './tethysTallyResidency.js';
import {
  TABLE_REFERENCE_SPEED_WU,
  TABLE_SIM_ASPECT,
  glassHalfExtents,
  residencyPrefetchRadius,
  submitCullHalfExtents,
} from '../render/tabletopPolicy.js';
import {
  BAND_REBASE_WU,
  COLLISION_LOOKAHEAD_S,
  DEFAULT_GRACE_S,
  NEAR_ENTER_PAD_WU,
  NEAR_EXIT_PAD_WU,
  PHYSICS_SAFETY_PAD_WU,
  PRESENTATION_TIER,
  SETTLED_EPOCH_GAP_S,
  SIM_TIER,
  classifyActivity,
  entityPresenceRadius,
  physicsReachWu,
  PIN_REASON,
} from './activityClassification.js';
import { occupantLifeOf } from '../core/entity.js';
import { ColumnVec3 } from '../core/transformTable.js';
import { hasNearWorkSlot, shouldOwnerThink } from '../core/activityScheduler.js';
import { isPlainBoundBullet } from '../core/projectileFlight.js';
import { getSimStepProfiler, nowNs } from '../core/simStepProfiler.js';
import { ballisticDrift, consumeScheduledWorldWake } from './worldCatchup.js';
import {
  captureEntityRecord,
  ensureWorldRecords,
  entityIsDurableCandidate,
  upsertRecord,
} from './worldRecords.js';
import { registerEntityWorldRecordId } from './livingWorldViews.js';
import { ActivityFactLedger } from './activityFactLedger.js';

const RUNTIMES = new WeakMap();
// entityIndex -> state, so core's type-lane sync (which holds only the index) can
// reach the state whose incremental activity owner must reclassify the flipped body.
const STATES_BY_INDEX = new WeakMap();
const PRESENTATION_MIRRORS = new WeakSet();
const RECENT_DAMAGE_TICKS = 120;
const DAMAGE_PIN_S = 2;

// Bind the exact entity table. It stays a mirror after a worker error, and the
// in-process boot fallback replaces it with its own authoritative table.
export function registerActivityPresentationMirror(entities) {
  PRESENTATION_MIRRORS.add(entities);
}

// Glass/runway membership is tested per entity per rendered frame
// (entityMeshVisibility.shouldSubmitEntityMesh + renderer hold-exempt paths), so these must be
// Sets — the old array publish made every visible root pay an O(n) includes scan. `includes` is
// kept as an O(1) alias of `has` because callers written against the array publish still spell
// the lookup that way; both paths now cost the same.
class ActivityIdSet extends Set {
  includes(id) { return this.has(id); }
}

function finite(n, fallback = 0) {
  return Number.isFinite(n) ? n : fallback;
}

function isExactTier(tier) {
  return tier === SIM_TIER.S0_EXACT || tier === SIM_TIER.S1_NEAR;
}

// Owner views describe which actors are resident in an owner's active domain. S0/S1 actors stay
// in the view even on a skipped near cadence tick; each owner applies entityNeedsAiThink at its
// actual work boundary. S2/S3/S4 actors enter only for a deterministic scheduled wake (or an
// explicit exact pin), so far passive actors still do zero per-tick owner work.
function ownerViewNeedsWake(entity, state) {
  if (!entity || entity.alive === false) return false;
  const activity = entity.activity;
  const data = entity.data || {};
  const presence = data.factionPresence;
  // Authored K1 fixed-route craft are an explicit maneuver-owner wake, even when their global
  // route anchor is outside the player's current bubble. Generic far passive traffic has no such
  // admission and remains asleep until its durable nextEventAtT.
  if (presence && presence.source === 'depth-program-k1' && presence.fixedRoute === true) return true;
  if (!activity || !activity.simTier || isExactTier(activity.simTier) || activity.pinnedExact) return true;
  const due = Number(activity.nextEventAtT);
  const simTime = state && Number.isFinite(state.simTime)
    ? state.simTime
    : (state && Number.isInteger(state.tick) ? state.tick / 60 : -1);
  return Number.isFinite(due) && due >= 0 && simTime >= due;
}

function ownerViewNeedsWakeWithEdge(entity, state, wakeDue) {
  return wakeDue === true || ownerViewNeedsWake(entity, state);
}

function ownerAiRecord(entity) {
  if (!entity) return null;
  if (entity.ai && typeof entity.ai === 'object') return entity.ai;
  const data = entity.data;
  return data && data.ai && typeof data.ai === 'object' ? data.ai : null;
}

function dueAt(value, simTime) {
  return Number.isFinite(value) && value >= 0 && simTime >= value ? value : null;
}

// A predicate, not the value: returning the deadline boxes a number per body per pass.
function isDue(value, simTime) {
  return Number.isFinite(value) && value >= 0 && simTime >= value;
}

function durableWakeDue(record, simTime) {
  return record && isDue(record.nextEventAtT, simTime);
}

function liveWakeDue(entity, simTime) {
  if (!entity) return null;
  const activity = entity.activity;
  const data = entity.data || {};
  const ai = ownerAiRecord(entity);
  const aiActivity = ai && ai.activity && typeof ai.activity === 'object' ? ai.activity : null;
  return dueAt(activity && activity.nextEventAtT, simTime)
    ?? dueAt(data.nextEventAtT, simTime)
    ?? dueAt(ai && ai.nextEventAtT, simTime)
    ?? dueAt(aiActivity && aiActivity.nextEventAtT, simTime);
}

function wakeEventForEntity(entity) {
  if (!entity) return null;
  const activity = entity.activity;
  const data = entity.data || {};
  return (activity && (activity.wakeEvent || activity.event))
    || data.wakeEvent
    || data.scheduledEvent
    || null;
}

function simCamera(state, out = null) {
  const camera = state && state.camera || {};
  const video = state && state.settings && state.settings.video || {};
  const zoom = Number.isFinite(camera.zoom) ? camera.zoom : 144;
  const fov = Number.isFinite(video.fov) ? video.fov : 50;
  const tilt = Number.isFinite(camera.tilt) ? camera.tilt : 60;
  const result = out || {};
  result.zoom = zoom;
  result.fov = fov;
  result.tilt = tilt;
  return result;
}

export function simGlassHalfExtentsFromState(state) {
  const cam = simCamera(state);
  return glassHalfExtents(cam.zoom, cam.fov, TABLE_SIM_ASPECT, cam.tilt);
}

export function physicsReachWuFromState(state, originEntity = null) {
  return reachForGlass(simGlassHalfExtentsFromState(state), originEntity);
}

function reachForGlass(glass, player) {
  const speed = Math.max(TABLE_REFERENCE_SPEED_WU, finite(player && player.maxSpeed));
  return physicsReachWu({
    glassDiagonalWu: 2 * Math.hypot(glass.halfX, glass.halfZ),
    maxRelativeSpeedWu: speed,
    collisionLookaheadS: COLLISION_LOOKAHEAD_S,
    largestColliderRadiusWu: Math.max(12, finite(player && player.radius)),
    safetyPadWu: PHYSICS_SAFETY_PAD_WU,
  });
}

function emptyPinFacts() {
  return {
    targetId: null,
    miningId: null,
    dockId: null,
    hailId: null,
    tether: new Set(),
    aggro: new Set(),
    projectileThreat: new Set(),
    tracked: new Set(),
    fieldDriven: new Set(),
    physicalInterest: new Set(),
    damagedByPlayerUntil: new Map(),
    damagedPlayerUntil: new Map(),
    _intentPinsScratch: { dockId: null, hailId: null, targetId: null },
    _setMatchScratch: new Set(),
    _last: { tether: [], aggro: [], projectileThreat: [], tracked: [], fieldDriven: [] },
  };
}

function ensureRuntime(state) {
  let runtime = RUNTIMES.get(state);
  if (!runtime) {
    runtime = {
      state,
      classifiedTick: -1,
      classifiedMembership: null,
      // Classifier-domain membership at the last classify — the entity-index
      // classifiableVersion, which excludes bare projectile churn the discovery
      // paths could never see anyway.
      classifiedClassifiableMembership: null,
      classifiedStaticAuthority: null,
      ready: false,
      physicsReachWu: 0,
      glassHalfX: 0,
      glassHalfZ: 0,
      runwayHalfX: 0,
      runwayHalfZ: 0,
      physicsStatics: [],
      physicsDynamics: [],
      physicsStaticVersion: 0,
      physicsDynamicsVersion: 0,
      _staticEntities: [],
      _dynamicEntities: [],
      // Lane membership indexes maintained by the lane add/remove writers below (and rebuilt
      // wholesale by the seed/materialize writers). Membership checks are Set probes, never
      // full-lane scans; removals are deferred to one order-preserving compaction per pass.
      _physicsStaticSet: new Set(),
      _physicsDynamicSet: new Set(),
      _pendingStaticRemovals: new Map(),
      _pendingDynamicRemovals: new Map(),
      _staticAuthorityVersion: entityIndexPhysicsStaticVersion(state),
      _staticMembershipDirty: false,
      exactIds: [],
      nearIds: [],
      abstractIds: [],
      dormantIds: [],
      activeAiEntities: [],
      activeTrafficEntities: [],
      activityTransitionAiEntities: [],
      initialInactiveAiEntities: [],
      farBoundaryEntities: [],
      wakeCandidates: [],
      wakeTokensById: new Map(),
      wakeEventsById: new Map(),
      wakeBoundaryTick: -1,
      glassIds: new ActivityIdSet(),
      runwayIds: new ActivityIdSet(),
      counts: { s0: 0, s1: 0, s2: 0, s3: 0, s4: 0, physics: 0, r0: 0, r1: 0, r2: 0, r3: 0 },
      pinFacts: emptyPinFacts(),
      cameraScratch: { zoom: 0, fov: 0, tilt: 0 },
      intentPinsScratch: { dockId: null, hailId: null, targetId: null },
      contextScratch: {},
      published: null,
      publishedCounts: null,
      reasonsById: new Map(),
      changedIds: [],
      // One record owns the pins, prior fields and output membership of each occupant.
      activityRecordsById: new Map(),
      currentEntityIds: new Set(),
      outputGeneration: 0,
      classifyVisits: 0,
      classifyMode: 'full',
      requestedReclassifyIds: new Set(),
      forcePartitionIds: new Set(),
      // Incremental activity owner (fh2-perf-classify): seeded by one full pass, then
      // maintained by spawn/retire/type/pin/wake/cell events instead of a per-tick rebuild.
      owner: null,
      lastLiveCount: 0,
      pruneSweeps: 0,
      pinResolveScratch: [],
    };
    RUNTIMES.set(state, runtime);
  }
  if (state && state.entityIndex) STATES_BY_INDEX.set(state.entityIndex, state);
  return runtime;
}

function publishScalars(state, runtime) {
  const counts = runtime.counts;
  const published = runtime.published || (runtime.published = {
    classifiedTick: -1,
    physicsReachWu: 0,
    physicsStaticVersion: 0,
    physicsStaticCount: 0,
    physicsDynamicCount: 0,
    counts: runtime.publishedCounts || (runtime.publishedCounts = {
      s0: 0, s1: 0, s2: 0, s3: 0, s4: 0, physics: 0,
      r0: 0, r1: 0, r2: 0, r3: 0,
    }),
    glassCount: 0,
    runwayCount: 0,
    exactCount: 0,
    aggregatePopulation: 0,
    s3Mobile: 0,
    reasonsById: runtime.reasonsById,
    changedIds: runtime.changedIds,
  });
  published.classifiedTick = runtime.classifiedTick;
  published.physicsReachWu = runtime.physicsReachWu;
  published.physicsStaticVersion = runtime.physicsStaticVersion;
  published.physicsStaticCount = runtime.physicsStatics.length;
  published.physicsDynamicCount = runtime.physicsDynamics.length;
  const target = published.counts;
  target.s0 = counts.s0;
  target.s1 = counts.s1;
  target.s2 = counts.s2;
  target.s3 = counts.s3;
  target.s4 = counts.s4;
  target.physics = counts.physics;
  target.r0 = counts.r0;
  target.r1 = counts.r1;
  target.r2 = counts.r2;
  target.r3 = counts.r3;
  published.glassCount = runtime.glassIds.size;
  published.runwayCount = runtime.runwayIds.size;
  published.exactCount = runtime.exactIds.length;
  published.aggregatePopulation = counts.s4;
  published.s3Mobile = runtime.s3MobileCount | 0;
  state.activityRuntime = published;
}

function captureDematerialized(state, entity, simTime, abstractTier) {
  if (!state || !entityIsDurableCandidate(entity, state.playerId)) return null;
  const d = entity.data || {};
  const sectorId = entity.homeSectorId || d.homeSectorId || d.sectorId
    || (state.world && state.world.currentSectorId);
  if (!sectorId) return null;
  const bag = ensureWorldRecords(state.world);
  const captured = captureEntityRecord(entity, {
    sectorId,
    seed: (state.meta && state.meta.seed) || 1,
    tick: state.tick | 0,
    simTime,
    previousRecord: d.worldRecordId && bag.byId[d.worldRecordId] ? bag.byId[d.worldRecordId] : null,
    recordsBag: bag,
    stationSource: state,
    extra: d.worldRecordId && bag.byId[d.worldRecordId] ? bag.byId[d.worldRecordId].extra : null,
    abstractTier: abstractTier || SIM_TIER.S2_ABSTRACT,
  });
  if (!captured) return null;
  upsertRecord(bag, captured);
  if (!entity.data) entity.data = {};
  entity.data.worldRecordId = captured.recordId;
  // Post-spawn stamp — register it so byWorldRecordId/count answer O(1) and the per-tick
  // miss-memos see the new carrier instead of walking entities until some hit reseeds.
  registerEntityWorldRecordId(state && state.entityIndex, entity);
  return captured;
}

function catchUpEntity(entity, rec, simTime) {
  if (!entity || !entity.pos) return;
  if (entity.type === 'projectile' || entity.type === 'fx') return;
  if (entity.alive === false) return;
  const dt = simTime - finite(rec.lastExactT, -1);
  if (!(dt > 0)) return;
  const next = ballisticDrift(entity.pos, entity.vel, entity.rot, entity.angVel, dt);
  entity.pos.x = next.pos.x;
  entity.pos.z = next.pos.z;
  if (!entity.vel || typeof entity.vel !== 'object') entity.vel = { x: next.vel.x, z: next.vel.z };
  else {
    entity.vel.x = next.vel.x;
    entity.vel.z = next.vel.z;
  }
  entity.rot = next.rot;
  entity.angVel = next.angVel;
}

function authoritativeCollisionIds(state) {
  const physics = state && (state.physics || state.physicsRuntime || state.physicsAuthority);
  if (!physics) return null;
  return physics.imminentCollisionIds
    || physics.lookaheadIds
    || physics.collisionLookaheadIds
    || (physics.lookahead && (physics.lookahead.ids || physics.lookahead.imminentIds))
    || null;
}

// Reads the body offset measureBody just wrote. Numbers handed through a call that is not inlined
// are boxed on the heap, and this runs for every body in the room, every step.
function imminentCollisionFor(pass, entity) {
  if (!pass.player?.pos || entity.id === pass.playerId || !entity.pos) return false;
  const ids = pass.collisionIds;
  if (ids && (typeof ids.has === 'function' ? ids.has(entity.id) : Array.isArray(ids) && ids.includes(entity.id))) {
    return true;
  }
  const rpx = pass.dx, rpz = pass.dz, d2 = pass.d2;
  const radius = Math.max(0, finite(entity.radius)) + pass.playerRadius;
  const c = d2 - radius * radius;
  if (c <= 0) return true;
  const vel = entity.vel;
  const rvx = finite(vel?.x) - pass.playerVx;
  const rvz = finite(vel?.z) - pass.playerVz;
  const a = rvx * rvx + rvz * rvz;
  if (!(a > 1e-8)) return false;
  // Reject receding/orthogonal relative motion BEFORE paying Math.sqrt(a).
  const halfB = rpx * rvx + rpz * rvz;
  if (halfB >= 0) return false;
  // Coarse reach: even a head-on close at full relative speed cannot arrive inside the
  // combined radius within the lookahead window. Skips the discriminant/sqrt for the
  // far majority of the classify near-disc (quiet rocks / parked traffic).
  const reach = radius + Math.sqrt(a) * COLLISION_LOOKAHEAD_S;
  if (d2 > reach * reach) return false;
  const b = 2 * halfB;
  const discriminant = b * b - 4 * a * c;
  if (discriminant < 0) return false;
  const t = (-b - Math.sqrt(discriminant)) / (2 * a);
  return t >= 0 && t <= COLLISION_LOOKAHEAD_S;
}

// Provenance mark for stamps this runtime established (non-enumerable, so
// save serialization drops it): a marked stamp whose life no longer matches
// the body is a genuine previous-life stamp and discards whole. An unmarked
// stamp (restored from a save, or attached by a spawn/fixture path before
// this runtime classified the body) is adopted into the body's current life
// and carried, exactly as the pre-journal owner carried restored stamps —
// respawn tokens never match saved stamp.life, so discarding those would
// reset grace/wake state on every reload and move replays.
const STAMP_OWNED = '_activityLifeOwned';

function markStampOwned(stamp) {
  if (stamp && typeof stamp === 'object' && stamp[STAMP_OWNED] !== true) {
    try { Object.defineProperty(stamp, STAMP_OWNED, { value: true, enumerable: false, writable: true, configurable: true }); } catch { /* frozen stamp stays unowned */ }
  }
  return stamp;
}

function makeStamp(classified, simTime, life = null) {
  return markStampOwned({
    // The occupant life this stamp was established for. A stamp whose life
    // no longer matches the body's current occupantGeneration is a previous
    // life's stamp and must never carry grace, wake deadlines or catch-up
    // time into its successor (see discardStaleActivityStamp).
    life,
    simTier: classified.simTier,
    presentationTier: classified.presentationTier,
    nextEventAtT: classified.nextEventAtT != null ? classified.nextEventAtT : -1,
    pins: classified.pins,
    pinnedExact: classified.pinnedExact,
    lastExactT: simTime,
    lastObservedT: simTime,
    graceUntilT: -1,
  });
}

function updateActivityPins(stable, pins) {
  let same = stable.length === pins.length;
  for (let i = 0; same && i < pins.length; i++) {
    if (stable[i] !== pins[i]) same = false;
  }
  if (same) return false;
  stable.length = 0;
  for (let i = 0; i < pins.length; i++) stable.push(pins[i]);
  return true;
}

function beginActivityOutputs(runtime) {
  runtime.outputGeneration++;
  runtime.activeAiEntities.length = 0;
  runtime.activeTrafficEntities.length = 0;
  runtime.activityTransitionAiEntities.length = 0;
  runtime.initialInactiveAiEntities.length = 0;
  runtime.farBoundaryEntities.length = 0;
  runtime.wakeCandidates.length = 0;
  runtime.wakeTokensById.clear();
  runtime.wakeEventsById.clear();
  runtime.wakeBoundaryTick = -1;
  runtime.changedIds.length = 0;
}

function publishActivityChange(runtime, id, record, stamp, pinsChanged) {
  if (!pinsChanged
    && record.simTier === stamp.simTier
    && record.presentationTier === stamp.presentationTier
    && record.nextEventAtT === stamp.nextEventAtT
    && record.pinnedExact === stamp.pinnedExact) return;

  if (record.changedAt !== runtime.outputGeneration) {
    runtime.changedIds.push(id);
    record.changedAt = runtime.outputGeneration;
  }
  record.simTier = stamp.simTier;
  record.presentationTier = stamp.presentationTier;
  record.nextEventAtT = stamp.nextEventAtT;
  record.pinnedExact = stamp.pinnedExact;
}

function attachStamp(entity, rec) {
  const desc = Object.getOwnPropertyDescriptor(entity, 'activity');
  if (desc && desc.enumerable === false && desc.writable) {
    entity.activity = rec;
    return rec;
  }
  Object.defineProperty(entity, 'activity', {
    value: rec,
    enumerable: false,
    writable: true,
    configurable: true,
  });
  return rec;
}

/**
 * Detach a previous life's stamp from a restamped body. Strict life equality
 * (null matches only null, matching occupantLifeOf) for stamps this runtime
 * established: discarded whole, so none of its fields carry into the new
 * life — no demotion grace, no lastExactT for catchUpEntity, no wake
 * deadline, no prior tier for classification hysteresis. Foreign/restored
 * stamps (unmarked) adopt into the current life instead (see STAMP_OWNED).
 * A fresh stamp is established by the next evaluation from that evaluation's
 * own classified output and simTime only.
 * Returns true when a stamp was discarded.
 */
function discardStaleActivityStamp(entity) {
  if (!entity) return false;
  const stamp = entity.activity;
  if (!stamp || stamp.life === occupantLifeOf(entity)) return false;
  if (stamp[STAMP_OWNED] !== true) {
    // Foreign/restored stamp under a respawned token: adopt it into the
    // current life (and own it from here) instead of discarding — the
    // pre-journal owner carried restored stamps across reloads.
    try { stamp.life = occupantLifeOf(entity); } catch { /* frozen stamp: classify discards by replacement */ }
    markStampOwned(stamp);
    return false;
  }
  try { delete entity.activity; } catch { /* non-configurable slot: overwrite below */ }
  if (entity.activity) {
    // Non-configurable fixture stamp: overwrite instead of detaching.
    try { entity.activity = null; } catch { return true; }
    if (entity.activity) return true;
  }
  return true;
}

function applyStamp(entity, classified, simTime, runtime, canWriteWorld) {
  let rec = entity.activity;
  if (rec && rec.life !== occupantLifeOf(entity)) {
    // Defense in depth: stampActivityBody discards before classifying, but a
    // stale-life stamp reaching here must still establish a fresh one rather
    // than carrying grace/lastExactT/wake state into the new life. Foreign
    // stamps adopt instead (discard returns false) and are reused below.
    if (discardStaleActivityStamp(entity)) rec = null;
  }
  if (!rec) {
    rec = makeStamp(classified, simTime, occupantLifeOf(entity));
    attachStamp(entity, rec);
    // Fresh stamp — physics partition depends on tier/pin; fill cache for classify.
    refreshPhysicsPartition(entity);
    return rec;
  }
  const prior = rec.simTier;
  const priorPinned = rec.pinnedExact;
  const wasExact = isExactTier(prior);
  let tier = classified.simTier;
  let nowExact = isExactTier(tier);
  if (wasExact && !nowExact && runtime.physicsInterestWithdrawals?.has(entity)) {
    // This explicit authority has an absolute lifetime; ordinary proximity hysteresis
    // must not silently extend it after expiry/withdrawal.
    rec.graceUntilT = -1;
    rec.lastExactT = simTime;
  } else if (wasExact && !nowExact) {
    if (!(rec.graceUntilT >= 0)) rec.graceUntilT = simTime + DEFAULT_GRACE_S;
    if (simTime <= rec.graceUntilT) {
      tier = prior;
    } else {
      rec.graceUntilT = -1;
      rec.lastExactT = simTime;
    }
  } else if (nowExact) {
    if (canWriteWorld && !wasExact && rec.lastExactT >= 0 && simTime > rec.lastExactT + 1e-4) {
      catchUpEntity(entity, rec, simTime);
    }
    rec.lastExactT = simTime;
    rec.graceUntilT = -1;
  }
  rec.life = occupantLifeOf(entity);
  rec.simTier = tier;
  rec.presentationTier = classified.presentationTier;
  rec.pins = classified.pins;
  rec.pinnedExact = classified.pinnedExact;
  rec.lastObservedT = simTime;
  if (classified.nextEventAtT != null) rec.nextEventAtT = classified.nextEventAtT;
  else if (!Number.isFinite(rec.nextEventAtT) || rec.nextEventAtT < 0) rec.nextEventAtT = -1;
  // entityNeedsPhysics / shouldSync partition follows simTier + pinnedExact. Refresh only
  // when those flip so quiet revisits read the cached byte (profile shouldSyncPhysicsBodyEntity
  // + isDynamicPhysicsBodyEntity under classifyWorld).
  if (prior !== rec.simTier || priorPinned !== rec.pinnedExact || entity._physicsPartition == null) {
    refreshPhysicsPartition(entity);
  }
  return rec;
}

function setMatchesList(set, list, scratch) {
  if (set.size === 0) return list.length === 0;
  if (set.size > list.length) return false;
  if (set.size === 1) {
    for (let i = 0; i < list.length; i++) {
      if (!set.has(list[i])) return false;
    }
    return true;
  }
  scratch.clear();
  for (let i = 0; i < list.length; i++) {
    if (!set.has(list[i])) return false;
    scratch.add(list[i]);
  }
  // Every list entry belongs to set. Equal distinct counts therefore prove equality even
  // when several live attachments or projectiles repeat an endpoint. Avoid the old reverse
  // list.includes walk, which made a stable pin collection quadratic in its distinct ids.
  return scratch.size === set.size;
}

// Player-intent pins the classify key and the early-quiet latch both watch. Every derivation
// reads a live record: the legacy player.data *.dockTargetId/*.hailTargetId locations and the
// state.comms.* family have no writers anywhere (D174).
//   dockId — uiRoot writes state.ui.dockedStationId; resolved through entityIndex.byStationId so
//     the pin names the station entity when materialized (a 'station:<id>' sentinel otherwise —
//     still flips on the dock/undock transition). flags.docked without a station pins `true`.
//   hailId — a lawful-inspection case carries the patrol's world record
//     (player.lawfulInspection.active.patrolWorldRecordId, resolved through
//     entityIndex.byWorldRecordId). Scan results are receipts, not a persistent hail target.
//   targetId — the player combat record (weapons.js writes combat.lockTarget on missile lock).
function playerIntentPins(state, player, out = null) {
  const ui = state && state.ui;
  const index = state && state.entityIndex;
  let dockId = null;
  const dockedStationId = ui && ui.dockedStationId != null ? ui.dockedStationId : null;
  if (dockedStationId != null) {
    const stationEntity = index && index.byStationId ? index.byStationId.get(dockedStationId) : null;
    dockId = stationEntity && stationEntity.alive !== false && stationEntity.id != null
      ? stationEntity.id : `station:${dockedStationId}`;
  } else if ((ui && ui.docked === true) || (player && player.flags && player.flags.docked === true)) {
    dockId = true;
  }
  const inspection = player && player.lawfulInspection && player.lawfulInspection.active;
  const recordId = inspection && inspection.patrolWorldRecordId;
  const patrol = recordId != null && index && index.byWorldRecordId
    ? index.byWorldRecordId.get(recordId) : null;
  const hailId = patrol && patrol.alive !== false && patrol.id != null ? patrol.id : null;
  const combat = player && player.data && player.data.combat;
  const targetId = combat && (combat.targetId ?? combat.lockTarget) != null
    ? (combat.targetId ?? combat.lockTarget)
    : null;
  const result = out || {};
  result.dockId = dockId;
  result.hailId = hailId;
  result.targetId = targetId;
  return result;
}

const EMPTY_FACT_BAG = Object.freeze({});

// Consume the trace by event identity. Its array stays at capacity while new
// hits replace old rows. A noisy fight must neither erase nor renew an old hit.
function advanceDamagePins(state, facts, playerId, simTime) {
  const events = state.combat?.trace?.events;
  const tail = events?.[events.length - 1];
  const byPlayer = facts.damagedByPlayerUntil;
  const onPlayer = facts.damagedPlayerUntil;
  const tick = state.tick | 0;
  const reset = facts.damagePlayer !== playerId || tick < facts.damageTick || !tail;
  if (reset) {
    byPlayer.clear();
    onPlayer.clear();
    facts.damageTail = null;
    facts.damagePlayer = playerId;
  }
  facts.damageTick = tick;
  if (playerId == null || !tail) return;
  for (const [id, until] of byPlayer) if (until < simTime) byPlayer.delete(id);
  for (const [id, until] of onPlayer) if (until < simTime) onPlayer.delete(id);
  if (tail === facts.damageTail) return;
  for (let i = events.length - 1; i >= 0; i--) {
    const hit = events[i];
    if (hit === facts.damageTail) break;
    if (!hit) continue;
    const age = Number.isInteger(hit.tick) ? tick - hit.tick : 0;
    if (age > RECENT_DAMAGE_TICKS) break;
    if (hit.kind && hit.kind !== 'damage.routed' && hit.kind !== 'damage') continue;
    const actor = hit.actorId ?? hit.attackerId;
    const until = simTime + (RECENT_DAMAGE_TICKS - Math.max(0, age)) * (DAMAGE_PIN_S / RECENT_DAMAGE_TICKS);
    if (actor === playerId && hit.targetId != null && until > (byPlayer.get(hit.targetId) ?? -1)) {
      byPlayer.set(hit.targetId, until);
    }
    if (hit.targetId === playerId && actor != null && until > (onPlayer.get(actor) ?? -1)) {
      onPlayer.set(actor, until);
    }
  }
  facts.damageTail = tail;
}

// `last` is the list the set was last checked against. Pins rarely move between steps, and an
// unchanged list needs no set work at all.
function syncPinSet(set, ids, scratch, last) {
  let same = last.length === ids.length;
  for (let i = 0; same && i < ids.length; i++) same = last[i] === ids[i];
  if (same) return false;
  last.length = 0;
  for (let i = 0; i < ids.length; i++) last.push(ids[i]);
  if (setMatchesList(set, ids, scratch)) return false;
  set.clear();
  for (const id of ids) set.add(id);
  return true;
}

function rebuildPinFacts(state, player, facts, simTime) {
  const playerId = player && player.id;
  const { targetId, dockId, hailId } = playerIntentPins(state, player, facts._intentPinsScratch);
  const miningId = state.player?.miningTargetId ?? null;
  const signalState = state.signalInvestigation;
  const trackedSignal = signalState?.trackedId;
  const attachments = state.combat?.attachments?.byId;
  let changed = facts.targetId !== targetId || facts.miningId !== miningId
    || facts.dockId !== dockId || facts.hailId !== hailId;
  facts.targetId = targetId;
  facts.miningId = miningId;
  facts.dockId = dockId;
  facts.hailId = hailId;

  const aggroScratch = facts._aggroScratch || (facts._aggroScratch = []);
  aggroScratch.length = 0;
  const trackedScratch = facts._trackedScratch || (facts._trackedScratch = []);
  trackedScratch.length = 0;
  const tetherScratch = facts._tetherScratch || (facts._tetherScratch = []);
  tetherScratch.length = 0;
  const threatScratch = facts._threatScratch || (facts._threatScratch = []);
  threatScratch.length = 0;
  const fieldScratch = facts._fieldScratch || (facts._fieldScratch = []);
  fieldScratch.length = 0;
  // A body inside a live field's force radius is externally driven: fields publishes the set it
  // queued impulses on this tick (state.fieldsRuntime.affectedIds). Shelving such a body would
  // freeze it mid-pull and strand its queued physics commands forever.
  const fieldAffected = state && state.fieldsRuntime && state.fieldsRuntime.affectedIds;
  if (fieldAffected) {
    for (const id of fieldAffected) fieldScratch.push(id);
  }

  // SG-06: player-intent pins read the live state records (playerIntentPins above —
  // entity data for combat, state.ui/state.player for dock/hail). Scanner owns the
  // durable tracked contact — resolve its signal record without asking the HUD to
  // decide residency.
  const trackedId = trackedSignal;
  const trackedRecord = trackedId && signalState && signalState.records && signalState.records[trackedId];
  if (trackedRecord) {
    if (trackedRecord.entityId != null) trackedScratch.push(trackedRecord.entityId);
    if (trackedRecord.sourceId != null) trackedScratch.push(trackedRecord.sourceId);
  }

  if (attachments && typeof attachments === 'object') {
    for (const key in attachments) {
      if (!Object.prototype.hasOwnProperty.call(attachments, key)) continue;
      const att = attachments[key];
      // Only a live coupling may pin residency. Terminal records ('broken'; defensively also
      // 'cut'/'dead') are a receipt ledger: they hold no joint, are prunable by
      // pruneBrokenAttachmentHistory, and combat/persistence serializes 'active' records only —
      // a pin they produced would vanish across a save/reload while everything downstream of it
      // (physics partition, body residency) kept treating the survivor as restored.
      if (!att || att.state !== 'active') continue;
      if (att.ownerId != null) tetherScratch.push(att.ownerId);
      if (att.targetId != null) tetherScratch.push(att.targetId);
    }
  }

  const index = state && state.entityIndex;
  const ships = index && Array.isArray(index.aiShips) ? index.aiShips : null;
  const scan = ships || (state && state.entityList) || [];
  // Honest traversal accounting: the roster scans below are charged to the
  // owner stats when a sink is set (owner passes and seed). The attachments
  // walk above and the damage-trace walk in advanceDamagePins are not.
  const visitStats = facts._ownerStats;
  if (visitStats) visitStats.totalVisits = (visitStats.totalVisits | 0) + scan.length;
  for (let i = 0; i < scan.length; i++) {
    const e = scan[i];
    if (!e || e.alive === false) continue;
    const data = e.data || EMPTY_FACT_BAG;
    if (data.tracked === true || data.scannerTracked === true
      || (data.scanStatus === 'tracked' && data.scanned === true)) {
      trackedScratch.push(e.id);
    }
    if (playerId != null) {
      const combat = data.combat || EMPTY_FACT_BAG;
      const ai = ownerAiRecord(e) || EMPTY_FACT_BAG;
      const activity = ai.activity && typeof ai.activity === 'object' ? ai.activity : EMPTY_FACT_BAG;
      if (combat.targetId === playerId
        || combat.lockTarget === playerId
        || activity.targetId === playerId
        || ai.retaliationTargetId === playerId
        || ai.securityTargetId === playerId) {
        aggroScratch.push(e.id);
      }
    }
  }
  if (facts.targetId != null) aggroScratch.push(facts.targetId);

  const projectiles = index && Array.isArray(index.projectiles)
    ? index.projectiles
    : (state && state.entityList) || [];
  if (visitStats) visitStats.totalVisits = (visitStats.totalVisits | 0) + projectiles.length;
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    if (!p || p.alive === false || p.type !== 'projectile') continue;
    const data = p.data || {};
    const tid = data.targetId;
    if (tid != null) threatScratch.push(tid);
    if (playerId != null && (data.ownerId === playerId || p.ownerId === playerId) && tid != null) {
      aggroScratch.push(tid);
    }
  }

  // A Gyre ball is an asteroid, so projectile target-id pins never saw its victims.
  // Admit only hulls along the live ball's swept contact corridor before Rapier steps;
  // otherwise a throw outside the pilot's bubble passes through abstract ships.
  const gyreThreats = facts._gyreThreatScratch || (facts._gyreThreatScratch = []);
  gyreThreats.length = 0;
  const gyreBalls = facts._gyreBallScratch || (facts._gyreBallScratch = []);
  gyreBalls.length = 0;
  const gyre = state.gyreSnare;
  if (gyre?.launchedId != null) gyreBalls.push(gyre.launchedId);
  if (gyre?.coreId != null && gyre.coreId !== gyre.launchedId) gyreBalls.push(gyre.coreId);
  for (const ball of gyre?.balls || []) if (!gyreBalls.includes(ball.id)) gyreBalls.push(ball.id);
  const hulls = index?.shipLike || state.entityList || [];
  for (const id of gyreBalls) {
    const ball = state.entities?.get(id);
    if (!ball?.pos || ball.alive === false || !ball.data?.gyreLaunched
      || !(ball.data.despawnAt > simTime)) continue;
    for (let i = 0; i < hulls.length; i++) {
      const target = hulls[i];
      if (!target?.pos || target.alive === false || target.id === playerId
        || (target.type !== 'ship' && target.type !== 'drone')) continue;
      const dx = target.pos.x - ball.pos.x, dz = target.pos.z - ball.pos.z;
      const vx = finite(ball.vel?.x) - finite(target.vel?.x);
      const vz = finite(ball.vel?.z) - finite(target.vel?.z);
      const speed2 = vx * vx + vz * vz;
      const ahead = speed2 > 0 ? Math.max(0, Math.min(COLLISION_LOOKAHEAD_S, (dx * vx + dz * vz) / speed2)) : 0;
      const reach = entityPresenceRadius(ball) + entityPresenceRadius(target) + PHYSICS_SAFETY_PAD_WU;
      if ((dx - vx * ahead) ** 2 + (dz - vz * ahead) ** 2 > reach * reach) continue;
      threatScratch.push(target.id);
      gyreThreats.push(target.id);
    }
    if (visitStats) visitStats.totalVisits = (visitStats.totalVisits | 0) + hulls.length;
  }

  advanceDamagePins(state, facts, playerId, simTime);
  for (const id of facts.damagedByPlayerUntil.keys()) aggroScratch.push(id);
  for (const id of facts.damagedPlayerUntil.keys()) aggroScratch.push(id);
  const scratch = facts._setMatchScratch;
  if (syncPinSet(facts.tether, tetherScratch, scratch, facts._last.tether)) changed = true;
  if (syncPinSet(facts.aggro, aggroScratch, scratch, facts._last.aggro)) changed = true;
  if (syncPinSet(facts.projectileThreat, threatScratch, scratch, facts._last.projectileThreat)) changed = true;
  if (syncPinSet(facts.tracked, trackedScratch, scratch, facts._last.tracked)) changed = true;
  if (syncPinSet(facts.fieldDriven, fieldScratch, scratch, facts._last.fieldDriven)) changed = true;
  if (changed) facts._revision = (facts._revision | 0) + 1;
}

function countTier(counts, tier, d = 1) {
  if (tier === SIM_TIER.S0_EXACT) counts.s0 = Math.max(0, counts.s0 + d);
  else if (tier === SIM_TIER.S1_NEAR) counts.s1 = Math.max(0, counts.s1 + d);
  else if (tier === SIM_TIER.S2_ABSTRACT) counts.s2 = Math.max(0, counts.s2 + d);
  else if (tier === SIM_TIER.S4_AGGREGATE) counts.s4 = Math.max(0, counts.s4 + d);
  else counts.s3 = Math.max(0, counts.s3 + d);
}

function countPresentation(counts, tier, d = 1) {
  if (tier === PRESENTATION_TIER.R0_GLASS) counts.r0 = Math.max(0, counts.r0 + d);
  else if (tier === PRESENTATION_TIER.R1_RUNWAY) counts.r1 = Math.max(0, counts.r1 + d);
  else if (tier === PRESENTATION_TIER.R2_METADATA) counts.r2 = Math.max(0, counts.r2 + d);
  else counts.r3 = Math.max(0, counts.r3 + d);
}

// SIM-WASTE-1: a dormant body that cannot move under its own power because it has no dynamic
// body (a fixed set piece, a gate, a landmark) cannot change its own tier inside the two-step
// Swarm stride, so it must not suspend the whole reuse. A dynamic body — even one at rest or
// asleep — can be hit, tethered or thrown between passes and must keep the per-pass
// classification (measured: excluding at-rest payloads let tethered pods miss physics admission).
function dormantBodyCanMove(entity) {
  // Pickups are trigger-only collectibles: no dynamic body, no physics admission to miss.
  if (entity.type === 'pickup') return false;
  const body = entity.physicsBody;
  return !body || body.dynamic !== false;
}

function pushActivityIds(runtime, entity, stamp) {
  const id = entity.id;
  if (stamp.simTier === SIM_TIER.S0_EXACT) runtime.exactIds.push(id);
  else if (stamp.simTier === SIM_TIER.S1_NEAR) runtime.nearIds.push(id);
  else if (stamp.simTier === SIM_TIER.S2_ABSTRACT) runtime.abstractIds.push(id);
  else {
    runtime.dormantIds.push(id);
    // Dormant is only allowed inside the Swarm stride when its tier cannot move the body:
    // stations are always physics-resident (entityNeedsPhysics) and a projectile's body is
    // owned by the sweep, so neither can be stranded by a two-tick stale tier. Everything
    // else (a rock, a pod, a wreck) must keep the per-pass classification.
    const type = entity.type;
    if (type !== 'station' && type !== 'projectile' && dormantBodyCanMove(entity)) {
      runtime.s3MobileCount = (runtime.s3MobileCount | 0) + 1;
    }
  }
  if (stamp.presentationTier === PRESENTATION_TIER.R0_GLASS) runtime.glassIds.add(id);
  else if (stamp.presentationTier === PRESENTATION_TIER.R1_RUNWAY) runtime.runwayIds.add(id);
}

// On a discovery pass, an unchanged classifiable version narrows the search to projectiles.
export function skipUnstampedRescan(membershipVersion, lastMembershipVersion) {
  return Number.isFinite(membershipVersion)
    && membershipVersion === lastMembershipVersion;
}

// Wake an offscreen actor on the next pass, including an immediate physics handoff when requested.
export function requestActivityReclassify(state, entity, options = null) {
  const runtime = state && RUNTIMES.get(state);
  if (!runtime || !entity || entity.id == null) {
    // Fail closed: a cause that cannot be keyed by body+id is uncovered, so the
    // next pass runs full discovery instead of trusting the journal. Both
    // cache-current predicates consult this flag, so a same-tick ensure can
    // never return without discharging it.
    if (runtime && !(state.entities && PRESENTATION_MIRRORS.has(state.entities))) {
      (runtime.owner || (runtime.owner = newActivityOwner())).journalUncoveredPending = true;
    } else if (runtime?.owner) runtime.owner.journalUncoveredPending = true;
    return;
  }
  // Body-derived ID candidates forward only for the current occupant. A
  // stale body (vacant id, or a successor now holds the id) must fail the
  // drain's strict occupancy validation without leaving an independent ID
  // candidate behind: the id sets resolve by id alone at the next pass and
  // would resurrect the rejected id against the successor's record. The
  // body+life journal below still queues for the sim owner, so the drain
  // rejects the ownership mutation while touched-id resolution flags an
  // unaccounted successor uncovered. Presentation mirrors keep their lean
  // dirty-id path, and owners without an entity index cannot contradict
  // occupancy, so both keep the unconditional insert.
  const presentationMirror = !!(state.entities && PRESENTATION_MIRRORS.has(state.entities));
  const indexed = !!(state.entities && typeof state.entities.get === 'function');
  const currentOccupant = presentationMirror || !indexed || state.entities.get(entity.id) === entity;
  if (currentOccupant) runtime.requestedReclassifyIds.add(entity.id);
  // Journal the actual body+life beside the id sets so a same-tick refresh can
  // tell a covered cause from an uncovered one (and retire a replaced life
  // before admitting its successor). Presentation mirrors never journal: the
  // lean pass keeps its own dirty-id path.
  if (runtime.owner && !presentationMirror) {
    journalOwnerLife(runtime.owner, entity, 'reclassify');
  }
  // Same-life physical publication/withdrawal is an immediate authority boundary,
  // including loading and minimal owners without an entity index. The incremental
  // owner now discharges it by reclassifying (and re-partitioning) this one body at
  // the next ensure instead of forcing a whole-world pass; before the owner seeds,
  // the seed pass visits every body anyway. Ordinary owner wake requests keep their
  // existing next-classify cadence through requestedReclassifyIds above.
  if (currentOccupant && options?.physicsPublication === true) {
    (runtime.forcePartitionIds || (runtime.forcePartitionIds = new Set())).add(entity.id);
    runtime._staticMembershipDirty = true;
  }
}

function physicalInterestGeneration(entity) {
  return entity?.occupantGeneration ?? null;
}

function physicalInterestEntityCurrent(state, entity, id, generation) {
  return !!entity && entity.alive !== false && entity.id === id
    && state.entities?.get?.(id) === entity
    && physicalInterestGeneration(entity) === generation;
}

function physicalInterestCurrent(state, record) {
  return Number.isFinite(state.simTime) && state.simTime < record.expiresAt
    && state.world?.currentSectorId === record.sectorId
    && physicalInterestEntityCurrent(state, record.owner, record.ownerId, record.ownerGeneration)
    && physicalInterestEntityCurrent(state, record.target, record.targetId, record.targetGeneration)
    && shouldSyncPhysicsBodyEntity(record.target) && isDynamicPhysicsBodyEntity(record.target);
}

function refreshPhysicalInterestTarget(state, runtime, target, targetId) {
  const ids = runtime.pinFacts.physicalInterest;
  const before = ids.has(targetId);
  let active = false;
  for (const record of runtime.physicsInterests.values()) {
    if (record.targetId === targetId) { active = true; break; }
  }
  if (active) ids.add(targetId);
  else ids.delete(targetId);
  if (active === before) return;
  runtime.pinFacts._revision = (runtime.pinFacts._revision | 0) + 1;
  const currentTarget = state.entities?.get?.(targetId) || target;
  if (active) runtime.physicsInterestWithdrawals?.delete(currentTarget);
  else (runtime.physicsInterestWithdrawals || (runtime.physicsInterestWithdrawals = new Set())).add(currentTarget);
  requestActivityReclassify(state, currentTarget, { physicsPublication: true });
}

function prunePhysicalInterests(state, runtime) {
  if (!runtime.physicsInterests?.size) return;
  for (const [lease, record] of runtime.physicsInterests) {
    if (physicalInterestCurrent(state, record)) continue;
    runtime.physicsInterests.delete(lease);
    refreshPhysicalInterestTarget(state, runtime, record.target, record.targetId);
  }
}

/** Transient pre-contact demand, not job membership or an attachment. The opaque receipt
 * lives only in this state's runtime. Repeated requests cannot extend its first expiry. */
export function requestActivityPhysicsInterest(state, owner, target, { expiresAt, sectorId } = {}) {
  if (!state || !owner || !target || owner.id == null || target.id == null || owner === target || !Number.isFinite(expiresAt)
    || !Number.isFinite(state.simTime) || expiresAt <= state.simTime
    || typeof sectorId !== 'string' || sectorId !== state.world?.currentSectorId) return null;
  const ownerGeneration = physicalInterestGeneration(owner), targetGeneration = physicalInterestGeneration(target);
  if ([ownerGeneration, targetGeneration].some(value => value !== null && (!Number.isSafeInteger(value) || value < 0))) return null;
  const record = { owner, ownerId: owner.id, ownerGeneration, target, targetId: target.id, targetGeneration, expiresAt, sectorId };
  if (!physicalInterestCurrent(state, record)) return null;
  const runtime = ensureRuntime(state);
  prunePhysicalInterests(state, runtime);
  if (!runtime.physicsInterests) runtime.physicsInterests = new Map();
  for (const [lease, prior] of runtime.physicsInterests) {
    if (prior.owner === owner && prior.target === target) {
      prior.expiresAt = Math.min(prior.expiresAt, expiresAt);
      return lease;
    }
  }
  const lease = Object.freeze({});
  runtime.physicsInterests.set(lease, record);
  refreshPhysicalInterestTarget(state, runtime, target, target.id);
  return lease;
}

/** Only the issuing owner and exact receipt can release its demand. */
export function releaseActivityPhysicsInterest(state, owner, lease) {
  const runtime = state && RUNTIMES.get(state);
  const record = runtime?.physicsInterests?.get(lease);
  if (!record || record.owner !== owner) return false;
  runtime.physicsInterests.delete(lease);
  refreshPhysicalInterestTarget(state, runtime, record.target, record.targetId);
  return true;
}

let unstampedScanProfile = null;

export function setUnstampedClassifyScanProfile(counters) {
  unstampedScanProfile = counters;
}

// Only projectile membership changed. The live lane is sufficient to find new holders.
function changedProjectiles(state, list) {
  const projectiles = entityIndexLane(state, 'projectiles') || list;
  return projectiles;
}
const PIN_REASON_BIT = Object.freeze({
  [PIN_REASON.PLAYER]: 1,
  [PIN_REASON.CURRENT_TARGET]: 2,
  [PIN_REASON.RECENTLY_DAMAGED_BY_PLAYER]: 4,
  [PIN_REASON.RECENTLY_DAMAGED_PLAYER]: 8,
  [PIN_REASON.HOSTILE_AGGRO]: 16,
  [PIN_REASON.PROJECTILE_THREAT]: 32,
  [PIN_REASON.TETHER_OR_ATTACHMENT_COMPONENT]: 64,
  [PIN_REASON.DOCKING_OR_LANDING]: 128,
  [PIN_REASON.MISSION_CRITICAL]: 256,
  [PIN_REASON.ESCORT_OR_FOLLOW_RELATION]: 512,
  [PIN_REASON.HAIL_OR_SCRIPTED_CONVERSATION]: 1024,
  [PIN_REASON.PLAYER_MINING_TARGET]: 2048,
  [PIN_REASON.PLAYER_SCANNED_AND_TRACKED]: 4096,
  [PIN_REASON.IMMINENT_COLLISION]: 8192,
  [PIN_REASON.VISIBLE_ON_GLASS]: 16384,
  [PIN_REASON.FIELD_DRIVEN]: 32768,
  [PIN_REASON.PHYSICAL_INTEREST]: 65536,
});

// Settled bodies keep their stamps until a real band crossing, pin, wake or collision.
// Smooth camera motion must not wake the entire sector on every fixed step.
// SF_CLASSIFY_VERIFY=1 re-runs the full evaluation for every retained body and throws on any
// difference.
const CLASSIFY_VERIFY = typeof process !== 'undefined' && !!process && !!process.env
  && process.env.SF_CLASSIFY_VERIFY === '1';
const LOCAL_TETHER = 1, LOCAL_ESCORT = 2, LOCAL_MISSION = 4, LOCAL_ITINERARY = 8;
const LOCAL_FOUNDRY = 16, LOCAL_COMBAT = 32, LOCAL_NAMED = 64;
const marginRetainStats = { armed: 0, retained: 0, verified: 0 };

export function getClassifyMarginRetainStats() {
  return { ...marginRetainStats, verify: CLASSIFY_VERIFY };
}

if (CLASSIFY_VERIFY && typeof process.on === 'function') {
  process.on('exit', () => {
    // eslint-disable-next-line no-console
    console.error(`[SF_CLASSIFY_VERIFY] margin retain verified=${marginRetainStats.verified}`
      + ` retained=${marginRetainStats.retained} armed=${marginRetainStats.armed}`);
  });
}

// Shared local pins. Both the worker and the presentation mirror watch in-place edits.
const NAMED_SLOT = /[a-z]/i;
function bodyMissionCritical(entity, data, runtime) {
  return !!((data.jobId && !isRoutineConvoy(entity, runtime.state)) || data.missionId || data.missionTag || data.missionPinned
    || entity === runtime.tallyClearanceBody
    || data.activityActorSlotId
    || (typeof data.activityObjectSlotId === 'string' && NAMED_SLOT.test(data.activityObjectSlotId))
    || (entity.flags && entity.flags.missionPinned)
    || data.transitCritical === true
    || data.predationRole || data.freightCustodyPersistence || data.freightCustody);
}

// Entity-local classification inputs that no revision or version tracks; re-read every tick.
function bodyLocalBits(entity, data, runtime, ai = null, sector = undefined) {
  let bits = 0;
  if (entity.flags?.tethered || data.tethered === true) bits |= LOCAL_TETHER;
  if (data.escort || ai?.escort || ai?.follow) bits |= LOCAL_ESCORT;
  if (data.itinerary) bits |= LOCAL_ITINERARY;
  if (data.foundryHallPiece) bits |= LOCAL_FOUNDRY;
  if (bodyMissionCritical(entity, data, runtime)) bits |= LOCAL_MISSION;
  if (entity.type !== 'ship' && entity.type !== 'drone') return bits;

  // Cache outcomes consumed by the classifier, not every possible combination of AI inputs.
  if (data.named) bits |= LOCAL_NAMED;
  if (ai && (ai.combatant === true || ai.engagementTrigger != null || ai.huntPlayer === true
      || ai.forcePlayerTarget === true || ai.activity?.kind === 'attack_run' || ai.squadId != null)) {
    bits |= LOCAL_COMBAT;
  }
  if (bits & LOCAL_MISSION) return bits;
  if (data.namedAceId || data.aceMemory?.aceId || ai?.namedAceId
      || (sector !== undefined && data.homeSectorId === sector && (isRedKiteEntity(entity)
        || data.persistenceOwner === 'palletJack' || data.persistenceOwner === 'mothlight'
        || data.persistenceOwner === 'secondRinse'))
      || ((bits & LOCAL_COMBAT) && ai.passive === false && data.factionPresence?.source === 'depth-program-k1')
      || ai?.securityTargetId != null || ai?.witnessRole != null || ai?.predationRole || ai?.predationStatus
      || (typeof ai?.spawnContext === 'string' && ai.spawnContext.includes('zone_hostile'))) bits |= LOCAL_MISSION;
  return bits;
}
// Both owners compare the actual predicates used by classification. Keep the submit
// box separate from the prefetch disc (an off-screen ship can be in just the disc),
// and test both hysteresis edges so an S1 exit and an S2 entry stay distinct.
const GLASS = 1, SUBMIT = 2, PREFETCH = 4, ENTER_NEAR = 8, EXIT_NEAR = 16;
function measureBody(pass, entity, visual) {
  const pos = entity.pos;
  const columns = ColumnVec3.tableOf(pos);
  let x, z;
  if (columns !== null) {
    const slot = ColumnVec3.slotOf(pos);
    x = columns.pos.x[slot];
    z = columns.pos.z[slot];
  } else {
    x = pos?.x;
    z = pos?.z;
  }
  const dx = (Number.isFinite(x) ? x : 0) - pass.origin.x;
  const dz = (Number.isFinite(z) ? z : 0) - pass.origin.z;
  pass.dx = dx;
  pass.dz = dz;
  pass.d2 = dx * dx + dz * dz;
  pass.visual = visual;
}

function activityBands(pass) {
  const x = Math.abs(pass.dx), z = Math.abs(pass.dz), d2 = pass.d2, visual = pass.visual;
  const radius = pass.prefetchR + visual;
  return (x <= pass.glass.halfX + visual && z <= pass.glass.halfZ + visual ? GLASS : 0)
    | (x <= pass.submit.halfX + visual && z <= pass.submit.halfZ + visual ? SUBMIT : 0)
    | (d2 <= radius * radius ? PREFETCH : 0)
    | (d2 <= pass.enter2 ? ENTER_NEAR : 0)
    | (d2 <= pass.exit2 ? EXIT_NEAR : 0);
}

function verifyFail(entity, what, got, want) {
  throw new Error(`[SF_CLASSIFY_VERIFY] margin retain differs from a full evaluation: id=${entity && entity.id}`
    + ` type=${entity && entity.type} ${what}: retained=${JSON.stringify(got)} full=${JSON.stringify(want)}`);
}

/**
 * The full evaluation's inputs for one body: its glass / runway geometry into `pass` scratch and
 * every classifier context field into `ctx`. No writes outside those two objects, so the
 * SF_CLASSIFY_VERIFY re-evaluation runs the same code as the real pass.
 */
function fillClassifyContext(runtime, pass, ctx, entity, data, entityType, isCraft, ai) {
  const eid = entity.id;
  const facts = pass.facts;
  const simTime = pass.simTime;
  measureBody(pass, entity, entityPresenceRadius(entity));
  ctx.distanceSquared = entity.pos ? pass.d2 : Infinity;
  const bands = activityBands(pass);
  pass.bands = bands;
  const onGlass = !!(bands & GLASS);
  ctx.visibleOnGlass = ctx.onGlass = onGlass;
  ctx.onRunway = !!(bands & (SUBMIT | PREFETCH));
  ctx.mapOrRadar = isCraft || entityType === 'station';
  ctx.hostileAggro = pass.hasAggro && facts.aggro.has(eid);
  ctx.projectileThreat = pass.hasProjThreat && facts.projectileThreat.has(eid);
  ctx.fieldDriven = pass.hasFieldDriven && facts.fieldDriven.has(eid);
  ctx.physicalInterest = pass.hasPhysInterest && facts.physicalInterest.has(eid);
  const local = bodyLocalBits(entity, data, runtime, ai, pass.currentSectorId);
  pass.localBits = local;
  ctx.tetherOrAttachment = !!(local & LOCAL_TETHER) || (pass.hasTether && facts.tether.has(eid));
  ctx.dockingOrLanding = pass.hasDockId && eid === facts.dockId;
  ctx.escortOrFollow = !!(local & LOCAL_ESCORT);
  ctx.hailOrConversation = pass.hasHailId && eid === facts.hailId;
  ctx.playerMiningTarget = pass.hasMiningId && eid === facts.miningId;
  ctx.playerScannedAndTracked = pass.hasTracked && facts.tracked.has(eid);
  ctx.damagedByPlayerUntilT = pass.hasDmgBy && facts.damagedByPlayerUntil.has(eid)
    ? facts.damagedByPlayerUntil.get(eid)
    : -1;
  ctx.damagedPlayerUntilT = pass.hasDmgPlayer && facts.damagedPlayerUntil.has(eid)
    ? facts.damagedPlayerUntil.get(eid)
    : -1;
  const recordBag = pass.recordBag;
  const recId = recordBag ? data.worldRecordId : null;
  const worldRec = recId ? recordBag[recId] : null;
  const scheduledWakeDue = (worldRec ? durableWakeDue(worldRec, simTime) : false)
    || liveWakeDue(entity, simTime) != null;
  pass.worldRec = worldRec;
  pass.scheduledWakeDue = scheduledWakeDue;
  ctx.hasItinerary = !!(local & LOCAL_ITINERARY) || scheduledWakeDue;
  ctx.priorSimTier = entity.activity && entity.activity.simTier;
  ctx.graceUntilT = entity.activity && entity.activity.graceUntilT;
  ctx.missionCritical = !!(local & LOCAL_MISSION);
  ctx.missionCriticalResolved = true;
  // With no collision authority the lookahead is computed from the two bodies, so this is
  // never skipped on an empty id set.
  ctx.imminentCollision = imminentCollisionFor(pass, entity);
  ctx.aggregateOnly = entityType === 'ship'
    && !onGlass
    && !(bands & SUBMIT)
    && !(local & (LOCAL_ITINERARY | LOCAL_NAMED | LOCAL_COMBAT | LOCAL_MISSION));
  ctx.dormant = false;
}

/**
 * The pass-wide inputs every classify pass reads first: the camera's glass / submit / prefetch
 * extents, physics reach, and this pass's pin facts. Also publishes the extents on the runtime.
 * Shared by the authoritative pass (classifyWorld) and the lean presentation pass.
 */
function readClassifyInputs(state, runtime, player, simTime) {
  const cam = simCamera(state, runtime.cameraScratch);
  const speed = Math.max(TABLE_REFERENCE_SPEED_WU, finite(player && player.maxSpeed));
  const radius = finite(player && player.radius);
  const inputs = runtime._classifyInputs || (runtime._classifyInputs = { facts: runtime.pinFacts });
  inputs.changed = inputs.zoom !== cam.zoom || inputs.tilt !== cam.tilt || inputs.fov !== cam.fov
    || inputs.speed !== speed || inputs.radius !== radius;
  if (inputs.changed) {
    inputs.zoom = cam.zoom;
    inputs.fov = cam.fov;
    inputs.tilt = cam.tilt;
    inputs.speed = speed;
    inputs.radius = radius;
    const glass = inputs.glass = glassHalfExtents(cam.zoom, cam.fov, TABLE_SIM_ASPECT, cam.tilt);
    const submit = inputs.submit = submitCullHalfExtents(cam.zoom, cam.fov, TABLE_SIM_ASPECT, speed, cam.tilt);
    runtime.physicsReachWu = inputs.reach = reachForGlass(glass, player);
    runtime.prefetchRadiusWu = inputs.prefetchR = residencyPrefetchRadius(speed, cam.zoom, cam.fov, TABLE_SIM_ASPECT, cam.tilt);
    runtime.glassHalfX = glass.halfX;
    runtime.glassHalfZ = glass.halfZ;
    runtime.runwayHalfX = submit.halfX;
    runtime.runwayHalfZ = submit.halfZ;
  }
  if (inputs.changed) inputs.geometry = (inputs.geometry | 0) + 1;
  // A settled body already passed the same local checks as a freshly
  // classified one. Only a new frame of reference reopens the whole set.
  inputs.changed ||= inputs.time !== simTime || inputs.x !== player?.pos?.x || inputs.z !== player?.pos?.z;
  inputs.time = simTime;
  inputs.x = player?.pos?.x;
  inputs.z = player?.pos?.z;
  inputs.facts = runtime.pinFacts;
  rebuildPinFacts(state, player, inputs.facts, simTime);
  return inputs;
}

function fillClassifyPass(state, runtime, player, origin, simTime, inputs, collisionIds) {
  const { glass, submit, prefetchR, reach, facts } = inputs;
  const passWorldRecordBag = state.world && state.world.records && state.world.records.byId;
  const pass = runtime._classifyPass || (runtime._classifyPass = {
    origin: { x: 0, z: 0 }, playerVx: 0, playerVz: 0, playerRadius: 0,
    glass: null, submit: null, prefetchR: 0, reach: 0, enter2: 0, exit2: 0,
    simTime: 0, facts: null, player: null, playerId: null, collisionIds: null,
    recordBag: null, currentSectorId: undefined,
    hasAggro: false, hasProjThreat: false, hasFieldDriven: false, hasPhysInterest: false,
    hasTether: false, hasTracked: false, hasDmgBy: false, hasDmgPlayer: false,
    hasDockId: false, hasHailId: false, hasMiningId: false,
    // Per-body scratch written by fillClassifyContext.
    dx: 0, dz: 0, d2: 0, visual: 0, bands: 0,
    // This pass's time and pilot place, shared by every record it checks.
    epoch: null,
    worldRec: null, scheduledWakeDue: false,
  });
  // One coherent pilot sample for the pass. Reading a live ColumnVec3
  // dispatches a column lookup on every component access.
  pass.origin.x = finite(origin.x);
  pass.origin.z = finite(origin.z);
  pass.playerVx = finite(player?.vel?.x);
  pass.playerVz = finite(player?.vel?.z);
  pass.playerRadius = Math.max(0, finite(player?.radius));
  pass.glass = glass;
  pass.submit = submit;
  pass.prefetchR = prefetchR;
  pass.reach = reach;
  pass.enter2 = (Math.max(0, finite(reach)) + NEAR_ENTER_PAD_WU) ** 2;
  pass.exit2 = (Math.max(0, finite(reach)) + NEAR_EXIT_PAD_WU) ** 2;
  pass.simTime = simTime;
  pass.facts = facts;
  const epoch = pass.epoch;
  if (epoch === null || epoch.t !== simTime || epoch.x !== pass.origin.x || epoch.z !== pass.origin.z) {
    pass.epoch = { t: simTime, x: pass.origin.x, z: pass.origin.z };
  }
  pass.player = player;
  pass.playerId = player && player.id;
  // Normalize once per pass: an array authority would otherwise pay an O(ids) includes
  // probe per body in imminentCollisionFor. Set membership is the same observable answer.
  pass.collisionIds = Array.isArray(collisionIds) ? new Set(collisionIds) : collisionIds;
  pass.recordBag = passWorldRecordBag;
  pass.currentSectorId = state.world ? state.world.currentSectorId : undefined;
  pass.hasAggro = facts.aggro.size > 0;
  pass.hasProjThreat = facts.projectileThreat.size > 0;
  pass.hasFieldDriven = facts.fieldDriven.size > 0;
  pass.hasPhysInterest = facts.physicalInterest.size > 0;
  pass.hasTether = facts.tether.size > 0;
  pass.hasTracked = facts.tracked.size > 0;
  pass.hasDmgBy = facts.damagedByPlayerUntil.size > 0;
  pass.hasDmgPlayer = facts.damagedPlayerUntil.size > 0;
  pass.hasDockId = facts.dockId != null;
  pass.hasHailId = facts.hailId != null;
  pass.hasMiningId = facts.miningId != null;
  return pass;
}

function prepareClassifyContext(runtime, player, simTime, origin, reach, facts) {
  const ctx = runtime.contextScratch;
  ctx.playerId = player && player.id;
  ctx.simTime = simTime;
  ctx.origin = origin;
  ctx.physicsReachWu = reach;
  ctx.currentTargetId = facts.targetId;
  ctx.pinScratch = runtime.pinResolveScratch;
  ctx.classifiedOut = runtime.classifiedOut || (runtime.classifiedOut = {
    pins: null,
    simTier: null,
    presentationTier: null,
    pinnedExact: false,
  });
  ctx.pinsNormalized = false;
  return ctx;
}

/**
 * One full evaluation of one body: fill its classify context, classify it, apply the stamp and
 * publish the change. Pushes wake candidates and AI transitions exactly as the pass always has;
 * the caller owns tier lists, counts, owner views, physics partition and retain arming. Leaves
 * pass.scheduledWakeDue / pass.worldRec and ctx.imminentCollision for the caller.
 */
function stampActivityBody(state, runtime, pass, ctx, entity, data, entityType, isCraft, ai, canWriteWorld) {
  const eid = entity.id;
  const simTime = pass.simTime;
  // A restamped body's previous-life stamp must be gone BEFORE the classify
  // context reads priorSimTier/graceUntilT from it: the new life classifies
  // from its own facts alone and establishes a fresh stamp in applyStamp.
  const discardedStaleStamp = discardStaleActivityStamp(entity);
  fillClassifyContext(runtime, pass, ctx, entity, data, entityType, isCraft, ai);
  const worldRec = pass.worldRec;
  const scheduledWakeDue = pass.scheduledWakeDue;
  let activityRecord = runtime.activityRecordsById.get(eid);
  const firstActivityObservation = discardedStaleStamp || activityRecord?.entity !== entity;
  if (firstActivityObservation) {
    activityRecord = { entity, pins: [], simTier: null, presentationTier: null,
      nextEventAtT: null, pinnedExact: null, changedAt: -1, wokeAt: -1, transitionedAt: -1,
      farBoundaryAt: -1 };
    runtime.activityRecordsById.set(eid, activityRecord);
  }
  if (scheduledWakeDue && activityRecord.wokeAt !== runtime.outputGeneration) {
    runtime.wakeCandidates.push(entity);
    activityRecord.wokeAt = runtime.outputGeneration;
  }
  const classified = classifyActivity(entity, ctx);
  const priorTier = entity.activity && entity.activity.simTier;
  const pinsChanged = updateActivityPins(activityRecord.pins, classified.pins);
  classified.pins = activityRecord.pins;
  const stamp = applyStamp(entity, classified, simTime, runtime, canWriteWorld);
  if (worldRec && Number.isFinite(worldRec.nextEventAtT)) {
    stamp.nextEventAtT = worldRec.nextEventAtT;
  }
  if (isExactTier(priorTier) && !isExactTier(stamp.simTier)) {
    if (canWriteWorld) captureDematerialized(state, entity, simTime, stamp.simTier);
    if (ai && activityRecord.transitionedAt !== runtime.outputGeneration) {
      runtime.activityTransitionAiEntities.push(entity);
      activityRecord.transitionedAt = runtime.outputGeneration;
    }
  }
  // Far-actor boundary: the transition list above is AI-only, so wrecks and AI-less
  // craft crossing into an inactive tier (or first observed there) are named here for
  // the far table's maintained candidate set. One push per output generation.
  if ((entityType === 'ship' || entityType === 'drone' || entityType === 'wreck')
    && !isExactTier(stamp.simTier)
    && (firstActivityObservation || (isExactTier(priorTier) && !isExactTier(stamp.simTier)))
    && activityRecord.farBoundaryAt !== runtime.outputGeneration) {
    runtime.farBoundaryEntities.push(entity);
    activityRecord.farBoundaryAt = runtime.outputGeneration;
  }
  if (firstActivityObservation && ai && !isExactTier(stamp.simTier)) {
    const intent = (entity.data && entity.data.intent) || entity.intent;
    if (intent && (intent.fire === true || intent.fireGroup != null)) {
      runtime.initialInactiveAiEntities.push(entity);
    }
  }
  if (firstActivityObservation) runtime.reasonsById.set(eid, stamp.pins);
  publishActivityChange(runtime, entity.id, activityRecord, stamp, pinsChanged);
  return stamp;
}

function classifyWorld(state, runtime, owner) {
  const list = state.entityList || [];
  const player = state.playerId != null && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const origin = player && player.pos ? player.pos : { x: 0, z: 0 };
  const simTime = Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0) / 60;
  const inputs = readClassifyInputs(state, runtime, player, simTime);
  const { reach, facts } = inputs;
  runtime._reclassifyPassIds?.clear();
  runtime.classifyMode = 'full';
  runtime.classifyVisits = 0;

  const statics = runtime.physicsStatics;
  const dynamics = runtime.physicsDynamics;
  const counts = runtime.counts;
  const visit = list;
  // Share the collision lookahead published for this pass, including an empty lane.
  const collisionIds = authoritativeCollisionIds(state);
  const pass = fillClassifyPass(state, runtime, player, origin, simTime, inputs, collisionIds);
  // Hoist parked-frame retain eligibility once; rocks then only pay a pose-key map hit.
statics.length = 0;
dynamics.length = 0;
runtime.exactIds.length = 0;
runtime.nearIds.length = 0;
runtime.abstractIds.length = 0;
runtime.dormantIds.length = 0;
  beginActivityOutputs(runtime);
  const currentEntityIds = runtime.currentEntityIds;
currentEntityIds?.clear();
runtime.glassIds.clear();
runtime.runwayIds.clear();
counts.s0 = 0;
counts.s1 = 0;
counts.s2 = 0;
counts.s3 = 0;
counts.s4 = 0;
runtime.s3MobileCount = 0;
counts.physics = 0;
counts.r0 = 0;
counts.r1 = 0;
counts.r2 = 0;
counts.r3 = 0;

const ctx = prepareClassifyContext(runtime, player, simTime, origin, reach, facts);
// The seed rebuilds both lanes from scratch, so their membership indexes and any deferred
// removals from a prior owner are rebuilt/cleared here in the same writer step.
const seedStaticSet = staticLaneSet(runtime);
const seedDynamicSet = dynamicLaneSet(runtime);
seedStaticSet.clear();
seedDynamicSet.clear();
runtime._pendingStaticRemovals?.clear();
runtime._pendingDynamicRemovals?.clear();
// Presentation reads keep their local tier/pin stamps for visibility, asset
// residency and audio, while completed worker messages own pose and records.
const canWriteWorld = !PRESENTATION_MIRRORS.has(state.entities);
for (let i = 0; i < visit.length; i++) {
  const entity = visit[i];
  if (!entity || entity.alive === false) continue;
  runtime.classifyVisits++;
  const data = entity.data || EMPTY_FACT_BAG;
  const entityType = entity.type;
  const isCraft = entityType === 'ship' || entityType === 'drone';
  const eid = entity.id;
  const ai = isCraft ? ownerAiRecord(entity) : null;
  currentEntityIds?.add(eid);
  const stamp = stampActivityBody(state, runtime, pass, ctx, entity, data, entityType, isCraft, ai, canWriteWorld);
  const scheduledWakeDue = pass.scheduledWakeDue;
  if (owner && isPlainBoundBullet(entity)) {
    // Seed exclusivity: a plain bound bullet never takes an ordinary record,
    // tier bucket or physics lane at seed. It is stamped above (readers of
    // entity.activity keep working) and owned solely by the shotOnly lane;
    // its seed activity record/reasons are dropped exactly as the former
    // post-seed cleanup dropped them.
    owner.shotOnly.add(entity);
    runtime.activityRecordsById.delete(eid);
    runtime.reasonsById.delete(eid);
    continue;
  }
  countTier(counts, stamp.simTier);
  countPresentation(counts, stamp.presentationTier);
  pushActivityIds(runtime, entity, stamp);
  const rec = ownerEnsureRec(runtime, owner, entity);
  ownerSyncActive(state, runtime, rec, entity, scheduledWakeDue, state.tick | 0);
  let partition = entity._physicsPartition;
  if (partition !== 0 && partition !== 1 && partition !== 2) {
    partition = refreshPhysicsPartition(entity);
  }
  if (partition === 2) { dynamics.push(entity); seedDynamicSet.add(entity); }
  else if (partition === 1) { statics.push(entity); seedStaticSet.add(entity); }
  rec.published = true;
  rec.simTier = stamp.simTier;
  rec.presentationTier = stamp.presentationTier;
  rec.partition = partition;
  rec.s3Mobile = leanS3Mobile(entity, stamp.simTier);
  rec.stamp = stamp;
  armSettle(pass, rec, entity, stamp, ctx.imminentCollision, scheduledWakeDue);
  }
  runtime.pruneSweeps++;
  for (const id of runtime.activityRecordsById.keys()) {
    if (currentEntityIds.has(id)) continue;
    runtime.activityRecordsById.delete(id);
    runtime.reasonsById.delete(id);
  }
  counts.physics = statics.length + dynamics.length;
  runtime.lastLiveCount = (state.entityList || []).length;
  const priorStatics = runtime._staticEntities;
  let staticMembershipChanged = runtime._staticMembershipDirty
    || priorStatics.length !== statics.length;
  for (let i = 0; !staticMembershipChanged && i < statics.length; i++) {
    if (priorStatics[i] !== statics[i]) staticMembershipChanged = true;
  }
  const staticAuthorityVersion = entityIndexPhysicsStaticVersion(state);
  if (staticMembershipChanged || staticAuthorityVersion !== runtime._staticAuthorityVersion) {
    runtime.physicsStaticVersion++;
    priorStatics.length = statics.length;
    for (let i = 0; i < statics.length; i++) priorStatics[i] = statics[i];
    runtime._staticAuthorityVersion = staticAuthorityVersion;
    runtime._staticMembershipDirty = false;
  }
  // Dynamics get the same membership-version treatment: the classify pass rebuilds the lane
  // each run, but the layered hash's stale-member sweep only needs to fire when the member
  // set actually changed. Identity order can shuffle without membership changing — a reorder
  // over-bumps, which only costs a sweep, never correctness.
  const priorDynamics = runtime._dynamicEntities;
  let dynamicMembershipChanged = priorDynamics.length !== dynamics.length;
  for (let i = 0; !dynamicMembershipChanged && i < dynamics.length; i++) {
    if (priorDynamics[i] !== dynamics[i]) dynamicMembershipChanged = true;
  }
  if (dynamicMembershipChanged) {
    runtime.physicsDynamicsVersion++;
    priorDynamics.length = dynamics.length;
    for (let i = 0; i < dynamics.length; i++) priorDynamics[i] = dynamics[i];
  }

}

// A pending physical passage owns its obstacle's residency, not its outcome. Derive the demand
// before quiet/same-tick caches so job release, passage, control transfer, restore and sector exit
// cannot leave a saved or stale pin.
function refreshTallyClearance(state, runtime) {
  const tallyBody = pendingTallyClearanceBody(state);
  if (tallyBody !== (runtime.tallyClearanceBody || null)) {
    const prior = runtime.tallyClearanceBody;
    runtime.tallyClearanceBody = tallyBody;
    runtime.pinFacts._revision = (runtime.pinFacts._revision | 0) + 1;
    if (prior) {
      (runtime.physicsInterestWithdrawals || (runtime.physicsInterestWithdrawals = new Set())).add(prior);
      requestActivityReclassify(state, prior, { physicsPublication: true });
    }
    if (tallyBody) requestActivityReclassify(state, tallyBody, { physicsPublication: true });
  }
}

// ------------------------------------------------------------------------------------------------
// Incremental activity owner (fh2-perf-classify). One full classifyWorld pass SEEDS the
// tier buckets on boot / restore / sector change; ordinary ticks after that never rebuild
// them. A body is reclassified only when something its class reads changed:
//   - spawn / retire / type change, queued by core's spawn and remove paths (noteActivity*
//     below) and discharged at the next ensure — so a mid-tick spawn still gets its first
//     AI/traffic/wake update and its physics lane on the same tick it spawned;
//   - a pin fact naming it appearing, vanishing or expiring (fact-bit diff, incl. damage
//     pins, gyre corridor and tally body), a requested reclassify, a physics-interest
//     withdrawal or a forced partition refresh;
//   - a wake falling due (stamp / data / AI / world-record nextEventAtT);
//   - a glass, runway, prefetch or near-band crossing, or an imminent collision;
//   - its type, presence radius, physics body, local mission/tether/escort bits or the
//     craft/AI terms its tier reads changing.
// Spawn/retire/type, request, withdrawal, pin-fact, collision-authority and due
// deadline (scheduled wake + damage expiry) invalidations merge into one ordered
// journal per pass; spatial bands are compared exactly at every check, and a
// rebase or skipped epochs between two checks re-evaluates the body.
// Direct `alive = false` writes that bypass the retire queue are caught by the liveness
// sweep over the published records at each tick boundary. Entity events only QUEUE the
// body: they never classify it in place and never advance the frame membership version,
// so a second spawn later in the same tick cannot be hidden by the first one's note.
// Tier lists keep ascending-id order; glass/runway sets, counts, the s3-mobile count and
// both physics lanes are updated by delta in ownerPublish/ownerUnpublish.

function newActivityOwner() {
  return {
    seeded: false,
    sectorId: undefined,
    listRef: null,
    records: new Map(),
    // The same records in the map's own order, walked by index. A departed record is unlisted at
    // once and leaves the array when the pass ends; one admitted mid-walk is reached later in it.
    order: [],
    unlisted: 0,
    owners: new Map(),
    // Ordered producer journal: every membership/life cause keyed by the actual
    // body reference plus its occupant life, drained in append order at the next
    // owner pass. Pin facts are not journaled here — rebuildPinFacts diffs them
    // centrally into the pass-local journal instead (no parallel pin journal).
    journal: [],
    // Set when a producer cause could not be keyed by body+id at append time
    // (see journalOwnerLife): the next drain treats the tick as uncovered.
    journalUncoveredPending: false,
    // Monotonic admission stamp retained for diagnostics; walk and
    // candidate order follow the record map (seeded in tier+id order), never
    // this seq, so evaluation order matches the pre-journal owner exactly.
    nextSeq: 0,
    // Plain bound bullets the owner never records: the store lane owns their
    // flight, so classifying them would only re-evaluate every moving row.
    // Single ownership path: a body is in records XOR shotOnly, never both.
    shotOnly: new Set(),
    facts: new ActivityFactLedger(),
    collisionPrev: new Set(), collisionNext: new Set(), forceParts: new Set(),
    touched: new Set(), candidates: [],
    lastMembership: null,
    sourceIndex: null,
    sourceEpoch: null,
    lastListLength: -1,
    lastTick: -1,
    quiet: { travel: 0, reach: 0, x: 0, z: 0, geometry: -1 },
    // Counter semantics (honest scope): evaluated = full classifications in the
    // incremental sweep; recordVisits = records examined by that sweep (full
    // walk roster-wide, clean journal passes candidate-only — seed not counted,
    // classifyVisits owns seed); totalVisits = traversal charged at the
    // measured sites only: pin-fact roster scans in rebuildPinFacts (aiShips/
    // entityList, projectiles, Gyre hulls), fact-set collection
    // (collectFacts) and fact comparison (ActivityFactLedger.markChanged) in owner
    // passes and seed, removeActive indexOf searches (charged at full list
    // length), the shotOnly sweep, the occupancy pre-retire, the producer settled-bit
    // examination, the discovery candidate scan, lane compaction, plus every
    // sweep visit recordVisits counts. A clean journal pass can therefore show
    // small recordVisits while totalVisits includes its roster pin scan.
    // Explicitly NOT measured here: tier-list insert/remove binary search and
    // splice shifts, candidate and seed sorts, the seed classifyWorld roster
    // walk (classifyVisits owns it), rebuildPinFacts' attachments walk and
    // damage-trace walk, setMatchesList/syncPinSet comparisons, and the
    // presentation/lean lanes. journalEntries = appended producer entries
    // after consecutive-duplicate collapse; fullReconciles = passes whose
    // discovery ran because a journal cause was uncovered, occupancy/roster
    // accounting mismatched, or a live shotOnly eviction needed rediscovery.
    stats: { evaluated: 0, settled: 0, spawns: 0, despawns: 0, journalEntries: 0, fullReconciles: 0, recordVisits: 0, quiet: 0, totalVisits: 0 },
  };
}

function ownerTierList(runtime, tier) {
  if (tier === SIM_TIER.S0_EXACT) return runtime.exactIds;
  if (tier === SIM_TIER.S1_NEAR) return runtime.nearIds;
  if (tier === SIM_TIER.S2_ABSTRACT) return runtime.abstractIds;
  return runtime.dormantIds;
}

function insertTierId(list, id) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < id) lo = mid + 1;
    else hi = mid;
  }
  if (list[lo] !== id) list.splice(lo, 0, id);
}

function removeTierId(list, id) {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid] < id) lo = mid + 1;
    else hi = mid;
  }
  if (list[lo] === id) list.splice(lo, 1);
}

// Lane membership indexes. One writer family owns all three views of a lane (the published
// array, its seed-compare mirror, and this Set): ownerLaneAdd/ownerLaneRemove during the
// incremental sweep, classifyWorld at seed, leanMaterializeLists on the presentation lane.
// Removals only mark the entity stale (per-lane occurrence counts); flushPendingLaneRemovals
// compacts lane+mirror once at pass end. Adds push immediately, so a remove-then-re-add of
// the same row in one publish lands at the lane end exactly as the old splice+push did, and
// the compaction drops only the stale earlier occurrence.
function staticLaneSet(runtime) {
  return runtime._physicsStaticSet || (runtime._physicsStaticSet = new Set());
}

function dynamicLaneSet(runtime) {
  return runtime._physicsDynamicSet || (runtime._physicsDynamicSet = new Set());
}

function staticPendingRemovals(runtime) {
  return runtime._pendingStaticRemovals || (runtime._pendingStaticRemovals = new Map());
}

function dynamicPendingRemovals(runtime) {
  return runtime._pendingDynamicRemovals || (runtime._pendingDynamicRemovals = new Map());
}

function ownerLaneRemove(runtime, entity, partition) {
  if (partition === 2) {
    const set = dynamicLaneSet(runtime);
    if (!set.has(entity)) return;
    set.delete(entity);
    const pending = dynamicPendingRemovals(runtime);
    pending.set(entity, (pending.get(entity) || 0) + 1);
    runtime.physicsDynamicsVersion++;
  } else if (partition === 1) {
    const set = staticLaneSet(runtime);
    if (!set.has(entity)) return;
    set.delete(entity);
    const pending = staticPendingRemovals(runtime);
    pending.set(entity, (pending.get(entity) || 0) + 1);
    runtime.physicsStaticVersion++;
    runtime._staticMembershipDirty = true;
  }
}

function ownerLaneAdd(runtime, entity, partition) {
  if (partition === 2) {
    const set = dynamicLaneSet(runtime);
    if (!set.has(entity)) {
      set.add(entity);
      runtime.physicsDynamics.push(entity);
      runtime._dynamicEntities.push(entity);
      runtime.physicsDynamicsVersion++;
    }
  } else if (partition === 1) {
    const set = staticLaneSet(runtime);
    if (!set.has(entity)) {
      set.add(entity);
      runtime.physicsStatics.push(entity);
      runtime._staticEntities.push(entity);
      runtime.physicsStaticVersion++;
      runtime._staticMembershipDirty = true;
    }
  }
}

function compactPendingLane(list, pending, stats) {
  if (stats) stats.totalVisits = (stats.totalVisits | 0) + list.length;
  let write = 0;
  for (let read = 0; read < list.length; read++) {
    const entity = list[read];
    const stale = pending.get(entity) || 0;
    if (stale > 0) {
      if (stale === 1) pending.delete(entity);
      else pending.set(entity, stale - 1);
      continue;
    }
    list[write++] = entity;
  }
  list.length = write;
}

/** Apply every removal requested during this pass, in one order-preserving sweep per lane. */
function flushPendingLaneRemovals(runtime) {
  const stats = runtime.owner?.stats;
  const dynamicPending = runtime._pendingDynamicRemovals;
  if (dynamicPending?.size) {
    // Compaction consumes its count map, so snapshot the mirror's counts first.
    const dynamicMirrorPending = new Map(dynamicPending);
    compactPendingLane(runtime.physicsDynamics, dynamicPending, stats);
    compactPendingLane(runtime._dynamicEntities, dynamicMirrorPending, stats);
    dynamicPending.clear();
  }
  const staticPending = runtime._pendingStaticRemovals;
  if (staticPending?.size) {
    const staticMirrorPending = new Map(staticPending);
    compactPendingLane(runtime.physicsStatics, staticPending, stats);
    compactPendingLane(runtime._staticEntities, staticMirrorPending, stats);
    staticPending.clear();
  }
}

/** Withdraw a record's published bucket membership (tier list, sets, counts, physics lane). */
function ownerUnpublish(runtime, rec) {
  if (rec.published !== true) return;
  rec.published = false;
  const id = rec.id;
  const counts = runtime.counts;
  removeTierId(ownerTierList(runtime, rec.simTier), id);
  countTier(counts, rec.simTier, -1);
  countPresentation(counts, rec.presentationTier, -1);
  if (rec.presentationTier === PRESENTATION_TIER.R0_GLASS) runtime.glassIds.delete(id);
  else if (rec.presentationTier === PRESENTATION_TIER.R1_RUNWAY) runtime.runwayIds.delete(id);
  if (rec.s3Mobile) runtime.s3MobileCount = Math.max(0, (runtime.s3MobileCount | 0) - 1);
  ownerLaneRemove(runtime, rec.entity, rec.partition);
}

/** Publish a freshly evaluated record's membership, touching only what moved. */
function ownerPublish(runtime, rec, entity, stamp, partition) {
  const simTier = stamp.simTier;
  const presentationTier = stamp.presentationTier;
  const s3Mobile = leanS3Mobile(entity, simTier);
  if (rec.published === true && rec.simTier === simTier && rec.presentationTier === presentationTier
    && rec.partition === partition && rec.s3Mobile === s3Mobile) return;
  ownerUnpublish(runtime, rec);
  const id = rec.id;
  const counts = runtime.counts;
  rec.simTier = simTier;
  rec.presentationTier = presentationTier;
  rec.partition = partition;
  rec.s3Mobile = s3Mobile;
  rec.published = true;
  insertTierId(ownerTierList(runtime, simTier), id);
  countTier(counts, simTier, 1);
  countPresentation(counts, presentationTier, 1);
  if (presentationTier === PRESENTATION_TIER.R0_GLASS) runtime.glassIds.add(id);
  else if (presentationTier === PRESENTATION_TIER.R1_RUNWAY) runtime.runwayIds.add(id);
  if (s3Mobile) runtime.s3MobileCount = (runtime.s3MobileCount | 0) + 1;
  ownerLaneAdd(runtime, entity, partition);
}

/** Forget a record: bucket out, maps out, and (unless the id already has a new occupant) its prune-sweep entries. */
function removeActive(list, entity, stats) {
  // indexOf scans until found (roster-sized worst case): charge the full list
  // length so mass retirement cannot hide this search from totalVisits.
  if (stats) stats.totalVisits = (stats.totalVisits | 0) + list.length;
  const index = list.indexOf(entity);
  if (index >= 0) list.splice(index, 1);
}

function listOwnerRecord(owner, rec) {
  owner.records.set(rec.entity, rec);
  rec.listed = true;
  owner.order.push(rec);
}

function unlistOwnerRecord(owner, entity) {
  const held = owner.records.get(entity);
  if (held === undefined) return;
  held.listed = false;
  owner.unlisted++;
  owner.records.delete(entity);
}

function compactOwnerOrder(owner) {
  if (owner.unlisted === 0) return;
  const order = owner.order;
  let write = 0;
  for (let i = 0; i < order.length; i++) if (order[i].listed) order[write++] = order[i];
  order.length = write;
  owner.unlisted = 0;
}

function ownerRetire(runtime, owner, rec, idReused) {
  if (rec._aiTick === owner.lastTick) removeActive(runtime.activeAiEntities, rec.entity, owner.stats);
  if (rec._trafficTick === owner.lastTick) removeActive(runtime.activeTrafficEntities, rec.entity, owner.stats);
  const occupant = owner.owners.get(rec.id);
  const reused = idReused === true || (occupant !== undefined && occupant !== rec);
  ownerUnpublish(runtime, rec);
  unlistOwnerRecord(owner, rec.entity);
  if (owner.owners.get(rec.id) === rec) owner.owners.delete(rec.id);
  if (!reused) {
    runtime.activityRecordsById.delete(rec.id);
    runtime.reasonsById.delete(rec.id);
  }
  owner.stats.despawns++;
}

function ownerEnsureRec(runtime, owner, entity) {
  let rec = owner.records.get(entity);
  if (rec) {
    // Validate the admitted life against the body's CURRENT generation:
    // strict equality, so a null (genuinely tokenless) life matches only a
    // null life — never a tokenized one, and vice versa. A restamped body
    // (same object, new occupant life) replaces its stale record instead of
    // inheriting the previous life's classification.
    if (rec.life === occupantLifeOf(entity) && rec.id === entity.id) {
      owner.shotOnly.delete(entity); // becoming/staying ordinary: XOR ownership
      return rec;
    }
    ownerRetire(runtime, owner, rec, rec.id !== entity.id);
    rec = null;
  }
  const prior = owner.owners.get(entity.id);
  if (prior && prior.entity !== entity) ownerRetire(runtime, owner, prior, true);
  // A newly admitted record establishes the body's activity state fresh: a
  // previous life's stamp (grace, lastExactT, wake deadline, prior tier) is
  // discarded here and in stampActivityBody, never carried across lives. The
  // only carry-forward is row-justified: none — every stamp field derives
  // from the new life's first evaluation.
  discardStaleActivityStamp(entity);
  owner.shotOnly.delete(entity);
  rec = {
    entity, id: entity.id, life: occupantLifeOf(entity), seq: owner.nextSeq++, type: entity.type, stamp: null, data: entity.data || null,
    bodyRef: entity.physicsBody, published: false, simTier: null, presentationTier: null,
    partition: 0, s3Mobile: false, settled: false, bands: 0, t: 0,
    untilT: Infinity, wakeAtT: Infinity, visual: 0, radius: 0, localBits: 0,
    seen: null, listed: false,
    wall: null, quietUntil: -1, quietReach: -1,
    forcePartition: false, _aiTick: -999999, _trafficTick: -999999,
  };
  listOwnerRecord(owner, rec);
  owner.owners.set(entity.id, rec);
  owner.stats.spawns++;
  return rec;
}

// A catch-up move during the evaluation invalidates the geometry just read.
function armSettle(pass, rec, entity, stamp, imminent, scheduledWakeDue) {
  rec.settled = false;
  if (!stamp || !stamp.pins || entity.isPlayer === true || entity.id === pass.playerId) return;
  if (imminent === true || scheduledWakeDue === true) return;
  if (!(stamp.graceUntilT < 0)) return;
  const { dx, dz, visual } = pass;
  if (finite(entity.pos?.x) - pass.origin.x !== dx || finite(entity.pos?.z) - pass.origin.z !== dz) return;
  const facts = pass.facts;
  let untilT = Infinity;
  if (facts) {
    const by = facts.damagedByPlayerUntil && facts.damagedByPlayerUntil.get(entity.id);
    if (Number.isFinite(by) && by < untilT) untilT = by;
    const pl = facts.damagedPlayerUntil && facts.damagedPlayerUntil.get(entity.id);
    if (Number.isFinite(pl) && pl < untilT) untilT = pl;
  }
  rec.bands = pass.bands;
  rec.t = pass.simTime;
  rec.untilT = untilT;
  rec.wakeAtT = stamp.nextEventAtT;
  rec.visual = visual;
  rec.radius = entity.radius;
  rec.localBits = pass.localBits;
  rec.seen = pass.epoch;
  marginRetainStats.armed++;
  rec.settled = true;
}

/**
 * Shared retained-stamp inputs both lanes re-read at every required boundary (each caller has
 * already compared the unversioned local bits): the unversioned due fields (live data, stamp and
 * durable record), envelope sizes, and the spatial bands. True when any shared
 * input moved since the stamp was armed, so the class may have moved.
 * A player rebase or a span of skipped epochs since the previous check
 * invalidates outright; otherwise the exact band bits and the collision
 * lookahead decide.
 */
function settleSharedInvalidated(pass, rec, entity, simTime, wake) {
  if (!rec.settled) return true;
  const stamp = entity.activity;
  if (!stamp || stamp !== rec.stamp) return true;
  if (entity.type !== rec.type) return true;
  if (entity.isPlayer === true || entity.id === pass.playerId) return true;
  if (!(stamp.graceUntilT < 0)) return true;
  if (stamp.nextEventAtT !== rec.wakeAtT || simTime < rec.t) return true;
  // Skipped epochs and rebases are judged between consecutive checks of this
  // stamp, never since arming: a body that stays settled stays cheap.
  const epoch = pass.epoch;
  const seen = rec.seen;
  if (seen !== epoch) {
    rec.seen = epoch;
    if (simTime - seen.t > SETTLED_EPOCH_GAP_S) return true;
    const opx = epoch.x - seen.x;
    const opz = epoch.z - seen.z;
    if (opx * opx + opz * opz > BAND_REBASE_WU * BAND_REBASE_WU) return true;
  }
  if (Number.isFinite(wake) && wake !== rec.wakeAtT) return true;
  // Sweep threat: the threat corridor names this body now.
  if (pass.hasProjThreat && pass.facts.projectileThreat.has(entity.id)) return true;
  if (entityPresenceRadius(entity) !== rec.visual) return true;
  if (entity.radius !== rec.radius) return true;
  measureBody(pass, entity, rec.visual);
  return activityBands(pass) !== rec.bands || imminentCollisionFor(pass, entity);
}

/**
 * The owner sweep's one per-record check. First the due sim-time deadlines (scheduled
 * wakes on the stamp, durable record and live data/AI fields, plus spent damage-pin
 * expiries), due by the clock alone with no band test. Then, when `checkShared`, the
 * owner's authority read (the physics-body identity the partition follows) and the
 * shared retained-stamp inputs. The deadline reads happen once and their results
 * (data, AI record, durable wake) feed the shared check, which skips repeating them.
 * The simulation rebuilds active traffic membership even for retained stamps, so
 * traffic role alone never invalidates here.
 */
function ownerRecDirty(runtime, pass, rec, entity, simTime, checkShared) {
  const stamp = entity.activity;
  if (stamp && isDue(stamp.nextEventAtT, simTime)) return true;
  if (isDue(rec.wakeAtT, simTime) || simTime > rec.untilT) return true;
  const data = entity.data || EMPTY_FACT_BAG;
  if (isDue(data.nextEventAtT, simTime)) return true;
  const ai = ownerAiRecord(entity);
  if (ai !== null) {
    if (isDue(ai.nextEventAtT, simTime)) return true;
    const aiActivity = ai.activity && typeof ai.activity === 'object' ? ai.activity : null;
    if (aiActivity && isDue(aiActivity.nextEventAtT, simTime)) return true;
  }
  const recId = data.worldRecordId;
  const worldWake = recId && pass.recordBag ? pass.recordBag[recId]?.nextEventAtT : null;
  if (isDue(worldWake, simTime)) return true;
  // Local pin bits (escort/follow, tether, mission, itinerary, combat flags)
  // are not in the centrally diffed fact maps. A settled record whose bits
  // moved is dirty even when the shared retained-stamp recheck is gated off,
  // so a same-tick pin acquisition cannot hide behind unchanged pass inputs.
  if (rec.settled && bodyLocalBits(entity, data, runtime, ai, pass.currentSectorId) !== rec.localBits) return true;
  if (!checkShared) return false;
  if (entity.physicsBody !== rec.bodyRef) return true;
  return settleSharedInvalidated(pass, rec, entity, simTime, recId ? worldWake : recId);
}

/**
 * Presentation-mirror invalidation: shared inputs only. Craft carrying an AI
 * record and traffic rows publish fresh motion every mirror pass, so they
 * never retain a stamp; physics-body identity is not the mirror's to judge.
 */
function presentationBodyInvalidated(runtime, pass, rec, entity, simTime) {
  const data = entity.data || EMPTY_FACT_BAG;
  if (data.trafficRole) return true;
  if (ownerAiRecord(entity) !== null) return true;
  if (isDue(data.nextEventAtT, simTime)
    || isDue(rec.wakeAtT, simTime) || simTime > rec.untilT) return true;
  if (rec.settled && bodyLocalBits(entity, data, runtime, null, pass.currentSectorId) !== rec.localBits) return true;
  const wake = data.worldRecordId && pass.recordBag?.[data.worldRecordId]?.nextEventAtT;
  return settleSharedInvalidated(pass, rec, entity, simTime, wake);
}

/** SF_CLASSIFY_VERIFY: re-run the full evaluation (no writes) for a settled body and compare. */
function verifyOwnerSettled(runtime, pass, entity, stamp) {
  const vctx = runtime._verifyCtx || (runtime._verifyCtx = {
    pinScratch: [],
    classifiedOut: { pins: null, simTier: null, presentationTier: null, pinnedExact: false },
  });
  vctx.playerId = pass.playerId;
  vctx.simTime = pass.simTime;
  vctx.origin = pass.origin;
  vctx.physicsReachWu = pass.reach;
  vctx.currentTargetId = pass.facts.targetId;
  vctx.pinsNormalized = false;
  const data = entity.data || EMPTY_FACT_BAG;
  const isCraft = entity.type === 'ship' || entity.type === 'drone';
  fillClassifyContext(runtime, pass, vctx, entity, data, entity.type, isCraft, isCraft ? ownerAiRecord(entity) : null);
  if (pass.scheduledWakeDue) verifyFail(entity, 'scheduledWakeDue', false, true);
  const c = classifyActivity(entity, vctx);
  if (c.simTier !== stamp.simTier) verifyFail(entity, 'simTier', stamp.simTier, c.simTier);
  if (c.presentationTier !== stamp.presentationTier) {
    verifyFail(entity, 'presentationTier', stamp.presentationTier, c.presentationTier);
  }
  if (c.pinnedExact !== stamp.pinnedExact) verifyFail(entity, 'pinnedExact', stamp.pinnedExact, c.pinnedExact);
  const a = stamp.pins;
  const b = c.pins;
  let same = a.length === b.length;
  for (let i = 0; same && i < a.length; i++) same = a[i] === b[i];
  if (!same) verifyFail(entity, 'pins', a, Array.from(b));
}

/**
 * A settled wall of the room cannot move, think or fall due, so only the pilot can change its
 * class. After a check, note how far he must travel before a band edge or his collision lookahead
 * can reach it, and leave it alone until he has. The journal still wakes it by id, and a camera
 * change wakes every wall at once.
 */
const QUIET_MIN_WU = 1, QUIET_WAKE_ALL_WU = 1e6;
function advanceQuietWalls(owner, pass, inputs) {
  const quiet = owner.quiet;
  if (quiet.geometry !== inputs.geometry) {
    quiet.geometry = inputs.geometry;
    quiet.travel += QUIET_WAKE_ALL_WU;
  }
  quiet.travel += Math.hypot(pass.origin.x - quiet.x, pass.origin.z - quiet.z);
  quiet.x = pass.origin.x;
  quiet.z = pass.origin.z;
  quiet.reach = quiet.travel + Math.hypot(pass.playerVx, pass.playerVz) * COLLISION_LOOKAHEAD_S;
}

/** Reads the offset the shared check just measured. */
function quietWall(owner, pass, rec) {
  const x = Math.abs(pass.dx), z = Math.abs(pass.dz), visual = pass.visual;
  const d = Math.sqrt(pass.d2);
  const { glass, submit } = pass;
  const travel = owner.quiet.travel - QUIET_MIN_WU;
  rec.quietUntil = travel + Math.min(
    Math.abs(Math.max(x - glass.halfX - visual, z - glass.halfZ - visual)),
    Math.abs(Math.max(x - submit.halfX - visual, z - submit.halfZ - visual)),
    Math.abs(d - pass.prefetchR - visual),
    Math.abs(d - Math.sqrt(pass.enter2)),
    Math.abs(d - Math.sqrt(pass.exit2)),
  );
  rec.quietReach = travel + d - Math.max(0, finite(rec.radius)) - pass.playerRadius;
}

function wallIsQuiet(owner, rec) {
  const quiet = owner.quiet;
  return rec.quietUntil > quiet.travel && rec.quietReach > quiet.reach
    && rec.entity.alive !== false && rec.entity.physicsBody === rec.bodyRef;
}

function ownerSyncActive(state, runtime, rec, entity, scheduledWakeDue, tick) {
  const data = entity.data || EMPTY_FACT_BAG;
  const ai = ownerAiRecord(entity);
  if (!ai && !data.trafficRole && rec._aiTick !== tick && rec._trafficTick !== tick) return;
  const wake = ownerViewNeedsWakeWithEdge(entity, state, scheduledWakeDue);
  if (ai && wake) {
    if (rec._aiTick !== tick) { runtime.activeAiEntities.push(entity); rec._aiTick = tick; }
  } else if (rec._aiTick === tick) {
    removeActive(runtime.activeAiEntities, entity, runtime.owner?.stats);
    rec._aiTick = -1;
  }
  if (data.trafficRole && wake) {
    if (rec._trafficTick !== tick) { runtime.activeTrafficEntities.push(entity); rec._trafficTick = tick; }
  } else if (rec._trafficTick === tick) {
    removeActive(runtime.activeTrafficEntities, entity, runtime.owner?.stats);
    rec._trafficTick = -1;
  }
}

// Same-tick changes are published once per output list when the change
// actually happens. Earlier changes stay visible to consumers later in the step.
function ownerEvaluate(state, runtime, owner, pass, ctx, rec, entity, canWriteWorld) {
  const data = entity.data || EMPTY_FACT_BAG;
  const entityType = entity.type;
  const isCraft = entityType === 'ship' || entityType === 'drone';
  const ai = isCraft ? ownerAiRecord(entity) : null;
  runtime.classifyVisits++;
  owner.stats.evaluated++;
  const stamp = stampActivityBody(state, runtime, pass, ctx, entity, data, entityType, isCraft, ai, canWriteWorld);
  const scheduledWakeDue = pass.scheduledWakeDue === true;
  const imminent = ctx.imminentCollision === true;
  let partition = entity._physicsPartition;
  const forcePart = rec.forcePartition === true || rec.bodyRef !== entity.physicsBody
    || rec.type !== entityType || (partition !== 0 && partition !== 1 && partition !== 2);
  if (forcePart) partition = refreshPhysicsPartition(entity);
  rec.forcePartition = false;
  ownerPublish(runtime, rec, entity, stamp, partition);
  rec.stamp = stamp;
  rec.life = occupantLifeOf(entity);
  rec.type = entityType;
  rec.data = entity.data || null;
  rec.bodyRef = entity.physicsBody;
  rec.wall = null;
  rec.quietUntil = -1;
  armSettle(pass, rec, entity, stamp, imminent, scheduledWakeDue);
  return scheduledWakeDue;
}

function runActivityOwnerPass(state, runtime, owner, boundary) {
  const tick = state.tick | 0;
  const list = state.entityList || [];
  const player = state.playerId != null && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const origin = player && player.pos ? player.pos : { x: 0, z: 0 };
  const simTime = Number.isFinite(state.simTime) ? state.simTime : tick / 60;
  runtime.pinFacts._ownerStats = owner.stats;
  const inputs = readClassifyInputs(state, runtime, player, simTime);
  const collisionIds = authoritativeCollisionIds(state);
  const pass = fillClassifyPass(state, runtime, player, origin, simTime, inputs, collisionIds);
  if (boundary) {
    beginActivityOutputs(runtime);
    runtime.classifyVisits = 0;
  }
  advanceQuietWalls(owner, pass, inputs);
  const ctx = prepareClassifyContext(runtime, player, simTime, origin, inputs.reach, inputs.facts);
  const canWriteWorld = !PRESENTATION_MIRRORS.has(state.entities);

  // One journal for this pass, deduped by id: changed pin facts, collision-
  // authority diffs, requests, withdrawals and spawn/type entries. The settle
  // sweep consults it first, then the clock deadlines, then the shared inputs.
  const journal = runtime._ownerJournal || (runtime._ownerJournal = new Map());
  journal.clear();
  const journalAdd = (id) => {
    if (id == null || journal.has(id)) return;
    journal.set(id, 1);
    const named = owner.owners.get(id);
    if (named) named.quietUntil = -1;
  };
  const journalSink = { add: journalAdd };

  // Pin facts naming bodies: only ids whose fact entry moved need a fresh evaluation.
  collectFacts(runtime, inputs.facts, pass.playerId, owner.facts, owner.stats);
  owner.stats.totalVisits = (owner.stats.totalVisits | 0) + owner.facts.entries + owner.facts.priorEntries;
  owner.facts.markChanged(journalSink);
  if (collisionIds) {
    const curCollision = owner.collisionNext;
    curCollision.clear();
    if (typeof collisionIds.forEach === 'function') {
      collisionIds.forEach((id) => { if (id != null) curCollision.add(id); });
    } else if (Array.isArray(collisionIds)) {
      for (let i = 0; i < collisionIds.length; i++) if (collisionIds[i] != null) curCollision.add(collisionIds[i]);
    }
    for (const id of curCollision) if (!owner.collisionPrev.has(id)) journalAdd(id);
    for (const id of owner.collisionPrev) if (!curCollision.has(id)) journalAdd(id);
    owner.collisionNext = owner.collisionPrev;
    owner.collisionPrev = curCollision;
  } else if (owner.collisionPrev.size > 0) {
    for (const id of owner.collisionPrev) journalAdd(id);
    owner.collisionPrev.clear();
  }

  const forcePartIds = owner.forceParts;
  forcePartIds.clear();
  // ID-only candidates must not resurrect an id the drain rejects: a vacant
  // id can only candidate the absent record for sweep retirement, bypassing
  // the journal's body+life validation. Departed records retire through
  // their death/retire entries (or the boundary sweep); reclassify and
  // forced-partition candidates re-evaluate a live occupant. Owners
  // without an entity index cannot contradict occupancy and keep every id.
  const idHasOccupant = (id) => !(state.entities && typeof state.entities.get === 'function')
    || state.entities.get(id) != null;
  if (runtime.forcePartitionIds?.size) {
    for (const id of runtime.forcePartitionIds) if (idHasOccupant(id)) { forcePartIds.add(id); journalAdd(id); }
    runtime.forcePartitionIds.clear();
  }
  if (runtime.requestedReclassifyIds.size) {
    const requestedPass = runtime._reclassifyPassIds || (runtime._reclassifyPassIds = new Set());
    requestedPass.clear();
    for (const id of runtime.requestedReclassifyIds) {
      requestedPass.add(id);
      if (idHasOccupant(id)) journalAdd(id);
    }
    runtime.requestedReclassifyIds.clear();
  }
  if (runtime.physicsInterestWithdrawals?.size) {
    for (const entity of runtime.physicsInterestWithdrawals) if (entity) journalAdd(entity.id);
  }

  // Ordered producer journal, drained in append order. Death/retire entries retire
  // the matching life's record before any later entry for the same id is admitted,
  // so a same-ID replacement never inherits the previous life's buckets. Entries
  // whose life no longer matches the record are stale (already replaced) and drop.
  // An entry that cannot be placed — no body, or its body is no longer the occupant
  // and nothing explains the current occupant — marks the tick uncovered and the
  // discovery below runs the full reconciliation instead of trusting the journal.
  const entities = typeof state.entities?.get === 'function' ? state.entities : null;
  let journalUncovered = owner.journalUncoveredPending === true;
  owner.journalUncoveredPending = false;
  const pendingJournal = owner.journal;
  owner.journal = [];
  // Every id any entry touched. After the drain, each touched id's CURRENT
  // occupant must be accounted for (valid record under its current life, or
  // the shotOnly lane); otherwise the tick is uncovered and discovery below
  // runs the full candidate list. Resolving after the drain — not per exit —
  // covers retirement and stale-life exits too, while a later entry that
  // explains the occupant (the normal death-then-spawn order) still counts.
  const touchedIds = owner.touched;
  touchedIds.clear();
  for (const entry of pendingJournal) {
    const { body, id, life, cause } = entry;
    if (!body || id == null) { journalUncovered = true; continue; }
    touchedIds.add(id);
    if (body.id != null && body.id !== id) touchedIds.add(body.id);
    const byId = owner.owners.get(id);
    let rec = owner.records.get(body) || (byId && byId.entity === body ? byId : null);
    const occupant = entities ? entities.get(id) : body;
    // Current-life validation (strict: null life equals only null life). A
    // queued cause names the life at append time; the admitted record and the
    // body itself are revalidated against the body's current generation, so
    // a restamped body is never retired/admitted under its previous life.
    const currentLife = occupantLifeOf(body);
    const namesCurrentLife = life === currentLife;
    if (cause === 'death' || cause === 'retire') {
      if (rec && namesCurrentLife && rec.life === currentLife) {
        if (body.alive !== false && occupant === body) {
          journalAdd(id); // revived (or never died) same life before this pass: re-evaluate, do not retire
        } else {
          ownerRetire(runtime, owner, rec, occupant !== undefined && occupant !== body);
          rec = null;
        }
      } else if (rec && rec.life !== currentLife) {
        // Stale admitted record for a restamped body: replace it now. The
        // queued cause names a previous life and must not retire the current
        // one; the current life re-admits below when it is the live occupant.
        ownerRetire(runtime, owner, rec, occupant !== undefined && occupant !== body);
        rec = null;
        if (occupant === body && body.alive !== false) {
          if (isPlainBoundBullet(body)) owner.shotOnly.add(body);
          else { rec = ownerEnsureRec(runtime, owner, body); journalAdd(id); }
        }
      }
      continue;
    }
    // spawn | type | reclassify. Plain bound bullets take the single shotOnly
    // ownership path: never a record, and any stray record for the body (or
    // for a previous life under this id) retires first — but ONLY after the
    // entry is validated against the body's current life and occupancy. A
    // stale bullet note (queued under a previous life, or for a body another
    // occupant has since replaced) must never retire the successor's record,
    // including a different occupant's byId record; the touched-id resolution
    // below decides coverage for the current occupant instead.
    if (isPlainBoundBullet(body)) {
      // Strict current occupancy before ANY bullet ownership mutation: a
      // vacant id (occupant undefined) or a successor occupant gives this
      // note no authority to retire rec/byId or take shotOnly ownership.
      if (body.id !== id || occupant !== body) continue;
      if (!namesCurrentLife) continue;
      if (rec) ownerRetire(runtime, owner, rec, false);
      if (byId && byId.entity !== body) { ownerRetire(runtime, owner, byId, true); journalAdd(id); }
      if (body.alive !== false) owner.shotOnly.add(body);
      continue;
    }
    if (body.alive === false) {
      if (rec && namesCurrentLife && rec.life === currentLife) {
        ownerRetire(runtime, owner, rec, occupant !== undefined && occupant !== body);
      }
      continue;
    }
    if (body.id !== id || occupant !== body) continue; // strict current occupancy (vacant id included): no byId retirement or admission without it; touched resolution below decides coverage
    if (!namesCurrentLife) continue; // queued under a previous life of this body; touched resolution flags the current life uncovered
    if (byId && byId.entity !== body) ownerRetire(runtime, owner, byId, true);
    ownerEnsureRec(runtime, owner, body); // replaces a stale-life record itself
    journalAdd(id);
  }
  for (const id of touchedIds) {
    const occ = entities ? entities.get(id) : null;
    if (!occ || occ.alive === false) continue; // vacant, or a corpse whose retirement is the accounting
    const occRec = owner.records.get(occ);
    if (occRec && occRec.id === id && occRec.life === occupantLifeOf(occ)) continue;
    if (isPlainBoundBullet(occ) && owner.shotOnly.has(occ)) continue;
    journalUncovered = true;
  }

  // Core sends every admission and retirement above. Its regular list operations preserve
  // laneEpoch, while repairing the index after a foreign write changes it. A rebuilt
  // roster needs discovery even when a departing body and a new one kept the same count.
  const membershipNow = entityIndexVersion(state);
  const membershipChanged = membershipNow !== owner.lastMembership || list.length !== owner.lastListLength;
  const index = state.entityIndex;
  let shotEvictedLiveOccupant = false;
  if (owner.shotOnly.size) {
    owner.stats.totalVisits = (owner.stats.totalVisits | 0) + owner.shotOnly.size;
    for (const shot of owner.shotOnly) {
      // Eligibility is rechecked every pass: a shotOnly body that is dead, no
      // longer the occupant, or no longer a plain bound bullet leaves the
      // lane here. A live current occupant that stopped being a plain bound
      // bullet needs an ordinary record THIS pass, so its eviction forces
      // discovery below (shotEvictedLiveOccupant) instead of stranding it
      // recordless until a boundary; dead/replaced evictions carry no such
      // need — their journal/occupancy accounting owns them.
      if (!shot || shot.alive === false || !entities || entities.get(shot.id) !== shot
        || !isPlainBoundBullet(shot)) {
        if (shot && shot.alive !== false && entities && entities.get(shot.id) === shot
          && !isPlainBoundBullet(shot)) shotEvictedLiveOccupant = true;
        owner.shotOnly.delete(shot);
      }
    }
  }
  // Occupancy pre-retire (boundary, membership change, or uncovered passes —
  // the passes that already walk or discover roster-wide, never clean
  // candidate-only passes): an equal-size foreign replacement balances
  // records+shotOnly against the roster, so roster accounting alone would
  // defer its discovery by a full boundary while the sweep retires the old
  // record. Retire records whose entity is no longer the occupant NOW, in
  // this same pass, so the accounting below sees the gap and discovery
  // accounts the current occupant in this pass — never another boundary.
  let occupancyMismatch = false;
  if (entities && (boundary || membershipChanged || journalUncovered)) {
    owner.stats.totalVisits = (owner.stats.totalVisits | 0) + owner.records.size;
    const order = owner.order;
    for (let i = 0, n = order.length; i < n; i++) {
      const rec = order[i];
      if (!rec.listed) continue;
      if (entities.get(rec.id) !== rec.entity) {
        ownerRetire(runtime, owner, rec, entities.get(rec.id) !== undefined);
        occupancyMismatch = true;
      }
    }
  }
  const covered = membershipChanged && canWriteWorld && owner.records.size + owner.shotOnly.size === list.length
    && index && index === owner.sourceIndex && index.laneEpoch === owner.sourceEpoch
    && entityIndexFresh(state);
  // Boundary roster accounting: a foreign replacement/removal that moved no
  // version and journaled nothing breaks records+shotOnly == roster in this
  // pass (the occupancy pre-retire above already dropped stale records), so
  // discovery runs this pass and accounts the current occupant.
  const rosterMismatch = owner.records.size + owner.shotOnly.size !== list.length;
  const forceDiscovery = journalUncovered || occupancyMismatch || shotEvictedLiveOccupant || (boundary && rosterMismatch);
  if ((membershipChanged && !covered) || forceDiscovery || (boundary && membershipNow == null)) {
    if (forceDiscovery) owner.stats.fullReconciles++;
    // A bolt-only classifiable version never proves the tick is covered when the
    // producer journal could not place every cause: only the journal's own
    // accounting (or a clean classifiable match with no uncovered entry) may
    // narrow discovery to the projectiles lane.
    const candidates = !forceDiscovery && membershipNow !== owner.lastMembership
      && skipUnstampedRescan(entityIndexClassifiableVersion(state), runtime.classifiedClassifiableMembership)
      ? changedProjectiles(state, list) : list;
    owner.stats.totalVisits = (owner.stats.totalVisits | 0) + candidates.length;
    const profile = unstampedScanProfile;
    const start = profile ? nowNs() : 0;
    const before = journal.size;
    for (let i = 0; i < candidates.length; i++) {
      const entity = candidates[i];
      if (!entity || entity.alive === false || entity.id == null) continue;
      if (entities && entities.get(entity.id) !== entity) continue;
      // Single ownership path: plain bound bullets never take a record, and
      // a stray record for one retires instead of coexisting with shotOnly.
      if (isPlainBoundBullet(entity)) {
        const stray = owner.records.get(entity);
        if (stray) ownerRetire(runtime, owner, stray, false);
        owner.shotOnly.add(entity);
        continue;
      }
      const existing = owner.records.get(entity);
      if (existing) {
        if (existing.life === occupantLifeOf(entity) && existing.id === entity.id) {
          owner.shotOnly.delete(entity); // ordinary record owns the body (XOR)
          continue;
        }
        ownerRetire(runtime, owner, existing, false); // stale-life record: replaced by the ensure below
      }
      ownerEnsureRec(runtime, owner, entity);
      journalAdd(entity.id);
    }
    if (profile) {
      profile.scans++;
      profile.visits += candidates.length;
      profile.candidates += journal.size - before;
      getSimStepProfiler().record('activity.unstampedMembershipScan', nowNs() - start);
    }
  }
  owner.lastMembership = membershipNow;
  owner.sourceIndex = index;
  owner.sourceEpoch = index?.laneEpoch;
  owner.lastListLength = list.length;

  // Liveness + settle sweep. Boundary and non-clean passes walk every record
  // (due clocks, local pin bits and retained stamps are re-read roster-wide).
  // A clean journal-driven same-tick pass — no tick boundary, unchanged pass
  // inputs, journal fully placed — visits only its candidates (pass journal
  // ∪ forced partitions, in record-map order, plus every record the
  // producer examination below finds HEAD-dirty). The examination candidates
  // exactly the records the former full walk would have evaluated on this
  // pass (due clocks and moved local bits), so deferral changes no outcome;
  // anything else lands at the next boundary, as the former shared-check
  // gate already deferred it within a tick. recordVisits counts every
  // record either sweep path examines.
  const producerPass = pendingJournal.length > 0;
  const sharedCheck = boundary || inputs.changed || journalUncovered;
  const visitRecord = (rec, evaluateReplacement) => {
    const entity = rec.entity;
    if (!entity || entity.alive === false || entity.id !== rec.id
      || (entities && entities.get(rec.id) !== entity)) {
      ownerRetire(runtime, owner, rec, false);
      return;
    }
    if (rec.life !== occupantLifeOf(entity)) {
      // Restamped body: replace the stale admitted record with the current
      // life instead of evaluating (or retaining) the previous life's stamp.
      ownerRetire(runtime, owner, rec, false);
      if (isPlainBoundBullet(entity)) { owner.shotOnly.add(entity); return; }
      const fresh = ownerEnsureRec(runtime, owner, entity);
      journalAdd(entity.id);
      if (evaluateReplacement) {
        const scheduledWakeDue = ownerEvaluate(state, runtime, owner, pass, ctx, fresh, entity, canWriteWorld);
        ownerSyncActive(state, runtime, fresh, entity, scheduledWakeDue, tick);
      }
      return; // walk mode: the appended record is reached later in this iteration
    }
    if (isPlainBoundBullet(entity)) {
      // Same-life ordinary-to-bound transition (the body was bound after
      // admission, with no life change): the shotOnly lane owns plain
      // bullets exclusively — seed, discovery and the journal drain all
      // retire the ordinary record when taking shotOnly — so retire this
      // record instead of evaluating/publishing it alongside shotOnly.
      ownerRetire(runtime, owner, rec, false);
      owner.shotOnly.add(entity);
      return;
    }
    const force = (forcePartIds.size > 0 && forcePartIds.has(rec.id))
      || (!boundary && rec.bodyRef !== entity.physicsBody);
    const dirty = force || journal.has(rec.id)
      || ownerRecDirty(runtime, pass, rec, entity, simTime, evaluateReplacement ? true : sharedCheck);
    if (dirty) {
      if (force) rec.forcePartition = true;
      const scheduledWakeDue = ownerEvaluate(state, runtime, owner, pass, ctx, rec, entity, canWriteWorld);
      ownerSyncActive(state, runtime, rec, entity, scheduledWakeDue, tick);
    } else {
      owner.stats.settled++;
      if (boundary) {
        marginRetainStats.retained++;
        if (CLASSIFY_VERIFY) {
          verifyOwnerSettled(runtime, pass, entity, entity.activity);
          marginRetainStats.verified++;
        }
        const stamp = entity.activity;
        if (stamp) {
          stamp.lastObservedT = simTime;
          if (isExactTier(stamp.simTier)) stamp.lastExactT = simTime;
        }
        rec.wall ??= entity.physicsBody?.dynamic === false && isFixedRoomWall(entity);
        if (rec.wall && rec.settled) quietWall(owner, pass, rec);
        else ownerSyncActive(state, runtime, rec, entity, false, tick);
      }
    }
  };
  const cleanJournalPass = !boundary && !inputs.changed && !journalUncovered && producerPass;
  if (cleanJournalPass) {
    // Producer examination that keeps deferral outcome-identical to the
    // former full walk: on a clean pass the pre-journal sweep still examined
    // every record and evaluated the HEAD-dirty subset (due clocks on any
    // record, moved local bits on settled records — ownerRecDirty with the
    // shared recheck gated off is exactly that predicate). Candidate every
    // such record here, so a due wake or an unjournaled local pin write
    // (e.g. an AI escort/follow assignment with no journal entry and no
    // central fact diff) lands this tick exactly as the full walk landed it.
    // Charged honestly to totalVisits; the sweep below still visits only
    // candidates (recordVisits).
    owner.stats.totalVisits = (owner.stats.totalVisits | 0) + owner.records.size;
    for (let i = 0; i < owner.order.length; i++) {
      const rec = owner.order[i];
      if (!rec.listed || wallIsQuiet(owner, rec)) continue;
      const entity = rec.entity;
      if (!entity || entity.alive === false || entity.id !== rec.id) continue;
      if (entities && entities.get(rec.id) !== entity) continue;
      if (ownerRecDirty(runtime, pass, rec, entity, simTime, false)) journalAdd(rec.id);
    }
  }
  if (cleanJournalPass) {
    // Candidates visit in record-map order — the same relative order the
    // full walk (and the pre-journal owner) evaluates them in. Sorting by
    // admission seq would reorder evaluations and move replays.
    const candidates = owner.candidates;
    candidates.length = 0;
    for (let i = 0; i < owner.order.length; i++) {
      const rec = owner.order[i];
      if (rec.listed && (journal.has(rec.id) || forcePartIds.has(rec.id)) && owner.owners.get(rec.id) === rec) candidates.push(rec);
    }
    for (let i = 0; i < candidates.length; i++) {
      const rec = candidates[i];
      if (owner.owners.get(rec.id) !== rec) continue;
      owner.stats.recordVisits++;
      owner.stats.totalVisits = (owner.stats.totalVisits | 0) + 1;
      visitRecord(rec, true);
    }
    candidates.length = 0;
  } else {
    for (let i = 0; i < owner.order.length; i++) {
      const rec = owner.order[i];
      if (!rec.listed) continue;
      if (wallIsQuiet(owner, rec)) {
        owner.stats.quiet++;
        if (CLASSIFY_VERIFY && boundary) verifyOwnerSettled(runtime, pass, rec.entity, rec.entity.activity);
        continue;
      }
      owner.stats.recordVisits++;
      owner.stats.totalVisits = (owner.stats.totalVisits | 0) + 1;
      visitRecord(rec, false);
    }
  }
  compactOwnerOrder(owner);

  // Every lane removal requested during this sweep lands now, before any post-pass reader
  // (counts, published scalars, physics layers) samples the lanes.
  flushPendingLaneRemovals(runtime);
  runtime.physicsInterestWithdrawals?.clear();
  runtime.counts.physics = runtime.physicsStatics.length + runtime.physicsDynamics.length;
  owner.lastTick = tick;
  runtime.classifyMode = 'incremental';
}

// Seed records in publication (tier, then ascending id) order, exactly as
// the pre-journal owner built them: the sweep walks the record map, so its
// order decides active-list append order and downstream system iteration
// order. Replays are order-sensitive, so seeding must not reorder it.
function seedActivityOwner(state, runtime, owner) {
  owner.records.clear();
  owner.order.length = 0;
  owner.unlisted = 0;
  owner.owners.clear();
  owner.shotOnly.clear();
  owner.journal = [];
  owner.journalUncoveredPending = false;
  runtime.pinFacts._ownerStats = owner.stats;
  owner.seeded = true;
  owner.sectorId = state.world ? state.world.currentSectorId : undefined;
  owner.listRef = state.entityList || null;
  owner.lastMembership = entityIndexVersion(state);
  owner.sourceIndex = state.entityIndex;
  owner.sourceEpoch = state.entityIndex?.laneEpoch;
  owner.lastListLength = (state.entityList || []).length;
  owner.lastTick = state.tick | 0;
  classifyWorld(state, runtime, owner);
  // Tier lists keep ascending-id publication order; the record map is rebuilt
  // in that same tier+id order (the pre-journal owner's seed order) from
  // snapshots, never by walking a tier list that unpublishing splices (the
  // former in-place walk splice-skipped the hull after a bullet).
  for (const ids of [runtime.exactIds, runtime.nearIds, runtime.abstractIds, runtime.dormantIds]) {
    ids.sort((a, b) => a - b);
  }
  owner.records.clear();
  owner.order.length = 0;
  owner.unlisted = 0;
  for (const ids of [runtime.exactIds, runtime.nearIds, runtime.abstractIds, runtime.dormantIds]) {
    for (const id of [...ids]) {
      const rec = owner.owners.get(id);
      if (!rec) continue;
      if (isPlainBoundBullet(rec.entity)) {
        // Defensive: classifyWorld no longer admits plain bullets as records,
        // but any stray bullet record is unpublished from a snapshot and
        // explicitly established on the shotOnly lane.
        ownerUnpublish(runtime, rec);
        owner.owners.delete(rec.id);
        runtime.activityRecordsById.delete(rec.id);
        runtime.reasonsById.delete(rec.id);
        owner.shotOnly.add(rec.entity);
        continue;
      }
      listOwnerRecord(owner, rec);
    }
  }
  const pass = runtime._classifyPass;
  owner.facts.clear();
  collectFacts(runtime, pass.facts, pass.playerId, owner.facts, owner.stats);
  owner.collisionPrev = new Set();
}

function activityOwnerForEvent(state) {
  if (!state || typeof state !== 'object') return null;
  if (state.entities && PRESENTATION_MIRRORS.has(state.entities)) return null;
  const runtime = RUNTIMES.get(state);
  if (!runtime) return null;
  return runtime.owner || (runtime.owner = newActivityOwner());
}

/**
 * Append one ordered journal entry keyed by the actual body plus its occupant
 * life. Consecutive duplicates (same body, life and cause) collapse so a
 * producer that re-asks on every refresh cannot grow the journal unboundedly;
 * distinct causes for one body keep their order.
 */
function journalOwnerLife(owner, entity, cause) {
  if (!owner) return false;
  if (!entity || entity.id == null) {
    // Unplaceable cause: fail closed. The next drain sees the pending flag
    // and runs full discovery instead of silently dropping the invalidation.
    owner.journalUncoveredPending = true;
    return false;
  }
  const life = occupantLifeOf(entity);
  const journal = owner.journal || (owner.journal = []);
  const last = journal[journal.length - 1];
  if (last && last.body === entity && last.life === life && last.cause === cause) return true;
  journal.push({ body: entity, id: entity.id, life, cause });
  owner.stats.journalEntries = (owner.stats.journalEntries | 0) + 1;
  return true;
}

/**
 * Spawn feed (core spawnEntity / staged-spawn commit, combat revive): journal
 * only. The next classified ensure evaluates the body and publishes its bucket,
 * owner views and physics lane, so a mid-tick spawn is live for the rest of its
 * tick without any frame version advancing here.
 */
export function noteActivityEntitySpawned(state, entity) {
  const owner = activityOwnerForEvent(state);
  if (!owner) return false;
  // Fail closed BEFORE any early return reaches journalOwnerLife: a spawn
  // cause that cannot be keyed by body+id (or names a dead body) is routed
  // into uncovered handling, never silently dropped.
  if (!entity || entity.id == null || entity.alive === false) {
    owner.journalUncoveredPending = true;
    return false;
  }
  // No shotOnly shortcut: a plain bullet spawn journals like every other
  // spawn, and the drain establishes shotOnly ownership only after strict
  // occupancy + life validation — retiring any same-life ordinary record,
  // which is the ordinary-to-bound transition seed/discovery/drain already
  // use. Taking shotOnly here bypassed that validation, dual-owned a body
  // that already held an ordinary record, and let a stale note cache-hit
  // without ever reaching the drain.
  return journalOwnerLife(owner, entity, 'spawn');
}

/** Retire feed (core remove paths, entity:kill): journal only; the next pass drops the bucket. */
export function noteActivityEntityRetired(state, entity) {
  const owner = activityOwnerForEvent(state);
  if (!owner) return false;
  if (!entity || entity.id == null) {
    owner.journalUncoveredPending = true;
    return false;
  }
  // No immediate shotOnly deletion and no unjournaled early return: a plain
  // bullet's sole ownership leaves only through validated journal handling
  // (the drain retires any stray record; the shotOnly sweep rechecks
  // alive/occupant/plain-bullet eligibility every pass). A stale or
  // premature retirement note for a still-live shot therefore cannot strip
  // its ownership unscheduled — the sweep keeps a live current plain bullet.
  return journalOwnerLife(owner, entity, 'retire');
}

/**
 * Death feed (combat kill, core lifetime expiry): the alive flip itself, before
 * any removal. Journaling the flip — not just the later removal — is what stops
 * a destroyed hull steering/colliding on the correct step even when removal is
 * deferred or a bolt spawn lands beside it in the same tick.
 *
 * Boundary reliance (explicit): `alive = false` flips outside combat/core
 * (e.g. environment crumble, spent-bomb and aftermath-wreck retirements in
 * systems outside this row's files) journal nothing here. Those bodies retire
 * at the next boundary walk — or sooner when core's lifetime pass journals
 * the death on the following step — so up to one tick of stale publication
 * after the flip is the accepted net for unjournaled producers, pinned by
 * the boundary-retirement test in test/activity-runtime.test.mjs. Journaling
 * a new producer means calling this feed at its flip site.
 */
export function noteActivityEntityDied(state, entity) {
  const owner = activityOwnerForEvent(state);
  if (!owner) return false;
  if (!entity || entity.id == null) {
    owner.journalUncoveredPending = true;
    return false;
  }
  // ShotOnly membership is left to the drain/sweep (see the retire feed):
  // the sweep evicts dead/replaced shots every pass, so a death note for a
  // revived same-life shot cannot strip its lane unscheduled either.
  return journalOwnerLife(owner, entity, 'death');
}

/** Type-change feed (setEntityType's lane sync): journal the one flipped body. */
export function noteActivityEntityTypeChanged(state, entity) {
  const owner = activityOwnerForEvent(state);
  if (!owner) return false;
  if (!entity || entity.id == null || entity.alive === false) {
    owner.journalUncoveredPending = true;
    return false;
  }
  return journalOwnerLife(owner, entity, 'type');
}

/** Index-keyed entry for core's type-lane sync, which holds the index but not the state. */
export function noteActivityEntityTypeChangedForIndex(index, entity) {
  if (!index) return false;
  const state = STATES_BY_INDEX.get(index);
  if (!state) return false;
  // A missing body routes through the state-keyed feed, setting uncovered.
  return noteActivityEntityTypeChanged(state, entity);
}

/**
 * True when this tick's frame is already classified at the current membership/static
 * versions with nothing queued — the pure version compare tacticalAI (and any other
 * caller that only needs stamps fresh) makes before paying ensure's prune/tally refresh.
 */
export function activityClassificationCurrent(state) {
  if (!state || typeof state !== 'object') return false;
  const runtime = RUNTIMES.get(state);
  if (!runtime || !runtime.ready || !runtime.owner || runtime.owner.seeded !== true) return false;
  if (runtime.classifiedTick !== (state.tick | 0)) return false;
  const owner = runtime.owner;
  if (owner.journal.length) return false;
  if (owner.journalUncoveredPending) return false;
  if (runtime.requestedReclassifyIds?.size || runtime.forcePartitionIds?.size
    || runtime.physicsInterestWithdrawals?.size) return false;
  const membership = entityIndexVersion(state);
  if (membership != null && runtime.classifiedMembership !== membership) return false;
  if (membership == null && runtime.lastLiveCount !== (state.entityList || []).length) return false;
  return runtime.classifiedStaticAuthority === entityIndexPhysicsStaticVersion(state);
}

/**
 * Classify the live world if this tick has not already done so.
 * Returns the scratch runtime (entity arrays are not saved).
 */
export function ensureActivityClassified(state) {
  if (!state || typeof state !== 'object') return null;
  const runtime = ensureRuntime(state);
  // Before same-tick/quiet returns: death, recycling and absolute expiry withdraw
  // native admission even when membership, player pose and camera have not changed.
  prunePhysicalInterests(state, runtime);
  refreshTallyClearance(state, runtime);
  const tick = state.tick | 0;
  const owner = runtime.owner || (runtime.owner = newActivityOwner());
  const membership = entityIndexVersion(state);
  const staticAuthority = entityIndexPhysicsStaticVersion(state);
  const list = state.entityList || [];
  const sectorId = state.world ? state.world.currentSectorId : undefined;
  const needsSeed = owner.seeded !== true || !runtime.ready
    || owner.sectorId !== sectorId || tick < owner.lastTick || owner.listRef !== list;
  if (!needsSeed) {
    const pendingCount = owner.journal.length
      + (runtime.requestedReclassifyIds?.size || 0) + (runtime.forcePartitionIds?.size || 0)
      + (runtime.physicsInterestWithdrawals?.size || 0)
      + (owner.journalUncoveredPending ? 1 : 0);
    const boundary = runtime.classifiedTick !== tick;
    const membershipMoved = membership != null && runtime.classifiedMembership !== membership;
    const listMoved = owner.lastListLength !== list.length;
    const staticMoved = runtime.classifiedStaticAuthority !== staticAuthority;
    // Same tick, same versions, nothing queued: pure version-compare cache hit.
    if (!boundary && pendingCount === 0 && !membershipMoved && !listMoved && !staticMoved) {
      return runtime;
    }
    const staticVersion = runtime.physicsStaticVersion;
    runActivityOwnerPass(state, runtime, owner, boundary);
    // A collider revision can leave membership untouched. Forward that
    // invalidation once so the physics owner sees the changed shape.
    if (staticMoved && staticVersion === runtime.physicsStaticVersion) runtime.physicsStaticVersion++;
    runtime.classifiedTick = tick;
    runtime.classifiedMembership = membership;
    runtime.classifiedClassifiableMembership = entityIndexClassifiableVersion(state);
    runtime.classifiedStaticAuthority = staticAuthority;
    runtime.lastEntityList = list;
    runtime.lastLiveCount = list.length;
    runtime.ready = true;
    runtime._swarmStrideTick = tick;
    runtime._swarmStrideMode = state.mode;
    publishScalars(state, runtime);
    return runtime;
  }
  // Boot, restore, sector transition or clock reset.
  runtime.ready = false;
  const scanProfile = unstampedScanProfile;
  const classifyStart = scanProfile ? nowNs() : 0;
  seedActivityOwner(state, runtime, owner);
  // Seeding can retire plain bullets through ownerLaneRemove; land those deferred lane
  // removals before the seed branch publishes scalars or returns the runtime.
  flushPendingLaneRemovals(runtime);
  if (scanProfile) getSimStepProfiler().record('activity.classifyWorld', nowNs() - classifyStart);
  runtime.physicsInterestWithdrawals?.clear();
  runtime.requestedReclassifyIds.clear();
  if (runtime.forcePartitionIds) runtime.forcePartitionIds.clear();
  runtime.classifiedTick = tick;
  runtime.classifiedMembership = membership;
  runtime.classifiedClassifiableMembership = entityIndexClassifiableVersion(state);
  runtime.classifiedStaticAuthority = staticAuthority;
  runtime.lastEntityList = list;
  runtime.lastLiveCount = list.length;
  runtime.ready = true;
  runtime._swarmStrideTick = tick;
  runtime._swarmStrideMode = state.mode;
  publishScalars(state, runtime);
  return runtime;
}

// ------------------------------------------------------------------------------------------------
// The presentation mirror compares the same bands and wake facts as the worker.
// Its craft and projectiles arrive with fresh motion every publication. Keep
// evaluating those directly, and maintain tier lists and physics lanes by delta.

/** True when `state` is the render lane's mirror of the worker's world (never the sim authority). */
export function isActivityPresentationMirror(state) {
  return !!(state && state.entities && PRESENTATION_MIRRORS.has(state.entities));
}

function newLeanActivity() {
  return {
    ready: false,
    tick: -1,
    sectorId: undefined,
    list: null,
    listLength: -1,
    passNo: 0,
    // row object -> record; id -> the record currently holding that id.
    records: new Map(),
    owners: new Map(),
    exact: new Set(),
    near: new Set(),
    abstract: new Set(),
    dormant: new Set(),
    statics: new Set(),
    dynamics: new Set(),
    listsDirty: true,
    staticsDirty: true,
    dynamicsDirty: true,
    glassCount: 0,
    runwayCount: 0,
    s3Mobile: 0,
    // The ids this pass's pin facts name, and what moved since last pass.
    facts: new ActivityFactLedger(),
    dirtyIds: new Set(),
    stats: { passes: 0, reseeds: 0, evaluated: 0, settled: 0, spawns: 0, despawns: 0 },
  };
}

function leanTierSet(lean, tier) {
  if (tier === SIM_TIER.S0_EXACT) return lean.exact;
  if (tier === SIM_TIER.S1_NEAR) return lean.near;
  if (tier === SIM_TIER.S2_ABSTRACT) return lean.abstract;
  return lean.dormant;
}

function bumpTierCount(counts, tier, d) {
  if (tier === SIM_TIER.S0_EXACT) counts.s0 += d;
  else if (tier === SIM_TIER.S1_NEAR) counts.s1 += d;
  else if (tier === SIM_TIER.S2_ABSTRACT) counts.s2 += d;
  else if (tier === SIM_TIER.S4_AGGREGATE) counts.s4 += d;
  else counts.s3 += d;
}

function bumpPresentationCount(counts, tier, d) {
  if (tier === PRESENTATION_TIER.R0_GLASS) counts.r0 += d;
  else if (tier === PRESENTATION_TIER.R1_RUNWAY) counts.r1 += d;
  else if (tier === PRESENTATION_TIER.R2_METADATA) counts.r2 += d;
  else counts.r3 += d;
}

// Same rule as pushActivityIds: a dormant (or aggregate) body that can move itself.
function leanS3Mobile(entity, tier) {
  if (tier === SIM_TIER.S0_EXACT || tier === SIM_TIER.S1_NEAR || tier === SIM_TIER.S2_ABSTRACT) return false;
  const type = entity.type;
  return type !== 'station' && type !== 'projectile' && dormantBodyCanMove(entity);
}

/** Withdraw a record's published membership (tier list, glass/runway, counts, physics lane). */
function leanUnpublish(lean, runtime, rec) {
  if (rec.published !== true) return;
  rec.published = false;
  const id = rec.id;
  const counts = runtime.counts;
  leanTierSet(lean, rec.simTier).delete(id);
  bumpTierCount(counts, rec.simTier, -1);
  bumpPresentationCount(counts, rec.presentationTier, -1);
  if (rec.presentationTier === PRESENTATION_TIER.R0_GLASS) {
    runtime.glassIds.delete(id);
    lean.glassCount--;
  } else if (rec.presentationTier === PRESENTATION_TIER.R1_RUNWAY) {
    runtime.runwayIds.delete(id);
    lean.runwayCount--;
  }
  if (rec.s3Mobile) lean.s3Mobile--;
  if (rec.partition === 2) {
    lean.dynamics.delete(rec.entity);
    lean.dynamicsDirty = true;
  } else if (rec.partition === 1) {
    lean.statics.delete(rec.entity);
    lean.staticsDirty = true;
  }
  lean.listsDirty = true;
}

/** Publish a freshly evaluated record's membership, touching only what moved. */
function leanPublish(lean, runtime, rec, entity, stamp, partition) {
  const simTier = stamp.simTier;
  const presentationTier = stamp.presentationTier;
  const s3Mobile = leanS3Mobile(entity, simTier);
  if (rec.published === true && rec.simTier === simTier && rec.presentationTier === presentationTier
    && rec.partition === partition && rec.s3Mobile === s3Mobile) return;
  leanUnpublish(lean, runtime, rec);
  const id = rec.id;
  const counts = runtime.counts;
  rec.simTier = simTier;
  rec.presentationTier = presentationTier;
  rec.partition = partition;
  rec.s3Mobile = s3Mobile;
  rec.published = true;
  leanTierSet(lean, simTier).add(id);
  bumpTierCount(counts, simTier, 1);
  bumpPresentationCount(counts, presentationTier, 1);
  if (presentationTier === PRESENTATION_TIER.R0_GLASS) {
    runtime.glassIds.add(id);
    lean.glassCount++;
  } else if (presentationTier === PRESENTATION_TIER.R1_RUNWAY) {
    runtime.runwayIds.add(id);
    lean.runwayCount++;
  }
  if (s3Mobile) lean.s3Mobile++;
  if (partition === 2) {
    lean.dynamics.add(entity);
    lean.dynamicsDirty = true;
  } else if (partition === 1) {
    lean.statics.add(entity);
    lean.staticsDirty = true;
  }
  lean.listsDirty = true;
}

/** A row left (despawn, death, or its id went to a new occupant): forget it. */
function leanRetire(lean, runtime, rec, idReused) {
  leanUnpublish(lean, runtime, rec);
  lean.records.delete(rec.entity);
  if (lean.owners.get(rec.id) === rec) lean.owners.delete(rec.id);
  if (!idReused && !lean.owners.has(rec.id)) {
    // The full scan's prune sweep: a dead id drops its record, reasons and first-sight mark.
    runtime.activityRecordsById.delete(rec.id);
    runtime.reasonsById.delete(rec.id);
  }
  lean.stats.despawns++;
}

function leanResetMembership(lean, runtime) {
  lean.records.clear();
  lean.owners.clear();
  lean.exact.clear();
  lean.near.clear();
  lean.abstract.clear();
  lean.dormant.clear();
  lean.statics.clear();
  lean.dynamics.clear();
  lean.facts.clear();
  lean.glassCount = 0;
  lean.runwayCount = 0;
  lean.s3Mobile = 0;
  lean.listsDirty = true;
  lean.staticsDirty = true;
  lean.dynamicsDirty = true;
  runtime.glassIds.clear();
  runtime.runwayIds.clear();
  const counts = runtime.counts;
  counts.s0 = 0; counts.s1 = 0; counts.s2 = 0; counts.s3 = 0; counts.s4 = 0;
  counts.r0 = 0; counts.r1 = 0; counts.r2 = 0; counts.r3 = 0;
  counts.physics = 0;
}

function addId(set, id) {
  if (id != null) set.add(id);
}

/**
 * Every id this pass's pin facts name, with the fact bits that name it (small: pins, not bodies).
 * A body whose bits and damage expiries match last pass reads the same facts; only the ids whose
 * entry moved need a fresh evaluation (an expiring damage pin is caught by its armed untilT).
 */
function collectFacts(runtime, facts, playerId, ledger, stats) {
  // Charge every fact-set/map entry the loops below iterate (owner passes and
  // seed pass their stats; the lean lane passes none and stays unmeasured).
  if (stats) {
    stats.totalVisits = (stats.totalVisits | 0)
      + facts.tether.size + facts.aggro.size + facts.projectileThreat.size
      + facts.tracked.size + facts.fieldDriven.size + facts.physicalInterest.size
      + facts.damagedByPlayerUntil.size + facts.damagedPlayerUntil.size
      + (facts._gyreThreatScratch ? facts._gyreThreatScratch.length : 0);
  }
  ledger.begin();
  ledger.add(facts.targetId, PIN_REASON_BIT[PIN_REASON.CURRENT_TARGET]);
  ledger.add(facts.miningId, PIN_REASON_BIT[PIN_REASON.PLAYER_MINING_TARGET]);
  ledger.add(facts.dockId, PIN_REASON_BIT[PIN_REASON.DOCKING_OR_LANDING]);
  ledger.add(facts.hailId, PIN_REASON_BIT[PIN_REASON.HAIL_OR_SCRIPTED_CONVERSATION]);
  ledger.add(playerId, PIN_REASON_BIT[PIN_REASON.PLAYER]);
  ledger.addSet(facts.tether, PIN_REASON_BIT[PIN_REASON.TETHER_OR_ATTACHMENT_COMPONENT]);
  ledger.addSet(facts.aggro, PIN_REASON_BIT[PIN_REASON.HOSTILE_AGGRO]);
  ledger.addSet(facts.projectileThreat, PIN_REASON_BIT[PIN_REASON.PROJECTILE_THREAT]);
  ledger.addSet(facts.tracked, PIN_REASON_BIT[PIN_REASON.PLAYER_SCANNED_AND_TRACKED]);
  ledger.addSet(facts.fieldDriven, PIN_REASON_BIT[PIN_REASON.FIELD_DRIVEN]);
  ledger.addSet(facts.physicalInterest, PIN_REASON_BIT[PIN_REASON.PHYSICAL_INTEREST]);
  ledger.addDamagedByPlayer(facts.damagedByPlayerUntil, PIN_REASON_BIT[PIN_REASON.RECENTLY_DAMAGED_BY_PLAYER]);
  ledger.addDamagedPlayer(facts.damagedPlayerUntil, PIN_REASON_BIT[PIN_REASON.RECENTLY_DAMAGED_PLAYER]);
  // Not pin bits, but pass-wide inputs a body reads: the Gyre corridor and the tally obstacle.
  const gyre = facts._gyreThreatScratch;
  if (gyre) for (let i = 0; i < gyre.length; i++) ledger.add(gyre[i], 1 << 30);
  if (runtime.tallyClearanceBody) ledger.add(runtime.tallyClearanceBody.id, 1 << 29);
}

function leanEvaluate(state, runtime, lean, pass, ctx, rec, entity, canWriteWorld) {
  const data = entity.data || EMPTY_FACT_BAG;
  const entityType = entity.type;
  const isCraft = entityType === 'ship' || entityType === 'drone';
  const ai = isCraft ? ownerAiRecord(entity) : null;
  runtime.classifyVisits++;
  lean.stats.evaluated++;
  const stamp = stampActivityBody(state, runtime, pass, ctx, entity, data, entityType, isCraft, ai, canWriteWorld);
  const scheduledWakeDue = pass.scheduledWakeDue;
  // Owner views are rebuilt every pass from bodies evaluated this pass. Every member is evaluated
  // every pass: craft never reuse a stamp, and traffic bodies never settle.
  if (ai && ownerViewNeedsWakeWithEdge(entity, state, scheduledWakeDue)) runtime.activeAiEntities.push(entity);
  if (data.trafficRole && ownerViewNeedsWakeWithEdge(entity, state, scheduledWakeDue)) {
    runtime.activeTrafficEntities.push(entity);
  }
  let partition = entity._physicsPartition;
  if (partition !== 0 && partition !== 1 && partition !== 2) partition = refreshPhysicsPartition(entity);
  leanPublish(lean, runtime, rec, entity, stamp, partition);
  rec.stamp = stamp;
  rec.data = entity.data;
  rec.flags = entity.flags;
  rec.type = entityType;
  if (isCraft || data.trafficRole || entityType === 'projectile' || ownerAiRecord(entity)) rec.settled = false;
  else armSettle(pass, rec, entity, stamp, ctx.imminentCollision, scheduledWakeDue);
}

function leanMaterializeLists(runtime, lean) {
  if (lean.listsDirty) {
    lean.listsDirty = false;
    const fill = (out, set) => {
      out.length = 0;
      for (const id of set) out.push(id);
    };
    fill(runtime.exactIds, lean.exact);
    fill(runtime.nearIds, lean.near);
    fill(runtime.abstractIds, lean.abstract);
    fill(runtime.dormantIds, lean.dormant);
  }
  if (lean.staticsDirty) {
    lean.staticsDirty = false;
    const out = runtime.physicsStatics;
    out.length = 0;
    for (const e of lean.statics) out.push(e);
    runtime.physicsStaticVersion++;
    const prior = runtime._staticEntities;
    prior.length = out.length;
    for (let i = 0; i < out.length; i++) prior[i] = out[i];
    runtime._staticMembershipDirty = false;
    // This writer owns the lane wholesale: rebuild its membership index and drop any
    // deferred main-lane removals, which this materialization supersedes.
    const staticSet = staticLaneSet(runtime);
    staticSet.clear();
    for (let i = 0; i < out.length; i++) staticSet.add(out[i]);
    runtime._pendingStaticRemovals?.clear();
  }
  if (lean.dynamicsDirty) {
    lean.dynamicsDirty = false;
    const out = runtime.physicsDynamics;
    out.length = 0;
    for (const e of lean.dynamics) out.push(e);
    runtime.physicsDynamicsVersion++;
    const prior = runtime._dynamicEntities;
    prior.length = out.length;
    for (let i = 0; i < out.length; i++) prior[i] = out[i];
    const dynamicSet = dynamicLaneSet(runtime);
    dynamicSet.clear();
    for (let i = 0; i < out.length; i++) dynamicSet.add(out[i]);
    runtime._pendingDynamicRemovals?.clear();
  }
  runtime.counts.physics = lean.statics.size + lean.dynamics.size;
  runtime.s3MobileCount = lean.s3Mobile;
  // Presentation code may admit a promoted id into the published runway set between passes
  // (presentationSources.admitPromotedToRunwayFrame). The full scan drops such ids on its next
  // rebuild; the maintained sets drop them here, so membership stays exactly the classes.
  if (runtime.runwayIds.size !== lean.runwayCount) {
    for (const id of runtime.runwayIds) {
      const owner = lean.owners.get(id);
      if (!owner || owner.published !== true || owner.presentationTier !== PRESENTATION_TIER.R1_RUNWAY) {
        runtime.runwayIds.delete(id);
      }
    }
  }
  if (runtime.glassIds.size !== lean.glassCount) {
    for (const id of runtime.glassIds) {
      const owner = lean.owners.get(id);
      if (!owner || owner.published !== true || owner.presentationTier !== PRESENTATION_TIER.R0_GLASS) {
        runtime.glassIds.delete(id);
      }
    }
  }
}

function runLeanActivityPass(state, runtime, lean, reseed) {
  const list = state.entityList || [];
  const player = state.playerId != null && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const origin = player && player.pos ? player.pos : { x: 0, z: 0 };
  const simTime = Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0) / 60;
  const inputs = readClassifyInputs(state, runtime, player, simTime);
  const collisionIds = authoritativeCollisionIds(state);
  const pass = fillClassifyPass(state, runtime, player, origin, simTime, inputs, collisionIds);
  const ctx = prepareClassifyContext(runtime, player, simTime, origin, inputs.reach, inputs.facts);
  const canWriteWorld = !PRESENTATION_MIRRORS.has(state.entities);

  // Per-pass outputs, exactly as every full pass clears them.
  beginActivityOutputs(runtime);
  runtime.classifyVisits = 0;

  // Pass-wide state changes, named by id: a pin fact that appeared, vanished or changed for a body
  // since last pass, owner reclassify requests, physics withdrawals, and the collision authority's
  // imminent ids.
  collectFacts(runtime, inputs.facts, pass.playerId, lean.facts);
  const dirty = lean.dirtyIds;
  dirty.clear();
  lean.facts.markChanged(dirty);
  const requestedPass = runtime._reclassifyPassIds || (runtime._reclassifyPassIds = new Set());
  requestedPass.clear();
  if (runtime.requestedReclassifyIds.size) {
    for (const id of runtime.requestedReclassifyIds) {
      requestedPass.add(id);
      dirty.add(id);
    }
    runtime.requestedReclassifyIds.clear();
  }
  if (runtime.physicsInterestWithdrawals?.size) {
    for (const entity of runtime.physicsInterestWithdrawals) addId(dirty, entity && entity.id);
  }
  if (collisionIds) {
    if (typeof collisionIds.forEach === 'function') collisionIds.forEach((id) => addId(dirty, id));
  }

  const passNo = ++lean.passNo;
  const stats = lean.stats;
  stats.passes++;
  let seen = 0;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false) continue;
    if (isPlainBoundBullet(entity)) continue;
    let rec = lean.records.get(entity);
    let evaluate = reseed;
    if (rec === undefined) {
      const prior = lean.owners.get(entity.id);
      if (prior !== undefined && prior.entity !== entity) leanRetire(lean, runtime, prior, true);
      rec = {
        entity, id: entity.id, passNo: 0, stamp: null, data: null, flags: null,
        published: false, simTier: null, presentationTier: null, partition: 0, s3Mobile: false,
        settled: false, bands: 0, t: 0, untilT: 0, wakeAtT: 0,
        radius: 0, visual: 0, localBits: 0, type: null,
        seen: null,
      };
      lean.records.set(entity, rec);
      lean.owners.set(entity.id, rec);
      stats.spawns++;
      evaluate = true;
    }
    if (rec.passNo === passNo) continue; // the same row listed twice
    rec.passNo = passNo;
    seen++;
    if (!evaluate && (dirty.has(rec.id)
      || presentationBodyInvalidated(runtime, pass, rec, entity, simTime))) evaluate = true;
    if (evaluate) leanEvaluate(state, runtime, lean, pass, ctx, rec, entity, canWriteWorld);
    else stats.settled++;
  }
  runtime.physicsInterestWithdrawals?.clear();
  if (reseed) {
    // A reseed rebuilt every record: ids the full scan would prune (gone since the last pass)
    // drop their activity record, reasons and first-sight mark here.
    for (const id of runtime.activityRecordsById.keys()) {
      if (lean.owners.has(id)) continue;
      runtime.activityRecordsById.delete(id);
      runtime.reasonsById.delete(id);
    }
  }
  if (seen !== lean.records.size) {
    for (const rec of lean.records.values()) {
      if (rec.passNo !== passNo) leanRetire(lean, runtime, rec, false);
    }
  }
  leanMaterializeLists(runtime, lean);
}

/**
 * The lean presentation pass: the render lane's maintained activity classification. Call only for
 * a presentation mirror (isActivityPresentationMirror); returns the same runtime shape as
 * ensureActivityClassified.
 */
export function maintainPresentationActivity(state) {
  if (!state || typeof state !== 'object') return null;
  const runtime = ensureRuntime(state);
  prunePhysicalInterests(state, runtime);
  refreshTallyClearance(state, runtime);
  const lean = runtime.lean || (runtime.lean = newLeanActivity());
  const tick = state.tick | 0;
  const list = state.entityList || [];
  const leanOwned = runtime.classifyMode === 'lean' || runtime.classifyMode === 'lean-reseed';
  if (lean.ready && leanOwned && runtime.classifiedTick === tick && lean.list === list
    && lean.listLength === list.length && (runtime.requestedReclassifyIds?.size || 0) === 0
    && (runtime.physicsInterestWithdrawals?.size || 0) === 0) {
    return runtime;
  }
  const sectorId = state.world ? state.world.currentSectorId : undefined;
  // Full re-evaluation only on load (first pass, restore reset, time running backwards, a pass
  // another owner ran on this runtime) and on sector change.
  const reseed = !lean.ready || !leanOwned || runtime.classifiedTick < 0 || tick < lean.tick
    || lean.sectorId !== sectorId;
  if (reseed) {
    leanResetMembership(lean, runtime);
    lean.stats.reseeds++;
  }
  runLeanActivityPass(state, runtime, lean, reseed);
  runtime.classifyMode = reseed ? 'lean-reseed' : 'lean';
  runtime.classifiedTick = tick;
  runtime.classifiedMembership = entityIndexVersion(state);
  runtime.classifiedClassifiableMembership = entityIndexClassifiableVersion(state);
  runtime.classifiedStaticAuthority = entityIndexPhysicsStaticVersion(state);
  runtime.lastEntityList = list;
  runtime.lastLiveCount = list.length;
  runtime.ready = true;
  lean.ready = true;
  lean.tick = tick;
  lean.sectorId = sectorId;
  lean.list = list;
  lean.listLength = list.length;
  publishScalars(state, runtime);
  return runtime;
}

/** Tests / bench: the lean pass's counters (passes, reseeds, evaluated, settled, spawns, despawns). */
export function getLeanPresentationActivityStats(state) {
  const runtime = state && RUNTIMES.get(state);
  const lean = runtime && runtime.lean;
  return lean ? { ...lean.stats, records: lean.records.size } : null;
}

/**
 * The membership version the classifier's discovery paths actually read: every
 * index membership move except bare projectile append/remove. Live projectiles
 * are always visited through the projectiles lane and never enter the partition-0
 * discovery map, so their churn cannot change what a rescan or cell rebuild finds.
 * A pre-field index (or a plain version) falls back to the full version — that
 * over-invalidates exactly like the old single-counter behavior, never under.
 */
function entityIndexClassifiableVersion(state) {
  const index = state && state.entityIndex;
  if (!entityIndexMarked(index)) return null;
  if (Number.isFinite(index.classifiableVersion)) return index.classifiableVersion;
  return Number.isFinite(index.version) ? index.version : null;
}

function entityIndexPhysicsStaticVersion(state) {
  const index = state && state.entityIndex;
  return entityIndexMarked(index) && Number.isFinite(index.physicsStaticVersion)
    ? index.physicsStaticVersion
    : null;
}

/**
 * Force one deterministic static-version bump after an in-place entity rebuild (save/load
 * respawn). A respawn may keep entity ids and counts stable, so exact object membership must be
 * compared again before the layered physics sync can trust its retained static records.
 */
export function resetActivityRuntimeForRestore(state) {
  if (!state || typeof state !== 'object') return false;
  const runtime = RUNTIMES.get(state);
  if (!runtime) return false;
  if (runtime.physicsInterests?.size) {
    const targets = new Map([...runtime.physicsInterests.values()].map(record => [record.targetId, record.target]));
    runtime.physicsInterests.clear();
    for (const [id, target] of targets) refreshPhysicalInterestTarget(state, runtime, target, id);
  }
  runtime.ready = false;
  if (runtime.owner) { runtime.owner.seeded = false; runtime.owner.journal = []; runtime.owner.journalUncoveredPending = false; }
  runtime.classifiedTick = -1;
  runtime.classifiedStaticAuthority = null;
  runtime._staticMembershipDirty = true;
  // Deferred removals belong to the pre-restore pass; the forced reseed rebuilds the lanes
  // and their membership indexes from scratch.
  runtime._pendingStaticRemovals?.clear();
  runtime._pendingDynamicRemovals?.clear();
  if (runtime._dynamicEntities) runtime._dynamicEntities.length = 0;
  // A restore can keep the index version unchanged while the id set moved — force the next
  // classify pass to run the prune sweep rather than trusting the carried membership stamp.
  return true;
}

/**
 * Return the live owner view for this tick. These arrays are scratch-owned by the activity pass;
 * callers must consume them synchronously and never persist or mutate the array itself.
 */
export function getActivityOwnerEntities(state, owner = 'ai') {
  const runtime = ensureActivityClassified(state);
  if (!runtime) return [];
  consumeActivityWakesAtOwnerBoundary(state, runtime);
  return owner === 'traffic' ? runtime.activeTrafficEntities : runtime.activeAiEntities;
}

function setDueLiveWake(entity, simTime, nextEventAtT) {
  if (!entity) return;
  const next = Number.isFinite(nextEventAtT) && nextEventAtT > simTime ? nextEventAtT : null;
  const activity = entity.activity;
  if (activity && dueAt(activity.nextEventAtT, simTime) != null) {
    activity.nextEventAtT = next == null ? -1 : next;
  }
  const data = entity.data;
  if (data && dueAt(data.nextEventAtT, simTime) != null) data.nextEventAtT = next;
  const ai = ownerAiRecord(entity);
  if (ai && dueAt(ai.nextEventAtT, simTime) != null) ai.nextEventAtT = next;
  const aiActivity = ai && ai.activity && typeof ai.activity === 'object' ? ai.activity : null;
  if (aiActivity && dueAt(aiActivity.nextEventAtT, simTime) != null) {
    aiActivity.nextEventAtT = next == null ? -1 : next;
  }
}

/**
 * Resolve and acknowledge all due world wakes exactly once at the first owner boundary of a
 * classified tick. Classification only admits the due edge; this operation owns mutation so a
 * live-only wake and its durable record cannot remain level-triggered on the next tick.
 */
function consumeActivityWakesAtOwnerBoundary(state, runtime) {
  const tick = state.tick | 0;
  if (runtime.wakeBoundaryTick === tick) return runtime.wakeEventsById;
  runtime.wakeBoundaryTick = tick;
  const simTime = Number.isFinite(state.simTime) ? state.simTime : tick / 60;
  const bag = state.world && state.world.records && state.world.records.byId;
  for (let i = 0; i < runtime.wakeCandidates.length; i++) {
    const entity = runtime.wakeCandidates[i];
    if (!entity || entity.alive === false) continue;
    const data = entity.data || {};
    const recId = data.worldRecordId;
    const durable = recId && bag ? bag[recId] : null;
    const durableDue = durableWakeDue(durable, simTime);
    const liveDue = liveWakeDue(entity, simTime);
    if (!durableDue && liveDue == null) continue;
    const source = durableDue
      ? durable
      : {
        nextEventAtT: liveDue,
        scheduledEventIds: Array.isArray(data.scheduledEventIds) ? data.scheduledEventIds : [],
        resultSeed: Number.isFinite(data.resultSeed) ? data.resultSeed : 0,
      };
    const consumed = consumeScheduledWorldWake(source, simTime, {
      event: wakeEventForEntity(entity),
    });
    if (!consumed.consumed) continue;
    const nextEventAtT = consumed.record && Number.isFinite(consumed.record.nextEventAtT)
      ? consumed.record.nextEventAtT
      : null;
    if (durableDue && durable) Object.assign(durable, consumed.record);
    setDueLiveWake(entity, simTime, nextEventAtT);
    runtime.wakeTokensById.set(entity.id, tick);
    runtime.wakeEventsById.set(entity.id, {
      entityId: entity.id,
      event: consumed.event,
      nextEventAtT,
      source: durableDue ? 'durable' : 'live',
    });
  }
  return runtime.wakeEventsById;
}

/** Return the resolved wake events for this owner tick; the map is runtime-owned and stable. */
export function getActivityWakeEvents(state) {
  const runtime = ensureActivityClassified(state);
  if (!runtime) return new Map();
  return consumeActivityWakesAtOwnerBoundary(state, runtime);
}

/**
 * Actors that crossed from exact/near into an inactive tier during this pass. Transition owners
 * get one fail-closed cleanup opportunity (for example clearing a stale fire intent) without
 * forcing every inactive entity back through an owner scan each fixed step.
 */
export function getActivityTransitionEntities(state) {
  const runtime = ensureActivityClassified(state);
  return runtime ? runtime.activityTransitionAiEntities : [];
}

/** One-shot admission for an initially inactive actor carrying an offensive intent. */
export function getActivityInitialInactiveEntities(state) {
  const runtime = ensureActivityClassified(state);
  return runtime ? runtime.initialInactiveAiEntities : [];
}

/**
 * Ship/drone/wreck actors that entered an inactive tier on this pass — an exact→inactive
 * crossing or a first observation already inactive, with or without an AI record. The far
 * table consumes these at the classification boundary instead of rescanning the lanes.
 */
export function getActivityFarBoundaryEntities(state) {
  const runtime = ensureActivityClassified(state);
  return runtime ? runtime.farBoundaryEntities : [];
}

export function entityNeedsPhysics(entity) {
  if (!entity || entity.alive === false) return false;
  if (entity.type === 'projectile') return true;
  if (entity.type === 'station') return true;
  const activity = entity.activity;
  if (!activity || !activity.simTier) return true;
  if (activity.pinnedExact) return true;
  return isExactTier(activity.simTier);
}

/**
 * Cached classify physics partition: 0 = skip, 1 = static sync, 2 = dynamic sync.
 * Mirrors entityNeedsPhysics + shouldSyncPhysicsBodyEntity + isDynamicPhysicsBodyEntity
 * (projectile forced dynamic). Quiet revisits read the byte; applyStamp refreshes on
 * simTier / pinnedExact flips.
 *
 * Partition flips take an entity in or out of the spatial-hash physics layers — a
 * consumer caching "members the hash cannot see" (the travel-infrastructure
 * uncovered set) latches on this epoch rather than walking entityList every call.
 */
let PHYSICS_PARTITION_EPOCH = 0;
let HULL_PHYSICS_PARTITION_EPOCH = 0;
export function physicsPartitionEpoch() { return PHYSICS_PARTITION_EPOCH; }
export function hullPhysicsPartitionEpoch() { return HULL_PHYSICS_PARTITION_EPOCH; }

function notePhysicsPartitionChange(entity) {
  PHYSICS_PARTITION_EPOCH += 1;
  // Projectile partition churn cannot change the non-projectile hull query.
  if (entity.type === 'ship' || entity.type === 'drone') HULL_PHYSICS_PARTITION_EPOCH += 1;
}

export function refreshPhysicsPartition(entity) {
  const before = entity && entity._physicsPartition;
  if (!entity || entity.alive === false) {
    if (entity) {
      entity._physicsPartition = 0;
      if (before === 1 || before === 2) notePhysicsPartitionChange(entity);
    }
    return 0;
  }
  if (!entityNeedsPhysics(entity) || !shouldSyncPhysicsBodyEntity(entity)) {
    entity._physicsPartition = 0;
    if (before === 1 || before === 2) notePhysicsPartitionChange(entity);
    return 0;
  }
  const kind = (isDynamicPhysicsBodyEntity(entity) || entity.type === 'projectile') ? 2 : 1;
  entity._physicsPartition = kind;
  if (kind !== before) notePhysicsPartitionChange(entity);
  return kind;
}

/**
 * Exact/near craft keep the 60 Hz flight integrator. Abstract/dormant/aggregate craft are
 * owned by catch-up / scheduled wakes — continuous drag on a shelved actor fights that
 * authority and burns registry.step on the settled long-tail. A live intent on a wake edge
 * still steps once so the command is consumed.
 */
export function entityNeedsFlightStep(entity) {
  if (!entity || entity.alive === false) return false;
  const activity = entity.activity;
  if (!activity || !activity.simTier) return true;
  if (activity.pinnedExact) return true;
  if (isExactTier(activity.simTier)) return true;
  const intent = entity.data && entity.data.intent;
  return !!(intent && typeof intent === 'object');
}

export function entityNeedsAiThink(entity, state = null) {
  if (!entity || entity.alive === false) return false;
  const runtime = state && RUNTIMES.get(state);
  if (runtime && runtime.wakeTokensById.get(entity.id) === (state.tick | 0)) return true;
  const activity = entity.activity;
  if (!activity || !activity.simTier) return true;
  if (activity.pinnedExact) return true;
  const tier = activity.simTier;
  if (tier === SIM_TIER.S0_EXACT) return true;
  if (tier === SIM_TIER.S1_NEAR) {
    if (!hasNearWorkSlot(state, entity)) return false;
    const tick = state && Number.isInteger(state.tick) ? state.tick : 0;
    return shouldOwnerThink(tick, entity, {
      nearPeriodTicks: 2,
      playerId: state && state.playerId,
    });
  }
  if (tier === SIM_TIER.S2_ABSTRACT || tier === SIM_TIER.S3_DORMANT || tier === SIM_TIER.S4_AGGREGATE) {
    const due = Number(activity.nextEventAtT);
    const simTime = state && Number.isFinite(state.simTime) ? state.simTime : -1;
    return Number.isFinite(due) && due >= 0 && simTime >= due;
  }
  return isExactTier(tier);
}
