// SG-02 native world lifecycle: creation, initialization and teardown of the
// Rapier world that Sg02DynamicBodyOwner drives. Plain functions taking the
// owner explicitly; the class calls them from the same places, in the same
// order of native calls and frees.
import { rapierBatchIOFor } from './rapierBodyIO.js';
import { PhysicsBodyTable } from './physicsBodyTable.js';
import { clearPhysicsBodyNativeFailure } from './physicsAuthority.js';
import { registerBodyPlugins } from './physics/bodyPlugins.js';
import {
  SG02_DYNAMIC_BODY_OWNER_SCHEMA_VERSION, SG02_DYNAMIC_BODY_OWNER_DT, positive, finite,
} from './physics/bodyRecord.js';
import { ContactResponse } from './physics/contactResponse.js';
import { FloorLaw } from './physics/floorLaw.js';

export const SG02_DYNAMIC_BODY_OWNER_QUANTUM = 1e-4;

export function freeNativeHandles(owner) {
  const world = owner.world, queue = owner._eventQueue;
  owner.world = owner._eventQueue = null;
  // Best-effort teardown: the slots are already nulled, so both handles are
  // attempted exactly once and a retry here is a no-op. A failing free never
  // masks the caller's original error (failed construction) or escapes disposal;
  // it is recorded on diagnostics instead, mirroring commitNativeOwner cleanup.
  let failed = false;
  try { world?.free?.(); } catch { failed = true; }
  try { queue?.free?.(); } catch { failed = true; }
  if (failed && owner._diagnostics) owner._diagnostics.nativeCleanupFailed = true;
}

