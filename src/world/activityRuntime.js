// World-owned activity pass. Classifies every live entity once per tick, then
// names the Rapier/AI active set. Does not despawn, hide, or reroll identities.
// Visibility never equals death; pins and physics-reach decide fidelity.

import {
  isExactTier, requestActivityReclassify, refreshPhysicsPartition,
} from './activityAdmission.js';
export {
  requestActivityReclassify, entityNeedsPhysics, physicsPartitionEpoch, hullPhysicsPartitionEpoch,
  refreshPhysicsPartition, entityNeedsFlightStep, entityNeedsAiThink,
} from './activityAdmission.js';
import {
  RUNTIMES, STATES_BY_INDEX, PRESENTATION_MIRRORS, EMPTY_OWNER_JOURNAL, newActivityOwner,
  isActivityPresentationMirror,
} from './activityJournal.js';
export {
  registerActivityPresentationMirror, noteActivityEntitySpawned, noteActivityEntityRetired,
  noteActivityEntityDied, noteActivityEntityTypeChanged, noteActivityEntityTypeChangedForIndex,
  isActivityPresentationMirror,
} from './activityJournal.js';
import { finite } from '../core/math.js';
import { entityIndexLane, entityIndexMarked, entityIndexVersion } from '../core/entityIndexRead.js';
import { entityIndexFresh } from '../core/entityQuery.js';
import { fixedWallMarks, isWallAtRest, visitFixedWallMarks } from '../core/fixedWalls.js';
import { isDynamicPhysicsBodyEntity, shouldSyncPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { isRedKiteEntity } from '../data/redKiteBody.js';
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
  hasMissionPin,
  physicsReachWu,
} from './activityClassification.js';
import { EntityRoster, occupantLifeOf } from '../core/entity.js';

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


const RECENT_DAMAGE_TICKS = 120;
const DAMAGE_PIN_S = 2;


// Glass/runway membership is tested per entity per rendered frame
// (entityMeshVisibility.shouldSubmitEntityMesh + renderer hold-exempt paths), so these must be
// Sets — the old array publish made every visible root pay an O(n) includes scan. `includes` is
// kept as an O(1) alias of `has` because callers written against the array publish still spell
// the lookup that way; both paths now cost the same.
class ActivityIdSet extends Set {
  includes(id) { return this.has(id); }
}


// Owner views describe which actors are resident in an owner's active domain. S0/S1 actors stay
// in the view even on a skipped near cadence tick; each owner applies entityNeedsAiThink at its
// actual work boundary. S2/S3/S4 actors enter only for a deterministic scheduled wake (or an
// explicit exact pin), so far passive actors still do zero per-tick owner work.
function ownerViewNeedsWake(entity, simTime) {
  if (entity.alive === false) return false;
  const activity = entity.activity;
  if (!activity?.simTier || isExactTier(activity.simTier) || activity.pinnedExact) return true;
  // K1 authored routes have to steer outside the player's local bubble.
  const presence = entity.data?.factionPresence;
  return (presence?.source === 'depth-program-k1' && presence.fixedRoute === true)
    || isDue(Number(activity.nextEventAtT), simTime);
}

