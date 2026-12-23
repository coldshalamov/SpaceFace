import { exportBodyRecords, rebuildWorldFromEntities, rebuildWorldFromEntitiesSteps, commitNativeOwner } from './physics/bodySave.js';
export { SG02_BODY_RECORDS_SCHEMA_VERSION, normalizePhysicsSavePayload } from './physics/bodySave.js';
import { consumeSaucerVelocity } from './physicsAuthority.js';
import { isFixedRoomWall } from './entityQuery.js';
import { planarProxyPrismHalfHeight, planarProxyObbHalfHeight } from './planarProxyGeometry.js';
import { mergeConvexPlanarFan } from './convexPlanarFan.js';
export { planarProxyPrismHalfHeight, planarProxyObbHalfHeight } from './planarProxyGeometry.js';
// SG-02 dynamic body owner.
//
// The same authority powers the focused laboratory checks and the explicit production
// `rapier-dynamic` backend. Flight/combat write membrane commands; this owner consumes them,
// steps real Rapier dynamic bodies, and mirrors the post-solve state back to entities.

import {
  RowKinematics, ROW_FLAG_POSE_KNOWN, POST_STRIDE, POST_HAS, POST_P_DIRTY,
  POST_V_DIRTY, POST_W_DIRTY, POST_Q_DIRTY, POST_Q_READ, ROSTER_CCD, ROSTER_FLOOR, ROSTER_WORKFLEET,
} from './physicsBodyTable.js';
import {
  BODY_ANGVEL, BODY_LINVEL, BODY_ROTATION, BODY_TRANSLATION,
  PLANAR_VX, PLANAR_VZ, PLANAR_WX, PLANAR_WY, PLANAR_WZ,
  bodyTranslation, bodyRotation, bodyLinvel, bodyAngvel,
  setBodyTranslation, setBodyRotation, setBodyLinvel, setBodyAngvel,
  applyBodyImpulse, applyBodyTorqueImpulse, setBodyNextKinematicTranslation, setBodyType,
  wakeBody, sleepBody,
} from './rapierBodyIO.js';
import { ColumnVec3 } from './transformTable.js';
import {
  consumeAnchoredPhysicsImpulse, hasPendingAnchoredPhysicsImpulse, anchoredPhysicsImpulseRevision,
  queuePhysicsImpulse, prepareExternalPhysicsImpulse,
  consumePhysicsCommand,
  takeConsumedPhysicsControlReceipt,
  consumeProjectileContinuation,
  markPhysicsBodyNativeFailure,
  clearPhysicsBodyNativeFailure,
  physicsBodyNativeReady,
  measureThrusterAuthority,
  resolvePhysicsBodySpec,
  capturePhysicsTelemetry,
  capturePhysicsTelemetryLazy,
} from './physicsAuthority.js';
import {
  MAX_PROXY_PRIMITIVES,
  expandProxyPrimitives,
  isCompoundSkinDynamicEligible,
  proxyScaleFor,
  resolveCollisionProxyManifest,
} from '../data/collisionProxyManifests.js';
import { isAnchoredPhysicalBody } from './physicalResponse.js';
import { resolveCraftProportions } from './craftProportions.js';
import { frameToGlobal, globalToFrame } from './coordinates.js';
import { occupantGenerationOf } from './entity.js';
import { loadRapierCompatRuntime } from './rapierCompatRuntime.js';
import { observeAppliedImpulse, observeContact, journalFor } from '../combat/stuntEvidence.js';
import { observeAppliedSurfaceTorque } from '../combat/stuntProjectileEvidence.js';
import { getSimStepProfiler, nowNs } from './simStepProfiler.js';
import { SIM_TIER } from '../world/activityClassification.js';
import { dressingDirtyYawRowsForLayer } from '../world/solidDressing.js';
import {
  createAttachment, setAttachmentReel, cutAttachment, getAttachmentTelemetry, applyAttachmentSprings,
  linkAttachment, unlinkAttachment, parkRecordAttachments, resumeSuspendedAttachments, localAnchorFromWorld,
} from './physics/attachmentSprings.js';
import {
  mayRapierIslandSleep, checkRestingInputs, refreshBodySleepPolicy, sleepingRecordSkipsCpu,
  wakeSleepingBody, restoreSleepingRows, stampPublishedSleep, stampIslandSleep,
  prepareRestoredSleep, wakeLoads, wakeSweptContacts,
} from './physics/sleepPolicy.js';
import {
  SG02_DYNAMIC_BODY_OWNER_SCHEMA_VERSION, SG02_DYNAMIC_BODY_OWNER_DT, STEP_PLAYER, STEP_FLOOR, STEP_PREDICTED,
  STEP_TUMBLING, STEP_HELM_LOCKED, STEP_SAUCER, STEP_DEFER_TELEMETRY, SNAPSHOT_SCALARS, boundedYawRate,
  recordBelongsToPriorLife, resetBodyForces, effectiveMass, velocityAtPointInto, writeEntityVelFromBody,
  recordTakesOffCentreImpulse, floorBodyPointAtHeight, yawFromQuat, zero3, positive, clamp, finite,
  SANE_MAX_YAW_RATE, _vecWriteScratch, _quatWriteScratch, quatFromYawInto, cachePreStepAngular,
  closePreStepAngular, openPreStepYaw, cachePreStepYaw, closePreStepYaw, invalidatePreStepYaw, vector3,
  quatFromYaw, compareIds, wrapAngle, coincidentSpineForCollider, spineFromShape, floorBodyInertia,
} from './physics/bodyRecord.js';
import {
  HELM_LOCKED_TYPES, TUMBLE_RICOCHET_MIN_CLOSING, contactMaterialFor, contactAngularDamping, applyColliderContactMaterial,
  computeCollisionGroups, configureContactEvents, normalizePlanarDirection,
} from './physics/contactResponse.js';
import {
  floorLawLooseEligible, floorSpawnY, floorSpawnQuat, buildFloorBodyColliderDesc,
  buildKeelColliderDesc, launchFloorThrow, flyLevelOnRelease, endFloorThrow, boundFloorBodyMotion, applyFloorLift,
} from './physics/floorLaw.js';
import {
  freeNativeHandles, initializeSg02NativeWorld, retireSg02Bodies, normalizeFrameOriginSeq,
} from './sg02NativeWorldLifecycle.js';

export {
  SG02_CONTACT_FORCE_EVENT_THRESHOLD_N, PLAYER_CONTACT_RESPONSE_FRACTION, PLAYER_CONTACT_MAX_CRUISE_FRACTION,
  PLAYER_CONTACT_EVENT_BRIDGE_TICKS, PLAYER_CONTACT_ACTIVITY_EPSILON, directContactCausalActorId, preSolveRadialClosingSpeed,
} from './physics/contactResponse.js';
export { SG02_DYNAMIC_BODY_OWNER_SCHEMA_VERSION, SG02_DYNAMIC_BODY_OWNER_DT };
export { mayRapierIslandSleep, shouldSkipSleepingKinematics } from './physics/sleepPolicy.js';
export { SG02_DYNAMIC_BODY_OWNER_QUANTUM } from './sg02NativeWorldLifecycle.js';
const POSE_RESYNC_EPS2 = 1e-4;
// Post-solve readback masks (rapierBodyIO.js): every awake body, and the player with its rotation.
const POST_READ_BODY = BODY_TRANSLATION | BODY_LINVEL | BODY_ANGVEL;
const POST_READ_PLAYER = POST_READ_BODY | BODY_ROTATION;
const KIN_VIEW_FIELD = Object.freeze({ kinX: 'x', kinZ: 'z', kinVx: 'vx', kinVz: 'vz', kinYaw: 'yaw', kinWy: 'wy' });
// Read-only contact observations are issued by this owner, never by gameplay proximity tests.
const ISSUED_SOLID_CONTACTS = new WeakMap();
export function isNativeSolidContact(value, source = null, target = null) {
  const issued=value&&ISSUED_SOLID_CONTACTS.get(value);
  return !!issued && issued.owner.world===issued.world && issued.owner.tick===value.nativeTick
    && issued.owner.records.get(value.sourceId)===issued.sourceRecord
    && issued.owner.records.get(value.targetId)===issued.targetRecord
    && issued.sourceRecord.entity===issued.source && issued.targetRecord.entity===issued.target
    && (!source || source===issued.source) && (!target || target===issued.target);
}

const REELED_ATTACHMENT_REPLAY_QUANTUM = 1e-7;
const MAX_OWNER_SUBSTEPS = 64;
// Coincident-center guard: a Rapier narrow phase on nearly-concentric collider centers
// degenerates to a ~10^6-unit penetration and the step teleports both bodies — co-created
// spawns land on it deterministically (the aftermath wreck and the manifest payload both spawn
// at victim.pos; the A4 witnessed-kill run flung the pair ±0.76/1.74 MWU at seed 4242).
// The measured concentric window is ~±1.5-2 WU, but the degenerate region around a CAPSULE
// partner is its whole spine segment: a candidate center within ~2 WU of the spine has no
// unique closest feature and the stiffened Package D solver detonates on it even after the
// old ±2.5 slot. The guard therefore climbs the +x ladder until the candidate's center clears
// every partner spine (past the cap centres by EPS_AXIAL) or leaves the spine cylinder
// radially. The nudged pair still overlaps into an ordinary, non-degenerate contact.
const COINCIDENT_SPAWN_BAND = 2.0;           // radial coincidence window, WU
const COINCIDENT_SPAWN_AXIAL_EPS = 2.0;      // extra WU past each spine end (cap-centre window)
const COINCIDENT_SPAWN_NUDGE = 2.5;          // WU per ladder step
const COINCIDENT_SPAWN_MAX_NUDGES = 64;      // 160 WU of pile; a fuller pile keeps the walked slot
// Kill-wave smoothing (burst-scaled WASM mint/remove cost): a destroyed hull mints
// 2-5 WASM objects (body + colliders) synchronously inside syncFromEntityLayers, and the
// mirrored removals run in the same pass. These budgets cap the EXPENSIVE op — a real
// createRigidBody / removeRigidBody call — per sync pass. Pooled retire/reuse bypasses the
// budget entirely (setEnabled(false/true) is cheap). An entity whose mint is deferred is
// already logically alive; its body arrives on a later pass — the same deferral the
// codebase already accepts for recordBelongsToPriorLife / attachment-held removals.
// Bodies awaiting disposal are disabled and removed from the authoritative maps.
export const SG02_SYNC_NATIVE_MINT_BUDGET = 12;     // fresh WASM bodies minted per sync pass
export const SG02_SYNC_NATIVE_REMOVE_BUDGET = 8;    // non-pooled WASM bodies freed per sync pass
// Pool bucket granularity for collider geometry. Reuse always re-asserts the exact
// authored dimensions on the collider, so the bucket only trades pool hit rate for a
// couple of cheap setter calls — never for a different collision shape.
const BODY_POOL_RADIUS_QUANTUM = 0.5;        // WU
// Keep a few waves of reuse slots across collider contracts. Eight full buckets cover
// more than five cohorts of Swarm's 38 live ships and 8 arena wrecks. Bodies beyond
// either ceiling use normal budgeted disposal.
const SG02_BODY_POOL_PER_KEY = 32;
const SG02_BODY_POOL_CAPACITY = 256;
// Where a retired body waits: far above the flight plane, which no live body leaves by more than a
// room's height, each at a height of its own so that two of them never touch.
const PARKED_BASE_Y = 1e5;
const PARKED_SPACING = 4096;                 // WU
const PARKED_PLACES = 4096;
// Sentinel returned by _createRecord when the per-sync mint budget is exhausted and the
// caller opted into deferral. The entity stays logically alive and retries next sync.
const BODY_MINT_DEFERRED = Symbol('sg02.bodyMintDeferred');
// Four immediate attempts bound ordinary debris/ship rebuild churn. The player gets the same
// first rung, then an exponential deterministic back-off (fixed-step ticks, never wall time)
// capped at one second before the owner admits the hull is unmintable and physics routes the
// ordinary ship-lost flow. Eight attempts reach that admission in about two seconds worst-case.
const NATIVE_BODY_REBUILD_ATTEMPTS = 4;
const PLAYER_NATIVE_BODY_REBUILD_ATTEMPTS = 8;
const PLAYER_NATIVE_BODY_REBUILD_BACKOFF_CAP_TICKS = 60;
function nativeBodyRebuildAttemptLimit(entity) {
  return entity && entity.isPlayer === true ? PLAYER_NATIVE_BODY_REBUILD_ATTEMPTS : NATIVE_BODY_REBUILD_ATTEMPTS;
}
function playerNativeBodyRebuildGapTicks(attempts) {
  if (attempts <= 1) return 1;
  return Math.min(PLAYER_NATIVE_BODY_REBUILD_BACKOFF_CAP_TICKS, 2 ** Math.min(6, attempts - 1));
}
const ISOLATED_NATIVE_ALLOCATION_FAILURES = new WeakSet();
function markIsolatedNativeAllocationFailure(error) {
  if ((typeof error === 'object' && error !== null) || typeof error === 'function') {
    ISOLATED_NATIVE_ALLOCATION_FAILURES.add(error);
  }
}
function isIsolatedNativeAllocationFailure(error) {
  return ISOLATED_NATIVE_ALLOCATION_FAILURES.has(error);
}
// A WebAssembly trap (Rust panic, out-of-bounds) aborts the solver module part-way through a
// mutation, so the world's arenas and the binding's borrow state can be torn. That is a broken
// runtime, never one bad body: it is never quarantined and retried.
function isNativeModuleTrap(error) {
  return typeof WebAssembly !== 'undefined' && typeof WebAssembly.RuntimeError === 'function'
    && error instanceof WebAssembly.RuntimeError;
}

// Failure bookkeeping must survive the same malformed accessor that made construction fail:
// reading physicsBody or collisionProxyManifest directly here would rethrow before quarantine.
function nativeBodyFailureContract(entity) {
  let body = null;
  try {
    const authored = entity ? entity.physicsBody : null;
    body = authored && typeof authored === 'object' ? authored : null;
  } catch { body = null; }
  let proxy;
  try { proxy = body?.collisionProxyManifest; }
  catch { proxy = undefined; }
  let revision;
  try { revision = body?.revision; }
  catch { revision = undefined; }
  return { body, proxy, revision };
}

export async function createSg02DynamicBodyOwner(options = {}) {
  const RAPIER = options.RAPIER || await loadRapierCompat();
  return new Sg02DynamicBodyOwner(RAPIER, options);
}

export function createSg02CombatPhysicsPort(owner) {
  if (!owner || typeof owner.applyImpulse !== 'function') {
    throw new Error('SG-02 combat physics port requires a dynamic body owner');
  }
  return Object.freeze({
    applyImpulse(input) { return owner.applyImpulse(input); },
    settlePassiveBody(input) { return typeof owner.settlePassiveBody === 'function' ? owner.settlePassiveBody(input) : false; },
    applyTorqueImpulse(input) { return owner.applyTorqueImpulse(input); },
    createAttachment(input, targetToAdmit) { return owner.createAttachment(input, targetToAdmit); },
    setAttachmentReel(input) { return owner.setAttachmentReel(input); },
    cutAttachment(input) { return owner.cutAttachment(input); },
    getAttachmentTelemetry(input) { return owner.getAttachmentTelemetry(input); },
    sampleSolidContacts(entityId, options) { return owner.sampleSolidContacts(entityId, options); },
  });
}

export class Sg02DynamicBodyOwner {
  constructor(RAPIER, options = {}) {
    if (!RAPIER || !RAPIER.World) throw new Error('SG-02 dynamic body owner requires Rapier');
    this.RAPIER = RAPIER;
    this.world = new RAPIER.World({ x: 0, y: 0, z: 0 });
    try { this._initializeWorld(RAPIER, options); }
    catch (error) {
      freeNativeHandles(this);
      throw error;
    }
    // World pose change-list bindings: the transform world the owner last drained and a
    // one-shot full-reseed mark for rebase, load, slot loss and journal overflow.
    this._poseWorld = null;
    this._poseReseed = false;
    this._worldPoseDrained = 0;
    this._worldPoseResynced = 0;
    this._posePendingRows = [];
    this._parkedPlace = 0;
  }

  _initializeWorld(RAPIER, options) {
    initializeSg02NativeWorld(this, RAPIER, options, Sg02DynamicBodyOwner.prototype._createRecord);
  }

  getFrameOrigin() { return this._frameOrigin; }
  getFrameOriginSeq() { return this._frameOriginSeq; }

  committedBodyPose(entity, state) {
    const commit = this._bodyPlugins.custody.completedTail(this);
    if (!commit || commit.nativeTick !== this.tick || this._workPoseFrameTick !== this.tick
      || !Number.isSafeInteger(state?.tick) || state.tick < commit.canonicalTick
      || state.tick - commit.canonicalTick > 2) return null;

    const origin = state.world?.frameOrigin;
    if (normalizeFrameOriginSeq(state.world?.frameOriginSeq) !== this._frameOriginSeq
      || (origin?.x ?? 0) !== this._frameOrigin.x || (origin?.z ?? 0) !== this._frameOrigin.z) return null;

    const life = occupantGenerationOf(entity);
    if (!entity || entity.alive === false || entity.physicsBody === false
      || life == null || state.entities?.get(entity.id) !== entity || !physicsBodyNativeReady(entity)) return null;
    const rec = this.records.get(entity.id);
    if (rec?.entity !== entity || rec._poseLife !== life || !rec.body) return null;

    try {
      const body = rec.body;
      if (this.world.getRigidBody(body.handle) !== body || !body.isEnabled()) return null;
      // A current sleep skip can stand in for readback only while Rapier still reports sleep.
      if (rec.spec.dynamic && rec._postStepReadTick !== this.tick
        && !(rec._postStepSleepSkip && body.isSleeping())) return null;
      const p = rec.mount || bodyTranslation(body);
      const v = bodyLinvel(body);
      const rot = rec.mount ? rec.mount.yaw : yawFromQuat(bodyRotation(body));
      const x = p.x + this._frameOrigin.x, z = p.z + this._frameOrigin.z;
      if (![x, z, v.x, v.z, rot].every(Number.isFinite)) return null;
      return { pos: { x, z }, vel: { x: v.x, z: v.z }, rot };
    } catch {
      return null;
    }
  }

  setFrameOrigin(origin, seq) {
    if (!this._bodyPlugins.custody.mutationReady(this)) return false;
    const nx = finite(origin && origin.x);
    const nz = finite(origin && origin.z);
    const nseq = normalizeFrameOriginSeq(seq);
    if (this._frameOrigin.x === nx && this._frameOrigin.z === nz && this._frameOriginSeq === nseq) return false;
    this._workPoseFrameTick = -1;
    this._frameOrigin.x = nx;
    this._frameOrigin.z = nz;
    this._frameOriginSeq = nseq;
    this._diagnostics.frameOriginSeq = nseq;
    this._reprojectAllBodiesToFrame();
    // A rebase changes every body's frame-local pose; reseed the bindings once after it.
    this._poseReseed = true;
    if (this._floorStatic) this.floorPhysics.placeFloorStatic();
    return true;
  }

  /** Ask the next sync pass to reconcile every binding once through the reference pose path. */
  reseedWorldPoseBindings() { this._poseReseed = true; }

  /**
   * Drain the world's pose change list immediately before native sync. Each listed slot is
   * resolved by transform world, bound entity, occupant generation and slot to the owner's
   * record; only a displaced tracked body reaches the reference resync (origin + resync
   * epsilon), so an unchanged resting body pays no pose read or comparison. A stale slot,
   * lost binding or journal overflow asks for one full reseed instead.
   */
  drainWorldPoseChanges(state) {
    const transforms = state && state.transforms;
    if (!transforms || typeof transforms.drainPoseChanges !== 'function') {
      this._poseWorld = null;
      return 0;
    }
    if (this._poseWorld !== transforms) {
      // A new transform world (first sync or a load that replaced its table): reseed once.
      this._poseWorld = transforms;
      this._poseReseed = true;
    }
    const entities = state.entities;
    const table = this._bodyTable;
    let resolved = 0;
    this._worldPoseResynced = 0;
    const overflow = transforms.drainPoseChanges((slot) => {
      if (!transforms.isLive(slot)) {
        // A listed slot that left the world before it could be resolved: bindings cannot be
        // trusted from the list alone this pass.
        this._poseReseed = true;
        return;
      }
      const id = transforms.entityIds[slot];
      const entity = entities && typeof entities.get === 'function' ? entities.get(id) : null;
      if (!entity || entity.alive === false || entity.physicsBody === false) return;
      const pos = entity.pos;
      if (ColumnVec3.tableOf(pos) !== transforms || ColumnVec3.slotOf(pos) !== slot) {
        this._poseReseed = true;
        return;
      }
      const rec = this.records.get(id);
      if (!rec || rec.entity !== entity || !rec.body || !rec.spec) return;
      const life = occupantGenerationOf(entity);
      if (rec._poseLife !== life || recordBelongsToPriorLife(rec, entity)) return;
      // Only the dynamic roster was compared by the old per-row pose test; in-place static
      // pose handling keeps its static-version reference path.
      if (rec.spec.dynamic !== true) return;
      // Coalesce every write to this body before this sync into one pending reference resync,
      // consumed in the dynamic roster's existing activity order during syncFromEntityLayers.
      const row = table.owns(rec._row, rec) ? rec._row : this._ensureRow(rec);
      resolved++;
      if (table.posePending[row] === 0) {
        table.posePending[row] = 1;
        this._posePendingRows.push(row);
      }
    });
    if (overflow) this._poseReseed = true;
    this._worldPoseDrained = resolved;
    return resolved;
  }

  // Clear any pose-change marks not consumed by a sync pass (removed rows, skipped layers, or
  // an unbudgeted full sync that reconciled every record through the reference path already).
  _clearPosePendingRows() {
    const pending = this._posePendingRows;
    if (pending.length === 0) return;
    const table = this._bodyTable;
    for (let i = 0; i < pending.length; i++) {
      const row = pending[i];
      if (row >= 0 && row < table.capacity) table.posePending[row] = 0;
    }
    pending.length = 0;
  }

  // True when the entity's pose lives in this owner's world transform table at a live slot bound
  // to this entity id. Untracked positions keep the reference compare path.
  _isTrackedWorldPose(entity) {
    const world = this._poseWorld;
    if (!world || !entity) return false;
    const pos = entity.pos;
    if (ColumnVec3.tableOf(pos) !== world) return false;
    const slot = ColumnVec3.slotOf(pos);
    return slot >= 0 && world.isLive(slot) && world.entityIds[slot] === entity.id;
  }

  syncFromEntities(entities = []) {
    if (!this._bodyPlugins.custody.mutationReady(this)) return false;
    this._poseReseed = false;
    this._clearPosePendingRows();
    this._syncSerial++;
    const live = this._liveEntityIds;
    live.clear();
    let count = 0;
    for (const entity of entities) {
      if (!entity || entity.alive === false || entity.physicsBody === false) continue;
      if (entity.type === 'projectile') continue; // flown by physics._integrateProjectiles, never a Rapier body
      if (this._playerNativeRebuildBackedOff(entity)) {
        live.add(entity.id);
        count++;
        continue;
      }
      let spec = null;
      try {
        spec = resolvePhysicsBodySpec(entity);
      } catch (error) {
        if (isNativeModuleTrap(error)) throw error;
        live.add(entity.id);
        count++;
        this._queuePreEngineSpecFailure(entity, error);
        continue;
      }
      if (!spec || !(spec.radius > 0)) continue;
      live.add(entity.id);
      count++;
      this._syncRecord(entity, spec);
    }

    for (const [id, rec] of this.records) {
      if (!live.has(id)) {const world=this.world;this._removeRecord(id, rec, {orchardResidency:true});if(this.world!==world)return false;}
    }
    resumeSuspendedAttachments(this, live);
    this._staticLayerVersion = null;
    this._writeSyncDiagnostics('full', count, 0, 0, -1);
    this._bodyPlugins.afterSync(this);
  }

  /** A scripted teleport of a live body (physics' world:playerRelocated seam): push the entity's
   * pose into its native body now instead of at the next sync, so no step in between can write
   * the body's old pose back over it. False when the entity has no current record here. */
  resyncEntityPose(entity) {
    if (!entity || entity.alive === false || !this._bodyPlugins.custody.mutationReady(this)) return false;
    const rec = this.records.get(entity.id);
    if (!rec || rec.entity !== entity || !rec.body || recordBelongsToPriorLife(rec, entity)) return false;
    return this._maybeResyncBodyPose(rec, entity);
  }

