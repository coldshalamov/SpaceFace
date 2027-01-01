import { clamp01, finite } from './math.js';
import { markFixedWall } from './fixedWalls.js';
import { entityIndexFresh, idKey } from './entityQuery.js';
import { recordBelongsToPriorLife } from './physics/bodyRecord.js';
import { tickPhysicalEffects, clearPhysicalEffects } from '../combat/physicalEffects.js';
import { hasBlockingPanels, interceptSegment, acceptIntercept, projectileDamageOf, PYLON_CONTACT } from '../combat/pylonShieldQuery.js';
import { bodyRestore } from './physics/bodyPlugins.js';
import { registerOrchardPoseReader, isCurrentOrchardPoseReader } from './orchardPoseReader.js';
export { readOrchardNativePose } from './orchardPoseReader.js';
import { queryProxySweepCandidates, sweepCollisionProxyInto } from './collisionProxySweep.js';
import { dedupWarn } from './warnDedup.js';
import { reconcileMachineryBeforePhysics } from './machineryPresentation.js';
import { reconcileLatchBeforePhysics } from './latchNineMaterialization.js';
import { resolveDockRange } from './dockRange.js';
import { getSimStepProfiler, nowNs } from './simStepProfiler.js';
import { entityIndexMarked } from './entityIndexRead.js';
// Physics system: integrate positions, broad-phase + circle/circle collision with response,
// swept projectile tests. Runs as steps 5-7 of the sim spine (§2.3).
// Velocity is updated by flight (thrust/drag); physics integrates position from velocity.
import { DEFAULT_MASK, Masks, hasLaunchHeight } from './entity.js';
import {
  createSg02DynamicBodyOwner,
  SG02_BODY_RECORDS_SCHEMA_VERSION,
} from './sg02DynamicBodyOwner.js';
import {
  hasStepSpatialQuery, gatherPickupPartners, queryStepColliders, syncStepSpatialQuery,
} from './spatialQuery.js';
import {
  clearPickupAcceptanceRetry,
  finiteWholePickupAmount,
  PICKUP_ACCEPTANCE_RETRY_S,
  pickupAcceptanceRetryBlocks,
  resolvePickupAcceptance,
  setPickupAcceptanceRetry,
  writePickupRemainder,
} from './pickupAcceptance.js';
import { pickupCustodyAllowsCollector } from './pickupCustody.js';
import { combatEventPosition } from '../combat/combatEventPosition.js';
import { isRepairCanisterEntity } from './pickupKind.js';
import { isFloorLawBody } from '../data/arenaFloorLaw.js';
import { isRedBarrel } from '../data/redBarrel.js';
import { resolveArenaFloorLaw } from '../systems/foundryHallRuntime.js';
import {
  ensureActivityClassified,
  resetActivityRuntimeForRestore,
} from '../world/activityRuntime.js';
import { entityNeedsPhysics } from '../world/activityAdmission.js';
import {
  measuredCompactHullRadius,
  proxyScaleFor,
  resolveCollisionProxyManifest,
} from '../data/collisionProxyManifests.js';
import { queuePhysicsImpulse, consumePhysicsCommand, resolvePhysicsBodySpec, physicsBodyNativeReady, PHYSICS_NATIVE_BODY_FAILED_REASON } from './physicsAuthority.js';
import { isAnchoredPhysicalBody, anchoredRecoilKey } from './physicalResponse.js';
import { restoredCatalogStationAnchor } from '../save/catalogStationRestore.js';
import { rapierRuntimeBlocked, rapierRuntimeBlockedRemainingMs } from './rapierCompatRuntime.js';
// FB-095: tickMs is diagnostics-only, so it reads the classified instrumentation clock in
// perfRuntime (perfNow) rather than touching wall time from a simulation owner.
import { perfNow } from './perfRuntime.js';
import { createSurfaceContactReceipt, surfaceContactFromBodies } from './surfaceContact.js';
import { foundryLift, liftContact } from '../systems/foundryGateCover.js';
import { scalarHitToDamagePacket } from '../combat/damage.js';
import {
  corridorPlayableBounds,
  isCorridorSector,
  sectorGlobalOrigin,
} from '../data/sectorCoordinates.js';
import { opticGenerationOf, opticMaterialOf, isOpticEnergyBolt, isOpticOrdnance } from '../combat/opticField.js';
import { retireContinuingProjectile } from '../combat/attackHit.js';
import { ORDNANCE_TAG, interceptSeeker } from '../combat/picketSeeker.js';
import { heightSweep, projectileSegmentInto, projectileSweepLimitInto } from './physics/projectileSweep.js';
import { traumaFromContact } from './contactMagnitude.js';
import {
  PROJECTILE_FIELD_PROMOTION_LIMIT,
  promoteAsteroidFieldRock,
  queryAsteroidFieldCorridor,
} from '../world/asteroidField.js';
import {
  promoteFarActor,
  queryFarActorCorridor,
} from '../world/farActorTable.js';
import { dressingStaticLayerFor, getDressingRow } from '../world/dressingTable.js';
import { flyProjectiles, projectileStoreFor, projectileStoreOf, projectileRadius, projectileDamage, stampHitBolt } from './projectileFlight.js';
import { preloadBattleCore } from './battle/battleCore.js';
import { observeAppliedImpulse } from '../combat/stuntEvidence.js';
const projectileFlightDefaults = {
  steps: 1, substeps: 6, h: 0, ox: 0, oz: 0, fly: null, store: null,
  consumeCommand: consumePhysicsCommand,
  observeImpulse: observeAppliedImpulse,
  massOf(e) { const spec = resolvePhysicsBodySpec(e); return spec && spec.mass > 0 ? spec.mass : 1; },
};

const DEFAULT_MATERIAL = Object.freeze({
  push: 1,
  restitution: 0.18,
  tangentDamping: 0.04,
  impactScale: 1,
});

const COLLISION_MATERIALS = Object.freeze({
  ship: DEFAULT_MATERIAL,
  drone: { push: 0.9, restitution: 0.16, tangentDamping: 0.06, impactScale: 0.7 },
  payload: { push: 0.75, restitution: 0.08, tangentDamping: 0.18, impactScale: 0.5 },
  asteroid: { push: 1, restitution: 0.24, tangentDamping: 0.08, impactScale: 1.1 },
  station: { push: 0.48, restitution: 0.05, tangentDamping: 0.35, impactScale: 0.35 },
});
const PLAYER_PROJECTILE_NEAR_MISS_MARGIN = 22;
const ZERO_FRAME_ORIGIN = Object.freeze({ x: 0, z: 0 });
const EMPTY_SWEEP_LIST = Object.freeze([]);
const SG02_STEP_SUMMARY_OPTIONS = Object.freeze({ detailedDiagnostics: false });
// An explicit loading boundary admits the full current roster before returning ready.
const SG02_PREPARE_SYNC_OPTIONS = Object.freeze({ budgetMints: false });
// Activity owns the exact/near interaction roster. Exhausting the background
// allocation budget cannot postpone an already-admitted dynamic body's solve.
const SG02_LIVE_SYNC_OPTIONS = Object.freeze({ requireDynamicMints: true });
// Exact (or sub-ulp) XZ overlap: hypot is 0 so dx/dist is {0,0} and pushApart is a no-op.
// 1e-12 world units is far below gameplay contact scale; 47-A goldens never co-locate.
// Scratch pos arg for emitPhysicsImpact: it copies x/z into the emitted payload, so the
// per-emit `{x,z}` literal is wasted work in a contact storm.
// D35: the Rapier module import + WASM init behind `createSg02DynamicBodyOwner` has no internal
// bound, so `prepareBackend` used to await `_sg02Init` with no deadline. Both startup gates
// (new-game waitForPhysics, load finalizeLoadedGame) hold the session at mode:'loading' with
// time frozen while that await is outstanding — a host that starves the init (contended WASM
// compile, an aborted module fetch that never settles) froze the run forever with no retry.
// Bound only the wait, never the init itself: a late-settling bring-up still installs the owner
// and is adopted by the next prepareBackend call, so a timed-out load retries into a ready
// authority instead of forcing a fresh init.
const SG02_INIT_PREPARE_TIMEOUT_MS = 60000;
// A flight authority that is still missing this long into live flight means the ship will not move
// (flightV3 emits no motion without it). The player is told once per stall. Both bounds must hold:
// wall time (the same perfNow clock the init retry window uses) and a minimum count of live-flight
// ticks, so a slow host that simply ran few ticks does not read as a stall.
const SG02_STALL_NOTICE_MS = 3000;
const SG02_STALL_NOTICE_TICKS = 120;
// A longer silence between stalled ticks is a pause or a throttled tab, not time spent stalled.
const SG02_STALL_GAP_MS = 1500;

// The optic grammar's one friendly-fire opening (build_map §24 "Your own grenade"):
// a prism splinter (opticGeneration >= 1) may strike the hull that lit the ring.
// The parent bolt — generation 0 — stays owner-immune on every contact path.
function opticSplinterHitsOwner(proj) {
  return opticGenerationOf(proj) > 0;
}

function authoredOpticReceiver(target, projectile) {
  return target.type === 'asteroid' && typeof target.data?.opticStructureId === 'string'
    && target.data.opticStructureId.length > 0 && !!opticMaterialOf(target)
    && (isOpticEnergyBolt(projectile) || isOpticOrdnance(projectile));
}

// Compact physical hulls may extend beyond their nominal gameplay radius. Keep
// the circle conservative for admission only; the shared exact query owns contact.
function projectileProxyRadius(entity, manifest) {
  let radius = Number.isFinite(entity.radius) ? Math.max(0, entity.radius) : 0;
  if (entity._haul === 'core' && Array.isArray(manifest?.primitives)) {
    // The ships stuck to a haul hang well outside the body that carries them.
    const scale = proxyScaleFor(entity, manifest);
    for (const p of manifest.primitives) radius = Math.max(radius, (Math.hypot(p.x, p.z) + p.r) * scale);
    return radius;
  }
  if (!Array.isArray(manifest?.compactHull)) return radius;
  const scale = proxyScaleFor(entity, manifest);
  const measuredBound = measuredCompactHullRadius(manifest) * scale;
  if (Number.isFinite(measuredBound)) return Math.max(radius, measuredBound);
  // Authored hulls and overflowing bounds keep the per-point behavior.
  for (const p of manifest.compactHull) {
    if (!Number.isFinite(p?.x) || !Number.isFinite(p?.z)) return radius;
    const bound = Math.hypot(p.x, p.z) * scale;
    if (Number.isFinite(bound)) radius = Math.max(radius, bound);
  }
  return radius;
}

// Presentation receives state, not the registry. Keep the current facade private and
// resolve only a verified current native pose; saved collar scalars are never a read source.
const ORCHARD_COLD_RESTORE_BOUNDARIES=new WeakMap();
const ORCHARD_RESTORE_CAPABILITIES=new WeakMap();

// B0 CHAOS CONTROL (SF_PHYS_CHAOS=1). Ports that move bodies out of Rapier are judged
// "plays the same": their digest drift must be no bigger than Rapier's own contact chaos. This
// switch makes that yardstick. It adds one fixed 0.5 ball far outside every arena straight to the
// owner's world. It never touches anything, but it takes a body and collider handle and an entry in
// the broadphase, so every later handle and pair order shifts exactly as a harmless world edit
// would. The owner never learns of it: it is not a record, so readback, census, quantized
// snapshots and body orders ignore it, and serialize() lifts it out before the world snapshot so
// adoption (which refuses unrepresented enabled bodies) still restores natively. The owner swaps
// its whole world on restore, rebuild and save canonicalization, so the body is tracked per world
// and re-added before the next sync of any world that lacks it. Off: nothing here runs.
const PHYSICS_CHAOS_BODIES = new WeakMap();
export const PHYSICS_CHAOS_CONTROL_POSITION = Object.freeze({ x: 100000, y: -100000, z: 100000 });
export const PHYSICS_CHAOS_CONTROL_RADIUS = 0.5;

export function physicsChaosControlEnabled() {
  return globalThis.process?.env?.SF_PHYS_CHAOS === '1';
}

export function physicsChaosControlBody(owner) {
  const world = owner?.world;
  return (world && PHYSICS_CHAOS_BODIES.get(world)) || null;
}

export function ensurePhysicsChaosControlBody(owner) {
  const world = owner?.world, R = owner?.RAPIER;
  if (!world || !R || typeof world.createRigidBody !== 'function') return null;
  const existing = PHYSICS_CHAOS_BODIES.get(world);
  if (existing) return existing;
  const p = PHYSICS_CHAOS_CONTROL_POSITION;
  const body = world.createRigidBody(R.RigidBodyDesc.fixed().setTranslation(p.x, p.y, p.z));
  world.createCollider(R.ColliderDesc.ball(PHYSICS_CHAOS_CONTROL_RADIUS), body);
  PHYSICS_CHAOS_BODIES.set(world, body);
  return body;
}

export function removePhysicsChaosControlBody(owner) {
  const world = owner?.world;
  const body = world ? PHYSICS_CHAOS_BODIES.get(world) : null;
  if (!body) return false;
  PHYSICS_CHAOS_BODIES.delete(world);
  if (world.getRigidBody(body.handle)) world.removeRigidBody(body);
  return true;
}

const IDLE_BODY_DIAGNOSTICS = Object.freeze({
  sg02Ready: false, sg02Bodies: 0, sg02DynamicBodies: 0, dynamicSleeping: 0, sg02Attachments: 0,
  sg02SyncMode: 'none', sg02SyncFullEntities: 0, sg02SyncStaticEntities: 0, sg02SyncDynamicEntities: 0,
});

function unsubscribePhysics(host) {
  const offs = host._unsubs;
  if (!offs) return;
  for (const off of offs) if (typeof off === 'function') off();
  offs.length = 0;
}