function ownerAiRecord(entity, data = entity?.data) {
  const direct = entity?.ai;
  if (direct && typeof direct === 'object') return direct;
  const nested = data?.ai;
  return nested && typeof nested === 'object' ? nested : null;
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

function liveWakeDue(entity, simTime, data, ai) {
  const activity = entity.activity;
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
  return physicsReachForGlass(simGlassHalfExtentsFromState(state), originEntity);
}

export function physicsReachForGlass(glass, player) {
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
    physicalInterest: new Set(),
    damagedByPlayerUntil: new Map(),
    damagedPlayerUntil: new Map(),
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
      _dynamicMembershipReset: false,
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
  // A strand of kelp is tied to its root, so it hung where it was while nobody was near. Drifting one
  // link along its last sway stretched the stem by hundreds of WU, and the spring threw the strand,
  // root and all, across the sector.
  const ecology = entity.data?.ecology;
  if (ecology && (ecology.kelpRoot === true || ecology.kelpRootId != null)) {
    if (entity.vel) { entity.vel.x = 0; entity.vel.z = 0; }
    entity.angVel = 0;
    return;
  }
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
  if (ids && typeof ids.has === 'function' && ids.has(entity.id)) {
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
function playerIntentPins(state, player, out) {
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
  out.dockId = dockId;
  out.hailId = hailId;
  out.targetId = targetId;
}

const EMPTY_FACT_BAG = Object.freeze({});

// A load the pilot has thrown stays solid until it is spent, and so does whatever lies in its path,
// however far out that is. Without this a long throw froze at the ring or passed through its mark.
const THROW_SPENT_WU_S = 12;
const THROWN_PATH_S = 1.5;
const THROW_FLIGHT_S = 60; // loose bodies have no drag, so one that hits nothing would never slow down
function pinThrownLoads(state, runtime, ledger, playerId, simTime) {
  const run = state.run;
  if (playerId == null || (run && (run.kind === 'survival' || run.ruleset === 'swarm'))) return;
  const near2 = (runtime.physicsReachWu * 0.4) ** 2;
  const from = state.entities?.get?.(playerId)?.pos;
  for (const load of runtime.physicsDynamics) {
    if (load.data?.lastThrowerId !== playerId || load.alive === false || !load.pos || !load.vel) continue;
    const vx = finite(load.vel.x), vz = finite(load.vel.z), speed2 = vx * vx + vz * vz;
    if (speed2 < THROW_SPENT_WU_S * THROW_SPENT_WU_S
      || !(finite(load.data.thrownByPlayerUntil, -Infinity) + THROW_FLIGHT_S > simTime)) continue;
    ledger.add(load.id, FACT.PHYSICAL);
    if (from && (load.pos.x - from.x) ** 2 + (load.pos.z - from.z) ** 2 < near2) continue;
    for (const target of state.entityList) {
      if (target === load || target.alive === false || !target.pos || target.type === 'projectile'
        || target.type === 'fx' || target.id === playerId) continue;
      const dx = target.pos.x - load.pos.x, dz = target.pos.z - load.pos.z;
      const rx = vx - finite(target.vel?.x), rz = vz - finite(target.vel?.z), rel2 = rx * rx + rz * rz;
      const ahead = rel2 > 0 ? Math.max(0, Math.min(THROWN_PATH_S, (dx * rx + dz * rz) / rel2)) : 0;
      const reach = finite(load.radius) + entityPresenceRadius(target) + PHYSICS_SAFETY_PAD_WU;
      if ((dx - rx * ahead) ** 2 + (dz - rz * ahead) ** 2 <= reach * reach) ledger.add(target.id, FACT.THREAT);
    }
  }
}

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

// The same row drives classification and change detection. Repeated endpoints
// simply OR the same bit, and the next pass drops absent bits and expired hits.
function rebuildPinFacts(state, player, runtime, simTime) {
  const facts = runtime.pinFacts;
  const { facts: ledger, stats: visitStats } = runtime.owner;
  ledger.begin();
  const playerId = player && player.id;
  playerIntentPins(state, player, facts);
  facts.miningId = state.player?.miningTargetId ?? null;
  ledger.add(playerId, FACT.PLAYER);
  ledger.add(facts.targetId, FACT.TARGET | FACT.AGGRO);
  ledger.add(facts.miningId, FACT.MINING);
  ledger.add(facts.dockId, FACT.DOCK);
  ledger.add(facts.hailId, FACT.HAIL);
  ledger.addSet(facts.physicalInterest, FACT.PHYSICAL);
  if (runtime.tallyClearanceBody) ledger.add(runtime.tallyClearanceBody.id, FACT.CLEARANCE);
  const signalState = state.signalInvestigation;
  const trackedSignal = signalState?.trackedId;
  const attachments = state.combat?.attachments?.byId;
  // A body inside a live field's force radius is externally driven: fields publishes the set it
  // queued impulses on this tick (state.fieldsRuntime.affectedIds). Shelving such a body would
  // freeze it mid-pull and strand its queued physics commands forever.
  const fieldAffected = state && state.fieldsRuntime && state.fieldsRuntime.affectedIds;
  if (fieldAffected) {
    for (const id of fieldAffected) {
      ledger.add(id, FACT.FIELD);
      visitStats.totalVisits++;
    }
  }

  // SG-06: player-intent pins read the live state records (playerIntentPins above —
  // entity data for combat, state.ui/state.player for dock/hail). Scanner owns the
  // durable tracked contact — resolve its signal record without asking the HUD to
  // decide residency.
  const trackedId = trackedSignal;
  const trackedRecord = trackedId && signalState && signalState.records && signalState.records[trackedId];
  if (trackedRecord) {
    if (trackedRecord.entityId != null) ledger.add(trackedRecord.entityId, FACT.TRACKED);
    if (trackedRecord.sourceId != null) ledger.add(trackedRecord.sourceId, FACT.TRACKED);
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
      if (att.ownerId != null) ledger.add(att.ownerId, FACT.TETHER);
      if (att.targetId != null) ledger.add(att.targetId, FACT.TETHER);
    }
  }

  const index = state && state.entityIndex;
  const ships = index && Array.isArray(index.aiShips) ? index.aiShips : null;
  const scan = ships || (state && state.entityList) || [];
  // Honest traversal accounting: the roster scans below are charged to the
  // owner stats for incremental passes and the seed. The attachments
  // walk above and the damage-trace walk in advanceDamagePins are not.
  visitStats.totalVisits += scan.length;
  for (let i = 0; i < scan.length; i++) {
    const e = scan[i];
    if (!e || e.alive === false) continue;
    const data = e.data || EMPTY_FACT_BAG;
    if (data.tracked === true || data.scannerTracked === true
      || (data.scanStatus === 'tracked' && data.scanned === true)) {
      ledger.add(e.id, FACT.TRACKED);
    }
    if (playerId != null) {
      const combat = data.combat || EMPTY_FACT_BAG;
      if (combat.targetId === playerId || combat.lockTarget === playerId) ledger.add(e.id, FACT.AGGRO);
      else {
        const ai = ownerAiRecord(e, data);
        if (ai && (ai.retaliationTargetId === playerId || ai.securityTargetId === playerId
          || (typeof ai.activity === 'object' && ai.activity?.targetId === playerId))) ledger.add(e.id, FACT.AGGRO);
      }
    }
  }

  // Threats and roster coverage read the same live projectile lane. A shot
  // can lose its store slot without a journal entry. Check such candidates
  // after births and retirements have supplied their records below.
  const projectiles = entityIndexLane(state, 'projectiles') || state.entityList || [];
  const owner = runtime.owner;
  const occupants = typeof state.entities?.get === 'function' ? state.entities : null;
  const checkReleases = owner.boundShots > 0;
  let boundShots = 0;
  visitStats.totalVisits += projectiles.length;
  for (let i = 0; i < projectiles.length; i++) {
    const p = projectiles[i];
    if (!p || p.alive === false) continue;
    if (p.type === 'projectile' && isPlainBoundBullet(p)) {
      if (!occupants || occupants.get(p.id) === p) boundShots++;
    } else if (checkReleases && !owner.records.has(p)) owner.unclaimed.push(p);
    if (p.type !== 'projectile') continue;
    const tid = p.data?.targetId;
    if (tid == null) continue;
    const friendly = playerId != null && (p.data.ownerId === playerId || p.ownerId === playerId);
    ledger.add(tid, friendly ? FACT.THREAT | FACT.AGGRO : FACT.THREAT);
  }
  owner.boundShots = boundShots;

  // A Gyre ball is an asteroid, so projectile target-id pins never saw its victims.
  // Admit only hulls along the live ball's swept contact corridor before Rapier steps;
  // otherwise a throw outside the pilot's bubble passes through abstract ships.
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
      ledger.add(target.id, FACT.THREAT | FACT.GYRE);
    }
    visitStats.totalVisits += hulls.length;
  }

  pinThrownLoads(state, runtime, ledger, playerId, simTime);
  advanceDamagePins(state, facts, playerId, simTime);
  ledger.addDamagedByPlayer(facts.damagedByPlayerUntil, FACT.DAMAGED_BY | FACT.AGGRO);
  ledger.addDamagedPlayer(facts.damagedPlayerUntil, FACT.DAMAGED_PLAYER | FACT.AGGRO);
  visitStats.totalVisits += facts.physicalInterest.size + facts.damagedByPlayerUntil.size
    + facts.damagedPlayerUntil.size;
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
const FACT = Object.freeze({
  PLAYER: 1, TARGET: 2, DAMAGED_BY: 4, DAMAGED_PLAYER: 8, AGGRO: 16, THREAT: 32,
  TETHER: 64, DOCK: 128, HAIL: 1024, MINING: 2048, TRACKED: 4096, FIELD: 32768,
  PHYSICAL: 65536, CLEARANCE: 1 << 29, GYRE: 1 << 30,
});

// Settled bodies keep their stamps until a real band crossing, pin, wake or collision.
// Smooth camera motion must not wake the entire sector on every fixed step.
// SF_CLASSIFY_VERIFY=1 re-runs the full evaluation for every retained body and throws on any
// difference.
const CLASSIFY_VERIFY = typeof process !== 'undefined' && !!process && !!process.env
  && process.env.SF_CLASSIFY_VERIFY === '1';
const LOCAL_TETHER = 1, LOCAL_ESCORT = 2, LOCAL_MISSION = 4, LOCAL_ITINERARY = 8;
const LOCAL_FOUNDRY = 16, LOCAL_AGGREGATE = 32;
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

// The every-tick recheck asks `data` for a field only when the bag carries it (recheckBits). A new
// `data` read in ownerRecDirty, bodyLocalBits or the presence radius needs its key here; a full
// evaluation passes no `has` and reads everything, so SF_CLASSIFY_VERIFY=1 catches a key left out.
// Only enumerable keys count: every key named here must be an ordinary field.
const HAS_WAKE = 1, HAS_AI = 2, HAS_RECORD = 4, HAS_TRAFFIC = 8, HAS_TETHER = 16, HAS_ESCORT = 32,
  HAS_ITINERARY = 64, HAS_FOUNDRY = 128, HAS_MISSION = 256, HAS_CRAFT = 512, HAS_ENVELOPE = 1024;
const RECHECK_KEYS = new Map([
  ['nextEventAtT', HAS_WAKE], ['ai', HAS_AI], ['worldRecordId', HAS_RECORD], ['trafficRole', HAS_TRAFFIC],
  ['tethered', HAS_TETHER], ['escort', HAS_ESCORT], ['itinerary', HAS_ITINERARY], ['foundryHallPiece', HAS_FOUNDRY],
  // hasMissionPin
  ['missionPinned', HAS_MISSION], ['missionId', HAS_MISSION], ['missionTag', HAS_MISSION],
  ['activityActorSlotId', HAS_MISSION], ['transitCritical', HAS_MISSION], ['predationRole', HAS_MISSION],
  ['freightCustodyPersistence', HAS_MISSION], ['freightCustody', HAS_MISSION],
  ['activityObjectSlotId', HAS_MISSION], ['jobId', HAS_MISSION],
  // craft only
  ['namedAceId', HAS_CRAFT], ['aceMemory', HAS_CRAFT], ['homeSectorId', HAS_CRAFT],
  ['persistenceOwner', HAS_CRAFT], ['factionPresence', HAS_CRAFT], ['named', HAS_CRAFT],
  // entityPresenceRadius
  ['visualRadius', HAS_ENVELOPE], ['placeRadius', HAS_ENVELOPE], ['placeTargetRadius', HAS_ENVELOPE],
  ['dockRadius', HAS_ENVELOPE],
]);

// Which RECHECK_KEYS a bag carries. One room's bags have about a hundred shapes, so asking for a
// missing field is slow and so is looking up every key it does have. A body's bag rarely changes
// shape: compare its keys, in order, with the ones its record saw last time (interned strings, one
// pointer each) and look them up again only when they differ. The mask depends on the keys alone,
// so the same key list is the same mask. Values are never remembered.
function recheckBits(rec, data) {
  const keys = rec.keys;
  let n = 0;
  for (const key in data) if (keys[n++] !== key) return readKeys(rec, data);
  return n === keys.length ? rec.has : readKeys(rec, data);
}

function readKeys(rec, data) {
  const keys = rec.keys;
  let n = 0, bits = 0;
  for (const key in data) {
    keys[n++] = key;
    bits |= RECHECK_KEYS.get(key) | 0;
  }
  keys.length = n;
  return rec.has = bits;
}

// Entity-local classification inputs that no revision or version tracks; re-read every tick.
function bodyLocalBits(entity, data, runtime, ai, sector, bands, has = -1) {
  let bits = 0;
  const flags = entity.flags;
  if (flags?.tethered || (has & HAS_TETHER && data.tethered === true)) bits |= LOCAL_TETHER;
  const craft = entity.type === 'ship' || entity.type === 'drone';
  if ((has & HAS_ESCORT && data.escort) || (craft && (ai?.escort || ai?.follow))) bits |= LOCAL_ESCORT;
  // Only off-screen bodies can demote. Crossing the glass recomputes
  // these fields before the new tier is chosen. Walls also use foundry
  // membership to decide whether they can enter the quiet lane.
  if (!(bands & GLASS) && has & HAS_ITINERARY && data.itinerary) bits |= LOCAL_ITINERARY;
  if ((!(bands & GLASS) || entity.type === 'station') && has & HAS_FOUNDRY && data.foundryHallPiece) bits |= LOCAL_FOUNDRY;
  if (entity === runtime.tallyClearanceBody
      || hasMissionPin(entity, has & HAS_MISSION ? data : EMPTY_FACT_BAG, flags, craft ? ai : null,
        runtime.state)) return bits | LOCAL_MISSION;
  if (!craft) return bits;
  const own = has & HAS_CRAFT ? data : EMPTY_FACT_BAG;
  if (own.namedAceId || own.aceMemory?.aceId || ai?.namedAceId
      || (sector !== undefined && own.homeSectorId === sector && (isRedKiteEntity(entity)
        || own.persistenceOwner === 'palletJack' || own.persistenceOwner === 'mothlight'
        || own.persistenceOwner === 'secondRinse'))) return bits | LOCAL_MISSION;

  // Named and combatant ships have the same aggregate exclusion. Only
  // depth-program combatants can turn that exclusion into a mission pin.
  const aggregate = entity.type === 'ship' && !(bands & (GLASS | SUBMIT)) && !(bits & LOCAL_ITINERARY);
  const depth = ai?.passive === false && own.factionPresence?.source === 'depth-program-k1';
  if (depth || aggregate) {
    const combat = ai && (ai.combatant === true || ai.engagementTrigger != null || ai.huntPlayer === true
      || ai.forcePlayerTarget === true || ai.activity?.kind === 'attack_run' || ai.squadId != null);
    if (depth && combat) return bits | LOCAL_MISSION;
    if (aggregate && !combat && !own.named) bits |= LOCAL_AGGREGATE;
  }
  return bits;
}
// Both owners compare the actual predicates used by classification. Keep the submit
// box separate from the prefetch disc (an off-screen ship can be in just the disc),
// and test both hysteresis edges so an S1 exit and an S2 entry stay distinct.
const GLASS = 1, SUBMIT = 2, PREFETCH = 4, ENTER_NEAR = 8, EXIT_NEAR = 16;
function measureBody(pass, entity, envelope) {
  const pos = entity.pos;
  const x = pos?.x, z = pos?.z;
  const dx = (Number.isFinite(x) ? x : 0) - pass.origin.x;
  const dz = (Number.isFinite(z) ? z : 0) - pass.origin.z;
  pass.dx = dx;
  pass.dz = dz;
  const d2 = pass.d2 = dx * dx + dz * dz;
  // On-glass is itself an exact pin and the highest presentation tier. A
  // centre inside the glass needs no authored envelope or outer bands. A
  // zero envelope here also gives parkRecord a conservative edge distance.
  const ax = Math.abs(dx), az = Math.abs(dz);
  if (ax <= pass.glass.halfX && az <= pass.glass.halfZ) {
    pass.visual = 0;
    return GLASS;
  }
  const visual = pass.visual = entityPresenceRadius(entity, envelope);
  if (ax <= pass.glass.halfX + visual && az <= pass.glass.halfZ + visual) return GLASS;
  const radius = pass.prefetchR + visual;
  return (ax <= pass.submit.halfX + visual && az <= pass.submit.halfZ + visual ? SUBMIT : 0)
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
function fillClassifyContext(runtime, pass, ctx, entity) {
  // Sample the mutable owner fields once, including non-craft wake sources.
  // Only craft AI contributes escort, combat and mission pins here.
  const data = entity.data || EMPTY_FACT_BAG;
  const entityType = entity.type;
  const isCraft = entityType === 'ship' || entityType === 'drone';
  const ai = ownerAiRecord(entity, data);
  pass.retainedAi = ai !== null;
  pass.retainedTraffic = !!data.trafficRole;
  const eid = entity.id;
  const row = runtime.owner.facts.rows.get(eid);
  const bits = row?.bits ?? 0;
  const simTime = pass.simTime;
  // A body the recheck has just found changed arrives measured: nothing ran in between.
  const measured = pass.measured === entity;
  pass.measured = null;
  const bands = measured ? pass.measuredBands : measureBody(pass, entity);
  ctx.distanceSquared = entity.pos ? pass.d2 : Infinity;
  pass.bands = bands;
  const onGlass = !!(bands & GLASS);
  ctx.visibleOnGlass = ctx.onGlass = onGlass;
  ctx.onRunway = !!(bands & (SUBMIT | PREFETCH));
  ctx.mapOrRadar = isCraft || entityType === 'station';
  ctx.hostileAggro = !!(bits & FACT.AGGRO);
  ctx.projectileThreat = !!(bits & FACT.THREAT);
  ctx.fieldDriven = !!(bits & FACT.FIELD);
  ctx.physicalInterest = !!(bits & FACT.PHYSICAL);
  const local = measured && pass.measuredLocal >= 0 ? pass.measuredLocal
    : bodyLocalBits(entity, data, runtime, ai, pass.currentSectorId, bands);
  pass.localBits = local;
  ctx.tetherOrAttachment = !!((local & LOCAL_TETHER) | (bits & FACT.TETHER));
  ctx.dockingOrLanding = !!(bits & FACT.DOCK);
  ctx.escortOrFollow = !!(local & LOCAL_ESCORT);
  ctx.hailOrConversation = !!(bits & FACT.HAIL);
  ctx.playerMiningTarget = !!(bits & FACT.MINING);
  ctx.playerScannedAndTracked = !!(bits & FACT.TRACKED);
  ctx.damagedByPlayerUntilT = row?.by ?? -1;
  ctx.damagedPlayerUntilT = row?.player ?? -1;
  const recordBag = pass.recordBag;
  const recId = recordBag ? data.worldRecordId : null;
  const worldRec = recId ? recordBag[recId] : null;
  const scheduledWakeDue = (worldRec ? durableWakeDue(worldRec, simTime) : false)
    || liveWakeDue(entity, simTime, data, ai) != null;
  pass.worldRec = worldRec;
  pass.scheduledWakeDue = scheduledWakeDue;
  ctx.hasItinerary = !!(local & LOCAL_ITINERARY) || scheduledWakeDue;
  ctx.priorSimTier = entity.activity && entity.activity.simTier;
  ctx.graceUntilT = entity.activity && entity.activity.graceUntilT;
  ctx.missionCritical = !!(local & LOCAL_MISSION);
  ctx.missionCriticalResolved = true;
  // With no collision authority the lookahead is computed from the two bodies, so this is
  // never skipped on an empty id set.
  ctx.imminentCollision = measured ? pass.measuredImminent : imminentCollisionFor(pass, entity);
  ctx.aggregateOnly = !!(local & LOCAL_AGGREGATE);
  ctx.dormant = false;
}

/**
 * The pass-wide inputs every classify pass reads first: the camera's glass / submit / prefetch
 * extents, physics reach, and this pass's pin facts. Also publishes the extents on the runtime.
 * Shared by the authoritative pass (classifyWorld) and the lean presentation pass.
 */
function readGeometryInputs(state, runtime, player) {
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
    runtime.physicsReachWu = inputs.reach = physicsReachForGlass(glass, player);
    runtime.prefetchRadiusWu = inputs.prefetchR = residencyPrefetchRadius(speed, cam.zoom, cam.fov, TABLE_SIM_ASPECT, cam.tilt);
    runtime.glassHalfX = glass.halfX;
    runtime.glassHalfZ = glass.halfZ;
    runtime.runwayHalfX = submit.halfX;
    runtime.runwayHalfZ = submit.halfZ;
  }
  if (inputs.changed) inputs.geometry = (inputs.geometry | 0) + 1;
  return inputs;
}

// The worker already evaluated mission, combat and wake pins. The detached
// renderer only owns camera-dependent visibility, including between sim ticks.
const VIEW_FRAMES = new WeakMap();

export function mirroredRenderFrame(state) {
  if (!isActivityPresentationMirror(state)) return null;
  const player = state.entities.get(state.playerId);
  if (!player?.pos || player.workerPinnedExact == null) return null; // pre-publication / legacy transport
  let view = VIEW_FRAMES.get(state);
  if (!view) {
    view = {
      cameraScratch: {},
      frame: { renderGlassIds: new ActivityIdSet(), renderRunwayIds: new ActivityIdSet() },
    };
    VIEW_FRAMES.set(state, view);
  }
  const { renderGlassIds, renderRunwayIds } = view.frame;
  renderGlassIds.clear();
  renderRunwayIds.clear();
  const pass = readGeometryInputs(state, view, player);
  pass.origin = player.pos;
  const list = state.entityList;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false || isPlainBoundBullet(entity)) continue;
    const bands = measureBody(pass, entity);
    const activity = entity.activity || attachStamp(entity, {});
    if (entity.workerPinnedExact != null) activity.pinnedExact = entity.workerPinnedExact;
    if (bands & GLASS) {
      renderGlassIds.add(entity.id);
      activity.presentationTier = PRESENTATION_TIER.R0_GLASS;
    } else if (bands & (SUBMIT | PREFETCH)) {
      renderRunwayIds.add(entity.id);
      activity.presentationTier = PRESENTATION_TIER.R1_RUNWAY;
    } else {
      const type = entity.type;
      activity.presentationTier = type === 'ship' || type === 'drone' || type === 'station'
        ? PRESENTATION_TIER.R2_METADATA : PRESENTATION_TIER.R3_UNLOADED;
    }
  }
  return view.frame;
}