  /**
   * Rebind a restored entity to its existing authoritative body when its saved scalar kinematics
   * still describe that body. A materially different save remains authoritative: the ordinary
   * sync path will resync the body from the restored scalars on the next pass.
   */
  rebindEntity(entity) {
    if (!this._bodyPlugins.custody.mutationReady(this)) return false;
    if (!entity || entity.alive === false) return false;
    const rec = this.records.get(entity.id);
    if (!rec || !rec.spec || !rec.spec.dynamic || !bodyStateMatchesEntity(rec, entity, this._frameOrigin, this._frameScratch)) {
      return false;
    }
    this._bodyTable.activate(rec._row);
    rec.entity = entity;
    rec._poseLife = occupantGenerationOf(entity);
    // A restored entity may have been mutated outside this owner turn. Force the next
    // expected-yaw capture through the native quaternion before trusting the mirror again.
    invalidatePreStepYaw(rec);
    this._syncBodyPlugins(rec);
    if (rec._lines) for (const attachment of rec._lines) {
      if (attachment.owner===rec) {attachment.ownerEntity=entity;attachment.ownerLife=entity.occupantGeneration;}
      if (attachment.target===rec) {attachment.targetEntity=entity;attachment.targetLife=entity.occupantGeneration;}
    }
    this._reboundEntityIds.add(entity.id);
    if (entity.flags) entity.flags.noInterp = false;
    return true;
  }

  exportBodyRecords() { return exportBodyRecords(this); }
  rebuildWorldFromEntities(entities, options) {
    return rebuildWorldFromEntities(this, Sg02DynamicBodyOwner, entities, options);
  }
  rebuildWorldFromEntitiesSteps(entities, options, yieldEvery) {
    return rebuildWorldFromEntitiesSteps(this, Sg02DynamicBodyOwner, entities, options, yieldEvery);
  }
  _commitNativeOwner(candidate, mirrors, options) {
    restoreSleepingRows(candidate, mirrors);
    let result;
    try {
      result = commitNativeOwner(this, candidate, mirrors, options);
    } catch (error) {
      // Publication may already have installed the candidate's world, event
      // queue and records on this live owner before a later hook threw. Detach
      // the candidate's copies of the adopted handles so the rebuild's
      // candidate.dispose() cannot free the world now serving the live owner.
      if (candidate && this.world && candidate.world === this.world) {
        candidate.world = null;
        if (candidate._eventQueue === this._eventQueue) candidate._eventQueue = null;
      }
      throw error;
    }
    // Publication copied the candidate's slots onto this owner by value, so the
    // candidate still aliases the live world and queue. Detach them: after a
    // commit the candidate is dead, and disposing it must not free the adopted
    // world out from under this owner.
    if (candidate && candidate.world === this.world) candidate.world = null;
    if (candidate && candidate._eventQueue === this._eventQueue) candidate._eventQueue = null;
    // Only the committed owner can take over the live entities' command watches.
    this._bodyTable.bindSleepingCommands(this._commandWakes);
    return result;
  }

  // Stepped twin of syncFromEntities: identical mint/removal/resume order, with a
  // yield every `yieldEvery` collider mints so a mature save's rebuild paces across
  // presented beats instead of one atomic WASM-build span inside the veil window.
  *syncFromEntitiesSteps(entities = [], yieldEvery = 16) {
    if (!this._bodyPlugins.custody.mutationReady(this)) return false;
    this._poseReseed = false;
    this._clearPosePendingRows();
    const every = Math.max(1, Math.floor(Number(yieldEvery) || 1));
    this._syncSerial++;
    const live = this._liveEntityIds;
    live.clear();
    let count = 0;
    let minted = 0;
    for (const entity of entities) {
      if (!entity || entity.alive === false || entity.physicsBody === false) continue;
      if (entity.type === 'projectile') continue; // flown by physics._integrateProjectiles, never a Rapier body
      if (this._playerNativeRebuildBackedOff(entity)) {
        live.add(entity.id);
        count++;
        continue;
      }
      let spec = null;
      try {
        spec = resolvePhysicsBodySpec(entity);
      } catch (error) {
        if (isNativeModuleTrap(error)) throw error;
        live.add(entity.id);
        count++;
        this._queuePreEngineSpecFailure(entity, error);
        continue;
      }
      if (!spec || !(spec.radius > 0)) continue;
      live.add(entity.id);
      count++;
      this._syncRecord(entity, spec);
      if (++minted % every === 0) yield;
    }

    for (const [id, rec] of this.records) {
      if (!live.has(id)) {const world=this.world;this._removeRecord(id, rec, {orchardResidency:true});if(this.world!==world)return false;}
    }
    resumeSuspendedAttachments(this, live);
    this._staticLayerVersion = null;
    this._writeSyncDiagnostics('full', count, 0, 0, -1);
    this._bodyPlugins.afterSync(this);
  }

  syncFromEntityLayers(staticEntities = [], dynamicEntities = [], staticVersion = 0, orderedEntities = null, options = null) {
    if (!this._bodyPlugins.custody.mutationReady(this)) return false;
    const poseReseed = this._poseReseed;
    this._poseReseed = false;
    this._syncSerial++;
    // Rows follow the records map: a record swapped or discarded outside the owner (Orchard
    // recovery, Ceres layout staging) gives its row back here. Never true in steady play.
    if (this._bodyTable.count > this.records.size) this._bodyTable.reclaim(this.records);
    // Burst cap: at most SG02_SYNC_NATIVE_* real WASM mint/remove calls this pass. Pooled
    // retire/reuse does not consume either budget. A deferred static mint invalidates
    // the layer version so the next pass retries it.
    this._mintBudget = options?.budgetMints === false ? null : SG02_SYNC_NATIVE_MINT_BUDGET;
    this._removeBudget = SG02_SYNC_NATIVE_REMOVE_BUDGET;
    const sph = getSimStepProfiler();
    const sphOn = sph.active;
    this._syncWork = sphOn ? this._diagnostics : null;
    if (sphOn && this._syncWorkTick !== this.tick) {
      this._syncWorkTick = this.tick;
      this._syncWork.bodyMintsThisTick = 0;
      this._syncWork.bodyRemovalsThisTick = 0;
    }
    for (const rec of this._retiredBodiesPendingDisposal) {
      if (this._removeBudget <= 0) break;
      this._removeBudget--;
      this._disposeRetiredBody(rec);
      this._retiredBodiesPendingDisposal.delete(rec);
    }
    this._deferredStaticLayer = false;
    const version = Math.max(0, Math.trunc(finite(staticVersion)));
    const staticChanged = this._staticLayerVersion !== version;
    const dynamicLive = this._liveDynamicEntityIds;
    dynamicLive.clear();
    let sphT = sphOn ? nowNs() : 0;

    let staticCount = 0;
    if (staticChanged) {
      const staticLive = this._liveStaticEntityIds;
      staticLive.clear();
      const source = orderedEntities || staticEntities;
      for (const entity of source) {
        if (!entity || entity.alive === false || entity.physicsBody === false) continue;
        if (this._playerNativeRebuildBackedOff(entity)) {
          staticLive.add(entity.id);
          continue;
        }
        let spec = null;
        try {
          spec = resolvePhysicsBodySpec(entity);
        } catch (error) {
          if (isNativeModuleTrap(error)) throw error;
          staticLive.add(entity.id);
          this._queuePreEngineSpecFailure(entity, error);
          continue;
        }
        if (!spec || !(spec.radius > 0)) continue;
        if (spec.dynamic) {
          if (orderedEntities) {
            dynamicLive.add(entity.id);
            this._syncRecord(entity, spec);
          }
          continue;
        }
        staticLive.add(entity.id);
        if (this._reuseUnchangedStaticRecord(entity, spec)) continue;
        staticCount++;
        this._syncRecord(entity, spec);
      }
      for (const [id, rec] of this.records) {
        if (!rec.spec.dynamic && !staticLive.has(id)) {
          const world=this.world;this._removeRecord(id, rec, {orchardResidency:true});if(this.world!==world){this._mintBudget=null;this._removeBudget=null;return false;}
        }
      }
      this._staticLayerVersion = this._deferredStaticLayer ? null : version;
      // Every live row was visited above, so a pending yaw is already applied or minted fresh.
      dressingDirtyYawRowsForLayer(staticEntities)?.clear();
      if (sphOn) { sph.record('sg02.syncStatic', nowNs() - sphT); sphT = nowNs(); }
    } else {
      this._syncDirtyStaticYaws(staticEntities);
    }

    let dynamicCount = 0;
    let matchedDynamicRoster = !orderedEntities;
    const requireDynamicMints = options?.requireDynamicMints === true;
    let requiredMissing = null;
    const table = this._bodyTable;
    const serial = this._syncSerial;
    if (dynamicEntities.length > table.rosterByInput.length) {
      const grown = new Int32Array(Math.max(dynamicEntities.length, table.rosterByInput.length * 2));
      grown.set(table.rosterByInput);
      table.rosterByInput = grown;
    }
    const byInput = table.rosterByInput;
    let rosterObjectVisits = 0;
    let liveCount = dynamicLive.size;
    // Resolve once in activity order. A cached row is a hint only: validate it against the
    // current record and occupant before using any columns. Native stepping keeps insertion order.
    for (let index = 0; index < dynamicEntities.length; index++) {
      const entity = dynamicEntities[index];
      if (!entity || entity.alive === false) continue;
      const body = entity.physicsBody;
      const type = entity.type;
      if (body === false || type === 'projectile') continue; // projectiles fly outside Rapier
      const id = entity.id;
      const record = this.records.get(id);
      let row = -1;
      if (!orderedEntities && record !== undefined) {
        const hint = byInput[index];
        if (table.records[hint] === record && table.ids[hint] === id
          && this._rosterRowSettled(table, hint, entity, id, body, type, poseReseed)) {
          if (table.stamp[hint] !== serial && (!dynamicLive.size || !dynamicLive.has(id))) liveCount++;
          table.stamp[hint] = serial;
          dynamicCount++;
          continue;
        }
      }
      if (record !== undefined) {
        rosterObjectVisits++;
        row = record._row;
        // A member record that arrived without a row of its own (swapped in outside the owner)
        // gets one now, its pose unknown until the next live read.
        if (!table.owns(row, record)) row = this._ensureRow(record);
      }
      const live = (row >= 0 && table.stamp[row] === serial) || dynamicLive.has(id);
      // `orderedEntities` preserves canonical cross-layer body creation order when a static
      // version changes. An existing dynamic encountered there has already consumed this tick's
      // authoritative entity object, so visiting it again here only repeats pose/WASM reads.
      if (live && record?.entity === entity) {
        dynamicCount++;
        continue;
      }
      if (this._playerNativeRebuildBackedOff(entity)) {
        if (!live) liveCount++;
        dynamicLive.add(id);
        dynamicCount++;
        continue;
      }
      if (row >= 0 && this._reconcileBoundRosterRow(record, row, entity, id, body, type, poseReseed)) {
        if (!live) liveCount++;
        table.stamp[row] = serial;
        byInput[index] = row;
        dynamicCount++;
        continue;
      }
      let spec = null;
      try {
        spec = resolvePhysicsBodySpec(entity);
      } catch (error) {
        if (isNativeModuleTrap(error)) throw error;
        if (!live) liveCount++;
        dynamicLive.add(id);
        dynamicCount++;
        this._queuePreEngineSpecFailure(entity, error);
        continue;
      }
      if (!spec || !(spec.radius > 0) || !spec.dynamic) continue;
      if (!live) liveCount++;
      dynamicLive.add(id);
      dynamicCount++;
      const reconciled = this._syncRecord(entity, spec, id, requireDynamicMints);
      if (reconciled?.spec.dynamic !== true) {
        matchedDynamicRoster = false;
        if (requireDynamicMints) (requiredMissing ??= []).push(entity);
      } else {
        const row = reconciled._row;
        byInput[index] = row;
        if (reconciled === record) table.stamp[row] = serial;
      }
    }
    // The ordinary activity roster already visited every live dynamic handle.
    // A changed roster uses the ordered sweep. Static bodies are handled by the static version.
    if (!matchedDynamicRoster || liveCount !== this.dynamicRecords.size) {
      for (const [id, rec] of this.records) {
        if (rec.spec.dynamic && !this._dynamicLiveThisPass(id, rec)) {
          const world=this.world;this._removeRecord(id, rec, {orchardResidency:true});if(this.world!==world){this._mintBudget=null;this._removeBudget=null;return false;}
        }
      }
    }
    this._clearPosePendingRows();
    this._diagnostics.rosterObjectVisits = rosterObjectVisits;
    if (sphOn) { sph.record('body.roster', nowNs() - sphT); sphT = nowNs(); }
    resumeSuspendedAttachments(this, { has: (id) => this._dynamicLiveThisPass(id) }, this._liveStaticEntityIds);
    // An entity that died or left the dynamic layer while waiting for its mint is no
    // longer a pending impulse target.
    for (const id of this._deferredMintEntities.keys()) {
      if (!this._dynamicLiveThisPass(id)) this._deferredMintEntities.delete(id);
    }
    // The budgeted pass is closed — a leftover zero must never defer _syncRecord calls
    // arriving through unbudgeted entry points (syncFromEntities, staged twin, tests).
    this._mintBudget = null;
    this._removeBudget = null;
    this._syncWork = null;

    this._writeSyncDiagnostics('layered', 0, staticCount, dynamicCount, version);
    this._bodyPlugins.afterSync(this);
    // A required dynamic body whose isolated allocation failure is already in the rebuild
    // ladder is quarantined, not a sync refusal: the rest of the roster may step without it.
    // Only an unexplained missing record remains fatal here; owner/world mutation fences above
    // still return false because they can corrupt shared native state.
    if (requiredMissing?.some(entity => this._pendingNativeRebuilds.get(entity.id)?.entity !== entity)) return false;
  }

  _rosterRowSettled(table, row, entity, id, body, type, reseed = false) {
    if (!this._rosterBindingMatches(table, row, entity, id, body, type)) return false;
    if (table.resting(row)) checkRestingInputs(table, row, entity);
    const spec = table.rosterSpec[row];
    let proxyId = table.cachedProxyId(row, entity, body, spec);
    if (proxyId === undefined && excludesImplicitRosterProxy(entity, body, type)) proxyId = null;
    if (proxyId !== table.rosterProxyId[row]) return false;
    const rowFlags = table.rosterFlags[row];
    if ((body.collisionProxyManifest != null || (rowFlags & ROSTER_WORKFLEET))
      && !table.workfleetSkippable(row, entity)) return false;
    const flags = entity.flags;
    // Tracked poses changed since the last drain were already fed to Rapier from the world
    // change list before this sync. Only untracked positions and the cheap special-state
    // guards reach the reference path here.
    if (reseed || this._reboundEntityIds.has(id) || flags?.noInterp
      || table.posePending[row] !== 0
      || !table.poseKnown(row) || !this._isTrackedWorldPose(entity)) return false;
    const ccdEnabled = (rowFlags & ROSTER_CCD) !== 0;
    if (spec.ccd && entity.physicsSleeping !== true
      && this.contactResponse.ccdWanted(entity, type, flags, ccdEnabled, (rowFlags & ROSTER_FLOOR) !== 0) !== ccdEnabled) return false;
    return true;
  }

  _rosterBindingMatches(table, row, entity, id, body, type) {
    return !!body && table.entities[row] === entity && table.rosterBody[row] === body
      && table.rosterLife[row] === entity.occupantGeneration && table.rosterType[row] === type
      && table.rosterSpec[row].revision === body.revision
      && !(this._pendingNativeRebuilds.size && this._pendingNativeRebuilds.has(id));
  }

  // A changed bound row may still keep its native body. Preserve the proxy, articulation,
  // resync and CCD argument order for every row that reaches Rapier.
  _reconcileBoundRosterRow(rec, row, entity, id, body, type, reseed = false) {
    const table = this._bodyTable;
    if (rec.entity !== entity || !this._rosterBindingMatches(table, row, entity, id, body, type)) return false;
    if (table.resting(row)) checkRestingInputs(table, row, entity);

    // The ordinary body revision controls the native shape/material contract. Proxy
    // selection can also change with live authored identity (for example a hull swap)
    // without a body revision. The binding above proves entity, body, revision and type; the
    // canonical selector runs again only when the row's key (the resolver's own fast-dynamic
    // compare set) moved, or for bodies outside the resolver's fast-dynamic classes.
    const spec = rec.spec;
    let proxyId = table.cachedProxyId(row, entity, body, spec);
    if (proxyId === undefined) {
      if (excludesImplicitRosterProxy(entity, body, type)) {
        proxyId = null;
        table.captureProxy(row, entity, body, spec, 0, null);
      } else {
        proxyId = proxyIdForEntity(entity, spec);
        // The resolver's slot was validated or recaptured by the call just made.
        const slot = Object.isExtensible(entity) ? entity._collisionProxyResolve : null;
        table.captureProxy(row, entity, body, spec, slot ? slot.fastDynamicKind : 0, proxyId);
      }
    }
    if (proxyId !== rec.proxyId) return false;
    if (this._bodyPlugins.needsSync(table, row, entity, body, rec)) this._syncBodyPlugins(rec);

    // Pose: tracked body displacements came from the world change list before sync. Keep the
    // reference path for untracked positions, an unknown mirror, noInterp and rebound bodies
    // while those writers still invalidate bindings through their own flags.
    const flags = entity.flags;
    let sleeping = entity.physicsSleeping === true;
    const pendingPose = table.posePending[row] !== 0;
    if (this._reboundEntityIds.size !== 0 && this._reboundEntityIds.has(id)) {
      this._reboundEntityIds.delete(id);
      if (pendingPose) table.posePending[row] = 0;
      this._maybeResyncBodyPose(rec, entity, row);
      sleeping = entity.physicsSleeping === true;
    } else if (reseed || pendingPose || flags?.noInterp
      || !table.poseKnown(row) || !this._isTrackedWorldPose(entity)) {
      if (pendingPose) { table.posePending[row] = 0; this._worldPoseResynced++; }
      if (this._maybeResyncBodyPose(rec, entity, row)) sleeping = entity.physicsSleeping === true;
    }
    // CCD gate from the velocity columns (the binding proved the spec dynamic).
    if (spec.ccd && !sleeping) this.contactResponse.ccdGateDecide(rec, entity, type, flags);
    return true;
  }

  // Spinning solid dressing publishes a live yaw for projectile sweeps.
  // Keep its retained collider aligned without translating or reminting it.
  _applySolidDressingYaw(rec, entity, kinRow) {
    if (rec.mount || entity.dressingResident !== true || entity.collides !== true) return;
    const table = this._bodyTable;
    const yaw = finite(entity.rot);
    if (yaw !== table.kinYaw[kinRow] && !this._bodyPlugins.custody.ownsRoot(entity)) {
      setBodyRotation(rec.body, quatFromYawInto(yaw, _quatWriteScratch), true);
      invalidatePreStepYaw(rec);
      table.kinYaw[kinRow] = yaw;
      rec.snapshot[SNAPSHOT_SCALARS].yaw = yaw;
    }
  }

  // O(dirty) path for a static layer whose only change is spinning solid rows: rotate the
  // retained fixed colliders in place. A row with no minted record yet stays pending.
  _syncDirtyStaticYaws(staticEntities) {
    const dirty = dressingDirtyYawRowsForLayer(staticEntities);
    if (!dirty || dirty.size === 0) return;
    for (const row of dirty) {
      if (!row || row.alive === false || row.collides !== true || row.physicsBody === false) {
        dirty.delete(row);
        continue;
      }
      const rec = this.records.get(row.id);
      if (!rec || rec.spec.dynamic || recordBelongsToPriorLife(rec, row)) continue;
      const kinRow = this._ensureRow(rec);
      if (!this._bodyTable.kinKnown(kinRow)) continue;
      this._applySolidDressingYaw(rec, row, kinRow);
      dirty.delete(row);
    }
  }

  _reuseUnchangedStaticRecord(entity, spec) {
    const rec = this.records.get(entity.id);
    if (!rec || rec.spec.dynamic || recordBelongsToPriorLife(rec, entity)
      || !recordMatchesSpec(rec, spec)) return false;
    if (rec.proxyId !== proxyIdForEntity(entity, spec)) return false;
    const kinRow = this._ensureRow(rec);
    const table = this._bodyTable;
    if (!table.kinKnown(kinRow) || (entity.flags && entity.flags.noInterp)) return false;
    const localX = finite(entity.pos && entity.pos.x) - this._frameOrigin.x;
    const localZ = finite(entity.pos && entity.pos.z) - this._frameOrigin.z;
    const dx = localX - finite(table.kinX[kinRow]);
    const dz = localZ - finite(table.kinZ[kinRow]);
    if (dx * dx + dz * dz > POSE_RESYNC_EPS2) return false;
    this._applySolidDressingYaw(rec, entity, kinRow);
    // Keep event/ownership identity current even when a save/rebuild supplied an equivalent
    // replacement object. This mirrors `_syncRecord` without replacing the body.
    this._noteStaticRecoilBinding(rec, entity);
    rec.entity = entity;
    this._syncBodyPlugins(rec);
    return true;
  }

  step(dt = this.fixedDt, simTick = null, options = null) {
    const custody = this._bodyPlugins.custody;
    custody.clearTail(this);
    const fixedDt = this.fixedDt;
    if (!Number.isFinite(fixedDt) || fixedDt <= 0) {
      throw new RangeError(`SG-02 owner step requires a finite positive fixedDt, got ${fixedDt}`);
    }
    const carried = this.accumulator;
    if (!Number.isFinite(carried) || carried < -1e-12) {
      throw new RangeError(
        `SG-02 owner step requires a finite accumulator >= -1e-12, got ${carried}`);
    }
    const prospectiveTotal = carried + Math.min(Math.max(0, finite(dt)), 0.25);
    const estimatedSteps = Math.floor((prospectiveTotal + 1e-12) / fixedDt);
    if (!Number.isSafeInteger(estimatedSteps) || estimatedSteps > MAX_OWNER_SUBSTEPS
        || (estimatedSteps >= 1 && prospectiveTotal - fixedDt === prospectiveTotal)) {
      throw new RangeError(
        `SG-02 owner step cannot progress: accumulator=${carried}, dt=${dt}, fixedDt=${fixedDt}`
        + ` would require ${estimatedSteps} substeps (max ${MAX_OWNER_SUBSTEPS})`);
    }
    const boundary = custody.beginStep(this);
    if(!boundary) return this._stepReport(options);
    this._simTick = Number.isFinite(simTick) ? Math.max(0, Math.trunc(simTick)) : null;
    const canonicalTick=this._simTick;
    this.accumulator = prospectiveTotal;
    let completed=0;
    let publishedSleeping;
    try {
      while (this.accumulator + 1e-12 >= this.fixedDt) {
        publishedSleeping = this._stepFixed();
        // An old stack must never subtract a completed old-world slice from successor debt.
        if (!custody.stepCurrent(this, boundary)) return this._stepReport(options);
        this.accumulator -= this.fixedDt; completed++;
      }
      const commit = custody.finishStep(this, boundary, canonicalTick, completed);
      this._workPoseFrameTick = commit?.nativeTick ?? -1;
      return this._stepReport(options, publishedSleeping);
    } catch (error) {
      custody.cancelStep(this, boundary);
      throw error;
    }
  }

  quantizedSnapshot(options = {}) {
    const records = [];
    for (const rec of this.records.values()) {
      if (options.liveOnly && rec.entity && rec.entity.alive === false) continue;
      records.push(rec);
    }
    return records
      .sort((a, b) => compareIds(a.entity.id, b.entity.id))
      .map((rec) => ({ ...rec.snapshot }));
  }

  _stepReport(options, publishedSleeping) {
    return options?.detailedDiagnostics === false ? this._refreshStepSummary(publishedSleeping) : this.diagnostics();
  }

  _refreshStepSummary(publishedSleeping) {
    const diag = this._diagnostics;
    diag.tick = this.tick;
    diag.fixedDt = this.fixedDt;
    diag.bodies = this.records.size;
    diag.attachments = this.attachments.size;
    diag.suspendedAttachments = this._suspendedAttachments.size;
    diag.pendingNativeRebuilds = this._pendingNativeRebuilds.size;
    diag.dynamicBodies = this.dynamicRecords.size;
    let sleeping = publishedSleeping;
    if (sleeping === undefined) {
      sleeping = 0;
      for (const rec of this.dynamicRecords) {
        if (rec.entity && rec.entity.physicsSleeping === true) sleeping++;
      }
    }
    diag.dynamicSleeping = sleeping;
    diag.lockedPlaneBodies = this.records.size;
    return diag;
  }

