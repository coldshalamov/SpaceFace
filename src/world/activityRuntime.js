// World-owned activity pass. Classifies every live entity once per tick, then
// names the Rapier/AI active set. Does not despawn, hide, or reroll identities.
// Visibility never equals death; pins and physics-reach decide fidelity.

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
  COLLISION_LOOKAHEAD_S,
  DEFAULT_GRACE_S,
  NEAR_ENTER_PAD_WU,
  NEAR_EXIT_PAD_WU,
  PHYSICS_SAFETY_PAD_WU,
  PRESENTATION_TIER,
  SIM_TIER,
  classifyActivity,
  entityPresenceRadius,
  physicsReachWu,
  resolveSimTier,
  PIN_REASON,
} from './activityClassification.js';
import { hasActiveSpatialHash, queryNearbyEntities } from '../core/spatialQuery.js';
import { hasNearWorkSlot, shouldOwnerThink } from '../core/activityScheduler.js';
import { getSimStepProfiler, nowNs } from '../core/simStepProfiler.js';
import { ballisticDrift, consumeScheduledWorldWake } from './worldCatchup.js';
import {
  captureEntityRecord,
  ensureWorldRecords,
  entityIsDurableCandidate,
  upsertRecord,
} from './worldRecords.js';
import { registerEntityWorldRecordId } from './livingWorldViews.js';
import { simCoreFlag } from '../core/simCoreFlags.js';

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

function durableWakeDue(record, simTime) {
  return record && dueAt(record.nextEventAtT, simTime) != null;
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
  const glass = simGlassHalfExtentsFromState(state);
  const player = originEntity || null;
  const speed = Math.max(
    TABLE_REFERENCE_SPEED_WU,
    finite(player && player.maxSpeed),
  );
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
  };
}