function readClassifyInputs(state, runtime, player, simTime) {
  const inputs = readGeometryInputs(state, runtime, player);
  // All settled bodies see the same pilot move. A change triggers a full
  // spatial sweep, so there is no per-body epoch to allocate or compare.
  const x = player?.pos?.x, z = player?.pos?.z;
  const dx = finite(x) - finite(inputs.x), dz = finite(z) - finite(inputs.z);
  inputs.rebase = simTime < inputs.time || simTime - inputs.time > SETTLED_EPOCH_GAP_S
    || dx * dx + dz * dz > BAND_REBASE_WU * BAND_REBASE_WU;
  inputs.changed ||= inputs.time !== simTime || inputs.x !== x || inputs.z !== z;
  inputs.time = simTime;
  inputs.x = x;
  inputs.z = z;
  inputs.facts = runtime.pinFacts;
  rebuildPinFacts(state, player, runtime, simTime);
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
    // Per-body scratch written by fillClassifyContext.
    dx: 0, dz: 0, d2: 0, visual: 0, bands: 0,
    rebase: false,
    worldRec: null, scheduledWakeDue: false, retainedAi: false, retainedTraffic: false,
    // The recheck's hand-over to the evaluation of the same body.
    measured: null, measuredBands: 0, measuredImminent: false, measuredLocal: -1,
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
  pass.rebase = inputs.rebase;
  pass.player = player;
  pass.playerId = player && player.id;
  // Normalize once per pass: an array authority would otherwise pay an O(ids) includes
  // probe per body in imminentCollisionFor. Set membership is the same observable answer.
  pass.collisionIds = Array.isArray(collisionIds) ? new Set(collisionIds) : collisionIds;
  pass.recordBag = passWorldRecordBag;
  pass.currentSectorId = state.world ? state.world.currentSectorId : undefined;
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
function stampActivityBody(state, runtime, pass, ctx, entity, canWriteWorld) {
  const eid = entity.id;
  const simTime = pass.simTime;
  // A restamped body's previous-life stamp must be gone BEFORE the classify
  // context reads priorSimTier/graceUntilT from it: the new life classifies
  // from its own facts alone and establishes a fresh stamp in applyStamp.
  const discardedStaleStamp = discardStaleActivityStamp(entity);
  fillClassifyContext(runtime, pass, ctx, entity);
  const entityType = entity.type;
  const ai = pass.retainedAi && (entityType === 'ship' || entityType === 'drone');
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
  runtime.classifyMode = 'full';
  runtime.classifyVisits = 0;

  const statics = runtime.physicsStatics;
  const dynamics = runtime.physicsDynamics;
  const counts = runtime.counts;
  const visit = list;
  // Share the collision lookahead published for this pass, including an empty lane.
  const collisionIds = authoritativeCollisionIds(state);
  const pass = fillClassifyPass(state, runtime, player, origin, simTime, inputs, collisionIds);
  // Only a reseed compares the previous membership. Ordinary ticks update
  // the published arrays in place and never maintain a duplicate pair.
  const priorStatics = runtime._staticMembershipDirty ? null : statics.slice();
  const priorDynamics = runtime._dynamicMembershipReset ? [] : dynamics.slice();
  runtime._dynamicMembershipReset = false;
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
  const seedStaticSet = runtime._physicsStaticSet;
  const seedDynamicSet = runtime._physicsDynamicSet;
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
    const eid = entity.id;
    currentEntityIds?.add(eid);
    const stamp = stampActivityBody(state, runtime, pass, ctx, entity, canWriteWorld);
    const scheduledWakeDue = pass.scheduledWakeDue;
    if (isPlainBoundBullet(entity)) {
      // Seed readers need the stamp, but flight already owns this row.
      runtime.activityRecordsById.delete(eid);
      runtime.reasonsById.delete(eid);
      continue;
    }
    countTier(counts, stamp.simTier);
    countPresentation(counts, stamp.presentationTier);
    pushActivityIds(runtime, entity, stamp);
    const rec = ownerEnsureRec(runtime, owner, entity);
    ownerSyncActive(runtime, rec, entity, scheduledWakeDue, state.tick | 0, pass);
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
    rec.s3Mobile = isDormantMobile(entity, stamp.simTier);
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
  const staticAuthorityVersion = entityIndexPhysicsStaticVersion(state);
  if (!priorStatics || staticAuthorityVersion !== runtime._staticAuthorityVersion
    || !sameMembers(priorStatics, statics)) {
    runtime.physicsStaticVersion++;
    runtime._staticAuthorityVersion = staticAuthorityVersion;
    runtime._staticMembershipDirty = false;
  }
  if (!sameMembers(priorDynamics, dynamics)) runtime.physicsDynamicsVersion++;
}

function sameMembers(before, after) {
  if (before.length !== after.length) return false;
  for (let i = 0; i < before.length; i++) if (before[i] !== after[i]) return false;
  return true;
}

// A pending physical passage owns its obstacle's residency, not its outcome. Derive the demand
// before quiet/same-tick caches so job release, passage, control transfer, restore and sector exit
// cannot leave a saved or stale pin.
function refreshTallyClearance(state, runtime) {
  const tallyBody = pendingTallyClearanceBody(state);
  if (tallyBody !== (runtime.tallyClearanceBody || null)) {
    const prior = runtime.tallyClearanceBody;
    runtime.tallyClearanceBody = tallyBody;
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
//   - spawn / retire / type change, queued by core's spawn and remove paths (activityJournal.js) and discharged at the next ensure — so a mid-tick spawn still gets its first
//     AI/traffic/wake update and its physics lane on the same tick it spawned;
//   - a pin fact naming it appearing, vanishing or expiring (fact-bit diff, incl. damage
//     pins, gyre corridor and tally body), a requested reclassify, a physics-interest
//     withdrawal or a forced partition refresh;
//   - a wake falling due (stamp / data / AI / world-record nextEventAtT);
//   - a glass, runway, prefetch or near-band crossing, or an imminent collision;
//   - its type, physics body, local mission/tether/escort bits or the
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

// Seed and incremental admission keep one membership Set per ordered array.
// Removals compact once per pass. An entity that actually leaves and rejoins
// a partition keeps its new tail position and loses only the old occurrence.
function changePhysicsMembership(runtime, entity, partition, adding) {
  if (!partition) return;
  const fixed = partition === 1;
  const members = fixed ? runtime._physicsStaticSet : runtime._physicsDynamicSet;
  if (adding) {
    if (members.has(entity)) return;
    members.add(entity);
    (fixed ? runtime.physicsStatics : runtime.physicsDynamics).push(entity);
  } else {
    if (!members.delete(entity)) return;
    const pending = fixed ? runtime._pendingStaticRemovals : runtime._pendingDynamicRemovals;
    pending.set(entity, (pending.get(entity) || 0) + 1);
  }
  if (fixed) {
    runtime.physicsStaticVersion++;
    runtime._staticMembershipDirty = true;
  } else runtime.physicsDynamicsVersion++;
}

function compactPendingLane(list, pending, stats) {
  if (stats) stats.totalVisits = (stats.totalVisits | 0) + list.length;
  let write = 0;
  for (let read = 0; read < list.length; read++) {
    const entity = list[read];
    const stale = pending.get(entity) || 0;
    if (stale > 0) {
      if (stale === 1 && pending.size === 1) {
        // No more holes. Move the contiguous suffix without probing each body.
        list.copyWithin(write, read + 1);
        list.length -= read + 1 - write;
        return;
      }
      if (stale === 1) pending.delete(entity);
      else pending.set(entity, stale - 1);
      continue;
    }
    if (write !== read) list[write] = entity;
    write++;
  }
  list.length = write;
}

/** Apply every removal requested during this pass, in one order-preserving sweep per lane. */
function flushPendingLaneRemovals(runtime) {
  const stats = runtime.owner?.stats;
  const dynamicPending = runtime._pendingDynamicRemovals;
  if (dynamicPending?.size) {
    compactPendingLane(runtime.physicsDynamics, dynamicPending, stats);
    dynamicPending.clear();
  }
  const staticPending = runtime._pendingStaticRemovals;
  if (staticPending?.size) {
    compactPendingLane(runtime.physicsStatics, staticPending, stats);
    staticPending.clear();
  }
}

function changeMembership(runtime, rec, adding) {
  const { id, simTier, presentationTier, s3Mobile } = rec;
  const delta = adding ? 1 : -1;
  countTier(runtime.counts, simTier, delta);
  countPresentation(runtime.counts, presentationTier, delta);
  const visibility = presentationTier === PRESENTATION_TIER.R0_GLASS ? runtime.glassIds
    : presentationTier === PRESENTATION_TIER.R1_RUNWAY ? runtime.runwayIds : null;
  if (visibility) {
    if (adding) visibility.add(id);
    else visibility.delete(id);
  }
  const list = ownerTierList(runtime, simTier);
  if (adding) insertTierId(list, id);
  else removeTierId(list, id);
  if (s3Mobile) runtime.s3MobileCount = Math.max(0, runtime.s3MobileCount + delta);
}

function ownerUnpublish(runtime, rec) {
  if (rec.published !== true) return;
  rec.published = false;
  changeMembership(runtime, rec, false);
  changePhysicsMembership(runtime, rec.entity, rec.partition, false);
}

function ownerPublish(runtime, rec, entity, stamp, partition) {
  const { simTier, presentationTier } = stamp;
  const s3Mobile = isDormantMobile(entity, simTier);
  if (rec.published && rec.simTier === simTier && rec.presentationTier === presentationTier
    && rec.partition === partition && rec.s3Mobile === s3Mobile) return;
  // A tier change alone cannot move a wall. Keep the solver's admission
  // order for dynamic bodies and let the index forward geometry revisions.
  const retainStatic = rec.published && rec.partition === 1 && partition === 1
    && rec.bodyRef === entity.physicsBody && rec.type === entity.type;
  if (rec.published) {
    changeMembership(runtime, rec, false);
    if (!retainStatic) changePhysicsMembership(runtime, entity, rec.partition, false);
  }
  rec.simTier = simTier;
  rec.presentationTier = presentationTier;
  rec.partition = partition;
  rec.s3Mobile = s3Mobile;
  rec.published = true;
  changeMembership(runtime, rec, true);
  if (!retainStatic) changePhysicsMembership(runtime, entity, partition, true);
}

/** Forget a record: bucket out, maps out, and (unless the id already has a new occupant) its prune-sweep entries. */
function removeActive(list, entity, stats) {
  // indexOf scans until found (roster-sized worst case): charge the full list
  // length so mass retirement cannot hide this search from totalVisits.
  if (stats) stats.totalVisits = (stats.totalVisits | 0) + list.length;
  const index = list.indexOf(entity);
  if (index >= 0) list.splice(index, 1);
}

function ownerRetire(runtime, owner, rec, idReused) {
  if (rec._aiTick === owner.lastTick) removeActive(runtime.activeAiEntities, rec.entity, owner.stats);
  if (rec._trafficTick === owner.lastTick) removeActive(runtime.activeTrafficEntities, rec.entity, owner.stats);
  const occupant = owner.owners.get(rec.id);
  const reused = idReused === true || (occupant !== undefined && occupant !== rec);
  ownerUnpublish(runtime, rec);
  owner.records.delete(rec.entity);
  rec.gone = true;
  if (rec.parked) owner.parked.delete(rec);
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
    if (rec.life === occupantLifeOf(entity) && rec.id === entity.id) return rec;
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
  rec = {
    entity, id: entity.id, life: occupantLifeOf(entity), type: entity.type, stamp: null,
    bodyRef: entity.physicsBody, published: false, simTier: null, presentationTier: null,
    partition: 0, s3Mobile: false, settled: false, bands: 0, keys: [], has: 0,
    wakeAtT: Infinity, imminent: false, localBits: 0,
    queued: 0,
    order: ++owner.order, gone: false, parked: false, quietUntil: -1, quietReach: -1,
    restX: 0, restZ: 0, restRadius: 0, restVisual: 0, pieceListed: false,
    _aiTick: -999999, _trafficTick: -999999,
  };
  owner.records.set(entity, rec);
  owner.awake.push(rec);
  owner.owners.set(entity.id, rec);
  owner.stats.spawns++;
  return rec;
}

// A catch-up move during the evaluation invalidates the geometry just read.
function armSettle(pass, rec, entity, stamp, imminent, scheduledWakeDue) {
  rec.settled = false;
  if (!stamp || !stamp.pins || entity.isPlayer === true || entity.id === pass.playerId) return;
  if (scheduledWakeDue === true) return;
  if (!(stamp.graceUntilT < 0)) return;
  const { dx, dz } = pass;
  if (finite(entity.pos?.x) - pass.origin.x !== dx || finite(entity.pos?.z) - pass.origin.z !== dz) return;
  rec.bands = pass.bands;
  rec.imminent = imminent;
  rec.wakeAtT = stamp.nextEventAtT;
  rec.localBits = pass.localBits;
  marginRetainStats.armed++;
  rec.settled = true;
}

// Direct pin writes still count between full sweeps. A shot-only append
// can ignore rock pins after checking deadlines, but never a due wake.
function ownerRecDirty(runtime, pass, rec, entity, simTime, checkShared, shotsOnly = false) {
  const stamp = entity.activity;
  if (isDue(rec.wakeAtT, simTime)) return true;
  if (checkShared) {
    if (!rec.settled || pass.rebase || entity.physicsBody !== rec.bodyRef
        || !stamp || stamp !== rec.stamp || stamp.nextEventAtT !== rec.wakeAtT
        || !(stamp.graceUntilT < 0) || entity.type !== rec.type
        || entity.isPlayer === true || entity.id === pass.playerId) return true;
  } else if (stamp && stamp.nextEventAtT !== rec.wakeAtT && isDue(stamp.nextEventAtT, simTime)) return true;

  const data = entity.data || EMPTY_FACT_BAG;
  const has = recheckBits(rec, data);
  if (has & HAS_WAKE && isDue(data.nextEventAtT, simTime)) return true;
  const ai = ownerAiRecord(entity, has & HAS_AI ? data : EMPTY_FACT_BAG);
  if (ai && (isDue(ai.nextEventAtT, simTime) || isDue(ai.activity?.nextEventAtT, simTime))) return true;
  const recId = has & HAS_RECORD ? data.worldRecordId : null;
  if (recId && pass.recordBag) {
    const wake = pass.recordBag[recId]?.nextEventAtT;
    if (Number.isFinite(wake) && ((checkShared && wake !== rec.wakeAtT)
        || (wake >= 0 && simTime >= wake))) return true;
  }
  if (shotsOnly && !ai && entity.type === 'asteroid') return false;
  if (checkShared) {
    // The fact ledger queues threat changes and both damage expiries by id.
    // Geometry can change without a writer event. Compare the outcomes,
    // including a contact that persists across several ticks of a fight.
    const bands = measureBody(pass, entity, has & HAS_ENVELOPE ? data : EMPTY_FACT_BAG);
    const imminent = imminentCollisionFor(pass, entity);
    if (bands !== rec.bands || imminent !== rec.imminent) {
      handOver(pass, entity, bands, imminent, -1);
      return true;
    }
    pass.retainedAi = ai !== null;
    pass.retainedTraffic = !!(has & HAS_TRAFFIC && data.trafficRole);
  }
  if (!rec.settled) return false;
  const local = bodyLocalBits(entity, data, runtime, ai, pass.currentSectorId, rec.bands, has);
  if (local === rec.localBits) return false;
  if (checkShared) handOver(pass, entity, rec.bands, rec.imminent, local);
  return true;
}

function handOver(pass, entity, bands, imminent, local) {
  pass.measured = entity;
  pass.measuredBands = bands;
  pass.measuredImminent = imminent;
  pass.measuredLocal = local;
}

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
  fillClassifyContext(runtime, pass, vctx, entity);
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
 * can reach it, and take it off the list this pass walks until he has. The journal and
 * core/fixedWalls.js wake it by name, and a camera change wakes every wall at once.
 * A settled loose piece that lies still leaves the walked list by the same arithmetic. Nobody
 * announces a change to a loose piece, so each pass asks it one short question and wakes it on
 * any answer but exactly as it was left.
 */
const QUIET_MIN_WU = 1, QUIET_WAKE_ALL_WU = 1e6, QUIET_SOON_WU = 200;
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

/** Reads the offset the shared check just measured. Returns false when the pilot can already reach the record. */
function parkRecord(owner, pass, rec, piece) {
  const { quiet } = owner;
  const x = Math.abs(pass.dx), z = Math.abs(pass.dz), visual = pass.visual;
  const d = Math.sqrt(pass.d2);
  const { glass, submit } = pass;
  const travel = quiet.travel - QUIET_MIN_WU;
  rec.quietUntil = travel + Math.min(
    Math.abs(Math.max(x - glass.halfX - visual, z - glass.halfZ - visual)),
    Math.abs(Math.max(x - submit.halfX - visual, z - submit.halfZ - visual)),
    Math.abs(d - pass.prefetchR - visual),
    Math.abs(d - Math.sqrt(pass.enter2)),
    Math.abs(d - Math.sqrt(pass.exit2)),
  );
  rec.quietReach = travel + d - Math.max(0, finite(rec.entity.radius)) - pass.playerRadius;
  if (!(rec.quietUntil > quiet.travel && rec.quietReach > quiet.reach)) return false;
  rec.parked = true;
  owner.parked.add(rec);
  if (!piece && !isFar(quiet, rec)) owner.soon.push(rec);
  return true;
}

function isFar(quiet, rec) { return rec.quietUntil > quiet.horizon && rec.quietReach > quiet.horizon; }

/** Back on the walked list, at its old place: the order of that list is simulation order. */
function wakeWall(owner, rec) {
  if (!rec?.parked) return;
  rec.parked = false;
  owner.parked.delete(rec);
  const { awake } = owner;
  let lo = 0, hi = awake.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (awake[mid].order < rec.order) lo = mid + 1; else hi = mid; }
  awake.splice(lo, 0, rec);
}

const STILL_REFUSES = HAS_WAKE | HAS_AI | HAS_TRAFFIC;

// A still piece counts as at rest when the solver sleeps it, or when its tier keeps it outside the solver.
function pieceAsleepOrOutside(entity) {
  if (entity.physicsSleeping === true) return true;
  const stamp = entity.activity;
  return !!stamp && !isExactTier(stamp.simTier);
}

function canParkPiece(pass, rec, entity) {
  const type = entity.type;
  if (type !== 'asteroid' && type !== 'wreck' && type !== 'payload' && type !== 'debris' && type !== 'pickup') return false;
  if (!rec.settled || rec.imminent) return false;
  if (pass.retainedAi || pass.retainedTraffic) return false;
  if (!(rec.wakeAtT < 0)) return false;
  if ((rec.has & STILL_REFUSES) !== 0) return false;
  const vel = entity.vel;
  if (!vel || vel.x !== 0 || vel.z !== 0) return false;
  if (!entity.pos) return false;
  return pieceAsleepOrOutside(entity);
}

// The short question for a parked piece. Any doubtful answer means changed, so the ordinary visit decides.
function pieceUnchanged(runtime, pass, rec) {
  if (pass.rebase) return false;
  const entity = rec.entity;
  if (!entity || entity.alive === false) return false;
  if (entity.id !== rec.id || entity.type !== rec.type || entity.physicsBody !== rec.bodyRef) return false;
  if (rec.life !== occupantLifeOf(entity)) return false;
  const pos = entity.pos;
  const vel = entity.vel;
  if (!pos || !vel) return false;
  if (pos.x !== rec.restX || pos.z !== rec.restZ || vel.x !== 0 || vel.z !== 0) return false;
  if (!pieceAsleepOrOutside(entity)) return false;
  if (entity.radius !== rec.restRadius) return false;
  const stamp = entity.activity;
  if (!stamp || stamp !== rec.stamp || stamp.nextEventAtT !== rec.wakeAtT || !(stamp.graceUntilT < 0)) return false;
  const data = entity.data || EMPTY_FACT_BAG;
  const hasBefore = rec.has;
  const has = recheckBits(rec, data);
  if (has !== hasBefore) return false;
  if ((has & HAS_ENVELOPE) && entityPresenceRadius(entity, data) !== rec.restVisual) return false;
  if ((has & HAS_RECORD) && pass.recordBag) {
    const wake = pass.recordBag[data.worldRecordId]?.nextEventAtT;
    if (Number.isFinite(wake) && wake !== rec.wakeAtT) return false;
  }
  const flags = entity.flags;
  if ((has & (HAS_TETHER | HAS_ESCORT | HAS_ITINERARY | HAS_FOUNDRY | HAS_MISSION)) !== 0
    || flags?.tethered || flags?.missionPinned || entity === runtime.tallyClearanceBody) {
    if (bodyLocalBits(entity, data, runtime, null, pass.currentSectorId, rec.bands, has) !== rec.localBits) return false;
  } else if (rec.localBits !== 0) return false;
  return true;
}

/** Only walls he can reach before `horizon` wait in `soon` for the next pass. Parked pieces are asked each pass further down. */
function wakeWalls(runtime, owner, pass, boundary) {
  const { quiet, parked, soon } = owner;
  if (!visitFixedWallMarks(quiet.marks, (entity) => wakeWall(owner, owner.records.get(entity)))) {
    for (const rec of parked) wakeWall(owner, rec);
  }
  quiet.marks = fixedWallMarks();
  const reach = Math.max(quiet.travel, quiet.reach);
  if (!(reach < quiet.horizon)) {
    quiet.horizon = reach + QUIET_SOON_WU;
    soon.length = 0;
    for (const rec of parked) if (!rec.pieceListed && !isFar(quiet, rec)) soon.push(rec);
  }
  let kept = 0;
  for (let i = 0; i < soon.length; i++) {
    const rec = soon[i];
    if (!rec.parked) continue;
    if (rec.quietUntil > quiet.travel && rec.quietReach > quiet.reach) soon[kept++] = rec;
    else wakeWall(owner, rec);
  }
  soon.length = kept;
  const pieces = owner.pieces;
  let pieceKept = 0;
  for (let i = 0; i < pieces.length; i++) {
    const rec = pieces[i];
    if (rec.gone || !rec.parked) {
      rec.pieceListed = false;
      continue;
    }
    if (!(rec.quietUntil > quiet.travel && rec.quietReach > quiet.reach) || !pieceUnchanged(runtime, pass, rec)) {
      wakeWall(owner, rec);
      rec.pieceListed = false;
      continue;
    }
    pieces[pieceKept++] = rec;
    if (boundary) {
      const stamp = rec.stamp;
      if (stamp) {
        stamp.lastObservedT = pass.simTime;
        if (isExactTier(stamp.simTier)) stamp.lastExactT = pass.simTime;
      }
    }
  }
  pieces.length = pieceKept;
}

function verifyParkedWalls(runtime, owner, pass) {
  for (const rec of owner.parked) {
    const entity = rec.entity;
    if (rec.pieceListed) {
      if (ownerRecDirty(runtime, pass, rec, entity, pass.simTime, true)) {
        verifyFail(entity, `piece ${rec.id} at rest`, true, false);
      }
    } else if (entity.physicsBody !== rec.bodyRef || !canPark(entity)) {
      verifyFail(entity, `wall ${rec.id} at rest`, true, false);
    }
    verifyOwnerSettled(runtime, pass, entity, entity.activity);
  }
}

function canPark(entity) {
  if (entity.type !== 'station' || !isWallAtRest(entity)) return false;
  const d = entity.data;
  return !d.propRole && !d.masslineTetherable && !d.dockable;
}

function ownerSyncActive(runtime, rec, entity, scheduledWakeDue, tick, pass) {
  const ai = pass.retainedAi, traffic = pass.retainedTraffic;
  if (!ai && !traffic && rec._aiTick !== tick && rec._trafficTick !== tick) return;
  const wake = scheduledWakeDue || ownerViewNeedsWake(entity, pass.simTime);
  if (ai && wake) {
    if (rec._aiTick !== tick) { runtime.activeAiEntities.push(entity); rec._aiTick = tick; }
  } else if (rec._aiTick === tick) {
    removeActive(runtime.activeAiEntities, entity, runtime.owner?.stats);
    rec._aiTick = -1;
  }
  if (traffic && wake) {
    if (rec._trafficTick !== tick) { runtime.activeTrafficEntities.push(entity); rec._trafficTick = tick; }
  } else if (rec._trafficTick === tick) {
    removeActive(runtime.activeTrafficEntities, entity, runtime.owner?.stats);
    rec._trafficTick = -1;
  }
}

// Same-tick changes are published once per output list when the change
// actually happens. Earlier changes stay visible to consumers later in the step.
function ownerEvaluate(state, runtime, owner, pass, ctx, rec, entity, canWriteWorld, force = false) {
  const entityType = entity.type;
  runtime.classifyVisits++;
  owner.stats.evaluated++;
  const stamp = stampActivityBody(state, runtime, pass, ctx, entity, canWriteWorld);
  const scheduledWakeDue = pass.scheduledWakeDue === true;
  const imminent = ctx.imminentCollision === true;
  let partition = entity._physicsPartition;
  const forcePart = force || rec.bodyRef !== entity.physicsBody
    || rec.type !== entityType || (partition !== 0 && partition !== 1 && partition !== 2);
  if (forcePart) partition = refreshPhysicsPartition(entity);
  ownerPublish(runtime, rec, entity, stamp, partition);
  rec.stamp = stamp;
  rec.life = occupantLifeOf(entity);
  rec.type = entityType;
  rec.bodyRef = entity.physicsBody;
  armSettle(pass, rec, entity, stamp, imminent, scheduledWakeDue);
  ownerSyncActive(runtime, rec, entity, scheduledWakeDue, state.tick | 0, pass);
}

// Keep the per-body loop independent of the producer journal and roster
// reconciliation. A clean pass supplies a snapshot of candidates, otherwise
// new lives appended to the live order are visited in this same walk.
function sweepOwnerRecords(state, runtime, owner, pass, ctx, records, occupancy, boundary, sharedCheck, canWriteWorld) {
  const { stats, passNo, forceParts: forcePartIds } = owner;
  const select = records === owner.candidates;
  const simTime = pass.simTime;
  const tick = state.tick | 0;
  let visits = 0, settled = 0;
  if (CLASSIFY_VERIFY && boundary) verifyParkedWalls(runtime, owner, pass);
  const visit = (rec) => {
    if (select && owner.records.get(rec.entity) !== rec) return;
    visits++;
    const entity = rec.entity;
    if (!entity || entity.alive === false || entity.id !== rec.id
      || (occupancy && occupancy.get(rec.id) !== entity)) {
      ownerRetire(runtime, owner, rec, false);
      return;
    }
    if (rec.life !== occupantLifeOf(entity)) {
      // Restamped body: replace the stale admitted record with the current
      // life instead of evaluating (or retaining) the previous life's stamp.
      ownerRetire(runtime, owner, rec, false);
      if (isPlainBoundBullet(entity)) return;
      const fresh = ownerEnsureRec(runtime, owner, entity);
      fresh.queued = passNo;
      if (select) ownerEvaluate(state, runtime, owner, pass, ctx, fresh, entity, canWriteWorld);
      return; // walk mode: the appended record is reached later in this iteration
    }
    if (entity.type === 'projectile' && isPlainBoundBullet(entity)) {
      // The same life acquired a flight row after activity admission.
      ownerRetire(runtime, owner, rec, false);
      return;
    }
    const force = (forcePartIds.size > 0 && forcePartIds.has(rec.id))
      || (!boundary && rec.bodyRef !== entity.physicsBody);
    const dirty = force || rec.queued === passNo
      || ownerRecDirty(runtime, pass, rec, entity, simTime, sharedCheck);
    if (dirty) {
      ownerEvaluate(state, runtime, owner, pass, ctx, rec, entity, canWriteWorld, force);
    } else {
      settled++;
      if (boundary) {
        if (CLASSIFY_VERIFY) {
          verifyOwnerSettled(runtime, pass, entity, entity.activity);
          marginRetainStats.verified++;
        }
        const stamp = entity.activity;
        if (stamp) {
          stamp.lastObservedT = simTime;
          if (isExactTier(stamp.simTier)) stamp.lastExactT = simTime;
        }
        if (rec.settled && !rec.imminent && canPark(entity)) parkRecord(owner, pass, rec, false);
        else if (canParkPiece(pass, rec, entity)) {
          if (parkRecord(owner, pass, rec, true)) {
            rec.restX = entity.pos.x;
            rec.restZ = entity.pos.z;
            rec.restRadius = entity.radius;
            rec.restVisual = (rec.has & HAS_ENVELOPE) ? entityPresenceRadius(entity) : 0;
            if (!rec.pieceListed) {
              rec.pieceListed = true;
              owner.pieces.push(rec);
            }
          }
        } else if (pass.retainedAi || pass.retainedTraffic) {
          ownerSyncActive(runtime, rec, entity, false, tick, pass);
        }
      }
    }
  };
  // Records appended mid-sweep are visited at the end. Those which left or went to rest drop off the walked list.
  let kept = 0;
  for (let recIndex = 0; recIndex < records.length; recIndex++) {
    const rec = records[recIndex];
    if (!rec.gone) visit(rec);
    if (!select && !rec.gone && !rec.parked) records[kept++] = rec;
  }
  if (!select) records.length = kept;
  stats.recordVisits += visits;
  stats.totalVisits += visits;
  stats.settled += settled;
  stats.quiet += owner.parked.size;
  if (boundary) marginRetainStats.retained += settled;
}

function runActivityOwnerPass(state, runtime, owner, boundary) {
  const tick = state.tick | 0;
  const list = state.entityList || [];
  const player = state.playerId != null && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const origin = player && player.pos ? player.pos : { x: 0, z: 0 };
  const simTime = Number.isFinite(state.simTime) ? state.simTime : tick / 60;
  const inputs = readClassifyInputs(state, runtime, player, simTime);
  const collisionIds = authoritativeCollisionIds(state);
  const pass = fillClassifyPass(state, runtime, player, origin, simTime, inputs, collisionIds);
  if (boundary) {
    beginActivityOutputs(runtime);
    runtime.classifyVisits = 0;
  }
  advanceQuietWalls(owner, pass, inputs);
  wakeWalls(runtime, owner, pass, boundary);
  const ctx = prepareClassifyContext(runtime, player, simTime, origin, inputs.reach, inputs.facts);
  const canWriteWorld = !PRESENTATION_MIRRORS.has(state.entities);

  // Stamp the live record once at the write side. A sweep reads that flag
  // directly instead of hashing each body id. A later admission (including
  // an id recycled in this pass) always queues its own fresh record.
  const passNo = ++owner.passNo;
  let queued = 0;
  const journalAdd = id => {
    if (id == null) return;
    const rec = owner.owners.get(id);
    if (rec) {
      if (rec.queued === passNo) return;
      rec.queued = passNo;
      wakeWall(owner, rec);
    }
    queued++;
  };
  const journalSink = { add: journalAdd };

  // Pin facts naming bodies: only ids whose fact entry moved need a fresh evaluation.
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
  const entities = typeof state.entities?.get === 'function' ? state.entities : null;
  const idHasOccupant = id => !entities || entities.get(id) != null;
  if (runtime.forcePartitionIds?.size) {
    for (const id of runtime.forcePartitionIds) if (idHasOccupant(id)) { forcePartIds.add(id); journalAdd(id); }
    runtime.forcePartitionIds.clear();
  }
  if (runtime.requestedReclassifyIds.size) {
    for (const id of runtime.requestedReclassifyIds) if (idHasOccupant(id)) journalAdd(id);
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
  let journalUncovered = owner.journalUncoveredPending === true;
  owner.journalUncoveredPending = false;
  const pendingJournal = owner.journal.length ? owner.journal : EMPTY_OWNER_JOURNAL;
  owner.candidates.length = 0;
  let shotsOnly = queued === 0;
  if (pendingJournal.length) owner.journal = [];
  // Every id any entry touched. After the drain, each touched id's CURRENT
  // occupant must be accounted for (valid record under its current life, or
  // a live flight row); otherwise the tick is uncovered and discovery below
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
    if (cause !== 'spawn' || body.type !== 'projectile' || byId) shotsOnly = false;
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
        if (occupant === body && body.alive !== false && !isPlainBoundBullet(body)) {
          ownerEnsureRec(runtime, owner, body);
          journalAdd(id);
        }
      }
      continue;
    }
    // A stale note can never displace the current occupant of a recycled ID.
    if (isPlainBoundBullet(body)) {
      if (body.id !== id || occupant !== body || !namesCurrentLife) continue;
      if (rec) ownerRetire(runtime, owner, rec, false);
      if (byId && byId.entity !== body) { ownerRetire(runtime, owner, byId, true); journalAdd(id); }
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
    const admitted = ownerEnsureRec(runtime, owner, body);
    if (shotsOnly) owner.candidates.push(admitted);
    journalAdd(id);
  }
  for (const id of touchedIds) {
    const occ = entities ? entities.get(id) : null;
    if (!occ || occ.alive === false) continue; // vacant, or a corpse whose retirement is the accounting
    const occRec = owner.records.get(occ);
    if (occRec && occRec.id === id && occRec.life === occupantLifeOf(occ)) continue;
    if (isPlainBoundBullet(occ) && !owner.owners.has(id)) continue;
    journalUncovered = true;
  }

  // Core sends every admission and retirement above. Its regular list operations preserve
  // laneEpoch, while repairing the index after a foreign write changes it. A rebuilt
  // roster needs discovery even when a departing body and a new one kept the same count.
  const membershipNow = entityIndexVersion(state);
  const membershipChanged = membershipNow !== owner.lastMembership || list.length !== owner.lastListLength;
  const index = state.entityIndex;
  let releasedShot = false;
  for (const body of owner.unclaimed) {
    owner.stats.totalVisits++;
    if ((!entities || entities.get(body.id) === body) && !owner.records.has(body)) {
      releasedShot = true;
      break;
    }
  }
  owner.unclaimed.length = 0;
  // A same-size replacement can evade the count check below. Only IDs which
  // lost a body since the last boundary can now name a different occupant.
  // Plain maps (including presentation mirrors) have no mutation history.
  const vacated = entities instanceof EntityRoster ? entities.vacatedIds : null;
  const checkAll = boundary || membershipChanged || journalUncovered;
  const checkedOccupancy = entities && (checkAll || vacated?.size === 0);
  let occupancyMismatch = false;
  if (checkAll && entities) {
    const ids = vacated || owner.owners;
    owner.stats.totalVisits += ids.size;
    for (const id of ids.keys()) {
      const rec = owner.owners.get(id);
      if (!rec) continue;
      const occupant = entities.get(id);
      if (occupant === rec.entity) continue;
      ownerRetire(runtime, owner, rec, occupant !== undefined);
      occupancyMismatch = true;
    }
    vacated?.clear();
  }
  const rosterMismatch = owner.records.size + owner.boundShots !== list.length;
  const covered = membershipChanged && canWriteWorld && !rosterMismatch
    && index && index === owner.sourceIndex && index.laneEpoch === owner.sourceEpoch
    && entityIndexFresh(state);
  const forceDiscovery = journalUncovered || occupancyMismatch || releasedShot || (boundary && rosterMismatch);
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
    const before = queued;
    for (let i = 0; i < candidates.length; i++) {
      const entity = candidates[i];
      if (!entity || entity.alive === false || entity.id == null) continue;
      if (entities && entities.get(entity.id) !== entity) continue;
      // A body bound since admission no longer needs an activity record.
      if (isPlainBoundBullet(entity)) {
        const stray = owner.records.get(entity);
        if (stray) ownerRetire(runtime, owner, stray, false);
        continue;
      }
      const existing = owner.records.get(entity);
      if (existing) {
        if (existing.life === occupantLifeOf(entity) && existing.id === entity.id) continue;
        ownerRetire(runtime, owner, existing, false); // stale-life record: replaced by the ensure below
      }
      ownerEnsureRec(runtime, owner, entity);
      journalAdd(entity.id);
    }
    if (profile) {
      profile.scans++;
      profile.visits += candidates.length;
      profile.candidates += queued - before;
      getSimStepProfiler().record('activity.unstampedMembershipScan', nowNs() - start);
    }
  }
  owner.lastMembership = membershipNow;
  owner.sourceIndex = index;
  owner.sourceEpoch = index?.laneEpoch;
  owner.lastListLength = list.length;

  const stats = owner.stats;
  const sharedCheck = boundary || inputs.changed || journalUncovered;
  const select = !sharedCheck && pendingJournal.length > 0;
  const records = select ? owner.candidates : owner.awake;
  if (select && !(shotsOnly && covered && !forceDiscovery && vacated)) {
    // The journal already collected the new records in a pure shot append.
    // Mixed passes also sample direct writes, including same-tick AI pins.
    records.length = 0;
    stats.totalVisits += owner.awake.length;
    for (const rec of owner.awake) {
      if (rec.queued !== passNo) {
        const entity = rec.entity;
        if (rec.gone || !entity || entity.alive === false || entity.id !== rec.id
          || (!checkedOccupancy && entities && entities.get(rec.id) !== entity)
          || !ownerRecDirty(runtime, pass, rec, entity, simTime, false, shotsOnly)) continue;
        rec.queued = passNo;
      }
      records.push(rec);
    }
  }
  sweepOwnerRecords(state, runtime, owner, pass, ctx, records, checkedOccupancy ? null : entities,
    boundary, sharedCheck, canWriteWorld);
  owner.candidates.length = 0;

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
  owner.awake.length = owner.soon.length = owner.pieces.length = 0;
  owner.parked.clear();
  owner.owners.clear();
  owner.boundShots = 0;
  owner.unclaimed.length = 0;
  owner.journal = [];
  owner.journalUncoveredPending = false;
  owner.seeded = true;
  owner.sectorId = state.world ? state.world.currentSectorId : undefined;
  owner.listRef = state.entityList || null;
  owner.roster = state.entities;
  if (owner.roster instanceof EntityRoster) owner.roster.vacatedIds.clear();
  owner.lastMembership = entityIndexVersion(state);
  owner.sourceIndex = state.entityIndex;
  owner.sourceEpoch = state.entityIndex?.laneEpoch;
  owner.lastListLength = (state.entityList || []).length;
  owner.lastTick = state.tick | 0;
  owner.facts.clear();
  classifyWorld(state, runtime, owner);
  owner.reseeds++;
  owner.seedVisits += runtime.classifyVisits;
  // Classification already excluded bound shots. Rebuild in tier and ID
  // order without copying or editing any tier list during traversal.
  owner.records.clear();
  owner.awake.length = 0;
  for (const ids of [runtime.exactIds, runtime.nearIds, runtime.abstractIds, runtime.dormantIds]) {
    ids.sort((a, b) => a - b);
    for (const id of ids) {
      const rec = owner.owners.get(id);
      if (!rec) continue;
      rec.order = ++owner.order;
      owner.records.set(rec.entity, rec);
      owner.awake.push(rec);
    }
  }
  owner.collisionPrev = new Set();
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
    || owner.sectorId !== sectorId || tick < owner.lastTick || owner.listRef !== list || owner.roster !== state.entities;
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
  } else {
    // Boot, restore, sector transition or clock reset.
    runtime.ready = false;
    const scanProfile = unstampedScanProfile;
    const classifyStart = scanProfile ? nowNs() : 0;
    seedActivityOwner(state, runtime, owner);
    // Seeding can retire plain bullets through membership changes; land those deferred lane
    // removals before the seed branch publishes scalars or returns the runtime.
    flushPendingLaneRemovals(runtime);
    if (scanProfile) getSimStepProfiler().record('activity.classifyWorld', nowNs() - classifyStart);
    runtime.physicsInterestWithdrawals?.clear();
    runtime.requestedReclassifyIds.clear();
    if (runtime.forcePartitionIds) runtime.forcePartitionIds.clear();
  }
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