  countColliders() {
    let count = 0;
    for (const rec of this.records.values()) {
      count += Array.isArray(rec.colliders) && rec.colliders.length ? rec.colliders.length : 1;
    }
    return count;
  }

  countCcdBodies() {
    let count = 0;
    for (const rec of this.dynamicRecords) {
      if (rec.ccdEnabled) count++;
    }
    return count;
  }

  diagnostics() {
    const diag = this._refreshStepSummary();
    diag.colliders = this.countColliders();
    diag.ccdBodies = this.countCcdBodies();
    return diag;
  }

  dispose() {
    if (!this.world) return;
    // Retirement is best-effort cleanup: the world and event queue are freed
    // regardless (they own the native bodies), and a retire failure is recorded
    // instead of escaping disposal, so disposing twice never throws.
    try { this._retireBodies(); }
    catch { if (this._diagnostics) this._diagnostics.disposeRetireFailed = true; }
    finally { freeNativeHandles(this); }
  }

  _retireBodies() {
    this._sleepHeld.clear();
    this._sleepReeled.clear();
    retireSg02Bodies(this);
  }

  applyImpulse(input = {}) {
    if (!this._bodyPlugins.custody.mutationReady(this)) return false;
    const rec = this.records.get(input.entityId);
    if (!rec) {
      // A budgeted mint can leave a live dynamic entity without a native body for a few
      // passes. Dropping the hit would lose it forever; parking it on the entity command
      // queue replays it against the body the first step after minting — the same channel
      // an impulse queued the ordinary way would have taken.
      const pending = this._deferredMintEntities.get(input.entityId);
      if (pending && pending.alive !== false && pending.physicsBody !== false) {
        return queuePhysicsImpulse(pending, input.impulse, input);
      }
      return false;
    }
    if (!rec.spec.dynamic) {
      // Only anchored moored bodies answer a push through the recoil channel; an
      // ordinary fixed body (a static rock with no anchor) simply refuses.
      if (!isAnchoredPhysicalBody(rec.entity)) return false;
      return queuePhysicsImpulse(rec.entity, input.impulse, input);
    }
    if (recordBelongsToPriorLife(rec, rec.entity)) return false;
    const protectedImpulse = prepareExternalPhysicsImpulse(rec.entity, input.impulse, { ...input, isPlayerTarget: rec.entity.isPlayer === true }, this._simTick);
    if (!protectedImpulse || Math.hypot(protectedImpulse.x, protectedImpulse.z) === 0) return false;
    const impulse = planeForceInto(protectedImpulse, _planeForceScratch);
    const evidenceBefore = journalFor() ? bodyLinvel(rec.body) : null;
    // PQ-137.11 C. A hit may not spin the player's hull (owner ruling; the player is already
    // excluded from tumble and hitstun in tumbleStates.js / collisionConsequences.js). An impulse
    // applied at a point OFF the centre of mass IS an angular impulse: measured 2026-09-05, one
    // `weapon_hit` point impulse took the player from 0 to -13.48 rad/s in the Helios rope cell and
    // from +3.15 to -6.19 rad/s at Lagrange — the entire spin in both runs, from a single hit.
    // The LINEAR impulse is passed through in full: nothing is scaled, damped or clamped. Only the
    // torque arm is dropped, and only for the player.
    if (recordTakesOffCentreImpulse(rec) && input.point && typeof rec.body.applyImpulseAtPoint === 'function') {
      const localPoint = floorBodyPointAtHeight(rec,
        this._globalPointToFrameLocal(input.point, bodyTranslation(rec.body), _vecWriteScratch));
      const maxTorque = Number.isFinite(input.maxTorque) ? Math.max(0, input.maxTorque) : null;
      if (maxTorque != null) {
        const trans = bodyTranslation(rec.body);
        const rx = localPoint.x - trans.x;
        const rz = localPoint.z - trans.z;
        const torqueY = rx * impulse.z - rz * impulse.x;
        const clampedTorqueY = Math.max(-maxTorque, Math.min(maxTorque, torqueY));
        applyBodyImpulse(rec.body, impulse, true);
        if (clampedTorqueY !== 0) {
          applyYawTorqueImpulse(rec, { y: clampedTorqueY }, input);
        }
      } else {
        rec.body.applyImpulseAtPoint(impulse, localPoint, true);
      }
    } else {
      if (input.point) rec._playerOffCentreImpulsesCentred = (rec._playerOffCentreImpulsesCentred || 0) + 1;
      applyBodyImpulse(rec.body, impulse, true);
    }
    if (rec.floorBody === true && this._floorLaw && input.reason !== 'swarm_round_settle') {
      if (rec._floorThrow) endFloorThrow(rec);
      // FLOOR-GRAVITY-1: a hit on a body sitting on the floor kicks it up as well as out (the
      // floor takes the blast's downward half). Bounded, so nothing leaves the hall.
      applyFloorLift(rec, impulse, this._floorLaw);
    }
    if (rec.floorBody === true && this._floorLaw) boundFloorBodyMotion(rec);
    stampIslandSleep(this, rec, false);
    if (evidenceBefore) observeAppliedImpulse(rec.entity, evidenceBefore, bodyLinvel(rec.body), input.provenance, input.tick, input.reason);
    return true;
  }

  /** Boundary-owned passive settling. Native mass includes the live field/body response;
   * publish the impulse result immediately when the boundary runs after this tick's solve. */
  settlePassiveBody(input = {}) {
    if (!this._bodyPlugins.custody.mutationReady(this)) return false;
    let rec = this.records.get(input.entityId);
    const entity = input.entity ?? rec?.entity;
    if (input.reason !== 'swarm_round_settle' || !entity || entity.id !== input.entityId
      || entity.alive === false || entity.isPlayer === true || entity.physicsBody === false
      || (entity.type !== 'asteroid' && entity.type !== 'wreck')
      || (input.occupantGeneration != null && input.occupantGeneration !== entity.occupantGeneration)) return false;
    // New debris may arrive after the preceding physics slot while the public shop is paused.
    // Only the arena's exact current live object may admit that one body at the opening boundary.
    // A detached object or an old occupant must never replace an existing native record here.
    if (input.entity != null && (typeof input.entities?.get !== 'function'
      || input.entities.get(input.entityId) !== entity || (rec && rec.entity !== entity))) return false;
    const minSpeed = Number.isFinite(input.minSpeed) && input.minSpeed >= 0 ? input.minSpeed : 6;
    if (!rec) {
      if (input.entity == null || !Number.isSafeInteger(entity.occupantGeneration) || entity.occupantGeneration < 1
        || input.occupantGeneration !== entity.occupantGeneration
        || Math.hypot(finite(entity.vel?.x), finite(entity.vel?.z)) < minSpeed) return false;
      const spec = resolvePhysicsBodySpec(entity);
      if (!spec?.dynamic || !(spec.radius > 0)) return false;
      rec = this._syncRecord(entity, spec);
    }
    if (!rec?.spec.dynamic) return false;
    const velocity = bodyLinvel(rec.body);
    if (Math.hypot(velocity.x, velocity.z) < minSpeed) return false;
    const mass = rec.body.mass();
    if (!(Number.isFinite(mass) && mass > 0)) return false;
    const applied = this.applyImpulse({ ...input, point: null,
      impulse: { x: -velocity.x * mass, z: -velocity.z * mass } });
    if (!applied) return false;
    writeEntityVelFromBody(rec);
    const snapshot = rec.snapshot[SNAPSHOT_SCALARS];
    snapshot.vx = rec.entity.vel.x;
    snapshot.vz = rec.entity.vel.z;
    this._markPostDirty(rec, POST_V_DIRTY);
    return true;
  }

  applyTorqueImpulse(input = {}) {
    if (!this._bodyPlugins.custody.mutationReady(this)) return false;
    const rec = this.records.get(input.entityId);
    if (rec && recordBelongsToPriorLife(rec, rec.entity)) return false;
    const applied = applyYawTorqueImpulse(rec, input.impulse, input);
    if (applied && finite(input.impulse?.y) !== 0) stampIslandSleep(this, rec, false);
    if (rec && rec.floorBody === true && this._floorLaw) boundFloorBodyMotion(rec);
    return applied;
  }

  // Force and solver contacts are different. A successful manifold read while
  // locating this step's impact proves contact. Zero-force resting pairs and
  // fallback points still need the native narrow phase to distinguish separation.
  hasSolverContact(a, b) {
    const row = this._impactMergeRows.get(a.entity.id)?.get(b.entity.id);
    if (row?.solved && row.receipt.tick === this.tick &&
        ((row.ownedA.rec === a && row.ownedB.rec === b) ||
         (row.ownedA.rec === b && row.ownedB.rec === a))) return true;
    let touching = false;
    const check = manifold => { if (manifold.numSolverContacts() > 0) touching = true; };
    // A direct lookup beats a neighborhood query for simple hulls. For a ship
    // against a compound station, visit only neighbors of the smaller shape.
    if (a.colliders.length === 1 && b.colliders.length === 1) {
      this.world.contactPair(a.colliders[0], b.colliders[0], check);
      return touching;
    }
    const source = a.colliders.length <= b.colliders.length ? a : b;
    const target = source === a ? b : a;
    for (const collider of source.colliders) {
      this.world.contactPairsWith(collider, other => {
        if (!touching && this._colliderOwners.get(other.handle)?.rec === target) {
          this.world.contactPair(collider, other, check);
        }
      });
      if (touching) break;
    }
    return touching;
  }

  drainContactImpacts() {
    if (!this._contactImpacts.length) return [];
    const out = this._contactImpacts.slice();
    this._contactImpacts.length = 0;
    return out;
  }

  /** Current narrow-phase skin contacts for one explicitly observed body. This does not
   * change collision/event thresholds, wake bodies, or retain state in native snapshots. */
  sampleSolidContacts(entityId, { targetId = null, out = [], stats = null } = {}) {
    if (!this.world) return [];
    const source = this.records.get(entityId);
    if (!source || source.entity.alive === false || !Number.isSafeInteger(source.entity.occupantGeneration)
      || source.entity.occupantGeneration < 1 || source.entity.type === 'projectile') return [];
    const rows = out, tick = this._simTick ?? this.tick; rows.length = 0;
    for (let sourceColliderIndex = 0; sourceColliderIndex < source.colliders.length; sourceColliderIndex++) {
      const collider = source.colliders[sourceColliderIndex];
      if (collider.isSensor()) continue;
      if (stats) stats.queriedColliders++;
      this.world.contactPairsWith(collider, other => {
        if (stats) stats.candidatePairs++;
        const target = this._colliderOwners.get(other.handle)?.rec;
        if (!target || target === source || (targetId != null && target.entity.id !== targetId) || other.isSensor() || target.entity.alive === false
          || target.entity.type === 'projectile' || !Number.isSafeInteger(target.entity.occupantGeneration)
          || target.entity.occupantGeneration < 1) return;
        const targetColliderIndex = target.colliders.indexOf(other);
        this.world.contactPair(collider, other, (manifold, flipped) => {
          if (stats) stats.manifolds++;
          const rawNormal = manifold.normal(), sign = flipped ? -1 : 1;
          const normal = normalizePlanarDirection({ x: sign * rawNormal.x, z: sign * rawNormal.z });
          for (let contactIndex = 0; contactIndex < manifold.numContacts(); contactIndex++) {
            const p1 = manifold.localContactPoint1(contactIndex), p2 = manifold.localContactPoint2(contactIndex);
            if (!p1 || !p2 || manifold.contactDist(contactIndex) > .05) continue;
            const a = colliderPoint(collider, flipped ? p2 : p1);
            const b = colliderPoint(other, flipped ? p1 : p2);
            const separation = (b.x-a.x)*normal.x + (b.z-a.z)*normal.z;
            // Structural give may have moved the body since the manifold was solved.
            if (separation > .05) continue;
            const va = velocityAtPointInto(zero3(), source, a), vb = velocityAtPointInto(zero3(), target, b);
            const relativeVelocity = { x: va.x-vb.x, z: va.z-vb.z };
            const row = Object.freeze({ schemaVersion: 1, source: 'rapier-solid-contact', tick,
              nativeTick: this.tick, sourceId: source.entity.id, sourceLife: source.entity.occupantGeneration,
              targetId: target.entity.id, targetLife: target.entity.occupantGeneration,
              sourceColliderIndex, targetColliderIndex, contactIndex,
              sourcePrimitiveId: contactPrimitiveId(source,sourceColliderIndex),
              targetPrimitiveId: contactPrimitiveId(target,targetColliderIndex),
              sourceLocal: Object.freeze(localAnchorFromWorld(source,a)),
              targetLocal: Object.freeze(localAnchorFromWorld(target,b)),
              sourcePoint: Object.freeze({x:a.x+this._frameOrigin.x,z:a.z+this._frameOrigin.z}),
              targetPoint: Object.freeze({x:b.x+this._frameOrigin.x,z:b.z+this._frameOrigin.z}),
              normal: Object.freeze(normal), separation,
              relativeVelocity: Object.freeze(relativeVelocity),
              tangentialSpeed: Math.abs(relativeVelocity.x*-normal.z + relativeVelocity.z*normal.x),
              normalImpulse: Math.max(0,finite(manifold.contactImpulse(contactIndex))),
            });
            ISSUED_SOLID_CONTACTS.set(row,{owner:this,world:this.world,sourceRecord:source,targetRecord:target,
              source:source.entity,target:target.entity}); rows.push(row);
          }
        });
      });
    }
    rows.sort((a,b)=>compareIds(a.targetId,b.targetId)||a.sourceColliderIndex-b.sourceColliderIndex
      ||a.targetColliderIndex-b.targetColliderIndex||a.contactIndex-b.contactIndex);
    return rows;
  }

  createAttachment(input = {}, targetToAdmit = null) { return createAttachment(this, input, targetToAdmit); }
  setAttachmentReel(input = {}) { return setAttachmentReel(this, input); }
  cutAttachment(input = {}) { return cutAttachment(this, input); }
  getAttachmentTelemetry(input = {}) { return getAttachmentTelemetry(this, input); }

  _bodyIn(table) {
    // Only a tow or the pilot's velocity override can change a second time
    // before the solver. Reuse the post-step candidate column until then.
    const deferred = table.giveRows;
    let deferredCount = 0;
    const candidates = this._publishChipCandidates || (this._publishChipCandidates = []);
    let chipCount = 0;
    if (this.floorPhysics.depthBoxes) this.floorPhysics.prepareDepth();
    if (this._restoredSleep) prepareRestoredSleep(this);
    // A queue write can arrive after roster sync or between catch-up substeps.
    // Select the row here. Only the actual command may impart motion (a
    // cancelled control or a neutral stick still leaves the island asleep).
    for (const entity of this._commandWakes) {
      const rec = this.records.get(entity.id);
      if (rec?.entity === entity && !recordBelongsToPriorLife(rec, entity)) table.activate(rec._row);
    }
    this._commandWakes.clear();
    const rows = table.stepRows();
    const count = table.stepCount;
    this._bodyPlugins.step(this, collisionPairsForm);
    let opened = 0;
    try {
      for (let i = 0; i < count; i++) {
        const row = rows[i];
        const rec = table.records[row];
        const entity = rec.entity;
        const carry = entity?.carry;
        const activeCarry = !!carry && (this._simTick == null || this._simTick < carry.expiresTick);
        const held = refreshBodySleepPolicy(this, rec, activeCarry);
        const player = entity?.isPlayer;
        // Classify once in the existing roster walk. Preserve the solver order
        // separately from the id-sorted telemetry rotation, updating only changed slots.
        const chip = publishSlicedBody(rec);
        if (chip) {
          if (candidates[chipCount] !== rec) {
            candidates[chipCount] = rec;
            this._publishChipDirty = true;
          }
          chipCount++;
        }
        table.stepFlags[row] = (player === true ? STEP_PLAYER : 0)
          | (chip ? STEP_DEFER_TELEMETRY : 0)
          | (player ? STEP_SAUCER : 0)
          | (rec.floorBody === true ? STEP_FLOOR : 0)
          | (HELM_LOCKED_TYPES.has(entity?.type) ? STEP_HELM_LOCKED : 0);
        // This cache covers only the command-to-prediction interval. Any direct external torque
        // write before this owner turn remains safe: the first command/impulse path rereads the
        // body when the cache is invalid, then subsequent owner writes update that sample.
        rec._preStepAngularCaptureOpen = true;
        rec._preStepAngularValid = false;
        opened = i + 1;
        openPreStepYaw(rec, table.kinKnown(row) ? table.kinYaw[row] : undefined);
        this._bodyPlugins.stepRecord(this, rec, collisionPairsForm);
        // Only continuous controls and impulse accounting write these vectors.
        // Native accumulators have a separate lifetime across sleeping steps.
        if (rec._forceTotalsDirty) {
          setZero3(rec.appliedForce);
          setZero3(rec.appliedTorque);
          setZero3(rec.controlForce);
          setZero3(rec.controlTorque);
          rec._forceTotalsDirty = false;
        }
        rec._ownedControlReceipt = null;
        rec._ownedControlReceiptTick = -1;
        rec.maxSpeed = Infinity;
        rec._tumbling = false;
        const hook = (activeCarry && carry.pierce > 0) || (entity?._haulScrap && this._simTick <= entity._haulScrap.until)
          ? this.RAPIER.ActiveHooks.FILTER_CONTACT_PAIRS : 0;
        if (rec._carryHook !== hook) {
          for (const collider of rec.colliders) collider.setActiveHooks(hook);
          rec._carryHook = hook;
        }
        const command = consumePhysicsCommand(rec.entity);
        // PQ-133.04: a projectile bounce continuation queued during the previous hit emit lands
        // here, at the start of the next step, before the expected-kinematics capture reads the
        // body — so the bounce rewrite is authoritative motion, never "pure contact response".
        const continuation = consumeProjectileContinuation(rec.entity);
        rec._hadCommand = !!command;
        const asleep = !command && !continuation && sleepingRecordSkipsCpu(this, rec, false);
        if (!asleep) {
          if (rec._forcesDirty === true) resetBodyForces(rec.body);
          rec._forcesDirty = false;
          this.contactResponse.applyBodyResponse(rec, command && command.bodyResponse);
          if (command) {
            const ownedReceipt = takeConsumedPhysicsControlReceipt(rec.entity, command);
            this._applyCommand(rec, command);
            // A receipt belongs to this exact native record/body. The future tick prevents
            // presentation if world.step fails before the force was actually integrated.
            rec._ownedControlReceipt = ownedReceipt;
            rec._ownedControlReceiptTick = ownedReceipt ? this.tick + 1 : -1;
          }
          if (continuation) this._applyProjectileContinuation(rec, continuation);
        }
        const pierce = rec._pendingPierceScale != null && rec._pierceSource === carry;
        if (pierce) {
          const v = bodyLinvel(rec.body), scale = rec._pendingPierceScale;
          setBodyLinvel(rec.body, { x: v.x * scale, y: v.y * scale, z: v.z * scale }, true);
        }
        if (rec._pendingPierceScale != null) {
          rec._pendingPierceScale = null;
          rec._pierceSource = null;
        }
        const bounce = activeCarry && carry.bounce > 0;
        const materialTumble = rec._tumbling || bounce;
        // Crossing from ordinary tumble to fitted bounce (or back) changes
        // restitution even when the pilot never recovered the helm.
        const swap = materialTumble !== (rec._tumbleMaterial === true)
          || (materialTumble && bounce !== (rec._carryBounceMaterial === true));
        rec._carryBounceMaterial = bounce;
        if (swap) {
          this.contactResponse.syncTumbleMaterial(rec, materialTumble);
        }
        if (player || held) {
          deferred[deferredCount++] = row;
        } else if ((asleep && !pierce)
          || ((command || continuation || pierce) && sleepingRecordSkipsCpu(this, rec, false))) {
          closePreStepAngular(rec);
          invalidatePreStepYaw(rec);
          closePreStepYaw(rec);
        } else {
          this._captureExpectedKinematics(rec, row);
          table.stepFlags[row] |= STEP_PREDICTED | (rec._tumbling === true ? STEP_TUMBLING : 0);
        }
      }

      const recoilRecords = this._stepAnchoredRecoil();
      applyAttachmentSprings(this);

      // Apply the alien drive after tow impulses, before the collision solve.
      // The solver must still be able to slide or stop a ship against a wall.
      for (let i = 0; i < deferredCount; i++) {
        const row = deferred[i];
        const rec = table.records[row];
        const command = (table.stepFlags[row] & STEP_SAUCER) ? consumeSaucerVelocity(rec.entity, this._simTick) : null;
        if (command) {
          setBodyLinvel(rec.body, { x: command.x, y: rec.depthBox != null ? bodyLinvel(rec.body).y : 0, z: command.z }, true);
          if (command.haltYaw) {
            setBodyAngvel(rec.body, { x: 0, y: 0, z: 0 }, true);
            cachePreStepAngular(rec, 0, 0, 0);
          }
        }
        // The work between the two passes can wake a body. Only reuse the first
        // native awake result, and only for the same body before the solve.
        if (sleepingRecordSkipsCpu(this, rec, false)) {
          closePreStepAngular(rec);
          invalidatePreStepYaw(rec);
          closePreStepYaw(rec);
          continue;
        }
        this._captureExpectedKinematics(rec, row);
        table.stepFlags[row] |= STEP_PREDICTED | (rec._tumbling === true ? STEP_TUMBLING : 0);
      }

      if (candidates.length !== chipCount) candidates.length = chipCount;
      return recoilRecords;
    } catch (error) {
      // A failed command or prediction must close every pre-solve sample it opened.
      for (let i = 0; i < opened; i++) {
        const rec = table.records[rows[i]];
        closePreStepAngular(rec);
        closePreStepYaw(rec);
      }
      throw error;
    }
  }

  _stepFixed() {
    const table = this._bodyTable;
    if (table.orderDynamicRows(this.dynamicRecords) !== this.dynamicRecords.size) {
      // A replacement record can arrive through native adoption before the layered sync.
      for (const rec of this.dynamicRecords) this._ensureRow(rec);
      table.orderDynamicRows(this.dynamicRecords);
    }
    const sph = getSimStepProfiler();
    const sphOn = sph.active;
    let sphT = sphOn ? nowNs() : 0;
    const recoilRecords = this._bodyIn(table);
    if (sphOn) { sph.record('sg02.preStep', nowNs() - sphT); sphT = nowNs(); }
    let stepReceipts = [];
    this._pierceReceipts.length = 0;
    this._bodyPlugins.custody.beforeSolve(this);
    if (this._eventQueue) {
      this.world.step(this._eventQueue, this._contactHooks);
      if (sphOn) { sph.record('sg02.worldStep', nowNs() - sphT); sphT = nowNs(); }
      stepReceipts = this.contactResponse.captureContactImpacts() || [];
      if (sphOn) { sph.record('sg02.contacts', nowNs() - sphT); sphT = nowNs(); }
    } else {
      this.world.step(undefined, this._contactHooks);
      if (sphOn) { sph.record('sg02.worldStep', nowNs() - sphT); sphT = nowNs(); }
    }
    this._restoredSleep = null;
    for (const receipt of stepReceipts) {
      const a = this.records.get(receipt.aId), b = this.records.get(receipt.bId);
      if (!a || !b || !(a._carryBounceMaterial || b._carryBounceMaterial)) continue;
      // Compound manifolds have already merged. A sliding contact may alternate
      // between compression and separation on adjacent solves. Only rearm after
      // leaving this surface or replacing its occupant.
      const impact = receipt.preSolveClosingSpeed > TUMBLE_RICOCHET_MIN_CLOSING;
      let bank = impact && (!a.spec.dynamic || !b.spec.dynamic);
      if (impact && !bank) {
        const av = bodyLinvel(a.body), bv = bodyLinvel(b.body);
        bank = (bv.x - av.x) * receipt.normal.x + (bv.z - av.z) * receipt.normal.z > 0;
      }
      if (a._carryBounceMaterial) this._spendBank(a.entity.carry, b.entity, bank);
      if (b._carryBounceMaterial) this._spendBank(b.entity.carry, a.entity, bank);
    }
    for (const { rec, receipt } of this._pierceReceipts) {
      // Piercing filtered out the native pair, so there is no solver wake.
      const target = this.records.get(receipt.aId === rec.entity.id ? receipt.bId : receipt.aId);
      if (target?.entity.physicsSleeping) wakeSleepingBody(this, target);
      // Apply the speed cost before the next solve; never restore a solved trajectory.
      rec._pierceSource = rec.entity.carry;
      rec._pendingPierceScale = (rec._pendingPierceScale ?? 1) * 0.8;
      stepReceipts.push(receipt);
    }
    this.tick++;
    return this._bodyOut(table, stepReceipts, recoilRecords, sphOn ? sph : null, sphT);
  }