function ensureRuntime(state) {
  let runtime = RUNTIMES.get(state);
  if (!runtime) {
    runtime = {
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
      // One record owns the stable pins and last published signature for each live id.
      activityRecordsById: new Map(),
      currentEntityIds: new Set(),
      frame: null,
      seenEntityIds: new Set(),
      classifyVisits: 0,
      classifyMode: 'full',
      radiusScratch: [],
      classifyEmptyFallback: [],
      unstampedScratch: [],
      classifyOutScratch: [],
      classifySeenScratch: new Set(),
      requestedReclassifyIds: new Set(),
      forcePartitionIds: new Set(),
      // Incremental activity owner (fh2-perf-classify): seeded by one full pass, then
      // maintained by spawn/retire/type/pin/wake/cell events instead of a per-tick rebuild.
      owner: null,
      lastLiveCount: 0,
      // Prune-sweep bookkeeping (D130): the activity-record prune walks every historical id on
      // every classify. Nothing can have become prunable unless sanctioned membership moved —
      // spawn/remove both bump the entity index version — so a steady membership skips the
      // sweep outright. `pruneSweeps` counts actual sweeps for the focused fixture.
      pruneSweeps: 0,
      _lastPruneMembership: undefined,
      _lastPruneLiveCount: -1,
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

function catchUpEntity(entity, rec, simTime, runtime) {
  if (!entity || !entity.pos) return;
  if (entity.type === 'projectile' || entity.type === 'fx') return;
  if (entity.alive === false) return;
  const dt = simTime - finite(rec.lastExactT, -1);
  if (!(dt > 0)) return;
  const next = ballisticDrift(entity.pos, entity.vel, entity.rot, entity.angVel, dt);
  entity.pos.x = next.pos.x;
  entity.pos.z = next.pos.z;
  // This in-place pos write bumps no index version — the shelved-discovery cell map would
  // keep the member in its stale cell until the audit pass. Mark partition-0 members so each
  // classify pass envelope-tests them directly until the next map rebuild folds them back in.
  if (runtime && entity._physicsPartition !== 1 && entity._physicsPartition !== 2) {
    const moved = runtime.shelvedDiscoveryMoved || (runtime.shelvedDiscoveryMoved = new Set());
    moved.add(entity);
  }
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

function imminentCollisionFor(player, entity, ids) {
  if (!player || !entity || entity.id === player.id || !player.pos || !entity.pos) return false;
  if (ids && (typeof ids.has === 'function' ? ids.has(entity.id) : Array.isArray(ids) && ids.includes(entity.id))) {
    return true;
  }
  const rpx = finite(entity.pos.x) - finite(player.pos.x);
  const rpz = finite(entity.pos.z) - finite(player.pos.z);
  const radius = Math.max(0, finite(entity.radius)) + Math.max(0, finite(player.radius));
  const d2 = rpx * rpx + rpz * rpz;
  const c = d2 - radius * radius;
  if (c <= 0) return true;
  const rvx = finite(entity.vel && entity.vel.x) - finite(player.vel && player.vel.x);
  const rvz = finite(entity.vel && entity.vel.z) - finite(player.vel && player.vel.z);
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

function makeStamp(classified, simTime) {
  return {
    simTier: classified.simTier,
    presentationTier: classified.presentationTier,
    nextEventAtT: classified.nextEventAtT != null ? classified.nextEventAtT : -1,
    pins: classified.pins,
    pinnedExact: classified.pinnedExact,
    lastExactT: simTime,
    lastObservedT: simTime,
    graceUntilT: -1,
  };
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

function publishActivityChange(runtime, id, record, stamp, pinsChanged) {
  if (!pinsChanged
    && record.simTier === stamp.simTier
    && record.presentationTier === stamp.presentationTier
    && record.nextEventAtT === stamp.nextEventAtT
    && record.pinnedExact === stamp.pinnedExact) return;

  const signature = `${stamp.simTier}|${stamp.presentationTier}|${stamp.nextEventAtT}|${stamp.pinnedExact ? 1 : 0}|${stamp.pins.join(',')}`;
  if (record.signature !== signature) runtime.changedIds.push(id);
  record.simTier = stamp.simTier;
  record.presentationTier = stamp.presentationTier;
  record.nextEventAtT = stamp.nextEventAtT;
  record.pinnedExact = stamp.pinnedExact;
  record.signature = signature;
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

function applyStamp(entity, classified, simTime, runtime, canWriteWorld) {
  let rec = entity.activity;
  if (!rec) {
    rec = makeStamp(classified, simTime);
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
      catchUpEntity(entity, rec, simTime, runtime);
    }
    rec.lastExactT = simTime;
    rec.graceUntilT = -1;
  }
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

function rebuildPinFacts(state, player, facts, simTime) {
  const playerId = player && player.id;
  const cache = facts._cache || (facts._cache = {
    playerId: null,
    targetId: null,
    miningId: null,
    dockId: null,
    hailId: null,
    trackedSignal: null,
    attachments: null,
    events: null,
    eventsLen: -1,
    damageExpiry: Infinity,
  });

  // Cheap scalar pins first — needed both for the cache key and for callers this tick.
  let nextTargetId = null;
  let nextMiningId = null;
  let nextDockId = null;
  let nextHailId = null;
  // The mining beam's lock lives on the player RECORD (state.player.miningTargetId —
  // written by mining.js _setLockTargetId), not on the player entity's .data.
  if (state.player && state.player.miningTargetId != null) {
    nextMiningId = state.player.miningTargetId;
  }
  const intentPins = playerIntentPins(state, player, facts._intentPinsScratch);
  nextTargetId = intentPins.targetId;
  nextDockId = intentPins.dockId;
  nextHailId = intentPins.hailId;
  const signalState = state && state.signalInvestigation;
  const trackedSignal = signalState && signalState.trackedId;
  const attachments = state && state.combat && state.combat.attachments && state.combat.attachments.byId;
  const events = state && state.combat && state.combat.trace && Array.isArray(state.combat.trace.events)
    ? state.combat.trace.events
    : null;
  const eventsLen = events ? events.length : 0;

  facts.targetId = nextTargetId;
  facts.miningId = nextMiningId;
  facts.dockId = nextDockId;
  facts.hailId = nextHailId;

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
  }

  const damageStillValid = !(Number.isFinite(cache.damageExpiry) && simTime >= cache.damageExpiry);
  const damageChanged = !damageStillValid || cache.events !== events || cache.eventsLen !== eventsLen;

  const changed = (
    cache.playerId !== playerId
    || cache.targetId !== nextTargetId
    || cache.miningId !== nextMiningId
    || cache.dockId !== nextDockId
    || cache.hailId !== nextHailId
    || cache.trackedSignal !== trackedSignal
    || cache.attachments !== attachments
    || damageChanged
    || !setMatchesList(facts.aggro, aggroScratch, facts._setMatchScratch)
    || !setMatchesList(facts.tracked, trackedScratch, facts._setMatchScratch)
    || !setMatchesList(facts.tether, tetherScratch, facts._setMatchScratch)
    || !setMatchesList(facts.projectileThreat, threatScratch, facts._setMatchScratch)
    || !setMatchesList(facts.fieldDriven, fieldScratch, facts._setMatchScratch)
  );

  if (changed) {
    facts.tether.clear();
    for (let i = 0; i < tetherScratch.length; i++) facts.tether.add(tetherScratch[i]);
    facts.aggro.clear();
    for (let i = 0; i < aggroScratch.length; i++) facts.aggro.add(aggroScratch[i]);
    facts.projectileThreat.clear();
    for (let i = 0; i < threatScratch.length; i++) facts.projectileThreat.add(threatScratch[i]);
    facts.tracked.clear();
    for (let i = 0; i < trackedScratch.length; i++) facts.tracked.add(trackedScratch[i]);
    facts.fieldDriven.clear();
    for (let i = 0; i < fieldScratch.length; i++) facts.fieldDriven.add(fieldScratch[i]);

    if (damageChanged) {
      facts.damagedByPlayerUntil.clear();
      facts.damagedPlayerUntil.clear();
      if (events && playerId != null) {
        const tick = state.tick | 0;
        const untilT = simTime + DAMAGE_PIN_S;
        const start = Math.max(0, events.length - 48);
        for (let i = events.length - 1; i >= start; i--) {
          const event = events[i];
          if (!event) continue;
          const eventTick = Number.isInteger(event.tick) ? event.tick : tick;
          if (tick - eventTick > RECENT_DAMAGE_TICKS) break;
          if (event.kind && event.kind !== 'damage.routed' && event.kind !== 'damage') continue;
          if (event.attackerId === playerId && event.targetId != null) {
            facts.damagedByPlayerUntil.set(event.targetId, untilT);
            facts.aggro.add(event.targetId);
          }
          if (event.targetId === playerId && event.attackerId != null) {
            facts.damagedPlayerUntil.set(event.attackerId, untilT);
            facts.aggro.add(event.attackerId);
          }
        }
      }
      let damageExpiry = Infinity;
      if (facts.damagedByPlayerUntil.size || facts.damagedPlayerUntil.size) {
        damageExpiry = simTime + DAMAGE_PIN_S;
        for (const until of facts.damagedByPlayerUntil.values()) {
          if (Number.isFinite(until) && until < damageExpiry) damageExpiry = until;
        }
        for (const until of facts.damagedPlayerUntil.values()) {
          if (Number.isFinite(until) && until < damageExpiry) damageExpiry = until;
        }
      }
      cache.damageExpiry = damageExpiry;
    }

    facts._revision = (facts._revision | 0) + 1;
    cache.playerId = playerId;
    cache.targetId = nextTargetId;
    cache.miningId = nextMiningId;
    cache.dockId = nextDockId;
    cache.hailId = nextHailId;
    cache.trackedSignal = trackedSignal;
    cache.attachments = attachments;
    cache.events = events;
    cache.eventsLen = eventsLen;
  }
}

function countTier(counts, tier, d = 1) {
  const bump = (key) => { counts[key] = d >= 0 ? counts[key] + d : Math.max(0, counts[key] + d); };
  if (tier === SIM_TIER.S0_EXACT) bump('s0');
  else if (tier === SIM_TIER.S1_NEAR) bump('s1');
  else if (tier === SIM_TIER.S2_ABSTRACT) bump('s2');
  else if (tier === SIM_TIER.S4_AGGREGATE) bump('s4');
  else bump('s3');
}

function countPresentation(counts, tier, d = 1) {
  const bump = (key) => { counts[key] = d >= 0 ? counts[key] + d : Math.max(0, counts[key] + d); };
  if (tier === PRESENTATION_TIER.R0_GLASS) bump('r0');
  else if (tier === PRESENTATION_TIER.R1_RUNWAY) bump('r1');
  else if (tier === PRESENTATION_TIER.R2_METADATA) bump('r2');
  else bump('r3');
}

// SIM-WASTE-1: a dormant body that cannot move under its own power because it has no dynamic
// body (a fixed set piece, a gate, a landmark) cannot change its own tier inside the two-step
// Swarm stride, so it must not suspend the whole reuse. A dynamic body — even one at rest or
// asleep — can be hit, tethered or thrown between passes and must keep the per-pass
// classification (measured: excluding at-rest payloads let tethered pods miss physics admission).
function dormantBodyCanMove(entity) {
  if (!simCoreFlag('swarmClassifyInertStride')) return true;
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

/**
 * Sanctioned membership for the rescan is the entity-index classifiableVersion:
 * every membership move except bare projectile churn. When it is unchanged no
 * new classifiable ids exist — live projectiles reach the visit through the
 * projectiles lane, not this walk — and the incremental classifier must not
 * rescan the fat list just to prove that. A missing index cannot skip — raw
 * entityList edits have no cheap change signal.
 */
export function skipUnstampedRescan(membershipVersion, lastMembershipVersion) {
  return Number.isFinite(membershipVersion)
    && membershipVersion === lastMembershipVersion;
}

/**
 * Ask the next classify pass to re-stamp an entity that may sit outside the incremental visit
 * set (for example a far ambient patrol that a law dispatch just enlisted). Without the request
 * the actor keeps its shelved tier until the player-side discovery walk reaches it — physics-
 * unmaterialized hulls are invisible to the spatial-hash radius query and only the walk's
 * discovery disc can pick them up on its own.
 */
export function requestActivityReclassify(state, entity, options = null) {
  const runtime = state && RUNTIMES.get(state);
  if (!runtime || !entity || entity.id == null) return;
  runtime.requestedReclassifyIds.add(entity.id);
  // Same-life physical publication/withdrawal is an immediate authority boundary,
  // including loading and minimal owners without an entity index. The incremental
  // owner now discharges it by reclassifying (and re-partitioning) this one body at
  // the next ensure instead of forcing a whole-world pass; before the owner seeds,
  // the seed pass visits every body anyway. Ordinary owner wake requests keep their
  // existing next-classify cadence through requestedReclassifyIds above.
  if (options?.physicsPublication === true) {
    (runtime.forcePartitionIds || (runtime.forcePartitionIds = new Set())).add(entity.id);
    runtime._staticMembershipDirty = true;
    clearEarlyQuietClassifyLatch(runtime);
    if (runtime._rockVisitRetain) { runtime._rockVisitRetain.primed = false; runtime._rockVisitRetain.framePrimed = false; }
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

// W125 hitches F1 — the discovery authority's shelved-member index. The hash query only
// sees last pass's physics lanes; partition-0 in-list members (abstract/dormant tiers and
// unstamped gap entities) were rediscoverable only through the O(list) branch walk. They
// are position-stable between stamp transitions — the republish is the sole catch-up/mover
// seam for them — so a coarse cell map over partition-0 members answers the disc query in
// O(cells + candidates). The walk remains the cold build and a periodic audit:
// CLASSIFY_DISCOVERY_AUDIT_EVERY bounds how long a silent pos write on a shelved member
// can stall rediscovery, and membership/partition movement forces an immediate rebuild.
const CLASSIFY_DISCOVERY_CELL_WU = 2048;
const CLASSIFY_DISCOVERY_AUDIT_EVERY = 8;
let unstampedScanProfile = null;

export function setUnstampedClassifyScanProfile(counters) {
  unstampedScanProfile = counters;
}

function selectClassifyEntities(state, runtime, list, origin, reach, discoverWu) {
  if (!runtime.ready || runtime.seenEntityIds.size === 0) {
    return { mode: 'full', entities: list };
  }
  if (!(state && state.runtime && state.runtime.profileId === 'production')) {
    return { mode: 'full', entities: list };
  }
  const unstamped = runtime.unstampedScratch || (runtime.unstampedScratch = []);
  unstamped.length = 0;
  if (!skipUnstampedRescan(entityIndexClassifiableVersion(state), runtime.classifiedClassifiableMembership)) {
    const scanProfile = unstampedScanProfile;
    const scanStart = scanProfile ? nowNs() : 0;
    for (let i = 0; i < list.length; i++) {
      const entity = list[i];
      // Entity ids are recycled through state.freeIds, so a live entity can carry an id that
      // seenEntityIds still holds from its previous holder — the end-of-pass cleanup retains it
      // because entities.get(id) answers live. "Unstamped" therefore has to mean the object has
      // no stamp, not merely that its id is new; otherwise the recycled actor is never visited,
      // never enters the owner views or physics dynamics, and drifts inert (D38 wave wasps).
      if (entity && entity.alive !== false
        && (!runtime.seenEntityIds.has(entity.id) || entity.activity == null)) {
        unstamped.push(entity);
      }
    }
    if (scanProfile) {
      const elapsed = nowNs() - scanStart;
      scanProfile.scans++;
      scanProfile.visits += list.length;
      scanProfile.candidates += unstamped.length;
      if (unstamped.length > 48) scanProfile.fullFallbacks++;
      getSimStepProfiler().record('activity.unstampedMembershipScan', elapsed);
    }
    if (unstamped.length > 48) return { mode: 'full', entities: list };
  }

  const out = runtime.classifyOutScratch || (runtime.classifyOutScratch = []);
  out.length = 0;
  const seen = runtime.classifySeenScratch || (runtime.classifySeenScratch = new Set());
  seen.clear();
  const add = (entity) => {
    if (!entity || entity.alive === false || seen.has(entity.id)) return;
    seen.add(entity.id);
    out.push(entity);
  };
  for (let i = 0; i < unstamped.length; i++) add(unstamped[i]);
  // Owner systems can promote a shelved actor mid-tick (a law dispatch enlisting a far ambient
  // patrol is the live case): the incremental visit set would never reach it again, so the
  // request queue forces one re-stamp on the next classify pass.
  if (runtime.requestedReclassifyIds.size) {
    // The validity-margin retain must not republish a body an owner asked to re-stamp.
    const requestedPass = runtime._reclassifyPassIds || (runtime._reclassifyPassIds = new Set());
    for (const id of runtime.requestedReclassifyIds) {
      requestedPass.add(id);
      add(state.entities && state.entities.get(id));
    }
    runtime.requestedReclassifyIds.clear();
  }
  for (let i = 0; i < runtime.exactIds.length; i++) {
    add(state.entities && state.entities.get(runtime.exactIds[i]));
  }
  for (let i = 0; i < runtime.nearIds.length; i++) {
    add(state.entities && state.entities.get(runtime.nearIds[i]));
  }
  for (const id of runtime.pinFacts._gyreThreatScratch || []) add(state.entities?.get(id));
  add(runtime.tallyClearanceBody);
  const projectileIndex = state.entityIndex;
  const projectiles = projectileIndex && projectileIndex.__spacefaceEntityIndexV1
    && projectileIndex.ready === true && Array.isArray(projectileIndex.projectiles)
    ? projectileIndex.projectiles
    : list;
  for (let i = 0; i < projectiles.length; i++) {
    const entity = projectiles[i];
    if (entity && entity.alive !== false && entity.type === 'projectile') add(entity);
  }
  const scratch = runtime.radiusScratch;
  scratch.length = 0;
  const radius = Math.max(0, reach) + NEAR_EXIT_PAD_WU;
  // The classify disc is the same player-centred rect every pass, and the result is consumed as
  // a broad near-superset (never an exact circle). The coherent cache replays last pass's
  // candidates whenever the rect stays in the same cells and membership is unchanged; any
  // spawn/despawn/cell-crossing bumps the version and forces a fresh query, so correctness
  // is identical to an unconditional radius query.
  const classifyHash = state && state.spatialHash;
  if (origin && typeof classifyHash?.queryRadiusCoherent === 'function'
      && hasActiveSpatialHash(classifyHash)) {
    classifyHash.queryRadiusCoherent('activity:classify', origin.x, origin.z, radius, scratch);
  } else {
    queryNearbyEntities(state, origin, radius, scratch, runtime.classifyEmptyFallback);
  }
  for (let i = 0; i < scratch.length; i++) add(scratch[i]);
  // The spatial hash is rebuilt each tick from the PREVIOUS pass's physics set
  // (physics._rebuildSpatialHash -> spatialHashLayersFromState reads runtime.physicsStatics/
  // physicsDynamics). Anything that dropped out of that set — a station or rock shelved to
  // S3/R3 when the player flew past reach — is not in the hash, so the radius query can
  // never find it again no matter how close the player returns. The hash query is therefore
  // only a cache of last pass's neighbourhood; the discovery authority for everything else
  // is the shelved-member cell map below: every live, positioned partition-0 entity whose
  // presence envelope reaches inside the discovery disc (physics reach + exit pad, the
  // residency prefetch radius, or the submit-cull corner — whichever reaches furthest) is
  // re-stamped this pass, exactly as the old O(list) walk stamped them — the walk itself
  // still runs as the cold build and the audit cadence.
  if (origin) {
    const discover = Math.max(0, finite(discoverWu));
    const shelved = runtime.shelvedDiscovery || (runtime.shelvedDiscovery = {
      cells: null,
      maxPresence: 0,
      epoch: -1,
      indexVersion: -1,
      pass: 0,
      walks: 0,
      queries: 0,
    });
    shelved.pass += 1;
    const indexVersion = entityIndexClassifiableVersion(state);
    const auditDue = (shelved.pass % CLASSIFY_DISCOVERY_AUDIT_EVERY) === 0;
    // Only classifiable membership reaches this map — projectile-only churn keeps the
    // version identical and the band query replays. On a real bump, the unstamped scan
    // above already collected every newly added entity, and dead members are skipped by
    // the alive checks, so bucketing just those new entities keeps the cells equivalent
    // until the next epoch change or audit rebuild.
    let incrementalBump = false;
    if (shelved.cells !== null && !auditDue
      && shelved.epoch === PHYSICS_PARTITION_EPOCH
      && shelved.indexVersion !== indexVersion
      && Number.isFinite(indexVersion) && Number.isFinite(shelved.indexVersion)
      && shelved.listRef === list
      && shelved.syncedMembership === runtime.classifiedClassifiableMembership) {
      incrementalBump = true;
      for (let i = 0; i < unstamped.length; i++) {
        const entity = unstamped[i];
        if (!entity || entity.alive === false || !entity.pos) continue;
        if (entity._physicsPartition === 1 || entity._physicsPartition === 2) continue;
        const presence = entityPresenceRadius(entity);
        if (presence > shelved.maxPresence) shelved.maxPresence = presence;
        const key = Math.floor(finite(entity.pos.x) / CLASSIFY_DISCOVERY_CELL_WU) * 131072
          + Math.floor(finite(entity.pos.z) / CLASSIFY_DISCOVERY_CELL_WU);
        let bucket = shelved.cells.get(key);
        if (!bucket) { bucket = new Set(); shelved.cells.set(key, bucket); }
        bucket.add(entity);
      }
      shelved.indexVersion = indexVersion;
    }
    shelved.syncedMembership = indexVersion;
    const stale = !incrementalBump && (shelved.cells === null
      || shelved.epoch !== PHYSICS_PARTITION_EPOCH
      || shelved.indexVersion !== indexVersion
      || auditDue);
    if (stale) {
      shelved.walks += 1;
      const cells = new Map();
      let maxPresence = 0;
      const cellKey = (x, z) => Math.floor(x / CLASSIFY_DISCOVERY_CELL_WU) * 131072
        + Math.floor(z / CLASSIFY_DISCOVERY_CELL_WU);
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        if (!entity || entity.alive === false || !entity.pos) continue;
        let presence = null;
        // Partition 1/2 members ride the physics lanes the hash already sees — only
        // partition-0 members need a cell. Buckets key on pos at build time; the
        // per-candidate test below still reads the entity's live pos, so a member
        // moved inside a stale cell is envelope-tested wherever the query finds it.
        if (entity._physicsPartition !== 1 && entity._physicsPartition !== 2) {
          presence = entityPresenceRadius(entity);
          if (presence > maxPresence) maxPresence = presence;
          const key = cellKey(finite(entity.pos.x), finite(entity.pos.z));
          let bucket = cells.get(key);
          if (!bucket) { bucket = new Set(); cells.set(key, bucket); }
          bucket.add(entity);
        }
        if (seen.has(entity.id)) continue;
        const limit = discover + (presence == null ? entityPresenceRadius(entity) : presence);
        const dx = finite(entity.pos.x) - origin.x;
        const dz = finite(entity.pos.z) - origin.z;
        if (dx * dx + dz * dz <= limit * limit) add(entity);
      }
      shelved.cells = cells;
      shelved.maxPresence = maxPresence;
      shelved.epoch = PHYSICS_PARTITION_EPOCH;
      shelved.indexVersion = indexVersion;
      shelved.listRef = list;
      // The rebuilt cells index every member's live pos — any silent-write marks retire here.
      if (runtime.shelvedDiscoveryMoved) runtime.shelvedDiscoveryMoved.clear();
    } else {
      shelved.queries += 1;
      // The pad carries the largest presence seen at build time, so a big-hulled member
      // parked just outside the disc still lands in the queried cell band before its
      // envelope test decides — same coverage the walk produced.
      const pad = discover + shelved.maxPresence;
      const cx0 = Math.floor((origin.x - pad) / CLASSIFY_DISCOVERY_CELL_WU);
      const cx1 = Math.floor((origin.x + pad) / CLASSIFY_DISCOVERY_CELL_WU);
      const cz0 = Math.floor((origin.z - pad) / CLASSIFY_DISCOVERY_CELL_WU);
      const cz1 = Math.floor((origin.z + pad) / CLASSIFY_DISCOVERY_CELL_WU);
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cz = cz0; cz <= cz1; cz++) {
          const bucket = shelved.cells.get(cx * 131072 + cz);
          if (!bucket) continue;
          for (const entity of bucket) {
            if (!entity || entity.alive === false || !entity.pos || seen.has(entity.id)) continue;
            const limit = discover + entityPresenceRadius(entity);
            const dx = finite(entity.pos.x) - origin.x;
            const dz = finite(entity.pos.z) - origin.z;
            if (dx * dx + dz * dz <= limit * limit) add(entity);
          }
        }
      }
      // Members moved by a silent pos write (catchUp drift) sit in stale cells the band query
      // can't reach — envelope-test them directly until the audit rebuild re-buckets them.
      if (runtime.shelvedDiscoveryMoved) {
        for (const entity of runtime.shelvedDiscoveryMoved) {
          if (!entity || entity.alive === false || !entity.pos || seen.has(entity.id)) continue;
          const limit = discover + entityPresenceRadius(entity);
          const dx = finite(entity.pos.x) - origin.x;
          const dz = finite(entity.pos.z) - origin.z;
          if (dx * dx + dz * dz <= limit * limit) add(entity);
        }
      }
    }
  }
  return { mode: 'incremental', entities: out };
}


/** Bench A/B: production default ON. setClassifyFrameQuietRetainForBench(false) forces per-entity path. */
let CLASSIFY_FRAME_QUIET_RETAIN = true;
export function setClassifyFrameQuietRetainForBench(enabled) {
  CLASSIFY_FRAME_QUIET_RETAIN = enabled !== false;
}
export function getClassifyFrameQuietRetainForBench() {
  return CLASSIFY_FRAME_QUIET_RETAIN !== false;
}

/**
 * Bench A/B: production default ON. Early quiet latch short-circuits classifyWorld before
 * extents / rebuildPinFacts / selectClassify / frame-retain re-arm when the parked frame is
 * already proven stable. Different angle from held selectClassify id-replay (~1.16×) which
 * still paid extents+pinFacts+retain walk.
 */
let CLASSIFY_EARLY_QUIET_LATCH = true;
export function setClassifyEarlyQuietLatchForBench(enabled) {
  CLASSIFY_EARLY_QUIET_LATCH = enabled !== false;
}
export function getClassifyEarlyQuietLatchForBench() {
  return CLASSIFY_EARLY_QUIET_LATCH !== false;
}

/**
 * Bench A/B: production default ON. Flying rock retain republishes a rock stamp when the
 * player is moving but that rock's glass/runway membership, pin bits, sim tier, pose, and
 * pinFacts revision are unchanged — skips resolvePins / classifyActivity / applyStamp /
 * signature. Different angle from parked rock-visit (#127) / frame-retain (#128) / early
 * latch (#138), and from held rock context-only resolvePins (~1.09×).
 */
let CLASSIFY_FLYING_ROCK_RETAIN = true;
export function setClassifyFlyingRockRetainForBench(enabled) {
  CLASSIFY_FLYING_ROCK_RETAIN = enabled !== false;
}
export function getClassifyFlyingRockRetainForBench() {
  return CLASSIFY_FLYING_ROCK_RETAIN !== false;
}

const EMPTY_PIN_REASONS = Object.freeze([]);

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

/**
 * Bench / test A/B for the parked quiet-rock retain (quantised pose key). Production default ON.
 * setClassifyRockVisitRetainForBench(false) makes every parked pass a fresh per-body evaluation,
 * which is the exact full scan the lean presentation pass is compared against.
 */
let CLASSIFY_ROCK_VISIT_RETAIN = true;
export function setClassifyRockVisitRetainForBench(enabled) {
  CLASSIFY_ROCK_VISIT_RETAIN = enabled !== false;
}

/** Rescan while early-latched (0.5 s @ 60 Hz). */
const CLASSIFY_EARLY_QUIET_RESCAN_TICKS = 30;

function retainOnlyExactOwnerEntities(entities) {
  if (!entities || entities.length === 0) return;
  let write = 0;
  for (let i = 0; i < entities.length; i++) {
    const e = entities[i];
    if (e && e.activity && isExactTier(e.activity.simTier)) {
      entities[write++] = e;
    }
  }
  entities.length = write;
}

function tryEarlyQuietClassifyLatch(state, runtime, player, origin) {
  if (CLASSIFY_EARLY_QUIET_LATCH === false) return false;
  const latch = runtime._earlyQuietLatch;
  if (!latch || latch.armed !== true) return false;
  if (!player || !player.pos) return false;
  const pvx = finite(player.vel && player.vel.x);
  const pvz = finite(player.vel && player.vel.z);
  if ((pvx * pvx + pvz * pvz) > 0.25) return false;
  const tick = state.tick | 0;
  if ((tick - (latch.armedTick | 0)) >= CLASSIFY_EARLY_QUIET_RESCAN_TICKS) return false;
  if (latch.originX !== origin.x || latch.originZ !== origin.z) return false;
  const cam = simCamera(state, runtime.cameraScratch);
  if (latch.zoom !== cam.zoom || latch.fov !== cam.fov || latch.tilt !== cam.tilt) return false;
  const membership = entityIndexVersion(state);
  if (latch.membership !== membership) return false;
  const staticAuthority = entityIndexPhysicsStaticVersion(state);
  if (latch.staticAuthority !== staticAuthority) return false;
  const maxSpeed = Math.max(TABLE_REFERENCE_SPEED_WU, finite(player.maxSpeed));
  if (latch.maxSpeed !== maxSpeed) return false;
  // Cheap pin-intent smoke: mining/dock/hail/target flips must wake without waiting for rescan.
  const miningId = state.player && state.player.miningTargetId != null
    ? state.player.miningTargetId : null;
  if (latch.miningId !== miningId) return false;
  const intentPins = playerIntentPins(state, player, runtime.intentPinsScratch);
  if (latch.dockId !== intentPins.dockId) return false;
  if (latch.hailId !== intentPins.hailId) return false;
  if (latch.targetId !== intentPins.targetId) return false;
  // Durable scheduled wake due: cannot stay asleep when an actor's timer expires.
  const simTime = Number.isFinite(state.simTime) ? state.simTime : (tick / 60);
  const bag = state && state.world && state.world.records && state.world.records.byId;
  if (bag) {
    for (const id in bag) {
      if (durableWakeDue(bag[id], simTime)) return false;
    }
  }
  // Pose-key verify (same contract as frame-retain): any visit pose drift wakes so a
  // teleported rock cannot keep a stale glass/runway stamp under the early latch.
  const retain = runtime._rockVisitRetain;
  if (!retain || retain.framePrimed !== true) return false;
  const n = retain.frameVisitCount | 0;
  const ids = retain.frameVisitIds;
  const poseKeys = retain.poseKeys;
  const entities = state.entities;
  if (!entities || typeof entities.get !== 'function' || !Array.isArray(ids) || !poseKeys) {
    return false;
  }
  for (let i = 0; i < n; i++) {
    const id = ids[i];
    const entity = entities.get(id);
    if (!entity || entity.alive === false) return false;
    if (poseKeys.get(id) !== rockPoseRetainKey(entity)) return false;
  }
  runtime.classifyMode = 'early-quiet-latch';
  runtime.classifyVisits = 0;
  runtime.changedIds.length = 0;
  runtime.wakeCandidates.length = 0;
  runtime.wakeTokensById.clear();
  runtime.wakeEventsById.clear();
  runtime.wakeBoundaryTick = -1;
  retainOnlyExactOwnerEntities(runtime.activeAiEntities);
  retainOnlyExactOwnerEntities(runtime.activeTrafficEntities);
  return true;
}

function armEarlyQuietClassifyLatch(state, runtime, player, origin) {
  if (CLASSIFY_EARLY_QUIET_LATCH === false) {
    runtime._earlyQuietLatch = null;
    return;
  }
  if (runtime.wakeCandidates && runtime.wakeCandidates.length > 0) {
    runtime._earlyQuietLatch = null;
    return;
  }
  const cam = simCamera(state, runtime.cameraScratch);
  const intentPins = playerIntentPins(state, player, runtime.intentPinsScratch);
  runtime._earlyQuietLatch = {
    armed: true,
    armedTick: state.tick | 0,
    originX: origin.x,
    originZ: origin.z,
    zoom: cam.zoom,
    fov: cam.fov,
    tilt: cam.tilt,
    membership: entityIndexVersion(state),
    staticAuthority: entityIndexPhysicsStaticVersion(state),
    maxSpeed: Math.max(TABLE_REFERENCE_SPEED_WU, finite(player && player.maxSpeed)),
    miningId: (state.player && state.player.miningTargetId != null)
      ? state.player.miningTargetId : null,
    dockId: intentPins.dockId,
    hailId: intentPins.hailId,
    targetId: intentPins.targetId,
  };
}

function clearEarlyQuietClassifyLatch(runtime) {
  if (runtime && runtime._earlyQuietLatch) runtime._earlyQuietLatch = null;
}

/** Quantize XZ to ~0.25 wu so quiet parked rocks share a stable retain key. */
function rockPoseRetainKey(entity) {
  const pos = entity && entity.pos;
  const x = Math.round(finite(pos && pos.x) * 4);
  const z = Math.round(finite(pos && pos.z) * 4);
  return x * 73856093 + z * 19349663;
}

/**
 * Quiet Ceres near-disc is rock-dominated. When the player is essentially parked,
 * glass/runway extents are unchanged, pinFacts are unchanged, and a rock's quantized
 * pose matches last visit, re-publish the prior stamp into this tick's id lists without
 * re-running classifyActivity + applyStamp + signature. Different angle from the held
 * rock resolvePins / visit-context cuts (~1.09×) — those still paid classify+stamp.
 * Dirty-wake: player speed, origin/extents, pinFacts._revision, per-rock pose, scheduled
 * wake due, first observation, missing stamp/partition.
 */
function rockVisitRetainGlobalsMatch(runtime, origin, glass, submit, prefetchR, facts, player) {
  if (CLASSIFY_ROCK_VISIT_RETAIN === false) return false;
  const retain = runtime._rockVisitRetain;
  if (!retain || retain.primed !== true) return false;
  const pvx = finite(player && player.vel && player.vel.x);
  const pvz = finite(player && player.vel && player.vel.z);
  // Flying / drifting player changes relative glass membership and collision threat.
  if ((pvx * pvx + pvz * pvz) > 0.25) return false;
  return retain.originX === origin.x
    && retain.originZ === origin.z
    && retain.glassHalfX === glass.halfX
    && retain.glassHalfZ === glass.halfZ
    && retain.runwayHalfX === submit.halfX
    && retain.runwayHalfZ === submit.halfZ
    && retain.prefetchR === prefetchR
    && retain.factsRevision === (facts._revision | 0)
    && retain.miningId === facts.miningId;
}

function armRockVisitRetain(runtime, origin, glass, submit, prefetchR, facts) {
  let retain = runtime._rockVisitRetain;
  if (!retain) {
    retain = {
      primed: false,
      framePrimed: false,
      frameVisitCount: 0,
      frameVisitIds: [],
      originX: 0,
      originZ: 0,
      glassHalfX: 0,
      glassHalfZ: 0,
      runwayHalfX: 0,
      runwayHalfZ: 0,
      prefetchR: 0,
      factsRevision: 0,
      miningId: null,
      poseKeys: new Map(),
    };
    runtime._rockVisitRetain = retain;
  }
  retain.primed = true;
  retain.originX = origin.x;
  retain.originZ = origin.z;
  retain.glassHalfX = glass.halfX;
  retain.glassHalfZ = glass.halfZ;
  retain.runwayHalfX = submit.halfX;
  retain.runwayHalfZ = submit.halfZ;
  retain.prefetchR = prefetchR;
  retain.factsRevision = facts._revision | 0;
  retain.miningId = facts.miningId;
  return retain;
}

// Callers only republish a body whose id is already in seenEntityIds, so it is not re-added.
function publishRetainedRockVisit(runtime, entity, stamp, statics, dynamics, counts, currentEntityIds) {
  currentEntityIds?.add(entity.id);
  pushActivityIds(runtime, entity, stamp);
  countTier(counts, stamp.simTier);
  countPresentation(counts, stamp.presentationTier);
  let partition = entity._physicsPartition;
  if (partition !== 0 && partition !== 1 && partition !== 2) {
    partition = refreshPhysicsPartition(entity);
  }
  if (partition === 2) dynamics.push(entity);
  else if (partition === 1) statics.push(entity);
}

/**
 * After #127 per-rock republish, quiet parked frames still cleared and rebuilt every
 * id list / physics partition / glass set. When globals match and every visit entity
 * still has a stable stamp + pose key (rocks and the parked player), keep last tick's
 * lists and skip the clear+visit loop. Dirty-wake: same as rock-visit retain, plus
 * visit-set identity (count/ids) and any non-retainable entity in the disc.
 */
function tryRetainClassifyFrame(runtime, visit, simTime, state) {
  if (CLASSIFY_FRAME_QUIET_RETAIN === false) return false;
  if (runtime.wakeCandidates && runtime.wakeCandidates.length > 0) return false;
  const bag = state && state.world && state.world.records && state.world.records.byId;
  if (bag) {
    for (const id in bag) {
      if (durableWakeDue(bag[id], simTime)) return false;
    }
  }
  const retain = runtime._rockVisitRetain;
  if (!retain || retain.framePrimed !== true) return false;
  const n = visit.length;
  if (n !== (retain.frameVisitCount | 0)) return false;
  const ids = retain.frameVisitIds;
  const poseKeys = retain.poseKeys;
  for (let i = 0; i < n; i++) {
    const entity = visit[i];
    if (!entity || entity.alive === false) return false;
    // A same-life body handoff invalidates this derived partition. Reusing the old
    // whole-frame lists would strand its newly dynamic native body in the static lane.
    const partition = entity._physicsPartition;
    if (partition !== 0 && partition !== 1 && partition !== 2) return false;
    if (ids[i] !== entity.id) return false;
    const stamp = entity.activity;
    if (!stamp || !stamp.simTier || !stamp.presentationTier) return false;
    if (!runtime.seenEntityIds.has(entity.id)) return false;
    if (stamp.graceUntilT >= 0) return false;
    const data = entity.data || {};
    if (dueAt(stamp.nextEventAtT, simTime) != null) return false;
    if (dueAt(data.nextEventAtT, simTime) != null) return false;
    if (poseKeys.get(entity.id) !== rockPoseRetainKey(entity)) return false;
  }
  // Prior lists / counts / glass / runway / physics partitions stay valid.
  runtime.changedIds.length = 0;
  runtime.wakeCandidates.length = 0;
  runtime.wakeTokensById.clear();
  runtime.wakeEventsById.clear();
  runtime.wakeBoundaryTick = -1;
  runtime.classifyVisits = 0;
  runtime.classifyMode = 'frame-retain';
  retainOnlyExactOwnerEntities(runtime.activeAiEntities);
  retainOnlyExactOwnerEntities(runtime.activeTrafficEntities);
  return true;
}

function armClassifyFrameVisit(runtime, visit) {
  const retain = runtime._rockVisitRetain;
  if (!retain) return;
  if (runtime.wakeCandidates && runtime.wakeCandidates.length > 0) {
    retain.framePrimed = false;
    return;
  }
  const n = visit.length;
  let ids = retain.frameVisitIds;
  if (!Array.isArray(ids)) ids = retain.frameVisitIds = [];
  if (ids.length !== n) ids.length = n;
  const poseKeys = retain.poseKeys;
  for (let i = 0; i < n; i++) {
    const entity = visit[i];
    if (!entity) {
      retain.framePrimed = false;
      return;
    }
    ids[i] = entity.id;
    poseKeys.set(entity.id, rockPoseRetainKey(entity));
  }
  retain.frameVisitCount = n;
  retain.framePrimed = true;
}

/** Pre-clear flying frame retain keeps the prior lists if every visitor is still eligible. */
function tryRetainFlyingClassifyFrame(runtime, visit, pass) {
  const { player, glass, submit, prefetchR, facts, simTime } = pass;
  const retain = runtime._rockVisitRetain;
  if (!retain || !retain.poseKeys) return false;
  if ((retain.factsRevision | 0) !== (facts._revision | 0)) return false;
  if (retain.glassHalfX !== glass.halfX || retain.glassHalfZ !== glass.halfZ) return false;
  if (retain.runwayHalfX !== submit.halfX || retain.runwayHalfZ !== submit.halfZ) return false;
  if (retain.prefetchR !== prefetchR) return false;
  const n = visit.length;
  if (n === 0) return false;
  // Visit identity must match the last armed frame exactly. A shrunk/grown disc (player
  // flew far enough that selectClassify dropped rocks) must fall through so stale glass /
  // exact id lists cannot survive under a smaller visit.
  const ids = retain.frameVisitIds;
  if (!Array.isArray(ids) || (retain.frameVisitCount | 0) !== n) return false;
  // Check visit identity and moving craft before evaluating rock geometry and pins.
  // A late moving craft would otherwise discard that work and the fallback would
  // immediately evaluate the same rocks again.
  for (let i = 0; i < n; i++) {
    const entity = visit[i];
    if (!entity || entity.alive === false) return false;
    // A same-life body handoff invalidates this derived partition. Reusing the old
    // whole-frame lists would strand its newly dynamic native body in the static lane.
    const partition = entity._physicsPartition;
    if (partition !== 0 && partition !== 1 && partition !== 2) return false;
    if (ids[i] !== entity.id) return false;
    const type = entity.type;
    if (type === 'asteroid' || type === 'payload') continue;
    // The moving player is always exact and on-glass at the classify origin.
    if (entity.isPlayer === true || (player && entity.id === player.id)) continue;
    const stamp = entity.activity;
    if (!stamp || !stamp.simTier || !stamp.presentationTier) return false;
    if (stamp.graceUntilT >= 0) return false;
    const data = entity.data || {};
    if (dueAt(stamp.nextEventAtT, simTime) != null || dueAt(data.nextEventAtT, simTime) != null) {
      return false;
    }
    if (retain.poseKeys.get(entity.id) !== rockPoseRetainKey(entity)) return false;
  }
  // Every non-craft body must still hold its validity margin (the one retain predicate). Rocks
  // also keep their stable-pose requirement; the loop above already pose-checked the rest.
  // Projectiles keep the identity-only check above: they are never margin-armed.
  for (let i = 0; i < n; i++) {
    const entity = visit[i];
    const type = entity.type;
    if (type === 'ship' || type === 'drone' || type === 'projectile') continue;
    if (entity.isPlayer === true || (player && entity.id === player.id)) continue;
    const stamp = entity.activity;
    if (!stamp) return false;
    const data = entity.data || EMPTY_FACT_BAG;
    if (!marginRetainValid(runtime, pass, entity, type, data, stamp)) return false;
    if ((type === 'asteroid' || type === 'payload')
      && retain.poseKeys.get(entity.id) !== rockPoseRetainKey(entity)) return false;
  }
  if (CLASSIFY_VERIFY) {
    for (let i = 0; i < n; i++) {
      const entity = visit[i];
      const type = entity.type;
      if (type === 'ship' || type === 'drone' || type === 'projectile') continue;
      if (entity.isPlayer === true || (player && entity.id === player.id)) continue;
      verifyMarginRetain(runtime, pass, entity, entity.data || EMPTY_FACT_BAG, entity.activity);
    }
  }
  runtime.changedIds.length = 0;
  runtime.wakeCandidates.length = 0;
  runtime.wakeTokensById.clear();
  runtime.wakeEventsById.clear();
  runtime.wakeBoundaryTick = -1;
  return true;
}

// Validity-margin retain (B1). One retain for every non-craft body: rocks, payloads, wrecks,
// pickups, debris, set-piece and plain stations, beacons, fx, props, gates. A full evaluation
// records the relative pose it classified (body minus player origin), the extents epoch, the
// pin-facts revision and the distance to the nearest edge of every band that evaluation read.
// While the relative pose stays inside that margin, the extents and the facts are unchanged, no
// entity-local pin input moved, no wake is due and no collision is imminent, a full evaluation
// would write the identical stamp, so the body republishes that stamp instead.
// SF_CLASSIFY_VERIFY=1 re-runs the full evaluation for every retained body and throws on any
// difference.
const CLASSIFY_VERIFY = typeof process !== 'undefined' && !!process && !!process.env
  && process.env.SF_CLASSIFY_VERIFY === '1';
// Float slack so rounding in the band tests can never disagree with the recorded margin.
const MARGIN_RETAIN_SLACK_WU = 1e-3;
const LOCAL_TETHER = 1;
const LOCAL_ESCORT = 2;
const LOCAL_MISSION = 4;
const LOCAL_ITINERARY = 8;
const LOCAL_FOUNDRY = 16;
let FACT_UNTIL_T = Infinity;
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

// The mission-critical facts a non-craft body carries itself. Craft add ship/AI terms on top
// (classifyWorld); for every other body this IS the whole MISSION_CRITICAL input.
function bodyMissionCritical(entity, data, runtime) {
  return !!(data.jobId || data.missionId || data.missionTag || data.missionPinned
    || entity === runtime.tallyClearanceBody
    || data.activityActorSlotId
    || (typeof data.activityObjectSlotId === 'string' && /[a-z]/i.test(data.activityObjectSlotId))
    || (entity.flags && entity.flags.missionPinned)
    || data.transitCritical === true
    || data.predationRole || data.freightCustodyPersistence || data.freightCustody);
}

// Entity-local classification inputs that no revision or version tracks; re-read every tick.
function bodyLocalBits(entity, data, runtime) {
  let bits = 0;
  const flags = entity.flags;
  if ((flags && flags.tethered) || data.tethered) bits |= LOCAL_TETHER;
  if (data.escort) bits |= LOCAL_ESCORT;
  if (bodyMissionCritical(entity, data, runtime)) bits |= LOCAL_MISSION;
  if (data.itinerary) bits |= LOCAL_ITINERARY;
  if (data.foundryHallPiece) bits |= LOCAL_FOUNDRY;
  return bits;
}

// Pin inputs a body takes from the pass's pin facts, exactly as classifyWorld fills them into
// the context. FACT_UNTIL_T is set to the latest simTime at which a live damage pin still holds.
function bodyFactBits(eid, facts, playerId, simTime) {
  let bits = 0;
  let until = Infinity;
  if (facts.targetId != null && eid === facts.targetId) bits |= PIN_REASON_BIT[PIN_REASON.CURRENT_TARGET];
  if (facts.dockId != null && eid === facts.dockId) bits |= PIN_REASON_BIT[PIN_REASON.DOCKING_OR_LANDING];
  if (facts.fieldDriven.size > 0 && facts.fieldDriven.has(eid)) bits |= PIN_REASON_BIT[PIN_REASON.FIELD_DRIVEN];
  if (facts.hailId != null && eid === facts.hailId) bits |= PIN_REASON_BIT[PIN_REASON.HAIL_OR_SCRIPTED_CONVERSATION];
  if (facts.aggro.size > 0 && facts.aggro.has(eid)) bits |= PIN_REASON_BIT[PIN_REASON.HOSTILE_AGGRO];
  if (facts.physicalInterest.size > 0 && facts.physicalInterest.has(eid)) {
    bits |= PIN_REASON_BIT[PIN_REASON.PHYSICAL_INTEREST];
  }
  if (playerId != null && eid === playerId) bits |= PIN_REASON_BIT[PIN_REASON.PLAYER];
  if (facts.miningId != null && eid === facts.miningId) bits |= PIN_REASON_BIT[PIN_REASON.PLAYER_MINING_TARGET];
  if (facts.tracked.size > 0 && facts.tracked.has(eid)) bits |= PIN_REASON_BIT[PIN_REASON.PLAYER_SCANNED_AND_TRACKED];
  if (facts.projectileThreat.size > 0 && facts.projectileThreat.has(eid)) {
    bits |= PIN_REASON_BIT[PIN_REASON.PROJECTILE_THREAT];
  }
  if (facts.tether.size > 0 && facts.tether.has(eid)) bits |= PIN_REASON_BIT[PIN_REASON.TETHER_OR_ATTACHMENT_COMPONENT];
  if (facts.damagedByPlayerUntil.size > 0 && facts.damagedByPlayerUntil.has(eid)) {
    const u = finite(facts.damagedByPlayerUntil.get(eid), -1);
    if (u >= 0 && simTime <= u) {
      bits |= PIN_REASON_BIT[PIN_REASON.RECENTLY_DAMAGED_BY_PLAYER];
      if (u < until) until = u;
    }
  }
  if (facts.damagedPlayerUntil.size > 0 && facts.damagedPlayerUntil.has(eid)) {
    const u = finite(facts.damagedPlayerUntil.get(eid), -1);
    if (u >= 0 && simTime <= u) {
      bits |= PIN_REASON_BIT[PIN_REASON.RECENTLY_DAMAGED_PLAYER];
      if (u < until) until = u;
    }
  }
  FACT_UNTIL_T = until;
  return bits;
}

// Euclidean distance from |offset| (adx, adz) to the edge of the axis-aligned box of half
// extents (hx, hz): how far the relative pose can move before the `<=` box test flips.
function boxEdgeDistance(adx, adz, hx, hz) {
  if (adx <= hx && adz <= hz) {
    const ix = hx - adx;
    const iz = hz - adz;
    return ix < iz ? ix : iz;
  }
  const ox = adx > hx ? adx - hx : 0;
  const oz = adz > hz ? adz - hz : 0;
  return Math.sqrt(ox * ox + oz * oz);
}

function newMarginRetainRecord() {
  return {
    ok: false,
    rx: 0.5,
    rz: 0.5,
    m2: 0.5,
    visual: 0.5,
    t: 0.5,
    untilT: 0.5,
    ext: -1,
    rev: -1,
    factBits: 0,
    localBits: 0,
    type: null,
    simTier: null,
    presentationTier: null,
    pins: null,
    pinnedExact: false,
    nextEventAtT: 0.5,
  };
}

/**
 * Arm (or disarm) the retain on a body that just took a full evaluation. Reads the geometry the
 * evaluation used from `pass` (fillClassifyContext). Only arms when a re-evaluation with the same
 * inputs is provably a fixed point: no grace pending, no wake due, no durable record, no traffic
 * owner view, no imminent collision, and the applied tier equals the tier the classifier gives
 * when its own output is the prior.
 */
function armMarginRetain(runtime, pass, entity, data, stamp, activityRecord, imminent) {
  // Disarm first; the record itself is only created below, once the body is about to arm, so
  // bodies that can never arm (projectiles, the player, imminent/woken/owned bodies) allocate
  // nothing and keep their stamp shape.
  let mr = stamp._mr;
  if (mr !== undefined && mr !== null) mr.ok = false;
  if (entity.isPlayer === true || entity.type === 'projectile') return;
  if (imminent === true || pass.scheduledWakeDue === true || pass.worldRec || data.trafficRole) return;
  if (!(stamp.graceUntilT < 0) || stamp.pins !== activityRecord.pins) return;
  const pins = stamp.pins;
  const dist2 = pass.dist2;
  const exactNow = isExactTier(stamp.simTier);
  let next;
  let readsSimBand = false;
  if (pins.length > 0) {
    next = SIM_TIER.S0_EXACT;
  } else if (data.foundryHallPiece) {
    next = SIM_TIER.S1_NEAR;
  } else {
    readsSimBand = true;
    if (exactNow && dist2 <= pass.exitWu * pass.exitWu) next = SIM_TIER.S1_NEAR;
    else if (dist2 <= pass.enterWu * pass.enterWu) next = SIM_TIER.S1_NEAR;
    else if (data.itinerary) next = SIM_TIER.S2_ABSTRACT;
    else next = SIM_TIER.S3_DORMANT;
  }
  if (next !== stamp.simTier) return;
  const nextEventAtT = stamp.nextEventAtT;
  if (!(Number.isFinite(nextEventAtT) && (nextEventAtT >= 0 || nextEventAtT === -1))) return;

  const visual = pass.visual;
  const adx = Math.abs(pass.dx);
  const adz = Math.abs(pass.dz);
  const glass = pass.glass;
  let margin = boxEdgeDistance(adx, adz, glass.halfX + visual, glass.halfZ + visual);
  const dist = Math.sqrt(dist2);
  if (!pass.onGlass) {
    // Presentation falls through to the runway (submit box OR prefetch disc).
    const submit = pass.submit;
    const boxD = boxEdgeDistance(adx, adz, submit.halfX + visual, submit.halfZ + visual);
    const discD = Math.abs((pass.prefetchR + visual) - dist);
    let runwayD;
    if (pass.submitRunway || pass.prefetchKeep) {
      // Stays on the runway while it stays inside either member.
      runwayD = Math.max(pass.submitRunway ? boxD : 0, pass.prefetchKeep ? discD : 0);
    } else {
      runwayD = boxD < discD ? boxD : discD;
    }
    if (runwayD < margin) margin = runwayD;
  }
  if (readsSimBand) {
    const edge = exactNow ? pass.exitWu : pass.enterWu;
    const bandD = Math.abs(edge - dist);
    if (bandD < margin) margin = bandD;
  }
  margin -= MARGIN_RETAIN_SLACK_WU;
  if (!(margin > 0)) return;
  if (mr === undefined || mr === null) {
    mr = newMarginRetainRecord();
    // Non-enumerable: stamps are compared and copied as plain records elsewhere.
    Object.defineProperty(stamp, '_mr', { value: mr, writable: true, enumerable: false, configurable: true });
  }
  const simTime = pass.simTime;
  mr.rx = pass.dx;
  mr.rz = pass.dz;
  mr.m2 = margin * margin;
  mr.visual = visual;
  mr.t = simTime;
  mr.ext = pass.ext;
  mr.rev = pass.rev;
  mr.factBits = bodyFactBits(entity.id, pass.facts, pass.playerId, simTime);
  mr.untilT = FACT_UNTIL_T;
  mr.localBits = bodyLocalBits(entity, data, runtime);
  mr.type = entity.type;
  mr.simTier = stamp.simTier;
  mr.presentationTier = stamp.presentationTier;
  mr.pins = pins;
  mr.pinnedExact = stamp.pinnedExact;
  mr.nextEventAtT = nextEventAtT;
  mr.ok = true;
  marginRetainStats.armed++;
}

/** True when a full evaluation of this non-craft body would write exactly its current stamp. */
function marginRetainValid(runtime, pass, entity, entityType, data, stamp) {
  const mr = stamp._mr;
  if (mr === undefined || mr === null || mr.ok !== true || mr.ext !== pass.ext) return false;
  // Displacement first: it is the check a moving body fails.
  const pos = entity.pos;
  const origin = pass.origin;
  const ddx = (finite(pos && pos.x) - origin.x) - mr.rx;
  const ddz = (finite(pos && pos.z) - origin.z) - mr.rz;
  if (!(ddx * ddx + ddz * ddz < mr.m2)) return false;
  const simTime = pass.simTime;
  if (entityType !== mr.type || entity.isPlayer === true || !(simTime >= mr.t)) return false;
  const nextEventAtT = stamp.nextEventAtT;
  if (stamp.simTier !== mr.simTier || stamp.presentationTier !== mr.presentationTier
    || stamp.pins !== mr.pins || stamp.pinnedExact !== mr.pinnedExact
    || nextEventAtT !== mr.nextEventAtT || !(stamp.graceUntilT < 0)) return false;
  // liveWakeDue, with the stamp term read once (an armed nextEventAtT is finite).
  if (nextEventAtT >= 0 && simTime >= nextEventAtT) return false;
  if (dueAt(data.nextEventAtT, simTime) != null) return false;
  const ai = ownerAiRecord(entity);
  if (ai !== null) {
    if (dueAt(ai.nextEventAtT, simTime) != null) return false;
    const aiActivity = ai.activity && typeof ai.activity === 'object' ? ai.activity : null;
    if (aiActivity && dueAt(aiActivity.nextEventAtT, simTime) != null) return false;
  }
  if (entityPresenceRadius(entity) !== mr.visual) return false;
  if (data.trafficRole) return false;
  const bag = pass.recordBag;
  if (bag && data.worldRecordId && bag[data.worldRecordId]) return false;
  if (bodyLocalBits(entity, data, runtime) !== mr.localBits) return false;
  if (mr.rev !== pass.rev) {
    // The facts revision moves on any change anywhere (combat churns it most ticks); only this
    // body's own fact pins matter.
    if (bodyFactBits(entity.id, pass.facts, pass.playerId, simTime) !== mr.factBits) return false;
    mr.rev = pass.rev;
    mr.untilT = FACT_UNTIL_T;
  }
  if (simTime > mr.untilT) return false;
  const id = entity.id;
  if (!runtime.seenEntityIds.has(id)) return false;
  const requested = runtime.requestedReclassifyIds;
  if (requested.size > 0 && requested.has(id)) return false;
  const requestedPass = runtime._reclassifyPassIds;
  if (requestedPass !== undefined && requestedPass.size > 0 && requestedPass.has(id)) return false;
  const withdrawals = runtime.physicsInterestWithdrawals;
  if (withdrawals && withdrawals.size > 0 && withdrawals.has(entity)) return false;
  if (imminentCollisionFor(pass.player, entity, pass.collisionIds)) return false;
  return true;
}

function verifyFail(entity, what, got, want) {
  throw new Error(`[SF_CLASSIFY_VERIFY] margin retain differs from a full evaluation: id=${entity && entity.id}`
    + ` type=${entity && entity.type} ${what}: retained=${JSON.stringify(got)} full=${JSON.stringify(want)}`);
}

/** SF_CLASSIFY_VERIFY: run the full evaluation for a retained body (no writes) and compare. */
function verifyMarginRetain(runtime, pass, entity, data, stamp) {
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
  fillClassifyContext(runtime, pass, vctx, entity, data, entity.type, false, null);
  if (pass.scheduledWakeDue) verifyFail(entity, 'scheduledWakeDue', false, true);
  const worldRec = pass.worldRec;
  if (worldRec && Number.isFinite(worldRec.nextEventAtT) && worldRec.nextEventAtT !== stamp.nextEventAtT) {
    verifyFail(entity, 'nextEventAtT', stamp.nextEventAtT, worldRec.nextEventAtT);
  }
  if (data.trafficRole) verifyFail(entity, 'trafficRole', null, data.trafficRole);
  const c = classifyActivity(entity, vctx);
  if (isExactTier(stamp.simTier) && !isExactTier(c.simTier)) verifyFail(entity, 'grace', stamp.simTier, c.simTier);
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
  const record = runtime.activityRecordsById.get(entity.id);
  if (!record || record.signature === null || record.simTier !== stamp.simTier
    || record.presentationTier !== stamp.presentationTier || record.nextEventAtT !== stamp.nextEventAtT
    || record.pinnedExact !== stamp.pinnedExact || record.pins !== stamp.pins) {
    verifyFail(entity, 'activityRecord', 'published', record ? record.signature : null);
  }
  marginRetainStats.verified++;
}

/**
 * The full evaluation's inputs for one body: its glass / runway geometry into `pass` scratch and
 * every classifier context field into `ctx`. No writes outside those two objects, so the
 * SF_CLASSIFY_VERIFY re-evaluation runs the same code as the real pass.
 */
function fillClassifyContext(runtime, pass, ctx, entity, data, entityType, isCraft, ai) {
  const eid = entity.id;
  const origin = pass.origin;
  const glass = pass.glass;
  const submit = pass.submit;
  const prefetchR = pass.prefetchR;
  const facts = pass.facts;
  const simTime = pass.simTime;
  const px = finite(entity.pos && entity.pos.x);
  const pz = finite(entity.pos && entity.pos.z);
  const dx = px - origin.x;
  const dz = pz - origin.z;
  const dist2 = dx * dx + dz * dz;
  const visual = entityPresenceRadius(entity);
  const onGlass = Math.abs(dx) <= glass.halfX + visual && Math.abs(dz) <= glass.halfZ + visual;
  const submitRunway = Math.abs(dx) <= submit.halfX + visual && Math.abs(dz) <= submit.halfZ + visual;
  const prefetchKeep = dist2 <= (prefetchR + visual) * (prefetchR + visual);
  const onRunway = submitRunway || prefetchKeep;
  pass.dx = dx;
  pass.dz = dz;
  pass.dist2 = dist2;
  pass.visual = visual;
  pass.onGlass = onGlass;
  pass.submitRunway = submitRunway;
  pass.prefetchKeep = prefetchKeep;
  ctx.visibleOnGlass = onGlass;
  ctx.onGlass = onGlass;
  ctx.onRunway = onRunway;
  ctx.mapOrRadar = isCraft || entityType === 'station';
  ctx.hostileAggro = pass.hasAggro && facts.aggro.has(eid);
  ctx.projectileThreat = pass.hasProjThreat && facts.projectileThreat.has(eid);
  ctx.fieldDriven = pass.hasFieldDriven && facts.fieldDriven.has(eid);
  ctx.physicalInterest = pass.hasPhysInterest && facts.physicalInterest.has(eid);
  ctx.tetherOrAttachment = (pass.hasTether && facts.tether.has(eid))
    || !!(entity.flags && entity.flags.tethered)
    || data.tethered === true;
  ctx.dockingOrLanding = pass.hasDockId && eid === facts.dockId;
  ctx.escortOrFollow = !!(data.escort || (ai && (ai.escort || ai.follow)));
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
  ctx.hasItinerary = !!data.itinerary || scheduledWakeDue;
  ctx.priorSimTier = entity.activity && entity.activity.simTier;
  ctx.graceUntilT = entity.activity && entity.activity.graceUntilT;
  let combatPostured = false;
  let craftMission = false;
  if (isCraft) {
    const currentSectorId = pass.currentSectorId;
    const authoredPresence = data.factionPresence
      && data.factionPresence.source === 'depth-program-k1';
    combatPostured = !!(ai && (ai.combatant === true || ai.engagementTrigger != null
      || ai.huntPlayer === true || ai.forcePlayerTarget === true
      || (ai.activity && ai.activity.kind === 'attack_run')
      || ai.squadId != null));
    const authoredActiveCombat = authoredPresence && ai && ai.passive === false
      && combatPostured;
    const namedAceActor = !!(
      data.namedAceId
      || (data.aceMemory && data.aceMemory.aceId)
      || (ai && ai.namedAceId)
    );
    craftMission = !!((currentSectorId !== undefined && (
      (isRedKiteEntity(entity) && data.homeSectorId === currentSectorId)
      || (data.persistenceOwner === 'palletJack' && data.homeSectorId === currentSectorId)
      || (data.persistenceOwner === 'mothlight' && data.homeSectorId === currentSectorId)
      || (data.persistenceOwner === 'secondRinse' && data.homeSectorId === currentSectorId)
    ))
      || namedAceActor
      || authoredActiveCombat);
  }
  // Every term is a pure read, so the body terms (shared with the margin retain's local check)
  // and the craft/AI terms combine in any order.
  ctx.missionCritical = bodyMissionCritical(entity, data, runtime)
    || craftMission
    || !!(ai && (ai.securityTargetId != null || ai.witnessRole != null
      || ai.predationRole || ai.predationStatus
      || (typeof ai.spawnContext === 'string' && ai.spawnContext.includes('zone_hostile'))));
  ctx.missionCriticalResolved = true;
  // With no collision authority the lookahead is computed from the two bodies, so this is
  // never skipped on an empty id set.
  ctx.imminentCollision = imminentCollisionFor(pass.player, entity, pass.collisionIds);
  ctx.aggregateOnly = entityType === 'ship'
    && !onGlass
    && !submitRunway
    && !data.itinerary
    && !data.named
    && !combatPostured
    && !ctx.missionCritical;
  ctx.dormant = false;
}

/**
 * The pass-wide inputs every classify pass reads first: the camera's glass / submit / prefetch
 * extents, physics reach, and this pass's pin facts. Also publishes the extents on the runtime.
 * Shared by the authoritative pass (classifyWorld) and the lean presentation pass.
 */
function readClassifyInputs(state, runtime, player, simTime) {
  const cam = simCamera(state, runtime.cameraScratch);
  const glass = glassHalfExtents(cam.zoom, cam.fov, TABLE_SIM_ASPECT, cam.tilt);
  const speed = Math.max(
    TABLE_REFERENCE_SPEED_WU,
    finite(player && player.maxSpeed),
  );
  const submit = submitCullHalfExtents(cam.zoom, cam.fov, TABLE_SIM_ASPECT, speed, cam.tilt);
  const prefetchR = residencyPrefetchRadius(speed, cam.zoom, cam.fov, TABLE_SIM_ASPECT, cam.tilt);
  const reach = physicsReachWuFromState(state, player);
  const facts = runtime.pinFacts;
  rebuildPinFacts(state, player, facts, simTime);

  runtime.physicsReachWu = reach;
  runtime.glassHalfX = glass.halfX;
  runtime.glassHalfZ = glass.halfZ;
  runtime.runwayHalfX = submit.halfX;
  runtime.runwayHalfZ = submit.halfZ;
  runtime.prefetchRadiusWu = prefetchR;
  const inputs = runtime._classifyInputs || (runtime._classifyInputs = {
    glass: null, submit: null, prefetchR: 0, reach: 0, facts: null,
  });
  inputs.glass = glass;
  inputs.submit = submit;
  inputs.prefetchR = prefetchR;
  inputs.reach = reach;
  inputs.facts = facts;
  return inputs;
}

/**
 * Fill the per-pass classify scratch (band edges, extents epoch, fact presence flags) that
 * fillClassifyContext, armMarginRetain and marginRetainValid read. Bumps the extents epoch when
 * any band edge moved. Shared by classifyWorld and the lean presentation pass.
 */
function fillClassifyPass(state, runtime, player, origin, simTime, inputs, collisionIds) {
  const glass = inputs.glass;
  const submit = inputs.submit;
  const prefetchR = inputs.prefetchR;
  const reach = inputs.reach;
  const facts = inputs.facts;
  // Extents epoch: every band edge the validity-margin retain measured against moves with these.
  const ext = runtime._marginExtents || (runtime._marginExtents = {
    glassHalfX: NaN, glassHalfZ: NaN, submitHalfX: NaN, submitHalfZ: NaN, prefetchR: NaN, reach: NaN, epoch: 0,
  });
  if (ext.glassHalfX !== glass.halfX || ext.glassHalfZ !== glass.halfZ
    || ext.submitHalfX !== submit.halfX || ext.submitHalfZ !== submit.halfZ
    || ext.prefetchR !== prefetchR || ext.reach !== reach) {
    ext.glassHalfX = glass.halfX;
    ext.glassHalfZ = glass.halfZ;
    ext.submitHalfX = submit.halfX;
    ext.submitHalfZ = submit.halfZ;
    ext.prefetchR = prefetchR;
    ext.reach = reach;
    ext.epoch++;
  }
  const passWorldRecordBag = state.world && state.world.records && state.world.records.byId;
  const pass = runtime._classifyPass || (runtime._classifyPass = {
    origin: null, glass: null, submit: null, prefetchR: 0, reach: 0, enterWu: 0, exitWu: 0,
    simTime: 0, facts: null, rev: 0, ext: 0, player: null, playerId: null, collisionIds: null,
    recordBag: null, currentSectorId: undefined,
    hasAggro: false, hasProjThreat: false, hasFieldDriven: false, hasPhysInterest: false,
    hasTether: false, hasTracked: false, hasDmgBy: false, hasDmgPlayer: false,
    hasDockId: false, hasHailId: false, hasMiningId: false,
    // Per-body scratch written by fillClassifyContext.
    dx: 0, dz: 0, dist2: 0, visual: 0, onGlass: false, submitRunway: false, prefetchKeep: false,
    worldRec: null, scheduledWakeDue: false,
  });
  pass.origin = origin;
  pass.glass = glass;
  pass.submit = submit;
  pass.prefetchR = prefetchR;
  pass.reach = reach;
  pass.enterWu = Math.max(0, finite(reach)) + NEAR_ENTER_PAD_WU;
  pass.exitWu = Math.max(0, finite(reach)) + NEAR_EXIT_PAD_WU;
  pass.simTime = simTime;
  pass.facts = facts;
  pass.rev = facts._revision | 0;
  pass.ext = ext.epoch;
  pass.player = player;
  pass.playerId = player && player.id;
  pass.collisionIds = collisionIds;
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
  const firstActivityObservation = !runtime.seenEntityIds.has(eid);
  runtime.seenEntityIds.add(eid);
  fillClassifyContext(runtime, pass, ctx, entity, data, entityType, isCraft, ai);
  const worldRec = pass.worldRec;
  const scheduledWakeDue = pass.scheduledWakeDue;
  if (scheduledWakeDue) runtime.wakeCandidates.push(entity);

  const classified = classifyActivity(entity, ctx);
  const priorTier = entity.activity && entity.activity.simTier;
  let activityRecord = runtime.activityRecordsById.get(entity.id);
  if (!activityRecord) {
    activityRecord = { pins: [], simTier: null, presentationTier: null,
      nextEventAtT: null, pinnedExact: null, signature: null };
    runtime.activityRecordsById.set(entity.id, activityRecord);
  }
  const pinsChanged = updateActivityPins(activityRecord.pins, classified.pins);
  classified.pins = activityRecord.pins;
  const stamp = applyStamp(entity, classified, simTime, runtime, canWriteWorld);
  if (worldRec && Number.isFinite(worldRec.nextEventAtT)) {
    stamp.nextEventAtT = worldRec.nextEventAtT;
  }
  if (isExactTier(priorTier) && !isExactTier(stamp.simTier)) {
    if (canWriteWorld) captureDematerialized(state, entity, simTime, stamp.simTier);
    if (ai) runtime.activityTransitionAiEntities.push(entity);
  }
  if (firstActivityObservation && ai && !isExactTier(stamp.simTier)) {
    const intent = (entity.data && entity.data.intent) || entity.intent;
    if (intent && (intent.fire === true || intent.fireGroup != null)) {
      runtime.initialInactiveAiEntities.push(entity);
    }
  }
  if (activityRecord.signature === null) runtime.reasonsById.set(entity.id, stamp.pins);
  publishActivityChange(runtime, entity.id, activityRecord, stamp, pinsChanged);
  return stamp;
}

function classifyWorld(state, runtime) {
  const list = state.entityList || [];
  const player = state.playerId != null && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const origin = player && player.pos ? player.pos : { x: 0, z: 0 };
  // Early quiet latch: parked + prior frame-retain proven → skip extents / pinFacts /
  // selectClassify / retain re-arm. Wakes on move, camera, membership, pin intent, rescan.
  if (tryEarlyQuietClassifyLatch(state, runtime, player, origin)) return;
  const simTime = Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0) / 60;
  const inputs = readClassifyInputs(state, runtime, player, simTime);
  const glass = inputs.glass;
  const submit = inputs.submit;
  const prefetchR = inputs.prefetchR;
  const reach = inputs.reach;
  const facts = inputs.facts;

  // The incremental visit set must be able to rediscover anything whose footprint could
  // matter to this pass: inside physics reach (plus the near exit pad), inside the
  // residency prefetch disc, or inside the submit-cull corner. The widest of those is the
  // discovery radius; entityPresenceRadius then keeps big-hulled bodies (a station's dock
  // envelope) discoverable while their centre is still outside it.
  const discoverWu = Math.max(
    reach + NEAR_EXIT_PAD_WU,
    prefetchR,
    Math.hypot(submit.halfX, submit.halfZ),
  );

  if (runtime._reclassifyPassIds) runtime._reclassifyPassIds.clear();
  const selection = selectClassifyEntities(state, runtime, list, origin, reach, discoverWu);
  runtime.classifyMode = selection.mode;
  runtime.classifyVisits = 0;

  const statics = runtime.physicsStatics;
  const dynamics = runtime.physicsDynamics;
  const counts = runtime.counts;
  const visit = selection.entities;
  // Share the collision lookahead published for this pass, including an empty lane.
  const collisionIds = authoritativeCollisionIds(state);
  const pass = fillClassifyPass(state, runtime, player, origin, simTime, inputs, collisionIds);
  // Hoist parked-frame retain eligibility once; rocks then only pay a pose-key map hit.
  const rockRetainFrame = rockVisitRetainGlobalsMatch(
    runtime, origin, glass, submit, prefetchR, facts, player,
  );
  const rockRetain = rockRetainFrame ? runtime._rockVisitRetain : null;
  // Full-frame retain AFTER #127: when every visit entity is stamp+pose stable, keep
  // last tick's id lists / partitions / counts and skip clear+visit republish.
  let frameRetained = false;
  if (rockRetainFrame && tryRetainClassifyFrame(runtime, visit, simTime, state)) {
    frameRetained = true;
    const pvx = finite(player && player.vel && player.vel.x);
    const pvz = finite(player && player.vel && player.vel.z);
    if ((pvx * pvx + pvz * pvz) <= 0.25) {
      armRockVisitRetain(runtime, origin, glass, submit, prefetchR, facts);
      armEarlyQuietClassifyLatch(state, runtime, player, origin);
    } else if (runtime._rockVisitRetain) {
      runtime._rockVisitRetain.primed = false;
      runtime._rockVisitRetain.framePrimed = false;
      clearEarlyQuietClassifyLatch(runtime);
    }
  } else {
    clearEarlyQuietClassifyLatch(runtime);
  }
  // Flying frame retain: when parked frame-retain missed (origin moved) but every visit
  // entity still holds its retain (non-craft bodies: the validity margin), keep prior id
  // lists / partitions / counts. Saves clear+republish on top of the per-body retain.
  if (!frameRetained && CLASSIFY_FLYING_ROCK_RETAIN !== false) {
    const pvx = finite(player && player.vel && player.vel.x);
    const pvz = finite(player && player.vel && player.vel.z);
    if ((pvx * pvx + pvz * pvz) > 0.25) {
      if (tryRetainFlyingClassifyFrame(runtime, visit, pass)) {
        frameRetained = true;
        runtime.classifyMode = 'flying-frame-retain';
        runtime.classifyVisits = 0;
        const retain = runtime._rockVisitRetain;
        if (retain) {
          retain.factsRevision = facts._revision | 0;
          retain.miningId = facts.miningId;
          retain.glassHalfX = glass.halfX;
          retain.glassHalfZ = glass.halfZ;
          retain.runwayHalfX = submit.halfX;
          retain.runwayHalfZ = submit.halfZ;
          retain.prefetchR = prefetchR;
          retain.primed = false;
          retain.framePrimed = false;
        }
        clearEarlyQuietClassifyLatch(runtime);
      }
    }
  }
  if (!frameRetained) {
  statics.length = 0;
  dynamics.length = 0;
  runtime.exactIds.length = 0;
  runtime.nearIds.length = 0;
  runtime.abstractIds.length = 0;
  runtime.dormantIds.length = 0;
  runtime.activeAiEntities.length = 0;
  runtime.activeTrafficEntities.length = 0;
  runtime.activityTransitionAiEntities.length = 0;
  runtime.initialInactiveAiEntities.length = 0;
  runtime.wakeCandidates.length = 0;
  runtime.wakeTokensById.clear();
  runtime.wakeEventsById.clear();
  runtime.wakeBoundaryTick = -1;
  runtime.changedIds.length = 0;
  // Only a full visit is the liveness authority for record pruning. Incremental
  // passes prune against the entity index, so avoid rebuilding a second id set.
  const currentEntityIds = selection.mode === 'full' ? runtime.currentEntityIds : null;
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

  const marginRetainOn = CLASSIFY_FLYING_ROCK_RETAIN !== false;
  const setPieceRetainFlag = simCoreFlag('setPieceClassifyRetain');
  // Presentation reads keep their local tier/pin stamps for visibility, asset
  // residency and audio, while completed worker messages own pose and records.
  const canWriteWorld = !PRESENTATION_MIRRORS.has(state.entities);
  for (let i = 0; i < visit.length; i++) {
    const entity = visit[i];
    if (!entity || entity.alive === false) continue;
    runtime.classifyVisits++;
    const data = entity.data || EMPTY_FACT_BAG;
    const entityType = entity.type;
    // Quiet near-disc is rock-dominated. Asteroids/payloads/wrecks/pickups/debris never need ship AI /
    // ace / authored combat / aggregate checks — retain directly whenever live pins & tiers match.
    const rockBody = entityType === 'asteroid' || entityType === 'payload';
    // Fixed level pieces (`_noMesh` station solids: the Foundry hall's walls, partitions,
    // machinery) are drawn by the level set, not a per-entity mesh, and their tier never moves
    // their body. They qualify for the same proven-stamp retain as rocks.
    const setPiece = entityType === 'station' && entity._noMesh === true
      && !!entity.physicsBody && entity.physicsBody.dynamic === false
      && setPieceRetainFlag;
    const isCraft = entityType === 'ship' || entityType === 'drone';
    // Quiet rock retain: parked player + stable extents/facts + stable pose → republish stamp
    // before glass/runway math, ctx fill, classifyActivity, applyStamp, or signature work.
    if ((rockBody || setPiece) && rockRetain) {
      const stamp = entity.activity;
      const firstActivityObservation = !runtime.seenEntityIds.has(entity.id);
      const scheduledWakeDue = liveWakeDue(entity, simTime) != null;
      // Grace must be re-evaluated inside applyStamp (exact→far demotion). A retained
      // stamp would freeze graceUntilT and keep a far rock on the physics list forever.
      const gracePending = !!(stamp && stamp.graceUntilT >= 0);
      if (
        !firstActivityObservation
        && stamp
        && stamp.simTier
        && stamp.presentationTier
        && !scheduledWakeDue
        && !gracePending
        && rockRetain.poseKeys.get(entity.id) === rockPoseRetainKey(entity)
      ) {
        publishRetainedRockVisit(runtime, entity, stamp, statics, dynamics, counts, currentEntityIds);
        continue;
      }
    }
    // Validity-margin retain: a non-craft body whose relative pose is still inside the margin
    // of every band its last full evaluation read (and whose extents, facts, local pin inputs,
    // wakes and collision lookahead are unchanged) republishes that stamp with exactly the
    // writes a full evaluation makes.
    if (!isCraft && marginRetainOn) {
      const stamp = entity.activity;
      if (stamp && marginRetainValid(runtime, pass, entity, entityType, data, stamp)) {
        if (CLASSIFY_VERIFY) verifyMarginRetain(runtime, pass, entity, data, stamp);
        stamp.lastObservedT = simTime;
        if (isExactTier(stamp.simTier)) stamp.lastExactT = simTime;
        publishRetainedRockVisit(runtime, entity, stamp, statics, dynamics, counts, currentEntityIds);
        if (rockBody || setPiece) {
          // The full evaluation refreshes the parked-retain pose key; so does its retain.
          const retain = runtime._rockVisitRetain || armRockVisitRetain(
            runtime, origin, glass, submit, prefetchR, facts,
          );
          retain.poseKeys.set(entity.id, rockPoseRetainKey(entity));
        }
        if (setPiece) runtime.setPieceRetains = (runtime.setPieceRetains | 0) + 1;
        marginRetainStats.retained++;
        continue;
      }
    }
    const eid = entity.id;
    const ai = isCraft ? ownerAiRecord(entity) : null;
    currentEntityIds?.add(eid);
    const stamp = stampActivityBody(state, runtime, pass, ctx, entity, data, entityType, isCraft, ai, canWriteWorld);
    const scheduledWakeDue = pass.scheduledWakeDue;
    const activityRecord = runtime.activityRecordsById.get(eid);
    countTier(counts, stamp.simTier);
    countPresentation(counts, stamp.presentationTier);
    pushActivityIds(runtime, entity, stamp);
    // Owner systems consume these live views instead of walking entityList and then filtering
    // aggregate/dormant actors. Keep all S0/S1 owners resident in the view so a skipped near
    // cadence tick cannot make a tactical roster disappear; owner systems apply the cadence at
    // their actual work boundary. S2/S3/S4 enter only at their deterministic wake.
    if (ai && ownerViewNeedsWakeWithEdge(entity, state, scheduledWakeDue)) runtime.activeAiEntities.push(entity);
    if (data.trafficRole && ownerViewNeedsWakeWithEdge(entity, state, scheduledWakeDue)) {
      runtime.activeTrafficEntities.push(entity);
    }

    // Physics partition cache: 0=skip, 1=static, 2=dynamic. applyStamp refreshes on
    // tier/pin flips; first touch fills. Avoids re-entering authoredPhysicsBody/defaultDynamic
    // on every quiet classify revisit.
    let partition = entity._physicsPartition;
    if (partition !== 0 && partition !== 1 && partition !== 2) {
      partition = refreshPhysicsPartition(entity);
    }
    if (partition === 2) dynamics.push(entity);
    else if (partition === 1) statics.push(entity);
    if (!isCraft) armMarginRetain(runtime, pass, entity, data, stamp, activityRecord, ctx.imminentCollision);
    if (rockBody || setPiece) {
      const retain = runtime._rockVisitRetain || armRockVisitRetain(
        runtime, origin, glass, submit, prefetchR, facts,
      );
      retain.poseKeys.set(entity.id, rockPoseRetainKey(entity));
    }
  }

  // Arm/refresh rock-visit retain globals after a quiet parked pass so the next tick can
  // republish. Flying player leaves primed/framePrimed=false but refreshes facts/extents
  // meta so flying rock retain can key off an up-to-date revision (pose keys already set).
  {
    const pvx = finite(player && player.vel && player.vel.x);
    const pvz = finite(player && player.vel && player.vel.z);
    if ((pvx * pvx + pvz * pvz) <= 0.25) {
      armRockVisitRetain(runtime, origin, glass, submit, prefetchR, facts);
      armClassifyFrameVisit(runtime, visit);
      // Do not arm early latch here — first parked pass must prove frame-retain next tick.
      clearEarlyQuietClassifyLatch(runtime);
    } else {
      const retain = runtime._rockVisitRetain || armRockVisitRetain(
        runtime, origin, glass, submit, prefetchR, facts,
      );
      // Keep facts/extents + visit ids current for flying frame retain; do not claim parked primed.
      retain.factsRevision = facts._revision | 0;
      retain.miningId = facts.miningId;
      retain.glassHalfX = glass.halfX;
      retain.glassHalfZ = glass.halfZ;
      retain.runwayHalfX = submit.halfX;
      retain.runwayHalfZ = submit.halfZ;
      retain.prefetchR = prefetchR;
      retain.primed = false;
      armClassifyFrameVisit(runtime, visit);
      retain.framePrimed = false; // parked frame-retain must not fire on these ids while flying
      clearEarlyQuietClassifyLatch(runtime);
    }
  }
  } // end !frameRetained visit path

  if (runtime.classifyMode === 'incremental') {
    const liveN = (state.entityList || []).length;
    counts.s3 = Math.max(0, liveN - counts.s0 - counts.s1 - counts.s2 - counts.s4);
  }

  // frame-retain keeps the prior incremental lists — same prune gate as incremental.
  const pruneLikeIncremental = runtime.classifyMode === 'incremental'
    || runtime.classifyMode === 'frame-retain'
    || runtime.classifyMode === 'early-quiet-latch'
    || runtime.classifyMode === 'flying-frame-retain';
  // Sweep only when something could have died or spawned since the last sweep: any sanctioned
  // membership move bumps the entity index version (and raw list edits still change length).
  // A steady membership means every mapped id is exactly as live as last sweep — re-walking the
  // keyspace would delete nothing. Without an index there is no change signal, so it sweeps
  // every pass; non-incremental modes also always sweep (their visit set IS the truth).
  const pruneMembership = entityIndexVersion(state);
  const sweepDue = !pruneLikeIncremental
    || pruneMembership == null
    || pruneMembership !== runtime._lastPruneMembership
    || runtime._lastPruneLiveCount !== list.length;
  if (sweepDue) {
    runtime.pruneSweeps++;
    runtime._lastPruneMembership = pruneMembership;
    runtime._lastPruneLiveCount = list.length;
    const canMapLookup = !!(state.entities && typeof state.entities.get === 'function');
    for (const id of runtime.activityRecordsById.keys()) {
      let stillLive;
      if (pruneLikeIncremental) {
        const e = canMapLookup ? state.entities.get(id) : null;
        stillLive = !!(e && e.alive !== false);
      } else {
        stillLive = runtime.currentEntityIds.has(id);
      }
      if (stillLive) continue;
      runtime.activityRecordsById.delete(id);
      runtime.reasonsById.delete(id);
      runtime.seenEntityIds.delete(id);
    }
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
//   - its relative pose to the player leaving the validity margin its last evaluation
//     measured to the nearest glass / runway / prefetch / near-band edge (coarse movement
//     against the bands, player motion included), or an imminent collision;
//   - its type, presence radius, physics body, local mission/tether/escort bits or the
//     craft/AI terms its tier reads changing.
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
    ext: -1,
    records: new Map(),
    owners: new Map(),
    pending: new Set(),
    pendingRetire: new Set(),
    factBits: new Map(),
    prevFactBits: new Map(),
    factUntilBy: new Map(),
    prevFactUntilBy: new Map(),
    factUntilPlayer: new Map(),
    prevFactUntilPlayer: new Map(),
    collisionPrev: new Set(), collisionNext: new Set(), forceParts: new Set(),
    dirtyIds: new Set(),
    dirtyEntities: new Set(),
    lastMembership: null,
    lastListLength: -1,
    lastTick: -1,
    stats: { evaluated: 0, settled: 0, spawns: 0, despawns: 0 },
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

function ownerLaneRemove(runtime, entity, partition) {
  if (partition === 2) {
    const lane = runtime.physicsDynamics;
    const i = lane.indexOf(entity);
    if (i >= 0) {
      lane.splice(i, 1);
      runtime.physicsDynamicsVersion++;
      const mirror = runtime._dynamicEntities;
      const j = mirror.indexOf(entity);
      if (j >= 0) mirror.splice(j, 1);
    }
  } else if (partition === 1) {
    const lane = runtime.physicsStatics;
    const i = lane.indexOf(entity);
    if (i >= 0) {
      lane.splice(i, 1);
      runtime.physicsStaticVersion++;
      runtime._staticMembershipDirty = true;
      const mirror = runtime._staticEntities;
      const j = mirror.indexOf(entity);
      if (j >= 0) mirror.splice(j, 1);
    }
  }
}

function ownerLaneAdd(runtime, entity, partition) {
  if (partition === 2) {
    if (!runtime.physicsDynamics.includes(entity)) {
      runtime.physicsDynamics.push(entity);
      runtime._dynamicEntities.push(entity);
      runtime.physicsDynamicsVersion++;
    }
  } else if (partition === 1) {
    if (!runtime.physicsStatics.includes(entity)) {
      runtime.physicsStatics.push(entity);
      runtime._staticEntities.push(entity);
      runtime.physicsStaticVersion++;
      runtime._staticMembershipDirty = true;
    }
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
function ownerRetire(runtime, owner, rec, idReused) {
  const occupant = owner.owners.get(rec.id);
  const reused = idReused === true || (occupant !== undefined && occupant !== rec);
  ownerUnpublish(runtime, rec);
  owner.records.delete(rec.entity);
  if (owner.owners.get(rec.id) === rec) owner.owners.delete(rec.id);
  if (!reused) {
    runtime.activityRecordsById.delete(rec.id);
    runtime.reasonsById.delete(rec.id);
    runtime.seenEntityIds.delete(rec.id);
  }
  owner.stats.despawns++;
}

function ownerEnsureRec(runtime, owner, entity) {
  let rec = owner.records.get(entity);
  if (rec) return rec;
  const prior = owner.owners.get(entity.id);
  if (prior && prior.entity !== entity) ownerRetire(runtime, owner, prior, true);
  rec = {
    entity, id: entity.id, type: entity.type, stamp: null, data: entity.data || null,
    bodyRef: entity.physicsBody, published: false, simTier: null, presentationTier: null,
    partition: 0, s3Mobile: false, settled: false, rx: 0, rz: 0, m2: 0, ext: -1, t: 0,
    untilT: Infinity, wakeAtT: Infinity, visual: 0, radius: 0, localBits: 0, craftSig: null,
    forcePartition: false, evalTick: -999999, _aiTick: -999999, _trafficTick: -999999,
  };
  owner.records.set(entity, rec);
  owner.owners.set(entity.id, rec);
  owner.stats.spawns++;
  return rec;
}

// Every craft/AI term fillClassifyContext reads for a ship/drone tier, reduced to one
// comparable signature. Recomputed per sweep for craft only (the small roster); a change
// dirties the one hull instead of re-stamping every hull every tick.
// Classifier inputs are read through mutable AI records. Compare their values,
// never object identity. Only the eight variable fields need separate slots.
function craftInputs(rec, state, entity, data, ai, capture) {
  if (entity.type !== 'ship' && entity.type !== 'drone') return true;
  const presence = data.factionPresence;
  const flags = (entity.isPlayer === true)
    | (presence?.fixedRoute === true) << 1
    | !!ai << 2
    | (ai?.passive === false) << 3
    | (ai?.combatant === true) << 4
    | (ai?.engagementTrigger != null) << 5
    | (ai?.huntPlayer === true) << 6
    | (ai?.forcePlayerTarget === true) << 7
    | (ai?.squadId != null) << 8
    | !!(data.namedAceId || data.aceMemory?.aceId || ai?.namedAceId) << 9
    | !!isRedKiteEntity(entity) << 10
    | (ai?.securityTargetId != null) << 11
    | (ai?.witnessRole != null) << 12
    | !!ai?.predationRole << 13
    | !!ai?.predationStatus << 14
    | (typeof ai?.spawnContext === 'string' && ai.spawnContext.includes('zone_hostile')) << 15
    | !!ai?.escort << 16
    | !!ai?.follow << 17
    | !!data.escort << 18
    | (data.named === true) << 19;
  const kind = ai?.activity?.kind;
  const sector = state?.world?.currentSectorId;
  const c = rec.craftSig;
  if (!capture) return c !== null && c.flags === flags && c.kind === kind && c.source === presence?.source
    && c.owner === data.persistenceOwner && c.home === data.homeSectorId && c.sector === sector
    && c.character === data.authoredCharacter && c.kite === data.redKiteActorId && c.asset === data.authoredAssetId;
  const next = c || (rec.craftSig = {});
  next.flags = flags; next.kind = kind; next.source = presence?.source;
  next.owner = data.persistenceOwner; next.home = data.homeSectorId; next.sector = sector;
  next.character = data.authoredCharacter; next.kite = data.redKiteActorId; next.asset = data.authoredAssetId;
  return true;
}

function ownerWakeAtT(entity, data, stamp) {
  let wake = Infinity;
  const consider = (v) => { if (Number.isFinite(v) && v >= 0 && v < wake) wake = v; };
  consider(stamp && stamp.nextEventAtT);
  consider(data && data.nextEventAtT);
  const ai = ownerAiRecord(entity);
  if (ai) {
    consider(ai.nextEventAtT);
    const aiActivity = ai.activity && typeof ai.activity === 'object' ? ai.activity : null;
    if (aiActivity) consider(aiActivity.nextEventAtT);
  }
  return wake;
}

/**
 * After a full evaluation, record the proof that this body's class is a fixed point until
 * its relative pose leaves the margin to the nearest band edge — the same geometry
 * armMarginRetain measures, generalized to craft and projectiles (whose changing inputs
 * are gated by the craft signature, fact bits and the imminent-collision check instead).
 */
function ownerArmSettle(state, runtime, pass, rec, entity, stamp, imminent, scheduledWakeDue) {
  rec.settled = false;
  if (!stamp || !stamp.pins || entity.isPlayer === true || entity.id === pass.playerId) return;
  if (imminent === true || scheduledWakeDue === true) return;
  if (!(stamp.graceUntilT < 0)) return;
  const data = entity.data || EMPTY_FACT_BAG;
  if (data.trafficRole) return;
  const bag = pass.recordBag;
  if (bag && data.worldRecordId && bag[data.worldRecordId]) return;
  const origin = pass.origin;
  const dx = finite(entity.pos && entity.pos.x) - origin.x;
  const dz = finite(entity.pos && entity.pos.z) - origin.z;
  const dist2 = dx * dx + dz * dz;
  const dist = Math.sqrt(dist2);
  const visual = entityPresenceRadius(entity);
  const glass = pass.glass;
  const submit = pass.submit;
  const onGlass = Math.abs(dx) <= glass.halfX + visual && Math.abs(dz) <= glass.halfZ + visual;
  const submitRunway = Math.abs(dx) <= submit.halfX + visual && Math.abs(dz) <= submit.halfZ + visual;
  const prefetchKeep = dist2 <= (pass.prefetchR + visual) * (pass.prefetchR + visual);
  let margin = boxEdgeDistance(Math.abs(dx), Math.abs(dz), glass.halfX + visual, glass.halfZ + visual);
  if (!onGlass) {
    const boxD = boxEdgeDistance(Math.abs(dx), Math.abs(dz), submit.halfX + visual, submit.halfZ + visual);
    const discD = Math.abs((pass.prefetchR + visual) - dist);
    let runwayD;
    if (submitRunway || prefetchKeep) {
      runwayD = Math.max(submitRunway ? boxD : 0, prefetchKeep ? discD : 0);
    } else {
      runwayD = boxD < discD ? boxD : discD;
    }
    if (runwayD < margin) margin = runwayD;
  }
  if (stamp.pins.length === 0 && !data.foundryHallPiece) {
    const edge = isExactTier(stamp.simTier) ? pass.exitWu : pass.enterWu;
    const bandD = Math.abs(edge - dist);
    if (bandD < margin) margin = bandD;
  }
  margin -= MARGIN_RETAIN_SLACK_WU;
  if (!(margin > 0)) return;
  const facts = pass.facts;
  let untilT = Infinity;
  if (facts) {
    const by = facts.damagedByPlayerUntil && facts.damagedByPlayerUntil.get(entity.id);
    if (Number.isFinite(by) && by < untilT) untilT = by;
    const pl = facts.damagedPlayerUntil && facts.damagedPlayerUntil.get(entity.id);
    if (Number.isFinite(pl) && pl < untilT) untilT = pl;
  }
  rec.rx = dx;
  rec.rz = dz;
  rec.m2 = margin * margin;
  rec.ext = pass.ext;
  rec.t = pass.simTime;
  rec.untilT = untilT;
  rec.wakeAtT = ownerWakeAtT(entity, data, stamp);
  rec.visual = visual;
  rec.radius = entity.radius;
  rec.localBits = bodyLocalBits(entity, data, runtime);
  craftInputs(rec, state, entity, data, ownerAiRecord(entity), true);
  rec.settled = true;
}

/** True while a settled body's class provably cannot have moved since its last evaluation. */
function ownerSettled(state, runtime, pass, rec, entity, simTime) {
  if (rec.settled !== true || rec.ext !== pass.ext) return false;
  const stamp = entity.activity;
  if (!stamp || stamp !== rec.stamp) return false;
  if (entity.type !== rec.type) return false;
  if (entity.isPlayer === true || entity.id === pass.playerId) return false;
  if (!(stamp.graceUntilT < 0)) return false;
  const data = entity.data || EMPTY_FACT_BAG;
  if (dueAt(data.nextEventAtT, simTime) != null) return false;
  const ai = ownerAiRecord(entity);
  if (ai !== null) {
    if (dueAt(ai.nextEventAtT, simTime) != null) return false;
    const aiActivity = ai.activity && typeof ai.activity === 'object' ? ai.activity : null;
    if (aiActivity && dueAt(aiActivity.nextEventAtT, simTime) != null) return false;
  }
  if (simTime >= rec.wakeAtT) return false;
  if (simTime > rec.untilT || simTime < rec.t) return false;
  if (data.trafficRole) return false;
  const bag = pass.recordBag;
  if (bag && data.worldRecordId && bag[data.worldRecordId]) return false;
  if (entityPresenceRadius(entity) !== rec.visual) return false;
  if (entity.radius !== rec.radius) return false;
  if (entity.physicsBody !== rec.bodyRef) return false;
  if (bodyLocalBits(entity, data, runtime) !== rec.localBits) return false;
  if (!craftInputs(rec, state, entity, data, ai, false)) return false;
  const pos = entity.pos;
  const origin = pass.origin;
  const ddx = (finite(pos && pos.x) - origin.x) - rec.rx;
  const ddz = (finite(pos && pos.z) - origin.z) - rec.rz;
  if (!(ddx * ddx + ddz * ddz < rec.m2)) return false;
  if (imminentCollisionFor(pass.player, entity, pass.collisionIds)) return false;
  return true;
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

function ownerSyncActive(state, runtime, rec, entity, scheduledWakeDue, tick) {
  const data = entity.data || EMPTY_FACT_BAG;
  const ai = ownerAiRecord(entity);
  if (!ai && !data.trafficRole && rec._aiTick !== tick && rec._trafficTick !== tick) return;
  const wake = ownerViewNeedsWakeWithEdge(entity, state, scheduledWakeDue);
  if (ai && wake) {
    if (rec._aiTick !== tick) { runtime.activeAiEntities.push(entity); rec._aiTick = tick; }
  } else if (rec._aiTick === tick) {
    const i = runtime.activeAiEntities.indexOf(entity);
    if (i >= 0) runtime.activeAiEntities.splice(i, 1);
    rec._aiTick = -1;
  }
  if (data.trafficRole && wake) {
    if (rec._trafficTick !== tick) { runtime.activeTrafficEntities.push(entity); rec._trafficTick = tick; }
  } else if (rec._trafficTick === tick) {
    const i = runtime.activeTrafficEntities.indexOf(entity);
    if (i >= 0) runtime.activeTrafficEntities.splice(i, 1);
    rec._trafficTick = -1;
  }
}

/**
 * One full evaluation of one body (the same stampActivityBody the seed pass uses), then a
 * delta publish of its bucket and physics lane. Never advances any frame/membership
 * version: a mid-tick re-evaluation of an already-evaluated body truncates and restores
 * this tick's wake/transition/changed entries instead of duplicating them.
 */
function ownerEvaluate(state, runtime, owner, pass, ctx, rec, entity, canWriteWorld) {
  const tick = state.tick | 0;
  const alreadyThisTick = rec.evalTick === tick;
  let wakeLen = 0; let transLen = 0; let inactLen = 0; let changedLen = 0;
  let hadWake = false; let hadTrans = false; let hadInact = false; let hadChanged = false;
  if (alreadyThisTick) {
    wakeLen = runtime.wakeCandidates.length;
    transLen = runtime.activityTransitionAiEntities.length;
    inactLen = runtime.initialInactiveAiEntities.length;
    changedLen = runtime.changedIds.length;
    hadWake = runtime.wakeCandidates.includes(entity);
    hadTrans = runtime.activityTransitionAiEntities.includes(entity);
    hadInact = runtime.initialInactiveAiEntities.includes(entity);
    hadChanged = runtime.changedIds.includes(entity.id);
  }
  const data = entity.data || EMPTY_FACT_BAG;
  const entityType = entity.type;
  const isCraft = entityType === 'ship' || entityType === 'drone';
  const ai = isCraft ? ownerAiRecord(entity) : null;
  runtime.classifyVisits++;
  owner.stats.evaluated++;
  const stamp = stampActivityBody(state, runtime, pass, ctx, entity, data, entityType, isCraft, ai, canWriteWorld);
  const scheduledWakeDue = pass.scheduledWakeDue === true;
  const imminent = ctx.imminentCollision === true;
  if (alreadyThisTick) {
    runtime.wakeCandidates.length = wakeLen;
    runtime.activityTransitionAiEntities.length = transLen;
    runtime.initialInactiveAiEntities.length = inactLen;
    runtime.changedIds.length = changedLen;
    if (hadWake) runtime.wakeCandidates.push(entity);
    if (hadTrans) runtime.activityTransitionAiEntities.push(entity);
    if (hadInact) runtime.initialInactiveAiEntities.push(entity);
    if (hadChanged) runtime.changedIds.push(entity.id);
  }
  let partition = entity._physicsPartition;
  const forcePart = rec.forcePartition === true || rec.bodyRef !== entity.physicsBody
    || rec.type !== entityType || (partition !== 0 && partition !== 1 && partition !== 2);
  if (forcePart) partition = refreshPhysicsPartition(entity);
  rec.forcePartition = false;
  ownerPublish(runtime, rec, entity, stamp, partition);
  rec.stamp = stamp;
  rec.type = entityType;
  rec.data = entity.data || null;
  rec.bodyRef = entity.physicsBody;
  ownerArmSettle(state, runtime, pass, rec, entity, stamp, imminent, scheduledWakeDue);
  rec.evalTick = tick;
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
  const inputs = readClassifyInputs(state, runtime, player, simTime);
  const collisionIds = authoritativeCollisionIds(state);
  const pass = fillClassifyPass(state, runtime, player, origin, simTime, inputs, collisionIds);
  const extChanged = owner.ext >= 0 && pass.ext !== owner.ext;
  if (boundary) {
    runtime.activeAiEntities.length = 0;
    runtime.activeTrafficEntities.length = 0;
    runtime.activityTransitionAiEntities.length = 0;
    runtime.initialInactiveAiEntities.length = 0;
    runtime.wakeCandidates.length = 0;
    runtime.wakeTokensById.clear();
    runtime.wakeEventsById.clear();
    runtime.wakeBoundaryTick = -1;
    runtime.changedIds.length = 0;
    runtime.classifyVisits = 0;
  }
  const ctx = prepareClassifyContext(runtime, player, simTime, origin, inputs.reach, inputs.facts);
  const canWriteWorld = !PRESENTATION_MIRRORS.has(state.entities);

  // Pin facts naming bodies: only ids whose fact entry moved need a fresh evaluation.
  let swap = owner.prevFactBits;
  owner.prevFactBits = owner.factBits;
  owner.factBits = swap;
  swap = owner.prevFactUntilBy;
  owner.prevFactUntilBy = owner.factUntilBy;
  owner.factUntilBy = swap;
  swap = owner.prevFactUntilPlayer;
  owner.prevFactUntilPlayer = owner.factUntilPlayer;
  owner.factUntilPlayer = swap;
  collectLeanFactBits(runtime, inputs.facts, pass.playerId, owner.factBits, owner.factUntilBy, owner.factUntilPlayer);
  const dirtyIds = owner.dirtyIds;
  dirtyIds.clear();
  markChangedFacts(dirtyIds, owner.factBits, owner.prevFactBits);
  markChangedFacts(dirtyIds, owner.factUntilBy, owner.prevFactUntilBy);
  markChangedFacts(dirtyIds, owner.factUntilPlayer, owner.prevFactUntilPlayer);
  if (collisionIds) {
    const curCollision = owner.collisionNext;
    curCollision.clear();
    if (typeof collisionIds.forEach === 'function') {
      collisionIds.forEach((id) => { if (id != null) curCollision.add(id); });
    } else if (Array.isArray(collisionIds)) {
      for (let i = 0; i < collisionIds.length; i++) if (collisionIds[i] != null) curCollision.add(collisionIds[i]);
    }
    for (const id of curCollision) if (!owner.collisionPrev.has(id)) dirtyIds.add(id);
    for (const id of owner.collisionPrev) if (!curCollision.has(id)) dirtyIds.add(id);
    owner.collisionNext = owner.collisionPrev;
    owner.collisionPrev = curCollision;
  } else if (owner.collisionPrev.size > 0) {
    for (const id of owner.collisionPrev) dirtyIds.add(id);
    owner.collisionPrev.clear();
  }

  const dirtyEntities = owner.dirtyEntities;
  dirtyEntities.clear();
  const forcePartIds = owner.forceParts;
  forcePartIds.clear();
  if (runtime.forcePartitionIds?.size) {
    for (const id of runtime.forcePartitionIds) forcePartIds.add(id);
    runtime.forcePartitionIds.clear();
  }
  if (runtime.requestedReclassifyIds.size) {
    const requestedPass = runtime._reclassifyPassIds || (runtime._reclassifyPassIds = new Set());
    requestedPass.clear();
    for (const id of runtime.requestedReclassifyIds) {
      requestedPass.add(id);
      const entity = state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) : null;
      if (entity) dirtyEntities.add(entity);
    }
    runtime.requestedReclassifyIds.clear();
  }
  if (runtime.physicsInterestWithdrawals?.size) {
    for (const entity of runtime.physicsInterestWithdrawals) if (entity) dirtyEntities.add(entity);
  }

  // Retire queue first: a corpse spawned and removed inside one tick never gets a record.
  for (const entity of owner.pendingRetire) {
    const rec = owner.records.get(entity);
    if (rec) ownerRetire(runtime, owner, rec, false);
    dirtyEntities.delete(entity);
  }
  owner.pendingRetire.clear();

  // Spawn / type-change queue: create records now so the sweep below evaluates and
  // publishes them (AI, traffic, wake and physics lanes included) on this same tick.
  const mapGet = state.entities && typeof state.entities.get === 'function'
    ? (id) => state.entities.get(id) : null;
  for (const entity of owner.pending) {
    if (!entity || entity.alive === false || entity.id == null) continue;
    if (mapGet && mapGet(entity.id) !== entity) continue;
    ownerEnsureRec(runtime, owner, entity);
    dirtyEntities.add(entity);
  }
  owner.pending.clear();

  // Foreign spawns that bypassed the queue (raw list pushes, fallback harnesses): only
  // when membership accounting moved do we scan for bodies with no record yet.
  const membershipNow = entityIndexVersion(state);
  // No entity index means no cheap change signal (raw lists, presentation-mirror
  // oracles): scan for record-less bodies every boundary pass, as the old full
  // visit discovered them. With an index, version/length movement is the signal.
  if (membershipNow !== owner.lastMembership || list.length !== owner.lastListLength
    || (boundary && membershipNow == null)) {
    for (let i = 0; i < list.length; i++) {
      const entity = list[i];
      if (!entity || entity.alive === false || entity.id == null) continue;
      if (owner.records.has(entity)) continue;
      if (mapGet && mapGet(entity.id) !== entity) continue;
      ownerEnsureRec(runtime, owner, entity);
      dirtyEntities.add(entity);
    }
  }
  owner.lastMembership = membershipNow;
  owner.lastListLength = list.length;

  // Liveness + settle sweep over the published records (the active lists' union).
  for (const rec of owner.records.values()) {
    const entity = rec.entity;
    if (!entity || entity.alive === false || entity.id !== rec.id
      || (mapGet && mapGet(rec.id) !== entity)) {
      ownerRetire(runtime, owner, rec, false);
      continue;
    }
    const force = (forcePartIds.size > 0 && forcePartIds.has(rec.id))
      || (!boundary && rec.bodyRef !== entity.physicsBody);
    let dirty = extChanged || force || (dirtyEntities.size > 0 && dirtyEntities.has(entity))
      || (dirtyIds.size > 0 && dirtyIds.has(rec.id));
    if (!dirty && boundary === false && rec.evalTick === tick) {
      dirty = false; // already evaluated this tick; no flag or pin input moved since
    } else if (!dirty && !ownerSettled(state, runtime, pass, rec, entity, simTime)) {
      dirty = true;
    }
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
        ownerSyncActive(state, runtime, rec, entity, false, tick);
      }
    }
  }

  runtime.physicsInterestWithdrawals?.clear();
  runtime.counts.physics = runtime.physicsStatics.length + runtime.physicsDynamics.length;
  owner.ext = pass.ext;
  owner.lastTick = tick;
  runtime.classifyMode = 'incremental';
}

/** Build owner records from the seed pass's published buckets and arm their settle proofs. */
function seedActivityOwner(state, runtime, owner) {
  owner.records.clear();
  owner.owners.clear();
  owner.pending.clear();
  owner.pendingRetire.clear();
  owner.seeded = true;
  owner.sectorId = state.world ? state.world.currentSectorId : undefined;
  owner.listRef = state.entityList || null;
  owner.lastMembership = entityIndexVersion(state);
  owner.lastListLength = (state.entityList || []).length;
  owner.lastTick = state.tick | 0;
  const mapGet = state.entities && typeof state.entities.get === 'function'
    ? (id) => state.entities.get(id) : null;
  // The seed pass publishes in visit order; delta insert/remove binary-searches these
  // lists, so they must start in the ascending-id order every later insert maintains.
  for (const list of [runtime.exactIds, runtime.nearIds, runtime.abstractIds, runtime.dormantIds]) {
    list.sort((a, b) => a - b);
  }
  for (const list of [runtime.exactIds, runtime.nearIds, runtime.abstractIds, runtime.dormantIds]) {
    for (let i = 0; i < list.length; i++) {
      const id = list[i];
      const entity = mapGet ? mapGet(id) : null;
      if (!entity || entity.alive === false) continue;
      const rec = ownerEnsureRec(runtime, owner, entity);
      const stamp = entity.activity;
      rec.published = true;
      rec.simTier = stamp ? stamp.simTier : null;
      rec.presentationTier = stamp ? stamp.presentationTier : null;
      rec.partition = entity._physicsPartition === 1 || entity._physicsPartition === 2
        ? entity._physicsPartition : 0;
      rec.s3Mobile = stamp ? leanS3Mobile(entity, stamp.simTier) : false;
      rec.stamp = stamp || null;
      rec.type = entity.type;
      rec.data = entity.data || null;
      rec.bodyRef = entity.physicsBody;
      rec.evalTick = state.tick | 0;
    }
  }
  const pass = runtime._classifyPass;
  const inputs = runtime._classifyInputs;
  if (pass && inputs) {
    const player = state.playerId != null && mapGet ? mapGet(state.playerId) : null;
    const origin = player && player.pos ? player.pos : { x: 0, z: 0 };
    const ctx = prepareClassifyContext(runtime, player, pass.simTime, origin, inputs.reach, inputs.facts);
    for (const rec of owner.records.values()) {
      const entity = rec.entity;
      const data = entity.data || EMPTY_FACT_BAG;
      const isCraft = entity.type === 'ship' || entity.type === 'drone';
      fillClassifyContext(runtime, pass, ctx, entity, data, entity.type, isCraft, isCraft ? ownerAiRecord(entity) : null);
      ownerArmSettle(state, runtime, pass, rec, entity, entity.activity, ctx.imminentCollision === true, pass.scheduledWakeDue === true);
    }
    owner.ext = pass.ext;
    collectLeanFactBits(runtime, inputs.facts, pass.playerId, owner.factBits, owner.factUntilBy, owner.factUntilPlayer);
    owner.prevFactBits.clear();
    for (const [id, v] of owner.factBits) owner.prevFactBits.set(id, v);
    owner.prevFactUntilBy.clear();
    for (const [id, v] of owner.factUntilBy) owner.prevFactUntilBy.set(id, v);
    owner.prevFactUntilPlayer.clear();
    for (const [id, v] of owner.factUntilPlayer) owner.prevFactUntilPlayer.set(id, v);
  } else {
    owner.ext = -1;
  }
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
 * Spawn feed (core spawnEntity / staged-spawn commit): queue only. The next classified
 * ensure evaluates the body and publishes its bucket, owner views and physics lane, so a
 * mid-tick spawn is live for the rest of its tick without any frame version advancing here.
 */
export function noteActivityEntitySpawned(state, entity) {
  if (!entity || entity.alive === false || entity.id == null) return false;
  const owner = activityOwnerForEvent(state);
  if (!owner) return false;
  owner.pending.add(entity);
  return true;
}

/** Retire feed (core remove paths, entity:kill): queue only; the sweep drops the bucket. */
export function noteActivityEntityRetired(state, entity) {
  if (!entity || entity.id == null) return false;
  const owner = activityOwnerForEvent(state);
  if (!owner) return false;
  owner.pendingRetire.add(entity);
  owner.pending.delete(entity);
  return true;
}

/** Type-change feed (setEntityType's lane sync): queue the one flipped body. */
export function noteActivityEntityTypeChanged(state, entity) {
  if (!entity || entity.alive === false || entity.id == null) return false;
  const owner = activityOwnerForEvent(state);
  if (!owner) return false;
  owner.pending.add(entity);
  return true;
}

/** Index-keyed entry for core's type-lane sync, which holds the index but not the state. */
export function noteActivityEntityTypeChangedForIndex(index, entity) {
  if (!index || !entity) return false;
  const state = STATES_BY_INDEX.get(index);
  return state ? noteActivityEntityTypeChanged(state, entity) : false;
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
  if (owner.pending.size || owner.pendingRetire.size) return false;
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
    const pendingCount = owner.pending.size + owner.pendingRetire.size
      + (runtime.requestedReclassifyIds?.size || 0) + (runtime.forcePartitionIds?.size || 0)
      + (runtime.physicsInterestWithdrawals?.size || 0);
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
  // Seed / reseed (boot, restore, sector change, clock reset): one full pass builds the
  // buckets, then the owner takes over. Retained-frame shortcuts are cleared so the seed
  // visit is the whole live list, exactly as a cold classifyWorld always was.
  runtime.ready = false;
  clearEarlyQuietClassifyLatch(runtime);
  if (runtime._rockVisitRetain) {
    runtime._rockVisitRetain.primed = false;
    runtime._rockVisitRetain.framePrimed = false;
  }
  const scanProfile = unstampedScanProfile;
  const classifyStart = scanProfile ? nowNs() : 0;
  classifyWorld(state, runtime);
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
  seedActivityOwner(state, runtime, owner);
  publishScalars(state, runtime);
  return runtime;
}

// ------------------------------------------------------------------------------------------------
// Lean presentation activity (Track D step D2, SF_RENDER_PATH). The render lane's activity frame is
// MAINTAINED, not rescanned. Under the lean path the main lane's mirrored state (a registered
// presentation mirror; never the authoritative sim, whose pass above is untouched) keeps one record
// per body and re-runs the full per-body evaluation only when something that body's class reads
// changed:
//   - spawn (a row object the pass has not seen), despawn (a seen row gone or dead) and id reuse;
//   - its position crossing a 64 wu grid cell;
//   - its validity margin being spent: the relative pose (body minus player) left the margin to the
//     nearest glass / runway / prefetch / near-band edge its last evaluation measured, which is how
//     player motion and the camera reach bodies that did not move themselves;
//   - the camera extents changing (every margin is re-measured);
//   - a state change it reads: a new data / flags object or stamp (re-delivered spawn), a pin fact
//     about it appearing, vanishing or changing (target, aggro, damage pins, tethers...) or expiring,
//     an owner reclassify request or physics-interest withdrawal, a due wake, its local mission /
//     tether / escort / itinerary bits, its presence radius, or an imminent collision.
// Bodies that can never settle (craft, projectiles, the player, traffic, anything with a pending
// grace or wake or durable record) are evaluated every pass, exactly as the full scan does. A full
// re-evaluation of every body runs only on sector change and on load / restore.
// The tier lists, glass / runway sets, counts and physics lanes are updated by delta; the classes
// written onto each body equal a full scan over the same states (test/lean-presentation-activity).

export const LEAN_ACTIVITY_CELL_WU = 64;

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
    // id -> the pin-fact bits naming it, and its two damage-pin expiries, this pass and last.
    factBits: new Map(),
    prevFactBits: new Map(),
    factUntilBy: new Map(),
    prevFactUntilBy: new Map(),
    factUntilPlayer: new Map(),
    prevFactUntilPlayer: new Map(),
    dirtyIds: new Set(),
    stats: { passes: 0, reseeds: 0, evaluated: 0, settled: 0, spawns: 0, despawns: 0 },
  };
}

function leanCell(v) {
  return Math.floor(v / LEAN_ACTIVITY_CELL_WU);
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
    runtime.seenEntityIds.delete(rec.id);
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
  lean.factBits.clear();
  lean.prevFactBits.clear();
  lean.factUntilBy.clear();
  lean.prevFactUntilBy.clear();
  lean.factUntilPlayer.clear();
  lean.prevFactUntilPlayer.clear();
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

function orBits(map, id, bit) {
  if (id != null) map.set(id, (map.get(id) | 0) | bit);
}

/**
 * Every id this pass's pin facts name, with the fact bits that name it (small: pins, not bodies).
 * A body whose bits and damage expiries match last pass reads the same facts; only the ids whose
 * entry moved need a fresh evaluation (an expiring damage pin is caught by its armed untilT).
 */
function collectLeanFactBits(runtime, facts, playerId, bits, untilBy, untilPlayer) {
  bits.clear();
  untilBy.clear();
  untilPlayer.clear();
  orBits(bits, facts.targetId, PIN_REASON_BIT[PIN_REASON.CURRENT_TARGET]);
  orBits(bits, facts.miningId, PIN_REASON_BIT[PIN_REASON.PLAYER_MINING_TARGET]);
  orBits(bits, facts.dockId, PIN_REASON_BIT[PIN_REASON.DOCKING_OR_LANDING]);
  orBits(bits, facts.hailId, PIN_REASON_BIT[PIN_REASON.HAIL_OR_SCRIPTED_CONVERSATION]);
  orBits(bits, playerId, PIN_REASON_BIT[PIN_REASON.PLAYER]);
  for (const id of facts.tether) orBits(bits, id, PIN_REASON_BIT[PIN_REASON.TETHER_OR_ATTACHMENT_COMPONENT]);
  for (const id of facts.aggro) orBits(bits, id, PIN_REASON_BIT[PIN_REASON.HOSTILE_AGGRO]);
  for (const id of facts.projectileThreat) orBits(bits, id, PIN_REASON_BIT[PIN_REASON.PROJECTILE_THREAT]);
  for (const id of facts.tracked) orBits(bits, id, PIN_REASON_BIT[PIN_REASON.PLAYER_SCANNED_AND_TRACKED]);
  for (const id of facts.fieldDriven) orBits(bits, id, PIN_REASON_BIT[PIN_REASON.FIELD_DRIVEN]);
  for (const id of facts.physicalInterest) orBits(bits, id, PIN_REASON_BIT[PIN_REASON.PHYSICAL_INTEREST]);
  for (const [id, until] of facts.damagedByPlayerUntil) {
    orBits(bits, id, PIN_REASON_BIT[PIN_REASON.RECENTLY_DAMAGED_BY_PLAYER]);
    if (id != null) untilBy.set(id, until);
  }
  for (const [id, until] of facts.damagedPlayerUntil) {
    orBits(bits, id, PIN_REASON_BIT[PIN_REASON.RECENTLY_DAMAGED_PLAYER]);
    if (id != null) untilPlayer.set(id, until);
  }
  // Not pin bits, but pass-wide inputs a body reads: the Gyre corridor and the tally obstacle.
  const gyre = facts._gyreThreatScratch;
  if (gyre) for (let i = 0; i < gyre.length; i++) orBits(bits, gyre[i], 1 << 30);
  if (runtime.tallyClearanceBody) orBits(bits, runtime.tallyClearanceBody.id, 1 << 29);
}

/** Mark every id whose fact entry differs between cur and prev (appeared, vanished, changed). */
function markChangedFacts(dirty, cur, prev) {
  for (const [id, v] of cur) if (prev.get(id) !== v) dirty.add(id);
  for (const id of prev.keys()) if (!cur.has(id)) dirty.add(id);
}

/**
 * After a full evaluation, copy the proof that the body's class is a fixed point (the armed
 * validity margin, see armMarginRetain) onto its record, with everything the proof read reduced
 * to values the per-pass check compares in a few reads. A body that reads an owner AI record,
 * traffic, a durable world record, a pending grace or wake, or anything else armMarginRetain
 * refuses, does not settle and is evaluated every pass, exactly as the full scan evaluates it.
 */
function leanArmSettle(rec, entity, stamp) {
  rec.settled = false;
  const mr = stamp._mr;
  if (mr === undefined || mr === null || mr.ok !== true) return;
  if (ownerAiRecord(entity) !== null) return;
  const data = entity.data || EMPTY_FACT_BAG;
  let wakeAtT = Infinity;
  const stampDue = stamp.nextEventAtT;
  if (Number.isFinite(stampDue) && stampDue >= 0) wakeAtT = stampDue;
  const dataDue = data.nextEventAtT;
  if (Number.isFinite(dataDue) && dataDue >= 0 && dataDue < wakeAtT) wakeAtT = dataDue;
  rec.rx = mr.rx;
  rec.rz = mr.rz;
  rec.m2 = mr.m2;
  rec.ext = mr.ext;
  rec.t = mr.t;
  rec.untilT = mr.untilT;
  rec.wakeAtT = wakeAtT;
  rec.radius = entity.radius;
  rec.visual = mr.visual;
  rec.localBits = mr.localBits;
  rec.type = entity.type;
  rec.settled = true;
}

/**
 * True while a settled body's class provably cannot have moved since its last evaluation: the
 * same proof as marginRetainValid. Its relative pose (body minus player) is still inside the
 * validity margin of every band edge it measured, the extents epoch is unchanged, no timed fact
 * or wake fell due, it carries the same stamp, and every body-local input still reads the same
 * (a re-delivered spawn swaps the data / flags objects; vitals folds and the mirrored world
 * records can change them in place, so those are re-read, not trusted). Pin facts, owner
 * requests, withdrawals and collision ids arrive through the dirty-id set. No imminent collision.
 */
function leanSettled(rec, entity, pass, simTime, playerRadius, pvx, pvz) {
  if (rec.settled !== true || rec.ext !== pass.ext) return false;
  if (entity.activity !== rec.stamp) return false;
  const pos = entity.pos;
  const origin = pass.origin;
  const relX = finite(pos && pos.x) - origin.x;
  const relZ = finite(pos && pos.z) - origin.z;
  const ddx = relX - rec.rx;
  const ddz = relZ - rec.rz;
  if (!(ddx * ddx + ddz * ddz < rec.m2)) return false;
  if (simTime > rec.untilT || simTime >= rec.wakeAtT || !(simTime >= rec.t)) return false;
  if (entity.radius !== rec.radius || entity.type !== rec.type || entity.isPlayer === true) return false;
  const data = entity.data || EMPTY_FACT_BAG;
  if (dueAt(data.nextEventAtT, simTime) != null) return false;
  if (data.trafficRole || ownerAiRecord(entity) !== null) return false;
  const records = pass.recordBag;
  if (records && data.worldRecordId && records[data.worldRecordId]) return false;
  if (entityPresenceRadius(entity) !== rec.visual) return false;
  if (bodyLocalBits(entity, data, pass.runtime) !== rec.localBits) return false;
  const player = pass.player;
  if (player) {
    // imminentCollisionFor can only answer true inside its own coarse reach.
    const vel = entity.vel;
    const rvx = finite(vel && vel.x) - pvx;
    const rvz = finite(vel && vel.z) - pvz;
    const reach = Math.max(0, finite(rec.radius)) + playerRadius
      + Math.sqrt(rvx * rvx + rvz * rvz) * COLLISION_LOOKAHEAD_S;
    if (relX * relX + relZ * relZ <= reach * reach && imminentCollisionFor(player, entity, null)) return false;
  }
  return true;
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
  const activityRecord = runtime.activityRecordsById.get(entity.id);
  // Owner views are rebuilt every pass from bodies evaluated this pass. Every member is evaluated
  // every pass: craft never arm a margin, and traffic bodies never settle.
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
  if (isCraft) rec.settled = false;
  else {
    armMarginRetain(runtime, pass, entity, data, stamp, activityRecord, ctx.imminentCollision);
    leanArmSettle(rec, entity, stamp);
  }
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
  pass.runtime = runtime;
  const ctx = prepareClassifyContext(runtime, player, simTime, origin, inputs.reach, inputs.facts);
  const canWriteWorld = !PRESENTATION_MIRRORS.has(state.entities);

  // Per-pass outputs, exactly as every full pass clears them.
  runtime.activeAiEntities.length = 0;
  runtime.activeTrafficEntities.length = 0;
  runtime.activityTransitionAiEntities.length = 0;
  runtime.initialInactiveAiEntities.length = 0;
  runtime.wakeCandidates.length = 0;
  runtime.wakeTokensById.clear();
  runtime.wakeEventsById.clear();
  runtime.wakeBoundaryTick = -1;
  runtime.changedIds.length = 0;
  runtime.classifyVisits = 0;

  // Pass-wide state changes, named by id: a pin fact that appeared, vanished or changed for a body
  // since last pass, owner reclassify requests, physics withdrawals, and the collision authority's
  // imminent ids.
  let swap = lean.prevFactBits;
  lean.prevFactBits = lean.factBits;
  lean.factBits = swap;
  swap = lean.prevFactUntilBy;
  lean.prevFactUntilBy = lean.factUntilBy;
  lean.factUntilBy = swap;
  swap = lean.prevFactUntilPlayer;
  lean.prevFactUntilPlayer = lean.factUntilPlayer;
  lean.factUntilPlayer = swap;
  collectLeanFactBits(runtime, inputs.facts, pass.playerId, lean.factBits, lean.factUntilBy, lean.factUntilPlayer);
  const dirty = lean.dirtyIds;
  dirty.clear();
  markChangedFacts(dirty, lean.factBits, lean.prevFactBits);
  markChangedFacts(dirty, lean.factUntilBy, lean.prevFactUntilBy);
  markChangedFacts(dirty, lean.factUntilPlayer, lean.prevFactUntilPlayer);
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

  const playerRadius = player ? Math.max(0, finite(player.radius)) : 0;
  const playerVx = player ? finite(player.vel && player.vel.x) : 0;
  const playerVz = player ? finite(player.vel && player.vel.z) : 0;
  const passNo = ++lean.passNo;
  const stats = lean.stats;
  stats.passes++;
  let seen = 0;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false) continue;
    const pos = entity.pos;
    const cx = leanCell(finite(pos && pos.x));
    const cz = leanCell(finite(pos && pos.z));
    let rec = lean.records.get(entity);
    let evaluate = reseed;
    if (rec === undefined) {
      const prior = lean.owners.get(entity.id);
      if (prior !== undefined && prior.entity !== entity) leanRetire(lean, runtime, prior, true);
      rec = {
        entity, id: entity.id, cx, cz, seen: 0, stamp: null, data: null, flags: null,
        published: false, simTier: null, presentationTier: null, partition: 0, s3Mobile: false,
        settled: false, rx: 0, rz: 0, m2: 0, ext: -1, t: 0, untilT: 0, wakeAtT: 0,
        radius: 0, visual: 0, localBits: 0, type: null,
      };
      lean.records.set(entity, rec);
      lean.owners.set(entity.id, rec);
      stats.spawns++;
      evaluate = true;
    } else if (rec.cx !== cx || rec.cz !== cz) {
      rec.cx = cx;
      rec.cz = cz;
      evaluate = true;
    }
    if (rec.seen === passNo) continue; // the same row listed twice
    rec.seen = passNo;
    seen++;
    if (!evaluate && (dirty.has(rec.id)
      || !leanSettled(rec, entity, pass, simTime, playerRadius, playerVx, playerVz))) evaluate = true;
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
      runtime.seenEntityIds.delete(id);
    }
  }
  if (seen !== lean.records.size) {
    for (const rec of lean.records.values()) {
      if (rec.seen !== passNo) leanRetire(lean, runtime, rec, false);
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

function entityIndexVersion(state) {
  const index = state && state.entityIndex;
  return index && index.__spacefaceEntityIndexV1 && Number.isFinite(index.version)
    ? index.version
    : null;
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
  if (!index || !index.__spacefaceEntityIndexV1) return null;
  if (Number.isFinite(index.classifiableVersion)) return index.classifiableVersion;
  return Number.isFinite(index.version) ? index.version : null;
}

function entityIndexPhysicsStaticVersion(state) {
  const index = state && state.entityIndex;
  return index && index.__spacefaceEntityIndexV1 && Number.isFinite(index.physicsStaticVersion)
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
  if (runtime.owner) runtime.owner.seeded = false;
  runtime.classifiedTick = -1;
  runtime.classifiedStaticAuthority = null;
  runtime._staticMembershipDirty = true;
  if (runtime._dynamicEntities) runtime._dynamicEntities.length = 0;
  // A restore can keep the index version unchanged while the id set moved — force the next
  // classify pass to run the prune sweep rather than trusting the carried membership stamp.
  runtime._lastPruneMembership = undefined;
  runtime._lastPruneLiveCount = -1;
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