// Same rule as pushActivityIds: a dormant (or aggregate) body that can move itself.
function isDormantMobile(entity, tier) {
  if (tier === SIM_TIER.S0_EXACT || tier === SIM_TIER.S1_NEAR || tier === SIM_TIER.S2_ABSTRACT) return false;
  const type = entity.type;
  return type !== 'station' && type !== 'projectile' && dormantBodyCanMove(entity);
}

// For unclassified births and diagnostic callers, use the same owner as the
// worker. Mirror registration prevents journal, catch-up and world writes.
export function maintainPresentationActivity(state) {
  const runtime = ensureActivityClassified(state);
  if (!runtime || !isActivityPresentationMirror(state)) return runtime;
  // Rendering can temporarily admit a promoted id. Expire it next publication.
  if (runtime.runwayIds.size !== runtime.counts.r1 || runtime.glassIds.size !== runtime.counts.r0) {
    const owners = runtime.owner.owners;
    for (const id of runtime.runwayIds) {
      if (owners.get(id)?.presentationTier !== PRESENTATION_TIER.R1_RUNWAY) runtime.runwayIds.delete(id);
    }
    for (const id of runtime.glassIds) {
      if (owners.get(id)?.presentationTier !== PRESENTATION_TIER.R0_GLASS) runtime.glassIds.delete(id);
    }
  }
  runtime.classifyMode = runtime.classifyMode === 'full' ? 'lean-reseed' : 'lean';
  return runtime;
}

export function getLeanPresentationActivityStats(state) {
  const owner = RUNTIMES.get(state)?.owner;
  if (!owner || !isActivityPresentationMirror(state)) return null;
  const { stats } = owner;
  return { ...stats, evaluated: stats.evaluated + owner.seedVisits, records: owner.records.size,
    passes: owner.passNo + owner.reseeds, reseeds: owner.reseeds };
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
  runtime._dynamicMembershipReset = true;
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
    const liveDue = liveWakeDue(entity, simTime, data, ownerAiRecord(entity, data));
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