  // One tiny history per release. A recatch replaces the carry object and
  // retires every exclusion without mutating the entity or the save shape.
  _throwHistory(carry) {
    let history = this._throwContacts.get(carry);
    if (!history) this._throwContacts.set(carry, history = { hits: new WeakMap(), passed: 0 });
    return history;
  }

  _spendBank(carry, surface, bank) {
    if (!(carry?.bounce > 0)) return;
    const { hits } = this._throwHistory(carry);
    const hit = hits.get(surface);
    const life = surface.occupantGeneration;
    if (hit && hit.life === life && hit.tick >= this.tick - 1) {
      hit.tick = this.tick;
    } else if (bank) {
      hits.set(surface, { life, tick: this.tick, struck: this.tick + 1 });
      carry.bounce--;
    }
  }

  // The haul goes through what is left of a ship it broke (noteHaulScrap in combat/haulState.js), and
  // is solid to it again once the time is up and they have parted: never while one is inside the other.
  _passesScrap(body, piece) {
    const scrap = piece._haulScrap;
    if (!scrap || scrap.coreId !== body.id || scrap.coreGen !== (body.occupantGeneration ?? null)
      || scrap.life !== (piece.occupantGeneration ?? null) || this._simTick == null || this._simTick > scrap.until) return false;
    if (this._simTick === scrap.until) scrap.until++;
    return true;
  }

  _filterThrownContact(handleA, handleB) {
    const a = this._colliderOwners.get(handleA)?.rec;
    const b = this._colliderOwners.get(handleB)?.rec;
    if (!a || !b || a === b) return this.RAPIER.SolverFlags.COMPUTE_IMPULSE;
    if (this._passesScrap(a.entity, b.entity) || this._passesScrap(b.entity, a.entity)) return null;
    for (let side = 0; side < 2; side++) {
      const thrown = side ? b : a, target = side ? a : b;
      const carry = thrown.entity?.carry;
      if (!(carry?.pierce > 0) || (this._simTick != null && this._simTick >= carry.expiresTick)
        || !target.spec.dynamic || target.spec.mass > 1.5 * thrown.spec.mass) continue;
      const history = this._throwHistory(carry);
      const hit = history.hits.get(target.entity);
      if (hit?.pierced && hit.life === target.entity.occupantGeneration) return null;
      if (history.passed >= carry.pierce) continue;
      const dx = finite(target.expected?.x, this._kinOf(target, 'kinX')) - finite(thrown.expected?.x, this._kinOf(thrown, 'kinX'));
      const dz = finite(target.expected?.z, this._kinOf(target, 'kinZ')) - finite(thrown.expected?.z, this._kinOf(thrown, 'kinZ'));
      const d = Math.hypot(dx, dz);
      const nx = d > 0 ? dx / d : 1, nz = d > 0 ? dz / d : 0;
      const tv = thrown.expected, ov = target.expected;
      const closing = Math.max(0, (finite(tv?.vx) - finite(ov?.vx)) * nx + (finite(tv?.vz) - finite(ov?.vz)) * nz);
      if (!(closing > 0)) return this.RAPIER.SolverFlags.COMPUTE_IMPULSE;
      history.hits.set(target.entity, { life: target.entity.occupantGeneration, pierced: true });
      history.passed++;
      const first = compareIds(thrown.entity.id, target.entity.id) <= 0;
      const left = first ? thrown : target, right = first ? target : thrown;
      const sign = first ? 1 : -1;
      const massA = thrown.spec.mass, massB = target.spec.mass;
      this._pierceReceipts.push({ rec: thrown, receipt: {
        schemaVersion: 1, tick: this.tick + 1, aId: left.entity.id, bId: right.entity.id,
        aGeneration: left.entity.occupantGeneration, bGeneration: right.entity.occupantGeneration,
        impulse: closing * massA * massB / (massA + massB), preSolveClosingSpeed: closing,
        normal: { x: nx * sign, z: nz * sign },
        pos: { x: (finite(thrown.entity.pos?.x) + finite(target.entity.pos?.x)) * 0.5,
          z: (finite(thrown.entity.pos?.z) + finite(target.entity.pos?.z)) * 0.5 },
      } });
      return null;
    }
    return this.RAPIER.SolverFlags.COMPUTE_IMPULSE;
  }

  _bodyOut(table, stepReceipts, recoilRecords, profiler, profileStart) {
    table.acceptSolverWakes(this.world.islands);
    this.contactResponse.indexStep(stepReceipts, table);
    const { records, giveRows, outPending, outMasks, stepFlags } = table;
    const rosterRows = table.stepRows();
    const count = table.stepCount;
    const chips = this._publishChipRoster || (this._publishChipRoster = []);
    const candidates = this._publishChipCandidates;
    let start = this._publishChipNext || 0;
    if (this._publishChipDirty || candidates.length !== chips.length) {
      chips.length = candidates.length;
      for (let i = 0; i < candidates.length; i++) chips[i] = candidates[i];
      chips.sort((a, b) => compareIds(a.entity.id, b.entity.id));
      this._publishChipDirty = false;
      // Stable membership advances by index. On a roster change resume just
      // after the last published id, even if the body itself has left.
      start = 0;
      if (this._publishChipCursor != null) {
        let high = chips.length;
        while (start < high) {
          const mid = (start + high) >>> 1;
          if (compareIds(chips[mid].entity.id, this._publishChipCursor) <= 0) start = mid + 1;
          else high = mid;
        }
        if (start === chips.length) start = 0;
      }
    }
    const selected = Math.min(chips.length, SG02_PUBLISH_BODIES_PER_TICK);
    for (let i = 0; i < selected; i++) {
      const row = chips[(start + i) % chips.length]._row;
      stepFlags[row] &= ~STEP_DEFER_TELEMETRY;
    }
    if (selected) this._publishChipCursor = chips[(start + selected - 1) % chips.length].entity.id;
    this._publishChipNext = selected ? (start + selected) % chips.length : 0;
    this._diagnostics.awakeBodies = 0;
    this._diagnostics.publishBodiesThisTick = selected;
    this._diagnostics.receiptsTotal = stepReceipts.length;
    let giveCount = 0;
    let pendingCount = 0;
    let publishedSleeping = this.dynamicRecords.size - count;
    for (let i = 0; i < count; i++) {
      const row = rosterRows[i];
      const rec = records[row];
      outMasks[i] = 0;
      // Preserve the solver's sleep verdict before any give write can wake a body.
      rec._postStepAwakeConfirmed = false;
      rec._postStepSleepSkip = sleepingRecordSkipsCpu(this, rec, true);
      if (rec._postStepSleepSkip) {
        invalidatePreStepYaw(rec);
        closePreStepYaw(rec);
        outPending[pendingCount++] = i;
        continue;
      }
      this._diagnostics.awakeBodies++;
      this._readPostStepKinematics(rec, row, (stepFlags[row] & STEP_PLAYER) !== 0);
      const give = this.contactResponse.needsStructuralGive(table, row, stepReceipts.length > 0);
      if (give) giveRows[giveCount++] = row;
      // Contact evidence reads the corrected solver pose before plane enforcement. Floor and
      // reeled bodies have their own ordered native writes. Ordinary rows need neither barrier.
      if (give || rec._hadContactTick === this.tick || (stepFlags[row] & STEP_FLOOR) || this._sleepReeled.has(rec)) {
        outPending[pendingCount++] = i;
        continue;
      }
      rec._skippedSleepKinematics = false;
      const mask = this.floorPhysics.planeRow(rec, row) | this.contactResponse.clampSpeed(rec, row);
      if (mask === 0) {
        publishedSleeping += this._publishBodyRow(rec, row);
      } else {
        outMasks[i] = mask;
        outPending[pendingCount++] = i;
      }
    }
    // A give can repair native state, which the contact journal samples before plane enforcement.
    // Walk only the candidates, in solver order, after the immutable solver readback.
    for (let i = 0; i < giveCount; i++) {
      const row = giveRows[i];
      this.contactResponse.applyStructuralGive(records[row], row);
    }

    if (profiler) { profiler.record('sg02.readback', nowNs() - profileStart); profileStart = nowNs(); }

    if (journalFor()) for (const receipt of stepReceipts) {
      const a = this.records.get(receipt.aId), b = this.records.get(receipt.bId);
      if (a && b) {
        const pa=a.mount || bodyTranslation(a.body), pb=b.mount || bodyTranslation(b.body);
        observeContact(a.entity, b.entity, {
        ...receipt,
        positionA:{x:pa.x+this._frameOrigin.x,z:pa.z+this._frameOrigin.z},
        positionB:{x:pb.x+this._frameOrigin.x,z:pb.z+this._frameOrigin.z},
        beforeA: { x: a.expected.vx, z: a.expected.vz }, beforeB: { x: b.expected.vx, z: b.expected.vz },
        afterA: bodyLinvel(a.body), afterB: bodyLinvel(b.body),
      });
      }
    }

    if (stepReceipts.length > 0) {
      for (const rec of this.contactResponse.touched) {
        if (rec.entity.isPlayer === true) this.contactResponse.distributeAppliedPlayerDeltaV(rec.stepContacts, rec);
        if (rec._floorThrow) this.floorPhysics.meetInFlight(rec);
      }
      // The island manager already reported physical wakes. Re-waking both
      // ends for every force receipt prevents gravity-loaded piles settling.
      for (const receipt of stepReceipts) this._contactImpacts.push(receipt);
    }

    this.contactResponse.clearStep();

    // Pending indices are in roster order. Compact both writes and publication
    // into the consumed prefix, without walking every clean body again.
    let dirtyCount = 0, publishCount = 0;
    for (let pending = 0; pending < pendingCount; pending++) {
      const i = outPending[pending];
      const row = rosterRows[i];
      const rec = records[row];
      let mask = outMasks[i];
      if (!mask) {
        rec._skippedSleepKinematics = rec._postStepSleepSkip === true;
        if (rec._skippedSleepKinematics) {
          stampIslandSleep(this, rec, true);
          publishedSleeping++;
          continue;
        }
        if (rec._postStepReadTick !== this.tick) {
          this._readPostStepKinematics(rec, row, (stepFlags[row] & STEP_PLAYER) !== 0);
        }
        if (stepFlags[row] & STEP_FLOOR) this.floorPhysics.floorKinematics(rec);
        else mask = this.floorPhysics.planeRow(rec, row) | this.contactResponse.clampSpeed(rec, row);
      }
      if (mask) {
        giveRows[dirtyCount] = row;
        outMasks[dirtyCount++] = mask;
      }
      outPending[publishCount++] = row;
    }
    if (dirtyCount) this._batchIO.writePlanar(this.world, table.handle, dirtyCount, table.staged, outMasks, true, giveRows);

    for (let i = 0; i < publishCount; i++) {
      const row = outPending[i];
      const rec = records[row];
      if (!(stepFlags[row] & STEP_FLOOR) && this._sleepReeled.has(rec)) this._canonicalizeManualSpringBody(rec, row);
      publishedSleeping += this._publishBodyRow(rec, row);
    }
    for (const rec of recoilRecords) this._syncEntityFromKinematics(rec, rec.floorBody === true ? this.floorPhysics.floorKinematics(rec) : this.floorPhysics.enforcePlane(rec));
    if (profiler) profiler.record('sg02.publish', nowNs() - profileStart);
    return publishedSleeping;
  }

  _publishBodyRow(rec, row) {
    this._syncEntityFromKinematics(rec, row);
    if (this._bodyTable.stepFlags[row] & STEP_DEFER_TELEMETRY) {
      if (rec.entity.physicsSleeping === true) stampIslandSleep(this, rec, false);
      return 0;
    }
    this._publishTelemetry(rec);
    return stampPublishedSleep(this, rec);
  }

  _stepAnchoredRecoil() {
    const moved = this._recoilMovedScratch || (this._recoilMovedScratch = []);
    moved.length = 0;
    if (this.staticRecords.size === 0) return moved;
    const active = this._activeAnchoredRecoilRecords;
    const impulseRevision = anchoredPhysicsImpulseRevision();
    // Rebuild on admissions and fresh commands, preserving static body order. A
    // restored spring joins through its saved body profile, even without an impulse.
    if (this._anchoredRecoilRosterDirty || this._anchoredImpulseRevision !== impulseRevision) {
      active.clear();
      for (const rec of this.staticRecords) {
        const recoil = rec.entity.physicsBody?.anchorRecoil;
        rec._anchoredRecoilProfile = recoil;
        if (rec.spec.dynamic === false && recoil
          && (recoil.settled !== true || hasPendingAnchoredPhysicsImpulse(rec.entity))) active.add(rec);
      }
      this._anchoredRecoilRosterDirty = false;
      this._anchoredImpulseRevision = impulseRevision;
    }
    for (const rec of active) {
      const recoil = rec.entity.physicsBody?.anchorRecoil;
      if (!recoil || (recoil.settled === true && !hasPendingAnchoredPhysicsImpulse(rec.entity))) {
        active.delete(rec);
        continue;
      }
      const impulse = consumeAnchoredPhysicsImpulse(rec.entity);
      if (impulse) { recoil.vx += impulse.x; recoil.vz += impulse.z; }
      const dt = this.fixedDt;
      recoil.vx = finite(recoil.vx) + (-64 * finite(recoil.x) - 16 * finite(recoil.vx)) * dt;
      recoil.vz = finite(recoil.vz) + (-64 * finite(recoil.z) - 16 * finite(recoil.vz)) * dt;
      const speed = Math.hypot(recoil.vx, recoil.vz);
      if (speed > 8) { recoil.vx *= 8 / speed; recoil.vz *= 8 / speed; }
      recoil.x = finite(recoil.x) + recoil.vx * dt;
      recoil.z = finite(recoil.z) + recoil.vz * dt;
      const offset = Math.hypot(recoil.x, recoil.z);
      if (offset > 3) { recoil.x *= 3 / offset; recoil.z *= 3 / offset; }
      if (offset < 0.002 && Math.hypot(recoil.vx, recoil.vz) < 0.02 && !impulse) {
        recoil.x = recoil.z = recoil.vx = recoil.vz = 0;
        recoil.settled = true;
        active.delete(rec);
        if (rec.body.isKinematic()) {
          const rest = globalToFrame({ x: recoil.rest.x, z: recoil.rest.z }, this._frameOrigin);
          setBodyTranslation(rec.body, { x: rest.x, y: 0, z: rest.z }, true);
          setBodyLinvel(rec.body, { x: 0, y: 0, z: 0 }, true);
        }
        if (rec.entity.pos) { rec.entity.pos.x = recoil.rest.x; rec.entity.pos.z = recoil.rest.z; }
        if (rec.entity.vel) { rec.entity.vel.x = 0; rec.entity.vel.z = 0; }
        continue;
      }
      recoil.settled = false;
      if (!rec.body.isKinematic()) setBodyType(rec.body, this.RAPIER.RigidBodyType.KinematicPositionBased, true);
      const p = globalToFrame({ x: recoil.rest.x + recoil.x, z: recoil.rest.z + recoil.z }, this._frameOrigin);
      setBodyNextKinematicTranslation(rec.body, { x: p.x, y: 0, z: p.z });
      const table = this._bodyTable;
      if (table.hasRestingRows) wakeSweptContacts(this, rec, p.x - table.poseX[rec._row], p.z - table.poseZ[rec._row]);
      moved.push(rec);
    }
    return moved;
  }

  _addStaticRecord(rec) {
    // A mount owns one collider, never the shared room transform. A late
    // spring write to that body would teleport every wall to this piece.
    if (rec.mount) return;
    this.staticRecords.add(rec);
    this._noteStaticRecoilBinding(rec, rec.entity);
  }

  _noteStaticRecoilBinding(rec, entity) {
    if (rec.mount) return;
    const recoil = entity.physicsBody?.anchorRecoil;
    if (rec.entity !== entity || rec._anchoredRecoilProfile !== recoil) {
      rec._anchoredRecoilProfile = recoil;
      this._anchoredRecoilRosterDirty = true;
    }
  }

  _canonicalizeManualSpringBody(rec, row) {
    // A save/load rebuild necessarily discards Rapier's private solver history. Manual springs are
    // otherwise fully serialized, so keep their participating bodies on a deterministic lattice
    // 1,000x finer than SG-02's published snapshot quantum. This prevents reconstruction noise from
    // accumulating into replay-visible drift without quantizing unrelated or unreelled bodies.
    const table = this._bodyTable;
    const x = quantize(table.kinX[row], REELED_ATTACHMENT_REPLAY_QUANTUM);
    const z = quantize(table.kinZ[row], REELED_ATTACHMENT_REPLAY_QUANTUM);
    const yaw = quantize(table.kinYaw[row], REELED_ATTACHMENT_REPLAY_QUANTUM);
    const vx = quantize(table.kinVx[row], REELED_ATTACHMENT_REPLAY_QUANTUM);
    const vz = quantize(table.kinVz[row], REELED_ATTACHMENT_REPLAY_QUANTUM);
    const wy = quantize(table.kinWy[row], REELED_ATTACHMENT_REPLAY_QUANTUM);
    _vecWriteScratch.x = x;
    _vecWriteScratch.y = rec.depthBox != null ? rec.entity.pos.y : 0;
    _vecWriteScratch.z = z;
    setBodyTranslation(rec.body, _vecWriteScratch, true);
    this._setBodyPose(rec, x, z);
    table.markPostDirty(row, POST_P_DIRTY);
    setBodyRotation(rec.body, quatFromYawInto(yaw, _quatWriteScratch), true);
    invalidatePreStepYaw(rec);
    _vecWriteScratch.x = vx;
    _vecWriteScratch.y = rec.depthBox != null ? rec.entity.vel.y : 0;
    _vecWriteScratch.z = vz;
    setBodyLinvel(rec.body, _vecWriteScratch, true);
    _vecWriteScratch.x = 0;
    _vecWriteScratch.y = -wy;
    _vecWriteScratch.z = 0;
    setBodyAngvel(rec.body, _vecWriteScratch, true);
    table.setKinematics(row, x, z, vx, vz, yaw, wy);
  }

  _captureExpectedKinematics(rec, row = this._ensureRow(rec)) {
    if (rec.floorBody === true) {
      this.floorPhysics.captureFloorExpected(rec, row);
      if (this._bodyTable.hasRestingRows && (this._restoredSleep || rec.ccdEnabled || rec._hadCommand || rec._floorCarried || rec._floorThrow?.released)) {
        wakeSweptContacts(this, rec, rec.expected.vx * this.fixedDt, rec.expected.vz * this.fixedDt);
      }
      return;
    }
    // A controlled body was sampled while its command torque was clamped, and queued yaw
    // impulses update that retained sample. Reusing it removes a second Rapier vector wrapper in
    // the same pre-step interval. Bodies without a pre-step angular sample still take the native
    // read here, preserving the old fallback for every unowned mutation path.
    const table = this._bodyTable;
    const o = row * POST_STRIDE;
    const useAngularSample = rec._preStepAngularCaptureOpen === true && rec._preStepAngularValid === true;
    const pred = table.pred;
    this._batchIO.readRow(this.world, table.handle, row, pred, BODY_LINVEL | (useAngularSample ? 0 : BODY_ANGVEL));
    let vx = pred[o + PLANAR_VX], vz = pred[o + PLANAR_VZ];
    let wx, wy, wz;
    if (!useAngularSample) {
      wx = pred[o + PLANAR_WX]; wy = pred[o + PLANAR_WY]; wz = pred[o + PLANAR_WZ];
    }
    if (useAngularSample) {
      wx = rec._preStepAngvelX;
      wy = rec._preStepAngvelY;
      wz = rec._preStepAngvelZ;
    }
    const dt = this.fixedDt;
    const yawClampedByWrite = !Number.isFinite(wy) || Math.abs(wy) > SANE_MAX_YAW_RATE;
    if (yawClampedByWrite || !Number.isFinite(wx) || !Number.isFinite(wz)
        || Math.abs(wx) > 1e-9 || Math.abs(wz) > 1e-9) {
      _vecWriteScratch.x = 0;
      _vecWriteScratch.y = boundedYawRate(wy);
      _vecWriteScratch.z = 0;
      setBodyAngvel(rec.body, _vecWriteScratch, true);
      cachePreStepAngular(rec, 0, _vecWriteScratch.y, 0);
    }
    const wyBody = yawClampedByWrite ? boundedYawRate(wy) : wy;
    const mass = positive(rec.effectiveMass, rec.spec.mass);
    vx = finite(vx) + rec.controlForce.x / mass * dt;
    vz = finite(vz) + rec.controlForce.z / mass * dt;
    const wyUndamped = -wyBody
      + rec.controlTorque.y / positive(rec.effectiveInertiaY, rec.spec.inertiaY) * dt;
    const damping = contactAngularDamping(rec);
    let wyPredicted = damping > 0 ? wyUndamped / (1 + damping * dt) : wyUndamped;
    // PQ-137.11 C, the safety net. The player branch of contactResponse.applyStructuralGive restores this
    // prediction wholesale and returns, so the player used to be the one hull in the game with no
    // absolute yaw ceiling — measured at 13.51 rad/s in the Helios rope cell, and earlier at
    // 160 rad/s off a starter pulse. Every other body passes SANE_MAX_YAW_RATE; so does the player
    // now. Applied HERE, before the pose is integrated, so the restored rotation and the restored
    // rate are the same motion. The player's own commanded yaw peaks near 3 rad/s, so this ceiling
    // never touches steering; it only catches something that spun the hull.
    if (table.stepFlags[row] & STEP_PLAYER) {
      rec._playerYawCeilingApplied = yawClampedByWrite
        || Math.abs(wyPredicted) > SANE_MAX_YAW_RATE;
      if (Math.abs(wyPredicted) > SANE_MAX_YAW_RATE) wyPredicted = clamp(wyPredicted, -SANE_MAX_YAW_RATE, SANE_MAX_YAW_RATE);
    }
    // Rapier can integrate a contact-generated angular response into the pose before the
    // post-step structural-give pass clamps that response's angular velocity. Keep the pose a
    // no-contact prediction so a glancing station/rock contact cannot leave a one-frame heading
    // kick behind after its spin has been removed. A trusted mirror avoids a second quaternion
    // wrapper in this owner-controlled phase; dirty/rebound records take the native fallback.
    let baseYaw;
    if (rec._preStepYawCaptureOpen === true && rec._preStepYawValid === true) {
      baseYaw = rec._preStepYaw;
    } else {
      baseYaw = yawFromQuat(bodyRotation(rec.body));
      cachePreStepYaw(rec, baseYaw);
    }
    const yaw = wrapAngle(baseYaw + wyPredicted * dt);
    let px = (table.flags[row] & ROW_FLAG_POSE_KNOWN) !== 0 ? table.poseX[row] : NaN;
    let pz = (table.flags[row] & ROW_FLAG_POSE_KNOWN) !== 0 ? table.poseZ[row] : NaN;
    if (!Number.isFinite(px) || !Number.isFinite(pz)) {
      const p = bodyTranslation(rec.body);
      px = Math.fround(p.x);
      pz = Math.fround(p.z);
      table.setPose(row, px, pz);
    }
    table.setPrediction(row, px + vx * dt, pz + vz * dt, vx, vz, yaw, wyPredicted);
    if (rec._skippedSleepKinematics && rec.spec.ccd) this.contactResponse.gateWakeCcd(rec, vx, 0, vz);
    if (table.hasRestingRows && (this._restoredSleep || rec.ccdEnabled || rec._hadCommand || this._sleepHeld.has(rec))) {
      wakeSweptContacts(this, rec, vx * dt, vz * dt);
    }
    // No later pre-step owner path consumes this cache. Closing it also prevents a public
    // applyTorqueImpulse call after prediction from being mistaken for a command-pass sample.
    closePreStepAngular(rec);
    closePreStepYaw(rec);
  }

  _readBodyRow(row, mask) {
    const table = this._bodyTable;
    this._batchIO.readRow(this.world, table.handle, row, table.post, mask);
  }

  // The player needs the solver quaternion for give. Other planar rows can defer rotation
  // until the plane kernel knows whether their previous yaw still describes the body.
  _readPostStepKinematics(rec, row = this._ensureRow(rec), player = rec.entity?.isPlayer === true) {
    rec._postStepReadTick = this.tick;
    this._readBodyRow(row, player ? POST_READ_PLAYER : POST_READ_BODY);
    this._bodyTable.postFlags[row] = player ? POST_HAS | POST_Q_READ : POST_HAS;
    return row;
  }