export const physics = {
  name: 'physics',
  // Let synchronous contact consumers validate a receipt with its issuing
  // owner without pulling the entire solver into their module graph.
  snapshotNativePhysicsImpact,
  // The snapshot payload is a freshly allocated plain object (base64 string + handle map);
  // nothing in it aliases live WASM state, so the defensive save clone is unnecessary.
  saveSnapshotOwned: true,
  init(ctx) {
    ORCHARD_RESTORE_CAPABILITIES.set(this,Object.freeze({}));
    this.state = ctx.state;
    this.registry = ctx.registry || null;
    registerOrchardPoseReader(ctx.state, this);
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this._scratch = [];
    this._prevPosScratch = { x: 0, z: 0 };
    this._projectileSweepLimitScratch = { x: 0, z: 0, expired: false };
    this._projectileSweepEnd = { x: 0, z: 0 };
    this._projectileFlightCtx = { ...projectileFlightDefaults, inputs: { continuation: null, receipt: null } };
    this._projectileVisited = [];
    this._broodSweepRequestScratch = { from: this._prevPosScratch, to: this._projectileSweepLimitScratch, radius: 0, projectile: null };
    this._broodHitScratch = { ok: false, wave: 0, kind: '', slot: -1, life: 0, t: Infinity, x: 0, z: 0 };
    this._segmentHitScratch = createSegmentHitRecord();
    this._bestSegmentHitScratch = createSegmentHitRecord();
    this._nearMissEmitted = new WeakSet();
    this._sg02FreshImpactEndpoints = [];
    this._impactContactWorld = null;
    this._impactContacts = new Map();
    this._dockStationId = null;
    this._gateEntityId = null;
    this._sg02 = null;
    this._sg02Init = null;
    this._sg02InitArmedAt = 0;
    this._sg02Token = 0;
    this._authoritativeStepReceipt = null;
    // Test seam: replaces the authority factory (a rejecting stub reproduces a failed Rapier init).
    this._sg02OwnerFactory = null;
    this._clearSg02Stall();
    this._pendingSg02Snapshot = null;
    this._nativeRestorePending = false;
    this._nativeRestoreDeferred = false;
    this._nativeRestoreContext = null;
    this._nativeRestoreLease = null;
    this._sg02CombatPhysics = createDeferredSg02CombatPhysicsPort(this);
    if (ctx.helpers && !ctx.helpers.combatPhysics) ctx.helpers.combatPhysics = this._sg02CombatPhysics;
    // Reinitialization owns the same cleanup as destruction, including a switch to no bus.
    unsubscribePhysics(this);
    if (this.bus && typeof this.bus.on === 'function') {
      const offs = this._unsubs ??= [];
      offs.push(this.bus.on('save:loaded', () => { clearPhysicalEffects(this.state); this._resetSg02AfterLoad(); }));
      offs.push(this.bus.on('game:newGame', () => {
        if (this._nativeRestoreLease) this.cancelRestore();
        clearPhysicalEffects(this.state);
      }));
      offs.push(this.bus.on('sector:exit', () => clearPhysicalEffects(this.state)));
      offs.push(this.bus.on('world:playerRelocated', () => this.seatRelocatedPlayerBody()));
      offs.push(this.bus.on('entity:destroyed', (receipt = {}) => {
        if (!this._nativeRestorePending && !this._nativeRestoreDeferred) {
          // The receipt rides into retirement: an Orchard ready pod settles its finite lot
          // from this same positive lifecycle event before its native lease is dropped.
          this._sg02?.retireEntity?.(receipt?.entity, receipt);
        }
      }));
    }
    const facade = this;
    let colliderCount = 0;
    let ccdBodyCount = 0;
    this._sg02DiagnosticsOwner = null;
    this._diag = {
      backend: 'custom',
      rapierReady: false,
      bodies: 0,
      // These two SG-02 counters walk the native records. Keep the diagnostic fields
      // enumerable and current for readers, without doing the walks in each fixed step.
      get colliders() { return facade._sg02DiagnosticsOwner?.countColliders() ?? colliderCount; },
      set colliders(value) { colliderCount = value; },
      get ccdBodies() { return facade._sg02DiagnosticsOwner?.countCcdBodies() ?? ccdBodyCount; },
      set ccdBodies(value) { ccdBodyCount = value; },
      rapierContacts: 0,
      rapierEvents: 0,
      ...IDLE_BODY_DIAGNOSTICS,
      sweptShipContacts: 0,
      sweptProjectileHits: 0,
      nearMissReceipts: 0,
      pickupCollections: 0,
      pickupPairChecks: 0,
      pickupSpatialQueries: 0,
      tickMs: 0,
      activityS0: 0,
      activityS1: 0,
      activityS2: 0,
      activityS3: 0,
      activityPhysicsBodies: 0,
      activitySetPieceRetains: 0,
      projectilePadFullScans: 0,
      projectilePadAdditions: 0,
      nativeBodyQuarantines: [],
    };
  },

  destroy() {
    if (this._nativeRestoreLease) this.cancelRestore();
    this._authoritativeStepReceipt = null;
    unsubscribePhysics(this);
  },

  update(dt, state) {
    this._authoritativeStepReceipt = null;
    if (this._nativeRestoreLease) return;
    // E2 sub-phase attribution. `ph` is the realm profiler; when it is off every phase
    // branch below is a single boolean read, so the production step is unchanged.
    const ph = getSimStepProfiler();
    const phOn = ph.active;
    let phT = phOn ? nowNs() : 0;
    tickPhysicalEffects(state, dt, this.helpers);
    reconcileMachineryBeforePhysics(state);
    reconcileLatchBeforePhysics(state);
    if (phOn) { ph.record('physics.pre', nowNs() - phT); phT = nowNs(); }
    const t0 = perfNow();
    this._diag.sweptShipContacts = 0;
    this._diag.sweptProjectileHits = 0;
    this._diag.nearMissReceipts = 0;
    this._diag.pickupCollections = 0;
    this._diag.pickupPairChecks = 0;
    this._diag.pickupSpatialQueries = 0;
    {
      const tick = state.tick;
      const owner = this._sg02;
      const world = owner?.world;
      const epoch = this._sg02Token;
      const tail = this._updateSg02DynamicAuthority(dt, state, SG02_LIVE_SYNC_OPTIONS);
      if (phOn) { ph.record('physics.authority', nowNs() - phT); phT = nowNs(); }
      let postPhaseStart = phT;
      this.collectPickups(state);
      if (phOn) {
        const end = nowNs();
        ph.record('physics.post.collectPickups', end - postPhaseStart);
        postPhaseStart = nowNs();
      }
      this.sweepProjectiles(dt, state, phOn ? ph : null, !!tail);
      if (phOn) {
        const end = nowNs();
        ph.record('physics.post.sweepProjectiles', end - postPhaseStart);
        postPhaseStart = nowNs();
      }
      this.updateDockRange(state);
      if (phOn) {
        const end = nowNs();
        ph.record('physics.post.updateDockRange', end - postPhaseStart);
        ph.record('physics.post', end - phT);
        phT = nowNs();
      }
      this._countCollisionPairWork(state);
      this._diag.tickMs = Math.max(0, perfNow() - t0);
      this._publishRuntime(state);
      if (phOn) { ph.record('physics.publish', nowNs() - phT); }
      if (tail && state.tick === tick && this._nativeStepCurrent(state, owner, world, epoch, tail, tick)) {
        this._authoritativeStepReceipt = { state, owner, world, epoch, tail, tick };
      }
      return;
    }
  },

  /** Tier-1 causal mirror of the pair-evaluation work this tick's solve already measured. */
  _countCollisionPairWork(state) {
    const tier1 = state.perfRuntime && state.perfRuntime.tier1;
    if (!tier1 || !tier1.isEnabled()) return;
    if (this._diag.rapierContacts > 0) {
      tier1.countCollisionPairs(this._diag.rapierContacts, 'sg02-contact-pairs');
    }
    if (this._diag.sweptShipContacts > 0) {
      tier1.countCollisionPairs(this._diag.sweptShipContacts, 'swept-ship-contacts');
    }
    if (this._diag.sweptProjectileHits > 0) {
      tier1.countCollisionPairs(this._diag.sweptProjectileHits, 'swept-projectile-hits');
    }
    if (this._diag.pickupPairChecks > 0) {
      tier1.countCollisionPairs(this._diag.pickupPairChecks, 'pickup-pair-checks');
    }
  },

  _publishRuntime(state) {
    state.physicsRuntime = state.physicsRuntime || {};
    state.physicsRuntime.diagnostics = this._diag;
    const runtime = state.physicsRuntime;
    // E2: the quantized per-body snapshot is a verification view (simSnapshot), not sim state.
    // Building it per tick allocated one record per body per step for a reader that only asks at
    // a checkpoint. Publish it only when a host explicitly opts in; otherwise install a lazy
    // accessor so a reader that dereferences `physicsRuntime.sg02Snapshot` (checks, probes,
    // snapshotSimState) still gets the identical rows at the moment it asks (E3 review F3).
    if (this._sg02 && this._diag.backend === 'rapier-dynamic') {
      if (!this._sg02SnapshotProvider) {
        this._sg02SnapshotProvider = () => (this._sg02 ? this._sg02.quantizedSnapshot({ liveOnly: true }) : []);
      }
      runtime.sg02SnapshotProvider = this._sg02SnapshotProvider;
      if (shouldPublishSg02Snapshot(state)) {
        publishSg02Snapshot(runtime, this._sg02SnapshotProvider);
      } else {
        installLazySg02Snapshot(runtime, this._sg02SnapshotProvider);
      }
    } else {
      removeSg02Snapshot(runtime);
      delete runtime.sg02SnapshotProvider;
    }
  },

  // True once a backend owner object exists. A pre-restore warm-up must only ever start the
  // module init — calling prepareBackend while `_sg02` is live would sync and step the outgoing
  // run's entities into the authority (and drain stale contact receipts) before the incoming
  // save replaces them. With no owner the same call stops at init, which is the only overlap
  // the early lane wants.
  hasResolvedSg02Owner() {
    return this._sg02 != null;
  },

  hasCompletedAuthoritativeStep(state, tick) {
    const receipt = this._authoritativeStepReceipt;
    return !!receipt && receipt.state === state && receipt.tick === tick
      && this._nativeStepCurrent(state, receipt.owner, receipt.world, receipt.epoch, receipt.tail, tick);
  },

  _despawnExhaustedSg02NativeBodies(state) {
    const rows = this._sg02?.takeExhaustedNativeBodyRebuilds?.();
    if (!rows?.length) return;
    const removeEntity = this.helpers?.removeEntity;
    for (const row of rows) {
      const entity = row?.entity;
      if (!entity || state.entities?.get(row.id) !== entity || entity.alive === false
        || entity.occupantGeneration !== row.life) continue;
      const isPlayer = state.playerId != null && row.id === state.playerId;
      const diagnostic = {
        kind: 'native-body-quarantined',
        id: row.id,
        type: entity.type,
        life: row.life,
        attempts: row.attempts,
        tick: state.tick,
        player: isPlayer,
        preEngine: row.preEngine === true,
        outcome: isPlayer ? 'player-defeat' : 'despawn',
        error: String(row.error || 'unknown native body construction failure').slice(0, 240),
      };
      const log = this._diag.nativeBodyQuarantines;
      log.push(diagnostic);
      if (log.length > 16) log.splice(0, log.length - 16);
      if (isPlayer) {
        // The lifetime table must never silently delete the pilot's hull. Combat owns the
        // ordinary ship-lost transition: leave the wreck in the world, publish the after-action
        // receipt, and let recovery/permadeath resolve exactly as any other player death does.
        const combat = this.registry?.get?.('combat');
        if (combat && typeof combat.kill === 'function') {
          combat.kill(entity, null, {
            context: 'physics_failure',
            tag: 'physics_failure',
            origin: { kind: 'physics_failure', id: PHYSICS_NATIVE_BODY_FAILED_REASON },
            dominantLayer: 'hull',
          });
        }
        continue;
      }
      if (typeof removeEntity === 'function') {
        removeEntity(row.id, { reason: PHYSICS_NATIVE_BODY_FAILED_REASON });
      }
    }
  },

  canStepAuthoritativeWorld(state) {
    return this.state === state && !!this._sg02?.world
      && !this._nativeRestorePending && !this._nativeRestoreDeferred
      && this._sg02.orchardAuthorityAvailable();
  },

  _nativeStepCurrent(state, owner, world, epoch, tail, tick) {
    return !!owner && this.state === state && this._sg02 === owner && owner.world === world
      && this._sg02Token === epoch && !this._nativeRestorePending && !this._nativeRestoreDeferred
      && tail.canonicalTick === tick && tail.nativeTick === owner.tick && owner.completedOrchardTail() === tail
      && owner.orchardAuthorityAvailable();
  },

  readOrchardFramePose(entity) { return this._readOrchardBody(entity, false); },
  readOrchardPodReady(entity) { return this._readOrchardBody(entity, true); },

  // A native read may cross a restore or entity replacement. Both readers
  // must still own the same body on return.
  _readOrchardBody(entity, pod) {
    const state = this.state, owner = this._sg02, world = owner?.world;
    const life = entity?.occupantGeneration, entities = state?.entities;
    const current = () => this.state === state && this._sg02 === owner && owner?.world === world
      && isCurrentOrchardPoseReader(state, this) && state.entities === entities && entities?.get(entity?.id) === entity
      && entity?.occupantGeneration === life && !this._nativeRestorePending && !this._nativeRestoreDeferred
      && !owner?._pendingNativeRebuilds?.size && owner?.orchardAuthorityAvailable() && this._diag.sg02Ready === true;
    try {
      if (!owner || !entity || !current()) return null;
      const pose = pod ? owner.readOrchardPodReady(entity, state) : owner.readOrchardFramePose(entity);
      return current() ? pose : null;
    } catch (_) { return null; }
  },

  /**
   * Save-envelope physics payload: the owner's body records (schema 5) plus the entity-side
   * sidecars. Load rebuilds Rapier from the entities and applies these records, so nothing here
   * touches the solver; serialize() returns null whenever SG-02 is not the live authority so
   * non-rapier saves stay untouched.
   */
  serialize() {
    if(this._nativeRestorePending || this._nativeRestoreDeferred)return null;
    const owner = this._sg02;
    if (!owner || typeof owner.exportBodyRecords !== 'function') return null;
    // B0: the chaos-control body is not the owner's save state; the next sync re-adds it on whatever
    // world is then live, the same point a loaded continuation adds it.
    if (physicsChaosControlEnabled()) removePhysicsChaosControlBody(owner);
    try {
      const payload = owner.exportBodyRecords();
      // An uninterrupted contact can go many ticks without a force event.
      // Keep the episode, but only the immediately preceding speed affects a re-hit.
      if (payload && this._impactContactWorld === owner.world && this._impactContacts?.size) {
        const contacts = [];
        const current = (id, rec) => owner.records.get(id) === rec && rec.entity.id === id
          && rec.entity.alive !== false && !recordBelongsToPriorLife(rec, rec.entity);
        for (const pair of this._impactContacts.values()) {
          if (!current(pair.aId, pair.a) || !current(pair.bId, pair.b)
            || !Object.hasOwn(payload.bodies, pair.aId) || !Object.hasOwn(payload.bodies, pair.bId)) continue;
          const a = String(pair.aId), b = String(pair.bId);
          const speed = pair.tick === this.state.tick ? Math.max(0, pair.closingSpeed) : 0;
          contacts.push(a < b ? [a, b, speed] : [b, a, speed]);
        }
        if (contacts.length) payload.impactContacts = contacts;
      }
      const anchoredRecoil = collectAnchoredRecoil(this.state);
      if (!anchoredRecoil) return payload || null;
      // Entity-side recoil must also survive a save with no native rows.
      if (!payload) return { anchoredRecoil };
      payload.anchoredRecoil = anchoredRecoil;
      return payload;
    } catch (err) {
      console.error('[physics] SG-02 body record export failed', err);
      return null;
    }
  },

  deserialize(payload, options = {}) {
    this._nativeRestoreLease = null;
    this._pendingSg02Snapshot = payload && typeof payload === 'object' ? payload : null;
    this._pendingAnchoredRecoil = sanitizeAnchoredRecoil(payload?.anchoredRecoil, payload?.frameOrigin);
    this._nativeRestorePending = true;
    this._nativeRestoreDeferred = options.deferNative === true;
    this._nativeRestoreContext = null;
    if(this._nativeRestoreDeferred)ORCHARD_COLD_RESTORE_BOUNDARIES.set(this,{state:this.state,payload:this._pendingSg02Snapshot});else ORCHARD_COLD_RESTORE_BOUNDARIES.delete(this);
  },

  // Called by the existing save owner after its event drain and semantic reference resume,
  // before autosave capture or visual admission. No clock/polling or second restore loop.
  completeRestore(options = {}) {
    if (this._nativeRestoreLease) return;
    this._beginNativeRestore(options);
    if (this._sg02) this._finishNativeRestore();
  },

  _beginNativeRestore(options) {
    const boundary = ORCHARD_COLD_RESTORE_BOUNDARIES.get(this);
    ORCHARD_COLD_RESTORE_BOUNDARIES.delete(this);
    const cold = boundary && boundary.state === this.state && boundary.payload === this._pendingSg02Snapshot
      && this._nativeRestorePending && this._nativeRestoreDeferred;
    this._nativeRestoreDeferred = false;
    this._nativeRestoreContext = cold ? options : null;
    this._nativeRestorePending = true;
  },

  cancelRestore() {
    this._nativeRestoreLease = null;
    ORCHARD_COLD_RESTORE_BOUNDARIES.delete(this);
    this._pendingSg02Snapshot = null;
    this._pendingAnchoredRecoil = null;
    this._nativeRestoreContext = null;
    this._nativeRestoreDeferred = false;
    this._nativeRestorePending = true;
  },

  // Stepped twin of completeRestore: the save epilogue drives it via yield* so the
  // JS reconcile legs and the per-body collider mints pace across presented beats.
  // The WASM adopt stays one step (an un-sliceable invoke); the fallback rebuild
  // batches bodies under syncFromEntitiesSteps and commits atomically.
  *completeRestoreSteps(options = {}) {
    if (this._nativeRestoreLease) return 'superseded';
    this._beginNativeRestore(options);
    if (!this._sg02) return false;
    return yield* this._driveNativeRestoreSteps();
  },

  *_driveNativeRestoreSteps() {
    // Only the paced driver may finish this restore while it has a staged world.
    const lease = {};
    this._nativeRestoreLease = lease;
    this._diag.rapierReady = false;
    this._diag.sg02Ready = false;
    try {
      return yield* this._finishNativeRestoreSteps(lease);
    } finally {
      if (this._nativeRestoreLease === lease) this._nativeRestoreLease = null;
    }
  },

  // Reconcile and commit once for both callers. The immediate path never yields
  // or takes a lease. The paced path verifies its lease after every pause.
  *_finishNativeRestoreSteps(lease, paced = true) {
    const live = () => this._sg02 && this._nativeRestorePending && !this._nativeRestoreDeferred;
    if (!live()) return false;
    const state = this.state;
    const payload = this._pendingSg02Snapshot;
    const restoreTick = state.tick;
    const owner = this._sg02, restoreContext = this._nativeRestoreContext;
    const context = restoreContext || {};
    const restoreIdRemap = context.entityIdRemap || state.sessionEntityIdRemap;
    const retainedCells = [
      ['state', state], ['_sg02', owner], ['_sg02Token', this._sg02Token],
      ['_nativeRestoreContext', restoreContext], ['_pendingSg02Snapshot', payload],
      ['_nativeRestorePending', true], ['_nativeRestoreDeferred', false],
    ];
    const current = () => (!paced || this._nativeRestoreLease === lease) && retainedCells.every(([key, value]) => {
      const field = Object.getOwnPropertyDescriptor(this, key);
      return field && 'value' in field && field.value === value;
    });
    if (restoreContext !== null && !bodyRestore.contextCurrent(restoreContext)) {
      this._diag.rapierReady = this._diag.sg02Ready = false;
      return false;
    }
    resetActivityRuntimeForRestore(state);
    if (paced) {
      yield 'native-restore-activity-reset';
      if (!live() || !current()) return 'superseded';
    }
    reconcileMachineryBeforePhysics(state);
    if (paced) {
      yield 'native-restore-machinery-reconciled';
      if (!live() || !current()) return 'superseded';
    }
    reconcileLatchBeforePhysics(state);
    if (paced) {
      yield 'native-restore-latch-reconciled';
      if (!live() || !current()) return 'superseded';
    }
    const activity = ensureActivityClassified(state);
    const entities = activity ? [...activity.physicsStatics, ...activity.physicsDynamics] : state.entityList;
    if (!current()) return 'superseded';
    // Recoil selects the body type and saved pose
    // before native adoption or fallback rebuild claims the regenerated entities.
    applyAnchoredRecoil(this._pendingAnchoredRecoil, entities, state);
    this._pendingAnchoredRecoil = null;
    if (!current()) return 'superseded';
    const orchardRestoreInputs = bodyRestore.capture(restoreContext, state, entities, this, ORCHARD_RESTORE_CAPABILITIES.get(this));
    if (orchardRestoreInputs === false) { this._diag.rapierReady = false; this._diag.sg02Ready = false; return false; }
    // The one load path: Rapier is rebuilt from the entities and the saved body records are applied to it.
    const inputs = {
      frameOrigin: worldFrameOrigin(state), frameOriginSeq: worldFrameOriginSeq(state),
      floorLaw: resolveArenaFloorLaw(state),
      bodyRecords: payload, bodyRecordsTick: restoreTick,
      restoredImpactContacts: [],
      bodyRecordsCurrent: () => current() && state.tick === restoreTick
        && (context.entityIdRemap || state.sessionEntityIdRemap) === restoreIdRemap,
      entityIdRemap: restoreIdRemap,
      dressingById: state.world?.dressing?.byId,
      liveEntities: state.entities,
      orchardRestoreInputs,
      orchardColdRestore:this._nativeRestoreContext!==null,
      orchardFiniteState:this._nativeRestoreContext!==null?state:undefined,
    };
    if (paced) {
      for (const step of owner.rebuildWorldFromEntitiesSteps(entities, inputs)) {
        yield step;
        // Closing the staged iterator disposes its scratch world before it can commit.
        if (!current()) return 'superseded';
      }
    } else owner.rebuildWorldFromEntities(entities, inputs);
    if (!current()) return 'superseded';
    owner.reseedWorldPoseBindings?.();
    this._impactContactWorld = owner.world;
    this._impactContacts = new Map();
    for (const [a, b, closingSpeed] of inputs.restoredImpactContacts) {
      const aId = a.entity.id, bId = b.entity.id;
      const key = impactPairKeyFor(idKey(aId), idKey(bId));
      this._impactContacts.set(key, { key, aId, bId, a, b, closingSpeed,
        tick: restoreTick, colliderA: null, colliderB: null });
    }
    this._pendingSg02Snapshot = null;
    this._nativeRestorePending = false;
    this._nativeRestoreContext = null;
    // The committed world sits exactly at the saved boundary, so it can answer pose and
    // motion reads before the first ordinary step. Continue promises that boundary to the
    // first presented frame; every refusal above still leaves both flags fail-closed.
    this._diag.rapierReady = true;
    this._diag.sg02Ready = true;
    if (!state.physicsRuntime) state.physicsRuntime = {};
    state.physicsRuntime.nativeRestore = nativeRestoreReceipt(payload, context);
    return true;
  },

  _finishNativeRestore(onStage = null) {
    if (!this._sg02 || !this._nativeRestorePending || this._nativeRestoreDeferred || this._nativeRestoreLease) return false;
    if (onStage) {
      // Drain the same staged rebuild synchronously on Launch. Each yield is real
      // work (including every 16 collider mints), with one atomic roster commit.
      for (const step of this._driveNativeRestoreSteps()) onStage(step ?? 'roster-chunk');
      return !this._nativeRestorePending;
    }
    return this._finishNativeRestoreSteps(null, false).next().value === true;
  },

  async prepareBackend(state, options = {}) {
    // Synchronous headless simulations also use the native flight columns.
    // Worker hosts have already loaded them before constructing this state.
    const receipt = this.helpers.nativeReceipt;
    const current = () => this.state === state && this.helpers.nativeReceipt === receipt
      && this.helpers.nativeWorldCurrent?.() !== false;
    if (!current()) return false;
    if (!receipt) await preloadBattleCore();
    if (!current()) return false;
    const reset = options.reset === true;
    if (options.sg02Snapshot && typeof options.sg02Snapshot === 'object') {
      // An explicit payload wins over a deserialized stash — the deterministic reload lane
      // passes the envelope it just wrote so the post-reset owner adopts its own saved world
      // even though a live owner absorbed the load boundary first.
      this._nativeRestoreLease = null;
      this._pendingSg02Snapshot = options.sg02Snapshot;
      this._nativeRestorePending = true;
    }
    if (reset) this._nativeRestorePending = true;
    const initTimeoutMs = Number.isFinite(options.initTimeoutMs)
      ? Math.max(0, options.initTimeoutMs)
      : SG02_INIT_PREPARE_TIMEOUT_MS;
    // Waits that attach to a pending init get the init's remaining envelope, not
    // a fresh window: a promise already past its own bound is treated as dead
    // instead of re-paying the full timeout on a stale capture.
    const sg02InitJoinMs = () => {
      const armedAt = this._sg02InitArmedAt;
      if (!Number.isFinite(armedAt) || armedAt <= 0) return initTimeoutMs;
      return Math.max(0, initTimeoutMs - (perfNow() - armedAt));
    };
    const { onStage } = options;
    const waitForInit = async (budgetMs) => {
      let timer;
      const settled = Promise.race([
        Promise.resolve(this._sg02Init).then(() => true, () => true),
        new Promise(resolve => { timer = setTimeout(() => resolve(false), budgetMs); }),
      ]);
      // Arm the native deadline first. The supervisor only covers silence while
      // this wait owns the worker, including the residual budget on a join.
      onStage?.('sg02-init', budgetMs);
      try { return await settled; }
      finally {
        clearTimeout(timer);
        onStage?.('sg02-wait-ended');
      }
    };
    // An explicit prepare is bounded by user action — a backoff residual short enough
    // to fit inside the init envelope is worth waiting out so the prepare mints a real
    // attempt instead of fast-answering `false` on a skipped mint. Per-tick callers
    // retry every sim tick no attempt is pending (the `_sg02Init`/`_sg02` gate in
    // _updateSg02DynamicAuthority); the runtime's own failure window still refuses the
    // mint inside loadRapierCompatRuntime itself (that's what the window exists for).
    // Reset prepares wait too: in this state (`!_sg02Init && !_sg02`) the reset's
    // _disableSg02DynamicAuthority is a pure no-op — no live authority, no token bump —
    // so the exclusion only bought an instant PHYSICS_BACKEND_UNAVAILABLE bounce.
    if (!this._sg02Init && !this._sg02) {
      const remainingMs = rapierRuntimeBlockedRemainingMs();
      if (remainingMs > 0 && remainingMs <= initTimeoutMs) {
        const sg02TokenAtDefer = this._sg02Token;
        onStage?.('sg02-retry-delay', remainingMs + 1);
        await new Promise((resolve) => { setTimeout(resolve, remainingMs + 1); });
        if (!current()) return false;
        onStage?.('sg02-retry-ready');
        if (sg02TokenAtDefer !== this._sg02Token) {
          // A concurrent prepare minted while this one waited out the window —
          // the fresher call owns the race, but a `false` here is what the live
          // caller's waitForPhysics reads as backend-failure → the deterministic
          // backend bounce under overlapping Continue+reset clicks. Adopt the
          // winner's in-flight init on the same envelope instead.
          if (this._sg02Init) {
            const joined = this._sg02Token;
            if (!await waitForInit(sg02InitJoinMs()) || !current() || this._sg02Token !== joined || !this._sg02) return false;
            this._updateSg02DynamicAuthority(0, state, SG02_PREPARE_SYNC_OPTIONS);
            this._diag.tickMs = 0;
            this._publishRuntime(state);
            return this._diag.sg02Ready === true && !this._sg02?._pendingNativeRebuilds?.size;
          }
          return false;
        }
      }
    }
    if (reset) {
      // A reset prepare while an init is still pending used to stamp a new token
      // and mint a second concurrent wasm world-init (the loser ran to
      // completion before dispose). Await the pending init's settle on the same
      // envelope so N overlapping clicks can't fan out N inits.
      if (this._sg02Init) {
        const joined = this._sg02Token;
        await waitForInit(sg02InitJoinMs());
        if (!current() || this._sg02Token !== joined) return false;
      }
      this._disableSg02DynamicAuthority();
    }
    const initBeforePrepare = this._sg02Init;
    // A late init may still install its owner, but cannot report for a retired RPC.
    let report = onStage;
    this._updateSg02DynamicAuthority(0, state, null, report && (name => report?.(name)));
    if (this._sg02Init) {
      const sg02TokenAtPrepare = this._sg02Token;
      const budgetMs = this._sg02Init === initBeforePrepare ? sg02InitJoinMs()
        : reset ? initTimeoutMs : SG02_INIT_PREPARE_TIMEOUT_MS;
      const settled = await waitForInit(budgetMs);
      report = null;
      // A retry/reset that landed during the wait owns the authority now: this stale
      // tail must not run an out-of-schedule step, drain the new owner's contact
      // receipts early, or stomp its runtime diagnostics.
      if (!current() || sg02TokenAtPrepare !== this._sg02Token) return false;
      if (!settled) {
        dedupWarn('physics:sg02-init-timeout', '[physics] SG-02 dynamic authority init did not settle within'
          + ` ${Math.round(budgetMs)} ms; startup fails closed to a retryable state instead of`
          + ' holding the session frozen at loading. A late init still installs for the next attempt.');
        this._diag.sg02InitTimedOut = true;
        this._diag.tickMs = 0;
        this._publishRuntime(state);
        return false;
      }
      // A rejected init belongs to this attempt. Do not start an unobserved
      // second world while the caller is already handling failure.
      if (!this._sg02) return false;
    }
    this._updateSg02DynamicAuthority(0, state, SG02_PREPARE_SYNC_OPTIONS);
    this._diag.tickMs = 0;
    this._publishRuntime(state);
    return this._diag.sg02Ready === true && !this._sg02?._pendingNativeRebuilds?.size;
  },

  collectPickups(state) {
    const pickups = (state.entityIndex && state.entityIndex.pickups) || state.entityList;
    const collectors = (state.entityIndex && state.entityIndex.shipLike) || state.entityList;
    if (!pickups || !collectors || !pickups.length || !collectors.length) return;
    // Sweep the smaller lane. A footprint includes the other body's radius
    // across cell boundaries. Before the prelude use the matching typed lane.
    const byCollector = collectors.length <= pickups.length;
    const sources = byCollector ? collectors : pickups;
    const targets = byCollector ? pickups : collectors;
    const sourceLive = byCollector ? isPickupCollector : isLivePickup;
    const targetLive = byCollector ? isLivePickup : isPickupCollector;
    const spatial = hasStepSpatialQuery(state);
    const out = this._scratch ||= [];
    let compareOrder;
    for (const source of sources) {
      if (!sourceLive(source)) continue;
      const nearby = spatial ? gatherPickupPartners(state, source, byCollector, out) : targets;
      this._diag.pickupSpatialQueries++;
      if (nearby === out) {
        let count = 0;
        for (const body of out) if (targetLive(body)) out[count++] = body;
        out.length = count;
        // A contested pod or the last cargo slot must follow the same lane
        // order whichever side we queried. Rank only on a potential tie.
        if (count > 1) {
          if (!compareOrder) {
            const rank = new Map();
            for (let i = 0; i < targets.length; i++) rank.set(targets[i], i);
            compareOrder = (a, b) => rank.get(a) - rank.get(b);
          }
          out.sort(compareOrder);
        }
      }
      for (const body of nearby) {
        if (!source.alive) break;
        if (!targetLive(body)) continue;
        this._diag.pickupPairChecks++;
        if (byCollector) this._tryCollectPickup(body, source);
        else this._tryCollectPickup(source, body);
      }
    }
  },

  _tryCollectPickup(pk, col) {
    if (!isPickupCollector(col)) return false;
    if (!canCollide(pk, col) && !canCollide(col, pk)) return false;
    const dx = col.pos.x - pk.pos.x;
    const dz = col.pos.z - pk.pos.z;
    const rsum = (col.radius || 0) + (pk.radius || 0);
    if (dx * dx + dz * dz > rsum * rsum) return false;
    return this._applyPickupCollection(pk, col, this.bus, this.state);
  },

  _applyPickupCollection(pk, col, bus, state) {
    // Player-reserved pickups are authored world objects: a non-player collector (NPC hulls and
    // drones can full-consume an ordinary pickup) leaves one in place instead of eating it.
    if (pk && pk.data && pk.data.playerCollectOnly === true
      && col && col.id !== (state && state.playerId)) return false;
    // CX-093: a thrown repair canister mid-flight heals whatever it hits via combat's repair
    // impact path instead of being silently swallowed by generic cargo collection.
    if (isRepairCanisterEntity(pk)
      && Number.isFinite(pk.data?.thrownRepairUntil)
      && pk.data.thrownRepairUntil >= (state?.simTime ?? 0)) return false;
    // D92: a pod somebody has title to (freight custody annotation, salvor claim, named owner)
    // is not free loot. Physics decides contact; the custody owners decide consumption on the
    // receipt — but the legacy full-consume default let a passing lawful liner vacuum owned and
    // claimed freight. Only the owner, the claim-holding salvor, an outlaw, or the player gets a
    // receipt asked for at all; every other hull passes through and the pod stays in the world.
    if (!pickupCustodyAllowsCollector(pk, col, state && state.playerId)) return false;
    if (pickupAcceptanceRetryBlocks(
      pk && pk.data,
      col && col.id,
      state && state.playerId,
      state && state.simTime,
      { state, pickup: pk, collector: col },
    )) return false;
    const requested = finiteWholePickupAmount(pk && pk.data && pk.data.amount);
    if (requested <= 0) {
      // Invalid physical quantities are quarantined without publishing a collectible event. Leaving
      // Infinity/NaN/missing amounts alive would create an inexhaustible overlap source.
      clearPickupAcceptanceRetry(pk && pk.data);
      pk.alive = false;
      return false;
    }
    const payload = emitPickupCollected(bus, pk, col);
    const acceptance = resolvePickupAcceptance(payload, requested);
    if (acceptance.rejected <= 0) {
      pk.alive = false;
    } else if (acceptance.accepted > 0) {
      pk.data = pk.data || {};
      writePickupRemainder(pk.data, acceptance.rejected);
    }
    if (acceptance.rejected > 0) {
      pk.data = pk.data || {};
      const ownerRetryAt = Number(payload.acceptanceRetryAt);
      setPickupAcceptanceRetry(
        pk.data,
        col && col.id,
        Number.isFinite(ownerRetryAt)
          ? ownerRetryAt
          : (state.simTime || 0) + PICKUP_ACCEPTANCE_RETRY_S,
        { state, pickup: pk, collector: col },
      );
    } else if (pk.data) {
      clearPickupAcceptanceRetry(pk.data);
    }
    if (acceptance.accepted > 0 || acceptance.legacyFullConsume) this._diag.pickupCollections++;
    return acceptance.accepted > 0 || acceptance.legacyFullConsume;
  },

  _updateSg02DynamicAuthority(dt, state, nativeSyncOptions = null, onStage = null) {
    this._diag.backend = 'rapier-dynamic';
    // A missing authority retries every tick the sim runs — the only gate is whether an
    // attempt is already pending. The runtime's wall-clock failure window refuses inside
    // loadRapierCompatRuntime itself: a refused mint is one rejected promise, never a
    // re-paid WASM bootstrap, so host timing never picks which tick an attempt lands on.
    if (!this._sg02Init && !this._sg02) {
      const token = ++this._sg02Token;
      const receipt = this.helpers.nativeReceipt;
      const current = () => token === this._sg02Token && this.state === state
        && receipt === this.helpers.nativeReceipt && this.helpers.nativeWorldCurrent?.() !== false;
      const init = (this._sg02OwnerFactory || createSg02DynamicBodyOwner)({
        orchardRestoreCapability:ORCHARD_RESTORE_CAPABILITIES.get(this),
        mode: 'rapier-dynamic',
        publishTelemetry: shouldPublishSg02Telemetry(state),
        frameOrigin: worldFrameOrigin(state),
        frameOriginSeq: worldFrameOriginSeq(state),
      })
        .then((owner) => {
          if (!current()) {
            if (owner && typeof owner.dispose === 'function') owner.dispose();
            // A discarded init must release the slot: while _sg02 is null and _sg02Init
            // still holds this settled promise no update ever re-initializes the
            // authority, and every live flight tick silently freezes (D26).
            if (this._sg02Init === init) this._sg02Init = null;
            return null;
          }
          this._sg02 = owner;
          this._syncSg02FrameOrigin(state);
          onStage?.('sg02-ready');
          if (this._nativeRestorePending && !this._nativeRestoreDeferred) this._finishNativeRestore(onStage);
          return owner;
        })
        .catch((err) => {
          if (current()) {
            dedupWarn('physics:sg02-authority-failed', '[physics] SG-02 dynamic authority failed; craft motion is fail-closed', err);
            // Setup can fail after the world and its event queue were created.
            if (this._sg02) this._disableSg02DynamicAuthority();
            // A settled rejection is what makes a missing authority a real stall (see _noteSg02Unavailable).
            this._sg02StallRejected = true;
          }
          // Whatever the token state, this promise can no longer deliver an owner;
          // release the slot so a later update retries instead of freezing flight (D26).
          if (this._sg02Init === init) this._sg02Init = null;
          return null;
        });
      this._sg02Init = init;
      this._sg02InitArmedAt = perfNow();
    }

    if (!this._sg02) {
      this._diag.rapierReady = false;
      Object.assign(this._diag, IDLE_BODY_DIAGNOSTICS);
      this._noteSg02Unavailable(state);
      return;
    }

    if (this._nativeRestoreDeferred) {
      // Projectile flight is JS-owned (flyProjectiles), not native: keep rounds moving
      // on any live tick even while the native restore is deferred, or they lag a tick
      // behind straight play after every Continue.
      if (dt > 0) this._integrateProjectiles(state, this._sg02, 1);
      return;
    }
    if (this._nativeRestorePending) this._finishNativeRestore(onStage);
    if (this._nativeRestorePending) {
      if (dt > 0) this._integrateProjectiles(state, this._sg02, 1);
      this._diag.rapierReady=false;this._diag.sg02Ready=false;return;
    }
    if (!this._sg02?.orchardAuthorityAvailable()) {
      const retainedOwner=this._sg02,retainedWorld=retainedOwner?.world,retainedEpoch=this._sg02Token;
      const recovered=retainedOwner?.recoverOrchardFrame();
      if(this._sg02!==retainedOwner || retainedOwner?.world!==retainedWorld || this._sg02Token!==retainedEpoch || this.state!==state)return;
      if(!recovered || !retainedOwner.orchardAuthorityAvailable()) {
        this._diag.rapierReady=false;this._diag.sg02Ready=false;return;
      }
    }
    this._noteSg02Available();
    const phPre = getSimStepProfiler();
    const phPreOn = phPre.active;
    let phPreT = phPreOn ? nowNs() : 0;
    const owner = this._sg02, world = owner.world, epoch = this._sg02Token, tick = state.tick;
    owner.publishTelemetry = shouldPublishSg02Telemetry(state);
    this._syncSg02FrameOrigin(state);
    // FLOOR-GRAVITY-1: the arena's floor law (one per arena; open space has none). Set before
    // the sync so a law change re-mints its loose bodies in this same tick.
    if (typeof owner.setFloorLaw === 'function') owner.setFloorLaw(resolveArenaFloorLaw(state), foundryLift(state));
    owner.setDepthBoxes(state.depthBoxes || null);
    this._queueSectorFenceImpulses(dt, state);
    // Install once per world before its first sync, including after a restore.
    if (physicsChaosControlEnabled()) ensurePhysicsChaosControlBody(owner);
    if (this._syncSg02DynamicAuthorityEntities(state, nativeSyncOptions) === false) {
      this._diag.rapierReady = false;
      this._diag.sg02Ready = false;
      this._diag.sg02NativeSyncRefused = true;
      return;
    }
    this._diag.sg02NativeSyncRefused = false;
    this._despawnExhaustedSg02NativeBodies(state);
    if (phPreOn) { phPre.record('physics.sync', nowNs() - phPreT); phPreT = nowNs(); }
    this._reconcileCombatPhysicsBeforeStep();
    if (phPreOn) { phPre.record('physics.attachReconcile', nowNs() - phPreT); phPreT = nowNs(); }
    if (this._sg02 !== owner || owner.world !== world || this._sg02Token !== epoch || this.state !== state
      || state.tick !== tick || this._nativeRestorePending || this._nativeRestoreDeferred) return;
    const previousTail = owner.completedOrchardTail();
    const nativeTickBefore = owner.tick;
    const sdiag = owner.step(dt, tick, SG02_STEP_SUMMARY_OPTIONS);
    if (owner.tick === nativeTickBefore && dt > 0) {
      // First step after a restore can complete zero native steps (boundary not yet
      // ready): projectile flight is JS-owned, so keep rounds moving on the live tick
      // instead of lagging one tick behind straight play after every Continue.
      this._integrateProjectiles(state, owner, 1);
    }
    if (owner.tick !== nativeTickBefore) {
      this._integrateProjectiles(state, owner, owner.tick - nativeTickBefore);
    }
    if (phPreOn) { phPre.record('physics.worldStep', nowNs() - phPreT); phPreT = nowNs(); }
    const tail = owner.completedOrchardTail();
    if (this._sg02 !== owner || owner.world !== world || this._sg02Token !== epoch || this.state !== state
      || state.tick !== tick || this._nativeRestorePending || this._nativeRestoreDeferred) return;
    // Publish native and projectile motion before contact listeners and later systems query it,
    // including quiet ticks without a projectile sweep.
    if (dt > 0) syncStepSpatialQuery(state);
    const impactProfile = phPreOn ? { busNs: 0, fresh: 0, carried: 0, emitted: 0, listeners: null } : null;
    const sg02ImpactCount = owner.publishCompletedOrchardContacts(tail,
      () => this._emitSg02ContactImpacts(state, impactProfile, owner.tick !== nativeTickBefore));
    const landings = typeof owner.drainFloorLandings === 'function' ? owner.drainFloorLandings() : null;
    if (landings && this.bus && typeof this.bus.emit === 'function') {
      for (const landing of landings) this.bus.emit('physics:floorLanding', landing);
    }
    if (impactProfile) {
      phPre.record('physics.impacts', nowNs() - phPreT);
      phPre.record('physics.impacts.fanout', impactProfile.busNs);
      this._diag.lastImpactProfile = impactProfile;
    }
    if(this._sg02!==owner || owner.world!==world || this._sg02Token!==epoch || this.state!==state) return;
    if(!owner.orchardAuthorityAvailable()) {this._diag.rapierReady=false;this._diag.sg02Ready=false;return;}
    this._diag.rapierReady = true;
    this._diag.sg02Ready = true;
    // Contact consumers that require idle native custody settle synchronously after
    // the guarded tail, before the ordinary core lifetime sweep. Quiet ticks emit nothing.
    if (sg02ImpactCount > 0) {
      this.bus?.emit?.('physics:contactsCompleted', { backend: 'rapier-dynamic', tick: state.tick });
      if (this._sg02 !== owner || owner.world !== world || this._sg02Token !== epoch || this.state !== state) return;
      if (!owner.orchardAuthorityAvailable()) { this._diag.rapierReady=false;this._diag.sg02Ready=false;return; }
    }
    this._diag.sg02InitTimedOut = false;
    this._diag.bodies = sdiag.bodies;
    this._sg02DiagnosticsOwner = owner;
    this._diag.rapierContacts = sg02ImpactCount;
    this._diag.rapierEvents = sg02ImpactCount;
    this._diag.sg02Bodies = sdiag.bodies;
    this._diag.sg02DynamicBodies = sdiag.dynamicBodies || 0;
    this._diag.dynamicSleeping = sdiag.dynamicSleeping || 0;
    this._diag.sg02Attachments = sdiag.attachments || 0;
    this._diag.sg02SyncMode = sdiag.syncMode || 'none';
    this._diag.sg02SyncFullEntities = sdiag.syncFullEntities || 0;
    this._diag.sg02SyncStaticEntities = sdiag.syncStaticEntities || 0;
    this._diag.sg02SyncDynamicEntities = sdiag.syncDynamicEntities || 0;
    if (tail && tail !== previousTail && sg02ImpactCount != null) return tail;
  },

  /** Calls back with every body whose hull is against this one's after the last step, however gently. */
  eachTouching(id, visit) {
    for (const pair of this._impactContacts?.values() || []) {
      if (pair.aId === id) visit(pair.b.entity);
      else if (pair.bId === id) visit(pair.a.entity);
    }
  },

  _emitSg02ContactImpacts(state, impactProfile = null, solved = true) {
    if (!this._sg02 || typeof this._sg02.drainContactImpacts !== 'function') return 0;
    const drained = this._sg02.drainContactImpacts();
    const fresh = Array.isArray(drained) ? drained : [];
    if (impactProfile) { impactProfile.fresh = fresh.length; impactProfile.carried = 0; }
    // Force events recur while bodies press together. Retain each emitted pair until
    // the native narrow phase reports separation, including quiet force-free steps.
    const owner = this._sg02;
    if (this._impactContactWorld !== owner.world) {
      this._impactContactWorld = owner.world;
      this._impactContacts = new Map();
    }
    const contacts = this._impactContacts || (this._impactContacts = new Map());
    for (const pair of contacts.values()) {
      const a = owner.records?.get(pair.aId), b = owner.records?.get(pair.bId);
      // A rebuilt world has no narrow-phase data until its first actual substep.
      if (a !== pair.a || b !== pair.b || (solved && !owner.hasSolverContact(a, b, pair))) contacts.delete(pair.key);
    }
    if (!fresh.length) {
      if (impactProfile) impactProfile.emitted = 0;
      return 0;
    }
    const consequences = this.registry?.get?.('collisionConsequences');
    const endpoints = this._sg02FreshImpactEndpoints ??= [];
    let captured = false;
    let emitted = 0;
    try {
      for (let i = 0; i < fresh.length; i++) {
        const receipt = fresh[i];
        const key = impactPairKeyFor(idKey(receipt.aId), idKey(receipt.bId));
        const prior = contacts.get(key);
        const closingSpeed = Number.isFinite(receipt.preSolveClosingSpeed) ? receipt.preSolveClosingSpeed : 0;
        if (prior) {
          const previousSpeed = prior.tick === state.tick - 1 ? prior.closingSpeed : 0;
          prior.closingSpeed = closingSpeed;
          prior.tick = state.tick;
          if (closingSpeed < 8 || closingSpeed < previousSpeed * 1.5) continue;
        }
        // Sustained contacts often suppress the whole batch. Resolve the first
        // admitted pair live and pin only later lives before listeners can recycle them.
        if (!captured && i + 1 < fresh.length) {
          for (let j = i + 1; j < fresh.length; j++) {
            const pending = fresh[j];
            const a = impactBodyForReceipt(state, pending.aId);
            const b = impactBodyForReceipt(state, pending.bId);
            if (a?.occupantGeneration === pending.aGeneration && a?.alive !== false
                && b?.occupantGeneration === pending.bGeneration && b?.alive !== false) {
              endpoints[j * 2] = a; endpoints[j * 2 + 1] = b;
            }
          }
          captured = true;
        }
        if (this._emitOneSg02Impact(state, receipt, consequences, impactProfile,
          endpoints[i * 2], endpoints[i * 2 + 1], key)) {
          emitted++;
          const ra = owner.records?.get(receipt.aId), rb = owner.records?.get(receipt.bId);
          if (ra && rb && (prior?.a !== ra || prior.b !== rb)) {
            contacts.set(key, { key, aId: receipt.aId, bId: receipt.bId, a: ra, b: rb, closingSpeed,
              tick: state.tick, colliderA: null, colliderB: null });
          }
        }
      }
    } finally { if (captured) endpoints.length = 0; }
    if (impactProfile) impactProfile.emitted = emitted;
    return emitted;
  },

  _emitOneSg02Impact(state, receipt, consequences, impactProfile = null,
    capturedA = null, capturedB = null, pairKey = null) {
    {
      let a = impactBodyForReceipt(state, receipt.aId);
      let b = impactBodyForReceipt(state, receipt.bId);
      const presentationOnly = !a || !b || a.alive === false || b.alive === false
        || staleImpactGeneration(a, receipt.aGeneration) || staleImpactGeneration(b, receipt.bGeneration)
        || (capturedA != null && (a !== capturedA || b !== capturedB));
      if (presentationOnly) {
        if (!capturedA || !capturedB || capturedA.occupantGeneration !== receipt.aGeneration
          || capturedB.occupantGeneration !== receipt.bGeneration) return false;
        a = capturedA;
        b = capturedB;
      }
      const playerCaused = consequences?.hasPlayerContactCause?.(a, b, state.tick) === true;
      return emitPhysicsImpact(this.bus, state, a, b, receipt, playerCaused, presentationOnly, pairKey, impactProfile) > 0;
    }
  },

  // A same-sector relocation (a Swarm arena seat, a race reset, a venue return) is a teleport, so
  // the pilot's native body moves with it now. Leaving it to the owner's next entity sync was a
  // race: a Swarm pilot is spawned at the origin, its body is built there by the reset prepare,
  // and only then does the arena seat it at the Foundry. When the first flight steps stepped that
  // body before syncing the seat, the solver's pose was written back over the entity and the
  // first run of a session opened 2.9 km from the fight in empty space.
  seatRelocatedPlayerBody() {
    if (this._nativeRestoreLease) return false;
    const state = this.state;
    const owner = this._sg02;
    if (!state || !owner || typeof owner.resyncEntityPose !== 'function') return false;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (!player || player.alive === false) return false;
    // Only an owner already holding this pilot's body is touched (a new game's seat runs while
    // the previous run's owner is still alive, before its reset prepare replaces it).
    const rec = owner.records && typeof owner.records.get === 'function' ? owner.records.get(player.id) : null;
    if (!rec || rec.entity !== player) return false;
    this._syncSg02FrameOrigin(state);
    // The relocation's no-blend mark stays for the presentation and the next sync to read; only
    // the body moves early.
    const flags = player.flags;
    const noBlend = !!(flags && flags.noInterp);
    const moved = owner.resyncEntityPose(player);
    if (noBlend && flags) flags.noInterp = true;
    return moved;
  },

  _syncSg02FrameOrigin(state) {
    if (!this._sg02 || typeof this._sg02.setFrameOrigin !== 'function') return false;
    return this._sg02.setFrameOrigin(worldFrameOrigin(state), worldFrameOriginSeq(state));
  },

  _resetSg02AfterLoad() {
    const state = this.state;
    if (!this._nativeRestoreDeferred) {
      this.completeRestore({ entityIdRemap: state.sessionEntityIdRemap });
    }
    // Entity restore rebuilds station/gate objects while UI docking alerts were cleared by the
    // previous dock. Reset edge caches so the first post-load physics step re-emits range=true
    // even when the rematerialized structural entity keeps the same stable station/gate id.
    // The cached berth's stale range must close now: the restored ship may be in deep space, so
    // updateDockRange's next comparison (null vs null) would never publish the exit edge.
    const previousDockStationId = this._dockStationId;
    this._dockStationId = null;
    this._gateEntityId = null;
    if (previousDockStationId && this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('dock:range', {
        stationId: previousDockStationId,
        shipId: state && state.playerId != null ? state.playerId : null,
        inRange: false,
      });
    }
    // The respawn also swapped every persistent entity object for a fresh one at the same tick.
    // Drop the cached activity classification so the next sync layers read live entities instead
    // of scratch arrays holding retired (alive=false) references — same ids and counts would
    // otherwise never bump physicsStaticVersion and the statics would never reconcile. The
    // retained player body is handled above; other changed records reconcile normally.
    resetActivityRuntimeForRestore(this.state);
    if (this.state) this._publishRuntime(this.state);
  },

  _syncSg02DynamicAuthorityEntities(state, options = null) {
    reconcileMachineryBeforePhysics(state);
    reconcileLatchBeforePhysics(state);
    const ph = getSimStepProfiler();
    const phOn = ph.active;
    const phT = phOn ? nowNs() : 0;
    const activity = ensureActivityClassified(state);
    if (phOn) ph.record('physics.sync.classify', nowNs() - phT);
    if (activity && this._diag) {
      this._diag.activityS0 = activity.counts.s0;
      this._diag.activityS1 = activity.counts.s1;
      this._diag.activityS2 = activity.counts.s2;
      this._diag.activityS3 = activity.counts.s3;
      this._diag.activityS3Mobile = activity.s3MobileCount | 0;
      this._diag.activityPhysicsBodies = activity.counts.physics;
      this._diag.activitySetPieceRetains = activity.setPieceRetains | 0;
    }
    // Drain the world's pose change list immediately before native sync: tracked bodies the
    // world displaced reach their Rapier bodies here, unchanged ones are never compared.
    if (this._sg02 && typeof this._sg02.drainWorldPoseChanges === 'function') {
      this._sg02.drainWorldPoseChanges(state);
    }
    if (this._sg02 && typeof this._sg02.syncFromEntityLayers === 'function' && activity) {
      // Solid dressing rows ride the static layer without entityList membership
      // (dressingTable.js); the folded version reconciles on either membership change.
      const layer = dressingStaticLayerFor(
        state,
        activity.physicsStatics,
        activity.physicsStaticVersion || 0,
      );
      return this._sg02.syncFromEntityLayers(layer.statics, activity.physicsDynamics, layer.staticVersion, null, options);
    }
    return this._sg02.syncFromEntities(state.entityList);
  },

  /**
   * The dynamic authority is missing on a tick. Failed starts only dedupWarn and retry on a backoff
   * (15 s up to 120 s), and flightV3 emits no motion without the authority — so the ship sat dead
   * with no word to the player. Once a failed start has left it missing for SG02_STALL_NOTICE_MS (and
   * a minimum count of live-flight ticks) say so once per stall with `physics:authorityStalled`; the
   * receipt lane turns that event into the player's line (src/ui/toasts.js). No bus `toast` is emitted
   * here: the notice is gated by wall time, and sim listeners hear every toast.
   * Only live flight counts; menus and pauses are not a stall. Notification only: no sim state moves.
   */
  _noteSg02Unavailable(state) {
    if (!state || state.mode !== 'flight') {
      // Out of live flight the window restarts, but the once-per-stall latch survives until recovery.
      this._sg02StallSince = -1;
      this._sg02StallTicks = 0;
      return;
    }
    const now = perfNow();
    if (this._sg02StallSince < 0 || now - this._sg02StallSeenAt > SG02_STALL_GAP_MS) {
      this._sg02StallSince = now;
      this._sg02StallTicks = 0;
    }
    this._sg02StallSeenAt = now;
    this._sg02StallTicks++;
    if (this._sg02StallNotified) return;
    // Only a FAILED start is a stall: a rejected init (or the retry backoff it arms). An init that is
    // merely pending never counts, so a synchronous run that steps ticks without ever yielding to the
    // event loop (goldens, acceptance harnesses) cannot trip a host-speed-dependent notice.
    if (!this._sg02StallRejected && !rapierRuntimeBlocked()) return;
    if (now - this._sg02StallSince < SG02_STALL_NOTICE_MS || this._sg02StallTicks < SG02_STALL_NOTICE_TICKS) return;
    this._sg02StallNotified = true;
    this._sg02StallNotifiedAt = now;
    this.bus?.emit?.('physics:authorityStalled', {
      tick: state.tick,
      stalledMs: Math.round(now - this._sg02StallSince),
      retryInMs: Math.round(rapierRuntimeBlockedRemainingMs()),
    });
  },

  /** The authority is present and about to step: end any stall, announcing recovery if one was reported. */
  _noteSg02Available() {
    if (this._sg02StallNotified) {
      this.bus?.emit?.('physics:authorityRecovered', {
        tick: this.state && this.state.tick,
        stalledMs: Math.round(perfNow() - this._sg02StallNotifiedAt),
      });
    }
    this._clearSg02Stall();
  },

  _clearSg02Stall() {
    this._sg02StallSince = -1;
    this._sg02StallSeenAt = 0;
    this._sg02StallTicks = 0;
    this._sg02StallNotified = false;
    this._sg02StallNotifiedAt = 0;
    this._sg02StallRejected = false;
  },

  _disableSg02DynamicAuthority() {
    this._nativeRestoreLease = null;
    if (this._sg02 || this._sg02Init) this._sg02Token++;
    this._sg02DiagnosticsOwner = null;
    // A teardown (load boundary, backend change) ends the episode being timed; a fresh one starts.
    this._clearSg02Stall();
    if (this._sg02 && typeof this._sg02.dispose === 'function') this._sg02.dispose();
    this._sg02 = null;
    this._sg02Init = null;
    this._sg02InitArmedAt = 0;
    Object.assign(this._diag, IDLE_BODY_DIAGNOSTICS);
  },

  _reconcileCombatPhysicsBeforeStep() {
    const reconcile = this.helpers && this.helpers.reconcileCombatPhysicsAttachments;
    if (typeof reconcile === 'function') reconcile();
  },

  /**
   * Sector soft boundary under SG-02 authority. The legacy `integrate()` path nudged `e.vel`
   * directly; Rapier owns craft velocity here, so the same inward Δv is queued as an impulse
   * (mass × Δv) through the command membrane before the body sync. It lands ahead of
   * `_captureExpectedKinematics`, so structural-give treats the fence as expected motion.
   */
  _queueSectorFenceImpulses(dt, state) {
    const b = fenceBoundsForState(state);
    if (!b) return;
    const ships = (state.entityIndex && state.entityIndex.ships) || physicsMovableEntities(state);
    for (const e of ships) {
      if (!e.alive || e.type !== 'ship') continue;
      const dv = sectorFenceDeltaV(b, e, dt, _fenceScratch);
      if (!dv) continue;
      const spec = resolvePhysicsBodySpec(e);
      const mass = spec ? spec.mass : 1;
      queuePhysicsImpulse(e, { x: dv.x * mass, y: 0, z: dv.z * mass }, {
        provenance: 'sector-fence', tick: state.tick, kind: 'fence',
      });
    }
  },

  /**
   * Projectiles are not Rapier bodies: they do their damage through the swept segment in
   * sweepProjectiles, so they fly here, once per native fixed step, with exactly the f32 arithmetic
   * Rapier used for a free ghost body (numSolverIterations substeps, each rounded to f32; the
   * velocity read back as f32). Queued impulses land first, as applyImpulse did.
   */
  _integrateProjectiles(state, owner, steps) {
    const params = owner.world.integrationParameters;
    const substeps = params && Number.isInteger(params.numSolverIterations) && params.numSolverIterations >= 1
      ? params.numSolverIterations : 1;
    const origin = owner._frameOrigin;
    const ctx = this._projectileFlightCtx;
    ctx.steps = steps; ctx.substeps = substeps;
    ctx.h = Math.fround(Math.fround(owner.fixedDt) / substeps);
    ctx.ox = origin ? origin.x : 0; ctx.oz = origin ? origin.z : 0;
    ctx.store = projectileStoreFor(state);
    ctx.state = state;
    // The entity list is the always-current lane source: the type index reconciles at
    // preStep, so on the first tick after a restore it still holds the outgoing world's
    // rounds and respawned rounds would miss their first flight (and ttl) tick.
    flyProjectiles(state.entityList, ctx);
  },

  sweepProjectiles(dt, state, profile = null, posesSynced = false) {
    const setupStart = profile ? nowNs() : 0;
    const store = projectileStoreFor(state);
    const dispatchProfile = profile ? { now: nowNs, rows: new Map(), current: null, omittedCalls: 0,
      emits: 0, emitNs: 0, receiptNs: 0 } : null;
    const out = this._scratch;
    const wake = this._projectileWake || (this._projectileWake = []);
    wake.length = 0;
    const projectiles = (state.entityIndex && state.entityIndex.projectiles) || state.entityList || [];
    const useOrdered = store.adopted && !(store.active.length === 0 && projectiles.length > 0);
    const start = this._prevPosScratch;
    const flightEnd = this._projectileSweepEnd;
    const limit = this._projectileSweepLimitScratch;
    const hasDormant = state.world?.asteroidField?.grid?.size > 0 || state.world?.farActors?.grid?.size > 0;
    let prepared = this._sweepStateByProj;
    if (prepared?.size) prepared.clear();
    const shotCount = useOrdered ? store.active.length : projectiles.length;
    if (!profile && !shotCount) return;
    const volley = shotCount > 1 ? (this._volley ??= { lo: {}, hi: {}, rows: [], radius: -1 }) : null;
    if (volley) volley.radius = -1;
    // Before the first promotion or listener, a direct read is the volley-start
    // snapshot. Only a hit can change the field under the remaining shots.
    let frozen = false, current = null;
    const freezeRemainder = () => {
      // Listeners can move a target, retire a hull, or launch another bolt.
      if (volley) volley.radius = -1;
      if (!hasDormant || frozen) return;
      frozen = true;
      prepared ??= this._sweepStateByProj = new Map();
      const pool = this._sweepStatePool ??= [];
      const a = this._snapshotStart ??= {}, b = this._snapshotEnd ??= {};
      const clipped = this._snapshotLimit ??= {};
      let count = 0, pastCurrent = false;
      const prepare = (proj, boundSlot) => {
        if (!pastCurrent) { pastCurrent = proj === current; return; }
        if (!proj.alive || proj.type !== 'projectile' || !proj.collides) return;
        const slot = projectileSegmentInto(a, b, proj, dt, store, boundSlot);
        if (!projectileSweepLimitInto(clipped, proj, a, b)) return;
        const radius = (slot >= 0 ? store.radius[slot] : proj.radius) || 0;
        const row = pool[count++] ??= { rocks: [], actors: [] };
        this._collectProjectileCorridor(state, row, a, clipped, radius);
        prepared.set(proj, row);
      };
      if (useOrdered) store.visitOrdered(prepare);
      else for (const proj of projectiles) prepare(proj);
    };
    // Promotion budget for this sweep call: mints beyond the cap stay dormant and retry
    // next covering sweep. Reset here, not per projectile.
    this._sweepPromoteBudget = PROJECTILE_FIELD_PROMOTION_LIMIT;
    // Resolve hull padding only if a projectile survived the sweep limit.
    let broadphaseReady = false;
    const searchStart = profile ? nowNs() : 0;
    let publicationNs = 0;
    // fh2-u-plate-orbit fix (D1): the pilot whose orbiting plates block hostile fire. Read
    // once per sweep from the state the sim owns; a stamp without this holder never blocks
    // (a stale flag from a dead hold must not turn loose wreckage into a shield).
    const orbitHolder = (() => {
      try {
        const holder = state && state.entities && typeof state.entities.get === 'function'
          ? state.entities.get(state.playerId) : null;
        return holder ? { id: state.playerId, team: holder.team } : null;
      } catch (_) { return null; }
    })();
    // Keep spawn order even when an earlier slot is recycled during hit publication.
    // Split children join the live list with their own birth segment.
    const weapons = this.registry?.get?.('weapons');
    const visited = this._projectileVisited;
    const swarmArena = this.registry?.get?.('swarmArena');
    // The one door to light enemies, in every mode.
    const pack = this.helpers?.pack;
    const swarmRoundIsLive = state?.mode === 'flight' && state.run?.kind === 'survival'
      && state.run.phase === 'active' && state.run.ruleset === 'swarm';
    const ordnance = swarmRoundIsLive && state.entityIndex?.byTag?.get(ORDNANCE_TAG);
    const lift = swarmRoundIsLive && foundryLift(state);
    const sweepOne = (proj, boundSlot) => {
      if (!proj.alive || proj.type !== 'projectile' || !proj.collides) return;
      const slot = projectileSegmentInto(start, flightEnd, proj, dt, store, boundSlot);
      const generation = slot >= 0 ? store.generation[slot] : 0;
      const radius = (slot >= 0 ? store.radius[slot] : proj.radius) || 0;
      if (slot >= 0) store.seen[slot] = 0;
      visited.length = 0;
      // A borrowed gun fires from the captive's actual socket. As with the
      // owner, exclude only that life, even when shooting back through it.
      const emitter = proj.data?.turncoatEmitter;
      if (emitter) {
        const ship = state.entities.get(emitter.id);
        if (ship && ship.occupantGeneration === emitter.life) visited.push(ship);
      }
      // A slow penetrator can spend several ticks inside one hull. Carry the
      // physical overlap across ticks, independently of the attack cooldown.
      current = proj;
      let corridor = frozen ? prepared.get(proj) : null;
      // A split joins this sweep before its first integration. Its row
      // already knows which ship the departing round must clear.
      const crossings = store.crossings[slot >= 0 ? slot : store.boundSlot(proj)];
      if (crossings?.length) {
        let retained = 0;
        for (const entry of crossings) {
          const hull = entry.target;
          if (!hull.alive || !hull.collides || hull.occupantGeneration !== entry.life
            || hull.id !== entry.id || state.entities.get(hull.id) !== hull
            // Hot Streak crosses each hull life once, even on a return or bank.
            || (!entry.wall && !(proj.data?.hotStreak && (hull.type === 'ship' || hull.type === 'drone'))
              && !projectileHullHit(this._segmentHitScratch, proj, hull, start, start, radius, this._sg02,
                entry.envelope ? null : undefined))) continue;
          crossings[retained++] = entry;
          visited.push(hull);
        }
        crossings.length = retained;
      }
      for (;;) {
        if (!projectileSweepLimitInto(limit, proj, start, flightEnd)) {
          retireContinuingProjectile(proj);
          break;
        }
        if (!broadphaseReady) {
          this._syncProjectileBroadphase(state, posesSynced);
          broadphaseReady = true;
        }
        const ownerId = slot >= 0 ? store.owner[slot] : proj.ownerId;
        const end = limit;
        const candidates = queryProxySweepCandidates(state, start, end, radius, this._projectileHullPadding, out, volley);
        if (hasDormant && this._sweepPromoteBudget > 0) {
          this._admitProjectileSweepBodies(state, corridor, start, end, radius, freezeRemainder);
          corridor = null; // banks and pierces have a new segment
        }
        let bestTarget = this._bestProjectileTarget(
          proj, start, end, candidates, null, false, this._projectileHullPadding, orbitHolder, radius, ownerId, visited);
        // The target pass already rejects retired lives. Use the shared wake directly.
        if (wake.length) bestTarget = this._bestProjectileTarget(
          proj, start, end, wake, bestTarget, false, -1, orbitHolder, radius, ownerId, visited);
        // An entity already overlapping at the start wins every Brood tie.
        // Only the pilot and credited allies can strike the pack.
        let broodCandidate = null;
        if ((swarmRoundIsLive || pack?.any()) && (!bestTarget || this._bestSegmentHitScratch.t > 0)
          && pack
          && (proj.ownerId === state.playerId || swarmArena?.creditsBroodHit?.(proj.ownerId) || pack.takesShot?.(proj.ownerId))) {
          const request = this._broodSweepRequestScratch;
          request.radius = radius;
          request.projectile = proj;
          broodCandidate = pack.sweep(request, this._broodHitScratch);
        }
        // Linked shield pylons (packet 06): a hostile round stops at the first panel crossing on this
        // SAME path. The shared geometry read decides (relation-selective: the owner's and allies'
        // rounds pass), the round ends at the intercept and never also hits the target behind it, and
        // the accepted contact is only RECORDED here - the shieldPylons system debits it once.
        const wall = interceptSegment(state, PYLON_CONTACT.PROJECTILE, ownerId,
          start.x, start.z, end.x, end.z, radius, null, proj);
        const gate = lift && liftContact(lift, start, end, radius);
        if (ordnance?.size && ownerId === state.playerId && proj.data?.kind === 'bullet'
          && projectileDamageOf(proj) > 0) {
          const hit = interceptSeeker(ordnance, proj, start, end, flightEnd, dt, radius,
            Math.min(gate?.t ?? Infinity, wall?.t ?? Infinity, broodCandidate?.t ?? Infinity, bestTarget ? this._bestSegmentHitScratch.t : Infinity));
          if (hit) {
            freezeRemainder();
            const p = hit.target;
            proj.pos.x = start.x + (end.x - start.x) * hit.t;
            proj.pos.z = start.z + (end.z - start.z) * hit.t;
            if (start.y || end.y) proj.pos.y = start.y + (end.y - start.y) * hit.t;
            const impact = projectileHitPayload(proj, p, proj.pos, { tick: state.tick });
            p.alive = false;
            proj.alive = false;
            // A strike on ordnance spends a bolt. It cannot proc a hull hit.
            this.bus.emit('seeker:intercepted', { missileId: p.id, missileGeneration: p.occupantGeneration,
              projectileId: proj.id, pos: impact.pos });
            this.bus.emitPresentationOnly?.('projectile:hit', impact);
            break;
          }
        }
        // Closed lift steel consumes the shot at the leaf. Show the impact
        // without a hull hit, a pierce, a bank or a reward inside the bay.
        if (gate && (!wall || gate.t < wall.t) && (!broodCandidate || gate.t <= broodCandidate.t)
          && (!bestTarget || gate.t < this._bestSegmentHitScratch.t)) {
          freezeRemainder();
          proj.pos.x = gate.x;
          proj.pos.z = gate.z;
          if (start.y || end.y) proj.pos.y = start.y + (end.y - start.y) * gate.t;
          const contact = createSurfaceContactReceipt({ projectileId: proj.id, surfaceId: lift.door.id,
            material: 'station', tick: state.tick, point: proj.pos, normal: { x: gate.nx, z: 0 },
            velocity: proj.vel, relativeVelocity: proj.vel });
          const impact = projectileHitPayload(proj, { type: 'station', id: lift.door.id }, proj.pos, contact);
          proj.alive = false;
          this.bus.emitPresentationOnly?.('projectile:hit', impact);
          break;
        }
        // A held disc coincides with its body and wins that tie. Other
        // panels lose entity ties. All shields win ties with the Brood.
        if (wall && (!bestTarget || wall.t < this._bestSegmentHitScratch.t
          || (wall.t <= this._bestSegmentHitScratch.t && typeof wall.pairId === 'string' && wall.pairId.startsWith('held_')))
          && (!broodCandidate || wall.t <= broodCandidate.t)) {
          freezeRemainder();
          const publishStart = profile ? nowNs() : 0;
          if (start.y || end.y) proj.pos.y = start.y + (end.y - start.y) * wall.t;
          proj.pos.x = wall.cx;
          proj.pos.z = wall.cz;
          acceptIntercept(state, wall, PYLON_CONTACT.PROJECTILE, { damage: projectileDamageOf(proj) }, proj.ownerId);
          this.bus.emit('shieldPylon:intercepted', {
            projectileId: proj.id, ownerId: proj.ownerId, team: proj.team, pairId: wall.pairId,
            x: wall.x, z: wall.z, nx: wall.nx, nz: wall.nz, tick: state && Number.isInteger(state.tick) ? state.tick : 0,
          });
          if (slot < 0 || store.generation[slot] === generation) retireContinuingProjectile(proj);
          if (profile) publicationNs += nowNs() - publishStart;
          break;
        }
        // Only hits can bank. Leave the velocity facade untouched on misses.
        let vx, vy, vz;
        if (bestTarget || broodCandidate) {
          freezeRemainder();
          vx = proj.vel?.x;
          vy = proj.vel?.y || 0;
          vz = proj.vel?.z;
        }
        let receipt = null, struck = null, publishStart = 0;
        if (broodCandidate && (!bestTarget || broodCandidate.t < this._bestSegmentHitScratch.t)) {
          if (profile) publishStart = nowNs();
          const previousX = proj.pos.x, previousZ = proj.pos.z;
          proj.pos.x = broodCandidate.x;
          proj.pos.z = broodCandidate.z;
          const contact = {
            projectileId: proj.id,
            ownerId: proj.ownerId,
            damage: projectileDamageOf(proj),
            sourceId: proj.data?.weaponId || null,
            damageType: proj.data?.damageType || null,
          };
          const brood = pack.commit(broodCandidate, contact);
          if (brood?.ok === true) {
            this._diag.sweptProjectileHits++;
            struck = brood.target;
            receipt = { ...brood, tick: state.tick };
            if (start.y || end.y) {
              proj.pos.y = start.y + (end.y - start.y) * broodCandidate.t;
              receipt.pos = { ...receipt.pos, y: proj.pos.y };
            }
          } else {
            proj.pos.x = previousX;
            proj.pos.z = previousZ;
            if (profile) publicationNs += nowNs() - publishStart;
          }
        }
        if (!struck && !bestTarget) {
          this._considerProjectileNearMiss(proj, start, end, state, freezeRemainder);
          if (limit.expired) {
            if (start.y || end.y) proj.pos.y = end.y;
            proj.pos.x = end.x;
            proj.pos.z = end.z;
            retireContinuingProjectile(proj);
          }
          break;
        }
        // Both targets settle the same weapon continuation. The pack already
        // applied its damage. Physics issues the trusted receipt for a hull.
        if (!struck) {
          if (profile) publishStart = nowNs();
          const hit = this._bestSegmentHitScratch;
          proj.pos.x = hit.x;
          proj.pos.z = hit.z;
          const normal = { x: hit.nx, z: hit.nz };
          if (hit.y != null) {
            proj.pos.y = hit.y;
            normal.y = hit.ny;
          }
          receipt = surfaceContactFromBodies(proj, bestTarget, {
            point: proj.pos, normal, velocity: proj.vel,
          }, state.tick);
        }
        // Publication copies the hit. Keep the original landing coordinates
        // across synchronous ricochets without allocating a third vector.
        const hitPos = struck ? receipt.pos : proj.pos;
        const hitX = hitPos.x, hitZ = hitPos.z, hitY = hitPos.y || 0;
        const hitLife = bestTarget?.occupantGeneration;
        const shielded = bestTarget?.shield > 0 && bestTarget._haul !== 'core';
        const continuation = publishProjectileHit(this.bus, weapons, proj, struck || bestTarget,
          hitPos, receipt, start, dispatchProfile, publishStart, struck ? undefined : this._sg02);
        if (!struck) this._diag.sweptProjectileHits++;
        if (profile) publicationNs += nowNs() - publishStart;
        // A hit callback may tear down the world or recycle the slot. Do not
        // retire a newly bound occupant or spend the old segment on its row.
        if (slot >= 0 && (this.state !== state || projectileStoreOf(proj) !== store
          || proj._slot !== slot || store.entities[slot] !== proj || store.generation[slot] !== generation)) {
          if (proj._slot === undefined) proj.alive = false;
          break;
        }
        if (!continuation) retireContinuingProjectile(proj);
        else if (!continuation.keepAlive) proj.alive = false;
        if (slot < 0 || !proj.alive || !proj.collides) break;
        const bank = !struck && continuation?.bank && (bestTarget.type === 'ship' || bestTarget.type === 'drone');
        if (!struck && (continuation?.pierce || bank)) {
          // A collapsing shield can expose a smaller hull under the same
          // shot. A compound prow can expose several plates on the way out.
          // Clear that ship's envelope once before another bank can hit it.
          const crossing = { target: bestTarget, id: bestTarget.id, life: hitLife,
            wall: continuation.wall, envelope: shielded || bank };
          (store.crossings[slot] ??= []).push(crossing);
          const sibling = bank && continuation.twin ? store.boundSlot(continuation.twin) : -1;
          if (sibling >= 0) (store.crossings[sibling] ??= []).push(crossing);
        }
        if (!struck) visited.push(bestTarget);
        start.x = proj.pos.x; start.z = proj.pos.z; start.y = proj.pos.y || 0;
        if (proj.vel.x !== vx || proj.vel.z !== vz || (proj.vel.y || 0) !== vy) {
          // A bank already offset the bolt from the surface. Use the time left
          // before clipping, since the bank can also reset the travel limit.
          const speed = Math.hypot(vx, vz, vy);
          if (!(speed > 0)) break;
          const remaining = Math.hypot(flightEnd.x - hitX, flightEnd.z - hitZ, flightEnd.y - hitY) / speed;
          flightEnd.y = start.y + (proj.vel.y || 0) * remaining;
          flightEnd.x = start.x + proj.vel.x * remaining;
          flightEnd.z = start.z + proj.vel.z * remaining;
          // The picture can interpolate up to the bank, then away from it.
          // Joining the two tick endpoints directly would cut through the wall.
          store.startX[slot] = start.x;
          store.startZ[slot] = start.z;
          store.segmentFraction[slot] = dt > 0 ? Math.min(1, remaining / dt) : 0;
          store.x[slot] = Math.fround(flightEnd.x - store.ox);
          store.z[slot] = Math.fround(flightEnd.z - store.oz);
          store.vx[slot] = Math.fround(proj.vel.x);
          store.vz[slot] = Math.fround(proj.vel.z);
        }
        proj.pos.x = flightEnd.x; proj.pos.z = flightEnd.z;
        if (start.y || flightEnd.y) proj.pos.y = flightEnd.y;
        if (start.x === flightEnd.x && start.z === flightEnd.z && start.y === flightEnd.y) break;
      }
    };
    if (useOrdered) store.visitOrderedLive(sweepOne);
    else for (const proj of projectiles) sweepOne(proj);
    visited.length = 0;
    if (volley) volley.rows.length = 0;
    if (profile) {
      const loopNs = nowNs() - searchStart;
      profile.record('physics.sweep.setup', searchStart - setupStart);
      profile.record('physics.sweep.search', Math.max(0, loopNs - publicationNs));
      profile.record('physics.sweep.hitPublication', publicationNs);
      profile.record('physics.sweep.hitReceipt', dispatchProfile.receiptNs);
      profile.record('physics.sweep.hitEmit', dispatchProfile.emitNs);
      this._diag.lastProjectileHitProfile = dispatchProfile;
    }
  },

  // The fitted barrel can overhang the collision skin. Keep its launch on
  // the pilot's side of scenery, even if the tip is beyond a thin plate.
  // Use the published step grid once per discharge, without refitting it or
  // touching other craft (an overlapping hostile still takes the shot).
  clipWeaponMuzzle(state, owner, muzzle, radius) {
    const start = owner.pos;
    const near = queryProxySweepCandidates(state, start, muzzle, radius, this._projectileHullPadding || 0,
      this._laneCandidates ||= []);
    let count = 0;
    for (const body of near) {
      if (body.type === 'ship' || body.type === 'drone') continue;
      if (body.type === 'station' || body.fixedBody || body.physicsBody?.dynamic === false) near[count++] = body;
    }
    near.length = count;
    if (!count) return;
    const shot = this._laneShot ||= { type: 'projectile', collisionMask: DEFAULT_MASK.projectile };
    shot.team = owner.team;
    if (!this._bestProjectileTarget(shot, start, muzzle, near, null, false, -1, null, radius, owner.id)) return;
    // Back off from the radius-expanded surface so f32 integration cannot
    // round the first flight segment back onto a t=0 contact.
    const t = this._bestSegmentHitScratch.t * 0.99;
    muzzle.x = start.x + (muzzle.x - start.x) * t;
    muzzle.z = start.z + (muzzle.z - start.z) * t;
    if (muzzle.y != null) muzzle.y = (start.y || 0) + (muzzle.y - (start.y || 0)) * t;
    return t;
  },

  // All parallel roots lie on two rays from the muzzle. One neighbourhood
  // and one sweep per side clip the whole row, at the same radius, shields
  // and measured hulls the forward flight will meet.
  clipParallelVolley(state, owner, muzzle, dir, radius, roots) {
    const reach = Math.max(-roots[0].lateralWu, roots[roots.length - 1].lateralWu);
    if (!(reach > 0)) return;
    this._syncProjectileBroadphase(state);
    const pad = this._projectileHullPadding;
    const near = queryStepColliders(state, muzzle, reach + radius + pad, this._laneCandidates ||= []);
    const shot = this._laneShot ||= { type: 'projectile', collisionMask: DEFAULT_MASK.projectile };
    shot.team = owner.team;
    const holder = state.entities?.get(state.playerId);
    const end = this._laneEnd ||= { x: 0, z: 0 };
    // At depth the row is level with the muzzle. Without this the sweep climbs
    // to the flight plane and a beam overhead strips the outer barrels.
    end.y = owner._chaseFlight || owner.pos.y ? muzzle.y : undefined;
    const dx = -Math.sin(dir) * reach, dz = Math.cos(dir) * reach;
    const panelSource = this._volleyPanelSource ??= {};
    let left = -Infinity, right = Infinity;
    for (let side = -1; side <= 1; side += 2) {
      end.x = muzzle.x + dx * side;
      end.z = muzzle.z + dz * side;
      const target = this._bestProjectileTarget(shot, muzzle, end, near, null, false, pad, holder, radius, owner.id);
      let t = target ? this._bestSegmentHitScratch.t : Infinity;
      if (hasBlockingPanels(state)) {
        panelSource.fallbackTeam = owner.team;
        panelSource.sourceLife = owner.occupantGeneration;
        const panel = interceptSegment(state, PYLON_CONTACT.PROJECTILE, owner.id,
          muzzle.x, muzzle.z, end.x, end.z, radius, panelSource);
        if (panel) t = Math.min(t, panel.t);
      }
      if (side < 0) left = -t * reach;
      else right = t * reach;
    }
    let n = 0;
    for (const root of roots) {
      if (!root.lateralWu || (root.lateralWu > left && root.lateralWu < right)) roots[n++] = root;
    }
    roots.length = n;
  },

  _syncProjectileBroadphase(state, posesSynced = false) {
    const index = state && state.entityIndex;
    const colliders = index?.collidables || state.entityList || [];
    const version = entityIndexMarked(index) ? (index.classifiableVersion | 0) : -1;
    // A proxy change can shrink the maximum. With only membership churn the
    // old maximum is conservative, so resolve just the newly admitted lives.
    const staticVersion = index ? (index.spatialStaticVersion | 0) : -1;
    const full = version < 0 || index !== this._broadphasePadIndex || index.laneEpoch !== this._broadphasePadEpoch
      || staticVersion !== this._broadphaseHullPadStatic;
    if (full || version !== this._broadphaseHullPadVersion) {
      // A static admission, proxy refresh or move between layers bumps spatialStaticVersion.
      // Ordinary membership churn can therefore add padding only through the moving lane.
      const statics = index?.spatialStatics, dynamics = index?.spatialDynamics;
      let covered = index?.ready === true && Number.isFinite(index.spatialStaticVersion)
        && Array.isArray(index.collidables) && Array.isArray(statics) && Array.isArray(dynamics)
        && statics.length + dynamics.length === colliders.length
        && (index._sourceList === undefined || entityIndexFresh(state));
      const movingOnly = !full && covered && this._broadphasePadStatics === statics;
      const list = movingOnly ? dynamics : colliders;
      const seen = full ? (version < 0 ? null : new WeakMap()) : this._broadphasePadSeen;
      let pad = full ? 0 : this._projectileHullPadding;
      let additions = 0;
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        if (entity?.type === 'projectile') continue;
        if (!entity?.alive || !entity.collides) {
          // A skipped life can revive before removal. Require a complete baseline before
          // skipping static rows again. A skipped mover is always revisited in dynamics.
          if (!movingOnly) covered = false;
          continue;
        }
        const generation = entity.occupantGeneration ?? 0;
        if (!full && seen.get(entity) === generation) continue;
        seen?.set(entity, generation);
        const manifest = resolveCollisionProxyManifest(entity);
        const bound = this._sg02?.floorBodyBound(entity) || projectileProxyRadius(entity, manifest);
        pad = Math.max(pad, bound - (entity.radius || 0));
        additions++;
      }
      this._projectileHullPadding = pad;
      this._broadphasePadIndex = index;
      this._broadphasePadEpoch = index?.laneEpoch;
      this._broadphasePadStatics = covered ? statics : null;
      this._broadphaseHullPadStatic = staticVersion;
      this._broadphaseHullPadVersion = version;
      this._broadphasePadSeen = seen;
      if (full) this._diag.projectilePadFullScans = (this._diag.projectilePadFullScans | 0) + 1;
      else this._diag.projectilePadAdditions = (this._diag.projectilePadAdditions | 0) + additions;
    }
    if (!posesSynced) syncStepSpatialQuery(state);
  },

  _bestProjectileTarget(proj, start, end, list, bestTarget, honorAuthored, padReject = -1, orbitHolder = null,
      radius = projectileRadius(proj) || 0, ownerId = proj.ownerId, visited = EMPTY_SWEEP_LIST) {
    // Entry times are nonnegative and ties stay with the first ordered
    // target. A starting overlap also settles the later promotion list.
    if (!list?.length || (bestTarget && this._bestSegmentHitScratch.t === 0)) return bestTarget;
    const hit = this._segmentHitScratch;
    const bestHit = this._bestSegmentHitScratch;
    const sx = start.x, sz = start.z, dx = end.x - sx, dz = end.z - sz;
    const len2 = dx * dx + dz * dz;
    for (let i = 0; i < list.length; i++) {
      const tgt = list[i];
      if (!tgt || !tgt.alive || tgt === proj || !tgt.collides || tgt.type === 'projectile' || !physicsBodyNativeReady(tgt)) continue;
      if (ownerId === tgt.id && !opticSplinterHitsOwner(proj)) continue;
      if (visited.length && visited.includes(tgt)) continue;
      if (tgt.type === 'bomb' && tgt.data && tgt.data.ownerId === ownerId) continue;
      const admittedRadius = padReject >= 0 ? radius + (tgt.radius || 0) + padReject : null;
      const entry = admittedRadius === null ? undefined
        : segmentCircleEntry(sx - tgt.pos.x, sz - tgt.pos.z, dx, dz, len2, admittedRadius);
      if (entry < 0) continue;
      // An orbiting plate or a haul blocks hostile rounds even when its
      // underlying mask excludes them. Friendly rounds see the core alone.
      const isHaul = tgt._haul === 'core';
      const held = orbitHolder && (isHaul || ((tgt.type === 'wreck' || tgt.type === 'debris')
        && tgt.data?.orbitHeld === true && tgt.data.orbitHeldBy === orbitHolder.id));
      const blocks = held && ownerId !== orbitHolder.id
        && (proj.data?.attackSource?.team ?? proj.team) !== orbitHolder.team;
      if (!blocks && !canCollide(proj, tgt, honorAuthored) && !canCollide(tgt, proj, honorAuthored)) continue;
      const haulCore = isHaul && !blocks;
      if (!projectileHullHit(hit, proj, tgt, start, end, radius, this._sg02,
        haulCore ? null : undefined, admittedRadius, entry, true)) continue;
      if (!bestTarget || hit.t < bestHit.t) {
        bestTarget = tgt;
        copySegmentHit(bestHit, hit);
        if (hit.t === 0) break;
      }
    }
    return bestTarget;
  },

  _collectProjectileCorridor(state, row, start, end, radius) {
    row.ax = start.x; row.az = start.z; row.bx = end.x; row.bz = end.z; row.radius = radius;
    const reach = Math.hypot(end.x - start.x, end.z - start.z) * 0.5 + radius + 120;
    const x = (start.x + end.x) * 0.5, z = (start.z + end.z) * 0.5;
    queryAsteroidFieldCorridor(state, x, z, reach, row.rocks);
    queryFarActorCorridor(state, x, z, reach, row.actors);
  },

  _admitProjectileSweepBodies(state, row, start, end, radius, freezeRemainder) {
    // A hit can move a later shot or spawn a child. Re-query only that changed segment.
    if (!row || row.ax !== start.x || row.az !== start.z
        || row.bx !== end.x || row.bz !== end.z || row.radius !== radius) {
      row = this._sweepFresh ??= { rocks: [], actors: [] };
      this._collectProjectileCorridor(state, row, start, end, radius);
    }
    if (row.rocks.length) this._promoteSweepHits(state, row.rocks, true, start, end, radius, freezeRemainder);
    if (row.actors.length && this._sweepPromoteBudget > 0) {
      this._promoteSweepHits(state, row.actors, false, start, end, radius, freezeRemainder);
    }
  },

  _promoteSweepHits(state, records, rocks, start, end, radius, freezeRemainder) {
    // Promotion mutates the field. Freeze the hit ids first, then spend the
    // shared budget on successful promotions in the original order.
    const ids = this._sweepAdmitIds ??= [];
    ids.length = 0;
    const sx = start.x, sz = start.z, dx = end.x - sx, dz = end.z - sz;
    const len2 = dx * dx + dz * dz;
    for (let i = 0; i < records.length; i++) {
      const rec = records[i];
      if (!rec || rec.alive === false || !rec.pos
          || (rocks ? rec.liveEntityId != null : rec.collides === false)) continue;
      if (segmentCircleEntry(sx - rec.pos.x, sz - rec.pos.z, dx, dz, len2, radius + (rec.radius || 0)) < 0) continue;
      ids.push(rec.id);
    }
    if (ids.length) freezeRemainder();
    for (let i = 0; i < ids.length && this._sweepPromoteBudget > 0; i++) {
      const entity = rocks ? promoteAsteroidFieldRock(state, ids[i], this.helpers, 'projectile')
        : promoteFarActor(state, ids[i], this.helpers);
      if (!entity || entity.alive === false) continue;
      this._sweepPromoteBudget--;
      this._projectileWake.push(entity);
    }
  },

  _considerProjectileNearMiss(proj, start, end, state, beforeEmit) {
    if (!this.bus) return;
    const player = state?.entities?.get(state.playerId);
    if (!player || !player.alive || !player.pos || proj.ownerId === player.id) return;
    if (proj.team != null && player.team != null && proj.team === player.team) return;
    if (this._nearMissEmitted.has(proj)) return;
    const hitRadius = (projectileRadius(proj) || 0) + (player.radius || 0);
    const outer = hitRadius + PLAYER_PROJECTILE_NEAR_MISS_MARGIN;
    const dx = end.x - start.x, dz = end.z - start.z;
    const py = player.pos.y || 0, sy = start.y || 0, dy = (end.y || 0) - sy;
    const len2 = dx * dx + dz * dz + dy * dy;
    const px = player.pos.x, pz = player.pos.z;
    const t = len2 > 1e-9 ? clamp01(((px - start.x) * dx + (pz - start.z) * dz + (py - sy) * dy) / len2) : 0;
    const x = start.x + dx * t, z = start.z + dz * t;
    if (Math.abs(x - px) > outer || Math.abs(z - pz) > outer) return;
    const distance = Math.hypot(x - px, z - pz, sy + dy * t - py);
    if (distance <= hitRadius || distance > outer) return;
    beforeEmit?.();
    this._nearMissEmitted.add(proj);
    const pd = proj.data || {};
    // INF-049 — relative speed at the crossing: a railgun and a lobbed shell at the same
    // distance must not crack alike. Player-relative, so a chase-tail round reads slower.
    const pvx = Number(proj.vel && proj.vel.x) || 0;
    const pvz = Number(proj.vel && proj.vel.z) || 0;
    const plvx = Number(player.vel && player.vel.x) || 0;
    const plvz = Number(player.vel && player.vel.z) || 0;
    // A zero-length birth segment uses the actual velocity for the cue.
    const length = Math.hypot(dx, dz);
    let direction = null;
    if (length > 1e-9) direction = { x: dx / length, z: dz / length };
    else {
      const speed = Math.hypot(pvx, pvz);
      if (speed > 1e-9) direction = { x: pvx / speed, z: pvz / speed };
    }
    this.bus.emit('projectile:nearMiss', {
      projectileId: proj.id,
      ownerId: proj.ownerId == null ? null : proj.ownerId,
      targetId: player.id,
      weaponId: pd.weaponId || null,
      damageType: pd.damageType || 'kinetic',
      distance,
      speed: Math.hypot(pvx - plvx, pvz - plvz),
      pos: { x, z },
      direction,
      tick: Number.isFinite(state.tick) ? state.tick | 0 : 0,
    });
    this._diag.nearMissReceipts++;
  },

  updateDockRange(state) {
    // T6: pass the currently-held station/gate so a ship drifting a few percent past the entry
    // band keeps its prompt instead of strobing at the boundary (dockRange widens exit only).
    const { stationId: nextStationId, gate: nextGate } = resolveDockRange(state,
      this._dockRangeScratch || (this._dockRangeScratch = {}),
      { prevStationId: this._dockStationId, prevGateId: this._gateEntityId });

    if (nextStationId !== this._dockStationId) {
      if (this._dockStationId) {
        this.bus.emit('dock:range', { stationId: this._dockStationId, shipId: state.playerId, inRange: false });
      }
      this._dockStationId = nextStationId;
      if (nextStationId) {
        this.bus.emit('dock:range', { stationId: nextStationId, shipId: state.playerId, inRange: true });
      }
    }

    const nextGateId = nextGate ? nextGate.id : null;
    if (nextGateId !== this._gateEntityId) {
      if (this._gateEntityId) this.bus.emit('gate:range', { gateId: this._gateEntityId, shipId: state.playerId, inRange: false });
      this._gateEntityId = nextGateId;
      if (nextGate) {
        const data = nextGate.data || {};
        this.bus.emit('gate:range', {
          gateId: nextGate.id,
          shipId: state.playerId,
          inRange: true,
          gateTo: data.gateTo || null,
          name: data.name || 'Jump Gate',
        });
      }
    }
  },

};