export function initializeSg02NativeWorld(owner, RAPIER, options, createRecord) {
  owner._batchIO = rapierBatchIOFor(owner.world);
  if (!owner._batchIO) throw new Error('SG-02 requires the raw Rapier body boundary');
  owner.fixedDt = positive(options.fixedDt, SG02_DYNAMIC_BODY_OWNER_DT);
  owner.world.timestep = owner.fixedDt;
  if (owner.world.integrationParameters) {
    owner.world.integrationParameters.maxCcdSubsteps = 4;
    // Smooth Program (owner direction): 12 solver iterations ≈ doubled the cost of every
    // Rapier step while a 2.5D game never stacks deep piles. 6 keeps tethers/contacts stable
    // and is the largest single measured saving left in the step. A save written under a
    // different count is refused by the native runtime contract and takes the designed
    // scalar-rebuild path — that IS the migration; no envelope/schema bump required.
    owner.world.integrationParameters.numSolverIterations = 6;
    owner.world.integrationParameters.normalizedPredictionDistance = 3.5;
    owner.world.integrationParameters.contact_natural_frequency = 240;
  }
  owner.quantum = positive(options.quantum, SG02_DYNAMIC_BODY_OWNER_QUANTUM);
  owner.records = new Map();
  owner.dynamicRecords = new Set();
  owner.staticRecords = new Set();
  owner._fixedRoom = null;
  // One row per record: the pose Rapier last returned, the proxy selector cache, flags and the
  // per-sync roster stamp live in columns (physicsBodyTable.js). Rows follow the record sets.
  owner._bodyTable = new PhysicsBodyTable();
  // The one coincident-spawn query in flight, and its callback for the record walk.
  owner._coincident = {
    posX: 0, posZ: 0, ladderEnd: 0, entity: null, exclude: null,
    dynamic: false, member: 0, filter: 0, hit: false, partners: [],
  };
  owner._notePartnerOf = (other) => owner._notePartner(other);
  owner._activeAnchoredRecoilRecords = new Set();
  owner._anchoredRecoilRosterDirty = true;
  owner._anchoredImpulseRevision = -1;
  owner.attachments = new Map();
  owner._suspendedAttachments = new Map();
  owner._pendingNativeRebuilds = new Map();
  owner._exhaustedNativeBodyRebuilds = [];
  owner._syncSerial = 0;
  owner.captureContactImpacts = options.captureContactImpacts !== false;
  owner._colliderOwners = new Map();
  owner._pierceReceipts = [];
  owner._throwContacts = new WeakMap();
  owner._contactHooks = { filterContactPair: (a, b) => owner._filterThrownContact(a, b) };
  // Retired-body pool keyed by collider contract (shape + bucketed geometry + collision
  // groups + material identity + canSleep/ccd). It began life as _ghostProjectilePool:
  // projectile ghosts were the first class proved interchangeable (no contact pairs), and
  // the same retire-via-setEnabled(false) machinery now covers single-collider dynamic
  // debris (wreck/shard/fracture/pod/payload) — the kill-wave mint/remove burst. Entries
  // are normalized at retirement so a reuse needs only pose/velocity writes plus an exact
  // geometry re-assert when the bucket quantized it away.
  owner._retiredBodyPool = new Map();
  owner._retiredBodyPoolSize = 0;
  owner._retiredBodiesPendingDisposal = new Set();
  owner._poolMaterialIds = new WeakMap();
  owner._poolMaterialSerial = 0;
  owner._poolCanReshape = !!(RAPIER.Collider && RAPIER.Collider.prototype
    && typeof RAPIER.Collider.prototype.setRadius === 'function');
  // Per-sync WASM mint/remove budgets (see SG02_SYNC_NATIVE_* in sg02DynamicBodyOwner.js). null = unbudgeted
  // (syncFromEntities, adoption/restore, orchard handoffs and test seams keep immediate
  // semantics); syncFromEntityLayers opens a budgeted pass.
  owner._mintBudget = null;
  owner._removeBudget = null;
  owner._syncWork = null;
  owner._syncWorkTick = -1;
  owner._deferredStaticLayer = false;
  // id -> entity for live dynamics whose budgeted mint is still pending. applyImpulse uses
  // it to park a hit on the entity's own command queue instead of dropping it: the first
  // step after the body lands consumes the queue, so the delivery still happens exactly once.
  owner._deferredMintEntities = new Map();
  owner._contactImpacts = [];
  owner._eventQueue = owner.captureContactImpacts && typeof RAPIER.EventQueue === 'function'
    ? new RAPIER.EventQueue(true) : null;
  owner._liveEntityIds = new Set();
  owner._liveStaticEntityIds = new Set();
  owner._liveDynamicEntityIds = new Set();
  // The normal player-route save/load replaces the simulation entity object while the
  // authoritative Rapier body remains alive. These ids skip one forced scalar pose write after
  // a verified rebind, preserving the body's private numerical continuity across that swap.
  owner._reboundEntityIds = new Set();
  owner._sleepHeld = new Set();
  owner._sleepReeled = new Set();
  owner._commandWakes = new Set();
  // FLOOR-GRAVITY-1: the arena's floor law (null in open space: Y locked, gravity 0, exactly
  // the planar owner). setFloorLaw owns these four fields.
  owner._floorLaw = null;
  owner._floorLawKey = null;
  owner._floorStatic = null;
  owner._floorConversions = null;
  owner.contactResponse = new ContactResponse(owner);
  owner.floorPhysics = new FloorLaw(owner);
  owner._staticLayerVersion = null;
  owner._frameOrigin = {
    x: finite(options.frameOrigin && options.frameOrigin.x),
    z: finite(options.frameOrigin && options.frameOrigin.z),
  };
  owner._frameOriginSeq = normalizeFrameOriginSeq(options.frameOriginSeq);
  owner._frameScratch = { x: 0, z: 0 };
  owner._globalScratch = { x: 0, z: 0 };
  // Contact-impact merge bookkeeping is retained across ticks: aId -> Map<bId, row>
  // replaces per-event `a\0b` string keys, and the emitted receipt list is a reused scratch.
  owner._impactMergeRows = new Map();
  // Inner bucket maps are pooled too: clearing returns them here instead of allocating a
  // fresh Map per a-id bucket per tick.
  owner._impactByBPool = [];
  owner._impactReceipts = [];
  owner._impactStamp = 0;
  owner._contactPointScratch = { x: 0, z: 0 };
  owner._impactNormalScratch = { x: 1, z: 0 };
  owner._playerFixedBrakingScratch = { x: 0, z: 0 };
  // Bound once so the per-event contactPair callback does not allocate a closure per event.
  // Reads/writes _contactPointScratch; last manifold wins, same as the inline closure did.
  owner._contactManifoldCb = (manifold) => {
    if (manifold.numSolverContacts() < 1) return;
    const point = manifold.solverContactPoint(0);
    const s = owner._contactPointScratch;
    s.solved = true;
    s.x = finite(point && point.x, s.x);
    s.z = finite(point && point.z, s.z);
  };
  owner._diagnostics = {
    schemaVersion: SG02_DYNAMIC_BODY_OWNER_SCHEMA_VERSION,
    tick: 0,
    fixedDt: owner.fixedDt,
    bodies: 0,
    colliders: 0,
    attachments: 0,
    dynamicBodies: 0,
    ccdBodies: 0,
    lockedPlaneBodies: 0,
    syncMode: 'none',
    syncFullEntities: 0,
    syncStaticEntities: 0,
    syncDynamicEntities: 0,
    rosterObjectVisits: 0,
    syncStaticVersion: -1,
    frameOriginSeq: owner._frameOriginSeq,
  };
  owner.tick = 0;
  owner.accumulator = 0;
  owner.mode = String(options.mode || 'sg02-dynamic-lab');
  owner.publishTelemetry = options.publishTelemetry !== false;
  owner._bodyPlugins = registerBodyPlugins(owner, options, createRecord);
}

export function retireSg02Bodies(owner) {
  owner._bodyPlugins.custody.retire(owner);
  owner.attachments.clear();
  owner._suspendedAttachments.clear();
  for (const pending of owner._pendingNativeRebuilds.values()) clearPhysicsBodyNativeFailure(pending.entity,owner,pending.failureReceipt);
  owner._pendingNativeRebuilds.clear();
  for (const [id, rec] of owner.records) owner._removeRecord(id, rec);
  for (const bucket of owner._retiredBodyPool.values()) {
    for (const entry of bucket) {
      for (const collider of entry.colliders) owner.world.removeCollider(collider, false);
      owner.world.removeRigidBody(entry.body);
    }
  }
  owner._retiredBodyPool.clear();
  owner._retiredBodyPoolSize = 0;
  owner._retiredBodiesPendingDisposal.clear();
  owner._deferredMintEntities.clear();
  owner._activeAnchoredRecoilRecords.clear();
  owner._bodyPlugins.dispose(owner);
  owner._colliderOwners.clear();
  owner._contactImpacts.length = 0;
  owner._reboundEntityIds.clear();
  owner._bodyTable = new PhysicsBodyTable();
}

export function normalizeFrameOriginSeq(seq) {
  if (Number.isSafeInteger(seq) && seq >= 0) return seq;
  const n = Math.trunc(finite(seq));
  return n >= 0 ? n : 0;
}