  _createRecord(entity, spec, replacing = null, options = null) {
    const plugins = this._bodyPlugins;
    const recovery = plugins.custody.recoveryTicket(this);
    let preparation = null;
    try {
      preparation = plugins.prepare(this, entity);
    } catch (error) {
      // A malformed frame or a second claimant for writable motor storage fails before
      // any native insertion. Quarantine the rejected frame without touching the first
      // claimant. Other custody and continuity errors still stop the shared step.
      if (!isNativeModuleTrap(error) && plugins.custody.isInvalidSource(error)) {
        markIsolatedNativeAllocationFailure(error);
      }
      throw error;
    }
    const constructionWorld = this.world, constructionQueue = this._eventQueue;
    const assertConstructionCurrent = () => {
      if (recovery || preparation) plugins.custody.checkConstruction(this, recovery, preparation, constructionWorld, constructionQueue);
    };
    const R = this.RAPIER;
    let local;
    let vel;
    let yawRate;
    let material;
    let proxyManifest;
    let poolGeo;
    let poolKey;
    // FLOOR-GRAVITY-1: under an arena floor law a loose body is a free 3D rigid body that falls to
    // the floor. Craft keep their plane and use a height-bounded keel for loose bodies.
    const law = this._floorLaw;
    let floorBody = false;
    let keel = false;
    let blade = null;
    try {
      local = globalToFrame(entity.pos, this._frameOrigin, this._frameScratch);
      vel = vector3(entity.vel);
      yawRate = boundedYawRate(entity.angVel);
      material = contactMaterialFor(entity, spec);
      proxyManifest = proxyManifestForBody(entity, spec);
      floorBody = law !== null && floorLawLooseEligible(this, law, entity, spec, material);
      keel = law !== null && !floorBody && spec.dynamic === true && !material.ghost
        && (entity.type === 'ship' || entity.type === 'drone');
    // The retired-body pool covers every single-collider dynamic mint, ghost or solid. A
    // pool hit skips the createRigidBody + createCollider WASM burst entirely; a pool miss
    // still mints, but only while the per-sync budget has room. Deferral returns BEFORE any
    // entity.pos writeback — the authored pose is retried with the next sync's nudge pass.
      blade = !floorBody && spec.dynamic === true && !material.ghost ? ramBladeOf(entity) : null;
      poolGeo = floorBody || keel || blade ? null : poolGeometryFor(plugins, entity, spec, proxyManifest, preparation);
      poolKey = poolGeo ? this._bodyPoolKey(entity, spec, material, poolGeo) : null;
    } catch (error) {
      // Nothing above has entered the native world. Unless the WASM module itself trapped,
      // this is one malformed body/spec/proxy input: mark it entity-local so the caller's
      // quarantine ladder retries it instead of treating the shared solver as corrupt.
      if (!isNativeModuleTrap(error)) markIsolatedNativeAllocationFailure(error);
      throw error;
    }
    let posX = local.x;
    const posZ = local.z;
    if (poolKey == null || !this._hasPooledBody(poolKey)) {
      if (this._mintBudget != null) {
        if (this._mintBudget <= 0 && options && options.budgeted === true) return BODY_MINT_DEFERRED;
        if (this._mintBudget > 0) this._mintBudget--;
      }
    }
    // Coincident-center guard (see COINCIDENT_SPAWN_* above). Ghost-material bodies skip the
    // ladder entirely: their collision groups join no contact pairs and a projectile's swept
    // segment must keep its authored line. The writeback to entity.pos is required — pose
    // resync reads entity.pos as authored truth, so an unmirrored nudge would be reverted on
    // the next sync for dt=0 init, noInterp, sleep-eligible, and static records alike.
    if (!material.ghost && entity.pos
      && Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z)) {
      const slotted = this._resolveCoincidentSpawnSlot(posX, posZ, entity, spec, replacing);
      if (slotted !== posX) {
        if (preparation) plugins.custody.refuseNudge();
        posX = slotted;
        const g = frameToGlobal({ x: posX, z: posZ }, this._frameOrigin, this._globalScratch);
        entity.pos.x = g.x;
        entity.pos.z = g.z;
        if (entity.prevPos && typeof entity.prevPos === 'object') {
          entity.prevPos.x = g.x;
          entity.prevPos.z = g.z;
        }
      }
    }
    const globalX = finite(entity.pos && entity.pos.x);
    const globalZ = finite(entity.pos && entity.pos.z);
    // Room placements keep individual records and collider ownership. Only
    // permanent walls share the inert root, anchored near the first wall.
    const wall = !spec.dynamic && !floorBody && !recovery && !preparation
      && !entity.physicsBody?.anchorRecoil && isFixedRoomWall(entity);
    const room = wall && this._fixedRoom;
    let desc;
    try {
      if (wall) {
        if (!room) desc = R.RigidBodyDesc.fixed().setTranslation(posX, 0, posZ);
      } else if (floorBody) {
        desc = R.RigidBodyDesc.dynamic()
          .setTranslation(posX, floorSpawnY(entity, law, spec), posZ)
          .setRotation(floorSpawnQuat(entity))
          .setLinvel(vel.x, finite(vel.y), vel.z)
          .setAngvel({ x: 0, y: -yawRate, z: 0 })
          .setCcdEnabled(true)
          .setCanSleep(true)
          .setAngularDamping(law.angularDamping)
          .setLinearDamping(law.linearDamping)
          .setAdditionalMassProperties(spec.mass, vector3(spec.centerOfMass), floorBodyInertia(entity, spec), { x: 0, y: 0, z: 0, w: 1 });
      } else {
      desc = (spec.dynamic ? R.RigidBodyDesc.dynamic() : entity.physicsBody?.anchorRecoil ? R.RigidBodyDesc.kinematicPositionBased() : R.RigidBodyDesc.fixed())
        .setTranslation(posX, 0, posZ)
        .setRotation(quatFromYaw(finite(entity.rot)))
        .setLinvel(vel.x, 0, vel.z)
        .setAngvel({ x: 0, y: -yawRate, z: 0 })
        .enabledTranslations(true, false, true)
        .enabledRotations(false, true, false)
        .setCcdEnabled(!!spec.ccd);
      if (spec.dynamic && typeof desc.setCanSleep === 'function') {
        desc.setCanSleep(mayRapierIslandSleep(entity, spec));
      }
      if (spec.dynamic && material.angularDamping > 0 && typeof desc.setAngularDamping === 'function') {
        desc.setAngularDamping(material.angularDamping);
      }
      if (spec.dynamic && typeof desc.setAdditionalMassProperties === 'function') {
        desc.setAdditionalMassProperties(
          spec.mass,
          vector3(spec.centerOfMass),
          { x: 1, y: spec.inertiaY, z: 1 },
          { x: 0, y: 0, z: 0, w: 1 },
        );
      }
      }
    } catch (error) {
      // A desc can allocate binding-side storage, but it is not inserted into the world and
      // cannot tear solver state. Non-trap failures here are still one bad body description.
      if (!isNativeModuleTrap(error)) markIsolatedNativeAllocationFailure(error);
      throw error;
    }