/**
 * Contact-receipt body resolution: solver bodies that are not entities (solid dressing rows)
 * still owe their contact receipts an impact event, so fall back to the dressing table.
 */
// Contact publication can recycle an endpoint before the next receipt is delivered.
function staleImpactGeneration(entity, generation) {
  return Number.isSafeInteger(generation) && Number.isSafeInteger(entity.occupantGeneration)
    && entity.occupantGeneration !== generation;
}

function impactBodyForReceipt(state, id) {
  const entity = state && state.entities && state.entities.get
    ? state.entities.get(id)
    : null;
  if (entity) return entity;
  return (id != null && getDressingRow(state, id)) || null;
}

function worldFrameOrigin(state) {
  const origin = state && state.world && state.world.frameOrigin;
  return origin && typeof origin === 'object' ? origin : ZERO_FRAME_ORIGIN;
}

// Anchored recoil persists as [{ key, rest, x, z, vx, vz, pose }] beside the world snapshot;
// only live (unsettled, nonzero) offsets are worth a row. `pose` is the entity's recoiled
// kinematics verbatim so a native restore can adopt the snapshot bit-for-bit.
// What the load told the rest of the game: schema-5 body records applied (exact), or a rebuild from
// entity scalars alone (older saves, saves with no physics section, unresolved semantic bodies).
function nativeRestoreReceipt(payload, context) {
  if (context.pendingBodyRefs?.length) return { mode: 'scalar', exact: false, reason: 'unresolved_semantic_bodies' };
  if (payload && payload.schema === SG02_BODY_RECORDS_SCHEMA_VERSION) return { mode: 'body-records', exact: true, reason: null };
  return { mode: 'scalar', exact: false, reason: payload ? 'legacy_native_schema' : 'legacy_missing' };
}

