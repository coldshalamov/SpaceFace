import { tickPhysicalEffects, clearPhysicalEffects } from '../combat/physicalEffects.js';
import { hasBlockingPanels, interceptSegment, acceptIntercept, projectileDamageOf, PYLON_CONTACT } from '../combat/pylonShieldQuery.js';
import {
  orchardRestoreInputsRequired, captureOrchardRestoreInputs, orchardRestoreInputsCurrent,
  orchardRestoreContextCurrent, registerOrchardPoseReader, isCurrentOrchardPoseReader,
} from './anvilOrchardNative.js';
export { readOrchardNativePose } from './anvilOrchardNative.js';
import { sweepCollisionProxyInto } from './collisionProxySweep.js';
import { dedupWarn } from './warnDedup.js';
import { reconcileMachineryBeforePhysics } from './machineryPresentation.js';
import { reconcileLatchBeforePhysics } from './latchNineMaterialization.js';
import { resolveDockRange } from './dockRange.js';
import { getSimStepProfiler, nowNs } from './simStepProfiler.js';
import { simCoreFlag } from './simCoreFlags.js';
// Physics system: integrate positions, rebuild the spatial hash, broad-phase + circle/circle
// collision with response, swept projectile tests. Runs as steps 5-7 of the sim spine (§2.3).
// Velocity is updated by flight (thrust/drag); physics integrates position from velocity.
import { Masks } from './entity.js';
import {
  createSg02DynamicBodyOwner,
  directContactCausalActorId,
  mayRapierIslandSleep,
  preSolveRadialClosingSpeed,
  SG02_WORLD_SNAPSHOT_SCHEMA_VERSION,
} from './sg02DynamicBodyOwner.js';
import { hasActiveSpatialHash } from './spatialQuery.js';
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
import { isRepairCanisterEntity } from './pickupKind.js';
import { combatFlag } from '../data/featureFlags.js';
import { arenaFloorLawFor } from '../data/arenaFloorLaw.js';
import { activeFoundryHall } from '../systems/foundryHallRuntime.js';
import {
  ensureActivityClassified,
  entityNeedsPhysics,
  resetActivityRuntimeForRestore,
} from '../world/activityRuntime.js';
import {
  measuredCompactHullRadius,
  proxyOuterRadiusWu,
  proxyScaleFor,
  proxyWorldPrimitives,
  resolveCollisionProxyManifest,
} from '../data/collisionProxyManifests.js';
import { queuePhysicsImpulse, consumePhysicsCommand, consumeProjectileContinuation, resolvePhysicsBodySpec, physicsBodyNativeReady, PHYSICS_NATIVE_BODY_FAILED_REASON, queuePhysicsTorqueImpulse, writePhysicsControl, writePhysicsBodyResponse } from './physicsAuthority.js';
import { PHYSICS_MATERIALS } from '../data/physicsMaterials.js';
import { SWARM_FEEL_PROFILE } from '../data/swarmFeelProfile.js';
import { isAnchoredPhysicalBody, anchoredRecoilKey } from './physicalResponse.js';
import { restoredCatalogStationAnchor } from '../save/catalogStationRestore.js';
import { rapierRuntimeBlocked, rapierRuntimeBlockedRemainingMs } from './rapierCompatRuntime.js';
// FB-095: tickMs is diagnostics-only, so it reads the classified instrumentation clock in
// perfRuntime (perfNow) rather than touching wall time from a simulation owner.
import { perfNow } from './perfRuntime.js';
import { surfaceContactFromBodies } from './surfaceContact.js';
import {
  corridorPlayableBounds,
  isCorridorSector,
  sectorGlobalOrigin,
} from '../data/sectorCoordinates.js';
import { SpatialHash } from './spatialHash.js';
import { opticGenerationOf, opticMaterialOf, isOpticEnergyBolt, isOpticOrdnance } from '../combat/opticField.js';
import { retireContinuingProjectile } from '../combat/attackHit.js';
import { projectileTravelLimit } from '../combat/projectileFlight.js';
import { traumaFromContact } from '../render/feel.js';
import { PROJECTILE_FIELD_PROMOTION_LIMIT, promoteAsteroidFieldRock, queryAsteroidField } from '../world/asteroidField.js';
import { promoteFarActor, queryFarActors } from '../world/farActorTable.js';
import { dressingStaticLayerFor } from '../world/solidDressing.js';
import { getDressingRow } from '../world/dressingTable.js';
import { flyProjectiles } from './projectileFlight.js';
import { preloadLaneTransforms } from './crowdCore/coreTransformTable.js';
import {
  physicsCoreEnabled, FreeFlightSet, freeFlightKind, preloadFreeFlightCore, freeFlightCore, createNearTable,
  FREE_PREDICTION, FREE_LOOKAHEAD_TICKS, FREE_RECHECK_TICKS, FREE_LEAVE_SCALE,
} from './crowdCore/coreFreeFlight.js';
const _projectileFlightCtx = {
  steps: 1, substeps: 6, h: 0, ox: 0, oz: 0, fly: null,
  consumeCommand: consumePhysicsCommand,
  consumeContinuation: consumeProjectileContinuation,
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
const PICKUP_SPATIAL_PAIR_THRESHOLD = 128;
const PLAYER_PROJECTILE_NEAR_MISS_MARGIN = 22;
const ZERO_FRAME_ORIGIN = Object.freeze({ x: 0, z: 0 });
const EMPTY_SWEEP_LIST = Object.freeze([]);
// Per-sweep admission grid: the union rock/actor rows are binned once per sweepProjectiles
// call so each projectile filters only the cells its segment touches instead of the whole
// union list — O(P·(R+A)) becomes O(P + Σcell hits). Cells store union-list indices and the
// gather sorts them back ascending, so the candidate order (and therefore promotion order
// and `into` order) is identical to the former linear scan.
const SWEEP_ADMIT_CELL = 256; // WU
const SG02_STEP_SUMMARY_OPTIONS = Object.freeze({ detailedDiagnostics: false });
// An explicit loading boundary admits the full current roster before returning ready.
const SG02_PREPARE_SYNC_OPTIONS = Object.freeze({ budgetMints: false });
// Activity owns the exact/near interaction roster. Exhausting the background
// allocation budget cannot postpone an already-admitted dynamic body's solve.
const SG02_LIVE_SYNC_OPTIONS = Object.freeze({ requireDynamicMints: true });
/** The live-tick sync options object (identity-compared); exported for focused harnesses. */
export const PHYSICS_LIVE_SYNC_OPTIONS = SG02_LIVE_SYNC_OPTIONS;
// Exact (or sub-ulp) XZ overlap: hypot is 0 so dx/dist is {0,0} and pushApart is a no-op.
// 1e-12 world units is far below gameplay contact scale; 47-A goldens never co-locate.
const DEGENERATE_SEP2 = 1e-24;
const DEGENERATE_SEP_CLAMP = 0.0001;
const _contactNormalScratch = { x: 1, z: 0 };
// Scratch pos arg for emitPhysicsImpact: it copies x/z into the emitted payload, so the
// per-emit `{x,z}` literal is wasted work in a contact storm.
const _contactPosScratch = { x: 0, z: 0 };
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

// B0 CHAOS CONTROL (SF_PHYS_CHAOS=1, default off). Ports that move bodies out of Rapier are judged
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

export const physics = {
  name: 'physics',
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
    this._statics = [];
    this._prevPosScratch = { x: 0, z: 0 };
    this._projectileSweepLimitScratch = { x: 0, z: 0, expired: false };
    this._broodSweepRequestScratch = { from: { x: 0, z: 0 }, to: { x: 0, z: 0 }, radius: 0 };
    this._broodHitScratch = { ok: false, wave: 0, kind: '', slot: -1, life: 0, t: Infinity, x: 0, z: 0 };
    this._segmentHitScratch = createSegmentHitRecord();
    this._bestSegmentHitScratch = createSegmentHitRecord();
    this._nearMissClosestScratch = { x: 0, z: 0, distance: 0 };
    this._nearMissEmitted = new WeakSet();
    this._pairMaterialScratch = createPairMaterialRecord();
    this._impactOptionsScratch = { backend: 'custom', tick: 0, normal: { x: 0, z: 0 }, causalActorId: null, preSolveClosingSpeed: 0 };
    // Dedicated scratch for the SG-02 receipt emit path. emitPhysicsImpact copies every field into
    // a fresh payload synchronously, so a reused record is safe as long as every option field is
    // rewritten per receipt — including writing undefined over a prior receipt's measured fields.
    // Kept separate from _impactOptionsScratch so the custom-backend path never inherits stale
    // player-receipt fields if the backend flips on load.
    // Impact receipts past the per-tick fan-out cap wait here for the next tick (in order, each
    // with the tick it happened on). See _emitSg02ContactImpacts.
    this._sg02ImpactCarry = [];
    this._sg02ImpactCarryNext = [];
    this._sg02FreshImpactEndpoints = [];
    // Resting-contact coalescing (see SG02_RESTING_PAIR_TICKS): pair key -> tick of the pair's
    // last reported receipt. Transient: a load or teardown clears it with the carry.
    this._sg02PairLastEmit = new Map();
    this._sg02PairExpiryTick = null;
    this._sg02ImpactOptionsScratch = {
      backend: 'rapier-dynamic',
      tick: 0,
      normal: { x: 0, z: 0 },
      causalActorId: null,
      playerCaused: false,
      preSolveClosingSpeed: 0,
      appliedPlayerDeltaV: undefined,
      solverPlayerHeadingRad: undefined,
      solverPlayerYawRateKick: undefined,
      solverPlayerCourseRad: undefined,
      appliedPlayerHeadingRad: undefined,
      appliedPlayerCourseRad: undefined,
    };
    this._pairMarks = new Map(); // low id -> Map<high id, stamp>; avoids per-frame string pair keys
    this._pairStamp = 1;
    this._dockStationId = null;
    this._gateEntityId = null;
    this._rapier = null;
    this._rapierInit = null;
    this._rapierToken = 0;
    this._sg02 = null;
    this._sg02Init = null;
    this._sg02InitArmedAt = 0;
    this._sg02Token = 0;
    this._authoritativeStepReceipt = null;
    // Test seam: replaces the authority factory (a rejecting stub reproduces a failed Rapier init).
    this._sg02OwnerFactory = null;
    this._clearSg02Stall(true);
    this._pendingSg02Snapshot = null;
    this._nativeRestorePending = false;
    this._nativeRestoreDeferred = false;
    this._nativeRestoreContext = null;
    this._nativeRestoreLease = null;
    this._sg02CombatPhysics = createDeferredSg02CombatPhysicsPort(this);
    this._spatialHashNeedsRebuild = false;
    if (ctx.helpers && !ctx.helpers.combatPhysics) ctx.helpers.combatPhysics = this._sg02CombatPhysics;
    if (this.bus && typeof this.bus.on === 'function') {
      // Re-init on a live bus must drop the stale handlers first — otherwise every
      // save:loaded / newGame / sector:exit fires once per past registration.
      const offs = this._unsubs || (this._unsubs = []);
      for (const off of offs) if (typeof off === 'function') off();
      offs.length = 0;
      offs.push(this.bus.on('save:loaded', () => { clearPhysicalEffects(this.state); this._resetSg02AfterLoad(); }));
      offs.push(this.bus.on('game:newGame', () => {
        if (this._nativeRestoreLease) this.cancelRestore();
        clearPhysicalEffects(this.state);
      }));
      offs.push(this.bus.on('sector:exit', () => clearPhysicalEffects(this.state)));
      offs.push(this.bus.on('world:playerRelocated', () => this._seatRelocatedPlayerBody()));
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
      sg02Ready: false,
      sg02Bodies: 0,
      sg02DynamicBodies: 0,
      sg02Attachments: 0,
      sg02SyncMode: 'none',
      sg02SyncFullEntities: 0,
      sg02SyncStaticEntities: 0,
      sg02SyncDynamicEntities: 0,
      sweptShipContacts: 0,
      sweptProjectileHits: 0,
      nearMissReceipts: 0,
      pickupCollections: 0,
      pickupPairChecks: 0,
      pickupSpatialQueries: 0,
      spatialHashSyncs: 0,
      spatialHashSkips: 0,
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
    if (Array.isArray(this._unsubs)) {
      for (const off of this._unsubs) if (typeof off === 'function') off();
      this._unsubs.length = 0;
    }
  },

  update(dt, state) {
    this._authoritativeStepReceipt = null;
    if (this._nativeRestoreLease && usesSg02DynamicAuthority(state)) return;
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
    if (usesSg02DynamicAuthority(state)) {
      const tick = state.tick;
      const owner = this._sg02;
      const world = owner?.world;
      const epoch = this._sg02Token;
      const tail = this._updateSg02DynamicAuthority(dt, state, SG02_LIVE_SYNC_OPTIONS);
      if (phOn) { ph.record('physics.authority', nowNs() - phT); phT = nowNs(); }
      this._syncDynamicSpatialHash(state);
      if (phOn) { ph.record('physics.hash', nowNs() - phT); phT = nowNs(); }
      let postPhaseStart = phT;
      this.collectPickups(state);
      if (phOn) {
        const end = nowNs();
        ph.record('physics.post.collectPickups', end - postPhaseStart);
        postPhaseStart = nowNs();
      }
      this.sweepProjectiles(dt, state, phOn ? ph : null);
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
    this._disableSg02DynamicAuthority();
    this.integrate(dt, state);
    if (shouldMaintainDynamicSpatialHash(state)) {
      this._rebuildSpatialHash(state);
      this._settleSpatialHashGate(state, state.spatialHash);
      this._diag.spatialHashSyncs++;
    } else {
      this._noteSpatialHashGateSkip(state);
    }
    this._spatialHashNeedsRebuild = false;
    this.sweepShipStatics(dt, state);
    this.sweepProjectiles(dt, state);
    this.collectPickups(state);
    if (this._spatialHashNeedsRebuild) {
      this._rebuildSpatialHash(state);
      this._settleSpatialHashGate(state, state.spatialHash);
    }
    this.collide(dt, state);
    this._syncOptionalBackend(dt, state);
    this.updateDockRange(state);
    this._countCollisionPairWork(state);
    this._diag.tickMs = Math.max(0, perfNow() - t0);
    this._publishRuntime(state);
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

  _rebuildSpatialHash(state, knownLayers = null) {
    const hash = state.spatialHash;
    if (!hash) return;
    // Tier-1 causal count: the broad-phase membership walk visits each listed collider once.
    const tier1 = state.perfRuntime && state.perfRuntime.tier1;
    const countVisits = tier1 && tier1.isEnabled() ? tier1 : null;
    const layers = knownLayers || spatialHashLayersFromState(state);
    if (layers && typeof hash.rebuildLayers === 'function') {
      if (countVisits) {
        countVisits.countEntityVisits(
          layers.statics.length + layers.dynamics.length,
          'spatial-rebuild-layers',
        );
      }
      hash.rebuildLayers(layers.statics, layers.dynamics, layers.staticVersion, layers.dynamicsVersion);
      return;
    }
    if (countVisits) countVisits.countEntityVisits(state.entityList.length, 'spatial-rebuild');
    hash.rebuild(state.entityList);
  },

  _syncDynamicSpatialHash(state) {
    const hash = state.spatialHash;
    if (!hash) return;
    const verdict = checkDynamicSpatialHashGate(state);
    if (verdict.rebuild) {
      this._rebuildSpatialHash(state, verdict.layers);
      this._settleSpatialHashGate(state, hash, verdict.layers, verdict.mix);
      this._diag.spatialHashSyncs++;
      return;
    }
    this._noteSpatialHashGateSkip(state);
  },

  _noteSpatialHashGateSkip(state) {
    const hash = state && state.spatialHash;
    this._diag.spatialHashSkips++;
    if (hash && typeof hash.noteGateSkip === 'function') hash.noteGateSkip();
  },

  // Record the exact coverage the committed sync saw so the gate can prove a later tick's
  // dynamics list is identical without walking buckets or member records.
  _settleSpatialHashGate(state, hash, knownLayers = null, knownMix = null) {
    const gate = spatialHashGateFor(state);
    const layers = knownLayers || spatialHashLayersFromState(state);
    gate.lastSyncTick = state && Number.isInteger(state.tick) ? state.tick : 0;
    gate.staticVersion = layers && Number.isFinite(layers.staticVersion) ? layers.staticVersion : 0;
    const indexVersion = entityIndexGateVersion(state);
    if (indexVersion != null) gate.indexVersion = indexVersion;
    gate.members = hash && hash._dynamicMembers ? hash._dynamicMembers.size : 0;
    gate.mix = knownMix !== null
      ? knownMix
      : (layers && Array.isArray(layers.dynamics)
        ? dynamicMembershipMix(hash && hash.cell, layers.dynamics)
        : 0);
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
        this._sg02SnapshotProvider = () => (this._sg02 ? this._withCoreFlightRows(this._sg02.quantizedSnapshot({ liveOnly: true })) : []);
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
      && usesSg02DynamicAuthority(state)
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

  readOrchardFramePose(entity) {
    const state = this.state, owner = this._sg02, world = owner?.world;
    const life = entity?.occupantGeneration, entities = state?.entities;
    const current = () => this.state === state && this._sg02 === owner && owner?.world === world
      && isCurrentOrchardPoseReader(state, this) && state.entities === entities && entities?.get(entity?.id) === entity
      && entity?.occupantGeneration === life && !this._nativeRestorePending && !this._nativeRestoreDeferred
      && !owner?._pendingNativeRebuilds?.size && owner?.orchardAuthorityAvailable() && this._diag.sg02Ready === true && usesSg02DynamicAuthority(state);
    try {
      if (!owner || !entity || !current()) return null;
      const pose = owner.readOrchardFramePose(entity);
      return current() ? pose : null;
    } catch (_) { return null; }
  },

  readOrchardPodReady(entity) {
    const state = this.state, owner = this._sg02, world = owner?.world;
    const life = entity?.occupantGeneration, entities = state?.entities;
    const current = () => this.state === state && this._sg02 === owner && owner?.world === world
      && isCurrentOrchardPoseReader(state, this) && state.entities === entities && entities?.get(entity?.id) === entity
      && entity?.occupantGeneration === life && !this._nativeRestorePending && !this._nativeRestoreDeferred
      && !owner?._pendingNativeRebuilds?.size && owner?.orchardAuthorityAvailable() && this._diag.sg02Ready === true && usesSg02DynamicAuthority(state);
    try {
      if (!owner || !entity || !current()) return null;
      const pose = owner.readOrchardPodReady(entity,state);
      return current() ? pose : null;
    } catch (_) { return null; }
  },

  /**
   * Save-envelope physics payload. Entity scalars round-trip position and velocity, but a
   * rebuilt Rapier world loses contact-manifold warm starts, so its first post-load step can
   * differ by an f32 ulp that then grows downstream. The owner's world snapshot preserves the
   * solver's private state bit-for-bit; serialize() returns null whenever SG-02 is not the
   * live authority so non-rapier saves stay untouched.
   */
  serialize({ canonicalize = true } = {}) {
    if(this._nativeRestorePending || this._nativeRestoreDeferred)return null;
    const owner = this._sg02;
    if (!owner || typeof owner.exportWorldSnapshot !== 'function') return null;
    // B0: the chaos-control body is not the owner's; it must not ride the snapshot bytes (adoption
    // would refuse it). The next sync re-adds it on whatever world is then live, the same point a
    // loaded continuation adds it, so save-and-continue still matches save-and-reload.
    if (physicsChaosControlEnabled()) removePhysicsChaosControlBody(owner);
    try {
      const payload = owner.exportWorldSnapshot();
      // A restored Rapier world is canonical w.r.t. its snapshot bytes, but the organic
      // world it replaces is not itself serializable (broad-phase workspace state,
      // dimforge/rapier#910). Re-adopting our own export keeps the post-save continuation
      // bit-identical to the post-load continuation instead of letting the two worlds'
      // internal layouts drift.
      if (canonicalize && payload && typeof owner.canonicalizeWorldSnapshot === 'function') {
        try { owner.canonicalizeWorldSnapshot(payload); }
        catch (err) { console.error('[physics] SG-02 post-save canonicalization failed', err); }
      }
      const anchoredRecoil = collectAnchoredRecoil(this.state);
      if (payload) {
        // Recoil rides beside the solver snapshot in the same physics row: it is entity-side
        // state (entity.physicsBody.anchorRecoil), not native state the snapshot can carry.
        if (anchoredRecoil.length) payload.anchoredRecoil = anchoredRecoil;
        // B3: the exact attitude of every body flying in the core rides beside it the same way
        // (Rapier's snapshot keeps its own bodies' quaternions; entity.rot alone is one rounding off).
        const attitude = this._coreFlight ? this._coreFlightAttitudes() : null;
        if (attitude) payload.coreFlightAttitude = attitude;
        return payload;
      }
      return anchoredRecoil.length ? { anchoredRecoil } : null;
    } catch (err) {
      console.error('[physics] SG-02 world snapshot export failed', err);
      return null;
    }
  },

  deserialize(payload, options = {}) {
    this._nativeRestoreLease = null;
    this._pendingSg02Snapshot = payload && typeof payload === 'object' ? payload : null;
    this._pendingAnchoredRecoil = sanitizeAnchoredRecoil(payload?.anchoredRecoil);
    this._nativeRestorePending = true;
    this._nativeRestoreDeferred = options.deferNative === true;
    this._nativeRestoreContext = null;
    if(this._nativeRestoreDeferred)ORCHARD_COLD_RESTORE_BOUNDARIES.set(this,{state:this.state,payload:this._pendingSg02Snapshot});else ORCHARD_COLD_RESTORE_BOUNDARIES.delete(this);
  },

  // Called by the existing save owner after its event drain and semantic reference resume,
  // before autosave capture or visual admission. No clock/polling or second restore loop.
  completeRestore(options = {}) {
    if (this._nativeRestoreLease) return;
    const boundary=ORCHARD_COLD_RESTORE_BOUNDARIES.get(this);ORCHARD_COLD_RESTORE_BOUNDARIES.delete(this);
    const cold=!!boundary && boundary.state===this.state && boundary.payload===this._pendingSg02Snapshot && this._nativeRestorePending && this._nativeRestoreDeferred;
    this._nativeRestoreDeferred = false;
    this._nativeRestoreContext = cold?options:null;
    this._nativeRestorePending = true;
    if (this._sg02) this._finishNativeRestore();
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
    const boundary=ORCHARD_COLD_RESTORE_BOUNDARIES.get(this);ORCHARD_COLD_RESTORE_BOUNDARIES.delete(this);
    const cold=!!boundary && boundary.state===this.state && boundary.payload===this._pendingSg02Snapshot && this._nativeRestorePending && this._nativeRestoreDeferred;
    this._nativeRestoreDeferred = false;
    this._nativeRestoreContext = cold?options:null;
    this._nativeRestorePending = true;
    if (!this._sg02) return false;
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

  *_finishNativeRestoreSteps(lease) {
    const live = () => this._sg02 && this._nativeRestorePending && !this._nativeRestoreDeferred;
    if (!live()) return false;
    const state = this.state;
    const payload = this._pendingSg02Snapshot;
    const contactEpisodeTick = state.tick;
    const restoreContext=this._nativeRestoreContext,context=restoreContext || {},owner=this._sg02,epoch=this._sg02Token;
    const contactEpisodeIdRemap = context.entityIdRemap || state.sessionEntityIdRemap;
    const retainedCells=[['state',state],['_sg02',owner],['_sg02Token',epoch],['_nativeRestoreContext',restoreContext],['_pendingSg02Snapshot',payload],['_nativeRestorePending',true],['_nativeRestoreDeferred',false]];
    const current=()=>this._nativeRestoreLease===lease && retainedCells.every(([key,value])=>{const d=Object.getOwnPropertyDescriptor(this,key);return d && 'value' in d && d.value===value;});
    if(restoreContext!==null && !orchardRestoreContextCurrent(restoreContext)){this._diag.rapierReady=false;this._diag.sg02Ready=false;return false;}
    resetActivityRuntimeForRestore(state);
    yield 'native-restore-activity-reset';
    if (!live() || !current()) return 'superseded';
    reconcileMachineryBeforePhysics(state);
    yield 'native-restore-machinery-reconciled';
    if (!live() || !current()) return 'superseded';
    reconcileLatchBeforePhysics(state);
    yield 'native-restore-latch-reconciled';
    if (!live() || !current()) return 'superseded';
    const activity = ensureActivityClassified(state);
    let entities = activity ? [...activity.physicsStatics, ...activity.physicsDynamics] : state.entityList;
    // B3: free bodies missing from the saved world flew in the core; they fly there again.
    if (physicsCoreEnabled()) entities = this._coreFlightSplitRestore(entities, payload, context, state);
    if(!current())return 'superseded';
    // Match the synchronous restore: recoil selects the body type and saved pose
    // before native adoption or fallback rebuild claims the regenerated entities.
    applyAnchoredRecoil(this._pendingAnchoredRecoil, entities, state);
    this._pendingAnchoredRecoil = null;
    if(!current())return 'superseded';
    const needsOrchardInputs=restoreContext!==null && orchardRestoreInputsRequired(state,entities);
    const orchardRestoreInputs=needsOrchardInputs?captureOrchardRestoreInputs(context,state,entities,this,ORCHARD_RESTORE_CAPABILITIES.get(this)):null;
    if(needsOrchardInputs && (!orchardRestoreInputs || !orchardRestoreInputsCurrent(orchardRestoreInputs))){this._diag.rapierReady=false;this._diag.sg02Ready=false;return false;}
    let adopted = false;
    let reason = !payload ? 'legacy_missing' : payload.schema !== SG02_WORLD_SNAPSHOT_SCHEMA_VERSION && payload.schema !== 4 ? 'legacy_native_schema' : 'identity_or_contract_changed';
    if (context.pendingBodyRefs?.length) reason = 'unresolved_semantic_bodies';
    else if (payload && (payload.frameOrigin?.x !== worldFrameOrigin(state).x
      || payload.frameOrigin?.z !== worldFrameOrigin(state).z)) reason = 'frame_origin_changed';
    else if (payload) {
      adopted = this._sg02.adoptWorldSnapshot(payload, entities, {
        orchardRestoreInputs,
        orchardColdRestore:this._nativeRestoreContext!==null,
        orchardFiniteState:this._nativeRestoreContext!==null?state:undefined,
        entityIdRemap: context.entityIdRemap || state.sessionEntityIdRemap,
        attachments: state.combat?.attachments?.byId || {},
        resolveAttachmentContract: this.helpers?.describeCombatPhysicsAttachment,
      });
    }
    yield 'native-restore-adopted';
    if (!live() || !current()) return 'superseded';
    if(!adopted && orchardRestoreInputs && !orchardRestoreInputsCurrent(orchardRestoreInputs)){this._diag.rapierReady=false;this._diag.sg02Ready=false;return false;}
    if (!adopted) {
      for (const step of owner.rebuildWorldFromEntitiesSteps(entities, {
        frameOrigin: worldFrameOrigin(state), frameOriginSeq: worldFrameOriginSeq(state),
        contactEpisodeSnapshot: payload, contactEpisodeTick,
        contactEpisodeCurrent: () => current() && state.tick === contactEpisodeTick
          && (context.entityIdRemap || state.sessionEntityIdRemap) === contactEpisodeIdRemap,
        entityIdRemap: contactEpisodeIdRemap,
        orchardRestoreInputs,
        orchardColdRestore:this._nativeRestoreContext!==null,
        orchardFiniteState:this._nativeRestoreContext!==null?state:undefined,
      })) {
        yield step;
        // Closing the staged iterator disposes its scratch world before it can commit.
        if (!current()) return 'superseded';
      }
    }
    if(!current())return 'superseded';
    this._pendingSg02Snapshot = null;
    this._nativeRestorePending = false;
    this._nativeRestoreContext = null;
    if (this._coreFlight) this._coreFlightAdoptRestored();
    // The committed world sits exactly at the saved boundary, so it can answer pose and
    // motion reads before the first ordinary step. Continue promises that boundary to the
    // first presented frame; every refusal above still leaves both flags fail-closed.
    this._diag.rapierReady = true;
    this._diag.sg02Ready = true;
    if (!state.physicsRuntime) state.physicsRuntime = {};
    state.physicsRuntime.nativeRestore = { mode: adopted ? 'native' : 'scalar', exact: adopted, reason: adopted ? null : reason };
    return adopted;
  },

  _finishNativeRestore() {
    if (!this._sg02 || !this._nativeRestorePending || this._nativeRestoreDeferred || this._nativeRestoreLease) return false;
    const state = this.state;
    const payload = this._pendingSg02Snapshot;
    const contactEpisodeTick = state.tick;
    const restoreContext=this._nativeRestoreContext,context=restoreContext || {},owner=this._sg02,epoch=this._sg02Token;
    const contactEpisodeIdRemap = context.entityIdRemap || state.sessionEntityIdRemap;
    const retainedCells=[['state',state],['_sg02',owner],['_sg02Token',epoch],['_nativeRestoreContext',restoreContext],['_pendingSg02Snapshot',payload],['_nativeRestorePending',true],['_nativeRestoreDeferred',false]];
    const current=()=>retainedCells.every(([key,value])=>{const d=Object.getOwnPropertyDescriptor(this,key);return d && 'value' in d && d.value===value;});
    if(restoreContext!==null && !orchardRestoreContextCurrent(restoreContext)){this._diag.rapierReady=false;this._diag.sg02Ready=false;return false;}
    resetActivityRuntimeForRestore(state);
    reconcileMachineryBeforePhysics(state);
    reconcileLatchBeforePhysics(state);
    const activity = ensureActivityClassified(state);
    let entities = activity ? [...activity.physicsStatics, ...activity.physicsDynamics] : state.entityList;
    // B3: free bodies missing from the saved world flew in the core; they fly there again.
    if (physicsCoreEnabled()) entities = this._coreFlightSplitRestore(entities, payload, context, state);
    if(!current())return false;
    // Recoil must be on the body spec before adoption claims handles or a rebuild picks
    // the kinematic body type; its rest pose is the regenerated spawn, not the saved pose.
    applyAnchoredRecoil(this._pendingAnchoredRecoil, entities, state);
    this._pendingAnchoredRecoil = null;
    if(!current())return false;
    const needsOrchardInputs=restoreContext!==null && orchardRestoreInputsRequired(state,entities);
    const orchardRestoreInputs=needsOrchardInputs?captureOrchardRestoreInputs(context,state,entities,this,ORCHARD_RESTORE_CAPABILITIES.get(this)):null;
    if(needsOrchardInputs && (!orchardRestoreInputs || !orchardRestoreInputsCurrent(orchardRestoreInputs))){this._diag.rapierReady=false;this._diag.sg02Ready=false;return false;}
    let adopted = false;
    let reason = !payload ? 'legacy_missing' : payload.schema !== SG02_WORLD_SNAPSHOT_SCHEMA_VERSION && payload.schema !== 4 ? 'legacy_native_schema' : 'identity_or_contract_changed';
    if (context.pendingBodyRefs?.length) reason = 'unresolved_semantic_bodies';
    else if (payload && (payload.frameOrigin?.x !== worldFrameOrigin(state).x
      || payload.frameOrigin?.z !== worldFrameOrigin(state).z)) reason = 'frame_origin_changed';
    else if (payload) {
      adopted = this._sg02.adoptWorldSnapshot(payload, entities, {
        orchardRestoreInputs,
        orchardColdRestore:this._nativeRestoreContext!==null,
        orchardFiniteState:this._nativeRestoreContext!==null?state:undefined,
        entityIdRemap: context.entityIdRemap || state.sessionEntityIdRemap,
        attachments: state.combat?.attachments?.byId || {},
        resolveAttachmentContract: this.helpers?.describeCombatPhysicsAttachment,
      });
    }
    if(!current())return false;
    if(!adopted && orchardRestoreInputs && !orchardRestoreInputsCurrent(orchardRestoreInputs)){this._diag.rapierReady=false;this._diag.sg02Ready=false;return false;}
    if (!adopted) {
      this._sg02.rebuildWorldFromEntities(entities, {
        frameOrigin: worldFrameOrigin(state), frameOriginSeq: worldFrameOriginSeq(state),
        contactEpisodeSnapshot: payload, contactEpisodeTick,
        contactEpisodeCurrent: () => current() && state.tick === contactEpisodeTick
          && (context.entityIdRemap || state.sessionEntityIdRemap) === contactEpisodeIdRemap,
        entityIdRemap: contactEpisodeIdRemap,
        orchardRestoreInputs,
        orchardColdRestore:this._nativeRestoreContext!==null,
        orchardFiniteState:this._nativeRestoreContext!==null?state:undefined,
      });
    }
    if(!current())return false;
    this._pendingSg02Snapshot = null;
    this._nativeRestorePending = false;
    this._nativeRestoreContext = null;
    if (this._coreFlight) this._coreFlightAdoptRestored();
    // Same boundary promise as the stepped twin: a committed restore answers reads at the
    // saved pose. Refusals above keep the pair fail-closed.
    this._diag.rapierReady = true;
    this._diag.sg02Ready = true;
    if (!state.physicsRuntime) state.physicsRuntime = {};
    state.physicsRuntime.nativeRestore = { mode: adopted ? 'native' : 'scalar', exact: adopted, reason: adopted ? null : reason };
    return adopted;
  },

  async prepareBackend(state, options = {}) {
    // The lane's crowd core (bullet flight columns, and the transform table the next reset adopts).
    await preloadLaneTransforms();
    // B3 (SF_PHYS_CORE=1): the realm's free-flight core. Bit-equal to its JS twin either way.
    if (physicsCoreEnabled()) await preloadFreeFlightCore();
    const reset = options.reset === true;
    if (!usesSg02DynamicAuthority(state)) {
      if (reset) this._disableSg02DynamicAuthority();
      return true;
    }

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
        await new Promise((resolve) => { setTimeout(resolve, remainingMs + 1); });
        if (sg02TokenAtDefer !== this._sg02Token) {
          // A concurrent prepare minted while this one waited out the window —
          // the fresher call owns the race, but a `false` here is what the live
          // caller's waitForPhysics reads as backend-failure → the deterministic
          // backend bounce under overlapping Continue+reset clicks. Adopt the
          // winner's in-flight init on the same envelope instead.
          if (this._sg02Init) {
            let adoptTimer = null;
            const adopted = await Promise.race([
              Promise.resolve(this._sg02Init).then(() => true, () => true),
              new Promise((resolve) => { adoptTimer = setTimeout(() => resolve(false), sg02InitJoinMs()); }),
            ]);
            if (adoptTimer !== null) clearTimeout(adoptTimer);
            if (!adopted) return false;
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
        let settleTimer = null;
        await Promise.race([
          Promise.resolve(this._sg02Init).then(() => true, () => true),
          new Promise((resolve) => { settleTimer = setTimeout(() => resolve(false), sg02InitJoinMs()); }),
        ]);
        if (settleTimer !== null) clearTimeout(settleTimer);
      }
      this._disableSg02DynamicAuthority();
    }
    const initBeforePrepare = this._sg02Init;
    this._updateSg02DynamicAuthority(0, state);
    if (this._sg02Init) {
      let timer = null;
      const sg02TokenAtPrepare = this._sg02Token;
      const settled = await Promise.race([
        Promise.resolve(this._sg02Init).then(() => true, () => true),
        // Only a mint issued by this call owns a fresh bring-up envelope. Joining an
        // existing promise must honor the caller's remaining budget, just like reset/adopt.
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(false), this._sg02Init === initBeforePrepare
            ? sg02InitJoinMs() : SG02_INIT_PREPARE_TIMEOUT_MS);
        }),
      ]);
      if (timer !== null) clearTimeout(timer);
      // A retry/reset that landed during the wait owns the authority now: this stale
      // tail must not run an out-of-schedule step, drain the new owner's contact
      // receipts early, or stomp its runtime diagnostics.
      if (sg02TokenAtPrepare !== this._sg02Token) return false;
      if (!settled) {
        dedupWarn('physics:sg02-init-timeout', '[physics] SG-02 dynamic authority init did not settle within'
          + ` ${Math.round(initTimeoutMs)} ms; startup fails closed to a retryable state instead of`
          + ' holding the session frozen at loading. A late init still installs for the next attempt.');
        this._diag.sg02InitTimedOut = true;
        this._diag.tickMs = 0;
        this._publishRuntime(state);
        return false;
      }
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
    if (shouldUsePickupSpatialQuery(state, pickups, collectors)) {
      this._collectPickupsSpatial(state, pickups, collectors);
      return;
    }
    for (const pk of pickups) {
      if (!isLivePickup(pk)) continue;
      for (const col of collectors) {
        if (!pk.alive) break;
        this._diag.pickupPairChecks++;
        this._tryCollectPickup(pk, col);
      }
    }
  },

  _collectPickupsSpatial(state, pickups, collectors) {
    const out = this._scratch;
    const queryCollectors = collectors.length <= pickups.length;
    if (queryCollectors) {
      const maxPickupRadius = maxLivePickupRadius(pickups);
      for (const col of collectors) {
        if (!isPickupCollector(col)) continue;
        out.length = 0;
        state.spatialHash.queryRadius(col.pos.x, col.pos.z, (col.radius || 0) + maxPickupRadius, out);
        this._diag.pickupSpatialQueries++;
        for (const pk of out) {
          if (!isLivePickup(pk)) continue;
          this._diag.pickupPairChecks++;
          this._tryCollectPickup(pk, col);
        }
      }
      return;
    }

    const maxCollectorRadius = maxLiveCollectorRadius(collectors);
    for (const pk of pickups) {
      if (!isLivePickup(pk)) continue;
      out.length = 0;
      state.spatialHash.queryRadius(pk.pos.x, pk.pos.z, (pk.radius || 0) + maxCollectorRadius, out);
      this._diag.pickupSpatialQueries++;
      for (const col of out) {
        if (!pk.alive) break;
        if (!isPickupCollector(col)) continue;
        this._diag.pickupPairChecks++;
        this._tryCollectPickup(pk, col);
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

  _updateSg02DynamicAuthority(dt, state, nativeSyncOptions = null) {
    this._disableRapierBackend();
    this._diag.backend = 'rapier-dynamic';
    // A missing authority retries every tick the sim runs — the only gate is whether an
    // attempt is already pending. The runtime's wall-clock failure window refuses inside
    // loadRapierCompatRuntime itself: a refused mint is one rejected promise, never a
    // re-paid WASM bootstrap, so host timing never picks which tick an attempt lands on.
    if (!this._sg02Init && !this._sg02) {
      const token = ++this._sg02Token;
      const init = (this._sg02OwnerFactory || createSg02DynamicBodyOwner)({
        orchardRestoreCapability:ORCHARD_RESTORE_CAPABILITIES.get(this),
        mode: 'rapier-dynamic',
        captureContactImpacts: combatFlag('weaponImpulseConsequences'),
        publishTelemetry: shouldPublishSg02Telemetry(state),
        frameOrigin: worldFrameOrigin(state),
        frameOriginSeq: worldFrameOriginSeq(state),
      })
        .then((owner) => {
          const currentBackend = state.settings && state.settings.gameplay && state.settings.gameplay.physicsBackend;
          if (token !== this._sg02Token || currentBackend !== 'rapier-dynamic') {
            if (owner && typeof owner.dispose === 'function') owner.dispose();
            // A discarded init must release the slot: while _sg02 is null and _sg02Init
            // still holds this settled promise no update ever re-initializes the
            // authority, and every live flight tick silently freezes (D26).
            if (this._sg02Init === init) this._sg02Init = null;
            return null;
          }
          this._sg02 = owner;
          this._syncSg02FrameOrigin(state);
          if (this._nativeRestorePending && !this._nativeRestoreDeferred) this._finishNativeRestore();
          return owner;
        })
        .catch((err) => {
          if (token === this._sg02Token) {
            dedupWarn('physics:sg02-authority-failed', '[physics] SG-02 dynamic authority failed; craft motion is fail-closed', err);
            this._sg02 = null;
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
      this._diag.sg02Ready = false;
      this._diag.sg02Bodies = 0;
      this._diag.sg02DynamicBodies = 0;
      this._diag.sg02Attachments = 0;
      this._diag.sg02SyncMode = 'none';
      this._diag.sg02SyncFullEntities = 0;
      this._diag.sg02SyncStaticEntities = 0;
      this._diag.sg02SyncDynamicEntities = 0;
      this._noteSg02Unavailable(state);
      return;
    }

    if (this._nativeRestoreDeferred) return;
    if (this._nativeRestorePending) this._finishNativeRestore();
    if (this._nativeRestorePending) {this._diag.rapierReady=false;this._diag.sg02Ready=false;return;}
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
    if (typeof owner.setFloorLaw === 'function') owner.setFloorLaw(resolveArenaFloorLaw(state));
    this._queueSectorFenceImpulses(dt, state);
    // B0 chaos control: before the first sync of every world the owner installs (fresh, restored,
    // rebuilt or canonicalized), never otherwise. Default off.
    if (physicsChaosControlEnabled()) ensurePhysicsChaosControlBody(owner);
    if (this._syncSg02DynamicAuthorityEntities(state, nativeSyncOptions) === false) {
      this._diag.rapierReady = false;
      this._diag.sg02Ready = false;
      this._diag.sg02NativeSyncRefused = true;
      return;
    }
    this._diag.sg02NativeSyncRefused = false;
    // B3: settle hand-overs against the records the sync just left, before anything between the
    // sync and the step (attachment reconcile) can ask the owner for one of these bodies.
    if (this._coreFlight) this._coreFlightAfterSync(owner);
    this._despawnExhaustedSg02NativeBodies(state);
    if (phPreOn) { phPre.record('physics.sync', nowNs() - phPreT); phPreT = nowNs(); }
    this._reconcileCombatPhysicsBeforeStep();
    if (phPreOn) { phPre.record('physics.attachReconcile', nowNs() - phPreT); phPreT = nowNs(); }
    if (this._sg02 !== owner || owner.world !== world || this._sg02Token !== epoch || this.state !== state
      || state.tick !== tick || this._nativeRestorePending || this._nativeRestoreDeferred) return;
    const previousTail = owner.completedOrchardTail();
    const nativeTickBefore = owner.tick;
    const sdiag = owner.step(dt, tick, SG02_STEP_SUMMARY_OPTIONS);
    if (owner.tick !== nativeTickBefore) {
      this._integrateProjectiles(state, owner, owner.tick - nativeTickBefore);
      if (this._coreFlight) this._flyCoreBodies(owner, owner.tick - nativeTickBefore);
    }
    if (phPreOn) { phPre.record('physics.worldStep', nowNs() - phPreT); phPreT = nowNs(); }
    const tail = owner.completedOrchardTail();
    if (this._sg02 !== owner || owner.world !== world || this._sg02Token !== epoch || this.state !== state
      || state.tick !== tick || this._nativeRestorePending || this._nativeRestoreDeferred) return;
    const impactProfile = phPreOn ? { busNs: 0, fresh: 0, carried: 0, emitted: 0, listeners: null } : null;
    const sg02ImpactCount = owner.publishCompletedOrchardContacts(tail,()=>this._emitSg02ContactImpacts(state, impactProfile));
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
    this._diag.sg02Attachments = sdiag.attachments || 0;
    this._diag.sg02SyncMode = sdiag.syncMode || 'none';
    this._diag.sg02SyncFullEntities = sdiag.syncFullEntities || 0;
    this._diag.sg02SyncStaticEntities = sdiag.syncStaticEntities || 0;
    this._diag.sg02SyncDynamicEntities = sdiag.syncDynamicEntities || 0;
    if (tail && tail !== previousTail && sg02ImpactCount != null) return tail;
  },

  _emitSg02ContactImpacts(state, impactProfile = null) {
    if (!this._sg02 || typeof this._sg02.drainContactImpacts !== 'function') return 0;
    const drained = this._sg02.drainContactImpacts();
    const fresh = Array.isArray(drained) ? drained : [];
    const carried = this._sg02ImpactCarry;
    if (impactProfile) {
      impactProfile.fresh = fresh.length;
      impactProfile.carried = carried.length;
    }
    if (!fresh.length && !carried.length) return 0;
    // Bus fan-out is the cost of an impact burst (a rock pile collapsing, a horde shoved into a
    // wall): every receipt runs every physics:impact listener. Carry excess ambient receipts in
    // order with their contact tick. Direct player contacts and the consequences of the player's
    // own throws, kicks, and shots must publish on the contact tick.
    const cap = SG02_IMPACT_FANOUT_CAP;
    const next = this._sg02ImpactCarryNext;
    next.length = 0;
    let delivered = 0;
    let emitted = 0;
    // A pile pressed onto furniture by a well reports the same pairs every step at almost no
    // closing speed (round-6 Swarm fight: 80 % of receipts repeated the previous step's pair and
    // 47 % closed under 1 WU/s), and every receipt runs every physics:impact listener. A fresh
    // non-player receipt for a resting pair that already reported inside the consequence cooldown
    // is folded away: collision consequences refuse the same pair inside that cooldown anyway, a
    // real hit (closing fast) always goes, and the pair reports again once the window lapses, so
    // crusher pressure keeps its cadence.
    const coalesce = simCoreFlag('impactCoalesce');
    let folded = 0;
    const playerId = state && state.playerId;
    const consequences = playerId == null ? null : this.registry?.get?.('collisionConsequences');
    const endpoints = this._sg02FreshImpactEndpoints;
    if (endpoints && typeof this.bus?.emitPresentationOnly === 'function') {
      // Pin the original bodies before callbacks run. A later receipt remains a trusted
      // observation only if both captured generations matched at the start of publication.
      for (let i = carried.length ? 0 : 1; i < fresh.length; i++) {
        const receipt = fresh[i];
        if (!Number.isSafeInteger(receipt.aGeneration) || !Number.isSafeInteger(receipt.bGeneration)) continue;
        const a = impactBodyForReceipt(state, receipt.aId);
        const b = impactBodyForReceipt(state, receipt.bId);
        if (a?.occupantGeneration !== receipt.aGeneration || a.alive === false
          || b?.occupantGeneration !== receipt.bGeneration || b.alive === false) continue;
        endpoints[i * 2] = a;
        endpoints[i * 2 + 1] = b;
      }
    }
    try {
      for (let pass = 0; pass < 2; pass++) {
        const list = pass === 0 ? carried : fresh;
        for (let i = 0; i < list.length; i++) {
          const receipt = list[i];
          const touchesPlayer = playerId != null && (receipt.aId === playerId || receipt.bId === playerId);
          if (pass === 1 && coalesce && !touchesPlayer && this._restingPairRepeat(receipt, state.tick)) {
            folded++;
            continue;
          }
          const capturedA = pass === 1 ? endpoints?.[i * 2] : null;
          const capturedB = pass === 1 ? endpoints?.[i * 2 + 1] : null;
          if (!touchesPlayer && delivered >= cap && next.length < SG02_IMPACT_CARRY_MAX) {
            // Consult the same provenance selector as damage only when a fresh contact would
            // otherwise wait. A later hit must never reprioritize an older carried receipt.
            if (pass === 1 && this._emitOneSg02Impact(state, receipt, consequences, true, impactProfile, capturedA, capturedB)) {
              emitted++;
              continue;
            }
            if (pass === 1) receipt.carriedFromTick = state.tick;
            next.push(receipt);
            continue;
          }
          if (!touchesPlayer) delivered++;
          const needsCause = pass === 1 && !touchesPlayer;
          if (this._emitOneSg02Impact(state, receipt, needsCause ? consequences : null, false, impactProfile, capturedA, capturedB)) emitted++;
        }
      }
    } finally {
      // Release the old body references while keeping the scratch capacity for the next batch.
      endpoints?.fill(null, 0, fresh.length * 2);
    }
    // Swap the carry buffers: what waited this tick and still waits becomes the new carry.
    this._sg02ImpactCarry = next;
    this._sg02ImpactCarryNext = carried;
    carried.length = 0;
    const diag = this._diag;
    if (diag) {
      // How big bursts really are, and how much waits: read by the no-freeze probe.
      if (!(diag.impactReceiptsMaxPerTick >= fresh.length)) diag.impactReceiptsMaxPerTick = fresh.length;
      if (!(diag.impactCarryMax >= next.length)) diag.impactCarryMax = next.length;
      diag.impactCarriedTotal = (diag.impactCarriedTotal || 0) + next.length;
      diag.impactFoldedTotal = (diag.impactFoldedTotal || 0) + folded;
    }
    if (impactProfile) impactProfile.emitted = emitted;
    return emitted;
  },

  // True when this fresh receipt repeats a resting pair that already reported within the window,
  // so it is folded away. Otherwise the pair's report tick is stamped (the receipt goes now or
  // waits in the carry) and false is returned.
  _restingPairRepeat(receipt, tick) {
    const last = this._sg02PairLastEmit;
    const key = impactPairKeyFor(String(receipt.aId), String(receipt.bId));
    const closing = receipt.preSolveClosingSpeed;
    const prev = last.get(key);
    if (prev !== undefined && Number.isFinite(closing) && closing < SG02_RESTING_CLOSING_WU_S
      && tick - prev >= 0 && tick - prev < SG02_RESTING_PAIR_TICKS) return true;
    last.set(key, tick);
    // Every later insertion on this tick is fresh. A dense burst needs just one expiry scan.
    if (last.size > 2048 && this._sg02PairExpiryTick !== tick) {
      this._sg02PairExpiryTick = tick;
      for (const [k, t] of last) if (!(tick - t < SG02_RESTING_PAIR_TICKS)) last.delete(k);
    }
    return false;
  },

  _emitOneSg02Impact(state, receipt, consequences, playerCauseOnly = false, impactProfile = null,
    capturedA = null, capturedB = null) {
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
      if (playerCauseOnly && !playerCaused) return false;
      const options = this._sg02ImpactOptionsScratch;
      const material = pairMaterialInto(this._pairMaterialScratch, a, b);
      // Every option field is rewritten per receipt; receipt fields absent on non-player
      // receipts come through as undefined, matching the old literal's Number.isFinite checks.
      options.backend = 'rapier-dynamic';
      options.presentationOnly = presentationOnly;
      options.impactProfile = impactProfile;
      options.aGeneration = receipt.aGeneration;
      options.bGeneration = receipt.bGeneration;
      // Owner tick is lifetime-local and restarts whenever SG-02 is rebuilt. Consequence
      // provenance/status expiry belongs to the canonical simulation tick.
      options.tick = Number.isFinite(receipt.carriedFromTick) ? receipt.carriedFromTick : state.tick;
      options.normal = receipt.normal;
      options.causalActorId = receipt.causalActorId;
      options.playerCaused = playerCaused;
      options.preSolveClosingSpeed = receipt.preSolveClosingSpeed;
      options.appliedPlayerDeltaV = receipt.appliedPlayerDeltaV;
      // PQ-137.11: what the solver tried to do to the player's nose and course, beside what the
      // structural-give rule let through. Per-tick angles — every receipt of a tick carries the
      // whole tick's value, so a reader sums per unique tick, never across receipts.
      options.solverPlayerHeadingRad = receipt.solverPlayerHeadingRad;
      options.solverPlayerYawRateKick = receipt.solverPlayerYawRateKick;
      options.solverPlayerCourseRad = receipt.solverPlayerCourseRad;
      options.appliedPlayerHeadingRad = receipt.appliedPlayerHeadingRad;
      options.appliedPlayerCourseRad = receipt.appliedPlayerCourseRad;
      const dp = emitPhysicsImpact(this.bus, state, a, b, receipt.impulse, material, receipt.pos, options);
      return dp > 0;
    }
  },

  // A same-sector relocation (a Swarm arena seat, a race reset, a venue return) is a teleport, so
  // the pilot's native body moves with it now. Leaving it to the owner's next entity sync was a
  // race: a Swarm pilot is spawned at the origin, its body is built there by the reset prepare,
  // and only then does the arena seat it at the Foundry. When the first flight steps stepped that
  // body before syncing the seat, the solver's pose was written back over the entity and the
  // first run of a session opened 2.9 km from the fight in empty space.
  _seatRelocatedPlayerBody() {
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
    // Receipts carried from before the load name bodies of the old world.
    this._sg02ImpactCarry.length = 0;
    if (this._sg02PairLastEmit) this._sg02PairLastEmit.clear();
    this._sg02PairExpiryTick = null;
    if (!usesSg02DynamicAuthority(state)) {
      this._disableSg02DynamicAuthority();
    } else if (!this._nativeRestoreDeferred) {
      this.completeRestore({ entityIdRemap: state.sessionEntityIdRemap });
    }
    // Entity restore rebuilds station/gate objects while UI docking alerts were cleared by the
    // previous dock. Reset edge caches so the first post-load physics step re-emits range=true
    // even when the rematerialized structural entity keeps the same stable station/gate id.
    this._dockStationId = null;
    this._gateEntityId = null;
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
    if (this._sg02 && typeof this._sg02.syncFromEntityLayers === 'function' && activity) {
      // Solid dressing rows ride the static layer without entityList membership
      // (solidDressing.js); the folded version reconciles on either membership change.
      const layer = dressingStaticLayerFor(
        state,
        activity.physicsStatics,
        activity.physicsStaticVersion || 0,
      );
      // B3 (SF_PHYS_CORE=1): bodies flying in the crowd core leave the owner's roster.
      const dynamics = physicsCoreEnabled()
        ? this._coreFlightRoster(state, this._sg02, activity.physicsDynamics, layer.statics, options === SG02_LIVE_SYNC_OPTIONS)
        : activity.physicsDynamics;
      return this._sg02.syncFromEntityLayers(layer.statics, dynamics, layer.staticVersion, null, options);
    }
    // The flat fallback hands every body to the owner: nothing may keep flying in the core.
    if (this._coreFlight) this._coreFlight.set.clear();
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
    this._clearSg02Stall(true);
  },

  _clearSg02Stall(includingLatch) {
    this._sg02StallSince = -1;
    this._sg02StallSeenAt = 0;
    this._sg02StallTicks = 0;
    if (includingLatch) {
      this._sg02StallNotified = false;
      this._sg02StallNotifiedAt = 0;
      this._sg02StallRejected = false;
    }
  },

  _disableSg02DynamicAuthority() {
    this._nativeRestoreLease = null;
    if (this._sg02ImpactCarry) this._sg02ImpactCarry.length = 0;
    if (this._sg02PairLastEmit) this._sg02PairLastEmit.clear();
    this._sg02PairExpiryTick = null;
    if (this._sg02 || this._sg02Init) this._sg02Token++;
    this._sg02DiagnosticsOwner = null;
    // A teardown (load boundary, backend change) ends the episode being timed; a fresh one starts.
    this._clearSg02Stall(true);
    if (this._sg02 && typeof this._sg02.dispose === 'function') this._sg02.dispose();
    if (this._coreFlight) this._coreFlight.set.clear();
    this._sg02 = null;
    this._sg02Init = null;
    this._sg02InitArmedAt = 0;
    this._diag.sg02Ready = false;
    this._diag.sg02Bodies = 0;
    this._diag.sg02DynamicBodies = 0;
    this._diag.sg02Attachments = 0;
    this._diag.sg02SyncMode = 'none';
    this._diag.sg02SyncFullEntities = 0;
    this._diag.sg02SyncStaticEntities = 0;
    this._diag.sg02SyncDynamicEntities = 0;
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
    const ctx = _projectileFlightCtx;
    ctx.steps = steps; ctx.substeps = substeps;
    ctx.h = Math.fround(Math.fround(owner.fixedDt) / substeps);
    ctx.ox = origin ? origin.x : 0; ctx.oz = origin ? origin.z : 0;
    flyProjectiles((state.entityIndex && state.entityIndex.projectiles) || state.entityList, ctx);
  },

  // ---- B3 (SF_PHYS_CORE=1): free bodies fly in the crowd core; Rapier holds what can touch ----
  // An asteroid, wreck, payload, debris or pickup body with no line, latch, hold or binding flies
  // in the core (crowdCore/coreFreeFlight.js) while the near test finds no other solid within
  // r_a + r_b + 3.5 + relative speed x 8 ticks; it goes back to Rapier the tick that stops being
  // true. A Rapier body is offered to the core only on its own tick ((tick + id) % 32 == 0) and only
  // beyond twice that range. The core takes a body only once the owner has dropped its record and
  // keeps flying a returning body until the owner has minted it, so nothing freezes or moves
  // twice. Membership is the SG-02 snapshot's complement (no saved field), and every row is
  // rebuilt from entity fields, so a loaded game flies exactly like the one that never stopped.
  // Every reach into the owner's internals goes through the coreOwner* adapter below the port.

  /** The dynamic roster the owner should hold this pass (in roster order). */
  _coreFlightRoster(state, owner, dynamics, statics, live) {
    const cf = this._coreFlight || (this._coreFlight = createCoreFlightState());
    const set = cf.set;
    cf.takes.length = 0;
    cf.returns.length = 0;
    if (!owner) return dynamics;
    const out = cf.roster;
    out.length = 0;
    const n0 = dynamics.length;
    const seen = cf.seenRows(set.count);
    if (!live) {
      // Prepare passes (dt 0, no step) hold membership: rows stay out of the roster and nothing is
      // decided or consumed; the live pass that follows decides as the straight run does.
      for (let i = 0; i < n0; i++) {
        const e = dynamics[i];
        const row = e ? set.rowOf(e.id) : -1;
        if (row >= 0 && set.entityAt(row) === e && e.alive !== false) { seen[row] = 1; continue; }
        out.push(e);
      }
      cf.dropUnseen();
      return out;
    }
    const ownerTick = owner.tick;
    const tick = state.tick | 0;
    const floorLaw = coreOwnerFloorLaw(owner);
    const bound = coreOwnerBoundIds(owner, state, cf.bound);
    const near = cf.nearFor(n0 + (statics ? statics.length : 0));
    const nc = near.cols;
    const dec = cf.decisions(n0);
    const qOf = cf.queryIndex(n0);
    let n = 0;
    let nq = 0;
    for (let i = 0; i < n0; i++) {
      const e = dynamics[i];
      dec[i] = CORE_KEEP;
      if (!e || e.alive === false || e.physicsBody === false || e.type === 'projectile') continue;
      let spec = null;
      try { spec = resolvePhysicsBodySpec(e); } catch { spec = null; }
      if (!spec || !(spec.radius > 0) || !spec.dynamic) continue;
      const ghost = coreMaterialOf(spec).ghost === true;
      const row = set.rowOf(e.id);
      const inCore = row >= 0 && set.entityAt(row) === e;
      let mustReturn = false;
      if (inCore) {
        seen[row] = 1;
        coreFlightResync(set, row, e);
        mustReturn = this._coreFlightConsume(set, row, e);
      }
      let solid = -1;
      if (!ghost && e.collides !== false) {
        solid = n++;
        nc.cx[solid] = +e.pos.x || 0;
        nc.cz[solid] = +e.pos.z || 0;
        nc.hx[solid] = 0;
        nc.hz[solid] = 0;
        nc.rr[solid] = coreDynamicRadius(e, spec);
        nc.vx[solid] = inCore ? set.cols.vx[row] : (+e.vel.x || 0);
        nc.vz[solid] = inCore ? set.cols.vz[row] : (+e.vel.z || 0);
      }
      // A body Rapier may put to sleep stays there: the core never sleeps, so it would drift on.
      const kind = solid >= 0 && !floorLaw && !bound.has(e.id) && freeFlightKind(e, spec, ghost)
        && !mayRapierIslandSleep(e, spec);
      if (inCore) {
        if (!kind || mustReturn) { dec[i] = CORE_RETURN; continue; }
        const q = nq++;
        nc.qSolid[q] = solid;
        nc.qK[q] = 1;
        qOf[i] = q;
        dec[i] = CORE_STAY_IF_CLEAR;
      } else if (kind && ((tick + coreRecheckKey(e.id)) & (FREE_RECHECK_TICKS - 1)) === 0
        && coreOwnerRecordFree(owner, e, ownerTick)) {
        const q = nq++;
        nc.qSolid[q] = solid;
        nc.qK[q] = FREE_LEAVE_SCALE;
        qOf[i] = q;
        dec[i] = CORE_TAKE_IF_CLEAR;
      }
    }
    if (nq > 0 && statics) {
      for (let i = 0; i < statics.length; i++) {
        const s = statics[i];
        if (!s || s.alive === false || s.physicsBody === false || s.collides === false || !s.pos) continue;
        let spec = null;
        try { spec = resolvePhysicsBodySpec(s); } catch { spec = null; }
        if (!spec || !(spec.radius > 0) || spec.dynamic || coreMaterialOf(spec).ghost === true) continue;
        const b = coreStaticBounds(s, spec);
        const k = n++;
        nc.cx[k] = b.cx; nc.cz[k] = b.cz; nc.hx[k] = b.hx; nc.hz[k] = b.hz; nc.rr[k] = b.rr;
        nc.vx[k] = 0; nc.vz[k] = 0;
      }
    }
    if (nq > 0) near.run(n, nq, FREE_PREDICTION, FREE_LOOKAHEAD_TICKS * owner.fixedDt);
    const qOut = nc.qOut;
    for (let i = 0; i < n0; i++) {
      const e = dynamics[i];
      const d = dec[i];
      if (d === CORE_KEEP) { out.push(e); continue; }
      if (d === CORE_STAY_IF_CLEAR && qOut[qOf[i]] === 0) continue; // flies on in the core
      if (d === CORE_TAKE_IF_CLEAR) {
        if (qOut[qOf[i]] === 0) {
          const take = coreFlightTakeCommand(e, owner);
          if (take) { cf.takes.push(take); continue; }
        }
        out.push(e);
        continue;
      }
      // Back to Rapier: the body leaves with the motion it has now (resync and kicks included).
      const row = set.rowOf(e.id);
      e.vel.x = set.cols.vx[row];
      e.vel.z = set.cols.vz[row];
      e.angVel = -set.cols.wy[row] || 0;
      cf.returns.push(e);
      out.push(e);
    }
    cf.dropUnseen();
    return out;
  },

  /** Right after the owner's sync: the core takes bodies whose records left, drops bodies minted back. */
  _coreFlightAfterSync(owner) {
    const cf = this._coreFlight;
    const set = cf.set;
    for (const e of cf.returns) {
      const row = set.rowOf(e.id);
      if (row >= 0 && set.entityAt(row) === e && coreOwnerHolds(owner, e)) {
        coreOwnerResumeAttitude(owner, e, set.cols.qy[row], set.cols.qw[row], set.cols.wy[row]);
        set.remove(row);
        cf.returned++;
      }
    }
    for (const take of cf.takes) {
      const e = take.entity;
      if (e.alive === false || set.has(e.id)) continue;
      if (coreOwnerHolds(owner, e)) { coreFlightRefuseTake(owner, take); continue; }
      const spec = take.spec;
      const row = set.add(e, Math.fround(+e.vel.x || 0), Math.fround(+e.vel.z || 0), Math.fround(-(+e.angVel || 0)),
        spec, coreAngularDamping(spec));
      // Rapier's own quaternion, read before the record went: the core flies on from exactly it.
      if (take.q) set.setAttitude(row, take.q.y, take.q.w);
      coreFlightApplyTake(set, row, take);
      cf.taken++;
    }
    cf.takes.length = 0;
    cf.returns.length = 0;
  },

  /**
   * Census of core flight (bodies flying now, hand-overs so far). Kept off the diagnostics object:
   * that object rides the simulation state, and a counter there would move every state digest.
   */
  coreFlightCensus() {
    const cf = this._coreFlight;
    return cf ? { bodies: cf.set.count, taken: cf.taken, returned: cf.returned } : { bodies: 0, taken: 0, returned: 0 };
  },

  /** After the owner's step: fly every core body the same `steps` and publish it. */
  _flyCoreBodies(owner, steps) {
    const set = this._coreFlight.set;
    for (let r = set.count - 1; r >= 0; r--) if (set.entityAt(r).alive === false) set.remove(r);
    if (set.count === 0) return;
    const step = coreOwnerStepShape(owner, this._coreFlight);
    const origin = coreOwnerOrigin(owner);
    set.fly(steps, step.substeps, step.h, owner.fixedDt, origin ? origin.x : 0, origin ? origin.z : 0, freeFlightCore());
  },

  /**
   * The command membrane of a core body, read where the owner would read it. Yaw kicks and a
   * projectile continuation fly here; a control, a body response or a moving impulse (which the
   * owner stamps as a throw) goes back to Rapier with the command re-queued. True = must return.
   */
  _coreFlightConsume(set, row, e) {
    const command = consumePhysicsCommand(e);
    const cont = consumeProjectileContinuation(e);
    if (cont) {
      set.cols.vx[row] = Math.fround(finiteNumber(cont.velocity && cont.velocity.x));
      set.cols.vz[row] = Math.fround(finiteNumber(cont.velocity && cont.velocity.z));
    }
    if (!command) return false;
    if (!coreCommandFlies(command)) { requeuePhysicsCommand(e, command); return true; }
    for (const t of command.torqueImpulses) {
      const y = finiteNumber(t && t.y);
      if (y !== 0) set.yawKick(row, y);
    }
    return false;
  },

  /** Port: applyImpulse on a core body, as the owner applies it to a Rapier body. */
  _coreFlightImpulse(input) {
    const set = this._coreFlight.set;
    const row = set.rowOf(input.entityId);
    const e = set.entityAt(row);
    const owner = this._sg02;
    if (!owner || !e || e.alive === false) return false;
    // Core bodies are never the player, so the external-impulse budget is a plain copy.
    const jx = finiteNumber(input.impulse && input.impulse.x);
    const jz = finiteNumber(input.impulse && input.impulse.z);
    if (Math.hypot(jx, jz) === 0) return false;
    const point = input.point;
    if (!point) { set.impulse(row, jx, jz); return true; }
    const origin = coreOwnerOrigin(owner);
    const ox = origin ? origin.x : 0, oz = origin ? origin.z : 0;
    const tx = Math.fround((+e.pos.x || 0) - ox), tz = Math.fround((+e.pos.z || 0) - oz);
    const lx = finiteNumber(point.x) - ox, lz = finiteNumber(point.z) - oz;
    set.impulse(row, jx, jz);
    if (Number.isFinite(input.maxTorque)) {
      const maxTorque = Math.max(0, input.maxTorque);
      const torqueY = (lx - tx) * jz - (lz - tz) * jx;
      const clamped = Math.max(-maxTorque, Math.min(maxTorque, torqueY));
      if (clamped !== 0) set.yawKick(row, clamped);
    } else {
      // applyImpulseAtPoint's angular half: (r x j).y through the body's inverse inertia (f32).
      const fr = Math.fround;
      const rx = fr(fr(lx) - tx), rz = fr(fr(lz) - tz);
      const torque = fr(fr(rz * fr(jx)) - fr(rx * fr(jz)));
      if (torque !== 0) set.torqueImpulse(row, torque);
    }
    return true;
  },

  /** Port: the owner's yaw kick on a core body. */
  _coreFlightTorque(input) {
    const set = this._coreFlight.set;
    const row = set.rowOf(input.entityId);
    const e = set.entityAt(row);
    if (!this._sg02 || !e || e.alive === false) return false;
    const y = finiteNumber(input.impulse && input.impulse.y);
    if (y !== 0) set.yawKick(row, y);
    return true;
  },

  /** Hand a core body back to the owner now (its native record is wanted this instant). */
  _coreFlightHandBack(id) {
    const set = this._coreFlight.set;
    const row = set.rowOf(id);
    const e = set.entityAt(row);
    const owner = this._sg02;
    if (!owner || !e || e.alive === false) return false;
    let spec = null;
    try { spec = resolvePhysicsBodySpec(e); } catch { return false; }
    if (!spec || !spec.dynamic) return false;
    e.vel.x = set.cols.vx[row];
    e.vel.z = set.cols.vz[row];
    e.angVel = -set.cols.wy[row] || 0;
    coreOwnerMint(owner, e, spec);
    if (!coreOwnerHolds(owner, e)) return false;
    coreOwnerResumeAttitude(owner, e, set.cols.qy[row], set.cols.qw[row], set.cols.wy[row]);
    set.remove(row);
    this._coreFlight.returned++;
    return true;
  },

  /** Restore: free bodies the saved world does not hold flew in the core; keep them out of adoption. */
  _coreFlightSplitRestore(entities, payload, context, state) {
    const cf = this._coreFlight || (this._coreFlight = createCoreFlightState());
    cf.set.clear();
    cf.restore.length = 0;
    cf.attitude.clear();
    if (!payload || !payload.bodies || !Array.isArray(payload.bodyOrder)) return entities;
    const remap = context.entityIdRemap || state.sessionEntityIdRemap;
    if (Array.isArray(payload.coreFlightAttitude)) {
      for (const row of payload.coreFlightAttitude) {
        if (!Array.isArray(row) || row.length !== 3 || !Number.isFinite(row[1]) || !Number.isFinite(row[2])) continue;
        const id = remap ? remap.get(row[0]) : row[0];
        if (id != null) cf.attitude.set(String(id), row);
      }
    }
    const claimed = new Set();
    for (const savedId of payload.bodyOrder) {
      const id = remap ? remap.get(savedId) : savedId;
      if (id != null) claimed.add(String(id));
    }
    const kept = [];
    for (const e of entities) {
      if (e && e.alive !== false && e.type !== 'projectile' && e.physicsBody !== false && !claimed.has(String(e.id))) {
        let spec = null;
        try { spec = resolvePhysicsBodySpec(e); } catch { spec = null; }
        if (spec && spec.dynamic && freeFlightKind(e, spec, coreMaterialOf(spec).ghost === true) && !mayRapierIslandSleep(e, spec)) {
          cf.restore.push(e);
          continue;
        }
      }
      kept.push(e);
    }
    return kept;
  },

  _coreFlightAdoptRestored() {
    const cf = this._coreFlight;
    cf.set.clear();
    for (const e of cf.restore) {
      if (!e || e.alive === false || cf.set.has(e.id)) continue;
      const spec = resolvePhysicsBodySpec(e);
      const row = cf.set.add(e, Math.fround(+e.vel.x || 0), Math.fround(+e.vel.z || 0), Math.fround(-(+e.angVel || 0)),
        spec, coreAngularDamping(spec));
      const saved = cf.attitude.get(String(e.id));
      if (saved) cf.set.setAttitude(row, saved[1], saved[2]);
    }
    cf.restore.length = 0;
    cf.attitude.clear();
  },

  /** [id, qy, qw] of every core body, in id order (null when none fly). */
  _coreFlightAttitudes() {
    const set = this._coreFlight.set;
    if (set.count === 0) return null;
    const out = [];
    for (let r = 0; r < set.count; r++) {
      const e = set.entityAt(r);
      if (e && e.alive !== false) out.push([e.id, set.cols.qy[r], set.cols.qw[r]]);
    }
    out.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    return out.length ? out : null;
  },

  /** The verification snapshot holds core bodies too (same row shape as the owner's records). */
  _withCoreFlightRows(rows) {
    const cf = this._coreFlight;
    if (!cf || cf.set.count === 0) return rows;
    const set = cf.set;
    for (let r = 0; r < set.count; r++) {
      const e = set.entityAt(r);
      if (!e || e.alive === false) continue;
      rows.push({ id: e.id, x: e.pos.x, z: e.pos.z, yaw: e.rot, vx: e.vel.x, vz: e.vel.z, wy: e.angVel, revision: 0, core: true });
    }
    rows.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    return rows;
  },

  integrate(dt, state) {
    const b = fenceBoundsForState(state);
    for (const e of physicsMovableEntities(state)) {
      if (!e.alive) continue;
      // Shelved bodies (S2/S3/S4, unpinned) are owned by catch-up/scheduled wakes, not this
      // integrator — parity with the partition-0 freeze under native authority. Integrating
      // them here AND ballistic-drifting them on wake re-entry double-counts the motion
      // (check-living-universe-events §J: a dormant hauler was thrown ~14km past its mark).
      // Entities with no activity stamp still answer true, so unclassified bodies integrate.
      if (!entityNeedsPhysics(e)) continue;
      // sector soft boundary: gentle inward acceleration past the soft radius
      if (e.type === 'ship' && b) {
        const dv = sectorFenceDeltaV(b, e, dt, _fenceScratch);
        if (dv) { e.vel.x += dv.x; e.vel.z += dv.z; }
      }
      e.pos.x += e.vel.x * dt;
      e.pos.z += e.vel.z * dt;
      // NOTE: e.rot is NOT integrated here for ships/drones because flight controls their yaw.
      // Non-craft entities (wrecks, debris, asteroids) integrate angVel so physics wrecks tumble.
      if (e.type !== 'ship' && e.type !== 'drone' && Number.isFinite(e.angVel) && e.angVel !== 0) {
        e.rot = (e.rot || 0) + e.angVel * dt;
      }
    }
  },

  collide(dt, state) {
    const bus = this.bus;
    const out = this._scratch;
    const stamp = this._nextPairStamp();
    // Legacy pair path only: preserve authored masks for unlisted custom solids.
    const honorAuthored = !usesSg02DynamicAuthority(state);
    const source = (state.entityIndex && state.entityIndex.collidables) || state.entityList;
    for (const a of source) {
      if (!a.alive || !a.collides) continue;
      if (!shouldStartBroadphasePairSearch(a)) continue;
      out.length = 0;
      state.spatialHash.queryRadius(a.pos.x, a.pos.z, a.radius + 4, out);
      for (const bEnt of out) {
        if (!a.alive) break;
        if (bEnt === a || !bEnt.alive || !bEnt.collides) continue;
        if (!(a.collisionMask & maskOf(bEnt, honorAuthored)) && !(bEnt.collisionMask & maskOf(a, honorAuthored))) continue;
        if (this._pairSeen(a.id, bEnt.id, stamp)) continue;
        if (!a.alive || !bEnt.alive) continue;
        let dx = bEnt.pos.x - a.pos.x, dz = bEnt.pos.z - a.pos.z;
        const rsum = a.radius + bEnt.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 > rsum * rsum) continue;
        let dist = Math.sqrt(d2);
        if (d2 <= DEGENERATE_SEP2) {
          dist = dist || DEGENERATE_SEP_CLAMP;
          const n = fallbackContactNormalInto(a, bEnt, _contactNormalScratch);
          dx = n.x * dist;
          dz = n.z * dist;
        }
        this.resolvePair(a, bEnt, dist, dx, dz, bus, state);
      }
    }
  },

  sweepShipStatics(dt, state) {
    const out = this._scratch;
    const useHash = hasActiveSpatialHash(state.spatialHash);
    const honorAuthored = !usesSg02DynamicAuthority(state);
    const statics = this._statics;
    if (!useHash) {
      statics.length = 0;
      const source = (state.entityIndex && state.entityIndex.statics) || state.entityList;
      for (const e of source) {
        if (e.alive && e.collides && (e.type === 'asteroid' || e.type === 'station')) statics.push(e);
      }
      if (!statics.length) return;
    }
    const ships = (state.entityIndex && state.entityIndex.shipLike) || state.entityList;
    for (const ship of ships) {
      if (!ship.alive || !ship.collides || (ship.type !== 'ship' && ship.type !== 'drone')) continue;
      const start = previousPosInto(this._prevPosScratch, ship, dt);
      const end = ship.pos;
      let candidates = statics;
      if (useHash) {
        const sweepRadius = Math.hypot(end.x - start.x, end.z - start.z) * 0.5 + (ship.radius || 0);
        out.length = 0;
        const mx = (start.x + end.x) * 0.5;
        const mz = (start.z + end.z) * 0.5;
        if (typeof state.spatialHash.queryRadiusCoherent === 'function') {
          state.spatialHash.queryRadiusCoherent(ship.id, mx, mz, sweepRadius, out);
        } else {
          state.spatialHash.queryRadius(mx, mz, sweepRadius, out);
        }
        candidates = out;
      }
      let bestTarget = null;
      const hit = this._segmentHitScratch;
      const bestHit = this._bestSegmentHitScratch;
      for (const target of candidates) {
        if (!target.alive || !target.collides || (target.type !== 'asteroid' && target.type !== 'station')) continue;
        if (target === ship || (!canCollide(ship, target, honorAuthored) && !canCollide(target, ship, honorAuthored))) continue;
        if (!segmentCircleHitInto(hit, start, end, target.pos, (ship.radius || 0) + (target.radius || 0))) continue;
        if (!bestTarget || hit.t < bestHit.t) {
          bestTarget = target;
          copySegmentHit(bestHit, hit);
        }
      }
      if (!bestTarget) continue;
      const nx = bestHit.nx, nz = bestHit.nz;
      const skin = 0.01;
      const nextX = bestHit.x + nx * skin;
      const nextZ = bestHit.z + nz * skin;
      if (useHash && spatialCellSpanChanged(state.spatialHash, ship, nextX, nextZ)) {
        this._spatialHashNeedsRebuild = true;
      }
      ship.pos.x = nextX;
      ship.pos.z = nextZ;
      applySurfaceResponse(ship, nx, nz, materialFor(bestTarget));
      this._diag.sweptShipContacts++;
    }
  },

  sweepProjectiles(dt, state, profile = null) {
    const setupStart = profile ? nowNs() : 0;
    const dispatchProfile = profile ? { now: nowNs, rows: new Map(), current: null, omittedCalls: 0,
      emits: 0, emitNs: 0, receiptNs: 0 } : null;
    const out = this._scratch;
    const wake = this._projectileWake || (this._projectileWake = []);
    wake.length = 0;
    const projectiles = (state.entityIndex && state.entityIndex.projectiles) || state.entityList;
    const extra = this._sweepExtraCandidates || (this._sweepExtraCandidates = []);
    // Dormant-body admit pre-pass: every live projectile used to run a field query plus a
    // far-actor query per sim step (the quadratic term inside catch-up frames). Compute the
    // union disc of all sweep segments once and share it; both ledgers scan cells in the same
    // row-major order for a union bbox as they would for each projectile's own bbox, so
    // filtering the shared rows per segment reproduces the same rec set in the same order.
    // A rec promoted by an earlier projectile already self-skips: promote marks rec.alive
    // false, and the per-projectile filters below test exactly that.
    let unionMinX = Infinity, unionMinZ = Infinity, unionMaxX = -Infinity, unionMaxZ = -Infinity;
    let sweepCandidate = false;
    for (const proj of projectiles) {
      if (!proj.alive || proj.type !== 'projectile' || !proj.collides) continue;
      const start = previousPosInto(this._prevPosScratch, proj, dt);
      const limit = this._projectileSweepLimitScratch;
      if (!projectileSweepLimitInto(limit, proj, start, proj.pos)) continue;
      sweepCandidate = true;
      const reach = Math.hypot(proj.pos.x - start.x, proj.pos.z - start.z) * 0.5 + (proj.radius || 0) + 120;
      if (!(reach > 0)) continue;
      const cx = (start.x + proj.pos.x) * 0.5;
      const cz = (start.z + proj.pos.z) * 0.5;
      unionMinX = Math.min(unionMinX, cx - reach);
      unionMinZ = Math.min(unionMinZ, cz - reach);
      unionMaxX = Math.max(unionMaxX, cx + reach);
      unionMaxZ = Math.max(unionMaxZ, cz + reach);
    }
    const unionCenter = this._sweepUnionCenter || (this._sweepUnionCenter = { x: 0, z: 0 });
    const unionRocks = this._sweepUnionRocks || (this._sweepUnionRocks = []);
    const unionActors = this._sweepUnionActors || (this._sweepUnionActors = []);
    unionRocks.length = 0;
    unionActors.length = 0;
    if (unionMinX <= unionMaxX) {
      unionCenter.x = (unionMinX + unionMaxX) * 0.5;
      unionCenter.z = (unionMinZ + unionMaxZ) * 0.5;
      const unionReach = Math.hypot(unionMaxX - unionMinX, unionMaxZ - unionMinZ) * 0.5;
      queryAsteroidField(state, unionCenter, unionReach, unionRocks);
      queryFarActors(state, unionCenter, unionReach, unionActors);
      this._binSweepUnionRows(unionRocks, unionActors);
    }
    // Promotion budget for this sweep call: mints beyond the cap stay dormant and retry
    // next covering sweep. Reset here, not per projectile.
    this._sweepPromoteBudget = PROJECTILE_FIELD_PROMOTION_LIMIT;
    // Any projectile that appears mid-sweep (a promote spawning one) was not covered by the
    // union disc; _admitProjectileSweepBodies falls back to its own queries in that case.
    this._sweepUnionBoundsX0 = unionMinX;
    this._sweepUnionBoundsZ0 = unionMinZ;
    this._sweepUnionBoundsX1 = unionMaxX;
    this._sweepUnionBoundsZ1 = unionMaxZ;
    this._sweepUnionRocksLive = unionRocks;
    this._sweepUnionActorsLive = unionActors;
    // The broadphase is only consulted by a segment that survived the sweep limit — a
    // projectile-free tick (plain cruise) needs no sector-wide dynamic-layer resync.
    if (sweepCandidate) this._syncProjectileBroadphase(state);
    const searchStart = profile ? nowNs() : 0;
    let publicationNs = 0;
    const useBroadphase = !!(this._projectileBroadphaseReady && this._projectileBroadphase);
    const useHash = !useBroadphase && hasActiveSpatialHash(state.spatialHash);
    // Native authority retains the shipped sweep masks; the legacy route honors authored ones.
    const honorAuthored = !usesSg02DynamicAuthority(state);
    for (const proj of projectiles) {
      if (!proj.alive || proj.type !== 'projectile' || !proj.collides) continue;
      const start = previousPosInto(this._prevPosScratch, proj, dt);
      const limit = this._projectileSweepLimitScratch;
      if (!projectileSweepLimitInto(limit, proj, start, proj.pos)) {
        retireContinuingProjectile(proj);
        continue;
      }
      const end = limit;
      let candidates = (state.entityIndex && state.entityIndex.collidables) || state.entityList;
      const sweepRadius = Math.hypot(end.x - start.x, end.z - start.z) * 0.5 + (proj.radius || 0);
      const mx = (start.x + end.x) * 0.5;
      const mz = (start.z + end.z) * 0.5;
      if (useBroadphase) {
        // Every live collider, not only the glass-pinned physics set. A round that
        // has left the frame still has to hit the hull it was aimed at.
        out.length = 0;
        this._projectileBroadphase.queryRadius(mx, mz, sweepRadius + this._projectileHullPadding, out);
        candidates = out;
      } else if (useHash) {
        out.length = 0;
        if (typeof state.spatialHash.queryRadiusCoherent === 'function') {
          state.spatialHash.queryRadiusCoherent(proj.id, mx, mz, sweepRadius + this._projectileHullPadding, out);
        } else {
          state.spatialHash.queryRadius(mx, mz, sweepRadius + this._projectileHullPadding, out);
        }
        candidates = out;
      }
      extra.length = 0;
      this._admitProjectileSweepBodies(state, proj, start, end, extra);
      let bestTarget = this._bestProjectileTarget(
        proj, start, end, candidates, null, honorAuthored, useBroadphase ? this._projectileHullPadding : -1);
      bestTarget = this._bestProjectileTarget(proj, start, end, extra, bestTarget, honorAuthored);
      let broodOwner = null;
      let broodCandidate = null;
      if (shouldQuerySwarmBroodProjectile(proj, state)) {
        broodOwner = this.registry && typeof this.registry.get === 'function'
          ? this.registry.get('swarmArena') : null;
      }
      if (typeof broodOwner?.queryBroodProjectileHit === 'function') {
        const request = this._broodSweepRequestScratch;
        request.from.x = start.x; request.from.z = start.z;
        request.to.x = end.x; request.to.z = end.z;
        request.radius = proj.radius || 0;
        broodCandidate = broodOwner.queryBroodProjectileHit(request, this._broodHitScratch);
      }
      // Linked shield pylons (packet 06): a hostile round stops at the first panel crossing on this
      // SAME path. The shared geometry read decides (relation-selective: the owner's and allies'
      // rounds pass), the round ends at the intercept and never also hits the target behind it, and
      // the accepted contact is only RECORDED here - the shieldPylons system debits it once.
      if (hasBlockingPanels(state)) {
        const wall = interceptSegment(state, PYLON_CONTACT.PROJECTILE, proj.ownerId,
          start.x, start.z, end.x, end.z, proj.radius || 0, { fallbackTeam: proj.data?.attackSource?.team ?? proj.team, sourceLife: proj.data?.attackSource?.life ?? null });
        const wallBeatsEntity = wall && (!bestTarget || wall.t < this._bestSegmentHitScratch.t);
        const wallBeatsBrood = wall && (!broodCandidate || wall.t <= broodCandidate.t);
        if (wallBeatsEntity && wallBeatsBrood) {
          const publishStart = profile ? nowNs() : 0;
          proj.pos.x = wall.cx;
          proj.pos.z = wall.cz;
          acceptIntercept(state, wall, PYLON_CONTACT.PROJECTILE, { damage: projectileDamageOf(proj) }, proj.ownerId);
          this.bus.emit('shieldPylon:intercepted', {
            projectileId: proj.id, ownerId: proj.ownerId, team: proj.team, pairId: wall.pairId,
            x: wall.x, z: wall.z, nx: wall.nx, nz: wall.nz, tick: state && Number.isInteger(state.tick) ? state.tick : 0,
          });
          retireContinuingProjectile(proj);
          if (profile) publicationNs += nowNs() - publishStart;
          continue;
        }
      }
      if (broodCandidate && (!bestTarget || broodCandidate.t < this._bestSegmentHitScratch.t)) {
        const publishStart = profile ? nowNs() : 0;
        const previousX = proj.pos.x, previousZ = proj.pos.z;
        proj.pos.x = broodCandidate.x;
        proj.pos.z = broodCandidate.z;
        retireContinuingProjectile(proj);
        const broodReceipt = broodOwner.commitBroodProjectileHit(broodCandidate, {
          projectileId: proj.id,
          ownerId: proj.ownerId,
          damage: projectileDamageOf(proj),
          sourceId: proj.data?.weaponId || null,
          damageType: proj.data?.damageType || null,
        });
        if (broodReceipt?.ok === true) {
          this._diag.sweptProjectileHits++;
          // Reuse the ordinary physical-contact presentation/audio path. The virtual target has
          // no entity writer, so weapons/combat cannot apply a second hull hit; Brood already
          // committed its typed-array life through the canonical owner above.
          const receiptStart = profile ? nowNs() : 0;
          const payload = projectileHitPayload(proj,
            `brood:${broodReceipt.targetId}`, { x: broodReceipt.pos.x, z: broodReceipt.pos.z }, broodReceipt);
          if (dispatchProfile) emitProfiledProjectileHit(this.bus, payload, dispatchProfile, receiptStart);
          else this.bus.emit('projectile:hit', payload);
          if (profile) publicationNs += nowNs() - publishStart;
          continue;
        }
        proj.alive = true;
        proj.pos.x = previousX;
        proj.pos.z = previousZ;
        if (profile) publicationNs += nowNs() - publishStart;
      }
      if (!bestTarget) {
        this._considerProjectileNearMiss(proj, start, end, state);
        if (limit.expired) {
          proj.pos.x = end.x;
          proj.pos.z = end.z;
          retireContinuingProjectile(proj);
        }
        continue;
      }
      const bestHit = this._bestSegmentHitScratch;
      const publishStart = profile ? nowNs() : 0;
      proj.pos.x = bestHit.x;
      proj.pos.z = bestHit.z;
      const hitPos = { x: proj.pos.x, z: proj.pos.z };
      // PQ-133.04: physics issues the trusted surface-contact receipt at the real seam. The
      // receipt binds proj.id/target.id/tick and publishes exactly the payload's own values.
      const receipt = surfaceContactFromBodies(proj, bestTarget, {
        point: hitPos,
        normal: foundryBankPlateProxy(bestTarget) && !(bestTarget.shield > 0)
          ? { x: bestHit.nx, z: bestHit.nz } : projectileContactFrame(proj, bestTarget, hitPos).normal,
        velocity: proj.vel,
      }, state && Number.isInteger(state.tick) ? state.tick : 0);
      const payload = projectileHitPayload(proj, bestTarget, hitPos, receipt);
      if (dispatchProfile) emitProfiledProjectileHit(this.bus, payload, dispatchProfile, publishStart);
      else this.bus.emit('projectile:hit', payload);
      retireContinuingProjectile(proj);
      this._diag.sweptProjectileHits++;
      if (profile) publicationNs += nowNs() - publishStart;
    }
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

  _syncProjectileBroadphase(state) {
    const index = state && state.entityIndex;
    const list = index?.collidables || state.entityList || [];
    const version = index && index.__spacefaceEntityIndexV1 ? (index.classifiableVersion | 0) : -1;
    // Hull padding is a pure function of the classified collider roster (which entities own
    // proxy manifests and how much larger each proxy is than entity.radius). Membership
    // changes move classifiableVersion/length; a same-life manifest, body revision or proxy
    // swap rides refreshEntityPhysicsIndex, which bumps spatialStaticVersion — so the three
    // together capture every change the sweep can observe, and the per-step fingerprint
    // cache inside resolveCollisionProxyManifest keeps the rescan cheap when it does run.
    // The pad is a max over the collider roster, so it only GROWS when a new hull arrives and
    // only needs a full rescan when an existing hull's proxy inputs change (a body reshape,
    // manifest swap or revision bump bumps spatialStaticVersion). Membership churn — a spawn or
    // a death every few ticks in a busy fight — visits just the new objects; a departed hull's
    // extra padding is harmless (over-covering pre-filters, exact checks still rule) and the
    // full roster is re-read on the next proxy change. The old key rebuilt all ~300 rows on
    // every membership move, which is every few steps in a Swarm round.
    const staticVersion = index ? (index.spatialStaticVersion | 0) : -1;
    const padKey = version < 0 ? -1 : `${version}`;
    const staticKey = version < 0 ? -1 : `${staticVersion}`;
    if (!simCoreFlag('projectilePadIncremental')) {
      // Legacy arm (matched A/B): any membership or proxy-version move re-reads the roster.
      const legacyKey = version < 0 ? -1 : `${version}|${staticVersion}|${list.length}`;
      if (version < 0 || legacyKey !== this._broadphaseHullPadVersion) {
        let pad = 0;
        for (let i = 0; i < list.length; i++) {
          const entity = list[i];
          if (!entity?.alive || !entity.collides || entity.type === 'projectile') continue;
          const manifest = resolveCollisionProxyManifest(entity);
          pad = Math.max(pad, projectileProxyRadius(entity, manifest) - (entity.radius || 0));
        }
        this._projectileHullPadding = Math.max(0, pad);
        this._broadphaseHullPadVersion = legacyKey;
      }
    } else if (version < 0) {
      let pad = 0;
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        if (!entity?.alive || !entity.collides || entity.type === 'projectile') continue;
        const manifest = resolveCollisionProxyManifest(entity);
        pad = Math.max(pad, projectileProxyRadius(entity, manifest) - (entity.radius || 0));
      }
      this._projectileHullPadding = Math.max(0, pad);
      this._broadphaseHullPadVersion = padKey;
      this._broadphaseHullPadStatic = staticKey;
      this._broadphasePadSeen = null;
      this._diag.projectilePadFullScans = (this._diag.projectilePadFullScans | 0) + 1;
    } else if (staticKey !== this._broadphaseHullPadStatic) {
      let pad = 0;
      const seen = new WeakSet();
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        // Shielded colliders stay in the padding even though the sweep gives them a null
        // manifest: entity.shield is a runtime stat the versions below do not track, so a
        // shield dropping mid-sweep must not leave the cached pad smaller than the now-live
        // proxy needs. Over-covering is safe — the pad only pre-filters; exact checks rule.
        if (!entity?.alive || !entity.collides || entity.type === 'projectile') continue;
        seen.add(entity);
        const manifest = resolveCollisionProxyManifest(entity);
        pad = Math.max(pad, projectileProxyRadius(entity, manifest) - (entity.radius || 0));
      }
      this._projectileHullPadding = Math.max(0, pad);
      this._broadphaseHullPadVersion = padKey;
      this._broadphaseHullPadStatic = staticKey;
      this._broadphasePadSeen = seen;
      this._diag.projectilePadFullScans = (this._diag.projectilePadFullScans | 0) + 1;
    } else if (padKey !== this._broadphaseHullPadVersion) {
      let pad = this._projectileHullPadding;
      const seen = this._broadphasePadSeen || (this._broadphasePadSeen = new WeakSet());
      let additions = 0;
      for (let i = 0; i < list.length; i++) {
        const entity = list[i];
        if (!entity?.alive || !entity.collides || entity.type === 'projectile') continue;
        if (seen.has(entity)) continue;
        seen.add(entity);
        additions++;
        const manifest = resolveCollisionProxyManifest(entity);
        pad = Math.max(pad, projectileProxyRadius(entity, manifest) - (entity.radius || 0));
      }
      this._projectileHullPadding = Math.max(0, pad);
      this._broadphaseHullPadVersion = padKey;
      this._diag.projectilePadAdditions = (this._diag.projectilePadAdditions | 0) + additions;
    }
    const ready = !!(index && index.__spacefaceEntityIndexV1
      && Array.isArray(index.spatialStatics) && Array.isArray(index.spatialDynamics));
    this._projectileBroadphaseReady = ready;
    if (!ready) return;
    if (!this._projectileBroadphase) this._projectileBroadphase = new SpatialHash(64);
    // Solid dressing rows join the sweep so rounds stop on the hulls the player sees.
    const staticLayer = dressingStaticLayerFor(state, index.spatialStatics, index.spatialStaticVersion || 0);
    const dynamics = index.spatialDynamics;
    const dynamicsVersion = index.spatialDynamicsVersion || 0;
    // The incremental rebuildLayers pass still walks every lane member each call — an
    // O(spatialDynamics) visit per projectile-live tick on top of the main hash's own sync.
    // A quiet tick can reuse the current layer while its collider coverage remains unchanged.
    const gate = this._projectileBroadphaseGate
      || (this._projectileBroadphaseGate = { mix: 0, members: -1, staticVersion: -1, dynamicsVersion: -1, indexVersion: -1, source: null, lastSyncTick: -1 });
    const tick = Number.isInteger(state?.tick) ? state.tick : 0;
    const indexVersion = entityIndexGateVersion(state);
    const members = this._projectileBroadphase._dynamicMembers
      ? this._projectileBroadphase._dynamicMembers.size : 0;
    const canSkip = gate.lastSyncTick >= 0
      && tick - gate.lastSyncTick < SPATIAL_HASH_FORCE_SYNC_TICKS
      && gate.staticVersion === staticLayer.staticVersion
      && gate.dynamicsVersion === dynamicsVersion
      && gate.source === dynamics
      && gate.members === members
      && (indexVersion == null || indexVersion === gate.indexVersion);
    const mix = dynamicMembershipMix(this._projectileBroadphase.cell, dynamics);
    if (canSkip && gate.mix === mix) return;
    this._projectileBroadphase.rebuildLayers(
      staticLayer.statics,
      dynamics,
      staticLayer.staticVersion,
      dynamicsVersion,
    );
    gate.mix = mix;
    gate.members = this._projectileBroadphase._dynamicMembers
      ? this._projectileBroadphase._dynamicMembers.size : 0;
    gate.staticVersion = staticLayer.staticVersion;
    gate.dynamicsVersion = dynamicsVersion;
    gate.indexVersion = indexVersion;
    gate.source = dynamics;
    gate.lastSyncTick = tick;
  },

  _bestProjectileTarget(proj, start, end, list, bestTarget, honorAuthored, padReject = -1) {
    if (!list || list.length === 0) return bestTarget;
    const hit = this._segmentHitScratch;
    const bestHit = this._bestSegmentHitScratch;
    for (let i = 0; i < list.length; i++) {
      const tgt = list[i];
      if (!tgt || !tgt.alive || tgt === proj || !tgt.collides || tgt.type === 'projectile' || !physicsBodyNativeReady(tgt)) continue;
      if (proj.ownerId === tgt.id && !opticSplinterHitsOwner(proj)) continue;
      // A kinematic bomb proxy stands in for its owner's own ordnance: the owner's fire
      // passes through it (PQ-205.02) exactly as if it had hit the owner ship itself.
      if (tgt.type === 'bomb' && tgt.data && tgt.data.ownerId === proj.ownerId) continue;
      if (!canCollide(proj, tgt, honorAuthored) && !canCollide(tgt, proj, honorAuthored)) continue;
      if (padReject >= 0 && !segmentCircleHitInto(hit, start, end, tgt.pos, (proj.radius || 0) + (tgt.radius || 0) + padReject)) continue;
      // Optic recipes own circular receiver geometry at the reference radius; the visual
      // asset proxy and calibrated moving-body envelope cannot change their bank/fuse paths.
      const manifest = tgt.shield > 0 || authoredOpticReceiver(tgt, proj) ? null : resolveCollisionProxyManifest(tgt);
      if (!segmentCircleHitInto(hit, start, end, tgt.pos, (proj.radius || 0) + projectileProxyRadius(tgt, manifest))) continue;
      // The broad circle is not a solid hull: authored/measured compounds can have
      // open mouths and corridors. Active shields retain their spherical interception
      // (including player shield protection); damage/attribution still uses the same owner.
      if (manifest && !sweepCollisionProxyInto(hit, tgt, manifest, start, end, proj.radius || 0)) continue;
      if (!bestTarget || hit.t < bestHit.t) {
        bestTarget = tgt;
        copySegmentHit(bestHit, hit);
      }
    }
    return bestTarget;
  },

  /**
   * Field rocks and shelved far actors are not combat bodies until something
   * touches them. A projectile segment is that touch: promote the body this
   * tick so the same sweep can hit it, on the glass or past it.
   */
  _admitProjectileSweepBodies(state, proj, start, end, into) {
    const wake = this._projectileWake || (this._projectileWake = []);
    const radius = proj.radius || 0;
    for (let i = 0; i < wake.length; i++) {
      const entity = wake[i];
      if (!entity || entity.alive === false) continue;
      into.push(entity);
    }
    const dx = end.x - start.x;
    const dz = end.z - start.z;
    const reach = Math.hypot(dx, dz) * 0.5 + radius + 120;
    if (!(reach > 0)) return;
    const ids = this._sweepAdmitIds || (this._sweepAdmitIds = []);
    const hit = this._segmentHitScratch;
    // The step-level union rows from sweepProjectiles replace the per-projectile grid query
    // when this segment sits inside the union bbox (a projectile spawned mid-sweep does not).
    // Covered segments read the binned union rows — only the cells the segment's disc
    // touches are visited — then the same segmentCircleHitInto filter decides admission.
    const cx = (start.x + end.x) * 0.5;
    const cz = (start.z + end.z) * 0.5;
    const covered = this._sweepUnionBoundsX0 <= cx - reach && cx + reach <= this._sweepUnionBoundsX1
      && this._sweepUnionBoundsZ0 <= cz - reach && cz + reach <= this._sweepUnionBoundsZ1;
    // Fast path when no dormant rocks or far actors exist inside the step-level union disc
    // (100% of Swarm arenas): nothing to bin or promote for this projectile segment.
    if (covered
      && (!this._sweepUnionRocksLive || this._sweepUnionRocksLive.length === 0)
      && (!this._sweepUnionActorsLive || this._sweepUnionActorsLive.length === 0)) {
      return;
    }
    let rocks;
    let rockOrder = null;
    if (covered) {
      rocks = this._sweepUnionRocksLive || EMPTY_SWEEP_LIST;
      rockOrder = this._gatherSweepAdmitIndices(rocks, this._sweepAdmitBinRocks, '_sweepAdmitSeenRocks', cx, cz, reach);
    } else {
      const center = this._sweepQueryCenter || (this._sweepQueryCenter = { x: 0, z: 0 });
      center.x = cx;
      center.z = cz;
      rocks = queryAsteroidField(
        state,
        center,
        reach,
        this._fieldQueryScratch || (this._fieldQueryScratch = []),
      );
    }
    ids.length = 0;
    if (rockOrder) {
      for (let k = 0; k < rockOrder.length; k++) {
        const rec = rocks[rockOrder[k]];
        if (!rec || rec.alive === false || !rec.pos) continue;
        if (!segmentCircleHitInto(hit, start, end, rec.pos, radius + (rec.radius || 0))) continue;
        ids.push(rec.id);
      }
    } else {
      for (let i = 0; i < rocks.length; i++) {
        const rec = rocks[i];
        if (!rec || rec.alive === false || !rec.pos) continue;
        if (!segmentCircleHitInto(hit, start, end, rec.pos, radius + (rec.radius || 0))) continue;
        ids.push(rec.id);
      }
    }
    const helpers = this.helpers;
    for (let i = 0; i < ids.length; i++) {
      // Over budget: leave the rock dormant; the shot re-tests it on a later sweep.
      if (this._sweepPromoteBudget <= 0) break;
      const entity = promoteAsteroidFieldRock(state, ids[i], helpers, 'projectile');
      if (!entity || entity.alive === false) continue;
      this._sweepPromoteBudget--;
      wake.push(entity);
      into.push(entity);
    }
    const actors = covered
      ? (this._sweepUnionActorsLive || EMPTY_SWEEP_LIST)
      : queryFarActors(
        state,
        this._sweepQueryCenter,
        reach,
        this._farQueryScratch || (this._farQueryScratch = []),
      );
    const actorOrder = covered
      ? this._gatherSweepAdmitIndices(actors, this._sweepAdmitBinActors, '_sweepAdmitSeenActors', cx, cz, reach)
      : null;
    ids.length = 0;
    if (actorOrder) {
      for (let k = 0; k < actorOrder.length; k++) {
        const rec = actors[actorOrder[k]];
        if (!rec || rec.alive === false || rec.collides === false || !rec.pos) continue;
        if (!segmentCircleHitInto(hit, start, end, rec.pos, radius + (rec.radius || 0))) continue;
        ids.push(rec.id);
      }
    } else {
      for (let i = 0; i < actors.length; i++) {
        const rec = actors[i];
        if (!rec || rec.alive === false || rec.collides === false || !rec.pos) continue;
        if (!segmentCircleHitInto(hit, start, end, rec.pos, radius + (rec.radius || 0))) continue;
        ids.push(rec.id);
      }
    }
    for (let i = 0; i < ids.length; i++) {
      if (this._sweepPromoteBudget <= 0) break;
      const entity = promoteFarActor(state, ids[i], helpers);
      if (!entity || entity.alive === false) continue;
      this._sweepPromoteBudget--;
      wake.push(entity);
      into.push(entity);
    }
  },

  // Bin the once-per-sweep union rows into cell buckets keyed by covered cells. Each entity
  // is inserted into every cell its circle overlaps, so a segment's disc always shares at
  // least one cell with any entity it could hit (the disc-overlap point lies in one cell for
  // both). Buckets hold union-list indices; gathers sort them back to union order, which
  // keeps promotion/wake order identical to the old linear scan.
  _binSweepUnionRows(unionRocks, unionActors) {
    this._sweepAdmitBinRocks = this._binSweepRowsInto(this._sweepAdmitBinRocks, unionRocks);
    this._sweepAdmitBinActors = this._binSweepRowsInto(this._sweepAdmitBinActors, unionActors);
  },

  _binSweepRowsInto(map, list) {
    if (!map) {
      map = new Map();
      map._pool = [];
    }
    for (const row of map.values()) {
      for (const bucket of row.values()) {
        bucket.length = 0;
        map._pool.push(bucket);
      }
      row.clear();
    }
    map.clear();
    const C = SWEEP_ADMIT_CELL;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      if (!e || e.alive === false || !e.pos) continue;
      const r = Math.max(0, e.radius || 0);
      const x0 = Math.floor((e.pos.x - r) / C), x1 = Math.floor((e.pos.x + r) / C);
      const z0 = Math.floor((e.pos.z - r) / C), z1 = Math.floor((e.pos.z + r) / C);
      for (let gx = x0; gx <= x1; gx++) {
        let row = map.get(gx);
        if (!row) { row = new Map(); map.set(gx, row); }
        for (let gz = z0; gz <= z1; gz++) {
          let bucket = row.get(gz);
          if (!bucket) { bucket = map._pool.pop() || []; row.set(gz, bucket); }
          bucket.push(i);
        }
      }
    }
    return map;
  },

  // Collect the union-list indices of every entity binned into a cell the segment's disc
  // touches, deduped via a stamp array and sorted ascending — the same subset and order a
  // linear scan of the union list produces, minus the cells the disc cannot reach.
  _gatherSweepAdmitIndices(list, binMap, seenProp, cx, cz, reach) {
    const out = this._sweepAdmitOrder || (this._sweepAdmitOrder = []);
    out.length = 0;
    if (!binMap || !list || list.length === 0) return out;
    let seen = this[seenProp];
    if (!seen) seen = this[seenProp] = [];
    while (seen.length < list.length) seen.push(0);
    const stamp = (this._sweepAdmitVisit = (this._sweepAdmitVisit | 0) + 1);
    const C = SWEEP_ADMIT_CELL;
    const x0 = Math.floor((cx - reach) / C), x1 = Math.floor((cx + reach) / C);
    const z0 = Math.floor((cz - reach) / C), z1 = Math.floor((cz + reach) / C);
    for (let gx = x0; gx <= x1; gx++) {
      const row = binMap.get(gx);
      if (!row) continue;
      for (let gz = z0; gz <= z1; gz++) {
        const bucket = row.get(gz);
        if (!bucket) continue;
        for (let k = 0; k < bucket.length; k++) {
          const i = bucket[k];
          if (seen[i] === stamp) continue;
          seen[i] = stamp;
          out.push(i);
        }
      }
    }
    out.sort((a, b) => a - b);
    return out;
  },

  _considerProjectileNearMiss(proj, start, end, state) {
    if (!this.bus || this._nearMissEmitted.has(proj)) return;
    const player = state && state.entities && state.entities.get(state.playerId);
    if (!player || !player.alive || !player.pos || proj.ownerId === player.id) return;
    if (proj.team != null && player.team != null && proj.team === player.team) return;
    const hitRadius = (proj.radius || 0) + (player.radius || 0);
    const closest = closestPointOnSegmentInto(this._nearMissClosestScratch, start, end, player.pos);
    if (closest.distance <= hitRadius || closest.distance > hitRadius + PLAYER_PROJECTILE_NEAR_MISS_MARGIN) return;
    this._nearMissEmitted.add(proj);
    const pd = proj.data || {};
    // INF-049 — relative speed at the crossing: a railgun and a lobbed shell at the same
    // distance must not crack alike. Player-relative, so a chase-tail round reads slower.
    const pvx = Number(proj.vel && proj.vel.x) || 0;
    const pvz = Number(proj.vel && proj.vel.z) || 0;
    const plvx = Number(player.vel && player.vel.x) || 0;
    const plvz = Number(player.vel && player.vel.z) || 0;
    this.bus.emit('projectile:nearMiss', {
      projectileId: proj.id,
      ownerId: proj.ownerId == null ? null : proj.ownerId,
      targetId: player.id,
      weaponId: pd.weaponId || null,
      damageType: pd.damageType || 'kinetic',
      distance: closest.distance,
      speed: Math.hypot(pvx - plvx, pvz - plvz),
      pos: { x: closest.x, z: closest.z },
      // A freshly spawned or stationary round sweeps a zero-length segment; its velocity is the
      // truthful cue direction, and a dead stop reports none rather than a zero vector the schema
      // rejects.
      direction: (() => {
        const seg = segmentDirection(start, end);
        if (seg.x !== 0 || seg.z !== 0) return seg;
        const vx = Number(proj.vel && proj.vel.x) || 0;
        const vz = Number(proj.vel && proj.vel.z) || 0;
        const vl = Math.hypot(vx, vz);
        return vl > 1e-9 ? { x: vx / vl, z: vz / vl } : null;
      })(),
      tick: Number.isFinite(state.tick) ? state.tick | 0 : 0,
    });
    this._diag.nearMissReceipts++;
  },

  resolvePair(a, b, dist, dx, dz, bus, state) {
    const ta = a.type, tb = b.type;
    // projectile hits
    if (ta === 'projectile' || tb === 'projectile') {
      const proj = ta === 'projectile' ? a : b;
      const tgt = ta === 'projectile' ? b : a;
      if (tgt.type === 'projectile') return;
      if (proj.ownerId === tgt.id && !opticSplinterHitsOwner(proj)) return; // never hit owner (optic splinters exempt)
      // PQ-133.04: physics issues the trusted surface-contact receipt at the real seam.
      const hitPos = { x: proj.pos.x, z: proj.pos.z };
      const receipt = surfaceContactFromBodies(proj, tgt, {
        point: hitPos,
        normal: projectileContactFrame(proj, tgt, hitPos).normal,
        velocity: proj.vel,
      }, state && Number.isInteger(state.tick) ? state.tick : 0);
      bus.emit('projectile:hit', projectileHitPayload(proj, tgt, hitPos, receipt));
      retireContinuingProjectile(proj);
      return;
    }
    // pickups
    if (ta === 'pickup' || tb === 'pickup') {
      const pk = ta === 'pickup' ? a : b;
      const col = ta === 'pickup' ? b : a;
      if (col.type !== 'ship' && col.type !== 'drone') return;
      this._applyPickupCollection(pk, col, bus, state);
      return;
    }
    // station hull contact — soft, no physical push. Dock-range enter/exit is tracked once per
    // frame in updateDockRange() so the UI receives both true and false transitions.
    if (ta === 'station' || tb === 'station') {
      // soft bounce off station hull
      const material = pairMaterialInto(this._pairMaterialScratch, a, b);
      const n = contactNormalInto(a, b, dist, dx, dz, _contactNormalScratch);
      const nx = n.x, nz = n.z;
      const impactOptions = directContactImpactOptions(this._impactOptionsScratch, state, a, b, nx, nz);
      pushApart(a, b, dist, dx, dz, material.push);
      const impulseMag = impulse(a, b, nx, nz, material);
      _contactPosScratch.x = a.pos.x; _contactPosScratch.z = a.pos.z;
      emitPhysicsImpact(bus, state, a, b, impulseMag, material, _contactPosScratch, impactOptions);
      return;
    }
    // ship/ship and ship/asteroid: separate + restitution impulse
    const material = pairMaterialInto(this._pairMaterialScratch, a, b);
    const n = contactNormalInto(a, b, dist, dx, dz, _contactNormalScratch);
    const nx = n.x, nz = n.z;
    const impactOptions = directContactImpactOptions(this._impactOptionsScratch, state, a, b, nx, nz);
    pushApart(a, b, dist, dx, dz, material.push);
    const impulseMag = impulse(a, b, nx, nz, material);
    _contactPosScratch.x = a.pos.x; _contactPosScratch.z = a.pos.z;
    emitPhysicsImpact(bus, state, a, b, impulseMag, material, _contactPosScratch, impactOptions);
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

  _syncOptionalBackend(dt, state) {
    const backend = state.settings && state.settings.gameplay && state.settings.gameplay.physicsBackend;
    this._diag.backend = backend === 'rapier' ? 'rapier' : 'custom';
    if (backend !== 'rapier') {
      this._disableRapierBackend();
      return;
    }
    if (!this._rapierInit) {
      // Same rule as the SG-02 mint: retry every tick an attempt is not pending. The
      // loader's wall-clock failure window refuses inside loadRapierCompatRuntime itself,
      // so host timing never picks which tick an attempt lands on.
      const token = ++this._rapierToken;
      this._rapierInit = import('./rapierCollisionWorld.js')
        .then((m) => m.createRapierCollisionWorld())
        .then((backendWorld) => {
          const currentBackend = state.settings && state.settings.gameplay && state.settings.gameplay.physicsBackend;
          if (token !== this._rapierToken || currentBackend !== 'rapier') {
            if (backendWorld && typeof backendWorld.dispose === 'function') backendWorld.dispose();
            return null;
          }
          this._rapier = backendWorld;
          return backendWorld;
        })
        .catch((err) => {
          if (token === this._rapierToken) {
            console.warn('[physics] Rapier backend failed; falling back to custom collision', err);
            this._rapier = null;
            this._rapierInit = null;
            this._diag.backend = 'custom';
          }
          return null;
        });
    }
    if (!this._rapier) return;
    this._rapier.syncFromEntities(state.entityList);
    this._rapier.step(dt);
    const rdiag = this._rapier.diagnostics();
    this._diag.rapierReady = true;
    this._diag.bodies = rdiag.bodies;
    this._diag.colliders = rdiag.colliders;
    this._diag.ccdBodies = rdiag.ccdBodies || 0;
    this._diag.rapierContacts = rdiag.contacts || 0;
    this._diag.rapierEvents = rdiag.collisionEvents || 0;
  },

  _disableRapierBackend() {
    if (this._rapier || this._rapierInit) this._rapierToken++;
    if (this._rapier && typeof this._rapier.dispose === 'function') this._rapier.dispose();
    this._rapier = null;
    this._rapierInit = null;
    this._sg02DiagnosticsOwner = null;
    this._diag.rapierReady = false;
    this._diag.bodies = 0;
    this._diag.colliders = 0;
    this._diag.ccdBodies = 0;
    this._diag.rapierContacts = 0;
    this._diag.rapierEvents = 0;
  },

  _nextPairStamp() {
    let stamp = this._pairStamp + 1;
    if (stamp > 0x7fffffff) {
      this._pairMarks.clear();
      stamp = 1;
    }
    this._pairStamp = stamp;
    return stamp;
  },

  _pairSeen(aId, bId, stamp) {
    const lo = aId < bId ? aId : bId;
    const hi = aId < bId ? bId : aId;
    let row = this._pairMarks.get(lo);
    if (!row) { row = new Map(); this._pairMarks.set(lo, row); }
    if (row.get(hi) === stamp) return true;
    row.set(hi, stamp);
    return false;
  },
};

function shouldQuerySwarmBroodProjectile(projectile, state) {
  const run = state?.run;
  if (state?.mode !== 'flight' || run?.kind !== 'survival' || run.phase !== 'active'
    || !['swarm', 'scored'].includes(run.ruleset) || projectile?.data?.kind === 'missile'
    || projectile?.type !== 'projectile' || projectile.alive === false) return false;
  if (state.playerId != null && projectile.ownerId === state.playerId) return true;
  const owner = state.entities?.get?.(projectile.ownerId);
  const fortify = owner?.data?.swarmFortify;
  return owner?.alive !== false && owner?.hull > 0 && owner?.type === 'beacon'
    && owner.ownerId === state.playerId && fortify?.schemaVersion === 1
    && fortify.deviceId === 'kinetic_turret' && fortify.operational === true && fortify.offline !== true;
}

function usesSg02DynamicAuthority(state) {
  const gameplay = state && state.settings && state.settings.gameplay;
  return gameplay && gameplay.physicsBackend === 'rapier-dynamic';
}

/**
 * Contact-receipt body resolution: solver bodies that are not entities (solid dressing rows)
 * still owe their contact receipts an impact event, so fall back to the dressing table.
 */
// Ambient impact receipts delivered to the bus per tick before the carry is used.
// The carry itself is bounded: past it, receipts deliver inline rather than wait (never lost).
export const SG02_IMPACT_FANOUT_CAP = 32;
const SG02_IMPACT_CARRY_MAX = 512;
// Resting-contact coalescing: a non-player pair closing slower than this (WU/s) that already
// reported inside the window is folded away. The window is the consequence cooldown
// (COLLISION_CONSEQUENCE_PAIR_COOLDOWN_TICKS in collisionConsequences.js), so every receipt that
// system would admit still arrives.
const SG02_RESTING_CLOSING_WU_S = 5;
const SG02_RESTING_PAIR_TICKS = 12;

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
function collectAnchoredRecoil(state) {
  const list = state && state.entityList;
  const out = [];
  if (!Array.isArray(list)) return out;
  for (const entity of list) {
    const recoil = entity && entity.physicsBody && entity.physicsBody.anchorRecoil;
    if (!recoil || recoil.settled === true || !isAnchoredPhysicalBody(entity)) continue;
    const x = Number.isFinite(recoil.x) ? recoil.x : 0;
    const z = Number.isFinite(recoil.z) ? recoil.z : 0;
    const vx = Number.isFinite(recoil.vx) ? recoil.vx : 0;
    const vz = Number.isFinite(recoil.vz) ? recoil.vz : 0;
    if (!x && !z && !vx && !vz) continue;
    const key = anchoredRecoilKey(entity);
    if (!key) continue;
    const rest = recoil.rest && typeof recoil.rest === 'object' ? recoil.rest : {};
    out.push({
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

function sanitizeAnchoredRecoil(rows) {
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
    out.set(row.key, { key: row.key, x, z, vx, vz, pose });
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
    const catalogAnchor = state && restoredCatalogStationAnchor(state, entity);
    entity.physicsBody.anchorRecoil = {
      // Rest is the regenerated spawn pose — authored data may have moved since the save.
      // A saved catalog carrier already has its recoiled pose, not that spawn pose.
      // Its restore-scoped catalog anchor prevents accumulating the offset every Continue.
      rest: catalogAnchor ? { ...catalogAnchor }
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
  }
}

function worldFrameOriginSeq(state) {
  const seq = state && state.world && state.world.frameOriginSeq;
  return Number.isSafeInteger(seq) && seq >= 0 ? seq : 0;
}

/**
 * Broad-phase membership is the same causal active set as Rapier. Far dormant
 * colliders stay in entityList; they are not hashed, queried, or solved.
 */
export function spatialHashLayersFromState(state) {
  const activity = ensureActivityClassified(state);
  if (activity && Array.isArray(activity.physicsStatics) && Array.isArray(activity.physicsDynamics)) {
    return {
      statics: activity.physicsStatics,
      dynamics: activity.physicsDynamics,
      staticVersion: activity.physicsStaticVersion || 0,
      dynamicsVersion: activity.physicsDynamicsVersion || 0,
    };
  }
  const index = state && state.entityIndex;
  if (index && index.__spacefaceEntityIndexV1 && index.ready &&
    Array.isArray(index.spatialStatics) && Array.isArray(index.spatialDynamics)) {
    return {
      statics: index.spatialStatics,
      dynamics: index.spatialDynamics,
      staticVersion: index.spatialStaticVersion || 0,
      dynamicsVersion: index.spatialDynamicsVersion || 0,
    };
  }
  return null;
}

// FB-088 — the dynamic-hash rebuild gate. The layered hash already records every dynamic
// member's cell span, so "did a body change cells" reduces to comparing an integer coverage
// mix of the authoritative dynamics list against the mix the last committed sync saw. Any
// cell crossing, spawn/despawn, death, or dynamic-set membership move perturbs the mix;
// sliding inside the same cells does not. Statics ride `physicsStaticVersion` (the layered
// rebuild still applies the static diff itself when the gate fires), and a forced rescan
// every SPATIAL_HASH_FORCE_SYNC_TICKS bounds any silent writer that dodged every signal —
// including foreign pose writes that skip the dirty journal entirely.
const SPATIAL_HASH_GATE = new WeakMap();
// state -> { mix, members, indexVersion, staticVersion, lastSyncTick }
const SPATIAL_HASH_FORCE_SYNC_TICKS = 60;

function spatialHashGateFor(state) {
  let gate = SPATIAL_HASH_GATE.get(state);
  if (!gate) {
    gate = { mix: 0, members: -1, indexVersion: -1, staticVersion: -1, lastSyncTick: -1 };
    SPATIAL_HASH_GATE.set(state, gate);
  }
  return gate;
}

function entityIndexGateVersion(state) {
  const index = state && state.entityIndex;
  return index && index.__spacefaceEntityIndexV1 && Number.isFinite(index.version)
    ? index.version
    : null;
}

/**
 * Rolling integer checksum over each live collider's cell span (id-mixed so a same-cells
 * member swap still perturbs it). Pure integer math — identical inputs give an identical
 * flag on every host and every backend.
 */
function dynamicMembershipMix(cell, dynamics) {
  const c = Number.isFinite(cell) && cell > 0 ? cell : 64;
  const invC = ((c | 0) === c && (c & (c - 1)) === 0) ? (1 / c) : 0;
  let mix = dynamics.length | 0;
  for (let i = 0; i < dynamics.length; i++) {
    const e = dynamics[i];
    if (!e || e.alive === false || !e.collides || !e.pos || e.id == null) {
      mix = Math.imul(mix ^ 0x5bd1e995, 16777619) | 0;
      continue;
    }
    const r = e.radius || 0;
    const px = e.pos.x;
    const pz = e.pos.z;
    const x0 = invC ? Math.floor((px - r) * invC) : Math.floor((px - r) / c);
    const x1 = invC ? Math.floor((px + r) * invC) : Math.floor((px + r) / c);
    const z0 = invC ? Math.floor((pz - r) * invC) : Math.floor((pz - r) / c);
    const z1 = invC ? Math.floor((pz + r) * invC) : Math.floor((pz + r) / c);
    mix = Math.imul(mix ^ (
      Math.imul(x0, 73856093) ^ Math.imul(x1, 19349663)
      ^ Math.imul(z0, 83492791) ^ Math.imul(z1, -1640531527)
      ^ Math.imul(e.id, -2128831035) ^ Math.imul((r * 1024) | 0, -1028477387)
    ), 16777619) | 0;
  }
  return mix;
}

const _spatialGateVerdictScratch = { rebuild: true, layers: null, mix: null };

function checkDynamicSpatialHashGate(state) {
  const out = _spatialGateVerdictScratch;
  out.rebuild = true;
  out.layers = null;
  out.mix = null;
  const hash = state && state.spatialHash;
  if (!hash || typeof hash._syncDynamicLayer !== 'function') return out;
  const layers = spatialHashLayersFromState(state);
  out.layers = layers;
  if (!layers || !Array.isArray(layers.dynamics)) return out;
  const gate = spatialHashGateFor(state);
  if (gate.lastSyncTick < 0) return out;
  const tick = Number.isInteger(state.tick) ? state.tick : 0;
  if (tick - gate.lastSyncTick >= SPATIAL_HASH_FORCE_SYNC_TICKS) return out;
  const staticVersion = Number.isFinite(layers.staticVersion) ? layers.staticVersion : 0;
  if (staticVersion !== gate.staticVersion) return out;
  // Spawn/despawn/index rebuild: sanctioned membership moves bump the index version.
  const indexVersion = entityIndexGateVersion(state);
  if (indexVersion != null && indexVersion !== gate.indexVersion) return out;
  const members = hash._dynamicMembers ? hash._dynamicMembers.size : 0;
  if (members !== gate.members) return out;
  const mix = dynamicMembershipMix(hash.cell, layers.dynamics);
  out.mix = mix;
  out.rebuild = mix !== gate.mix;
  return out;
}

/**
 * The per-tick dirty flag the packet asks for, evaluated against the coverage the last
 * committed sync recorded. True while a queued change has not been rebuilt yet — so a query
 * arriving after a dirty tick still sees the flag up until physics runs the rebuild.
 * Fail-open everywhere (missing hash, missing index/layer authority) so callers that rely
 * on the legacy full rebuild keep their eager path.
 */
export function shouldMaintainDynamicSpatialHash(state) {
  return checkDynamicSpatialHashGate(state).rebuild;
}

function shouldUsePickupSpatialQuery(state, pickups, collectors) {
  return hasActiveSpatialHash(state && state.spatialHash) &&
    pickups.length * collectors.length >= PICKUP_SPATIAL_PAIR_THRESHOLD;
}

function isLivePickup(e) {
  return !!(e && e.alive && e.collides && e.type === 'pickup' && e.pos);
}

function isPickupCollector(e) {
  return !!(e && e.alive && e.collides && (e.type === 'ship' || e.type === 'drone') && e.pos);
}

function maxLivePickupRadius(pickups) {
  let radius = 0;
  for (const pk of pickups) {
    if (isLivePickup(pk) && (pk.radius || 0) > radius) radius = pk.radius || 0;
  }
  return radius;
}

function maxLiveCollectorRadius(collectors) {
  let radius = 0;
  for (const col of collectors) {
    if (isPickupCollector(col) && (col.radius || 0) > radius) radius = col.radius || 0;
  }
  return radius;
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
  if (!simCoreFlag('lazySg02Snapshot')) {
    // Legacy shape: headless realms publish every tick unless explicitly opted out.
    if (typeof window === 'undefined') return !(runtime && runtime.publishSg02Snapshot === false);
    return !!(runtime && runtime.publishSg02Snapshot === true)
      || window.__SF_PUBLISH_SG02_SNAPSHOT__ === true;
  }
  // E2: default OFF in both realms. The snapshot is a verification view; a host that needs it
  // per tick opts in explicitly (`runtime.publishSg02Snapshot = true` or the window flag), while
  // `snapshotSimState` reads the lazy provider installed beside it.
  if (typeof window === 'undefined') return !!(runtime && runtime.publishSg02Snapshot === true);
  return !!(runtime && runtime.publishSg02Snapshot === true)
    || window.__SF_PUBLISH_SG02_SNAPSHOT__ === true;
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
  if (index && index.__spacefaceEntityIndexV1 && index.movables) return index.movables;
  return (state && state.entityList) || [];
}

function spatialCellSpanChanged(hash, entity, nextX, nextZ) {
  if (!hash || !entity || !entity.pos) return true;
  const cell = Number.isFinite(hash.cell) && hash.cell > 0 ? hash.cell : 64;
  const radius = entity.radius || 0;
  const beforeX0 = Math.floor((entity.pos.x - radius) / cell);
  const beforeX1 = Math.floor((entity.pos.x + radius) / cell);
  const beforeZ0 = Math.floor((entity.pos.z - radius) / cell);
  const beforeZ1 = Math.floor((entity.pos.z + radius) / cell);
  const afterX0 = Math.floor((nextX - radius) / cell);
  const afterX1 = Math.floor((nextX + radius) / cell);
  const afterZ0 = Math.floor((nextZ - radius) / cell);
  const afterZ1 = Math.floor((nextZ + radius) / cell);
  return beforeX0 !== afterX0 || beforeX1 !== afterX1 || beforeZ0 !== afterZ0 || beforeZ1 !== afterZ1;
}

function createDeferredSg02CombatPhysicsPort(host) {
  const owner = () => host && host._sg02;
  // B3 (SF_PHYS_CORE=1): a body flying in the crowd core takes impulses and yaw kicks there; a
  // request that needs its native record (a line, a settle) hands it back to the owner first.
  const cored = (id) => {
    const flight = host && host._coreFlight;
    return !!flight && flight.set.count > 0 && flight.set.has(id) && !!owner();
  };
  return Object.freeze({
    applyImpulse(input) {
      if (input && cored(input.entityId)) return host._coreFlightImpulse(input);
      const runtime = owner();
      return runtime ? runtime.applyImpulse(input) : false;
    },
    settlePassiveBody(input) {
      if (input && cored(input.entityId)) host._coreFlightHandBack(input.entityId);
      const runtime = owner();
      return runtime ? runtime.settlePassiveBody(input) : false;
    },
    applyTorqueImpulse(input) {
      if (input && cored(input.entityId)) return host._coreFlightTorque(input);
      const runtime = owner();
      return runtime ? runtime.applyTorqueImpulse(input) : false;
    },
    createAttachment(input) {
      if (input && cored(input.ownerId)) host._coreFlightHandBack(input.ownerId);
      if (input && cored(input.targetId)) host._coreFlightHandBack(input.targetId);
      const runtime = owner();
      return runtime ? runtime.createAttachment(input) : false;
    },
    setAttachmentReel(input) {
      const runtime = owner();
      return runtime ? runtime.setAttachmentReel(input) : false;
    },
    cutAttachment(input) {
      const runtime = owner();
      return runtime ? runtime.cutAttachment(input) : false;
    },
    sampleSolidContacts(entityId, options) {
      const runtime = owner();
      return runtime ? runtime.sampleSolidContacts(entityId, options) : [];
    },
    getAttachmentTelemetry(input) {
      const runtime = owner();
      return runtime ? runtime.getAttachmentTelemetry(input) : null;
    },
  });
}

// ---- B3 core flight: state, bounds and the command membrane --------------------------------
const CORE_KEEP = 0;            // the owner's body this pass, untouched
const CORE_STAY_IF_CLEAR = 1;   // a core body: stays out of Rapier unless the near test finds a solid
const CORE_TAKE_IF_CLEAR = 2;   // a Rapier body on its recheck tick: the core takes it if clear
const CORE_RETURN = 3;          // a core body that must go back to Rapier this pass
// A body the owner stamped as thrown (a moving queued impulse) stays in Rapier for the owner's whole
// thrown window (the bowling-pin rule reads the stamp only inside it), so the stamp is always the
// owner's own and a body that leaves carries none that could still matter.
const CORE_THROW_HOLD_TICKS = Math.max(1, Math.round(SWARM_FEEL_PROFILE.contact.thrownProvenanceS * 60));
// The owner's pose-resync threshold (sg02DynamicBodyOwner POSE_RESYNC_EPS2) and yaw-rate ceiling.
const CORE_POSE_RESYNC_EPS2 = 1e-4;
const CORE_SANE_MAX_YAW_RATE = 6.0;

function createCoreFlightState() {
  let seen = new Uint8Array(64);
  let dec = new Int8Array(64);
  let qOf = new Int32Array(64);
  const cf = {
    set: new FreeFlightSet(32),
    roster: [],
    takes: [],
    returns: [],
    restore: [],
    attitude: new Map(),
    bound: new Set(),
    jsNear: null,
    stepWorld: null,
    stepDt: 0,
    stepShape: { substeps: 1, h: 0 },
    taken: 0,
    returned: 0,
    seenRows(n) {
      if (seen.length < n) seen = new Uint8Array(n * 2);
      seen.fill(0, 0, n);
      return seen;
    },
    dropUnseen() {
      const set = cf.set;
      for (let r = set.count - 1; r >= 0; r--) if (seen[r] !== 1) set.remove(r);
    },
    decisions(n) { if (dec.length < n) dec = new Int8Array(n * 2); return dec; },
    queryIndex(n) { if (qOf.length < n) qOf = new Int32Array(n * 2); return qOf; },
    nearFor(need) {
      const core = freeFlightCore();
      if (core !== null && core.near.capacity >= need) return core.near;
      if (!cf.jsNear || cf.jsNear.capacity < need) cf.jsNear = createNearTable(Math.max(64, need * 2));
      return cf.jsNear;
    },
  };
  return cf;
}

function finiteNumber(value) {
  return Number.isFinite(value) ? value : 0;
}

function coreMaterialOf(spec) {
  return PHYSICS_MATERIALS[(spec && spec.material) || 'default'] || PHYSICS_MATERIALS.default;
}

/** The angular damping the owner gives the body's Rapier desc (contact override over the material). */
function coreAngularDamping(spec) {
  const contact = spec && spec.contact;
  const d = contact && contact.angularDamping != null ? contact.angularDamping : coreMaterialOf(spec).angularDamping;
  return d > 0 ? d : 0;
}

function coreRecheckKey(id) {
  if (typeof id === 'number') return id >>> 0;
  const text = String(id);
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (Math.imul(h, 31) + text.charCodeAt(i)) >>> 0;
  return h;
}

// A conservative reach for a moving solid: its body radius, the outer reach of its collision
// proxy, or a craft capsule's length. Cached per body revision.
const CORE_RADIUS_CACHE = new WeakMap();
function coreDynamicRadius(e, spec) {
  const radius = +e.radius || 0;
  const cached = CORE_RADIUS_CACHE.get(e);
  if (cached && cached.spec === spec && cached.radius === radius && cached.body === e.physicsBody) return cached.r;
  let manifest = null;
  try { manifest = resolveCollisionProxyManifest(e); } catch { manifest = null; }
  let r = Math.max(spec.radius, radius);
  if (manifest) {
    try {
      r = Math.max(r, finiteNumber(proxyOuterRadiusWu(manifest, e)),
        Array.isArray(manifest.compactHull) ? finiteNumber(projectileProxyRadius(e, manifest)) : 0);
    } catch { r *= 2; }
  } else if (spec.shape === 'capsule' || e.type === 'ship' || e.type === 'drone') {
    const com = spec.centerOfMass || {};
    r = r * 1.5 + Math.hypot(finiteNumber(com.x), finiteNumber(com.z));
  }
  CORE_RADIUS_CACHE.set(e, { spec, radius, body: e.physicsBody, r });
  return r;
}

// A fixed solid's world box (statics by their boxes): the AABB of its proxy primitives and hull,
// or its ball. Cached per pose.
const CORE_STATIC_CACHE = new WeakMap();
function coreStaticBounds(s, spec) {
  const px = +s.pos.x || 0, pz = +s.pos.z || 0, rot = s.rot, radius = +s.radius || 0;
  let b = CORE_STATIC_CACHE.get(s);
  if (b && b.px === px && b.pz === pz && b.rot === rot && b.spec === spec && b.radius === radius && b.body === s.physicsBody) return b;
  if (!b) { b = { px: 0, pz: 0, rot: 0, spec: null, radius: 0, body: null, cx: 0, cz: 0, hx: 0, hz: 0, rr: 0 }; CORE_STATIC_CACHE.set(s, b); }
  b.px = px; b.pz = pz; b.rot = rot; b.spec = spec; b.radius = radius; b.body = s.physicsBody;
  let manifest = null;
  try { manifest = resolveCollisionProxyManifest(s); } catch { manifest = null; }
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  const grow = (a0, a1, c0, c1) => { if (a0 < x0) x0 = a0; if (a1 > x1) x1 = a1; if (c0 < z0) z0 = c0; if (c1 > z1) z1 = c1; };
  if (manifest) {
    try {
      for (const p of proxyWorldPrimitives(s, manifest)) {
        if (p.kind === 'circle') grow(p.x - p.r, p.x + p.r, p.z - p.r, p.z + p.r);
        else if (p.kind === 'capsule') grow(Math.min(p.ax, p.bx) - p.r, Math.max(p.ax, p.bx) + p.r, Math.min(p.az, p.bz) - p.r, Math.max(p.az, p.bz) + p.r);
        else {
          const c = Math.abs(Math.cos(p.rot)), si = Math.abs(Math.sin(p.rot));
          const ex = c * p.hx + si * p.hz, ez = si * p.hx + c * p.hz;
          grow(p.x - ex, p.x + ex, p.z - ez, p.z + ez);
        }
      }
      if (Array.isArray(manifest.compactHull)) {
        const r = finiteNumber(projectileProxyRadius(s, manifest));
        grow(px - r, px + r, pz - r, pz + r);
      }
    } catch { x0 = Infinity; }
  }
  if (!(x0 <= x1 && z0 <= z1) || !Number.isFinite(x0 + x1 + z0 + z1)) {
    b.cx = px; b.cz = pz; b.hx = 0; b.hz = 0; b.rr = Math.max(spec.radius, radius) * (spec.shape === 'capsule' ? 1.5 : 1);
  } else {
    b.cx = (x0 + x1) * 0.5; b.cz = (z0 + z1) * 0.5; b.hx = (x1 - x0) * 0.5; b.hz = (z1 - z0) * 0.5; b.rr = 0;
  }
  return b;
}

/** The owner's pose resync: a gameplay move (or a bounce) rebuilds the body from the entity. */
function coreFlightResync(set, row, e) {
  const dx = (+e.pos.x || 0) - set.pubX[row];
  const dz = (+e.pos.z || 0) - set.pubZ[row];
  if (dx * dx + dz * dz <= CORE_POSE_RESYNC_EPS2) return;
  const c = set.cols;
  c.vx[row] = Math.fround(+e.vel.x || 0);
  c.vz[row] = Math.fround(+e.vel.z || 0);
  c.wy[row] = Math.fround(-Math.max(-CORE_SANE_MAX_YAW_RATE, Math.min(CORE_SANE_MAX_YAW_RATE, +e.angVel || 0)));
  set.resyncAttitude(row);
  set.pubX[row] = +e.pos.x || 0;
  set.pubZ[row] = +e.pos.z || 0;
}

/** A command a free body can take in the core: no control, no body response, no moving impulse. */
function coreCommandFlies(command) {
  if (command.control) return false;
  const response = command.bodyResponse;
  if (response && (response.massScale !== 1 || response.inertiaScale !== 1)) return false;
  for (const j of command.impulses) {
    if (finiteNumber(j && j.x) !== 0 || finiteNumber(j && j.z) !== 0) return false;
  }
  return true;
}

function copyEvidenceVector(v) {
  const out = { x: finiteNumber(v && v.x), y: finiteNumber(v && v.y), z: finiteNumber(v && v.z) };
  if (v && 'provenance' in v) out.provenance = v.provenance;
  if (v && 'tick' in v) out.tick = v.tick;
  if (v && 'kind' in v) out.kind = v.kind;
  if (v && v.externalEffect) { out.externalEffect = true; out.externalProtected = v.externalProtected === true; }
  return out;
}

/** Put a consumed command back on the membrane, values copied first (re-arming recycles them). */
function requeuePhysicsCommand(entity, command) {
  const c = command.control;
  const control = c ? {
    mode: c.mode, source: c.source, maxSpeed: c.maxSpeed,
    force: { x: c.force.x, y: c.force.y, z: c.force.z },
    torque: { x: c.torque.x, y: c.torque.y, z: c.torque.z },
    authority: c.authority ? { ...c.authority } : undefined,
  } : null;
  const impulses = command.impulses.map(copyEvidenceVector);
  const torques = command.torqueImpulses.map(copyEvidenceVector);
  const r = command.bodyResponse;
  const response = r ? { massScale: r.massScale, inertiaScale: r.inertiaScale } : null;
  if (control) writePhysicsControl(entity, control);
  for (const j of impulses) queuePhysicsImpulse(entity, j, j);
  for (const t of torques) queuePhysicsTorqueImpulse(entity, t, t);
  if (response) writePhysicsBodyResponse(entity, response);
}

/** Read a take candidate's membrane before its record goes; null keeps it in Rapier (re-queued). */
function coreFlightTakeCommand(e, owner) {
  const command = consumePhysicsCommand(e);
  const cont = consumeProjectileContinuation(e);
  if (command && !coreCommandFlies(command)) {
    requeuePhysicsCommand(e, command);
    if (cont) coreOwnerApplyContinuation(owner, e, cont);
    return null;
  }
  const torques = [];
  if (command) for (const t of command.torqueImpulses) torques.push(copyEvidenceVector(t));
  return { entity: e, spec: resolvePhysicsBodySpec(e), torques, cont, q: coreOwnerAttitude(owner, e) };
}

/** The owner kept the record after all: give it the membrane it would have read. */
function coreFlightRefuseTake(owner, take) {
  for (const t of take.torques) queuePhysicsTorqueImpulse(take.entity, t, t);
  if (take.cont) coreOwnerApplyContinuation(owner, take.entity, take.cont);
}

function coreFlightApplyTake(set, row, take) {
  for (const t of take.torques) if (t.y !== 0) set.yawKick(row, t.y);
  if (take.cont) {
    set.cols.vx[row] = Math.fround(finiteNumber(take.cont.velocity && take.cont.velocity.x));
    set.cols.vz[row] = Math.fround(finiteNumber(take.cont.velocity && take.cont.velocity.z));
  }
}

// ---- B3 owner adapter: the only reads of SG-02 owner internals for core flight --------------
// records, attachments, _suspendedAttachments, _pendingNativeRebuilds, _deferredMintEntities,
// _floorLaw, _frameOrigin, fixedDt, tick, world.integrationParameters, _syncRecord,
// _applyProjectileContinuation, and record fields spec, entity, body (rotation() read; setRotation and
// setAngvel on a freshly minted returning body), _preStepYawDirty/_preStepYawTrusted, floorBody,
// _tumbleMaterial, _tumbling, bodyResponseMassScale, bodyResponseInertiaScale, _impulseStampTick.
function coreOwnerFloorLaw(owner) {
  return owner._floorLaw != null;
}

function coreOwnerOrigin(owner) {
  return owner._frameOrigin;
}

/** Ids of every body a line, a suspended line, a pending rebuild or a deferred mint binds. */
function coreOwnerBoundIds(owner, state, out) {
  out.clear();
  for (const a of owner.attachments.values()) { out.add(a.ownerId); out.add(a.targetId); }
  if (owner._suspendedAttachments) {
    for (const held of owner._suspendedAttachments.values()) {
      if (held.owner) out.add(held.owner.id);
      if (held.target) out.add(held.target.id);
      if (held.attachment) { out.add(held.attachment.ownerId); out.add(held.attachment.targetId); }
    }
  }
  if (owner._pendingNativeRebuilds) for (const id of owner._pendingNativeRebuilds.keys()) out.add(id);
  if (owner._deferredMintEntities) for (const id of owner._deferredMintEntities.keys()) out.add(id);
  const byId = state.combat && state.combat.attachments && state.combat.attachments.byId;
  if (byId) {
    for (const key in byId) {
      const a = byId[key];
      if (a) { out.add(a.ownerId); out.add(a.targetId); }
    }
  }
  return out;
}

/** The record-level half of the free rule, read off the body's current Rapier record. */
function coreOwnerRecordFree(owner, e, ownerTick) {
  const rec = owner.records.get(e.id);
  if (!rec || rec.entity !== e || !rec.body || !rec.spec || rec.spec.dynamic !== true) return false;
  if (rec.floorBody === true || rec._tumbleMaterial === true || rec._tumbling === true) return false;
  if ((rec.bodyResponseMassScale ?? 1) !== 1 || (rec.bodyResponseInertiaScale ?? 1) !== 1) return false;
  const stamp = rec._impulseStampTick;
  return !(Number.isSafeInteger(stamp) && ownerTick - stamp < CORE_THROW_HOLD_TICKS);
}

/** The f32 attitude of the body's current Rapier record (a planar body: y and w), or null. */
function coreOwnerAttitude(owner, e) {
  const rec = owner.records.get(e.id);
  if (!rec || rec.entity !== e || !rec.body || typeof rec.body.rotation !== 'function') return null;
  const q = rec.body.rotation();
  if (!q || q.x !== 0 || q.z !== 0 || !Number.isFinite(q.y) || !Number.isFinite(q.w)) return null;
  return { y: q.y, w: q.w };
}

/**
 * A body just minted back from the core resumes the exact f32 attitude and yaw rate it flew with
 * (the mint rebuilt them from entity.rot and a clamped angVel, one rounding off). Only on a record
 * whose pre-step yaw has not been captured yet, so no cached yaw goes stale.
 */
function coreOwnerResumeAttitude(owner, e, qy, qw, wy) {
  const rec = owner.records.get(e.id);
  if (!rec || rec.entity !== e || !rec.body || rec._preStepYawDirty !== true || rec._preStepYawTrusted === true) return;
  if (typeof rec.body.setRotation !== 'function' || typeof rec.body.setAngvel !== 'function') return;
  rec.body.setRotation({ x: 0, y: qy, z: 0, w: qw }, true);
  rec.body.setAngvel({ x: 0, y: wy, z: 0 }, true);
}

function coreOwnerHolds(owner, e) {
  const rec = owner.records.get(e.id);
  return !!rec && rec.entity === e;
}

/** Mint (or rebind) the body's record now, unbudgeted, from the entity's pose and motion. */
function coreOwnerMint(owner, e, spec) {
  return owner._syncRecord(e, spec, e.id, true);
}

function coreOwnerApplyContinuation(owner, e, cont) {
  const rec = owner.records.get(e.id);
  if (rec && rec.entity === e) owner._applyProjectileContinuation(rec, cont);
}

/** Substeps and substep length of the owner's world (read once per world). */
function coreOwnerStepShape(owner, cf) {
  if (cf.stepWorld !== owner.world || cf.stepDt !== owner.fixedDt) {
    const params = owner.world.integrationParameters;
    const substeps = params && Number.isInteger(params.numSolverIterations) && params.numSolverIterations >= 1
      ? params.numSolverIterations : 1;
    cf.stepShape.substeps = substeps;
    cf.stepShape.h = Math.fround(Math.fround(owner.fixedDt) / substeps);
    cf.stepWorld = owner.world;
    cf.stepDt = owner.fixedDt;
  }
  return cf.stepShape;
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

function shouldStartBroadphasePairSearch(e) {
  return e.type !== 'station' && e.type !== 'asteroid' && e.type !== 'wreck' && e.type !== 'pickup';
}

/**
 * The approach unit vector and contact normal a projectile:hit payload publishes. Shared with
 * the surface-contact receipt seams (sweepProjectiles / resolvePair) so the physics-issued
 * receipt carries exactly the values the payload publishes (PQ-133.04).
 */
function projectileContactFrame(proj, target, pos) {
  const velocityX = Number(proj.vel && proj.vel.x);
  const velocityZ = Number(proj.vel && proj.vel.z);
  const rotation = Number(proj.rot) || 0;
  const vx = Number.isFinite(velocityX) ? velocityX : Math.cos(rotation);
  const vz = Number.isFinite(velocityZ) ? velocityZ : Math.sin(rotation);
  const speed = Math.hypot(vx, vz) || 1;
  const approach = { x: vx / speed, z: vz / speed };
  let nx = target && target.pos ? Number(pos.x) - Number(target.pos.x) : -approach.x;
  let nz = target && target.pos ? Number(pos.z) - Number(target.pos.z) : -approach.z;
  const normalLength = Math.hypot(nx, nz);
  if (normalLength > 1e-8) {
    nx /= normalLength;
    nz /= normalLength;
  } else {
    nx = -approach.x;
    nz = -approach.z;
  }
  return { approach, normal: { x: nx, z: nz } };
}

function foundryBankPlateProxy(target) {
  if (target?.physicsBody?.collisionProxyManifest?.id !== 'foundry:bank-plate') return false;
  if (target?.data?.roomOwner === 'survival-arena' && target?.data?.roomKind === 'plate') return true;
  return target?.data?.swarmFortify?.deviceId === 'reflector_fin';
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
  const frame = projectileContactFrame(proj, target, pos);
  if (foundryBankPlateProxy(target) && !(target.shield > 0) && receipt?.normal) {
    frame.normal = { x: receipt.normal.x, z: receipt.normal.z };
  }
  const payload = {
    targetId,
    projectileId: proj.id,
    projectileVelocity: { x:vx,z:vz },
    targetVelocity: target?.vel ? { x:target.vel.x,z:target.vel.z } : null,
    ownerId: proj.ownerId,
    damage: pd.damage || 0,
    damageType: pd.damageType || 'kinetic',
    pos,
    approach: frame.approach,
    normal: frame.normal,
  };
  if (receipt) payload.receipt = receipt;
  if (pd.weaponId != null) payload.weaponId = pd.weaponId;
  if (pd.damagePacket) payload.damagePacket = cloneDamagePacketWithHit(pd.damagePacket, pos, frame.approach, frame.normal);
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
      pos: { x: Number(pos.x) || 0, z: Number(pos.z) || 0 },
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
    pos: { x: pk.pos.x, z: pk.pos.z },
    ...(d.worldSiteId ? { worldSiteId: d.worldSiteId, worldSitePayloadId: d.worldSitePayloadId } : {}),
    ...(d.richLotSource ? { richLotSource: d.richLotSource } : {}),
  };
  bus.emit('pickup:collected', payload);
  return payload;
}

// A body that never declared a mass (a spawner or test double that skipped it) reads as 1:
// Math.max(0.1, undefined) is NaN, and that NaN rode pushApart/impulse into position and velocity.
// An explicit Infinity still reads as immovable (1/Infinity = 0).
function invMass(e) {
  if (e.type === 'station' || e.type === 'asteroid') return 0;
  const mass = e.mass == null ? NaN : Number(e.mass);
  return 1 / Math.max(0.1, Number.isNaN(mass) ? 1 : mass);
}

function materialFor(e) {
  return COLLISION_MATERIALS[e.type] || DEFAULT_MATERIAL;
}

function createPairMaterialRecord() {
  return {
    push: DEFAULT_MATERIAL.push,
    restitution: DEFAULT_MATERIAL.restitution,
    tangentDamping: DEFAULT_MATERIAL.tangentDamping,
    impactScale: DEFAULT_MATERIAL.impactScale,
  };
}

function pairMaterialInto(out, a, b) {
  const ma = materialFor(a);
  const mb = materialFor(b);
  out.push = Math.min(ma.push, mb.push);
  out.restitution = Math.min(ma.restitution, mb.restitution);
  out.tangentDamping = Math.max(ma.tangentDamping, mb.tangentDamping);
  out.impactScale = Math.min(ma.impactScale, mb.impactScale);
  return out;
}

function applySurfaceResponse(e, nx, nz, material) {
  const rel = e.vel.x * nx + e.vel.z * nz;
  if (rel < 0) {
    e.vel.x -= nx * rel * (1 + material.restitution);
    e.vel.z -= nz * rel * (1 + material.restitution);
  }
  if (material.tangentDamping > 0) {
    const vt = e.vel.x * -nz + e.vel.z * nx;
    e.vel.x += nz * vt * material.tangentDamping;
    e.vel.z -= nx * vt * material.tangentDamping;
  }
}

function fallbackContactNormalInto(a, b, out) {
  const aIsLo = a.id < b.id;
  const lo = aIsLo ? a : b;
  const hi = aIsLo ? b : a;
  const rvx = ((hi.vel && hi.vel.x) || 0) - ((lo.vel && lo.vel.x) || 0);
  const rvz = ((hi.vel && hi.vel.z) || 0) - ((lo.vel && lo.vel.z) || 0);
  const rv2 = rvx * rvx + rvz * rvz;
  let nx = 1, nz = 0;
  if (rv2 > DEGENERATE_SEP2) {
    const inv = 1 / Math.sqrt(rv2);
    nx = rvx * inv;
    nz = rvz * inv;
  }
  if (!aIsLo) {
    nx = -nx;
    nz = -nz;
  }
  out.x = nx;
  out.z = nz;
  return out;
}

function contactNormalInto(a, b, dist, dx, dz, out) {
  const n2 = dx * dx + dz * dz;
  if (n2 <= DEGENERATE_SEP2) return fallbackContactNormalInto(a, b, out);
  out.x = dx / dist;
  out.z = dz / dist;
  return out;
}

function pushApart(a, b, dist, dx, dz, scale) {
  const pen = (a.radius + b.radius) - dist;
  if (pen <= 0) return;
  const ima = invMass(a), imb = invMass(b);
  const tot = ima + imb;
  if (tot === 0) return;
  const n = contactNormalInto(a, b, dist, dx, dz, _contactNormalScratch);
  const nx = n.x, nz = n.z;
  const push = pen * scale;
  a.pos.x -= nx * push * (ima / tot); a.pos.z -= nz * push * (ima / tot);
  b.pos.x += nx * push * (imb / tot); b.pos.z += nz * push * (imb / tot);
}

function impulse(a, b, nx, nz, material) {
  const ima = invMass(a), imb = invMass(b);
  const tot = ima + imb;
  if (tot === 0) return 0;
  const rvx = b.vel.x - a.vel.x, rvz = b.vel.z - a.vel.z;
  const relN = rvx * nx + rvz * nz;
  if (relN > 0) return 0;
  const j = -(1 + material.restitution) * relN / tot;
  a.vel.x -= j * nx * ima; a.vel.z -= j * nz * ima;
  b.vel.x += j * nx * imb; b.vel.z += j * nz * imb;
  if (material.tangentDamping > 0) {
    const tx = -nz, tz = nx;
    const relT = rvx * tx + rvz * tz;
    const jt = -relT * material.tangentDamping / tot;
    a.vel.x -= jt * tx * ima; a.vel.z -= jt * tz * ima;
    b.vel.x += jt * tx * imb; b.vel.z += jt * tz * imb;
  }
  return Math.abs(j);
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
  return payload === _impactPayload ? snapshotImpactPayload(payload) : undefined;
}
// Optional measurement channels are deliberately NOT owned by the retained literal: an
// unmeasured receipt field must stay a hole on the wire. `emitPhysicsImpact` writes the
// key only when a finite value lands and deletes it otherwise, so neither a ghost key
// nor a prior contact's measured value can leak into the emit.
const _impactPayload = {
  consequenceKernelVersion: 1,
  backend: 'custom',
  tick: 0,
  aId: null,
  bId: null,
  pairKey: '',
  dp: 0,
  trauma: 0,
  impulse: 0,
  playerInvolved: false,
  playerCaused: false,
  playerDeltaV: 0,
  causalActorId: null,
  pos: { x: 0, z: 0 },
  normal: { x: 0, z: 0 },
};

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
function emitPhysicsImpact(bus, state, a, b, impulseMag, material, pos, options = {}) {
  if (!bus || typeof bus.emit !== 'function') return 0;
  if (bus.setPayloadSnapshot) bus.setPayloadSnapshot('physics:impact', snapshotImpactPayload);
  const dp = Math.max(0, finiteOrZero(impulseMag) * Math.max(0, finiteOrZero(material && material.impactScale) || 1));
  if (!(dp > 0)) return 0;
  const playerId = state && state.playerId;
  const playerInvolved = playerId != null && (a.id === playerId || b.id === playerId);
  let playerDeltaV = 0;
  if (playerInvolved) {
    const player = a.id === playerId ? a : b;
    playerDeltaV = dp / Math.max(0.1, finiteOrZero(player && player.mass) || 1);
  }
  const ctx = _impactTraumaCtx;
  ctx.mode = state && state.mode || 'flight';
  ctx.playerDeltaV = playerDeltaV;
  ctx.feelDeltaV = options.preSolveClosingSpeed;
  ctx.preSolveClosingSpeed = options.preSolveClosingSpeed;
  ctx.playerContact = playerInvolved;
  const trauma = traumaFromContact(dp, ctx);
  // audio/vfx/hud each used to re-derive the same `min\0max` pair string per emit to dedupe;
  // the interned key is allocated once per unordered pair and reused by every consumer.
  const aKey = String(a.id);
  const bKey = String(b.id);
  const payload = _impactPayload;
  payload.backend = String(options.backend || 'custom');
  payload.tick = Number.isFinite(options.tick) ? Math.max(0, Math.trunc(options.tick)) : Math.max(0, Math.trunc(state && state.tick || 0));
  payload.aId = a.id;
  payload.bId = b.id;
  payload.pairKey = impactPairKeyFor(aKey, bKey);
  payload.dp = dp;
  payload.trauma = trauma;
  payload.impulse = finiteOrZero(impulseMag);
  payload.playerInvolved = playerInvolved;
  payload.playerCaused = options.playerCaused === true;
  payload.playerDeltaV = playerDeltaV;
  payload.causalActorId = options.causalActorId == null ? null : options.causalActorId;
  const payloadPos = payload.pos;
  payloadPos.x = finiteOrZero(pos && pos.x);
  payloadPos.z = finiteOrZero(pos && pos.z);
  const payloadNormal = payload.normal;
  const normX = finiteOrZero(options.normal && options.normal.x);
  const normZ = finiteOrZero(options.normal && options.normal.z);
  const normLen = Math.hypot(normX, normZ);
  if (normLen > 1e-9) {
    payloadNormal.x = normX / normLen;
    payloadNormal.z = normZ / normLen;
  } else {
    payloadNormal.x = 0;
    payloadNormal.z = 0;
  }
  // Every receipt field is rewritten each emit — an unmeasured channel loses its key so a
  // prior contact's measured value can leak neither as a stale number nor as a ghost field.
  setOptionalImpactChannel(payload, 'aGeneration', options.aGeneration);
  setOptionalImpactChannel(payload, 'bGeneration', options.bGeneration);
  setOptionalImpactChannel(payload, 'preSolveClosingSpeed', options.preSolveClosingSpeed);
  setOptionalImpactChannel(payload, 'appliedPlayerDeltaV', options.appliedPlayerDeltaV);
  // PQ-137.11 owner receipts. Emitted only when the authority measured them, so a missing field
  // stays a hole rather than becoming a confident zero.
  setOptionalImpactChannel(payload, 'solverPlayerHeadingRad', options.solverPlayerHeadingRad);
  setOptionalImpactChannel(payload, 'solverPlayerYawRateKick', options.solverPlayerYawRateKick);
  setOptionalImpactChannel(payload, 'solverPlayerCourseRad', options.solverPlayerCourseRad);
  setOptionalImpactChannel(payload, 'appliedPlayerHeadingRad', options.appliedPlayerHeadingRad);
  setOptionalImpactChannel(payload, 'appliedPlayerCourseRad', options.appliedPlayerCourseRad);
  const impactProfile = options.impactProfile;
  if (options.presentationOnly === true) {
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

// An unmeasured channel is a hole, not an undefined value: key presence on the wire is the
// contract (`'solverPlayerHeadingRad' in payload` must be false when nothing was measured),
// and deleting the leftover key is also what stops a prior emit's number leaking forward.
function setOptionalImpactChannel(payload, key, value) {
  if (Number.isFinite(value)) payload[key] = value;
  else delete payload[key];
}

function directContactImpactOptions(out, state, a, b, nx, nz) {
  out.tick = Math.max(0, Math.trunc(state && state.tick || 0));
  out.normal.x = nx;
  out.normal.z = nz;
  out.causalActorId = directContactCausalActorId(
    a.id,
    b.id,
    a.vel && a.vel.x,
    a.vel && a.vel.z,
    b.vel && b.vel.x,
    b.vel && b.vel.z,
    nx,
    nz,
  );
  // Always rewrite the scratch field so a prior pair cannot leak into this emit.
  out.preSolveClosingSpeed = preSolveRadialClosingSpeed(
    a.vel && a.vel.x,
    a.vel && a.vel.z,
    b.vel && b.vel.x,
    b.vel && b.vel.z,
    finiteOrZero(b.pos && b.pos.x) - finiteOrZero(a.pos && a.pos.x),
    finiteOrZero(b.pos && b.pos.z) - finiteOrZero(a.pos && a.pos.z),
  );
  return out;
}

function finiteOrZero(value) {
  return Number.isFinite(value) ? value : 0;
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
  return out;
}

function previousPosInto(out, e, dt) {
  if (e.prevPos && Number.isFinite(e.prevPos.x) && Number.isFinite(e.prevPos.z)) return e.prevPos;
  out.x = e.pos.x - ((e.vel && e.vel.x) || 0) * dt;
  out.z = e.pos.z - ((e.vel && e.vel.z) || 0) * dt;
  return out;
}

function closestPointOnSegmentInto(out, start, end, point) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const len2 = dx * dx + dz * dz;
  const t = len2 > 1e-9
    ? clamp01(((point.x - start.x) * dx + (point.z - start.z) * dz) / len2)
    : 0;
  out.x = start.x + dx * t;
  out.z = start.z + dz * t;
  out.distance = Math.hypot(out.x - point.x, out.z - point.z);
  return out;
}

function segmentDirection(start, end) {
  const dx = end.x - start.x;
  const dz = end.z - start.z;
  const length = Math.hypot(dx, dz);
  return length > 1e-9 ? { x: dx / length, z: dz / length } : { x: 0, z: 0 };
}

function projectileSweepLimitInto(out, projectile, start, end) {
  const data = projectile && projectile.data || {};
  const origin = data.spawnPos || data.origin || null;
  const maxDistance = projectileTravelLimit(data);
  if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.z) || !(maxDistance > 0)) {
    out.x = end.x;
    out.z = end.z;
    out.expired = false;
    return true;
  }
  const sx = start.x - origin.x;
  const sz = start.z - origin.z;
  const ex = end.x - origin.x;
  const ez = end.z - origin.z;
  const max2 = maxDistance * maxDistance;
  if (sx * sx + sz * sz >= max2) return false;
  if (ex * ex + ez * ez <= max2) {
    out.x = end.x;
    out.z = end.z;
    out.expired = false;
    return true;
  }

  const dx = ex - sx;
  const dz = ez - sz;
  const a = dx * dx + dz * dz;
  if (a <= 1e-9) return false;
  const b = 2 * (sx * dx + sz * dz);
  const c = sx * sx + sz * sz - max2;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return false;
  const root = Math.sqrt(disc);
  const t0 = (-b - root) / (2 * a);
  const t1 = (-b + root) / (2 * a);
  const t = t0 >= 0 && t0 <= 1 ? t0 : (t1 >= 0 && t1 <= 1 ? t1 : 1);
  out.x = start.x + (end.x - start.x) * t;
  out.z = start.z + (end.z - start.z) * t;
  out.expired = true;
  return true;
}

function segmentCircleHitInto(out, start, end, center, radius) {
  const sx = start.x, sz = start.z;
  const ex = end.x, ez = end.z;
  const dx = ex - sx, dz = ez - sz;
  const len2 = dx * dx + dz * dz;
  if (len2 <= 0.000001) {
    const ox = sx - center.x, oz = sz - center.z;
    const d = Math.hypot(ox, oz) || 0.0001;
    if (d > radius) {
      out.hit = false;
      return false;
    }
    out.hit = true;
    out.t = 0;
    out.x = sx;
    out.z = sz;
    out.nx = ox / d;
    out.nz = oz / d;
    return true;
  }
  const relX = sx - center.x;
  const relZ = sz - center.z;
  const r2 = radius * radius;
  const startDist2 = relX * relX + relZ * relZ;
  if (startDist2 <= r2) {
    const d = Math.sqrt(startDist2);
    const len = Math.sqrt(len2);
    const nx = d > 0.0001 ? relX / d : -dx / len;
    const nz = d > 0.0001 ? relZ / d : -dz / len;
    out.hit = true;
    out.t = 0;
    out.x = center.x + nx * radius;
    out.z = center.z + nz * radius;
    out.nx = nx;
    out.nz = nz;
    return true;
  }

  const b = 2 * (relX * dx + relZ * dz);
  const c = startDist2 - r2;
  const disc = b * b - 4 * len2 * c;
  if (disc < 0) {
    out.hit = false;
    return false;
  }

  const sqrtDisc = Math.sqrt(disc);
  const invDenom = 1 / (2 * len2);
  let t = (-b - sqrtDisc) * invDenom;
  if (t < 0 || t > 1) {
    t = (-b + sqrtDisc) * invDenom;
    if (t < 0 || t > 1) {
      out.hit = false;
      return false;
    }
  }

  const x = sx + dx * t;
  const z = sz + dz * t;
  const ox = x - center.x, oz = z - center.z;
  const d = Math.hypot(ox, oz) || 0.0001;
  const nx = ox / d, nz = oz / d;
  out.hit = true;
  out.t = t;
  out.x = center.x + nx * radius;
  out.z = center.z + nz * radius;
  out.nx = nx;
  out.nz = nz;
  return true;
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

// FLOOR-GRAVITY-1: the live arena's floor law with the hall's anchor and extents, or null. The
// Foundry's law applies only inside a live Foundry Swarm run with its hall fixed, and only while
// the floorGravity switch is on; every other place (open space) has no law.
const FLOOR_LAW_CACHE = new WeakMap();
export function resolveArenaFloorLaw(state) {
  if (!simCoreFlag('floorGravity')) return null;
  const hall = activeFoundryHall(state);
  if (!hall || !hall.at) return null;
  const base = arenaFloorLawFor(state.run && state.run.arenaId);
  if (!base) return null;
  const cached = FLOOR_LAW_CACHE.get(hall);
  if (cached && cached.base === base) return cached.law;
  const law = Object.freeze({ ...base, floorTopY: hall.floorTopY ?? base.floorTopY,
    at: Object.freeze({ x: hall.at.x, z: hall.at.z }), halfX: hall.halfX, halfZ: hall.halfZ });
  FLOOR_LAW_CACHE.set(hall, { base, law });
  return law;
}