    // A retired body is interchangeable with a fresh one at the same collider contract —
    // the pose/velocity reset below restores the exact creation-desc state, and with zero
    // gravity and retire-time normalization the motion is identical. Ghost bodies were the
    // original case (no contact pairs at all); single-collider solid debris reuses the same
    // machinery with groups/material/geometry all bound into the pool key.
    const pooled = poolKey && !wall ? this._takePooledBody(poolKey) : null;
    const mount = wall ? { x: posX, z: posZ, yaw: finite(entity.rot), spines: [] } : null;
    let body;
    let colliders;
    let allocationFailure = null;
    try {
      if (pooled) {
        body = pooled.body;
        colliders = pooled.colliders;
        setBodyTranslation(body, { x: posX, y: 0, z: posZ }, true);
        setBodyRotation(body, quatFromYaw(finite(entity.rot)), true);
        setBodyLinvel(body, { x: vel.x, y: 0, z: vel.z }, true);
        setBodyAngvel(body, { x: 0, y: -yawRate, z: 0 }, true);
        body.setEnabled(true);
        this._conformPooledBody(pooled, spec, poolGeo);
      } else {
        assertConstructionCurrent();
        try {
          body = room ? room.body : constructionWorld.createRigidBody(desc);
          if (!room && this._syncWork) this._syncWork.bodyMintsThisTick++;
        } catch (error) {
          allocationFailure = error;
          throw error;
        }
        if(recovery){recovery.body=body;recovery.bodyHandle=body.handle;}
        assertConstructionCurrent();
        let colliderDescs;
        if (floorBody) {
          colliderDescs = [buildFloorBodyColliderDesc(this.RAPIER, entity, spec, material, law, this.captureContactImpacts)];
        } else if (proxyManifest) {
          colliderDescs = buildCompoundProxyColliderDescs(this.RAPIER, entity, proxyManifest, material, spec, this.captureContactImpacts, this.world.integrationParameters);
        } else if (spec.shape === 'capsule' || (!spec.shape && (entity.type === 'ship' || entity.type === 'drone'))) {
          colliderDescs = [buildCraftCapsuleColliderDesc(this.RAPIER, entity, spec, material, this.captureContactImpacts)];
        } else {
          colliderDescs = [buildBallColliderDesc(this.RAPIER, spec, material, this.captureContactImpacts, entity)];
        }
        if (keel) colliderDescs.push(buildKeelColliderDesc(this.RAPIER, entity, spec, material, law, this.captureContactImpacts));
        if (blade) colliderDescs.push(buildRamBladeColliderDesc(this.RAPIER, entity, spec, material, blade, this.captureContactImpacts));
        colliders = [];
        for (const colliderDesc of colliderDescs) {
          assertConstructionCurrent();
          let collider;
          try {
            if (mount) {
              mount.spines.push(spineFromShape(colliderDesc.shape, colliderDesc.translation, colliderDesc.rotation));
              mountOnRoom(colliderDesc, mount.yaw, room ? globalX - room.x : 0, room ? globalZ - room.z : 0);
            }
            collider = constructionWorld.createCollider(colliderDesc, body);
          } catch (error) {
            allocationFailure = error;
            throw error;
          }
          colliders.push(collider); // Retain allocation custody before the post-call fence.
          if(recovery){recovery.colliders.push(collider);if(recovery.colliderHandles)recovery.colliderHandles.push(collider.handle);}
          assertConstructionCurrent();
        }
      }
      // Colliders are all density-0: the body's whole mass is the additional properties on the
      // creation desc. rapier-compat defers computing those into effective mass until the first
      // world.step() — a body created mid-run reports mass()=0 and silently drops impulses
      // applied to it (inv_mass not yet computed). A save/reload rebuild creates every body
      // inside the same step that may already carry a queued impulse, so force the deferred
      // recompute now; the live-body re-assert guards builds where the desc value is dropped.
      if (spec.dynamic) {
        if (typeof body.setAdditionalMassProperties === 'function') {
          body.setAdditionalMassProperties(
            spec.mass,
            vector3(spec.centerOfMass),
            floorBody ? floorBodyInertia(entity, spec) : { x: 1, y: spec.inertiaY, z: 1 },
            { x: 0, y: 0, z: 0, w: 1 },
            true,
          );
        }
        if (typeof body.recomputeMassPropertiesFromColliders === 'function') {
          body.recomputeMassPropertiesFromColliders();
        }
      }
      // Dormant field spawns carry decorative yaw even though the field stamped
      // them at rest. Rapier sleep clears velocity, so never discard a promoted
      // rock's actual spin, a thrown payload's drift or a fracture's motion.
      const dormantOre = entity.type === 'asteroid' && entity.data?.fieldId != null
        && entity.activity?.simTier === SIM_TIER.S3_DORMANT && !entity.data.physicalBreakup;
      if (!floorBody && !replacing && !options?.replacing && !entity.flags?.noInterp
        && entity.physicsSleeping === true && mayRapierIslandSleep(entity, spec)
        && vel.x === 0 && vel.z === 0 && (yawRate === 0 || dormantOre)
        && typeof body.sleep === 'function') {
        sleepBody(body);
      }
      if (preparation) plugins.custody.initialize(this, entity, body, colliders, preparation);
    } catch (error) {
      // Failed authored body construction must not leave an unmanaged native body. A failure is
      // entity-local only when it happened before native insertion or its partial body was
      // completely rolled back here. Owner/world continuity, orchard allocation custody,
      // snapshot adoption, and cleanup failures can corrupt shared native state, so they stay
      // untagged and fail closed rather than being retried as one bad body.
      let partialBirthRemoved = false;
      if (!recovery && body && this.world === constructionWorld && this._eventQueue === constructionQueue
        && constructionWorld.getRigidBody(body.handle) === body
        && (!preparation || !plugins.custody.allocationClaimed(this, constructionWorld, constructionQueue, body, colliders))) {
        if (room) {
          // An allocation failure must not take the rest of the room with it.
          for (const child of colliders || []) constructionWorld.removeCollider(child, false);
        } else constructionWorld.removeRigidBody(body);
        partialBirthRemoved = true;
      }
      if (!recovery && !isNativeModuleTrap(error) && ((error === allocationFailure && !body) || partialBirthRemoved)) {
        markIsolatedNativeAllocationFailure(error);
      }
      throw error;
    }
    if (mount) {
      if (!room) this._fixedRoom = { body, x: globalX, z: globalZ, members: 0 };
      this._fixedRoom.members++;
    }
    const collider = colliders[0];
    const ccdEnabled = preparation ? false : (typeof body.isCcdEnabled === 'function' ? body.isCcdEnabled() : !!spec.ccd);
    const record = {
      entity,
      spec,
      revision: spec.revision,
      _anchoredRecoilProfile: undefined,
      body,
      collider,
      colliders,
      ccdEnabled,
      // Body-local degenerate windows for the coincident-spawn ladder (spine segments for
      // capsules, centre points for balls/offset primitives). Captured at creation, then
      // updated in place when an explicitly articulated compound changes its local pose.
      mount,
      coincidentSpines: mount ? mount.spines : preparation ? plugins.custody.spines(preparation) : colliders.map(coincidentSpineForCollider),
      _createdCanSleep: spec.dynamic === true && (floorBody || mayRapierIslandSleep(entity, spec) === true),
      floorBody,
      keel,
      _postStepSleepSkip: false,
      _postStepReadTick: -1,
      _poseLife: occupantGenerationOf(entity),
      // During the pre-step command pass, cache the native angular sample so the expected
      // kinematics capture does not ask Rapier for the same vector a second time. The cache is
      // opened only for that pass and is updated by every owner-side yaw write; it is never used
      // after world.step(), where solver state is authoritative again.
      _preStepAngularCaptureOpen: false,
      _preStepAngularValid: false,
      // See _createRecord: restored native records deliberately take a first authoritative
      // rotation read before the mirrored expected-yaw path resumes.
      _preStepYawCaptureOpen: false,
      _preStepYawValid: false,
      _preStepYawTrusted: false,
      _preStepYawDirty: true,
      _preStepYaw: 0,
      proxyId: proxyManifest ? proxyManifest.id : null,
      poolKey,
      poolGeo: poolGeo || null,
      appliedForce: zero3(),
      appliedTorque: zero3(),
      controlForce: zero3(),
      controlTorque: zero3(),
      _ownedControlReceipt: null,
      _ownedControlReceiptTick: -1,
      expected: null,
      // Body-table row (physicsBodyTable.js): the f32 pose mirror, proxy selector cache, flags.
      _row: -1,
      // Published kinematics: body-table kin* columns, viewed through rec.kinematics.
      kinematics: null,
      maxSpeed: Infinity,
      effectiveMass: spec.mass,
      effectiveInertiaY: spec.inertiaY,
      bodyResponseMassScale: 1,
      bodyResponseInertiaScale: 1,
      snapshot: createBodySnapshot(
        this.quantum, entity.id, globalX, globalZ, entity.rot, vel.x, vel.z, entity.angVel, spec.revision,
      ),
    };
    declareSteppedRecordFields(record);
    // The pose mirror starts at the f32 translation the body was built with.
    record._row = this._bodyTable.alloc(record, entity, posX, posZ);
    record.expected = this._bodyTable.predictionView(record._row);
    record.kinematics = this._bodyTable.kinematicsView(record);
    this._bodyTable.setKinematics(record._row, posX, posZ, vel.x, vel.z, finite(entity.rot), finite(entity.angVel));
    // Old saves may carry a mirrored entity.playerContactGive episode record; nothing reads it —
    // contact velocity is the solver's answer now, so a rebuilt body simply keeps solving from
    // its live pose.
    if (preparation) plugins.custody.retain(this, record, preparation);
    for (const ownedCollider of colliders) this._colliderOwners.set(ownedCollider.handle, { rec: record, collider: ownedCollider });
    this._syncBodyPlugins(record);
    // Aboard a haul it had no floor body to let go of. This is the first one it has had since, so it
    // starts its flight here (`_haulFreed`, src/systems/haul.js).
    if (floorBody && entity._haulFreed) flyLevelOnRelease(record, this.fixedDt);
    return record;
  }

  // Smallest free +x slot for a new body whose center would otherwise coincide with an existing
  // body (see COINCIDENT_SPAWN_*). Partners are filtered to bodies that can actually form a
  // contact pair with the candidate: ghost materials and group-filtered classes join no pairs,
  // fixed-fixed pairs never touch, and a dead entity's record is already on its way out. The
  // scan reads the body table's pose columns plus the partner's kinematics yaw mirror — every
  // setTranslation/setRotation site and the post-step plane pass maintains them, and a
  // solver-moved body is always awake (sleep-skipped records keep pose), so the mirrors equal
  // the WASM poses and the scan costs no WASM calls.
  _resolveCoincidentSpawnSlot(posX, posZ, candidateEntity, candidateSpec, exclude = null) {
    // Ghost/sensor candidates (projectiles, pickups with ghost material) never form narrow-phase
    // contact pairs with any body, so the coincident-spawn nudge ladder is always a no-op.
    const candidateMaterial = contactMaterialFor(candidateEntity, candidateSpec);
    if (candidateMaterial.ghost) return posX;
    const candidateGroups = computeCollisionGroups(candidateEntity, candidateSpec, candidateMaterial);
    if (candidateGroups === 0) return posX;
    const candidateMember = (candidateGroups >>> 16) & 0xffff;
    const candidateFilter = candidateGroups & 0xffff;
    const candidateDynamic = candidateSpec && candidateSpec.dynamic === true;
    // Eligible partner windows, built from one full scan: every filter in _notePartner except the
    // position tests is nudge-invariant, so the ladder only re-tests the +x window overlap.
    // The ladder only ever walks +x to posX + NUDGE*MAX, and posZ is constant, so a partner can
    // matter only when its reach square touches that corridor. Harvesting on the corridor (not
    // just the start point) keeps partners ahead of the walk that a later nudge approaches.
    const query = this._coincident;
    query.posX = posX;
    query.posZ = posZ;
    query.ladderEnd = posX + COINCIDENT_SPAWN_NUDGE * COINCIDENT_SPAWN_MAX_NUDGES;
    query.entity = candidateEntity;
    query.exclude = exclude;
    query.dynamic = candidateSpec && candidateSpec.dynamic === true;
    query.member = (candidateGroups >>> 16) & 0xffff;
    query.filter = candidateGroups & 0xffff;
    query.hit = false;
    const partners = query.partners;
    partners.length = 0;
    // The verdict is "any eligible partner", order-free. A callback walk leaves no garbage where
    // an iterator over two kinds of collection made a result object per body.
    if (query.dynamic) this.records.forEach(this._notePartnerOf);
    else this.dynamicRecords.forEach(this._notePartnerOf);
    query.entity = query.exclude = null;
    if (!query.hit) { partners.length = 0; return posX; }
    partners.sort((a, b) => (a.x - a.reach) - (b.x - b.reach));
    posX += COINCIDENT_SPAWN_NUDGE;
    for (let attempts = 1; attempts < COINCIDENT_SPAWN_MAX_NUDGES; attempts++) {
      // Sorted by (x - reach); the ladder only walks +x, so a two-pointer window covers
      // every partner whose canReach square could still contain posX. The |posZ - z| test
      // completes the square bound — both halves together equal canReachCoincidentWindow.
      let lo = 0;
      while (lo < partners.length && partners[lo].x + partners[lo].reach < posX) lo++;
      let coincident = false;
      for (let j = lo; j < partners.length; j++) {
        const p = partners[j];
        if (p.x - p.reach > posX) break;
        if (Math.abs(posZ - p.z) > p.reach) continue;
        if (pointHitsCoincidentWindow(p.rec, p.x, p.z, posX, posZ)) {
          coincident = true;
          break;
        }
      }
      if (!coincident) return posX;
      posX += COINCIDENT_SPAWN_NUDGE;
    }
    return posX;
  }

  // One body of the coincident-spawn scan. The cheap column tests (pose, reach window) run before
  // the record and entity reads.
  _notePartner(other) {
    const query = this._coincident;
    const table = this._bodyTable;
    if (!other || other === query.exclude) return;
    const row = other._row;
    const owned = table.owns(row, other);
    let partnerX;
    let partnerZ;
    if (owned && (table.flags[row] & ROW_FLAG_POSE_KNOWN) !== 0) {
      partnerX = table.poseX[row];
      partnerZ = table.poseZ[row];
    } else {
      // A record the table does not hold yet (swapped in outside the owner) or whose mirror
      // is unknown: read the body's f32 pose, the value the mirror would hold.
      if (!other.body) return;
      const pose = this._bodyPose(other);
      partnerX = pose.x;
      partnerZ = pose.z;
    }
    if (!Number.isFinite(partnerX) || !Number.isFinite(partnerZ)) return;
    let reach;
    const spines = other.coincidentSpines;
    if (!owned) {
      reach = coincidentPartnerReach(other);
    } else if (this._bodyPlugins.articulated(other) || table.reachSpines[row] !== spines) {
      reach = coincidentPartnerReach(other);
      if (!this._bodyPlugins.articulated(other)) {
        table.reachSpines[row] = spines;
        table.reach[row] = reach;
      }
    } else {
      reach = table.reach[row];
    }
    if (Math.abs(query.posZ - partnerZ) > reach) return;
    if (partnerX + reach < query.posX || partnerX - reach > query.ladderEnd) return;
    if (!query.dynamic && !(other.spec && other.spec.dynamic)) return;
    if (!other.entity || other.entity.alive === false) return;
    const otherMaterial = contactMaterialFor(other.entity, other.spec);
    if (otherMaterial.ghost) return;
    const otherGroups = computeCollisionGroups(other.entity, other.spec, otherMaterial);
    const otherMember = (otherGroups >>> 16) & 0xffff;
    if ((query.member & (otherGroups & 0xffff)) === 0 || (otherMember & query.filter) === 0) return;
    if (lanternWardOpenWellPair(query.entity, other.entity)) return;
    query.partners.push({ rec: other, x: partnerX, z: partnerZ, reach });
    if (!query.hit && pointHitsCoincidentWindow(other, partnerX, partnerZ, query.posX, query.posZ)) {
      query.hit = true;
    }
  }

  // Returns false when a live attachment refuses the remove: the body stays in the world and
  // this record stays managed, so the caller must not create a replacement — that would leave
  // an orphaned body still stepped and colliding but invisible to every records-map consumer.
  retireEntity(entity, destructionReceipt = null) {
    const rec = this.records.get(entity?.id);
    if (!rec || rec.entity !== entity || entity.alive !== false || !this._bodyPlugins.custody.mutationReady(this)) return false;
    return this._removeRecord(entity.id, rec, { orchardResidency: true, deferDisposal: true, destructionReceipt });
  }

  _removeRecord(id, rec, options={}) {
    if (!rec || this.records.get(id) !== rec) return false;
    this._reboundEntityIds.delete(id);
    const live = !options.priorLife && rec.entity && rec.entity.alive !== false;
    // Explicit withdrawal is different from distant towing residency: no invisible collider
    // or line force may survive it. Keep the logical attachment's lease, not its native joint.
    if (live && rec.entity.physicsBody === false) {
      consumePhysicsCommand(rec.entity);
      consumeProjectileContinuation(rec.entity);
      parkRecordAttachments(this, rec);
    }
    if (this._sleepHeld.has(rec)) {
      if (live) return false;
      for (const attachment of rec._lines) this.cutAttachment({ attachmentId: attachment.id });
    }
    const retirement = this._bodyPlugins.custody.prepareRetirement(this, rec, options);
    if (retirement) {
      const retired = retirement.run();
      // A record Orchard took out of the owner gives its body-table row back too.
      if(this.records.get(id)!==rec)this._bodyTable.free(rec._row,rec);
      return retired;
    }
    this._bodyPlugins.custody.detach(this, rec, options.destructionReceipt || null);
    wakeLoads(this, rec);
    this.dynamicRecords.delete(rec);
    if (this.staticRecords.delete(rec)) this._activeAnchoredRecoilRecords.delete(rec);
    this._bodyPlugins.remove(this, rec);
    // The record leaves the owner on both paths below (pooled retirement or disposal).
    this._bodyTable.free(rec._row, rec);
    const colliders = Array.isArray(rec.colliders) && rec.colliders.length ? rec.colliders : [rec.collider];
    if (rec.mount) {
      for (const child of colliders) {
        this._colliderOwners.delete(child.handle);
        this.world.removeCollider(child, false);
      }
      if (--this._fixedRoom.members === 0) {
        this.world.removeRigidBody(rec.body);
        this._fixedRoom = null;
        if (this._syncWork) this._syncWork.bodyRemovalsThisTick++;
      }
      if (this.records.get(id) === rec) this.records.delete(id);
      return true;
    }
    if (this._poolRetirable(rec) && this.world.getRigidBody(rec.body.handle) === rec.body && typeof rec.body.setEnabled === 'function') {
      // Retire, don't free.
      this._normalizePooledRetirement(rec);
      this._parkBody(rec.body);
      let bucket = this._retiredBodyPool.get(rec.poolKey);
      if (!bucket) {
        bucket = [];
        this._retiredBodyPool.set(rec.poolKey, bucket);
      }
      bucket.push({ body: rec.body, colliders, geo: rec.poolGeo || null });
      this._retiredBodyPoolSize++;
      for (const collider of colliders) this._colliderOwners.delete(collider.handle);
      this.records.delete(id);
      return true;
    }
    for (const collider of colliders) {
      if (this._colliderOwners.get(collider.handle)?.rec === rec) this._colliderOwners.delete(collider.handle);
    }
    if ((options.deferDisposal || this._removeBudget === 0)
      && this.world.getRigidBody(rec.body.handle) === rec.body && typeof rec.body.setEnabled === 'function') {
      this._parkBody(rec.body);
      this._retiredBodiesPendingDisposal.add(rec);
    } else {
      if (this._removeBudget > 0) this._removeBudget--;
      this._disposeRetiredBody(rec);
    }
    if (this.records.get(id) === rec) this.records.delete(id);
    return true;
  }

  // Take a dead body out of the solve. Disabling alone does not: Rapier 0.19 keeps solving the
  // contacts a disabled body already has and starts new ones where it lay, so whatever touches it or
  // later flies through that spot is stopped by something nobody can see and no contact reports.
  _parkBody(body) {
    this._parkedPlace = (this._parkedPlace + 1) % PARKED_PLACES;
    _vecWriteScratch.x = 0;
    _vecWriteScratch.y = PARKED_BASE_Y + PARKED_SPACING * this._parkedPlace;
    _vecWriteScratch.z = 0;
    setBodyTranslation(body, _vecWriteScratch, false);
    body.setEnabled(false);
  }

  _disposeRetiredBody(rec) {
    const colliders = Array.isArray(rec.colliders) && rec.colliders.length ? rec.colliders : [rec.collider];
    for (const collider of colliders) {
      if (this.world.getCollider(collider.handle) === collider) this.world.removeCollider(collider, false);
    }
    if (this.world.getRigidBody(rec.body.handle) === rec.body) {
      this.world.removeRigidBody(rec.body);
      if (this._syncWork) this._syncWork.bodyRemovalsThisTick++;
    }
  }

  _queueNativeRebuildFailure(entity, error, spec = null, options = null) {
    consumePhysicsCommand(entity);
    consumeProjectileContinuation(entity);
    const prior = this._pendingNativeRebuilds.get(entity.id);
    if (prior && prior.entity === entity && prior.life === entity.occupantGeneration) {
      prior.error = error;
      if (options?.preEngine === true) prior.preEngine = true;
      return prior;
    }
    // A null spec here means spec construction itself just failed. Do not resolve it a second
    // time inside failure bookkeeping: malformed accessors may be stateful, and the roster pass
    // already counted that attempt. The authored body contract is enough to classify the lane.
    const resolvedSpec = spec;
    const contract = nativeBodyFailureContract(entity);
    const pending = {
      entity, life:entity.occupantGeneration, error,
      dynamic: resolvedSpec ? resolvedSpec.dynamic === true : contract.body?.dynamic === true,
      body:contract.body, proxy:contract.proxy, revision:contract.revision,
      attempts:1, lastAttemptSerial:this._syncSerial,
      nextRetrySerial:this._syncSerial + playerNativeBodyRebuildGapTicks(1),
      preEngine:options?.preEngine === true,
      failureReceipt:markPhysicsBodyNativeFailure(entity,this),
    };
    this._pendingNativeRebuilds.set(entity.id, pending);
    return pending;
  }

  _playerNativeRebuildBackedOff(entity) {
    if (this._pendingNativeRebuilds.size === 0) return false;
    const pending = this._pendingNativeRebuilds.get(entity.id);
    return !!(pending && pending.entity === entity && pending.life === entity.occupantGeneration
      && entity.isPlayer === true && this._syncSerial < (pending.nextRetrySerial ?? 0));
  }

  _withdrawRecordForNativeFailure(entity) {
    const rec = this.records.get(entity.id);
    if (!rec) return true;
    const priorLife = recordBelongsToPriorLife(rec, entity);
    if (!priorLife && rec.entity !== entity) return false;
    if (!priorLife) parkRecordAttachments(this, rec, true);
    return this._removeRecord(entity.id, rec, { priorLife }) !== false;
  }

  _queuePreEngineSpecFailure(entity, error) {
    // A body whose spec can no longer even be read is not safe to keep stepping under the
    // last good contract. Withdraw it through the same attachment-preserving path a failed
    // rebuild uses; the retry ladder then decides whether the authored body can return.
    this._withdrawRecordForNativeFailure(entity);
    const pending = this._queueNativeRebuildFailure(entity, error, null, { preEngine: true });
    // The roster pass itself just made this attempt. Count it here so the resume pass does not
    // immediately resolve the same malformed spec a second time in one sync.
    if (pending.lastAttemptSerial !== this._syncSerial) {
      pending.lastAttemptSerial = this._syncSerial;
      pending.attempts++;
      this._noteNativeRebuildFailure(entity.id, pending, error, { preEngine: true });
    }
    return pending;
  }

  _noteNativeRebuildFailure(id, pending, error, options = null) {
    pending.error = error;
    if (options?.preEngine === true) pending.preEngine = true;
    const entity = pending.entity;
    if (entity && entity.isPlayer === true) {
      pending.nextRetrySerial = this._syncSerial + playerNativeBodyRebuildGapTicks(pending.attempts);
    }
    if (pending.dynamic === true && pending.attempts >= nativeBodyRebuildAttemptLimit(entity) && pending.exhausted !== true) {
      pending.exhausted = true;
      this._exhaustedNativeBodyRebuilds.push({
        id, entity, life: pending.life, attempts: pending.attempts,
        preEngine: pending.preEngine === true,
        error: String(error && error.message ? error.message : error),
      });
    }
  }

  takeExhaustedNativeBodyRebuilds() {
    if (!this._exhaustedNativeBodyRebuilds.length) return [];
    return this._exhaustedNativeBodyRebuilds.splice(0, this._exhaustedNativeBodyRebuilds.length);
  }

  // Was `id` live in the dynamic roster of the current sync pass? Either it entered the live-id
  // Set, or its current record's body-table row carries this pass's stamp.
  _dynamicLiveThisPass(id, rec = this.records.get(id)) {
    if (this._liveDynamicEntityIds.has(id)) return true;
    if (rec === undefined) return false;
    const table = this._bodyTable;
    const row = rec._row;
    return table.owns(row, rec) && table.stamp[row] === this._syncSerial;
  }

  _retryPendingNativeRebuilds(liveIds, staticLiveIds = null) {
    // A failed static rebuild will not receive another static-version edge. Retry only these
    // explicit pending lives, rather than rescanning the world or reusing the obsolete body.
    for (const [id, pending] of this._pendingNativeRebuilds) {
      const entity=pending.entity;
      if (entity.alive===false || entity.physicsBody===false || entity.occupantGeneration!==pending.life
        || !liveIds.has(id) && !staticLiveIds?.has(id)) {
        clearPhysicsBodyNativeFailure(entity,this,pending.failureReceipt);
        this._pendingNativeRebuilds.delete(id);continue;
      }
      consumePhysicsCommand(entity);
      consumeProjectileContinuation(entity);
      if (this.records.has(id)) {
        clearPhysicsBodyNativeFailure(entity,this,pending.failureReceipt);
        this._pendingNativeRebuilds.delete(id);continue;
      }
      const contract=nativeBodyFailureContract(entity);
      const body=contract.body,proxy=contract.proxy,revision=contract.revision;
      if (pending.body!==body || pending.proxy!==proxy || pending.revision!==revision) {
        Object.assign(pending,{body,proxy,revision,attempts:0,exhausted:false,nextRetrySerial:this._syncSerial,failureReceipt:markPhysicsBodyNativeFailure(entity,this)});
      }
      const attemptLimit = nativeBodyRebuildAttemptLimit(entity);
      if (pending.attempts>=attemptLimit || pending.lastAttemptSerial===this._syncSerial) continue;
      if (entity.isPlayer === true && this._syncSerial < (pending.nextRetrySerial ?? 0)) continue;
      let spec=null;
      try {
        spec=resolvePhysicsBodySpec(entity);
      } catch (error) {
        if (isNativeModuleTrap(error)) throw error;
        pending.lastAttemptSerial=this._syncSerial;pending.attempts++;
        this._noteNativeRebuildFailure(id,pending,error,{preEngine:true});
        continue;
      }
      if (!spec) continue;
      pending.lastAttemptSerial=this._syncSerial;pending.attempts++;
      try {
        const next=this._createRecord(entity,spec);
        this._deferredMintEntities.delete(id);
        this.records.set(id,next);
        if(next.spec.dynamic)this.dynamicRecords.add(next);
        else this._addStaticRecord(next);
        this.contactResponse.applyCcdGate(next,entity);
        clearPhysicsBodyNativeFailure(entity,this,pending.failureReceipt);
        this._pendingNativeRebuilds.delete(id);
      } catch (error) {
        // See _createRecord: only a native allocation failure with complete partial-birth
        // rollback, or an error before shared native state is touched, is entity-local.
        // Everything else stays fail-closed because retrying or stepping past it can publish
        // torn shared owner/world state.
        if (!isIsolatedNativeAllocationFailure(error)) throw error;
        this._noteNativeRebuildFailure(id,pending,error);
      }
    }
  }

  _hasPooledBody(key) {
    const bucket = this._retiredBodyPool.get(key);
    return !!(bucket && bucket.length);
  }

  _takePooledBody(key) {
    const bucket = this._retiredBodyPool.get(key);
    if (!bucket || !bucket.length) return null;
    const entry = bucket.pop();
    this._retiredBodyPoolSize--;
    if (bucket.length === 0) this._retiredBodyPool.delete(key);
    return entry;
  }

  // Reuse requires the creation-time collider contract and room in both the pool and
  // the matching bucket. Workfleet articulation, orchard frames and compound proxies
  // are excluded from the pool because they need their own collider construction.
  _poolRetirable(rec) {
    if (!rec || rec.poolKey == null || this._retiredBodyPoolSize >= SG02_BODY_POOL_CAPACITY) return false;
    const bucket = this._retiredBodyPool.get(rec.poolKey);
    return !bucket || bucket.length < SG02_BODY_POOL_PER_KEY;
  }

  _poolMaterialId(material) {
    let id = this._poolMaterialIds.get(material);
    if (id == null) {
      id = ++this._poolMaterialSerial;
      this._poolMaterialIds.set(material, id);
    }
    return id;
  }

  // Everything the collider descs read, bound into one string: shape kind, bucketed
  // geometry, collision groups, material identity, and the two body flags with no runtime
  // setter (canSleep is desc-only; authored ccd is restored at retirement). Mass, inertia,
  // contact overrides and pose/velocity are re-asserted per reuse and stay OUT of the key.
  _bodyPoolKey(entity, spec, material, geo) {
    const groups = computeCollisionGroups(entity, spec, material);
    const matId = this._poolMaterialId(material);
    const canSleep = mayRapierIslandSleep(entity, spec) ? 1 : 0;
    const ccd = spec.ccd ? 1 : 0;
    if (geo.kind === 'cap') {
      return `cap|${bodyPoolBucket(this, geo.capRadius)}|${bodyPoolBucket(this, geo.halfHeight)}|${geo.comX}|${geo.comZ}|${groups}|${matId}|${canSleep}|${ccd}`;
    }
    return `ball|${bodyPoolBucket(this, geo.radius)}|${groups}|${matId}|${canSleep}|${ccd}`;
  }

  // A fresh desc is awake, force-free and carries the authored shape. Tumble swaps
  // restitution/combine/damping on the live colliders, the speed gate toggles enableCcd,
  // and user force/torque accumulators persist across steps — all are normalized here at
  // retirement so reuse is a pose/velocity write plus at most a couple of shape setters.
  _normalizePooledRetirement(rec) {
    if (rec.depthBox != null) rec.body.setEnabledTranslations(true, false, true, false);
    if (rec._tumbleMaterial) this.contactResponse.syncTumbleMaterial(rec, false);
    if (rec.spec && rec.ccdEnabled !== !!rec.spec.ccd && typeof rec.body.enableCcd === 'function') {
      rec.body.enableCcd(!!rec.spec.ccd);
    }
    // refreshBodySleepPolicy toggles canSleep at runtime (attachment holds, noInterp) without
    // touching the key — restore the authored eligibility so the entry matches its bucket.
    if (typeof rec.body.setCanSleep === 'function') {
      rec.body.setCanSleep(mayRapierIslandSleep(rec.entity, rec.spec));
    }
    if (typeof rec.body.resetForces === 'function') rec.body.resetForces(true);
    if (typeof rec.body.resetTorques === 'function') rec.body.resetTorques(true);
  }

  // Reuse-time conformance: a retired body can be asleep (a fresh desc is always awake),
  // and a bucket-quantized entry may need its exact authored dims re-asserted on the collider.
  // Runs after setEnabled(true): a wake call on a disabled body is a no-op in some compat
  // builds, and a fresh desc is always awake.
  _conformPooledBody(pooled, spec, geo) {
    const body = pooled.body;
    if (typeof body.wakeUp === 'function') wakeBody(body);
    const stored = pooled.geo;
    const collider = Array.isArray(pooled.colliders) ? pooled.colliders[0] : null;
    if (!collider || !geo || !stored || stored.kind !== geo.kind) return;
    if (geo.kind === 'ball') {
      if (stored.radius !== geo.radius && typeof collider.setRadius === 'function') {
        collider.setRadius(geo.radius);
      }
      return;
    }
    if (stored.capRadius !== geo.capRadius && typeof collider.setRadius === 'function') {
      collider.setRadius(geo.capRadius);
    }
    if (stored.halfHeight !== geo.halfHeight && typeof collider.setHalfHeight === 'function') {
      collider.setHalfHeight(geo.halfHeight);
    }
  }

  _syncBodyPlugins(rec) { this._bodyPlugins.sync(this, rec); }

  // `id` is the caller's single read of entity.id (the lean sync pass); other callers omit it.
  _syncRecord(entity, spec, id = entity.id, requiredMint = false) {
    const authoredBody = entity.physicsBody;
    const pending=this._pendingNativeRebuilds.get(id);
    if (pending) {
      if (pending.entity===entity && pending.life===entity.occupantGeneration) return null;
      clearPhysicsBodyNativeFailure(pending.entity,this,pending.failureReceipt);
      this._pendingNativeRebuilds.delete(entity.id);
    }
    let rec = this.records.get(id);
    const replacing = !!rec;
    if (recordBelongsToPriorLife(rec, entity)) {
      // A recycled ID does not carry its predecessor's native pose, velocities or joints.
      // Explicit save adoption/rebind has already claimed the replacement when it is allowed.
      const world = this.world;
      if (this._removeRecord(entity.id, rec, { priorLife: true }) === false || this.world !== world) return null;
      rec = null;
    }
    const preserveRebound = !!(rec && rec.spec && rec.spec.dynamic
      && rec.entity === entity && this._reboundEntityIds.has(id));
    // Compound-proxy membership is part of the collider identity: a station gaining/losing its
    // manifest (or switching manifests) rebuilds the static body, same as any other spec change.
    // Proxy resolution itself is pre-native work. A bad accessor or malformed manifest belongs
    // to this body, not to the shared solver, so it follows the same quarantine/retry lane as a
    // rolled-back native allocation instead of ending the run.
    let proxyId = null;
    try {
      proxyId = proxyIdForEntity(entity, spec);
    } catch (error) {
      if (isNativeModuleTrap(error)) throw error;
      if (rec) {
        if (rec.entity === entity) parkRecordAttachments(this, rec, true);
        if (this._removeRecord(entity.id, rec) === false) {
          if (!rec.spec.dynamic) this._noteStaticRecoilBinding(rec, entity);
          rec.entity = entity;
          return rec;
        }
      }
      this._queueNativeRebuildFailure(entity, error, spec, { preEngine: true });
      return null;
    }
    if (!recordMatchesSpec(rec, spec) || (rec && rec.proxyId !== proxyId)) {
      if (rec && rec.proxyId === proxyId && massPropertiesOnlyChanged(rec, spec) && this._updateMassPropertiesInPlace(rec, spec)) {
        this._bodyTable.activate(rec._row);
        if (!rec.spec.dynamic) this._noteStaticRecoilBinding(rec, entity);
        rec.entity = entity;
        this._captureRosterBinding(rec, entity, authoredBody);
        this._syncBodyPlugins(rec);
        if (preserveRebound) this._reboundEntityIds.delete(entity.id);
        else this._maybeResyncBodyPose(rec, entity);
        this.contactResponse.applyCcdGate(rec, entity);
        return rec;
      }
      this._reboundEntityIds.delete(entity.id);
      if (rec && rec.entity === entity && this._sleepHeld.has(rec)) {
        const held = Array.from(rec._lines);
        // A real shape/body-mode revision is an atomic native handover, not a cut or
        // suspension. Build first, excluding the old body from coincident admission;
        // keep the same line objects and earned spring state throughout the swap.
        let next;
        try {next = this._createRecord(entity, spec, rec);} catch (error) {
          if (!isIsolatedNativeAllocationFailure(error)) throw error;
          parkRecordAttachments(this, rec,true);
          this._removeRecord(entity.id,rec);
          this._queueNativeRebuildFailure(entity,error,spec);
          return null;
        }
        for (const attachment of held) {
          unlinkAttachment(this, attachment);
        }
        this._removeRecord(entity.id, rec);
        this._deferredMintEntities.delete(entity.id);
        this.records.set(entity.id, next);
        if (next.spec.dynamic) this.dynamicRecords.add(next);
        else this._addStaticRecord(next);
        for (const attachment of held) {
          if (attachment.owner === rec) attachment.owner = next;
          if (attachment.target === rec) attachment.target = next;
          try {
            if (attachment.owner.entity!==attachment.ownerEntity || attachment.target.entity!==attachment.targetEntity
              || attachment.ownerEntity.occupantGeneration!==attachment.ownerLife
              || attachment.targetEntity.occupantGeneration!==attachment.targetLife) throw new Error('attachment life changed');
            linkAttachment(this, attachment);
          } catch {
            this._suspendedAttachments.set(attachment.id, {
              attachment, withdrawn: new Set([entity]), preserveSpring:true,
              owner:attachment.ownerEntity, ownerLife:attachment.ownerLife,
              target:attachment.targetEntity, targetLife:attachment.targetLife,
            });
          }
        }
        this.contactResponse.applyCcdGate(next, entity);
        this._captureRosterBinding(next, entity, authoredBody);
        return next;
      }
      if (rec && this._removeRecord(entity.id, rec) === false) {
        // A live attachment holds the old body; keep the existing record so its replacement
        // would not orphan a body that stays in the world. The spec change retries each sync.
        if (!rec.spec.dynamic) this._noteStaticRecoilBinding(rec, entity);
        rec.entity = entity;
        return rec;
      }
      let next;
      try {next = this._createRecord(entity, spec, null, { budgeted: !requiredMint, replacing });} catch (error) {
        if (!isIsolatedNativeAllocationFailure(error)) throw error;
        this._queueNativeRebuildFailure(entity,error,spec);
        return null;
      }
      if (next === BODY_MINT_DEFERRED) {
        // Over this pass's native mint budget: the entity is logically alive and retries
        // with a fresh budget next sync. Any predecessor record was already retired above.
        if (spec.dynamic) this._deferredMintEntities.set(entity.id, entity);
        else this._deferredStaticLayer = true;
        return null;
      }
      this._deferredMintEntities.delete(entity.id);
      this.records.set(entity.id, next);
      if (next.spec.dynamic) this.dynamicRecords.add(next);
      else this._addStaticRecord(next);
      this.contactResponse.applyCcdGate(next, entity);
      this._bodyPlugins.resident(this, next);
      this._captureRosterBinding(next, entity, authoredBody);
      return next;
    }
    if (!rec.spec.dynamic) this._noteStaticRecoilBinding(rec, entity);
    else if (rec.entity !== entity) this._bodyTable.activate(rec._row);
    rec.entity = entity;
    this._syncBodyPlugins(rec);
    this._captureRosterBinding(rec, entity, authoredBody);
    this._syncRecordMotion(rec, entity, id, preserveRebound, entity.type);
    return rec;
  }

  _syncRecordMotion(rec, entity, id, preserveRebound, type) {
    if (this._bodyTable.resting(rec._row)) checkRestingInputs(this._bodyTable, rec._row, entity);
    if (preserveRebound) this._reboundEntityIds.delete(id);
    else this._maybeResyncBodyPose(rec, entity);
    this.contactResponse.applyCcdGate(rec, entity, type);
  }

  _captureRosterBinding(rec, entity, body) {
    if (!rec.spec.dynamic || entity.physicsBody !== body) return;
    const row = this._ensureRow(rec);
    const table = this._bodyTable;
    const type = entity.type;
    const life = entity.occupantGeneration;
    if (table.entities[row] === entity && table.rosterBody[row] === body
      && table.rosterSpec[row] === rec.spec && table.rosterType[row] === type && table.rosterLife[row] === life) return;
    table.entities[row] = entity;
    table.rosterBody[row] = body;
    table.rosterSpec[row] = rec.spec;
    table.rosterType[row] = type;
    table.rosterLife[row] = life;
    table.rosterProxyId[row] = rec.proxyId;
    const pos = entity.pos;
    table.rosterPos[row] = pos;
    table.slot[row] = ColumnVec3.tableOf(pos) ? ColumnVec3.slotOf(pos) : -1;
    table.rosterFlags[row] = (rec.ccdEnabled ? ROSTER_CCD : 0)
      | (rec.floorBody === true ? ROSTER_FLOOR : 0)
      | (this._bodyPlugins.articulated(rec) ? ROSTER_WORKFLEET : 0);
  }

  // ---- body table access (physicsBodyTable.js) ----
  // A record's row in this owner's table, or -1 for a stand-in record the table does not hold.
  _rowOf(rec) {
    const row = rec._row;
    return this._bodyTable.owns(row, rec) ? row : -1;
  }

  // The record's row, adopting one for a record the table does not hold yet (a record built or
  // swapped in outside the owner). A record without a kinematics view gets one, carrying any plain
  // kinematics object it arrived with into the row.
  _ensureRow(rec) {
    const table = this._bodyTable;
    const row = rec._row;
    if (table.owns(row, rec)) return row;
    const view = rec.kinematics;
    const ownView = view instanceof RowKinematics && view.table === table;
    // A foreign view (another table) or a plain kinematics object: read it before the record's
    // _row moves, since a foreign view resolves its values through that field.
    let known = false;
    let x = 0;
    let z = 0;
    let vx = 0;
    let vz = 0;
    let yaw = 0;
    let wy = 0;
    if (!ownView && view && typeof view === 'object' && view.x !== undefined) {
      known = true;
      x = view.x; z = view.z; vx = view.vx; vz = view.vz; yaw = view.yaw; wy = view.wy;
    }
    const next = rec._row = table.adopt(rec, rec.entity);
    const pred = rec.expected;
    if (pred) table.setPrediction(next, pred.x, pred.z, pred.vx, pred.vz, pred.yaw, pred.wy);
    rec.expected = table.predictionView(next);
    if (!ownView) {
      if (known) table.setKinematics(next, x, z, vx, vz, yaw, wy);
      rec.kinematics = table.kinematicsView(rec);
    }
    return next;
  }

  // The record's kin row, zero-filled when it holds no kinematics yet (what the old
  // `rec.kinematics || (rec.kinematics = { x: 0, ... })` created).
  _kinRow(rec) {
    const row = this._ensureRow(rec);
    const table = this._bodyTable;
    if (!table.kinKnown(row)) table.setKinematics(row, 0, 0, 0, 0, 0, 0);
    return row;
  }

  // One published kinematics field of a record (column kinX, kinZ, kinVx, kinVz, kinYaw or kinWy),
  // or undefined when it has none. A record the table does not hold answers from its own view.
  _kinOf(rec, column) {
    const row = this._rowOf(rec);
    const table = this._bodyTable;
    if (row >= 0) return table.kinKnown(row) ? table[column][row] : undefined;
    const k = rec && rec.kinematics;
    return k ? k[KIN_VIEW_FIELD[column]] : undefined;
  }

  // Mark post-solve readback parts the owner just wrote (a record without a readback has none).
  _markPostDirty(rec, bits) {
    const row = this._rowOf(rec);
    if (row >= 0) this._bodyTable.markPostDirty(row, bits);
  }

  // Offsets into table.post with the named part current. A part is used from the readback while
  // the readback holds it unwritten (translation: only within the tick it was read); otherwise it
  // is read live into the column, leaving the flags as they were (the old per-record scratch read
  // a dirty or absent part live every time).
  _postPose(rec, row) {
    const table = this._bodyTable;
    if ((table.postFlags[row] & (POST_HAS | POST_P_DIRTY)) !== POST_HAS
      || rec._postStepReadTick !== this.tick) this._readBodyRow(row, BODY_TRANSLATION);
    return row * POST_STRIDE;
  }

  _postLinvel(row) {
    const table = this._bodyTable;
    if ((table.postFlags[row] & (POST_HAS | POST_V_DIRTY)) !== POST_HAS) this._readBodyRow(row, BODY_LINVEL);
    return row * POST_STRIDE;
  }

  _postAngvel(row) {
    const table = this._bodyTable;
    if ((table.postFlags[row] & (POST_HAS | POST_W_DIRTY)) !== POST_HAS) this._readBodyRow(row, BODY_ANGVEL);
    return row * POST_STRIDE;
  }

  _postRotation(row) {
    const table = this._bodyTable;
    if ((table.postFlags[row] & (POST_HAS | POST_Q_READ | POST_Q_DIRTY)) !== (POST_HAS | POST_Q_READ)) {
      this._readBodyRow(row, BODY_ROTATION);
    }
    return row * POST_STRIDE;
  }

  // Mirror the f32 translation just written to (or read from) the record's body. The Float32
  // column stores exactly Math.fround(x), the value Rapier holds.
  _setBodyPose(rec, x, z) {
    const row = rec._row;
    const table = this._bodyTable;
    if (table.owns(row, rec)) table.setPose(row, x, z);
  }

  // The body's f32 planar pose: the row's mirror when known, else a live read (the same f32 the
  // mirror would hold), which then fills the mirror. Returns a shared scratch.
  _bodyPose(rec) {
    const row = this._rowOf(rec);
    const table = this._bodyTable;
    if (row >= 0 && (table.flags[row] & ROW_FLAG_POSE_KNOWN) !== 0) {
      _bodyPoseScratch.x = table.poseX[row];
      _bodyPoseScratch.z = table.poseZ[row];
      return _bodyPoseScratch;
    }
    const p = rec.mount || bodyTranslation(rec.body);
    _bodyPoseScratch.x = p.x;
    _bodyPoseScratch.z = p.z;
    if (row >= 0) table.setPose(row, p.x, p.z);
    return _bodyPoseScratch;
  }

  _maybeResyncBodyPose(rec, entity, row = rec ? this._rowOf(rec) : -1) {
    if (!rec || !rec.body || !entity) return false;
    if (rec.mount) {
      if (entity.flags?.noInterp) entity.flags.noInterp = false;
      return false;
    }
    const noInterp = !!(entity.flags && entity.flags.noInterp);
    // The body table's pose columns mirror the body's stored f32 translation (maintained at
    // every setTranslation site and refreshed post-step by floorPhysics.enforcePlane), so this comparison
    // usually avoids a WASM object allocation entirely. Falls back to a live read for a record
    // the table does not hold or whose mirror is not known.
    const table = this._bodyTable;
    const known = row >= 0 && (table.flags[row] & ROW_FLAG_POSE_KNOWN) !== 0;
    if (!noInterp && known) {
      // The owner normalizes its origin on creation and rebase. Compare in the same subtraction
      // order as globalToFrame without writing the scratch position used by actual repairs.
      // A column-backed position is read straight from its transform columns (no getters).
      const pos = entity.pos;
      const columns = ColumnVec3.tableOf(pos);
      let ex;
      let ez;
      if (columns !== null) {
        const slot = ColumnVec3.slotOf(pos);
        ex = columns.pos.x[slot];
        ez = columns.pos.z[slot];
      } else {
        ex = pos && pos.x;
        ez = pos && pos.z;
      }
      const dx = finite(ex) - this._frameOrigin.x - finite(table.poseX[row]);
      const dz = finite(ez) - this._frameOrigin.z - finite(table.poseZ[row]);
      if (dx * dx + dz * dz <= POSE_RESYNC_EPS2) return false;
    }
    const local = globalToFrame(entity.pos, this._frameOrigin, this._frameScratch);
    if (!known) {
      const p = bodyTranslation(rec.body);
      const px = p.x;
      const pz = p.z;
      if (row >= 0) table.setPose(row, px, pz);
      const dx = local.x - finite(px);
      const dz = local.z - finite(pz);
      if (!noInterp && dx * dx + dz * dz <= POSE_RESYNC_EPS2) return false;
    }
    // Continue marks restored entities noInterp even when a fixed authored root is
    // already exact. Rapier's setter normalizes the descriptor's f32 quaternion again;
    // that unnecessary rewrite invalidates Orchard's strict native geometry custody.
    // Only the existing exact canonical check permits this no-op, never a tolerance.
    if (this._bodyPlugins.custody.rootMatches(this, rec, entity)) {
      if (noInterp && entity.flags) entity.flags.noInterp = false;
      return false;
    }

    let resyncX = local.x;
    const resyncZ = local.z;
    // Coincident-center guard (same invariant as _createRecord): a scripted teleport must not
    // land the body concentric with another either — the degenerate narrow phase does not care
    // how the pair got there. The record is excluded so it can never match itself.
    if (!contactMaterialFor(entity, rec.spec).ghost && entity.pos
      && Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z)) {
      const slotted = this._resolveCoincidentSpawnSlot(
        resyncX, resyncZ, entity, rec.spec, rec);
      if (slotted !== resyncX) {
        resyncX = slotted;
        const g = frameToGlobal({ x: resyncX, z: resyncZ }, this._frameOrigin, this._globalScratch);
        entity.pos.x = g.x;
        entity.pos.z = g.z;
      }
    }

    const yaw = finite(entity.rot);
    const vx = finite(entity.vel && entity.vel.x);
    const vz = finite(entity.vel && entity.vel.z);
    const wy = boundedYawRate(entity.angVel);
    // FLOOR-GRAVITY-1: a gameplay move of a floor body moves it across the floor; its height,
    // attitude, fall and tumble stay the solver's.
    const floorBody = rec.floorBody === true;
    wakeLoads(this, rec);
    _vecWriteScratch.x = resyncX;
    _vecWriteScratch.y = floorBody || rec.depthBox != null ? finite(bodyTranslation(rec.body).y) : 0;
    _vecWriteScratch.z = resyncZ;
    setBodyTranslation(rec.body, _vecWriteScratch, true);
    this._setBodyPose(rec, resyncX, resyncZ);
    this._markPostDirty(rec, POST_P_DIRTY);
    if (!floorBody) setBodyRotation(rec.body, quatFromYawInto(yaw, _quatWriteScratch), true);
    invalidatePreStepYaw(rec);
    const vyKeep = floorBody || rec.depthBox != null ? finite(bodyLinvel(rec.body).y) : 0;
    _vecWriteScratch.x = vx;
    _vecWriteScratch.y = vyKeep;
    _vecWriteScratch.z = vz;
    setBodyLinvel(rec.body, _vecWriteScratch, true);
    if (!floorBody) {
      _vecWriteScratch.x = 0;
      _vecWriteScratch.y = -wy;
      _vecWriteScratch.z = 0;
      setBodyAngvel(rec.body, _vecWriteScratch, true);
    }
    wakeSleepingBody(this, rec);
    this._bodyTable.setKinematics(this._ensureRow(rec), resyncX, resyncZ, vx, vz, yaw, wy);
    rec.snapshot.id = entity.id;
    const snapshot = rec.snapshot[SNAPSHOT_SCALARS];
    snapshot.x = entity.pos && entity.pos.x;
    snapshot.z = entity.pos && entity.pos.z;
    snapshot.yaw = yaw;
    snapshot.vx = vx;
    snapshot.vz = vz;
    snapshot.wy = wy;
    rec.snapshot.revision = rec.revision;
    if (noInterp && entity.flags) entity.flags.noInterp = false;
    return true;
  }

  _reprojectAllBodiesToFrame() {
    const room = this._fixedRoom;
    if (room) setBodyTranslation(room.body, {
      x: room.x - this._frameOrigin.x, y: 0, z: room.z - this._frameOrigin.z,
    }, false);
    for (const rec of this.records.values()) {
      if (!rec.entity || !rec.body) continue;
      const local = globalToFrame(rec.entity.pos, this._frameOrigin, this._frameScratch);
      _vecWriteScratch.x = local.x;
      _vecWriteScratch.y = rec.floorBody || rec.depthBox != null ? finite(bodyTranslation(rec.body).y) : 0;
      _vecWriteScratch.z = local.z;
      if (rec.mount) {
        rec.mount.x = local.x;
        rec.mount.z = local.z;
      } else setBodyTranslation(rec.body, _vecWriteScratch, !this._bodyTable.resting(rec._row));
      this._setBodyPose(rec, local.x, local.z);
      this._markPostDirty(rec, POST_P_DIRTY);
      const kinRow = this._kinRow(rec);
      this._bodyTable.kinX[kinRow] = local.x;
      this._bodyTable.kinZ[kinRow] = local.z;
      const snapshot = rec.snapshot[SNAPSHOT_SCALARS];
      snapshot.x = rec.entity.pos && rec.entity.pos.x;
      snapshot.z = rec.entity.pos && rec.entity.pos.z;
    }
  }

  _globalPointToFrameLocal(source, fallbackTranslation, out = null) {
    if (source && typeof source === 'object' && (source.x != null || source.z != null)) {
      const local = globalToFrame(source, this._frameOrigin, this._frameScratch);
      const o = out || { x: 0, y: 0, z: 0 };
      o.x = local.x;
      o.y = finite(source.y);
      o.z = local.z;
      return o;
    }
    return worldPoint(source, fallbackTranslation);
  }

  _updateMassPropertiesInPlace(rec, spec) {
    if (!rec.body || typeof rec.body.setAdditionalMassProperties !== 'function') return false;
    try {
      rec.body.setAdditionalMassProperties(
        spec.mass,
        vector3(spec.centerOfMass),
        { x: 1, y: spec.inertiaY, z: 1 },
        { x: 0, y: 0, z: 0, w: 1 },
        true,
      );
      rec.body.recomputeMassPropertiesFromColliders();
      rec.spec = spec;
      rec.revision = spec.revision;
      rec.snapshot.revision = spec.revision;
      rec.effectiveMass = spec.mass;
      rec.effectiveInertiaY = spec.inertiaY;
      rec.bodyResponseMassScale = 1;
      rec.bodyResponseInertiaScale = 1;
      return true;
    } catch (_) {
      return false;
    }
  }

  _writeSyncDiagnostics(mode, full, statics, dynamics, staticVersion) {
    const diag = this._diagnostics;
    diag.syncMode = mode;
    diag.syncFullEntities = full;
    diag.syncStaticEntities = statics;
    diag.syncDynamicEntities = dynamics;
    diag.syncStaticVersion = staticVersion;
  }

  _applyCommand(rec, command) {
    if (command.control) {
      const force = planeForceInto(command.control.force, _planeForceScratch);
      const torque = yawTorqueInto(command.control.torque, _yawTorqueScratch);
      rec.body.addForce(force, true);
      const angular = bodyAngvel(rec.body);
      cachePreStepAngular(rec, angular.x, angular.y, angular.z);
      const currentGameWy = boundedYawRate(-angular.y);
      const inertiaY = positive(rec.effectiveInertiaY, rec.spec.inertiaY);
      const minTorque = (-SANE_MAX_YAW_RATE - currentGameWy) * inertiaY / this.fixedDt;
      const maxTorque = (SANE_MAX_YAW_RATE - currentGameWy) * inertiaY / this.fixedDt;
      if (!Number.isFinite(minTorque) || !Number.isFinite(maxTorque)) {
        throw new RangeError(
          `SG-02 cannot bound control yaw torque: inertiaY=${inertiaY}, fixedDt=${this.fixedDt}`);
      }
      torque.y = clamp(torque.y, minTorque, maxTorque);
      if (torque.y !== 0) {
        torque.y = -torque.y;
        rec.body.addTorque(torque, true);
        torque.y = -torque.y;
      }
      rec._forceTotalsDirty = rec._forcesDirty = true;
      add3Into(rec.appliedForce, force);
      add3Into(rec.appliedTorque, torque);
      add3Into(rec.controlForce, force);     // continuous-only tracker for the structural-give
      add3Into(rec.controlTorque, torque);   // baseline (impulses mutate velocity immediately)
      rec.maxSpeed = positive(command.control.maxSpeed, Infinity);
      rec._tumbling = command.control.mode === 'tumbling';
    }
    for (const impulse of command.impulses || []) {
      const before = journalFor() ? bodyLinvel(rec.body) : null;
      applyBodyImpulse(rec.body, planeForceInto(impulse, _planeForceScratch), true);
      if (rec.floorBody && this._floorLaw && impulse.kind === 'telekinesis' && !rec._floorCarried && !rec._craneHeld) {
        const aim = impulse.provenance?.throwAim;
        if (aim !== undefined) launchFloorThrow(rec, this._floorLaw, aim, this.fixedDt);
        else if (rec._floorThrow) endFloorThrow(rec); // Cold Grip stopped a throw
      }
      // S1: impulse provenance — a queued impulse moved this body, so it reads as "thrown"
      // for the bowling-pin rule inside the provenance window. Cost is one int per impulse.
      if (Math.hypot(finite(impulse.x), finite(impulse.z)) > 0) rec._impulseStampTick = this.tick;
      if (before) observeAppliedImpulse(rec.entity, before, bodyLinvel(rec.body), impulse.provenance, impulse.tick ?? this.tick, impulse.kind);
    }
    for (const impulse of command.torqueImpulses || []) {
      // A hull already loose in the previous native solve received the contact's angular
      // impulse there, through its actual shape and inertia. The legacy hitstun entry
      // spin is a control consequence, not a second physical hit. Keep it for a newly
      // disabled helm; deliberate weapon/throw torque remains unmarked and passes through.
      if (impulse.kind === 'contact_tumble_entry' && rec._tumbleMaterial === true) continue;
      applyYawTorqueImpulse(rec, impulse, impulse);
    }
  }

  // PQ-133.04: apply a consumed projectile bounce continuation to the real Rapier body.
  // setLinvel to the outgoing velocity, setTranslation to the entity's mirrored pose — the
  // command membrane's nudge along the outgoing velocity owns de-penetration exactly once —
  // or to the body pose plus the offset when no mirrored pose exists, setRotation to the
  // outgoing yaw, then wake the body. This is the authoritative-body half of the same write.
  _applyProjectileContinuation(rec, continuation) {
    if (!rec || !rec.body || !continuation) return false;
    const vx = finite(continuation.velocity && continuation.velocity.x);
    const vz = finite(continuation.velocity && continuation.velocity.z);
    const yaw = wrapAngle(finite(continuation.yaw));
    const entityPos = rec.entity && rec.entity.pos;
    let px;
    let pz;
    if (entityPos && Number.isFinite(entityPos.x) && Number.isFinite(entityPos.z)) {
      const local = globalToFrame(entityPos, this._frameOrigin, this._frameScratch);
      px = finite(local.x);
      pz = finite(local.z);
    } else {
      const ox = finite(continuation.offset && continuation.offset.x);
      const oz = finite(continuation.offset && continuation.offset.z);
      const pose = bodyTranslation(rec.body);
      px = finite(pose.x) + ox;
      pz = finite(pose.z) + oz;
    }
    _vecWriteScratch.x = px;
    _vecWriteScratch.y = 0;
    _vecWriteScratch.z = pz;
    setBodyTranslation(rec.body, _vecWriteScratch, true);
    this._setBodyPose(rec, px, pz);
    this._markPostDirty(rec, POST_P_DIRTY);
    setBodyRotation(rec.body, quatFromYawInto(yaw, _quatWriteScratch), true);
    invalidatePreStepYaw(rec);
    _vecWriteScratch.x = vx;
    _vecWriteScratch.y = 0;
    _vecWriteScratch.z = vz;
    setBodyLinvel(rec.body, _vecWriteScratch, true);
    wakeSleepingBody(this, rec);
    const kinRow = this._kinRow(rec);
    const table = this._bodyTable;
    table.kinX[kinRow] = px;
    table.kinZ[kinRow] = pz;
    table.kinVx[kinRow] = vx;
    table.kinVz[kinRow] = vz;
    table.kinYaw[kinRow] = yaw;
    return true;
  }

  setFloorLaw(law) {
    const changed = this.floorPhysics.setFloorLaw(law);
    if (changed) {
      for (const row of this._bodyTable.restingRows()) {
        const rec = this._bodyTable.records[row];
        if (rec.floorBody) wakeSleepingBody(this, rec);
      }
    }
    return changed;
  }
  setDepthBoxes(boxes) { this.floorPhysics.setDepthBoxes(boxes); }
  floorLaw() { return this.floorPhysics.floorLaw(); }
  floorBodyBound(entity) { return this.floorPhysics.floorBodyBound(entity); }
  sweepFloorBody(out, entity, start, end, radius) { return this.floorPhysics.sweepFloorBody(out, entity, start, end, radius); }
  drainFloorLandings() { return this.floorPhysics.drainFloorLandings(); }

  // Publish the row's kin columns to the entity (through its transform slots when it has them)
  // and stamp the snapshot scalars.
  _syncEntityFromKinematics(rec, row) {
    const table = this._bodyTable;
    const entity = rec.entity;
    const pos = entity.pos || (entity.pos = { x: 0, z: 0 });
    const vel = entity.vel || (entity.vel = { x: 0, z: 0 });
    _kinGlobalScratch.x = table.kinX[row];
    _kinGlobalScratch.z = table.kinZ[row];
    const global = frameToGlobal(_kinGlobalScratch, this._frameOrigin, this._globalScratch);
    const gx = global.x;
    const gz = global.z;
    const vx = table.kinVx[row];
    const vz = table.kinVz[row];
    const yaw = table.kinYaw[row];
    const wy = table.kinWy[row];
    const posColumns = ColumnVec3.tableOf(pos);
    if (posColumns !== null) {
      const slot = pos === table.rosterPos[row] ? table.slot[row] : ColumnVec3.slotOf(pos);
      posColumns.pos.x[slot] = gx;
      posColumns.pos.z[slot] = gz;
      posColumns.notePoseWriteback(slot);
    } else {
      pos.x = gx;
      pos.z = gz;
    }
    const velColumns = ColumnVec3.tableOf(vel);
    if (velColumns !== null) {
      const slot = ColumnVec3.slotOf(vel);
      velColumns.vel.x[slot] = vx;
      velColumns.vel.z[slot] = vz;
    } else {
      vel.x = vx;
      vel.z = vz;
    }
    entity.rot = yaw;
    entity.angVel = wy;
    const snapshotRecord = rec.snapshot;
    snapshotRecord.id = entity.id;
    const snapshot = snapshotRecord[SNAPSHOT_SCALARS];
    snapshot.x = gx;
    snapshot.z = gz;
    snapshot.yaw = yaw;
    snapshot.vx = vx;
    snapshot.vz = vz;
    snapshot.wy = wy;
    snapshotRecord.revision = rec.revision;
  }

  _publishTelemetry(rec) {
    if (!this.publishTelemetry) return;
    if (!rec.spec.dynamic) return;
    if (rec.entity?.physicsTelemetryRequested !== true) return;
    // Store raw post-solve scalars lazily; frozen vectors and thruster authority materialize only on read.
    const mass = positive(rec.effectiveMass, rec.spec.mass);
    const inertiaY = positive(rec.effectiveInertiaY, rec.spec.inertiaY);
    const af = rec.appliedForce;
    const at = rec.appliedTorque;
    capturePhysicsTelemetryLazy(
      rec.entity, this.tick, rec.body.handle, true, rec.ccdEnabled, mass, inertiaY,
      af.x, af.y, af.z, at.x, at.y, at.z, this.mode,
    );
  }
}