function collectAnchoredRecoil(state) {
  const list = state && state.entityList;
  if (!Array.isArray(list)) return null;
  let out = null;
  for (const entity of list) {
    const recoil = entity?.physicsBody?.anchorRecoil;
    if (!recoil || recoil.settled === true || !isAnchoredPhysicalBody(entity)) continue;
    const x = Number.isFinite(recoil.x) ? recoil.x : 0;
    const z = Number.isFinite(recoil.z) ? recoil.z : 0;
    const vx = Number.isFinite(recoil.vx) ? recoil.vx : 0;
    const vz = Number.isFinite(recoil.vz) ? recoil.vz : 0;
    if (!x && !z && !vx && !vz) continue;
    const key = anchoredRecoilKey(entity);
    if (!key) continue;
    const rest = recoil.rest && typeof recoil.rest === 'object' ? recoil.rest : {};
    (out ??= []).push({
      key,
      rest: { x: Number.isFinite(rest.x) ? rest.x : 0, z: Number.isFinite(rest.z) ? rest.z : 0 },
      x, z, vx, vz,
      pose: {
        x: Number.isFinite(entity.pos?.x) ? entity.pos.x : 0,
        z: Number.isFinite(entity.pos?.z) ? entity.pos.z : 0,
        vx: Number.isFinite(entity.vel?.x) ? entity.vel.x : 0,
        vz: Number.isFinite(entity.vel?.z) ? entity.vel.z : 0,
      },
    });
  }
  return out;
}