async function loadRapierCompat() {
  return loadRapierCompatRuntime();
}

// Every field the fixed step writes onto a record, declared at mint in one fixed order with the
// value an unwritten field reads as (undefined). Records used to gain these fields in whatever
// order their first step reached them, so the dynamic set spread over seven hidden classes and
// every `rec.x` in the step's passes was a megamorphic lookup. One order gives one shape.
function declareSteppedRecordFields(record) {
  record._forceTotalsDirty = false;
  record._forcesDirty = undefined;
  record._hadCommand = undefined;
  record._tumbling = undefined;
  record._tumbleMaterial = undefined;
  record._sleepAllowed = undefined;
  record._skippedSleepKinematics = undefined;
  record._impulseStampTick = undefined;
  record._preStepAngvelX = undefined;
  record._preStepAngvelY = undefined;
  record._preStepAngvelZ = undefined;
  record._playerYawCeilingApplied = undefined;
}

function worldPoint(source, fallback = zero3()) {
  return { x: finite(source && source.x, fallback.x), y: finite(source && source.y, 0), z: finite(source && source.z, fallback.z) };
}

function planeForce(value) {
  const v = vector3(value);
  return { x: v.x, y: 0, z: v.z };
}

function yawTorque(value) {
  const v = vector3(value);
  return { x: 0, y: v.y, z: 0 };
}

// Write-side scratches for the 60 Hz command/spring passes. Rapier setters copy fields into WASM
// synchronously, so a shared literal is consumed before the next write touches it.
const _planeForceScratch = { x: 0, y: 0, z: 0 };
const _yawTorqueScratch = { x: 0, y: 0, z: 0 };
const _bodyPoseScratch = { x: 0, z: 0 };
const _kinGlobalScratch = { x: 0, z: 0 };

function planeForceInto(value, out) {
  out.x = finite(value && value.x);
  out.y = 0;
  out.z = finite(value && value.z);
  return out;
}

function yawTorqueInto(value, out) {
  out.x = 0;
  out.y = finite(value && value.y);
  out.z = 0;
  return out;
}

function applyYawTorqueImpulse(rec, value, evidence = null) {
  if (!rec || !rec.spec || !rec.spec.dynamic || !rec.body || typeof rec.body.setAngvel !== 'function') return false;
  const impulseY = finite(value && value.y);
  if (impulseY === 0) return true;
  const inertiaY = positive(rec.effectiveInertiaY, rec.spec.inertiaY);
  let current;
  if (rec._preStepAngularCaptureOpen === true && rec._preStepAngularValid === true) {
    // A command's continuous-torque clamp already sampled this body for the current pre-step
    // interval. Queued yaw impulses are ordered after that clamp, so consume the retained scalar
    // and update it below instead of allocating another Rapier vector wrapper.
    current = finite(rec._preStepAngvelY);
  } else {
    const angular = rec.body.angvel && bodyAngvel(rec.body);
    current = finite(angular && angular.y);
    cachePreStepAngular(rec, angular && angular.x, angular && angular.y, angular && angular.z);
  }
  // Rapier's applyTorqueImpulse currently produces zero yaw on our Y-only rotation-constrained
  // bodies. The owner is the sanctioned body writer, so apply the identical J = I*deltaOmega
  // relation explicitly rather than leaking an entity.angVel fallback into gameplay systems.
  // FLOOR-GRAVITY-1: a free body under a floor law keeps its tumble (x/z spin); a yaw kick only
  // changes the yaw rate. Every planar body has no x/z spin to keep.
  let keepX = 0;
  let keepZ = 0;
  if (rec.floorBody === true) {
    const full = bodyAngvel(rec.body);
    keepX = finite(full && full.x);
    keepZ = finite(full && full.z);
  }
  _vecWriteScratch.x = keepX;
  const nextY = current - impulseY / inertiaY;
  _vecWriteScratch.y = nextY;
  _vecWriteScratch.z = keepZ;
  setBodyAngvel(rec.body, _vecWriteScratch, true);
  cachePreStepAngular(rec, keepX, nextY, keepZ);
  // The post-write angvel() allocates a fresh Rapier vector; observeAppliedSurfaceTorque
  // returns early without a journal, so only pay the read when a journal exists.
  if (journalFor()) observeAppliedSurfaceTorque(rec.entity, -current, -bodyAngvel(rec.body).y, evidence);
  return true;
}

function add3Into(a, b) {
  a.x += b.x;
  a.y += b.y;
  a.z += b.z;
  return a;
}

function setZero3(value) {
  value.x = 0;
  value.y = 0;
  value.z = 0;
  return value;
}

function quantize(value, quantum) {
  return Math.round(finite(value) / quantum) * quantum;
}

// Keep the last published pose independent of the mutable entity and live native body.
// Normal play rarely consumes the diagnostic snapshot, so round only when a reader asks.
const BODY_SNAPSHOT_FIELDS = Object.fromEntries(['x', 'z', 'yaw', 'vx', 'vz', 'wy'].map((key) => [
  key,
  {
    enumerable: true,
    get() {
      const scalars = this[SNAPSHOT_SCALARS];
      return quantize(scalars[key], scalars.quantum);
    },
  },
]));

function createBodySnapshot(quantum, id, x, z, yaw, vx, vz, wy, revision) {
  const snapshot = { id };
  Object.defineProperties(snapshot, BODY_SNAPSHOT_FIELDS);
  Object.defineProperty(snapshot, SNAPSHOT_SCALARS, { value: { quantum, x, z, yaw, vx, vz, wy } });
  snapshot.revision = revision;
  return snapshot;
}

function excludesImplicitRosterProxy(entity, body, type) {
  return (type === 'pickup' || type === 'sensor' || type === 'projectile')
    && body.collisionProxyManifest == null && entity.data?.collisionProxy == null;
}

function recordMatchesSpec(rec, spec) {
  if (!rec || !spec) return false;
  return rec.revision === spec.revision &&
    rec.spec.dynamic === spec.dynamic &&
    rec.spec.ccd === spec.ccd &&
    rec.spec.radius === spec.radius &&
    rec.spec.shape === spec.shape &&
    rec.spec.mass === spec.mass &&
    rec.spec.inertiaY === spec.inertiaY &&
    rec.spec.material === spec.material &&   // material drives collider friction/restitution/groups
    rec.spec.contact === spec.contact;
}

// Measured skins (`skin:<census row>`) ride fixed bodies and eligible solid dynamics alike;
// closed dynamic skins compact to one tolerance-checked convex hull (`skin:<row>:hull`), openings
// and non-fitting silhouettes keep the bounded compound — deterministic across save/reload (Package C).
function proxyManifestForBody(entity, spec) {
  const manifest = resolveCollisionProxyManifest(entity);
  if (manifest && spec && spec.dynamic && typeof manifest.id === 'string' && manifest.id.startsWith('skin:')) {
    if (!isCompoundSkinDynamicEligible(entity)) return null;
  }
  return manifest;
}

function proxyIdForEntity(entity, spec) {
  const manifest = proxyManifestForBody(entity, spec);
  return manifest ? manifest.id : null;
}

// Quantize a collider dimension into a pool bucket. Reuse re-asserts the exact authored
// size on the collider, so the bucket only trades hit rate for a setter call. When the
// runtime lacks the shape setters the key degrades to exact values — a pooled collider can
// never keep a size the entity did not ask for.
function bodyPoolBucket(owner, value) {
  if (!owner._poolCanReshape) return `x${value}`;
  return Math.round(value / BODY_POOL_RADIUS_QUANTUM);
}

// The single-collider geometry a fresh mint would build, mirroring the collider-desc
// selection in _createRecord. Multi-collider classes (compound proxies) are rejected by
// the caller's proxyManifest check, so only the ball and craft-capsule paths remain.
function pooledColliderGeometry(entity, spec) {
  if (spec.shape === 'capsule' || (!spec.shape && (entity.type === 'ship' || entity.type === 'drone'))) {
    const proportions = resolveCraftProportions(entity, spec);
    const ref = positive(spec && spec.radius, positive(entity && entity.radius, 14));
    const length = Math.max(0.1, positive(proportions && proportions.length, 1.35) * ref);
    const halfWidth = Math.max(0.1, positive(proportions && proportions.halfWidth, 0.42) * ref);
    const com = spec.centerOfMass || {};
    return {
      kind: 'cap',
      capRadius: halfWidth,
      halfHeight: Math.max(0, (length * 0.5) - halfWidth),
      comX: finite(com.x, 0),
      comZ: finite(com.z, 0),
    };
  }
  return { kind: 'ball', radius: spec.radius };
}

// Pool eligibility: dynamic, single-collider, and built by the ordinary desc path. Orchard
// frames/pods and workfleet-articulated bodies carry post-mint collider mutation the pool
// cannot replay, so they mint fresh (and retire by removal, not reuse).
function poolGeometryFor(plugins, entity, spec, proxyManifest, preparation) {
  if (!spec || spec.dynamic !== true || proxyManifest || preparation) return null;
  if (plugins.requiresFreshBody(entity)) return null;
  return pooledColliderGeometry(entity, spec);
}

export {
  ENEMY_SILHOUETTE_PROPORTIONS, TRAFFIC_ROLE_PROPORTIONS, FACTION_HULL_PROPORTIONS,
  CRAFT_COLLISION_PROPORTIONS, resolveCraftProportions,
} from './craftProportions.js';

export const SG02_PUBLISH_BODIES_PER_TICK = 64;

function publishSlicedBody(rec) {
  const entity = rec.entity;
  if (entity?.data?.collisionTearOff === true) return true;
  return entity && !entity.isPlayer && !['ship', 'drone', 'station', 'rock', 'asteroid', 'wreck'].includes(entity.type);
}

// Lantern Ward's lamp seats in the cradle's open center well by construction. The cradle's
// conservative body centre is concentric with the lamp, but its collision rails intentionally
// leave that well empty; treating the pair as a degenerate contact would tear the authored seat
// apart whenever both bodies are reconstructed in lamp-first order.
function lanternWardOpenWellPair(entityA, entityB) {
  const a = entityA?.data?.lanternWardRole, b = entityB?.data?.lanternWardRole;
  return (a === 'cradle' && b === 'lamp') || (a === 'lamp' && b === 'cradle');
}

// Would the two bodies actually form a contact pair? The coincident-spawn ladder must model the
// same rule as the collider builders: membership-vs-filter in both directions. Ghost materials
// produce empty groups, and pickups vs craft never pair — neither may trigger or force a nudge.
function collisionPairsForm(entityA, specA, entityB, specB) {
  const groupsA = computeCollisionGroups(entityA, specA, contactMaterialFor(entityA, specA));
  const groupsB = computeCollisionGroups(entityB, specB, contactMaterialFor(entityB, specB));
  const memberA = (groupsA >>> 16) & 0xffff;
  const memberB = (groupsB >>> 16) & 0xffff;
  return (memberA & (groupsB & 0xffff)) !== 0 && (memberB & (groupsA & 0xffff)) !== 0;
}

// The degenerate narrow-phase window for one collider, captured in body-local planar terms.
// A capsule's hazard is its whole spine segment: a partner centre within the band around the
// segment leaves EPA without a unique closest feature, and the Package D solver detonates on
// the residual overlap (Package D measured it detonating even at the cap-centre boundary, so
// the window extends COINCIDENT_SPAWN_AXIAL_EPS past each end). Balls, cuboids, and offset
// primitives degenerate only about their own centre — the halfLen-0 special case that matches
// the original measured ±~1.5-2 WU concentric window.
// Compose the original proxy's local orientation with the wall's XZ yaw.
// A capsule can tilt off the Y axis, so the full quaternion matters.
function mountOnRoom(desc, yaw, x, z) {
  const t = desc.translation, q = desc.rotation;
  const c = Math.cos(yaw), s = Math.sin(yaw);
  desc.setTranslation(x + c * t.x - s * t.z, t.y, z + s * t.x + c * t.z);
  const w = Math.cos(yaw / 2), y = -Math.sin(yaw / 2);
  desc.setRotation({ x: w * q.x + y * q.z, y: w * q.y + y * q.w,
    z: w * q.z - y * q.x, w: w * q.w - y * q.y });
}

function canReachCoincidentWindow(spines, dx, dz) {
  if (!spines?.length) return true; // preserve the existing point fallback
  const distance = Math.max(Math.abs(dx), Math.abs(dz));
  for (const spine of spines) {
    // An axis-aligned bound of the rotated offset, spine and its two margins.
    // Read current offsets because authored articulation can change them.
    const reach = Math.abs(spine.ox) + Math.abs(spine.oz) + spine.halfLen
      + COINCIDENT_SPAWN_AXIAL_EPS + COINCIDENT_SPAWN_BAND;
    if (!(distance > reach)) return true;
  }
  return false;
}

// Square half-extent a partner can possibly reach, matching canReachCoincidentWindow's
// max(|dx|,|dz|) bound: the largest spine reach, or Infinity for spine-less records whose
// fallback never early-outs. Used by the sorted partner index in _resolveCoincidentSpawnSlot.
function coincidentPartnerReach(rec) {
  const spines = rec && rec.coincidentSpines;
  if (!spines || !spines.length) return Infinity;
  let reach = 0;
  for (const spine of spines) {
    const r = Math.abs(spine.ox) + Math.abs(spine.oz) + spine.halfLen
      + COINCIDENT_SPAWN_AXIAL_EPS + COINCIDENT_SPAWN_BAND;
    if (r > reach) reach = r;
  }
  return reach;
}

// True when a candidate centre at (posX,posZ) — frame coords — sits inside any of the partner's
// degenerate windows: |axial| <= halfLen + EPS_AXIAL along the collider spine while radially
// inside COINCIDENT_SPAWN_BAND, per collider. A point-window collider (halfLen 0) reduces to the
// radial band around its offset centre.
function pointHitsCoincidentWindow(rec, partnerX, partnerZ, posX, posZ) {
  const spines = rec && rec.coincidentSpines;
  if (!spines || !spines.length) {
    // Pre-fix records and exotic builders carry no captured spines; fall back to the square band.
    return Math.abs(posX - partnerX) < COINCIDENT_SPAWN_BAND
      && Math.abs(posZ - partnerZ) < COINCIDENT_SPAWN_BAND;
  }
  const yaw = finite(rec.kinematics && rec.kinematics.yaw);
  const cos = Math.cos(yaw);
  const sin = Math.sin(yaw);
  for (const spine of spines) {
    // Body-local offset/axis rotated by the partner's current yaw into the frame plane.
    const cx = partnerX + spine.ox * cos - spine.oz * sin;
    const cz = partnerZ + spine.ox * sin + spine.oz * cos;
    const ux = spine.ux * cos - spine.uz * sin;
    const uz = spine.ux * sin + spine.uz * cos;
    const rx = posX - cx;
    const rz = posZ - cz;
    const axial = rx * ux + rz * uz;
    const radialSq = rx * rx + rz * rz - axial * axial;
    if (Math.abs(axial) <= spine.halfLen + COINCIDENT_SPAWN_AXIAL_EPS
      && radialSq < COINCIDENT_SPAWN_BAND * COINCIDENT_SPAWN_BAND) {
      return true;
    }
  }
  return false;
}

function buildCraftCapsuleColliderDesc(R, entity, spec, material, captureContactImpacts = true) {
  const proportions = resolveCraftProportions(entity, spec);
  const R_ref = positive(spec && spec.radius, positive(entity && entity.radius, 14));
  const length = Math.max(0.1, positive(proportions && proportions.length, 1.35) * R_ref);
  const halfWidth = Math.max(0.1, positive(proportions && proportions.halfWidth, 0.42) * R_ref);
  const capRadius = halfWidth;
  const halfHeight = Math.max(0, (length * 0.5) - capRadius);
  const com = (spec && spec.centerOfMass) || {};
  const comX = finite(com.x, 0);
  const comZ = finite(com.z, 0);

  const colliderDesc = R.ColliderDesc.capsule(halfHeight, capRadius)
    .setTranslation(comX, 0, comZ)
    .setRotation(capsulePlanarQuat(1, 0))
    .setDensity(0);
  applyColliderContactMaterial(R, colliderDesc, material);

  if (typeof colliderDesc.setCollisionGroups === 'function') {
    colliderDesc.setCollisionGroups(computeCollisionGroups(entity, spec, material));
  }
  if (captureContactImpacts) configureContactEvents(R, colliderDesc, material);
  return colliderDesc;
}

const ramBladeOf = (entity) => (entity.isPlayer === true && entity.data?.derived?.signature?.blade?.shape) || null;
// The pilot's ram blade: a wide shallow wedge across the bow, tooth first, measured in hull radii
// (src/data/ships.js). It is part of the hull, so ordinary contacts meet the shape that is drawn.
function buildRamBladeColliderDesc(R, entity, spec, material, blade, captureContactImpacts) {
  const scale = positive(spec && spec.radius, positive(entity && entity.radius, 14));
  const back = blade.cheekX - blade.depth;
  const points = [
    { x: blade.toothX, z: 0 }, { x: blade.cheekX, z: blade.halfWidth }, { x: back, z: blade.halfWidth },
    { x: back, z: -blade.halfWidth }, { x: blade.cheekX, z: -blade.halfWidth },
  ];
  return dressProxyColliderDesc(R, convexPrismDesc(R, points, scale), entity, spec, material, captureContactImpacts);
}

function buildBallColliderDesc(R, spec, material, captureContactImpacts = true, entity = null) {
  const colliderDesc = R.ColliderDesc.ball(spec.radius).setDensity(0);
  applyColliderContactMaterial(R, colliderDesc, material);
  if (typeof colliderDesc.setCollisionGroups === 'function') {
    colliderDesc.setCollisionGroups(computeCollisionGroups(entity, spec, material));
  }
  if (captureContactImpacts) configureContactEvents(R, colliderDesc, material);
  return colliderDesc;
}

function convexPrismDesc(R, verts, scale, parameters) {
  const halfY = planarProxyPrismHalfHeight(verts, scale, parameters);
  const points = new Float32Array(verts.length * 6);
  for (let i = 0; i < verts.length; i += 1) {
    const px = verts[i].x * scale;
    const pz = verts[i].z * scale;
    points[i * 3] = px;
    points[i * 3 + 1] = halfY;
    points[i * 3 + 2] = pz;
    const j = (verts.length + i) * 3;
    points[j] = px;
    points[j + 1] = -halfY;
    points[j + 2] = pz;
  }
  return R.ColliderDesc.convexHull(points);
}

function dressProxyColliderDesc(R, desc, entity, spec, material, captureContactImpacts) {
  desc.setDensity(0);
  applyColliderContactMaterial(R, desc, material);
  if (typeof desc.setCollisionGroups === 'function') {
    desc.setCollisionGroups(computeCollisionGroups(entity, spec, material));
  }
  if (captureContactImpacts) configureContactEvents(R, desc, material);
  return desc;
}

const PLANAR_FAN_PARTS = new WeakMap();
function convexPlanarParts(manifest, scale) {
  const vertices = manifest.planarPolygon;
  let edgeMask = 0;
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i], b = vertices[(i + 1) % vertices.length];
    // Preserve the existing scale-dependent degenerate-triangle admission exactly.
    if (Math.abs((a.x * scale) * (b.z * scale) - (a.z * scale) * (b.x * scale)) >= 1e-9) edgeMask |= 1 << i;
  }
  let masks = PLANAR_FAN_PARTS.get(manifest);
  if (!masks) PLANAR_FAN_PARTS.set(manifest, masks = new Map());
  let parts = masks.get(edgeMask);
  if (!parts) {
    parts = mergeConvexPlanarFan(vertices, edgeMask);
    masks.set(edgeMask, parts);
  }
  return parts;
}

// Compound planar collision proxies (PQ-008 / SF-08 → F18). Manifest primitives are authored in
// normalized station-local units and become a bounded static collider set on the fixed body. The
// body transform (station pos/rot) composes at the body level, so primitives stay entity-local.
// This runs ONCE at record creation — never per frame.
function buildCompoundProxyColliderDescs(R, entity, manifest, material, spec, captureContactImpacts = true, parameters = {}) {
  const scale = proxyScaleFor(entity, manifest);
  const hasConvexHull = typeof R.ColliderDesc.convexHull === 'function';
  // Authored assemblies retain their physical gaps. One union hull would fill the
  // courier's stern fork and the sail's notch, changing the actual passable space.
  if (Array.isArray(manifest.convexParts)) {
    if (!hasConvexHull || manifest.convexParts.length < 1 || manifest.convexParts.length > MAX_PROXY_PRIMITIVES)
      throw new Error(`Invalid authored convex assembly: ${manifest.id}`);
    return manifest.convexParts.map(part => {
      if (!part?.id || !Array.isArray(part.points) || part.points.length < 3
          || !part.points.every(p => Number.isFinite(p.x) && Number.isFinite(p.z)))
        throw new Error(`Invalid authored convex part: ${manifest.id}/${part?.id}`);
      const desc = convexPrismDesc(R, part.points, scale, parameters);
      if (!desc) throw new Error(`Degenerate authored convex part: ${manifest.id}/${part.id}`);
      return dressProxyColliderDesc(R, desc, entity, spec, material, captureContactImpacts);
    });
  }
  if (Array.isArray(manifest.compactHull) && manifest.compactHull.length >= 3 && hasConvexHull) {
    const hullDesc = convexPrismDesc(R, manifest.compactHull, scale, parameters);
    if (hullDesc) {
      return [dressProxyColliderDesc(R, hullDesc, entity, spec, material, captureContactImpacts)];
    }
  }
  if (Array.isArray(manifest.planarPolygon)
    && manifest.planarPolygon.length >= 3
    && manifest.planarPolygon.length <= MAX_PROXY_PRIMITIVES
    && hasConvexHull) {
    const descs = [];
    let ok = true;
    // XZ translations/yaw are the physical contract. Shared interior triangle edges
    // add contact manifolds without adding silhouette. Merge only convex exact unions;
    // retain every boundary vertex and the existing conservative prism depth law.
    for (const vertices of convexPlanarParts(manifest, scale)) {
      const desc = convexPrismDesc(R, vertices, scale, parameters);
      if (!desc) { ok = false; break; }
      descs.push(desc);
    }
    if (ok && descs.length) {
      for (const desc of descs) dressProxyColliderDesc(R, desc, entity, spec, material, captureContactImpacts);
      return descs;
    }
  }
  const primitives = expandProxyPrimitives(manifest, { entity });
  const descs = [];
  for (const primitive of primitives) {
    let desc = null;
    if (primitive.kind === 'circle') {
      desc = R.ColliderDesc.ball(Math.max(0.01, primitive.r * scale))
        .setTranslation(primitive.x * scale, 0, primitive.z * scale);
    } else if (primitive.kind === 'capsule') {
      const ax = primitive.ax * scale;
      const az = primitive.az * scale;
      const bx = primitive.bx * scale;
      const bz = primitive.bz * scale;
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      const ux = len > 1e-9 ? dx / len : 1;
      const uz = len > 1e-9 ? dz / len : 0;
      desc = R.ColliderDesc.capsule(Math.max(0, len * 0.5), Math.max(0.01, primitive.r * scale))
        .setTranslation((ax + bx) * 0.5, 0, (az + bz) * 0.5)
        .setRotation(capsulePlanarQuat(ux, uz));
    } else if (primitive.kind === 'obb') {
      desc = R.ColliderDesc.cuboid(
        Math.max(0.01, primitive.hx * scale),
        planarProxyObbHalfHeight(Math.max(0.01, primitive.hx * scale), Math.max(0.01, primitive.hz * scale)),
        Math.max(0.01, primitive.hz * scale),
      )
        .setTranslation(primitive.x * scale, 0, primitive.z * scale)
        .setRotation(quatFromYaw(finite(primitive.angleDeg) * (Math.PI / 180)));
    }
    if (!desc) continue;
    desc.setDensity(0);
    applyColliderContactMaterial(R, desc, material);
    if (typeof desc.setCollisionGroups === 'function') {
      desc.setCollisionGroups(computeCollisionGroups(entity, spec, material));
    }
    if (captureContactImpacts) configureContactEvents(R, desc, material);
    descs.push(desc);
  }
  // Fail-closed: a malformed manifest must not remove collision — fall back to the legacy ball.
  if (!descs.length) return [buildBallColliderDesc(R, spec, material, captureContactImpacts, entity)];
  return descs;
}

// Quaternion rotating the Rapier capsule's local +Y axis onto a planar direction (ux, uz): a 90°
// rotation about the perpendicular axis (uz, 0, -ux).
function capsulePlanarQuat(ux, uz) {
  const s = Math.SQRT1_2;
  return { x: uz * s, y: 0, z: -ux * s, w: s };
}

function contactOverrideEquals(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.friction === b.friction && a.restitution === b.restitution
    && a.angularDamping === b.angularDamping && a.restitutionCombine === b.restitutionCombine;
}

function massPropertiesOnlyChanged(rec, spec) {
  if (!rec || !rec.spec || !spec) return false;
  const current = rec.spec;
  const massChanged = current.mass !== spec.mass || current.inertiaY !== spec.inertiaY;
  return massChanged &&
    current.dynamic === spec.dynamic &&
    current.ccd === spec.ccd &&
    current.radius === spec.radius &&
    current.shape === spec.shape &&
    current.material === spec.material &&
    contactOverrideEquals(current.contact, spec.contact);
}

function bodyStateMatchesEntity(rec, entity, frameOrigin, frameScratch) {
  if (!rec || !rec.body || !entity) return false;
  const p = bodyTranslation(rec.body);
  const v = bodyLinvel(rec.body);
  const q = bodyRotation(rec.body);
  const w = bodyAngvel(rec.body);
  const local = globalToFrame(entity.pos, frameOrigin, frameScratch);
  const dx = local.x - finite(p && p.x);
  const dz = local.z - finite(p && p.z);
  if (dx * dx + dz * dz > POSE_RESYNC_EPS2) return false;
  const savedVx = finite(entity.vel && entity.vel.x);
  const savedVz = finite(entity.vel && entity.vel.z);
  const savedYaw = wrapAngle(entity.rot);
  const bodyYaw = wrapAngle(yawFromQuat(q));
  return savedVx === finite(v && v.x)
    && savedVz === finite(v && v.z)
    && (savedYaw === bodyYaw || fixedAuthoredYawMatches(rec.body, q, entity.rot))
    && finite(entity.angVel) === -finite(w && w.y);
}

// Fixed scenery is not projected back into scalar yaw after a native step. Rapier
// stores the authored quaternion as f32; converting it back to atan2 need not equal
// the original JS angle. Match that exact native representation, with no angular
// tolerance and no scalar pose mutation. Dynamic and kinematic bodies keep their
// stricter solved-yaw path above.
function fixedAuthoredYawMatches(body, quaternion, yaw) {
  if (!body.isFixed() || !quaternion || !Number.isFinite(yaw)) return false;
  const expected = quatFromYaw(yaw);
  return quaternion.x === Math.fround(expected.x)
    && quaternion.y === Math.fround(expected.y)
    && quaternion.z === Math.fround(expected.z)
    && quaternion.w === Math.fround(expected.w);
}

// Collider-local manifold points include each compound primitive's local pose.
function colliderPoint(collider, point) {
  const p=collider.translation(),q=collider.rotation();
  const tx=2*(q.y*point.z-q.z*point.y),ty=2*(q.z*point.x-q.x*point.z),tz=2*(q.x*point.y-q.y*point.x);
  return {x:p.x+point.x+q.w*tx+q.y*tz-q.z*ty,y:p.y+point.y+q.w*ty+q.z*tx-q.x*tz,
    z:p.z+point.z+q.w*tz+q.x*ty-q.y*tx};
}
function contactPrimitiveId(rec,index) {
  const manifest=proxyManifestForBody(rec.entity,rec.spec);
  if (Array.isArray(manifest?.convexParts)) return manifest.convexParts[index]?.id ?? `native:${index}`;
  if (!manifest || manifest.compactHull || manifest.planarPolygon) return `native:${index}`;
  return expandProxyPrimitives(manifest,{entity:rec.entity})[index]?.id ?? `native:${index}`;
}