// SG-02 publishes the local spring position as a float before returning to world coordinates.
function matchesRecoilPose(rest, offset, pose, origin = 0) {
  return Number.isFinite(rest) && Number.isFinite(origin)
    && (rest + offset === pose || Math.fround(rest + offset - origin) + origin === pose);
}

function sanitizeAnchoredRecoil(rows, origin) {
  if (!Array.isArray(rows)) return null;
  const out = new Map();
  for (const row of rows) {
    if (!row || typeof row.key !== 'string' || !row.key) continue;
    const x = row.x, z = row.z, vx = row.vx, vz = row.vz;
    if (![x, z, vx, vz].every(value => typeof value === 'number' && Number.isFinite(value))) continue;
    const pose = row.pose && typeof row.pose === 'object'
      ? { x: row.pose.x, z: row.pose.z, vx: row.pose.vx, vz: row.pose.vz }
      : null;
    if (pose && ![pose.x, pose.z, pose.vx, pose.vz].every(Number.isFinite)) continue;
    const rest = pose && matchesRecoilPose(row.rest?.x, x, pose.x, origin?.x)
      && matchesRecoilPose(row.rest?.z, z, pose.z, origin?.z)
      ? { x: row.rest.x, z: row.rest.z } : null;
    out.set(row.key, { key: row.key, x, z, vx, vz, pose, rest });
  }
  return out.size ? out : null;
}

function applyAnchoredRecoil(rows, entities, state) {
  if (!rows || !entities) return;
  for (const entity of entities) {
    if (!entity || entity.alive === false || !entity.physicsBody || typeof entity.physicsBody !== 'object') continue;
    const key = anchoredRecoilKey(entity);
    const row = key && rows.get(key);
    if (!row) continue;
    // Reactive matter carries the already displaced pose in its saved entity row.
    // Regenerated bodies and relocated fixtures still own their current spawn point.
    const carried = entity.data?.persistenceOwner === 'reactiveMatter' && entity.data.reactiveMatter?.anchored === true
      && row.pose && entity.pos?.x === row.pose.x && entity.pos?.z === row.pose.z;
    const anchor = (state && restoredCatalogStationAnchor(state, entity)) || (carried && row.rest);
    entity.physicsBody.anchorRecoil = {
      rest: anchor ? { ...anchor }
        : { x: Number.isFinite(entity.pos?.x) ? entity.pos.x : 0, z: Number.isFinite(entity.pos?.z) ? entity.pos.z : 0 },
      x: row.x, z: row.z, vx: row.vx, vz: row.vz,
      settled: false,
    };
    // The entity resumes at its saved recoiled pose — snapshot kinematics then match exactly
    // for native adoption, and a scalar rebuild starts from the same offset.
    if (row.pose) {
      if (entity.pos) { entity.pos.x = row.pose.x; entity.pos.z = row.pose.z; }
      if (entity.vel) { entity.vel.x = row.pose.vx; entity.vel.z = row.pose.vz; }
    }
    markFixedWall(entity);
  }
}

function worldFrameOriginSeq(state) {
  const seq = state && state.world && state.world.frameOriginSeq;
  return Number.isSafeInteger(seq) && seq >= 0 ? seq : 0;
}

function isLivePickup(e) {
  return !!(e && e.alive && e.collides && e.type === 'pickup' && e.pos);
}

function isPickupCollector(e) {
  // noPickup bodies stay fully colliding/shootable (bullets, ramming, line of sight all
  // still see them) but never vacuum loose pickups — the site shuttle flies the ore lane.
  return !!(e && e.alive && e.collides && !e.noPickup && (e.type === 'ship' || e.type === 'drone') && e.pos);
}

// Runtimes whose `sg02Snapshot` is the lazy accessor. A WeakSet probe is the only per-tick
// cost in the default path; reads are the only times the rows are built.
const LAZY_SG02_SNAPSHOT_RUNTIMES = new WeakSet();

function installLazySg02Snapshot(runtime, provider) {
  if (LAZY_SG02_SNAPSHOT_RUNTIMES.has(runtime)) return;
  delete runtime.sg02Snapshot;
  Object.defineProperty(runtime, 'sg02Snapshot', {
    configurable: true,
    // Non-enumerable: object spread/JSON/save never materialise the rows by accident.
    enumerable: false,
    get: provider,
  });
  LAZY_SG02_SNAPSHOT_RUNTIMES.add(runtime);
}

function publishSg02Snapshot(runtime, provider) {
  if (LAZY_SG02_SNAPSHOT_RUNTIMES.delete(runtime)) delete runtime.sg02Snapshot;
  runtime.sg02Snapshot = provider();
}

function removeSg02Snapshot(runtime) {
  LAZY_SG02_SNAPSHOT_RUNTIMES.delete(runtime);
  delete runtime.sg02Snapshot;
}

function shouldPublishSg02Snapshot(state) {
  const runtime = state && state.physicsRuntime;
  return runtime?.publishSg02Snapshot === true
    || (typeof window !== 'undefined' && window.__SF_PUBLISH_SG02_SNAPSHOT__ === true);
}

function shouldPublishSg02Telemetry(state) {
  const runtime = state && state.physicsRuntime;
  // Same opt-out contract as the snapshot gate above: headless default stays ON, an explicit
  // runtime.publishSg02Telemetry === false now matches the browser's default-off behavior.
  if (typeof window === 'undefined') return !(runtime && runtime.publishSg02Telemetry === false);
  return !!(runtime && runtime.publishSg02Telemetry === true)
    || window.__SF_PUBLISH_SG02_TELEMETRY__ === true;
}

const _fenceScratch = { x: 0, z: 0 };
const FENCE_SECTOR_FALLBACK_RADIUS = 4000;

/**
 * Boot `state.bounds` is a Helios-origin disk. Focused Rapier proofs (and any tick before
 * world.js publishes corridor bounds) still set `currentSectorId` to Ceres. Herding those
 * hulls toward {0,0} is not a sector fence — it is an origin attractor. Use the current
 * sector's playable envelope until world ownership replaces `state.bounds`.
 */
function fenceBoundsForState(state) {
  const b = state && state.bounds;
  if (!b || !b.center) return b || null;
  const sectorId = state.world && state.world.currentSectorId;
  if (!sectorId) return b;
  const origin = sectorGlobalOrigin(sectorId);
  const dx = origin.x - (Number(b.center.x) || 0);
  const dz = origin.z - (Number(b.center.z) || 0);
  const radius = Number(b.radius) || 0;
  if (Math.hypot(dx, dz) <= radius) return b;
  if (isCorridorSector(sectorId)) return corridorPlayableBounds();
  const r = Math.max(radius, FENCE_SECTOR_FALLBACK_RADIUS);
  return { center: origin, radius: r, hardRadius: r + 500 };
}

/** Inward Δv for a ship past the soft radius; ramps to 60 WU/s² at the hard radius. */
function sectorFenceDeltaV(b, e, dt, out) {
  const dx = e.pos.x - b.center.x, dz = e.pos.z - b.center.z;
  const d = Math.hypot(dx, dz);
  if (!(d > b.radius)) return null;
  const over = (d - b.radius) / Math.max(1, b.hardRadius - b.radius);
  const k = 60 * Math.min(1, over) * dt;
  out.x = -(dx / d) * k;
  out.z = -(dz / d) * k;
  return out;
}

function physicsMovableEntities(state) {
  const index = state && state.entityIndex;
  if (entityIndexMarked(index) && index.movables) return index.movables;
  return (state && state.entityList) || [];
}

function createDeferredSg02CombatPhysicsPort(host) {
  const owner = () => host && host._sg02;
  return Object.freeze({
    applyImpulse(input) {
      const runtime = owner();
      if (!runtime) return false;
      // A bolt has no Rapier handle. Deliver combat pushes through the same
      // command queue as field impulses, before its next swept flight segment.
      // Neither has a ship asleep off screen. The pilot's hit is waking it, and the push waits for that step.
      const target = host.state?.entities?.get(input?.entityId);
      const waking = !!target && !!input.weaponId && input.actorId === host.state.playerId
        && !target.data?.lightRow && !entityNeedsPhysics(target);
      if (waking || target?.type === 'projectile') {
        const impulse = input.impulse;
        if (!target.alive || target.physicsBody === false || !target.vel
          || !(finite(impulse?.x) || finite(impulse?.z))) return false;
        return queuePhysicsImpulse(target, impulse, input.kind || !input.reason
          ? input : { ...input, kind: input.reason });
      }
      // A pack fighter can leave its row after the last Rapier roster pass.
      // Only the live target from this simulation may bridge that first step.
      return runtime.applyImpulse(input, target?.data?.lightRow ? target : null);
    },
    settlePassiveBody(input) { return owner()?.settlePassiveBody(input) ?? false; },
    applyTorqueImpulse(input) { return owner()?.applyTorqueImpulse(input) ?? false; },
    createAttachment(input, targetToAdmit) { return owner()?.createAttachment(input, targetToAdmit) ?? false; },
    setAttachmentReel(input) { return owner()?.setAttachmentReel(input) ?? false; },
    cutAttachment(input) { return owner()?.cutAttachment(input) ?? false; },
    sweepFloorBody(out, entity, start, end, radius) {
      return owner()?.sweepFloorBody(out, entity, start, end, radius) ?? false;
    },
    sampleSolidContacts(entityId, options) { return owner()?.sampleSolidContacts(entityId, options) ?? []; },
    hasAttachment(id) { return owner()?.attachments?.has(id) ?? false; },
    getAttachmentTelemetry(input) { return owner()?.getAttachmentTelemetry(input) ?? null; },
  });
}

const MINE_COLLISION_CATEGORY = 1 << 8;

// Authored masks on unlisted types belong to the legacy pair/sweep route only.
// Rapier owns native solidity and retains the shipped mask conventions.
function maskOf(e, honorAuthoredMask) {
  switch (e.type) {
    case 'ship': return Masks.SHIP;
    case 'asteroid': return Masks.ASTEROID;
    case 'station': return Masks.STATION;
    case 'projectile': return Masks.PROJECTILE;
    case 'pickup': return Masks.PICKUP;
    case 'drone': return Masks.DRONE;
    case 'payload': return Masks.PAYLOAD;
    case 'wreck': return Masks.WRECK;
    case 'mine': return MINE_COLLISION_CATEGORY;
    // PQ-011: anchor seeds share the deployed-device category — projectile sweeps/hits resolve
    // (the seed spawns with collisionMask PROJECTILE), ships never broadphase against it.
    case 'massSeed': return MINE_COLLISION_CATEGORY;
    case 'masslineSnareAnchor': return MINE_COLLISION_CATEGORY;
    default: {
      // Solid dressing rows and measured-skin presentation bodies are not combat types; they
      // author Masks.STATION so projectile sweeps and pair gates see them as structure.
      // A custom legacy solid retains its authored gate; unlisted native bodies keep 0.
      if (honorAuthoredMask && e && e.collisionMask) return e.collisionMask;
      const solidPresentation = e && e.data && typeof e.data.collisionProxy === 'string'
        && e.data.collisionProxy.startsWith('skin:');
      return (e && (e.dressingResident || solidPresentation) && e.collisionMask) || 0;
    }
  }
}

function canCollide(a, b, honorAuthoredMask) {
  return !!(a.collisionMask & maskOf(b, honorAuthoredMask));
}

// Resolve once before the worker snapshots the contact or any listener can
// recycle its flight row. Physics-only worlds have no weapons owner.
// Reverse the entry narrow phase in the translating receiver frame to find
// the far face, including oblique chords through authored collision proxies.
function penetratingReceipt(proj, target, payload, owner) {
  const { receipt, pos, projectileVelocity: v } = payload;
  const u = target.vel ?? payload.targetVelocity;
  const dx = v.x - (u?.x ?? 0), dz = v.z - (u?.z ?? 0);
  const dy = v.y == null ? 0 : v.y - (u?.y || 0);
  const speed = Math.hypot(dx, dz, dy);
  if (!(speed > 1e-6) || !Number.isFinite(speed) || (isFloorLawBody(target) && !owner)) return receipt;
  const radius = proj.radius || 0;
  const exitHull = resolveCollisionProxyManifest(target);
  const reach = Math.hypot(pos.x - target.pos.x, pos.z - target.pos.z, (pos.y || 0) - (target.pos.y || 0))
    + projectileProxyRadius(target, exitHull) + radius + 1;
  const outside = { x: pos.x + dx * reach / speed, z: pos.z + dz * reach / speed };
  if (v.y != null) outside.y = pos.y + dy * reach / speed;
  const far = {};
  if (!projectileHullHit(far, proj, target, outside, pos, radius, owner, exitHull)) return receipt;
  const dt = ((far.x - pos.x) * dx + (far.z - pos.z) * dz + ((far.y || 0) - (pos.y || 0)) * dy) / (speed * speed);
  if (!(dt > 0) || !Number.isFinite(dt) || (Number.isFinite(proj.ttl) && proj.ttl > 0 && dt > proj.ttl)) return receipt;
  const exitPoint = { x: pos.x + v.x * dt, z: pos.z + v.z * dt };
  if (v.y != null) exitPoint.y = pos.y + v.y * dt;
  const limit = {};
  if (!projectileSweepLimitInto(limit, proj, pos, exitPoint) || limit.expired) return receipt;
  // Range follows the bolt. Rotate the clearance offset about the moving
  // centre for the live picture. Positive game yaw turns +X toward +Z.
  const angle = target.angVel * dt;
  if (Number.isFinite(angle) && angle !== 0) {
    const x = far.x - target.pos.x, z = far.z - target.pos.z;
    const c = Math.cos(angle), s = Math.sin(angle);
    exitPoint.x += (c - 1) * x - s * z;
    exitPoint.z += s * x + (c - 1) * z;
  }
  // Seat the committed streak on the entry-pose hull itself, without
  // bolt-radius clearance. Keep the live exit on a radius-only graze.
  const surface = {};
  const entryPoseExit = !radius ? far
    : projectileHullHit(surface, proj, target, outside, pos, 0, owner, exitHull) ? surface : null;
  return createSurfaceContactReceipt({ ...receipt, exitPoint, entryPoseExit });
}

export function publishProjectileHit(bus, weapons, proj, target, pos, receipt, start, profile, receiptStart, owner) {
  const payload = projectileHitPayload(proj, target, pos, receipt);
  payload.segment = Object.freeze({
    from: Object.freeze(hitVector(start, payload.pos.y != null)),
    to: Object.freeze(hitVector(pos, payload.pos.y != null)),
  });
  const continuation = weapons?.resolveProjectileHit?.(payload);
  if (continuation?.keepAlive && continuation.pierce && !payload.bounced && target?.pos && target.type !== 'brood') {
    payload.receipt = penetratingReceipt(proj, target, payload, owner);
  }
  if (profile) emitProfiledProjectileHit(bus, payload, profile, receiptStart);
  else bus.emit('projectile:hit', payload);
  // Combat settles the exact bolt's hull damage synchronously. A lethal shot
  // can spend the rest of its swept segment without creating a second body.
  if ((payload.brood ? receipt.killed : payload.hullDamage > 0 && payload.after?.hull === 0)
    && weapons?.continueLethalBolt?.(payload)) return { keepAlive: true, pierce: true };
  return continuation;
}

function hitVector(v, spatial) {
  return spatial ? { x: v.x, y: v.y || 0, z: v.z } : { x: v.x, z: v.z };
}

export function projectileHitPayload(proj, targetOrId, pos, receipt) {
  const pd = proj.data || {};
  const target = targetOrId && typeof targetOrId === 'object' ? targetOrId : null;
  const targetId = target ? target.id : targetOrId;
  const velocityX = Number(proj.vel && proj.vel.x);
  const velocityZ = Number(proj.vel && proj.vel.z);
  const rotation = Number(proj.rot) || 0;
  const vx = Number.isFinite(velocityX) ? velocityX : Math.cos(rotation);
  const vz = Number.isFinite(velocityZ) ? velocityZ : Math.sin(rotation);
  const vy = proj.vel?.y || 0;
  const spatial = !!(pos.y || vy || receipt?.normal?.y != null);
  const speed = Math.hypot(vx, vz, vy) || 1;
  const approach = { x: vx / speed, z: vz / speed };
  if (spatial) approach.y = vy / speed;
  let normal;
  if (receipt?.normal) normal = hitVector(receipt.normal, spatial);
  else {
    const x = target?.pos ? pos.x - target.pos.x : 0;
    const z = target?.pos ? pos.z - target.pos.z : 0;
    const d = Math.hypot(x, z);
    normal = d > 1e-8 ? { x: x / d, z: z / d } : { x: -approach.x, z: -approach.z };
  }
  // Copy the contact while the flight row is still ours. Keep the envelope
  // writable for synchronous pierce, deflection and damage arbitration.
  const store = projectileStoreOf(proj);
  const slot = store && store.entities[proj._slot] === proj ? proj._slot : -1;
  const lineage = pd.attackRuntime;
  const bolt = Object.freeze(stampHitBolt({
    slot, generation: slot >= 0 ? store.generation[slot] : null,
    life: proj.occupantGeneration ?? null, kind: pd.kind,
    team: pd.attackSource?.team ?? proj.team, sourceLife: pd.attackSource?.life ?? null,
    lineageId: lineage?.lineageId, specDigest: lineage?.specDigest, lineageGeneration: lineage?.generation,
  }, store));
  const payload = {
    bolt,
    tick: receipt?.tick,
    targetId,
    targetGeneration: target?.occupantGeneration,
    impactTarget: target ? Object.freeze({
      type: target.type, factionId: target.factionId, radius: target.radius,
      shield: target.shield, armorHp: target.armorHp ?? target.armor,
      surfaceMaterial: receipt?.material,
      data: target.type === 'asteroid' ? Object.freeze({
        material: target.data?.material, substance: target.data?.substance, opticMaterial: target.data?.opticMaterial,
      }) : undefined,
    }) : null,
    projectileId: proj.id,
    projectileVelocity: spatial ? { x: vx, y: vy, z: vz } : { x: vx, z: vz },
    targetVelocity: target?.vel ? hitVector(target.vel, spatial) : null,
    ownerId: proj.ownerId,
    damage: projectileDamage(proj) || 0,
    damageType: pd.damageType || 'kinetic',
    pos: hitVector(pos, spatial),
    approach, normal,
    impulse: null,
  };
  if (receipt) payload.receipt = receipt;
  if (target?.type === 'brood') payload.brood = target; // no entity to look up: the contact carries the mite
  if (pd.weaponId != null) payload.weaponId = pd.weaponId;
  payload.damagePacket = pd.damagePacket
    ? cloneDamagePacketWithHit(pd.damagePacket, pos, approach, normal)
    : scalarHitToDamagePacket({ damage: payload.damage, damageType: payload.damageType,
      pos, approach, normal,
      source: pd.weaponId != null ? { weaponId: pd.weaponId } : null });
  return payload;
}

function cloneDamagePacketWithHit(packet, pos, approach, normal) {
  const out = {
    ...packet,
    channels: { ...(packet.channels || {}) },
    statuses: (packet.statuses || []).map((status) => ({ ...status })),
    flags: packet.flags ? { ...packet.flags } : undefined,
    source: packet.source ? { ...packet.source } : undefined,
    hit: {
      ...(packet.hit || {}),
      pos: hitVector(pos, approach.y != null),
      approach: { ...approach },
      normal: { ...normal },
    },
  };
  if (packet.impulse) out.impulse = { ...packet.impulse };
  return out;
}

function emitPickupCollected(bus, pk, col) {
  const d = pk.data || {};
  const payload = {
    pickupId: pk.id,
    collectorId: col.id,
    kind: d.kind,
    amount: d.amount,
    commodityId: d.commodityId,
    pos: combatEventPosition(pk.pos),
    ...(d.worldSiteId ? { worldSiteId: d.worldSiteId, worldSitePayloadId: d.worldSitePayloadId } : {}),
    ...(d.richLotSource ? { richLotSource: d.richLotSource } : {}),
  };
  bus.emit('pickup:collected', payload);
  return payload;
}

function materialFor(e) {
  return COLLISION_MATERIALS[e.type] || DEFAULT_MATERIAL;
}

// emitPhysicsImpact is synchronous and non-reentrant — the trauma-call context literal it used
// to allocate per contact lives here and never escapes the emit.
const _impactTraumaCtx = {
  mode: 'flight',
  playerDeltaV: 0,
  feelDeltaV: undefined,
  preSolveClosingSpeed: undefined,
  playerContact: false,
};

// The payload obeys the same contract: every listener reads its fields synchronously inside
// the dispatch, and the one deferred consumer (collisionConsequences._deferCraftContact)
// snapshots field-by-field via snapshotContactPayload — nothing retains the object past the
// emit, so one refilled record replaces the per-contact literal + pos/normal objects.
// Deferred presentation tails queue this pooled record past the emit — they receive the
// emit-time clone below (pos/normal are pooled sub-objects, everything else is scalar).
function snapshotImpactPayload(p) {
  return { ...p, pos: { ...p.pos }, normal: { ...p.normal } };
}

// Only the authority's own pooled receipt has this fixed, clone-safe shape.
// Synthetic or future producer objects still go through the generic bridge.
export function snapshotNativePhysicsImpact(payload) {
  return nativeImpactPayloads.has(payload) ? snapshotImpactPayload(payload) : undefined;
}

// Missing channels must be absent on the wire. Keep a record per combination
// of measured fields (normally pilot or non-pilot) instead of deleting keys.
const nativeImpactPayloads = new WeakSet();
const impactShapes = [];
function impactPayloadFor(r) {
  const shape = (Number.isFinite(r.aGeneration) ? 1 : 0)
    | (Number.isFinite(r.bGeneration) ? 2 : 0)
    | (Number.isFinite(r.preSolveClosingSpeed) ? 4 : 0)
    | (Number.isFinite(r.appliedPlayerDeltaV) ? 8 : 0)
    | (Number.isFinite(r.solverPlayerHeadingRad) ? 16 : 0)
    | (Number.isFinite(r.solverPlayerYawRateKick) ? 32 : 0)
    | (Number.isFinite(r.solverPlayerCourseRad) ? 64 : 0)
    | (Number.isFinite(r.appliedPlayerHeadingRad) ? 128 : 0)
    | (Number.isFinite(r.appliedPlayerCourseRad) ? 256 : 0);
  let p = impactShapes[shape];
  if (!p) {
    p = impactShapes[shape] = {
      consequenceKernelVersion: 1, backend: 'rapier-dynamic', tick: 0,
      aId: null, bId: null, pairKey: '', dp: 0, trauma: 0, impulse: 0,
      playerInvolved: false, playerCaused: false, playerDeltaV: 0,
      causalActorId: null, pos: { x: 0, z: 0 }, normal: { x: 0, z: 0 },
      contactAdmitted: true,
    };
    nativeImpactPayloads.add(p);
  }
  if (shape & 1) p.aGeneration = r.aGeneration;
  if (shape & 2) p.bGeneration = r.bGeneration;
  if (shape & 4) p.preSolveClosingSpeed = r.preSolveClosingSpeed;
  if (shape & 8) p.appliedPlayerDeltaV = r.appliedPlayerDeltaV;
  if (shape & 16) p.solverPlayerHeadingRad = r.solverPlayerHeadingRad;
  if (shape & 32) p.solverPlayerYawRateKick = r.solverPlayerYawRateKick;
  if (shape & 64) p.solverPlayerCourseRad = r.solverPlayerCourseRad;
  if (shape & 128) p.appliedPlayerHeadingRad = r.appliedPlayerHeadingRad;
  if (shape & 256) p.appliedPlayerCourseRad = r.appliedPlayerCourseRad;
  return p;
}

// Pair keys are interned per unordered id pair — the nested lookup allocates nothing, so a
// contact storm pays the `${a}\0${b}` template once per pair instead of once per contact.
// Bound the total too, since a long-lived station can contact many distinct arrivals.
const _impactPairKeys = new Map();
const _IMPACT_PAIR_KEY_MAX_OUTER = 1024;
const _IMPACT_PAIR_KEY_MAX_PAIRS = 4096;
let impactPairKeyCount = 0;

function impactPairKeyFor(aKey, bKey) {
  const lo = aKey < bKey ? aKey : bKey;
  const hi = aKey < bKey ? bKey : aKey;
  let inner = _impactPairKeys.get(lo);
  if (inner) {
    const hit = inner.get(hi);
    if (hit !== undefined) return hit;
  }
  if (impactPairKeyCount >= _IMPACT_PAIR_KEY_MAX_PAIRS
    || (!inner && _impactPairKeys.size >= _IMPACT_PAIR_KEY_MAX_OUTER)) {
    _impactPairKeys.clear();
    impactPairKeyCount = 0;
    inner = undefined;
  }
  if (!inner) {
    inner = new Map();
    _impactPairKeys.set(lo, inner);
  }
  const key = `${lo}\u0000${hi}`;
  inner.set(hi, key);
  impactPairKeyCount += 1;
  return key;
}

// Re-arm on every emit on purpose: setPayloadSnapshot is already idempotent inside the bus
// (a Map.get + identity compare, not a write — and the bus's own contract is that pool
// owners "re-arm cheaply after clear()"). A bus.clear() wipes payloadSnapshots while this
// module cannot observe it, so caching the armed bus here would leave a cleared-and-reused
// bus permanently delivering the mutable pooled payload — not its emit-time clone — to
// deferred presentation tails. Do not re-hoist this without a bus-side generation check.
function emitPhysicsImpact(bus, state, a, b, receipt, playerCaused, presentationOnly, pairKey, impactProfile) {
  if (!bus || typeof bus.emit !== 'function') return 0;
  if (bus.setPayloadSnapshot) bus.setPayloadSnapshot('physics:impact', snapshotImpactPayload);
  const impactScale = Math.min(materialFor(a).impactScale, materialFor(b).impactScale);
  const { impulse, pos, normal, preSolveClosingSpeed } = receipt;
  const dp = Math.max(0, finite(impulse) * Math.max(0, finite(impactScale) || 1));
  if (!(dp > 0)) return 0;
  const playerId = state && state.playerId;
  const playerInvolved = playerId != null && (a.id === playerId || b.id === playerId);
  let playerDeltaV = 0;
  if (playerInvolved) {
    const player = a.id === playerId ? a : b;
    playerDeltaV = dp / Math.max(0.1, finite(player && player.mass) || 1);
  }
  const ctx = _impactTraumaCtx;
  ctx.mode = state && state.mode || 'flight';
  ctx.playerDeltaV = playerDeltaV;
  ctx.feelDeltaV = ctx.preSolveClosingSpeed = preSolveClosingSpeed;
  ctx.playerContact = playerInvolved;
  const trauma = traumaFromContact(dp, ctx);
  // audio/vfx/hud each used to re-derive the same `min\0max` pair string per emit to dedupe;
  // the interned key is allocated once per unordered pair and reused by every consumer.
  const payload = impactPayloadFor(receipt);
  payload.backend = 'rapier-dynamic';
  payload.contactAdmitted = true;
  // Provenance and expiry follow the simulation clock, even after a world rebuild.
  payload.tick = Math.max(0, Math.trunc(state.tick || 0));
  payload.aId = a.id;
  payload.bId = b.id;
  payload.pairKey = pairKey ?? impactPairKeyFor(idKey(a.id), idKey(b.id));
  payload.dp = dp;
  payload.trauma = trauma;
  payload.impulse = finite(impulse);
  payload.playerInvolved = playerInvolved;
  payload.playerCaused = playerCaused;
  payload.playerDeltaV = playerDeltaV;
  payload.causalActorId = receipt.causalActorId ?? null;
  const payloadPos = payload.pos;
  payloadPos.x = finite(pos && pos.x);
  payloadPos.z = finite(pos && pos.z);
  const payloadNormal = payload.normal;
  const normX = finite(normal && normal.x);
  const normZ = finite(normal && normal.z);
  const normLen = Math.hypot(normX, normZ);
  if (normLen > 1e-9) {
    payloadNormal.x = normX / normLen;
    payloadNormal.z = normZ / normLen;
  } else {
    payloadNormal.x = 0;
    payloadNormal.z = 0;
  }
  if (presentationOnly) {
    bus.emitPresentationOnly('physics:impact', payload);
  } else if (impactProfile) {
    const emitStarted = nowNs();
    if (typeof bus.emitProfiledImpact === 'function') {
      impactProfile.listeners ||= { now: nowNs, rows: new Map(), current: null, omittedCalls: 0 };
      bus.emitProfiledImpact(payload, impactProfile.listeners);
    } else {
      bus.emit('physics:impact', payload);
    }
    impactProfile.busNs += nowNs() - emitStarted;
  } else {
    bus.emit('physics:impact', payload);
  }
  return dp;
}

function emitProfiledProjectileHit(bus, payload, profile, receiptStart) {
  const started = nowNs();
  profile.receiptNs += started - receiptStart;
  profile.emits++;
  if (typeof bus.emitProfiledImpact === 'function') bus.emitProfiledImpact(payload, profile, 'projectile:hit');
  else bus.emit('projectile:hit', payload);
  profile.emitNs += nowNs() - started;
}

function createSegmentHitRecord() {
  return { hit: false, t: 0, x: 0, z: 0, nx: 0, nz: 0 };
}

function copySegmentHit(out, hit) {
  out.hit = hit.hit;
  out.t = hit.t;
  out.x = hit.x;
  out.z = hit.z;
  out.nx = hit.nx;
  out.nz = hit.nz;
  out.y = hit.y;
  out.ny = hit.ny;
  return out;
}

// A point test for an ongoing crossing must use exactly the same solid
// as the entry sweep. Shields and authored optic receivers use the sphere.
// A proxy's broad circle can contain open mouths and corridors.
function projectileHullHit(hit, proj, tgt, start, end, radius, owner, exitHull, admittedRadius, entry, moving = false) {
  hit.y = hit.ny = undefined;
  // A red barrel lies under the overhead pilot's guns. What the pointer covers, a level shot hits.
  if (isFloorLawBody(tgt) && owner && (start.y || end.y || !isRedBarrel(tgt))) {
    return owner.sweepFloorBody(hit, tgt, start, end, radius);
  }
  // The shield of a living ship in a haul covers that ship, not the wrecks stuck to it.
  const manifest = (exitHull === undefined && tgt.shield > 0 && tgt._haul !== 'core') || authoredOpticReceiver(tgt, proj)
    ? null : exitHull === undefined ? resolveCollisionProxyManifest(tgt) : exitHull;
  const reach = radius + projectileProxyRadius(tgt, manifest);
  if (start.y || end.y || ((tgt.pos.y || tgt.prevPos?.y) && (tgt._chaseFlight || hasLaunchHeight(tgt)))) {
    return heightSweep(hit, tgt, manifest, start, end, radius, reach, moving);
  }
  // Reuse an identical admission circle for both discs and compounds. Only
  // real discs need the surface normal. A proxy keeps its exact narrow phase.
  if (!manifest) return segmentCircleHitInto(hit, start, end, tgt.pos, reach, admittedRadius === reach ? entry : undefined);
  if (admittedRadius !== reach && !segmentCircleHitInto(null, start, end, tgt.pos, reach)) return false;
  return sweepCollisionProxyInto(hit, tgt, manifest, start, end, radius);
}

// Time only. A negative value is a miss. Keep the original root order and
// near-stationary point convention for tangencies and continuing crossings.
function segmentCircleEntry(x, z, dx, dz, len2, radius) {
  if (len2 <= 0.000001) return (Math.hypot(x, z) || 0.0001) > radius ? -1 : 0;
  const r2 = radius * radius;
  const d2 = x * x + z * z;
  if (d2 <= r2) return 0;
  const b = 2 * (x * dx + z * dz);
  if (b >= 0) return -1;
  const disc = b * b - 4 * len2 * (d2 - r2);
  if (disc < 0) return -1;
  const root = Math.sqrt(disc);
  const invDenom = 1 / (2 * len2);
  const t = (-b - root) * invDenom;
  if (!(t < 0 || t > 1)) return t;
  const far = (-b + root) * invDenom;
  return far < 0 || far > 1 ? -1 : far;
}

function segmentCircleHitInto(out, start, end, center, radius, entry) {
  const sx = start.x, sz = start.z, cx = center.x, cz = center.z;
  const dx = end.x - sx, dz = end.z - sz;
  const len2 = dx * dx + dz * dz;
  const relX = sx - cx, relZ = sz - cz;
  const t = entry ?? segmentCircleEntry(relX, relZ, dx, dz, len2, radius);
  if (out) out.hit = false;
  if (t < 0) return false;
  if (!out) return true;
  if (len2 <= 0.000001) {
    const d = Math.hypot(relX, relZ) || 0.0001;
    out.hit = true;
    out.t = 0;
    out.x = sx; out.z = sz;
    out.nx = relX / d; out.nz = relZ / d;
    return true;
  }
  let nx, nz;
  if (t === 0 && relX * relX + relZ * relZ <= radius * radius) {
    const d = Math.sqrt(relX * relX + relZ * relZ);
    if (d > 0.0001) {
      nx = relX / d; nz = relZ / d;
    } else {
      const len = Math.sqrt(len2);
      nx = -dx / len; nz = -dz / len;
    }
  } else {
    const ox = sx + dx * t - cx, oz = sz + dz * t - cz;
    const d = Math.hypot(ox, oz) || 0.0001;
    nx = ox / d; nz = oz / d;
  }
  out.hit = true;
  out.t = t;
  out.x = cx + nx * radius; out.z = cz + nz * radius;
  out.nx = nx; out.nz = nz;
  return true;
}
