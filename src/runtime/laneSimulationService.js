// Simulation service for the browser worker and deterministic adapters.
// The clock opens a command boundary, advances the authoritative step, and
// projects the compatibility read model. Recorded directives may use tick()
// to call those operations in order. The adapter serializes world transitions.

import {
  createRenderVitalEvents, entityVitalsOf, collectEntityVitals,
  createScheduledVitalProjection, krakenMotionFrame,
} from './entityVitals.js';
export {
  entityVitalsOf, createRenderVitalEvents, collectEntityVitals,
  createScheduledVitalProjection,
} from './entityVitals.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { createCampaignSaveClient } from '../save/saveClient.js';
import { SIM_DT } from '../core/clock.js';
import { pilotHas } from '../data/pilotTree.js';
import { TRADER_LONG_MEMORY_HISTORY } from '../data/pilotWork.js';
import { snapshotSimState } from '../core/simSnapshot.js';
import { readPlayerVisualRevision } from '../core/playerVisualRevision.js';
import { createPresentationJournal, createPresentationJournalRecord, PRESENTATION_JOURNAL_KINDS } from '../core/presentationJournal.js';
import { snapshotNativePhysicsImpact } from '../core/physics.js';
import { readPhysicsTelemetry } from '../core/physicsAuthority.js';
import { MARKET_REF_MIN_AGE_S } from '../data/stationLife.js';
import { marketContextFor, marketMidAt, marketRowsFor, marketHistoryFor, marketRegimeStateFor } from '../economy/marketModel.js';
import { pinEvidence, unpinEvidence, linkEvidence, unlinkEvidence } from '../systems/shipLedger.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { isOrchardFrame, isOrchardPod } from '../data/anvilOrchardIdentity.js';
import { orchardPodBodySpec } from '../data/anvilOrchardBody.js';
import { ceresWorkfleetRoleForEntity } from '../data/ceresWorkfleetIdentity.js';
import { readCeresCradlePublicLayout } from '../core/ceresWorkfleetLayoutAdmission.js';
import { readCeresWorkfleetPublicActuation } from '../core/ceresWorkfleetActuation.js';
import { applyBudgetedLabPackage, applyPreparedCrucibleSetup, applySandboxSetup } from '../ui/sandbox/sandboxSetup.js';
import { applyLabControlRpc } from '../sim/runtime/crucibleLabOps.js';
import { getCombatKernel } from '../combat/kernel.js';
import { installPlayerProfile, publishRace } from '../save/store/playerProfile.js';
import { stageRacingSnapshot } from '../save/store/racingStorage.js';
import { runNewGameSimBoot } from '../core/newGameBoot.js';
import {
  collectJournalPresentationEntities,
  collectMeshPresentationEntities,
  entityIsJournaled,
  presentationCollectRadius,
  presentationGlassCorner,
  resolveWorldPresentationEntity,
} from '../world/presentationSources.js';
import { projectileSkipsVisualFactoryMesh } from '../data/vfxProfiles.js';
import { farLedgerScanRadius, tableLookAtOrigin, tableWorldToScreen } from '../render/tabletopPolicy.js';
import { createInputCommandHistory } from '../core/inputCommandSnapshot.js';
import {
  configureDomainMirroring,
  createDomainDiffer,
  digestIds,
  DOMAIN_MIRROR_KEYS,
  resolveDomainValue,
} from '../sim/runtime/simReadModel.js';
import {
  finite,
  hashSnapshot,
  loadScenarioContract,
  preparePhysicsBackend,
} from '../sim/runtime/simScenarioDriver.js';
import { drainSimCommandEnvelopes } from '../sim/runtime/simCommandChannel.js';
import { reconcileLaneComponentSelection, createLaneImpulseObserver } from '../core/simLaneCommands.js';
import {
  COMMITTED_IMPACT_CUE_EVENTS,
  snapshotCombatImpactCue,
  snapshotDoctrineTell,
} from './requiredCombatOutcomes.js';
import { observeBridgeTraffic, projectBridgeEvent, restoreEventReferences } from '../sim/runtime/simEventBridge.js';
import { createBoundRuntime } from './createBoundRuntime.js';
import { loadWorkerSystemFactoryTable } from './workerSystemFactoryTable.js';
import { createLiveFlightStep } from './liveFlightStep.js';
import { createReferenceInputTape } from './referenceInputTape.js';
import { getSimStepProfiler } from '../core/simStepProfiler.js';
import { shouldSkipFullTickSystems } from '../core/presentationFreeze.js';
import { createBus } from '../core/eventBus.js';
import { createGameState } from '../core/gameState.js';
import { TransformTable } from '../core/transformTable.js';
import { preloadBattleCore, releaseLaneBattle } from '../core/battle/battleCore.js';
import {
  createTimeEffects, readTimeEffectsRequests, readLocalTimeEffectsSnapshot,
  applyRemoteTimeEffectsSnapshot, setTimeEffectsGeneration,
} from '../core/timeEffects.js';
import { effectiveFlightScale } from '../core/flightPacing.js';
import { canonicalClone, deepAssignInPlace } from '../sim/runtime/simReadModel.js';
import { setLaneViewport, setLaneModalActive } from '../core/inputCapture.js';
import { nowNs, realmMemoryUsage } from '../sim/runtime/simRealm.js';
import { dedupError } from '../core/warnDedup.js';
import { insertAsteroidFieldRock, isPromotedFieldRock, nativeFieldRockLife, promoteAsteroidFieldRock } from '../world/asteroidField.js';
import { insertFarActor, promoteFarActor } from '../world/farActorTable.js';
import { dropDressingRow, insertDressingRow } from '../world/dressingTable.js';
import { armRacingGrid } from '../world/racingGridArrival.js';
import { armAuxJournal, markAuxRowDirty } from '../world/auxRowJournal.js';
import { noteSimWindow } from '../world/simWindow.js';

// ---------------------------------------------------------------------------
// Journal columns mirror createPresentationJournalRecord: 18 f64 scalars,
// kind code and entityType string-table index.
// ---------------------------------------------------------------------------

const JOURNAL_SCALAR_STRIDE = 18;
const KIND_CODES = Object.freeze({
  [PRESENTATION_JOURNAL_KINDS.SPAWN]: 1,
  [PRESENTATION_JOURNAL_KINDS.DESTROY]: 2,
  [PRESENTATION_JOURNAL_KINDS.TRANSFORM]: 3,
  [PRESENTATION_JOURNAL_KINDS.VISUAL]: 4,
});

// Explicit ticks and startup cross the worker boundary as complete packs.
// Clocked play feeds the lean publisher while visiting the same records once.
function packJournalRange(journal, start, end, scratch, publisher = null, refreshVisualEntityId = null, visualEntities = null, lifecycle = 0) {
  const count = Math.max(0, end - start);
  const spawnEntityIds = [];
  const leanFacts = publisher?.begin?.(count, lifecycle);
  const pack = leanFacts ? { count, start, end, spawnEntityIds, leanFacts } : {
    count, start, end, spawnEntityIds, typeTable: [],
    scalars: new Float64Array(count * JOURNAL_SCALAR_STRIDE),
    kinds: new Uint8Array(count), typeIndex: new Uint16Array(count),
  };
  if (!count) return pack;
  const typeIds = leanFacts ? null : new Map();
  let refreshVisualEntity = false;
  let refreshWeaponPadIds = null;
  let i = 0;
  journal.visitRange(start, end, scratch, (record) => {
    const kind = KIND_CODES[record.kind] || 0;
    if (leanFacts) {
      if (record.kind === PRESENTATION_JOURNAL_KINDS.TRANSFORM) return;
      leanFacts.append(kind, record.entityId, record.tick, record.generation, record.entityType, record.visualRevision);
    } else {
      const { scalars, kinds, typeIndex, typeTable } = pack;
      const o = i * JOURNAL_SCALAR_STRIDE;
      scalars[o] = record.tick;
      scalars[o + 1] = record.sequence;
      scalars[o + 2] = record.entityId;
      scalars[o + 3] = record.generation;
      scalars[o + 4] = record.revision;
      scalars[o + 5] = record.x;
      scalars[o + 6] = record.y;
      scalars[o + 7] = record.z;
      scalars[o + 8] = record.prevX;
      scalars[o + 9] = record.prevY;
      scalars[o + 10] = record.prevZ;
      scalars[o + 11] = record.rot;
      scalars[o + 12] = record.bank;
      scalars[o + 13] = record.pitch;
      scalars[o + 14] = record.prevRot;
      scalars[o + 15] = record.prevBank;
      scalars[o + 16] = record.prevPitch;
      scalars[o + 17] = record.visualRevision;
      kinds[i] = kind;
      const typeKey = typeof record.entityType === 'string' ? record.entityType : '';
      let idx = typeIds.get(typeKey);
      if (idx === undefined) {
        idx = typeTable.length;
        typeTable.push(typeKey);
        typeIds.set(typeKey, idx);
      }
      typeIndex[i] = idx;
      i++;
    }
    if (record.kind === PRESENTATION_JOURNAL_KINDS.SPAWN) spawnEntityIds.push(record.entityId);
    if (record.kind === PRESENTATION_JOURNAL_KINDS.VISUAL) {
      if (record.entityId === refreshVisualEntityId) refreshVisualEntity = true;
      if (record.entityType === 'pickup' && visualEntities) {
        const pad = visualEntities.get(record.entityId);
        const padKind = pad?.data?.swarmFloorPad?.kind;
        if (pad && pad.alive !== false && (padKind === 'wall_gun' || padKind === 'crate' || padKind === 'tap' || padKind === 'forge')) {
          (refreshWeaponPadIds ??= []).push(record.entityId);
        }
      }
    }
  }, !leanFacts);
  // The local clock retains entity info with the journal. Refresh the existing player
  // occupant after a fit or hull change so the HUD and model see the new loadout while paused.
  if (refreshVisualEntity && !spawnEntityIds.includes(refreshVisualEntityId)) spawnEntityIds.push(refreshVisualEntityId);
  // Weapon offers can change while the pad retains the same body.
  if (refreshWeaponPadIds) for (const id of refreshWeaponPadIds) {
    if (!spawnEntityIds.includes(id)) spawnEntityIds.push(id);
  }
  return pack;
}

// One sequence for the worker lifetime, independent of ticks and restores.
// A ping reads this sequence outside the directive chain without advancing it.
export function createLaneProgressPublisher(now, post) {
  let progressWord = null;
  let progress = 0;
  let nextPost = 0;
  // Declared native waits are per RPC, keyed by rpcId. One producer's
  // budget-free slice (its concluding stage, an rpc ack, a save slice) clears
  // only its own entry; while another producer's wait is still open it
  // re-declares that wait's largest remaining budget instead of dropping main
  // back to the ordinary silence window. Remaining is budget minus elapsed,
  // so re-declaring never renews the original deadline.
  const waits = new Map();
  function largestRemaining() {
    let best = null;
    const at = now();
    for (const [rpcId, wait] of waits) {
      const remaining = wait.budgetMs - (at - wait.declaredAt);
      if (!(remaining > 0)) { waits.delete(rpcId); continue; }
      if (!best || remaining > best.remaining) best = { rpcId, remaining, ...wait };
    }
    return best;
  }
  function complete(slice) {
    progress = (progress + 1) >>> 0;
    if (progressWord) Atomics.store(progressWord, 0, progress);
    // The shared word only carries a sequence. Deliver wait boundaries on the
    // ping port on both transports, even inside the transfer coalescing window.
    const rpcId = slice?.rpcId;
    if (slice?.budgetMs > 0) {
      if (rpcId != null) {
        waits.set(rpcId, { budgetMs: slice.budgetMs, declaredAt: now(), name: slice.name, stage: slice.stage });
      }
      post({ kind: 'laneStage', progress, ...slice });
      return;
    }
    const clearedOwn = rpcId != null && waits.delete(rpcId);
    const open = largestRemaining();
    if (open) {
      post({ kind: 'laneStage', progress, ...slice, rpcId: open.rpcId, budgetMs: open.remaining,
        ...(open.name !== undefined ? { name: open.name } : {}),
        ...(open.stage !== undefined ? { stage: open.stage } : {}) });
      return;
    }
    if (clearedOwn) {
      // Its own wait just ended and nothing else is open: say so at once so
      // main cuts its silence window back to the ordinary one.
      post({ kind: 'laneStage', progress, ...slice });
      return;
    }
    if (progressWord) return;
    const time = now();
    if (time < nextPost) return;
    nextPost = time + 250;
    post({ kind: 'laneProgress', progress, ...slice });
  }
  return {
    bind(word) { progressWord = word ?? null; },
    complete,
    pong(id) { return { kind: 'lanePong', id, progress }; },
  };
}

export function entityInfoBlock(state, entityId, host) {
  const e = resolveWorldPresentationEntity(state, entityId);
  if (!e) return null;
  // Spawn already ships all fields, superseding this life's pending change.
  host.tableVitals?.visit(state, e, true);
  let dressingSourceIdentity;
  if (e.dressingResident === true) {
    dressingSourceIdentity = host.dressingSourceIdentities.get(e);
    if (dressingSourceIdentity === undefined) {
      dressingSourceIdentity = ++host.nextDressingSourceIdentity;
      host.dressingSourceIdentities.set(e, dressingSourceIdentity);
    }
  }
  const data = e.data && typeof e.data === 'object' ? e.data : {};
  const flags = e.flags && typeof e.flags === 'object' ? e.flags : {};
  const flatFlags = {};
  for (const key of Object.keys(flags).sort()) {
    const value = flags[key];
    if (value == null || typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
      flatFlags[key] = value;
    }
  }
  const activity = e.activity && typeof e.activity === 'object' ? e.activity : {};
  const publicData = canonicalClone(data);
  // The worker owns the ledger. Send only the entitlement bound to this live
  // pickup, without mirroring the entire rewards history on every reply.
  if (e.type === 'pickup' && data.wallet === 'run' && data.entitlementId != null) {
    const rewards = state.stunts?.rewards;
    const row = rewards?.entitlements?.[data.entitlementId];
    publicData.runChipValue = e.alive !== false && !data.creditGranted &&
      rewards?.chips?.[entityId] === data.entitlementId && row && !row.settled ? row.credits : 0;
  }
  return {
    v: 2,
    entityId,
    // Native occupants carry a non-enumerable token; explicit transport keeps
    // recycled numeric ids distinct without adding the token to saved entities.
    occupantGeneration: Number.isSafeInteger(e.occupantGeneration) ? e.occupantGeneration : null,
    type: typeof e.type === 'string' ? e.type : null,
    alive: e.alive !== false,
    team: Number.isFinite(e.team) ? e.team : 0,
    factionId: typeof e.factionId === 'string' ? e.factionId : (typeof data.factionId === 'string' ? data.factionId : null),
    x: finite(e.pos && e.pos.x),
    y: finite(e.pos && e.pos.y),
    z: finite(e.pos && e.pos.z),
    vx: finite(e.vel && e.vel.x),
    vz: finite(e.vel && e.vel.z),
    rot: finite(e.rot),
    radius: finite(e.radius),
    callsign: typeof data.callsign === 'string' ? data.callsign : null,
    name: typeof data.name === 'string' ? data.name : null,
    trafficRole: typeof data.trafficRole === 'string' ? data.trafficRole : null,
    role: typeof data.role === 'string' ? data.role : (data.ai && typeof data.ai.role === 'string' ? data.ai.role : null),
    presentationTier: Number.isFinite(activity.presentationTier) ? activity.presentationTier : 0,
    sectorId: typeof e.sectorId === 'string' ? e.sectorId : (state.world && state.world.currentSectorId) || null,
    isPlayer: e.isPlayer === true,
    ...(e.isPlayer === true ? { visualRevision: readPlayerVisualRevision(e) } : null),
    farResident: e.farResident === true,
    fieldResident: e.fieldResident === true,
    ...(dressingSourceIdentity !== undefined ? { dressingResident: true, dressingSourceIdentity } : {}),
    ...(isPromotedFieldRock(e) ? { promotedFieldRock: true } : {}),
    noMesh: e._noMesh === true,
    flags: flatFlags,
    // R12 aim tag (design/overhaul/03_COMBAT.md §2.1): who moves on the rope is the physics body's truth — a
    // bolted body is an anchor whatever its nominal mass, and the body's own mass can differ from `mass`.
    ...(e.physicsBody && e.physicsBody.dynamic === false ? { fixedBody: true } : {}),
    ...(e.physicsBody && Number.isFinite(e.physicsBody.mass) && e.physicsBody.mass > 0 && e.physicsBody.mass !== e.mass
      ? { bodyMassT: e.physicsBody.mass } : {}),
    ...(isOrchardFrame(e) ? { physicsBody: canonicalClone(e.physicsBody) }
      : isOrchardPod(e) ? { physicsBody: orchardPodBodySpec({
        dynamic: e.physicsBody.dynamic, revision: e.physicsBody.revision,
      }) } : {}),
    ...(ceresWorkfleetRoleForEntity(e) === 'cradle' ? {
      ceresCradleReceipt: readCeresCradlePublicLayout(e, state, host.registry?.get('physics')?._sg02, host.lifecycleGeneration),
    } : {}),
    vitals: entityVitalsOf(e, krakenMotionFrame(state, e), state),
    data: publicData,
  };
}

// Energy-card shots are intentionally absent from the mesh journal, but the
// main-thread weapon VFX presenter still needs their moving poses. Ship this
// small side channel separately so they never enter the world-mesh collect.
function collectWeaponVfxProjectiles(state) {
  const out = [];
  const projectiles = entityIndexLane(state, 'projectiles') || state.entityList || [];
  for (const e of projectiles) {
    if (!e || !Number.isSafeInteger(e.id) || e.alive === false || e.type !== 'projectile'
      || !projectileSkipsVisualFactoryMesh(e)) continue;
    const pos = e.pos || {};
    const prev = e.prevPos || pos;
    out.push({
      entityId: e.id,
      type: 'projectile',
      alive: true,
      team: Number.isFinite(e.team) ? e.team : 0,
      ownerId: Number.isSafeInteger(e.ownerId) ? e.ownerId : null,
      x: finite(pos.x),
      y: finite(pos.y),
      z: finite(pos.z),
      prevX: finite(prev.x, finite(pos.x)),
      prevY: finite(prev.y, finite(pos.y)),
      prevZ: finite(prev.z, finite(pos.z)),
      vx: finite(e.vel && e.vel.x),
      vy: finite(e.vel && e.vel.y),
      vz: finite(e.vel && e.vel.z),
      rot: finite(e.rot),
      radius: finite(e.radius),
      weaponId: typeof (e.data && e.data.weaponId) === 'string' ? e.data.weaponId : null,
    });
  }
  return out;
}

/** Keep machinery receipt projection on exact admitted lifetimes, even while their role is temporarily invalid. */
export function createCeresReceiptProjection(state, bus, nativePhysics = () => null) {
  const workset = new Map();
  // Only Ceres workfleet members can get receipts. Record the row number
  // directly on their existing membership entry for this synchronous reply.
  const memberIndex = {
    set(id, index) {
      const entry = workset.get(id);
      if (entry) entry.row = index;
    },
    get(id) { return workset.get(id)?.row; },
  };
  function beginIndex() {
    if (!workset.size) return null;
    for (const entry of workset.values()) entry.row = undefined;
    return memberIndex;
  }
  const cradleClears = [];
  const actuationClears = [];
  const live = (entity) => entity && state.entities.get(entity.id) === entity;

  function observe(entity) {
    if (!live(entity) || !entity.data?.ceresWorkfleetRole) return;
    const previous = workset.get(entity.id);
    if (previous?.entity === entity && previous.generation === entity.occupantGeneration) return;
    workset.delete(entity.id);
    workset.set(entity.id, { entity, generation: entity.occupantGeneration, role: null });
  }

  function seed() {
    const previous = new Map(workset);
    workset.clear();
    for (const entity of state.entityList || []) {
      if (!live(entity)) continue;
      const entry = previous.get(entity.id);
      if (entry?.entity === entity && entry.generation === entity.occupantGeneration) workset.set(entity.id, entry);
      else observe(entity);
    }
  }

  const offSpawn = bus.on('entity:spawned', (event) => observe(event?.entity ?? state.entities.get(event?.id)));
  const offDestroy = bus.on('entity:destroyed', ({ id, entity }) => {
    if (workset.get(id)?.entity === entity) workset.delete(id);
  });
  const offLoad = bus.on('save:loaded', seed);
  seed();

  function append(vitals, generation, tableFed = false, fusedIndex = null) {
    if (workset.size === 0) return;
    const native = nativePhysics();
    const indexById = fusedIndex ?? beginIndex();
    if (!fusedIndex) {
      // Direct callers historically use the first row for a duplicate id.
      for (let i = 0; i < vitals.length; i++) {
        const entry = workset.get(vitals[i][0]);
        if (entry && entry.row === undefined) entry.row = i;
      }
    }
    function write(entity, fields, key, value) {
      const index = indexById.get(entity.id) ?? -1;
      if (!fields) fields = index >= 0 ? vitals[index][1] : tableFed ? {} : entityVitalsOf(entity, krakenMotionFrame(state, entity), state);
      fields[key] = value;
      if (index >= 0) vitals[index][1] = fields;
      else {
        indexById.set(entity.id, vitals.length);
        vitals.push(tableFed ? [entity.id, fields, entity.occupantGeneration] : [entity.id, fields]);
      }
    }

    for (const [id, entry] of workset) {
      const { entity } = entry;
      if (!live(entity) || entity.occupantGeneration !== entry.generation) {
        workset.delete(id);
        continue;
      }
      const previous = entry.role;
      const role = ceresWorkfleetRoleForEntity(entity);
      entry.role = role;
      if (role === 'cradle') {
        write(entity, null, 'ceresCradlePublic', {
          receipt: readCeresCradlePublicLayout(entity, state, native, generation),
          layout: entity.data?.ceresWorkfleetCradleLayout ?? null,
          itineraryLayout: entity.data?.itinerary?.ceresWorkfleet?.cradleLayout ?? null,
        });
      } else if (role === 'breaker' || role === 'cutterHead') {
        write(entity, null, 'ceresWorkfleetPublic', {
          receipt: readCeresWorkfleetPublicActuation(entity, state, generation, native),
          playerOwned: entity.playerOwned === true, dataPlayerOwned: entity.data?.playerOwned === true,
          controlled: !!entity.data?.controlLease, disabled: entity.data?.disabled === true,
        });
      }
      if (previous === 'cradle' && role !== 'cradle') cradleClears.push(entity);
      if ((previous === 'breaker' || previous === 'cutterHead') && role !== 'breaker' && role !== 'cutterHead') {
        actuationClears.push(entity);
      }
    }
    for (const entity of cradleClears) write(entity, null, 'ceresCradlePublic', { receipt: null });
    for (const entity of actuationClears) write(entity, null, 'ceresWorkfleetPublic', { receipt: null });
    cradleClears.length = 0;
    actuationClears.length = 0;
  }

  return {
    beginIndex,
    append,
    dispose() {
      offSpawn();
      offDestroy();
      offLoad();
      workset.clear();
    },
  };
}

// ---------------------------------------------------------------------------
// Stage 3 — aux-row channel, now journal-fed (stage 6 item D-F2).
//
// Producers journal changes and membership in the table's _auxJournal.
// The steady-state path visits just those IDs. Fresh or replaced tables are
// compared once against the previous family's membership, including removals.
// ---------------------------------------------------------------------------

const AUX_FAMILIES = [
  { kind: 'rock', table: (w) => w.asteroidField, rows: (t) => t.rocks },
  { kind: 'far', table: (w) => w.farActors, rows: (t) => t.rows },
  { kind: 'dressing', table: (w) => w.dressing, rows: (t) => t.rows },
];
const EMPTY_AUX_READ = Object.freeze({
  upserts: Object.freeze([]), removals: Object.freeze([]),
});
const EMPTY_DOMAIN_READ = Object.freeze({
  updates: Object.freeze([]), shipBytes: 0, marketShipBytes: 0, diffMs: 0,
});

function auxRowBlock(kind, row) {
  const data = row && row.data && typeof row.data === 'object' ? row.data : {};
  const pose = kind === 'dressing' && data.warmFreighterHostMarkerId && data.warmFreighterVisualPose;
  return {
    v: 1,
    kind,
    id: row.id,
    type: typeof row.type === 'string' ? row.type : null,
    alive: row.alive !== false,
    x: finite(row.pos && row.pos.x),
    z: finite(row.pos && row.pos.z),
    vx: finite(row.vel && row.vel.x),
    vz: finite(row.vel && row.vel.z),
    rot: finite(row.rot),
    radius: finite(row.radius),
    lastExactT: Number.isFinite(row.lastExactT) ? row.lastExactT : null,
    liveEntityId: Number.isSafeInteger(row.liveEntityId) ? row.liveEntityId : null,
    noMesh: row._noMesh === true,
    ...(kind === 'rock' ? {
      fieldRockLife: nativeFieldRockLife(row),
      angVel: finite(row.angVel),
      rockAppearance: {
        typeId: data.typeId, tint: data.tint, variant: data.variant,
        opticMaterial: data.opticMaterial, opticStructureId: data.opticStructureId,
        placeId: data.placeId, placeTargetRadius: data.placeTargetRadius,
        ...(data.authoredGeologySkin === true ? { authoredGeologySkin: true } : {}),
        oreHP: finite(data.oreHP, row.hull), oreHPMax: finite(data.oreHPMax, row.hullMax),
      },
    } : {}),
    sectorId: typeof row.sectorId === 'string' ? row.sectorId
      : (typeof row.homeSectorId === 'string' ? row.homeSectorId
        : (typeof data.sectorId === 'string' ? data.sectorId : null)),
    ...(pose && [pose.height, pose.bank, pose.pitch, pose.localYaw].every(Number.isFinite)
      ? { warmFreighterPose: { height: pose.height, bank: pose.bank, pitch: pose.pitch, localYaw: pose.localYaw } } : {}),
  };
}

function auxSignature(b) {
  return `${b.type}|${b.alive ? 1 : 0}|${b.x}|${b.z}|${b.vx}|${b.vz}|${b.rot}|${b.radius}`
    + `|${b.lastExactT}|${b.liveEntityId}|${b.noMesh ? 1 : 0}|${b.sectorId}`
    + (b.rockAppearance ? `|${b.fieldRockLife}|${b.angVel}|${JSON.stringify(b.rockAppearance)}` : '')
    + (b.warmFreighterPose ? `|${b.warmFreighterPose.height}|${b.warmFreighterPose.bank}|${b.warmFreighterPose.pitch}|${b.warmFreighterPose.localYaw}` : '');
}

const _collectOrigin = { x: 0, z: 0 };

// Record the initial scene and the committed scene after the last replay command.
function captureReferenceTapeComparison(state, includeRows = false) {
  const run = state.run;
  let liveEnemyShips = 0;
  const rows = [];
  for (const e of state.entityList) {
    if (e.alive === false) continue;
    if (e.type === 'ship' && e.id !== state.playerId) liveEnemyShips++;
    rows.push([e.id, e.occupantGeneration, e.type, e.team, e.ownerId,
      e.pos?.x, e.pos?.y, e.pos?.z, e.vel?.x, e.vel?.z, e.rot, e.hull, e.shield]);
  }
  rows.sort((a, b) => a[0] - b[0]);
  const fight = [run?.phase, run?.wave, run?.threatBudget, run?.spawnedThreat, run?.resolvedThreat];
  const weaponEntropy = state.weaponsEntropy;
  return { sha256: hashSnapshot({ playerId: state.playerId, fight, rows }), liveEntities: rows.length, liveEnemyShips,
    rngState: state.rng?.getState?.() ?? null,
    weaponEntropy: weaponEntropy ? { seed0: weaponEntropy.seed0, draws: weaponEntropy.draws } : null,
    ...(includeRows ? { actors: rows.slice(0, 384) } : {}) };
}

// The live present-lane collect, run inside the host: resolved inputs ship as
// collectProbe so the read-model twin answers the identical question.
function collectProbeBlock(state) {
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId)
    : null;
  const live = collectMeshPresentationEntities(state);
  const liveIds = [];
  for (let i = 0; i < live.length; i++) {
    if (live[i] && live[i].id != null) liveIds.push(live[i].id);
  }
  const probe = {
    digest: digestIds(liveIds),
    count: liveIds.length,
    ids: liveIds.length <= 256 ? liveIds : null,
    hasPlayer: !!(player && player.pos),
  };
  if (player && player.pos) {
    const origin = tableLookAtOrigin(state, player.pos, _collectOrigin);
    probe.originX = origin.x;
    probe.originZ = origin.z;
    probe.collectRadius = presentationCollectRadius(state);
    probe.scanRadius = farLedgerScanRadius(state);
    probe.glassCorner = presentationGlassCorner(state);
    probe.simTime = Number.isFinite(state.simTime) ? state.simTime : (state.tick | 0) / 60;
    probe.pvx = finite(player.vel && player.vel.x);
    probe.pvz = finite(player.vel && player.vel.z);
  }
  return probe;
}

const BRIDGE_EVENTS = [
  'entity:spawned', 'entity:killed', 'combat:fire', 'combat:damage', 'projectile:hit',
  'economy:tick', 'tether:attached', 'tether:reel', 'tether:broken',
  'presentation:cue', 'ship:thrust', 'ship:boostStart', 'ship:boostStop', 'ship:phaseBlink',
  'scenario:loaded', 'scenario:beatEntered', 'scenario:factsInitialized',
  'scenario:factChanged', 'scenario:branchResolved', 'game:started',
  'presentation:vfxCue', 'presentation:audioCue', 'presentation:uiCue',
  'presentation:cameraCue', 'presentation:caption', 'audio:cue', 'alert',
  'presentation:cueApplied', 'sector:enter', 'swarm:arenaEntered', 'cargo:changed',
  'automation:fleetChanged', 'combat:chainKill', 'comms:log', 'run:resultsReady', 'band:swarmBuildAnnounced',
  'breakwaterSpur:offer', 'breakwaterSpur:close', 'breakwaterSpur:receipt', 'breakwaterSpur:cue',
  'cinderglassJob:offer', 'cinderglassJob:view', 'cinderglassJob:servicePrompt', 'cinderglassJob:fact', 'cinderglassJob:refused', 'cinderglassJob:serviceEnd', 'cinderglassJob:close',
];

export function createContinueAdmissionGate() {
  let latest = 0;
  let pending = null;
  let abandoned = null;
  const fields = ['admission', 'epoch', 'packetSequence', 'tableEpoch', 'tablePublish', 'tick', 'playerId', 'playerGeneration', 'sectorId', 'enterSerial'];
  const matchesSlot = (slot) => pending && (pending.slot === 'latest' || pending.slot === slot);
  function matchesWorld(state, receipt) {
    return state.tick === receipt.tick && state.playerId === receipt.playerId
      && state.entities.get(state.playerId)?.occupantGeneration === receipt.playerGeneration
      && state.world?.currentSectorId === receipt.sectorId && state.world?.enterSerial === receipt.enterSerial;
  }
  function disposition(receipt, state, admission) {
    const picture = pending?.picture;
    if (!pending) return 'no-pending-admission';
    if (!picture) return pending.failed ? 'restore-failed' : 'picture-not-staged';
    if (picture.admission !== admission || picture.admission !== receipt?.admission) return 'stale-admission';
    if (!fields.every((key) => picture[key] === receipt?.[key])) return 'picture-token-mismatch';
    if (state.mode !== 'flight') return 'awaiting-flight-mode';
    if (state.world !== pending.world || state.entities.get(state.playerId) !== pending.player
        || !matchesWorld(state, picture)) return 'restored-world-changed';
    return 'accepted';
  }
  return {
    begin(admission, slot, previousSequence = 0) {
      if (!Number.isSafeInteger(previousSequence) || previousSequence < 0) return false;
      if (!Number.isSafeInteger(admission) || admission <= latest) return false;
      if (pending && !pending.picture && !pending.failed) return false;
      latest = admission;
      abandoned = null;
      // SaveSystem opens exactly one restore sequence after the accepted press.
      // Bind before emitting game:load, even when no progress events cross the bridge.
      pending = { admission, slot, restoreSequence: previousSequence + 1, picture: null };
      return true;
    },
    commit(state, payload, restoreSequence, publish) {
      if (!matchesSlot(payload?.slot) || pending.failed || pending.picture
          || pending.restoreSequence !== restoreSequence) return;
      const player = state.entities.get(state.playerId);
      if (!player || !Number.isSafeInteger(player.occupantGeneration) || state.tick !== payload?.restoredMotion?.tick) return;
      const identity = { admission: pending.admission, tick: state.tick, playerId: player.id,
        playerGeneration: player.occupantGeneration, sectorId: state.world?.currentSectorId,
        enterSerial: state.world?.enterSerial };
      pending.world = state.world;
      pending.player = player;
      pending.picture = publish(state, identity);
    },
    receiptAdmission(type, payload, restoreSequence) {
      if (!matchesSlot(payload?.slot)) return null;
      if (type === 'save:error') {
        // A queued write or export can settle while Continue is reading the same slot.
        if (pending.picture || payload?.slot === 'settings' || payload?.slot === 'import'
            || (payload?.ok === false && typeof payload?.autosave === 'boolean')
            || ['export_failed', 'temporary_session', 'superseded'].includes(payload?.reason)) return null;
        pending.failed = true;
        return pending.admission;
      }
      if (pending.failed || (type === 'save:restoreCommitted' && !pending.picture)) return null;
      return pending.restoreSequence === restoreSequence
        ? pending.admission : null;
    },
    open(receipt, state, admission) {
      if (disposition(receipt, state, admission) !== 'accepted') return false;
      pending = null;
      return true;
    },
    disposition,
    abort() {
      if (pending && !pending.picture && !pending.failed) abandoned = pending.restoreSequence;
      pending = null;
    },
    abandoned(sequence) { return abandoned !== null && sequence === abandoned; },
    owns(admission) { return pending?.admission === admission; },
    get held() { return pending !== null; },
  };
}

export function createSimHost({ onAsyncSaveReady, onOperationSlice, onStep, onFlightCommit, pictureTableGrowing, onFlightSpawn, onFlightOutcome, onWavePlanned, onWorldPrepared, onRestorePicture, poseTableOwnsTransforms } = {}) {
  let closed = false;
  let nativeReceipt = null;
  let battle = null;
  const isCurrent = () => !closed;
  const continueGate = createContinueAdmissionGate();
  const host = {
    ready: false,
    authorityFault: null,
    sim: null,
    state: null,
    bus: null,
    registry: null,
    journal: null,
    crashAt: null,
    committedJournalSequence: 0,
    dressingSourceIdentities: new WeakMap(),
    nextDressingSourceIdentity: 0,
    completedSequence: 0,
    tickCount: 0,
    // per-tick event drain (stage 2 deep-flat bridge)
    pendingEvents: [],
    droppedEventCount: 0,
    droppedEventTypes: {},
    unintentionalDrops: 0,
    unintentionalDropTypes: {},
    dropSamples: [],
    emittedEventCounts: {},
    unbridgeable: { depth: 0, typed: 0 },
    scratch: null,
    journalRebuildCount: 0,
    rebuildReasons: {},
    // stage-3 aux channel (journal-fed since stage 6)
    auxShipped: new Map(),
    auxTables: new Map(),
    auxUpsertsTotal: 0,
    auxRemovalsTotal: 0,
    auxJournalArmed: 0,         // table-journals armed across all diff passes
    auxJournalDirtyAdds: 0,     // journal rows drained (dirty+removed) across passes
    auxJournalSkippedRows: 0,   // live rows skipped via journal coverage across passes
    // stage-4 domain-mirror channel
    domainDiffer: null,         // created at init
    domainDiffSeq: 0,           // cadence tick the next pass takes when no step runs before it
    domainDiffedSteps: 0,       // host.tickCount at the last diff pass
    domainUpdatesTotal: 0,
    domainShipBytesTotal: 0,    // canonical-signature bytes shipped (per-tick sum)
    domainSignedBytesTotal: 0,  // canonical bytes walked per pass (diff cost)
    domainShipBytesMax: 0,
    domainDiffNsTotal: 0n,
    domainDiffMsMax: 0,
    domainShipPerPath: new Map(), // leaf path -> {ships, bytes} (report)
    domainOversize: [],         // keys whose canonical value crossed the ship cap
    // stage-6 worker-side FULL-extras stubs (item E-F1): the warm helper runs
    // on the sim lane, its decoded stubs cross on the tick reply.
    warmStubs: [],
    warmStubCount: 0,
    // stage-1 command channel: per-directive attribution + input tape recording
    lastInputSeq: 0,
    lastInputWallMs: 0,
    inputHistory: null,
    commandDropped: 0,
    // timing
    totalWorkNs: 0n,
    totalPackNs: 0n,
    // stage-8 production lane
    profile: 'production',
    runtime: null,            // createBoundRuntime instance (production)
    liveStep: null,
    tickBoundary: null,       // wire-side input boundary (production)
    inputPublishes: [],       // per-step publish records drained onto the reply
    tableVitals: null,
    vitalShadow: new Map(),   // entityId -> current-life comparison record
    vitalSeen: new Set(),     // reused membership scratch for vitalShadow cleanup
    scheduledVitals: null,
    ceresReceiptProjection: null,
    // replayed main→worker emits must not echo back — scoped to the replayed
    // TYPE so a cascaded emit (save:loaded riding a forwarded game:load)
    // still bridges: main's presenters need it to unstack screens.
    suppressEventCapture: 0,
    suppressedEmitTypes: new Map(),
    detachBridge: null,
    modalActive: false,       // uiFold modal latch (production)
    screenStackLen: 0,        // uiFold screen-stack depth (production)
    laneViewport: null,       // {width,height} — transported main-lane pixel size (production)
    restorePoint: null,       // save.restore envelope staged on the bus (load parity)
    // Stage-9 remediation: the game:started receipt is generated worker-side,
    // not forwarded — the newGameBoot rpc stages its payload here and the first
    // post-boot 'flight' mode apply emits it once on the worker bus (the bridge
    // then replays it to main-side subscribers exactly once). A main-side emit
    // replayed into a restore window was the stage-9 double-seed crash class.
    pendingGameStarted: null,
    gameStartedEmits: 0,
    playerTruthImpulseObserver: createLaneImpulseObserver({
      getState: () => host.state, getBus: () => host.bus,
      getFields: () => host.registry?.get?.('fields') || null,
    }),
    missionBoardMirrorUnsubscribe: null,
    runShopMirrorUnsubscribe: null,
  };

  function drainEvents() {
    const events = host.pendingEvents;
    host.pendingEvents = [];
    // Delivered ambient seats leave the reservoir before the FIFO is
    // published: their pending length moves into the delivered counter for
    // the window and the entry references are released, so a later
    // same-window replacement can never mutate a record already handed to
    // a reply. Delivered + still-pending seats still total the capacity.
    const impactQos = host.ambientImpactQos;
    if (impactQos && impactQos.entries.length) {
      impactQos.delivered = (impactQos.delivered || 0) + impactQos.entries.length;
      impactQos.entries.length = 0;
    }
    return events;
  }

  // The lane's pixel size is a transported truth (init directive + viewport
  // commands), so the host keeps it alongside the input system's lane override:
  // helpers.worldToScreen below projects the chase frustum in those pixels.
  function applyLaneViewport(w, h) {
    setLaneViewport(w, h);
    const width = Number(w);
    const height = Number(h);
    host.laneViewport = Number.isFinite(width) && Number.isFinite(height)
      ? { width, height }
      : null;
    noteLaneWindow();
  }

  // A run takes its window step when it starts; a wider window later can only raise it.
  function noteLaneWindow() {
    if (host.laneViewport) noteSimWindow(host.state, host.laneViewport.width, host.laneViewport.height);
  }

  function rebuildJournalIfNeeded() {
    const journal = host.journal;
    if (!journal || !journal.needsRebuild()) return null;
    const reason = journal.getRebuildReason ? journal.getRebuildReason() : null;
    host.rebuildReasons[reason || 'unknown'] = (host.rebuildReasons[reason || 'unknown'] || 0) + 1;
    const entities = collectJournalPresentationEntities(host.state);
    const tick = Number.isSafeInteger(host.state.tick) && host.state.tick >= 0 ? host.state.tick : 0;
    if (journal.rebuildFrom(entities, tick) !== true) return { failed: true };
    const start = journal.getLastRebuildStart() || 0;
    const end = journal.getLastRebuildEnd() || start;
    host.committedJournalSequence = end;
    host.journalRebuildCount++;
    return { start, end, generation: journal.getRebuildGeneration() };
  }

  let activeTurn = null;
  let unattachedJournalRebuild = null;
  // A main-forwarded game:new is the prelude to the newGameBoot RPC that emits game:newGame.
  // Hold the prelude's game-new rebuild (and its old-world table picture) for the boot turn so
  // the new roster rebuilds once. The turn bound falls back to the prelude rebuild if a launch
  // is abandoned before newGameBoot arrives.
  const NEW_GAME_PRELUDE_DEFER_TURNS = 60;
  let deferredNewGamePrelude = null;

  function turnRequestsNewGameBoot(msg) {
    const commands = msg?.commands;
    if (!Array.isArray(commands)) return false;
    for (let i = 0; i < commands.length; i++) {
      const c = commands[i];
      if (c?.t === 'rpc' && c.p?.op === 'newGameBoot') return true;
    }
    return false;
  }

  function isDeferredGameNewRebuild(turn = null, force = false) {
    if (force || !host.journal?.needsRebuild()) return false;
    if (turn?.bootProcessed) return false;
    const reason = host.journal.getRebuildReason?.();
    if (deferredNewGamePrelude !== null) {
      // Keep the prelude held across old-world step side effects (scenario
      // materialize, undock, relocation, overflow), but a real restore supersedes it.
      return reason !== 'save-restoring' && reason !== 'save-loaded';
    }
    return reason === 'game-new';
  }

  // Rebuild before the turn publishes rows or steps a mutable journal: table rows and the
  // turn's rebuild pack then carry the same post-rebuild generations. The turn keeps the
  // rebuild metadata so projectSimulationTurn reports the full range once at the end.
  function flushTurnJournalRebuild(turn = null, { force = false } = {}) {
    if (!host.journal?.needsRebuild()) return null;
    if (isDeferredGameNewRebuild(turn, force)) {
      if (deferredNewGamePrelude === null) deferredNewGamePrelude = 0;
      return null;
    }
    const rebuild = rebuildJournalIfNeeded();
    if (!rebuild || rebuild.failed) return null;
    deferredNewGamePrelude = null;
    if (turn) {
      turn.fullRebuild = rebuild;
      turn.journalStart = rebuild.start;
    } else {
      unattachedJournalRebuild = rebuild;
    }
    return rebuild;
  }

  function finishOpenTurnRebuild(turn) {
    if (!host.journal?.needsRebuild()) {
      deferredNewGamePrelude = null;
      return null;
    }
    if (!isDeferredGameNewRebuild(turn)) {
      deferredNewGamePrelude = null;
      return flushTurnJournalRebuild(turn, { force: true });
    }
    deferredNewGamePrelude = deferredNewGamePrelude === null ? 1 : deferredNewGamePrelude + 1;
    const idleTurn = turn.steps === 0 && !(turn.msg?.commands?.length);
    if (idleTurn || deferredNewGamePrelude >= NEW_GAME_PRELUDE_DEFER_TURNS) {
      deferredNewGamePrelude = null;
      return flushTurnJournalRebuild(turn, { force: true });
    }
    return null;
  }

  function makeCompletedTick(journalStart, journalEnd) {
    host.completedSequence++;
    const state = host.state;
    return {
      sequence: host.completedSequence,
      tick: Number.isSafeInteger(state.tick) ? state.tick : 0,
      simTime: Number.isFinite(state.simTime) ? state.simTime : 0,
      stateDigestMarker: Number.isSafeInteger(state.tick) ? state.tick : 0,
      inputSequence: host.completedSequence,
      inputCommandSeq: host.lastInputSeq,
      inputWallMs: host.lastInputWallMs,
      lifecycleGeneration: Number.isSafeInteger(host.lifecycleGeneration) ? host.lifecycleGeneration : 0,
      journalStart,
      journalEnd,
    };
  }

  function diffAuxTables(state) {
    const world = state && state.world;
    const shipped = host.auxShipped;
    let upserts = null;
    // Allocate retirement scratch only on a turn that actually retires an id;
    // keeping it local makes the synchronous pass re-entrancy safe and idle turns
    // allocation-free.
    let retired = null;
    const retire = (id) => (retired ??= new Set()).add(id);
    const writeRow = (kind, row, ids) => {
      if (!row || !Number.isSafeInteger(row.id)) return;
      ids.add(row.id);
      retired?.delete(row.id);
      const block = auxRowBlock(kind, row);
      const sig = `${kind}|${auxSignature(block)}`;
      if (shipped.get(row.id) !== sig) {
        shipped.set(row.id, sig);
        (upserts ??= []).push(block);
      }
    };
    for (const fam of AUX_FAMILIES) {
      const table = world ? fam.table(world) : null;
      const previous = host.auxTables.get(fam.kind);
      const journal = armAuxJournal(table);
      if (journal) host.auxJournalDirtyAdds += journal.dirty.size + journal.removed.size;
      if (previous?.table === table && journal?.armed && table.byId instanceof Map) {
        host.auxJournalArmed++;
        host.auxJournalSkippedRows += Math.max(0, previous.ids.size - journal.dirty.size);
        if (journal.removed.size) {
          for (const id of journal.removed) {
            if (previous.ids.delete(id)) retire(id);
          }
        }
        if (journal.dirty.size) {
          for (const id of journal.dirty) writeRow(fam.kind, table.byId.get(id), previous.ids);
        }
      } else {
        if (previous) for (const id of previous.ids) retire(id);
        if (table) {
          const ids = new Set();
          for (const row of fam.rows(table) || []) writeRow(fam.kind, row, ids);
          host.auxTables.set(fam.kind, { table, ids });
        } else {
          host.auxTables.delete(fam.kind);
        }
      }
      if (journal) {
        if (journal.dirty.size) journal.dirty.clear();
        if (journal.removed.size) journal.removed.clear();
        journal.armed = true;
      }
    }
    let removals = null;
    if (retired) {
      retireLoop: for (const id of retired) {
        // An ID can move between families in either traversal order.
        for (const { ids } of host.auxTables.values()) if (ids.has(id)) continue retireLoop;
        if (shipped.delete(id)) (removals ??= []).push(id);
      }
    }
    if (!upserts && !removals) return EMPTY_AUX_READ;
    return {
      upserts: upserts || EMPTY_AUX_READ.upserts,
      removals: removals || EMPTY_AUX_READ.removals,
    };
  }

  function refreshDraftReadView(state) {
    const owner = host.registry?.get('survivalDraft');
    const run = state.run;
    if (!owner || run?.kind !== 'survival' || !['draft', 'refit'].includes(run.phase)) {
      state.survivalDraftPublic = null;
      host.draftReadKey = null;
      host.draftReadRun = null;
      return;
    }
    const owned = state.player.ownedShips?.[state.player.activeShipIndex];
    const preparation = owner.preparationReceipt();
    const notice = owner.lastNotice();
    // Recompute stock only on native settlement/custody changes, not every
    // paused presentation frame. No native RNG or owner references cross over.
    const key = JSON.stringify([run.phase, run.wave, run.credits, owner.preparationGeneration(),
      owner.rerollCount(), notice, preparation, owned?.defId, owned?.fittings,
      (state.player.moduleInventory || []).map(row => [row.instanceId, row.defId])]);
    if (host.draftReadRun === run && host.draftReadKey === key) return;
    state.survivalDraftPublic = structuredClone({
      offers: owner.currentOffers(), wave: owner.currentWave(), notice,
      reroll: owner.rerollState(),
      preparation, generation: owner.preparationGeneration(), refitRows: owner.refitRows(),
    });
    host.draftReadRun = run;
    host.draftReadKey = key;
  }

  function refreshResultsReadView(state) {
    const owner = host.registry?.get('survivalResults');
    if (!owner || typeof owner.lastResult !== 'function' || typeof owner.resultRevision !== 'function') {
      state.survivalResultsPublic = null;
      host.resultsReadOwner = null;
      return;
    }
    const revision = owner.resultRevision();
    const generation = host.lifecycleGeneration || 0;
    if (host.resultsReadOwner === owner && host.resultsReadRevision === revision
        && host.resultsReadGeneration === generation) return;
    // lastResult() detaches the native owner's private receipt. This immutable worker-owned
    // read snapshot travels before run:resultsReady; UI code never writes the authority slot.
    state.survivalResultsPublic = { result: owner.lastResult(), revision, generation };
    host.resultsReadOwner = owner;
    host.resultsReadRevision = revision;
    host.resultsReadGeneration = generation;
  }

  // Cadences count simulated ticks, so light replies' steps are owed to the next pass. A pass
  // with no step still advances one tick: a paused world keeps publishing its cold leaves.
  // state.tick cannot serve here because a load moves it backwards.
  function diffDomains(state) {
    refreshDraftReadView(state);
    refreshResultsReadView(state);
    const tick = host.domainDiffSeq + Math.max(0, host.tickCount - host.domainDiffedSteps - 1);
    host.domainDiffSeq = tick + 1;
    host.domainDiffedSteps = host.tickCount;
    const r = host.domainDiffer.diff(state, tick);
    host.domainDiffNsTotal += BigInt(Math.round(r.diffMs * 1e6));
    if (r.diffMs > host.domainDiffMsMax) host.domainDiffMsMax = r.diffMs;
    host.domainUpdatesTotal += r.updates.length;
    host.domainShipBytesTotal += r.shipBytes;
    host.domainSignedBytesTotal += r.signedBytes;
    if (r.shipBytes > host.domainShipBytesMax) host.domainShipBytesMax = r.shipBytes;
    for (const o of r.oversize) {
      if (host.domainOversize.length < 32) host.domainOversize.push(o);
    }
    let marketShipBytes = 0;
    for (const u of r.updates) {
      const p = u.segs.join('.');
      const rec = host.domainShipPerPath.get(p) || { ships: 0, bytes: 0 };
      rec.ships++;
      rec.bytes += u.del ? 0 : (u.bytes || 0);
      host.domainShipPerPath.set(p, rec);
      if (u.segs[0] === 'economy' && u.segs[1] === 'markets') marketShipBytes += u.del ? 0 : (u.bytes || 0);
    }
    r.marketShipBytes = marketShipBytes;
    return r;
  }

  let freeProjection;
  // Both the selective event mirror and full event capture use the same record.
  function recordBridgeEvent(type, payload, presentationOnly = false) {
    // This fence settles native contact consequences inside the simulation.
    // Presentation still receives the impacts and consequence receipts.
    if (type === 'physics:contactsCompleted') return;
    if (type === 'run:wavePlanned') onWavePlanned?.(host.state, payload);
    let receipt = payload;
    // An async decode can finish after the menu command has released the
    // hold. Never let its terminal event fall through as an untagged import.
    if ((type === 'save:loaded' || type === 'save:restoreCommitted')
        && continueGate.abandoned(host.registry.get('save')?._restoreSequence)) return;
    if (continueGate.held && onRestorePicture && payload?.continueAdmission == null
        && ['save:loaded', 'save:restoreCommitted', 'save:error'].includes(type)) {
      const restoreSequence = host.registry.get('save')?._restoreSequence;
      if (type === 'save:restoreCommitted') {
        continueGate.commit(host.state, payload, restoreSequence, (state, identity) => {
          // The restored roster is about to write its picture; finish the restore's pending
          // journal rebuild first so its table rows carry the rebuilt generations.
          deferredNewGamePrelude = null;
          flushTurnJournalRebuild(activeTurn, { force: true });
          if (host.journal?.needsRebuild()) {
            // No coherent roster to stage. Settle this admission through the normal
            // error channel so a later Continue can open a fresh admission.
            host.bus.emit('save:error', { slot: payload.slot, reason: 'restore_roster_failed' });
            return null;
          }
          return onRestorePicture(state, identity, host.journal);
        });
      }
      const continueAdmission = continueGate.receiptAdmission(type, payload, restoreSequence);
      if (continueAdmission !== null) receipt = { ...payload, continueAdmission };
      else if (type !== 'save:error') return;
    }
    if ((type === 'entity:killed' || type === 'entity:destroyed' || type === 'asteroid:destroyed'
      || type === 'environment:detonated' || type === 'entity:retired')
      && payload && typeof payload === 'object') {
      // Capture at emit/queue time, before core recycles the id and before a reply's journal
      // removes the victim. Plain {id,pos,...} receipts retain their complete event meaning.
      // Combat/fracture mark the actor dead before emitting, so the live presentation resolver
      // deliberately omits it. The authoritative map still owns it until core's sweep.
      const victim = payload.entity || host.state.entities?.get(payload.id)
        || resolveWorldPresentationEntity(host.state, payload.id);
      const killer = type === 'entity:killed'
        ? resolveWorldPresentationEntity(host.state, payload.killerId) : null;
      receipt = {
        ...payload,
        // Cook-off is an actual material-body death; its existing VFX cue also needs the
        // dying body's type before the same slot can become a projectile or another rock.
        ...(type === 'environment:detonated' && payload.type == null && victim
          && (payload.occupantGeneration == null || payload.occupantGeneration === victim.occupantGeneration)
          ? { type: victim.type } : {}),
        occupantGeneration: Number.isSafeInteger(payload.occupantGeneration)
          ? payload.occupantGeneration : (victim?.occupantGeneration ?? null),
        simTime: payload.simTime ?? host.state.simTime,
        emitWallMs: Date.now(),
        ...(killer ? { killerOccupantGeneration: killer.occupantGeneration ?? null } : {}),
      };
    }
    if (type === 'ai:telegraph' || (type === 'ai:doctrinePhase'
        && receipt?.doctrineId === 'detonator_run' && receipt?.phase === 'breakaway')) {
      receipt = snapshotDoctrineTell(host.state, receipt);
    }
    const nativeImpact = type === 'physics:impact' ? snapshotNativePhysicsImpact(receipt) : undefined;
    let projected = null;
    if (nativeImpact === undefined) {
      // Borrow until the envelope owns the payload. A nested emit during an
      // adapter or receipt callback cannot overwrite the outer event.
      const scratch = freeProjection;
      freeProjection = undefined;
      projected = projectBridgeEvent(type, receipt, scratch);
    }
    host.emittedEventCounts[type] = (host.emittedEventCounts[type] || 0) + 1;
    if (projected?.dropped) {
      host.droppedEventCount++;
      host.droppedEventTypes[type] = (host.droppedEventTypes[type] || 0) + 1;
      if (host.dropSamples.length < 20) {
        host.dropSamples.push({
          t: type, reason: projected.reason,
          path: projected.hits && projected.hits.path,
          ctor: projected.hits && projected.hits.ctor,
        });
      }
      if (projected.unintentional) {
        host.unintentionalDrops++;
        host.unintentionalDropTypes[type] = (host.unintentionalDropTypes[type] || 0) + 1;
      }
      if (projected.hits) {
        host.unbridgeable.depth += projected.hits.depth;
        host.unbridgeable.typed += projected.hits.typed;
      }
      return;
    }
    if (COMMITTED_IMPACT_CUE_EVENTS.has(type)) {
      // Stamp aim offsets and the non-enumerable exit witness on the owned
      // wire copy while the original contact and occupant are still live.
      receipt = snapshotCombatImpactCue(host.state, type, receipt, projected.flat);
    }
    const event = {
      t: type,
      p: projected ? (receipt?.continueAdmission == null ? projected.flat
        : { ...projected.flat, ...nativeReceipt, continueAdmission: receipt.continueAdmission }) : nativeImpact,
      lane: projected ? projected.lane : 'sim',
      // Emit-time sim context: the facade replays whole batches after applying
      // the reply's domain updates, so listeners that branch on state.mode or
      // world.enterSerial would otherwise read the batch's END state for an
      // event minted mid-batch (a boot sector:enter replayed under 'flight').
      m: host.state ? host.state.mode : undefined,
      es: host.state && host.state.world ? host.state.world.enterSerial : undefined,
      // Emit time on the authoritative sim clock. Replies can be coalesced for seconds while
      // the main lane is busy; without this outer stamp a newly published merge makes ancient
      // cosmetic cues look freshly arrived there.
      s: host.state && Number.isFinite(host.state.simTime) ? host.state.simTime : undefined,
    };
    if (projected) {
      projected.flat = null;
      freeProjection = projected;
    }
    if (type === 'ship:appearanceChanged' || type === 'ship:livingHullChanged') {
      const generation = receipt?.occupantGeneration
        ?? host.state.entities?.get(receipt?.id)?.occupantGeneration;
      if (Number.isSafeInteger(generation) && generation > 0) event.shipAppearanceGeneration = generation;
    }
    // Native impact snapshots contain scalar fields and two numeric vectors.
    // Authored/synthetic impacts still use normal entity-reference projection.
    if (nativeImpact !== undefined) event.nativeImpact = true;
    if (presentationOnly) event.presentationOnly = true;
    if (type === 'combat:damage' && receipt?.reliableGameplayFact === true) event.pictureCaptured = true;
    else if (!presentationOnly && host.liveStep && event.m === 'flight' && onFlightOutcome?.(host.state, event, receipt)) return;
    // The worker-local bus has already delivered every contact to gameplay. The copy crossing to
    // main is presentation-only, and a contact storm otherwise fills the same FIFO as kills/XP:
    // round-6 Swarm emitted hundreds of ambient contacts per tick. Keep player contacts and
    // player-caused consequences lossless; for the ambient rest, keep the strongest few per
    // 100 ms sim window. Reservoir replacement happens only before publication (entries are
    // released into the delivered counter at drain), so a delivered reply is immutable and
    // cosmetic ordering is approximate but the reliable lane stays bounded without dropping
    // gameplay receipts.
    if (event.t === 'physics:impact') {
      const ep = event.p || {};
      const playerId = host.state?.playerId;
      const playerRelevant = ep.playerInvolved === true || ep.playerCaused === true
        || (playerId != null && ep.causalActorId === playerId)
        || (host.state?.thrownCarryBodies?.size > 0
          && !!(host.state.entities.get(ep.aId)?.carry || host.state.entities.get(ep.bId)?.carry));
      if (!playerRelevant) {
        const simNow = Number.isFinite(host.state?.simTime) ? host.state.simTime : 0;
        const windowIndex = Math.floor(simNow * 10);
        const capacity = 4;
        let impactQos = host.ambientImpactQos;
        if (!impactQos || impactQos.windowIndex !== windowIndex) {
          impactQos = host.ambientImpactQos = { windowIndex, entries: [], delivered: 0, dropped: 0 };
        }
        const dp = Number.isFinite(ep.dp) ? ep.dp : (Number.isFinite(ep.impulse) ? ep.impulse : 0);
        // Entries hold only still-pending records (drainEvents releases the
        // delivered ones into `delivered`), so the window's seats are
        // delivered + pending and only a pending record can be replaced.
        if ((impactQos.delivered || 0) + impactQos.entries.length < capacity) {
          impactQos.entries.push({ event, dp });
        } else if (!impactQos.entries.length) {
          // The window is full of already-delivered seats: there is no
          // pending victim, so this is a drop, not a replacement of a
          // record a reply has already published.
          impactQos.dropped++;
          host.ambientImpactBridgeDropped = (host.ambientImpactBridgeDropped || 0) + 1;
          return;
        } else {
          let weakest = 0;
          for (let i = 1; i < impactQos.entries.length; i++) {
            if (impactQos.entries[i].dp < impactQos.entries[weakest].dp) weakest = i;
          }
          if (dp <= impactQos.entries[weakest].dp) {
            impactQos.dropped++;
            host.ambientImpactBridgeDropped = (host.ambientImpactBridgeDropped || 0) + 1;
            return;
          }
          const victim = impactQos.entries[weakest].event;
          for (const key of Object.keys(victim)) delete victim[key];
          Object.assign(victim, event);
          impactQos.entries[weakest].dp = dp;
          host.ambientImpactBridgeReplaced = (host.ambientImpactBridgeReplaced || 0) + 1;
          return;
        }
      }
    }
    host.pendingEvents.push(event);
    // Paused saves and restores finish on later task turns, after the command's tick reply.
    // Their real bytes and terminal events need a transport wake even when no sim timer is running.
    if (type === 'save:completed' || type === 'save:loaded' || type === 'save:restoreCommitted' || type === 'save:error' || type === 'save:durabilitySettled' || type === 'save:store-synced' || type === 'save:deleted') onAsyncSaveReady?.();
  }

  function installBridgeCapture(bus, captureAll, incarnation) {
    host.detachBridge?.();
    host.missionBoardMirrorUnsubscribe?.();
    host.runShopMirrorUnsubscribe?.();
    // Shop and hand receipts are bounded owner events. A refit, draft, or pilot
    // pick event can be replayed during a frozen (steps:0) reply, so make
    // the complete current run snapshot urgent before that reply's domain diff.
    // Generic run awards are intentionally excluded: combat emits those often.
    const runShopResultEvents = [
      'run:draftOffered',       // Block hand
      'run:refitOffered',       // opening refit screen
      'run:shopPurchased',      // successful armory purchase
      'run:draftRerolled',      // paid or Hangar/Gambler re-deal
      'run:draftResolved',      // completed modifier choice
      'run:pilotOffered',       // first or replacement hand
      'run:pilotOfferRerolled', // paid re-roll: new hand and lower purse in the same reply
      'run:pilotCardChosen',    // taken rank and banked count for the confirmation
      'run:draftPickRejected',
      'run:draftRerollRejected',
      'run:refitChanged',       // fit, strip, or sell receipt (including refusal)
      'swarm:fortifyBuildResolved', // paused construction/service receipt updates the same run purse
    ];
    const offRunShopResults = runShopResultEvents.map((event) => bus.on(event, () => {
      if (host.state?.run?.kind === 'survival') host.domainDiffer?.invalidateSubtree('run');
    }));
    // Only the shop/refit rejection and refund receipts can change a paused purchase.
    const offSpendRejected = bus.on('run:spendRejected', (payload) => {
      if (host.state?.run?.kind === 'survival'
          && (payload?.reason === 'crucible:purchase' || payload?.reason === 'crucible:draftReroll')) {
        host.domainDiffer?.invalidateSubtree('run');
      }
    });
    const offRunAward = bus.on('run:awarded', (payload) => {
      if (host.state?.run?.kind === 'survival'
          && (payload?.reason === 'crucible:purchaseRefund' || payload?.reason === 'swarm:sellBack')) {
        host.domainDiffer?.invalidateSubtree('run');
      }
    });
    host.runShopMirrorUnsubscribe = () => {
      for (const off of offRunShopResults) off();
      offSpendRejected();
      offRunAward();
      host.runShopMirrorUnsubscribe = null;
    };
    // Posted/withdrawn board rows must accompany their event/RPC even while the worker is
    // paused and has no future timer ticks. Progress and tracking use non-null mission ids;
    // missions.active publishes those on every pass.
    const offBoardUpdate = bus.on('mission:updated', (payload) => {
      if (payload?.missionId == null) host.domainDiffer.invalidateLeaf('missions');
    });
    const offAccepted = bus.on('mission:accepted', () => host.domainDiffer.invalidateLeaf('missions'));
    // The bar's waiting lines are picked at the dock, just before the worker pauses.
    const offCastBar = bus.on('cast:barLines', () => host.domainDiffer.invalidateLeaf('missions'));
    // Terminal settlement mutates the receipt/history root before its canonical event;
    // a paused worker may have no later tick on which the cold root could publish.
    const offTerminal = ['mission:completed', 'mission:failed', 'mission:expired']
      .map((event) => bus.on(event, () => host.domainDiffer.invalidateLeaf('missions')));
    // The factions owner emits only after it actually changes standing (including spillover).
    const offRep = bus.on('faction:repChanged', () => host.domainDiffer.invalidateLeaf('factions'));
    // A fabricated fitting is immediately usable at the berth, including while the
    // worker clock is paused. Publish only the changed owned-inventory leaf in the
    // same reply; large inventories otherwise wait for their ordinary cold slot.
    const offCraftFitting = bus.on('craft:complete', (payload) => {
      if (payload?.kind === 'module' || payload?.kind === 'weapon') {
        host.domainDiffer.invalidateLeaf('player.moduleInventory');
      }
    });
    const offFittings = ['module:equipped', 'module:unequipped', 'module:purchased',
      'ship:loadoutPresetApplied', 'ship:purchased', 'ship:sold', 'ship:released'].map(event => bus.on(event, () => {
      host.domainDiffer.invalidateLeaf('player.moduleInventory');
      if (event === 'module:purchased' || event === 'ship:purchased') host.domainDiffer.invalidateLeaf('player.gearCollection');
    }));
    const offLedgerLoad = bus.on('save:loaded', () => {
      host.domainDiffer.invalidateLeaf('shipLedger.board');
      // Restore identity must accompany its receipt, including paused Import/Continue.
      // Waiting for meta's cold mirror pass leaves the main Pause footer on the title seed.
      host.domainDiffer.invalidateLeaf('meta.seed');
    });
    // Sector membership and discovery are throttled leaves (60 ticks once large). A sector
    // enter, and especially a Swarm arena switch, must publish them in that same reply so
    // main's visual profile is never read from the previous sector's mirror.
    const offSectorIdentity = ['sector:enter', 'swarm:arenaEntered'].map(event => bus.on(event, () => {
      host.domainDiffer.invalidateLeaf('world.sectors');
      host.domainDiffer.invalidateLeaf('world.discovery');
      host.domainDiffer.invalidateLeaf('world.activeSector');
    }));
    // Successful outpost changes must reach the open panel in this reply, even
    // when the clock is paused or the list is on its ordinary cold cadence.
    const offOutpostsChanged = bus.on('automation:outpostsChanged', () => {
      host.domainDiffer.invalidateLeaf('automation.outposts');
    });
    const offFleetChanged = bus.on('automation:fleetChanged', (payload) => {
      host.domainDiffer.invalidateLeaf('automation.fleet');
      if (payload?.action === 'assigned' || payload?.action === 'released') {
        host.domainDiffer.invalidateLeaf('player.ownedShips');
        if (payload.vesselId) host.domainDiffer.invalidateLeaf('player.shipjack');
      }
    });
    // The paid lot desk repaints only after its answer. Publish the book in that same reply,
    // including an unsuccessful haggle or bid which may still have changed the book.
    const offLotDeskAnswered = bus.on('impoundLot:deskAnswered', (payload) => {
      host.domainDiffer.invalidateLeaf('lossLedger.impound');
      if (payload?.verb === 'acceptRansom' || payload?.verb === 'declineRansom') {
        host.domainDiffer.invalidateLeaf('player.ownedShips');
      }
    });
    // Registry operations publish their existing authoritative record before the UI
    // handles the receipt, even when the Registry is on its cold cadence at a berth.
    const offRegistryChanges = ['shipjack:yardReceipt', 'shipjack:yardStarted',
      'shipjack:fleetReceipt', 'shipjack:fleetStarted', 'shipjack:fleetArrived']
      .map(type => bus.on(type, (payload) => {
        host.domainDiffer.invalidateLeaf('player.shipjack');
        if (type === 'shipjack:yardReceipt' && payload?.ok) {
          if (['extract', 'repair_module', 'sell', 'return', 'repaint'].includes(payload.action)) {
            host.domainDiffer.invalidateLeaf('player.ownedShips');
          }
          if (payload.action === 'forge_broadcast') host.domainDiffer.invalidateLeaf('player.moduleInventory');
        }
      }));
    const offModuleSold = bus.on('module:sold', () => host.domainDiffer.invalidateLeaf('player.moduleInventory'));
    host.missionBoardMirrorUnsubscribe = () => {
      offBoardUpdate(); offAccepted(); offCastBar();
      for (const off of offTerminal) off();
      offRep();
      offCraftFitting();
      for (const off of offFittings) off();
      offLedgerLoad();
      for (const off of offSectorIdentity) off();
      offOutpostsChanged();
      offFleetChanged();
      offLotDeskAnswered();
      for (const off of offRegistryChanges) off();
      offModuleSold();
    };
    if (captureAll === true) {
      host.detachBridge = observeBridgeTraffic(bus, {
        source: 'worker', state: host.state, incarnation, suppressedTypes: host.suppressedEmitTypes,
      }, ({ type, payload, kind }) => {
        if (host.suppressEventCapture <= 0) {
          recordBridgeEvent(type, payload, kind === 'presentationOnly');
        }
      });
      return;
    }
    // Selective headless receipts observe local dispatch, including deferred
    // delivery, in registration order with simulation listeners.
    const off = BRIDGE_EVENTS.map(type => bus.on(type, payload => {
      if (type === 'comms:log') {
        if (payload?.kind !== 'chainKill') return;
        recordBridgeEvent(type, {kind:'chainKill', speaker:String(payload.speaker || '').slice(0,64), text:String(payload.text || '').slice(0,256)});
      } else recordBridgeEvent(type, payload);
    }));
    host.detachBridge = () => {
      for (const unsubscribe of off) unsubscribe();
      bus.cancelSlicedEmits({ presentation: true });
    };
  }

  // The rpc handler surface is lane-neutral — same ops, same ctx shape. The
  // simLike argument is { helpers, spawn } so the production runtime (which
  // exposes helpers/spawn but not its sim object) serves identically.
  function beginWorkerRestore(payload, admissionGeneration) {
    // LIFE-34B: a caller-pinned revision must name the slot this restore
    // opens; a mismatch refuses the attempt before any restore work. The
    // load itself re-resolves the pin by headers (saveSystem loadAsync).
    const pin = payload?.revisionPin;
    if (pin && typeof pin === 'object' && payload.slot && payload.slot !== 'latest'
      && pin.slot !== payload.slot) {
      host.bus.emit('save:error', { slot: payload.slot, reason: 'save_changed',
        continueAdmission: payload.continueAdmission ?? null });
      return false;
    }
    if (host.liveStep && onRestorePicture && payload?.continueAdmission != null) {
      if (payload.attemptId !== nativeReceipt.attemptId || payload.incarnation !== nativeReceipt.incarnation
          || payload.continueAdmission !== admissionGeneration) return false;
      if (!continueGate.begin(payload.continueAdmission, payload.slot || 'latest', host.registry.get('save')._restoreSequence)) {
        host.bus.emit('save:error', { slot: payload.slot, reason: 'restore_busy',
          continueAdmission: payload.continueAdmission });
        return false;
      }
      host.liveStep.invalidatePublication();
      host.registry.get('input')?.releaseHeldControls?.('restore-custody');
    }
    host.pendingGameStarted = null;
    return true;
  }

  function installRpcHandlers(state, simLike, registry) {
    host.rpcHandlers = buildRpcHandlers(state, simLike, registry);
  }

  function buildRpcHandlers(state, simLike, registry) {
    // Each handler owns its sequence, even when a command batch starts several promises.
    function rpcStages(rpcId) {
      let stage = 0;
      return onOperationSlice && ((name, budgetMs) => {
        onOperationSlice({ rpcId, stage: ++stage, name, budgetMs });
      });
    }

    const sim = simLike;
    return new Map([
      ['quote', (args) => {
        const e = registry.get('economy');
        if (!e || typeof e.quote !== 'function') throw new Error('economy system unavailable');
        return e.quote(args.stationId, args.commodityId, args.side, args.qty);
      }],
      // Probe/diagnostic op: returns a compact signature of one listing entry +
      // its cycle so the market-parity gate can compare eager vs lazy mints
      // without shipping the whole market row.
      ['inspectListing', (args) => {
        const e = registry.get('economy');
        const market = (state.economy.markets || {})[args.stationId] || null;
        const entry = (market && market[args.commodityId]) || null;
        const regime = marketRegimeStateFor(state, args.stationId, args.commodityId, state.simTime || 0);
        return {
          entry: entry ? {
            stock: entry.stock, equilibrium: entry.equilibrium, baseEq: entry.baseEq,
            role: entry.role, lastMid: entry.lastMid, lastBuy: entry.lastBuy, lastSell: entry.lastSell,
            demandMult: entry.demandMult, dents: entry.dents,
          } : null,
          cycle: regime ? { regime: regime.kind, startedAt: (state.simTime || 0) - regime.elapsed, phase: null } : null,
          pending: null,
        };
      }],
      // Station market history — the render lane's on-demand backfill for the
      // 'history' field the commodity wire mode projects out of market leaves
      // (stage-7 item B): iterate-all readers keep mid/buy/sell/stock on the
      // wire, the 64-point rings come through here only when a UI asks.
      ['marketHistory', (args) => {
        const stationId = (args && args.stationId) || '';
        const rows = marketRowsFor(state, stationId);
        if (!rows || !Object.keys(rows).length) return { stationId, histories: null };
        // Long Memory (Trading): a longer grid so the chart can show twice the history.
        const historyOpts = pilotHas(state, 'trader_long_memory') ? TRADER_LONG_MEMORY_HISTORY : null;
        if (args && args.commodityId) {
          return { stationId, commodityId: args.commodityId,
            history: marketHistoryFor(state, stationId, args.commodityId, historyOpts) };
        }
        const result = { stationId };
        if (args.includeObservedComparisons !== true) {
          const histories = {};
          for (const cid of Object.keys(rows)) histories[cid] = marketHistoryFor(state, stationId, cid, historyOpts);
          result.histories = histories;
        }
        if (args.includeObservedComparisons === true && state.ui?.docked
          && state.ui.dockedStationId === args.stationId) {
          const now = Number(state.simTime) || 0;
          const comparisons = {};
          // Arrival replaces current intel. Evaluate the same closed-form book as
          // the chart at the previous witnessed berth, never at an arbitrary grid point.
          const observedAt = state.player.berthMemory?.[stationId]?.berthBoard?.observedAt;
          if (Number.isFinite(observedAt) && now - observedAt >= MARKET_REF_MIN_AGE_S) {
            for (const [cid, entry] of Object.entries(rows)) {
              if (!(entry.lastMid > 0) || !Number.isFinite(entry.lastMid)) continue;
              const ctx = marketContextFor(state, stationId, cid, entry);
              if (ctx) comparisons[cid] = { reference: Math.max(1, Math.round(marketMidAt(ctx, observedAt))),
                observedAt, current: entry.lastMid };
            }
          }
          result.observedComparisons = { stationId: args.stationId, asOf: now, comparisons };
        }
        return result;
      }],
      ['physicsPrep', async (args, ctx, id) => {
        const onStage = rpcStages(id);
        onStage?.('physics-prepare');
        const result = await preparePhysicsBackend(registry, state, (args && args.backend) || 'rapier-dynamic', { onStage });
        if (closed) throw new Error('Retired native world');
        onStage?.('physics-prepared');
        // A graphics Retry reuses the fitted room. Only that same pilot can carry it forward.
        if (Number.isSafeInteger(args?.launchGeneration)
            && state.entities.get(state.playerId)?.occupantGeneration === args.playerGeneration) {
          onWorldPrepared?.(state, args.launchGeneration);
        }
        return result;
      }],
      // Sandbox/lab ops converted off the direct-call surface. Each replays the
      // same sequence the call site ran synchronously under SIM_LANE=main.
      // The lab's Let go: the same cut F makes. The body keeps its own momentum.
      ['crucibleLetGo', () => {
        const tether = registry.get('tetherGameplay');
        if (!tether || typeof tether.letGo !== 'function') return { released: false, reason: 'unavailable' };
        const payloadId = state.player && state.player.tether ? state.player.tether.targetId : null;
        return tether.letGo(state) ? { released: true, payloadId } : { released: false, reason: 'no-tether' };
      }],
      ['sandboxPreAttachTether', (args) => {
        const kernel = (registry.get('actions') || {}).kernel
          || (registry.get('combat') || {}).kernel
          || getCombatKernel({ state, registry });
        const attachments = kernel && kernel.attachments;
        if (!attachments || typeof attachments.create !== 'function') {
          return { ok: false, reason: 'no-attachment-service' };
        }
        return attachments.create(args);
      }],
      ['labBudgetPackage', (args) => applyBudgetedLabPackage(
        { state, helpers: sim.helpers, registry, bus: host.bus },
        (args && args.packageSpec) || {},
      )],
      ['labControl', (args) => applyLabControlRpc(
        { state, helpers: sim.helpers, registry, bus: host.bus },
        args && args.request,
      )],
      // New-game boot: the whole sim-side mutation sequence (entity clear, run reset,
      // system resets, starter pick, NG+, scene bootstrap) replays inside this directive
      // window. The ack resolves after the kicked physics-prep promise settles, so the
      // caller's physics gate still holds.
      ['newGameBoot', async (args, ctx, id) => {
        // A fresh boot supersedes any earlier pending receipt (aborted or
        // never-consumed lifecycle) — stage only on a completed boot.
        host.pendingGameStarted = null;
        continueGate.abort();
        const sandboxSetup = args?.opts?.sandboxSetup;
        let sandboxSetupApplied = false;
        const result = await runNewGameSimBoot({
          state,
          helpers: sim.helpers,
          bus: host.bus,
          registry,
          opts: (args && args.opts) || {},
          newGamePlus: (args && args.newGamePlus) || null,
          awaitPhysicsPrep: true,
          isCurrent,
          onStage: rpcStages(id),
          beforeScenePrepared: sandboxSetup ? () => {
            applySandboxSetup({ state, helpers: sim.helpers, registry, bus: host.bus }, sandboxSetup);
            const active = state.player?.ownedShips?.[state.player.activeShipIndex];
            if (sandboxSetup.shipId && active?.defId !== sandboxSetup.shipId) {
              throw new Error(`sandbox-hull-setup-incomplete:${sandboxSetup.shipId}`);
            }
            sandboxSetupApplied = true;
            return true;
          } : null,
        });
        if (closed) throw new Error('Retired native world');
        if (result && result.ok === true) {
          // A completed boot must publish its seed before the loading acknowledgement,
          // even when meta's ordinary cold cadence has not reached its next slot.
          host.domainDiffer.invalidateLeaf('meta.seed');
          // The new game may live in a different sector (or a Swarm arena whose sector is
          // absent from the main mirror). Publish membership and discovery with the ack so
          // the arena's sky/palette is resolved from this boot, not the previous sector.
          host.domainDiffer.invalidateLeaf('world.sectors');
          host.domainDiffer.invalidateLeaf('world.discovery');
          host.domainDiffer.invalidateLeaf('world.activeSector');
          if (args?.opts?.crucibleLaunch === true) {
            const prepared = applyPreparedCrucibleSetup(
              { state, helpers: sim.helpers, registry, bus: host.bus },
              args.opts.crucibleSetup,
            );
            // A refused preparation rejects the existing boot RPC, so the main
            // loading owner aborts rather than admitting an incomplete arena.
            if (!prepared.ok) throw new Error(prepared.reason || 'crucible-setup-incomplete');
            result.crucible = prepared;
          }
          // The launch RPC and the roster cross the same ordered POST fence.
          // Name the actual pilot after any arena or sandbox replacement.
          if (Number.isSafeInteger(args?.launchGeneration)) {
            const player = state.entities.get(state.playerId);
            result.publication = {
              launchGeneration: args.launchGeneration,
              playerId: player?.id,
              playerGeneration: player?.occupantGeneration,
              sectorId: state.world?.currentSectorId,
            };
            onWorldPrepared?.(state, result.publication.launchGeneration);
          }
          host.pendingGameStarted = {
            newGamePlus: (args && args.newGamePlus) || null,
            ...(sandboxSetupApplied ? { sandboxSetupApplied: true } : {}),
          };
          // A Crucible/Swarm launch: the receipt says so, so onboarding stands down even if
          // the main-side sandbox hook's run:beginRequested has not landed yet.
          if (args && args.opts && args.opts.crucibleLaunch === true) {
            host.pendingGameStarted.crucibleLaunch = true;
          }
        }
        return result;
      }],
      // Presentation-side journal rebuild requests ride the rpc channel: the
      // real journal rebuilds worker-side and the range ships on this reply.
      ['journalRebuild', () => {
        if (host.journal && typeof host.journal.requestRebuild === 'function') {
          host.journal.requestRebuild('lane-request');
          return { ok: true };
        }
        return { ok: false, reason: 'journal-unavailable' };
      }],
      ['saveWrite', (args) => {
        const s = registry.get('save');
        if (!s || typeof s.save !== 'function') return { ok: false, reason: 'save-system-unavailable' };
        const accepted = s.save((args && args.slot) || undefined);
        if (!accepted) return { ok: false, reason: 'save-not-accepted' };
        Promise.resolve(s._lastSaveDurability).then((ok) => host.bus.emit('save:durabilitySettled', {
          token: args?.token, ok: ok === true, localSaved: true,
        }), (error) => host.bus.emit('save:durabilitySettled', {
          token: args?.token, ok: false, localSaved: true, reason: String(error?.message || error),
        }));
        return { ok: true, pending: true };
      }],
      ['saveDrain', (args) => {
        const s = registry.get('save');
        if (!s?.drainProfileWrites) return { ok: false, reason: 'save-system-unavailable' };
        Promise.resolve(s.drainProfileWrites()).then((result) => host.bus.emit('save:durabilitySettled', {
          token: args?.token, ok: result?.ok === true,
        }), (error) => host.bus.emit('save:durabilitySettled', {
          token: args?.token, ok: false, reason: String(error?.message || error),
        }));
        return { ok: true, pending: true };
      }],
      ['savePrepareQuit', (args) => {
        const s = registry.get('save');
        if (!s?.prepareForQuit) return { ok: false, reason: 'save-system-unavailable' };
        Promise.resolve(s.prepareForQuit()).then((result) => host.bus.emit('save:durabilitySettled', {
          token: args?.token, ok: result?.ok === true, reason: result?.reason || null,
        }), (error) => host.bus.emit('save:durabilitySettled', {
          token: args?.token, ok: false, reason: String(error?.message || error),
        }));
        return { ok: true, pending: true };
      }],
      ['saveList', async () => ({ ok: true, value: await registry.get('save').listSlots() })],
      ['savePeekCardData', async args => ({ ok: true, value: await registry.get('save').slotCardData(args.slot, args.backup) })],
      ['saveExport', async args => {
        const save = registry.get('save');
        return { ok: true, value: await (args.broken ? save.exportBrokenSlot(args.slot) : save.exportSlotAsync(args.slot)) };
      }],
      ['saveNewGamePlus', async () => ({ ok: true, value: await registry.get('save').getNewGamePlusCandidateAsync() })],
      ['saveLoad', async (args, ctx) => {
        if (!beginWorkerRestore(args, ctx.admissionGeneration)) return { ok: false, reason: 'superseded' };
        const s = registry.get('save');
        if (!s || typeof s.load !== 'function') return { ok: false, reason: 'save-system-unavailable' };
        // Budgeted restore: the async lane runs the same validated prepare and
        // the same restore order as the sync load, but yields a task boundary
        // per RESTORE_YIELD_SLICE_MS slice, so this worker keeps answering
        // mirror/directive traffic behind the loading card instead of one long
        // task. The ack still settles only on the final verdict — same contract.
        const result = await s.load((args && args.slot) || undefined, {
          preferAsync: true,
          revisionPin: args?.revisionPin && typeof args.revisionPin === 'object' ? args.revisionPin : undefined,
        });
        return { ok: result === true, result };
      }],
      ['saveDelete', async (args) => {
        const s = registry.get('save');
        if (!s || typeof s.deleteSlot !== 'function') return { ok: false, reason: 'save-system-unavailable' };
        if (args?.allAdventure === true) return { ok: true, result: await s.eraseAdventureSaves() };
        return { ok: true, result: await s.deleteSlot((args && args.slot) || undefined) };
      }],
      // cargo:jettison is a main-side UI emit whose handler used to call
      // registry.get('cargo').jettison synchronously — under the lane the cargo
      // system lives here, so the facade routes it through this op.
      ['cargoJettison', (args) => {
        const c = registry.get('cargo');
        if (!c || typeof c.jettison !== 'function') throw new Error('cargo-system-unavailable');
        return c.jettison((args && args.commodityId) || null, (args && args.qty) || 1);
      }],
      // Market mint: the facade's read view signals a mint it cannot perform
      // itself (unseeded listing / unvisited-station market — worker rng draws
      // and authoritative writes). Routing through quote's own mint path keeps
      // the gate (tier/legality) and the eager-deferral semantics identical to
      // a local quote; the seeded row ships on the next mirror apply.
      // Authoritative trade verdict — ui:buy/ui:sell forward as emits and apply fine,
      // but a decision effect needs the sync ok/reason the emit chain can't return.
      ['economyTrade', (args) => {
        const e = registry.get('economy');
        if (!e || typeof e.handleTrade !== 'function') return { ok: false, reason: 'economy-system-unavailable' };
        const a = args || {};
        const res = e.handleTrade(a.commodityId, a.side, a.qty, {
          expectedTotal: a.expectedTotal, sourceStationId: a.sourceStationId,
          requireFullQuantity: a.requireFullQuantity, intentId: a.intentId,
        });
        return { ok: true, result: res || { ok: false, reason: 'no_result' } };
      }],
      // Every mutating claims call the main-side screens make — the facade's
      // read names stay mirrored; these run on the real system one rpc hop
      // away. 'claim' also ships the new body row so claimOrOpenBase can open
      // the Base screen without a mirror wait.
      ['claimsCall', (args) => {
        const c = registry.get('claims');
        if (!c) return { ok: false, reason: 'claims-system-unavailable' };
        const method = args && args.method;
        const SIGNATURES = {
          claim: ['poi'],
          buildModule: ['bodyId', 'modId'],
          specialize: ['bodyId', 'specId'],
          deliverToClaim: ['bodyId', 'goodId', 'qty'],
          requestRelayDispatch: ['bodyId', 'expectedConvoySeq'],
          collectFromClaim: ['bodyId'],
          teleportFrom: ['bodyId'],
        };
        const signature = method && SIGNATURES[method];
        if (!signature || typeof c[method] !== 'function') return { ok: false, reason: 'unknown-claims-method' };
        const result = c[method](...signature.map((key) => args[key]));
        if (method === 'requestRelayDispatch' && result === true) host.domainDiffer?.invalidateLeaf('claims');
        if (method === 'claim' && result === true) {
          const poi = args.poi || null;
          const body = ((state.claims && state.claims.bodies) || []).find((b) => b && b.poiId === (poi && poi.id)) || null;
          return { ok: true, result: true, body };
        }
        return { ok: result !== false, result };
      }],
      // Fabricate-button commit — crafting.build stays the single writer; the
      // screen awaits the ack before the accept cue + hold-complete landing.
      ['craftingBuild', (args) => {
        const c = registry.get('crafting');
        if (!c || typeof c.build !== 'function') return { ok: false, reason: 'crafting-system-unavailable' };
        return { ok: c.build((args && args.bpId) || null, (args && args.stationId) || null) === true };
      }],
      // Scrap-run commit — crafting.cancel stays the single writer; the screen awaits the ack
      // before re-reading the queue, the same envelope shape as craftingBuild.
      ['craftingCancel', (args) => {
        const c = registry.get('crafting');
        if (!c || typeof c.cancel !== 'function') return { ok: false, reason: 'crafting-system-unavailable' };
        return { ok: c.cancel((args && args.stationId) || null) === true };
      }],
      // The machinery UI reads detached projections on main; commits remain on the native
      // site owner. Exact allowlisting prevents this RPC from exposing private system methods.
      ['asteroidSitesCall', (args) => {
        const owner = registry.get('asteroidSites');
        if (!owner) return { ok: false, reason: 'asteroid-sites-system-unavailable' };
        const arities = {
          installMachine: 1, removeMachine: 3, setOverlay: 6, setMachineMode: 3, packFill: 1,
          setExportFlag: 3, setPodTarget: 2, setPodDestination: 2, transferGoods: 5,
          tickWorkbench: 3,
          setReserveFloor: 3, setSiteLink: 4, removeSiteLink: 3,
          commissionFieldAsteroid: 2, deploySiteDefense: 2,
          setSiteDirective: 2, commissionSiteDrone: 2, applySiteBlueprint: 5,
          autoLinkSectorCluster: 1, unlockBeltDoctrine: 1, acceptBeltCharter: 1,
          tapOrScanSiteAnomalies: 3,
        };
        const method = args?.method;
        const values = args?.args;
        if (!Object.hasOwn(arities, method) || typeof owner[method] !== 'function') {
          return { ok: false, reason: 'unknown-asteroid-sites-method' };
        }
        if (!Array.isArray(values) || values.length > arities[method]) {
          return { ok: false, reason: 'bad-asteroid-sites-args' };
        }
        const result = owner[method](...values);
        if (method !== 'tickWorkbench' && host.domainDiffer && typeof host.domainDiffer.invalidateLeaf === 'function') {
          host.domainDiffer.invalidateLeaf('sites.byId');
          host.domainDiffer.invalidateLeaf('sites.order');
          host.domainDiffer.invalidateLeaf('sites.empire');
        }
        return { ok: true, result };
      }],
      // Generic method passthroughs for facade coverage — the main side's
      // capability checks see the method names; the lane's folded ops (like
      // racingArm) call the same methods inside one directive window.
      ['shipLedgerBoard', (args) => {
        const actions = { pin: pinEvidence, unpin: unpinEvidence, link: linkEvidence, unlink: unlinkEvidence };
        const action = args?.action;
        if (!Object.hasOwn(actions, action)) return { ok: false, reason: 'Unknown ledger action.' };
        const result = actions[action](state, args?.a, args?.b);
        if (result.ok) {
          host.domainDiffer.invalidateLeaf('shipLedger.board');
          if (action === 'link') {
            const before = state.story?.verge?.valeGatesRevoked;
            host.bus.emit('ledger:evidenceLinked', { a: args.a, b: args.b });
            if (before !== state.story?.verge?.valeGatesRevoked) host.domainDiffer.invalidateLeaf('story.verge');
          }
        }
        return result;
      }],
      ['missionsCall', (args) => {
        const m = registry.get('missions');
        if (!m) return { ok: false, reason: 'missions-system-unavailable' };
        const method = args && args.method;
        const SIGNATURES = { postAndAcceptAuthoredOffer: ['offer'], acceptMission: ['missionId'], postBoardOffer: ['offer'], listActive: [], boardSlots: ['stationId'] };
        const signature = method && SIGNATURES[method];
        if (!signature || typeof m[method] !== 'function') return { ok: false, reason: 'unknown-missions-method' };
        return { ok: true, result: m[method](...signature.map((key) => args[key])) };
      }],
      ['worldCall', (args) => {
        const w = registry.get('world');
        if (!w) return { ok: false, reason: 'world-system-unavailable' };
        const method = args && args.method;
        const SIGNATURES = { enterSector: ['sectorId'], relocatePlayerInSector: ['pose', 'opts'] };
        const signature = method && SIGNATURES[method];
        if (!signature || typeof w[method] !== 'function') return { ok: false, reason: 'unknown-world-method' };
        return { ok: true, result: w[method](...signature.map((key) => args[key])) };
      }],
      // Diagnostic wave jump for the stress probe — the main-lane equivalent is the probe
      // writing run.wave + releasing hostiles + emitting run:waveCleared itself; on the
      // worker lane the mirror is read-only so the same mutation must happen sim-side.
      ['swarmCall', (args) => {
        const method = args && args.method;
        if (method !== 'jumpToWave') return { ok: false, reason: 'unknown-swarm-method' };
        const wave = Number(args && args.wave);
        const run = state && state.run;
        if (!run || !Number.isInteger(wave) || wave < 1) return { ok: false, reason: 'bad-wave' };
        run.wave = wave - 1;
        for (const e of state.entities.values()) {
          if (e && e.alive !== false && e.type === 'ship' && e.id !== state.playerId
            && e.data && e.data.combat && e.data.combat.hostile !== false) e.alive = false;
        }
        host.bus.emit('run:waveCleared', { wave: wave - 1 });
        return { ok: true, wave };
      }],
      // Circuit arm — post + accept + sector jump + grid relocation run as ONE
      // sim-side operation so a failed arm can't split across ticks.
      ['racingArm', (args) => {
        const missions = registry.get('missions');
        const world = registry.get('world');
        if (!missions || typeof missions.postAndAcceptAuthoredOffer !== 'function') return { ok: false, reason: 'no_missions' };
        if (!world || (args?.relocate !== false && typeof world.relocatePlayerInSector !== 'function')) return { ok: false, reason: 'no_relocation' };
        if (args?.allowEnterSector === false && args.sectorId !== state.world?.currentSectorId) return { ok: false, reason: 'wrong_sector' };
        // The board may have deleted a ghost since the worker was initialized.
        stageRacingSnapshot(args?.racing, publishRace);
        return armRacingGrid({ state, bus: host.bus, missions, world }, {
          offer: args?.offer ?? null,
          sectorId: args?.sectorId ?? state.world?.currentSectorId,
          start: args?.start,
          relocate: args?.relocate !== false,
          allowEnterSector: args?.allowEnterSector !== false,
        });
      }],
      // Import an exported envelope JSON into a slot — the lane-twin of
      // saveSystem.importString (main-side importFile reads the File, then
      // routes the envelope here so the worker's save system loads it).
      ['saveImport', async (args) => {
        const s = registry.get('save');
        if (!s || typeof s.importString !== 'function') return { ok: false, reason: 'save-system-unavailable' };
        const json = args && typeof args.json === 'string' ? args.json : null;
        if (!json) return { ok: false, reason: 'import-empty' };
        // Compressed/large envelopes restore asynchronously. Settle in the existing RPC
        // drain before publishing a verdict; a nested Promise cannot cross postMessage.
        // An omitted destination belongs to the canonical owner's first-empty-slot policy.
        const result = await s.importString(json, args && args.slot);
        const ok = result === true || (result && result.ok === true);
        return { ok, result: result && typeof result === 'object' ? result : null };
      }],
      // Stage-8 diagnostic: worker-side ground truth for read-model divergences.
      // Returns the live player entity slice, input, and the freeze verdict so a
      // probe can tell sim-side state from shipping-side state without shipping
      // the whole state object.
      ['probePerformance', () => ({
        tickCount: host.tickCount,
        avgWorkMs: host.tickCount ? Number(host.totalWorkNs) / 1e6 / host.tickCount : 0,
        avgPackMs: host.tickCount ? Number(host.totalPackNs) / 1e6 / host.tickCount : 0,
        avgDomainDiffMs: host.tickCount ? Number(host.domainDiffNsTotal) / 1e6 / host.tickCount : 0,
        maxDomainDiffMs: host.domainDiffMsMax,
        domainShipBytesTotal: host.domainShipBytesTotal,
        domainSignedBytesTotal: host.domainSignedBytesTotal,
        domainShipBytesMax: host.domainShipBytesMax,
        domainShipPerPath: [...host.domainShipPerPath.entries()]
          .sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 12)
          .map(([path, stats]) => ({ path, ships: stats.ships, bytes: stats.bytes })),
      })],
      ['playerTruthImpulseObserver', host.playerTruthImpulseObserver.rpc],
      ['simDiagnostics', (args) => {
        if (!host.simDiagnosticsEnabled) return { ok: false, reason: 'sim-diagnostics-disabled' };
        const requested = Array.isArray(args?.systems) ? args.systems : null;
        const want = (id) => !requested || requested.includes(id);
        const out = {};
        if (want('flightV3')) {
          const sys = registry.get('flight') || registry.get('flightSlot');
          out.flightV3 = sys && typeof sys.getReport === 'function' ? sys.getReport() : null;
        }
        if (want('sectorSim')) {
          const sys = registry.get('sectorSim');
          out.sectorSim = sys && typeof sys.getReport === 'function' ? sys.getReport() : null;
        }
        return out;
      }],
      ['probeState', (args) => {
        const id = (args && Number.isSafeInteger(args.entityId)) ? args.entityId : state.playerId;
        const e = state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) : null;
        const flight = registry.get('flight') || registry.get('flightSlot') || null;
        const physics = registry.get('physics') || null;
        const nativeRecord = e && physics?._sg02?.records?.get(e.id);
        const nativeBody = nativeRecord && nativeRecord.entity === e ? nativeRecord.body : null;
        const simPlayer = state.entities && typeof state.entities.get === 'function'
          ? state.entities.get(state.playerId) : null;
        const playerNativeRecord = simPlayer && physics?._sg02?.records?.get(simPlayer.id);
        const playerNativeBody = playerNativeRecord && playerNativeRecord.entity === simPlayer
          ? playerNativeRecord.body : null;
        const telemetry = e ? readPhysicsTelemetry(e) : null;
        const stepperSystems = host.runtime?.debugSystemNames?.() ?? null;
        return {
          journalRebuildReasons: { ...host.rebuildReasons },
          committedJournalSequence: host.committedJournalSequence,
          physicsDiag: (() => { try { const o = registry.get('physics')?._sg02; if (!o) return null; const d = o.diagnostics(); let sleeping = 0, dyn = 0; for (const rec of o.dynamicRecords || []) { dyn++; try { if (rec.body && rec.body.isSleeping()) sleeping++; } catch (_) {} } const pd = registry.get('physics')?._diag || {}; return { ...d, dynamicCount: dyn, sleepingCount: sleeping, impactReceiptsMaxPerTick: pd.impactReceiptsMaxPerTick ?? null, impactCarryMax: pd.impactCarryMax ?? null, impactCarriedTotal: pd.impactCarriedTotal ?? null, nativeBodyQuarantines: Array.isArray(pd.nativeBodyQuarantines) ? pd.nativeBodyQuarantines.slice() : [] }; } catch (e) { return String(e); } })(),
          lifeLog: args && Array.isArray(args.lifeFor) ? (host.lifeLog || []).filter((r) => args.lifeFor.includes(r[1])) : undefined,
          tick: state.tick,
          referenceInputTape: host.referenceInputTape?.readProgress(),
          seed: state.meta?.seed ?? null,
          runSeed: Number.isSafeInteger(state.run?.seed) ? state.run.seed : null,
          run: state.run ? {
            kind: state.run.kind ?? null,
            ruleset: state.run.ruleset ?? null,
            phase: state.run.phase ?? null,
            wave: Number.isSafeInteger(state.run.wave) ? state.run.wave : null,
            threatBudget: Number.isSafeInteger(state.run.threatBudget) ? state.run.threatBudget : null,
            spawnedThreat: Number.isSafeInteger(state.run.spawnedThreat) ? state.run.spawnedThreat : null,
            resolvedThreat: Number.isSafeInteger(state.run.resolvedThreat) ? state.run.resolvedThreat : null,
          } : null,
          simTime: state.simTime,
          mode: state.mode,
          timeScale: state.timeScale,
          timeEffects: readTimeEffectsRequests(state),
          bulletTime: state.massline2?.bulletTime ? {
            active: state.massline2.bulletTime.active === true,
            energy: state.massline2.bulletTime.energy,
          } : null,
          playerId: state.playerId,
          skipFullTick: shouldSkipFullTickSystems(state),
          input: state.input ? { moveX: state.input.moveX, moveZ: state.input.moveZ,
            turnIntent: state.input.turnIntent, boost: state.input.boost, brake: state.input.brake,
            actionBrake: state.input.actions?.brake, autoFire: state.input.autoFire,
            blocked: state.input.blocked, lastInputSeq: host.lastInputSeq,
            lastInputWallMs: host.lastInputWallMs } : null,
          ui: state.ui ? {
            docked: state.ui.docked,
            screenStackLen: Array.isArray(state.ui.screenStack) ? state.ui.screenStack.length : -1,
            modalActive: host.modalActive,
          } : null,
          gameplay: state.settings && state.settings.gameplay ? {
            physicsBackend: state.settings.gameplay.physicsBackend,
            aiBackend: state.settings.gameplay.aiBackend,
            difficulty: state.settings.gameplay.difficulty,
            runtimeProfile: state.settings.gameplay.runtimeProfile,
          } : null,
          render: state.render ? { sectorShellAdmission: state.render.loadSession?.holds?.sectorShellAdmission === true } : null,
          world: state.world ? {
            currentSectorId: state.world.currentSectorId,
            frameOrigin: state.world.frameOrigin
              ? { x: state.world.frameOrigin.x, z: state.world.frameOrigin.z } : null,
            frameOriginSeq: Number.isSafeInteger(state.world.frameOriginSeq) ? state.world.frameOriginSeq : null,
            sectorKeys: state.world.sectors ? Object.keys(state.world.sectors).length : -1,
            activeSector: state.world.activeSector ? { id: state.world.activeSector.id, entityCount: Array.isArray(state.world.activeSector.entities) ? state.world.activeSector.entities.length : -1 } : null,
          } : null,
          cameraFrame: state.camera ? {
            focus: state.camera.focus ? { x: state.camera.focus.x, z: state.camera.focus.z } : null,
            frameOriginX: Number.isFinite(state.camera.frameOriginX) ? state.camera.frameOriginX : null,
            frameOriginZ: Number.isFinite(state.camera.frameOriginZ) ? state.camera.frameOriginZ : null,
            eye: Number.isFinite(state.camera.eyeX) && Number.isFinite(state.camera.eyeY) && Number.isFinite(state.camera.eyeZ)
              ? { x: state.camera.eyeX, y: state.camera.eyeY, z: state.camera.eyeZ } : null,
            viewKind: typeof state.camera.viewKind === 'string' ? state.camera.viewKind : null,
            viewMix: Number.isFinite(state.camera.viewMix) ? state.camera.viewMix : null,
          } : null,
          lastRpcAck: host.lastRpcAck || null,
          lastBusEmit: host.lastBusEmit || null,
          playerCredits: state.player ? state.player.credits : null,
          playerCargo: state.player && state.player.cargo
            ? { usedVolume: state.player.cargo.usedVolume, capVolume: state.player.cargo.capVolume }
            : null,
          missionsActive: state.missions && Array.isArray(state.missions.active)
            ? state.missions.active.length : null,
          missionsActiveIds: state.missions && Array.isArray(state.missions.active)
            ? state.missions.active.map((m) => m && (m.id || m.missionId || null)) : null,
          missionsDiag: (() => {
            const sys = registry.get('missions');
            const sysState = sys && sys.state;
            const boards = sysState && sysState.missions && sysState.missions.boards;
            return {
              rootType: typeof state.missions,
              stateEqSys: sysState === state,
              sysActive: sysState && sysState.missions && Array.isArray(sysState.missions.active)
                ? sysState.missions.active.length : null,
              boardStations: boards ? Object.keys(boards) : null,
            };
          })(),
          gameStartedEmits: host.gameStartedEmits,
          pendingGameStarted: host.pendingGameStarted !== null,
          droppedEventTypes: host.droppedEventTypes,
          dropSamples: host.dropSamples,
          ambientImpactBridge: {
            dropped: host.ambientImpactBridgeDropped || 0,
            reservoirReplaced: host.ambientImpactBridgeReplaced || 0,
          },
          saveDiag: (() => {
            const s = registry.get('save');
            return s && s._diag ? { loads: s._diag.loads, errors: s._diag.errors } : null;
          })(),
          player: e ? {
            id: e.id, type: e.type, alive: e.alive,
            vx: e.vel?.x ?? e.vx, vz: e.vel?.z ?? e.vz,
            pos: e.pos ? { x: e.pos.x, y: e.pos.y, z: e.pos.z } : null,
            prevPos: e.prevPos ? { x: e.prevPos.x, z: e.prevPos.z } : null,
            rot: e.rot, hull: e.hull, physicsSleeping: e.physicsSleeping === true,
            occupantGeneration: e.occupantGeneration,
            native: nativeBody ? { position: nativeBody.translation(), velocity: nativeBody.linvel(),
              sleeping: nativeBody.isSleeping(), mass: nativeBody.mass(),
              frameOrigin: physics._sg02.getFrameOrigin() } : null,
            control: telemetry ? { tick: telemetry.tick, force: telemetry.force,
              torque: telemetry.torque, authority: telemetry.authority, mode: telemetry.mode } : null,
          } : null,
          simulationPlayer: simPlayer ? {
            id: simPlayer.id,
            pos: simPlayer.pos ? { x: simPlayer.pos.x, y: simPlayer.pos.y, z: simPlayer.pos.z } : null,
            prevPos: simPlayer.prevPos ? { x: simPlayer.prevPos.x, z: simPlayer.prevPos.z } : null,
            rot: simPlayer.rot,
            native: playerNativeBody ? {
              position: playerNativeBody.translation(), velocity: playerNativeBody.linvel(),
              frameOrigin: physics._sg02.getFrameOrigin(),
            } : null,
          } : null,
          entityCount: state.entities && typeof state.entities.size === 'number' ? state.entities.size : null,
          entityListLen: Array.isArray(state.entityList) ? state.entityList.length : null,
          flight: flight ? { name: flight.name || null, hasUpdate: typeof flight.update === 'function', diag: flight._diag ? { ...flight._diag } : null } : null,
          physics: physics ? { name: physics.name || null, hasUpdate: typeof physics.update === 'function', diag: physics._diag ? { sg02Ready: physics._diag.sg02Ready, sg02Bodies: physics._diag.sg02Bodies, sg02DynamicBodies: physics._diag.sg02DynamicBodies, sg02SyncMode: physics._diag.sg02SyncMode, backend: physics._diag.backend, sg02InitTimedOut: physics._diag.sg02InitTimedOut } : null } : null,
          stepperSystems,
        };
      }],
    ]);
  }

  async function handleInit(msg) {
    host.saveClient = createCampaignSaveClient();
    // Check on dispatch, not on capture. A multi-slice save may have opened
    // before retirement, and a candidate may read before it may write.
    if (msg.writeOwner) {
      const writeOwner = msg.writeOwner;
      const owner = BigInt(nativeReceipt.attemptId);
      const open = host.saveClient.openRequest;
      host.saveClient.openRequest = id => {
        const request = open(id);
        if (!request) return request;
        const post = request.postMessage;
        request.postMessage = (message, transfer) => {
          if (message.type === 'file' && ['write', 'delete', 'erase'].includes(message.payload?.op)
              && (closed || Atomics.load(writeOwner, 0) !== owner)) throw new Error('Campaign writer retired');
          post(message, transfer);
        };
        return request;
      };
    }
    host.saveClient.attachSaveWriter(msg.savePort);
    if (msg.saveWriterFailed) host.saveClient.failSaveWriter();
    host.lifecycleGeneration = Number.isSafeInteger(msg.generation) && msg.generation >= 0
      ? msg.generation : (Number.isSafeInteger(msg.timeEffectsSnapshot?.generation) ? msg.timeEffectsSnapshot.generation : 0);
    host.inputHistory = createInputCommandHistory({ live: true });
    // E2: the realm profiler is off unless the host asked for it. Enabling it here (before
    // init) keeps the cost out of every normal boot and gives a probe one switch.
    host.systemProfileRequested = msg.systemProfile === true;
    host.simDiagnosticsEnabled = msg.simDiagnostics !== false;
    getSimStepProfiler().setEnabled(host.systemProfileRequested);
    if (host.systemProfileRequested) getSimStepProfiler().reset();
    host.playerPort = msg.playerProfile?.port;
    if (msg.playerProfile) installPlayerProfile(msg.playerProfile);
    stageRacingSnapshot(msg.initialRacingStorage ?? {}, publishRace);
    const seed = (Number(msg.seed) >>> 0) || 1;
    host.crashAt = Number.isSafeInteger(msg.crashAt) ? msg.crashAt : null;
    configureDomainMirroring(msg.domainMirroring || {});
    host.domainDiffer = createDomainDiffer({
      combatDrawTransport: !!msg.combatDrawTransport });

    const journalCapacity = Number.isSafeInteger(msg.journalCapacity) && msg.journalCapacity > 0
      ? msg.journalCapacity
      : undefined;
    const journal = createPresentationJournal(journalCapacity, { isEntityJournaled: entityIsJournaled, suppressTransforms: poseTableOwnsTransforms, onLifeRecord: (kind, id, gen, seq, tick, occ, rebuilding) => { const log = host.lifeLog || (host.lifeLog = []); log.push([kind, id, gen, seq, tick, occ, rebuilding ? 1 : 0]); if (log.length > 6000) log.splice(0, 1000); } });
    host.journal = journal;
    host.scratch = createPresentationJournalRecord();
    host.suppressedSpawns = [];
    host.identityOffenders = [];

    // Contract ships on the directive in the browser realm; node adapters may
    // still read it off disk via the realm fs shim.
    const contract = msg.scenarioContract != null
      ? { document: msg.scenarioContract, path: msg.scenarioContractPath || null, sha256: msg.scenarioContractHash || null }
      : loadScenarioContract(msg.scenarioContractPath || 'src/data/scenarios/47a.scenario.json');
    const tape = msg.referenceInputTape;
    host.referenceInputTape = msg.clockMode === 'worker-local' && tape !== undefined
      ? createReferenceInputTape(tape, msg.referenceCheckpointRange) : null;

    // Lane input geometry/modal state ships before the runtime inits (input.init
    // reads the viewport at construction for stick reset).
    applyLaneViewport(Number(msg.viewport && msg.viewport.w), Number(msg.viewport && msg.viewport.h));
    const bus = createBus();
    const helpers = {
      saveClient: msg.savePort ? host.saveClient : null,
      nativeReceipt,
      nativeWorldCurrent: isCurrent,
      // The main presentation owner admits restored flight after its visual/physics gates.
      deferFlightAdmission: true,
      onOperationSlice,
      // The sim realm's real deferred restore (main.js's helper is main-only):
      // a forwarded game:load resumes in a separate task as the chunked async
      // lane, so the command drain that carried it finishes first and the
      // loading-card progress seed paints before the restore starts. The
      // continue gate holds stepping while it runs. Failures ride the same
      // save:error receipt the main-lane helper emits.
      deferLoadedGameRestore: (restore, request) => {
        bus.emit('game:loadingProgress', {
          id: 'restoring-save',
          progress: 0.05,
          label: 'Restoring flight state',
          detail: 'Opening your save',
          transition: 'continue',
        });
        const current = () => !closed && (request?.continueAdmission == null
          || continueGate.owns(request.continueAdmission));
        setTimeout(() => {
          Promise.resolve()
            .then(() => current() && restore())
            .catch((error) => {
              if (!current()) return;
              dedupError('sim/save-restore', '[SpaceFace] deferred save restore failed', error);
              // receiptAdmission matches this slot before it releases the
              // failed attempt for Retry. A generic alias strands named loads.
              bus.emit('save:error', {
                slot: request?.slot || 'latest',
                reason: 'load_failed',
                error: error && error.message ? error.message : String(error),
              });
            });
        }, 0);
        return true;
      },
      scenarioContract: contract.document || null,
      scenarioContractPath: contract.path,
      scenarioContractHash: contract.sha256,
      // bulletTime's moment gate wants helpers.worldToScreen (renderer.js binds
      // the Three project() only on the presenting lane). The lane projector is
      // the sim realm's own honest visibility source: tableChaseFraming derives
      // the chase rig's SETTLED envelope — focus, tilt, settings fov, and the
      // effective distance (the speed-zoomed zoom, not the commanded camera.
      // zoom) — and tableWorldToScreen projects it in the transported pixel
      // viewport. Off-glass points still report onScreen:false; this is never
      // an always-visible stub.
      worldToScreen: (pos, out) => tableWorldToScreen(host.state, host.laneViewport, pos, out),
      // Moment framing measures the presentation glass, which only exists in a DOM realm. The
      // simulation worker and node adapters answer null, exactly as the retired window guard did.
      viewportSize: () => {
        if (typeof window === 'undefined' || !window) return null;
        const width = Number(window.innerWidth), height = Number(window.innerHeight);
        return Number.isFinite(width) && Number.isFinite(height) ? { width, height } : null;
      },
      // The input system lives in this realm — its touch deck is DOM, so it
      // gets the lane reducer: resolved mobile frames arrive as descriptors.
      mobileSeams: { lane: 'worker' },
    };
    // Resolve the door before claiming native memory. The worker builds a
    // fresh menu state from seed and settings, never a cloned entity graph.
    const systemLookup = await loadWorkerSystemFactoryTable(msg.door);
    if (closed) throw new Error('Retired native world');
    const world = await preloadBattleCore();
    if (closed) throw new Error('Retired native world');
    // A second live host throws here and, owning nothing, drops nothing at shutdown.
    const columns = world.claimTransformColumns();
    battle = world;
    const transforms = new TransformTable(columns);
    const state = createGameState(seed, transforms);
    if (msg.timeEffectsSnapshot) {
      createTimeEffects(state);
      setTimeEffectsGeneration(state, msg.timeEffectsSnapshot.generation);
      applyRemoteTimeEffectsSnapshot(state, 'presentation', msg.timeEffectsSnapshot);
      host.timeEffectsAuthority = true;
    }
    if (msg.settings && typeof msg.settings === 'object') {
      deepAssignInPlace(state.settings, canonicalClone(msg.settings));
    }
    const runtime = createBoundRuntime({
      systemLookup,
      profileId: 'production',
      nodeSafeOnly: true,
      seed,
      state,
      bus,
      helpers,
      tacticalAI: msg.tacticalAI !== false,
      presentationJournal: journal,
      stepMode: 'worker',
    });
    host.runtime = runtime;
    host.state = runtime.state;
    host.bus = runtime.bus;
    const registry = { get: (name) => runtime.getSystem(name) };
    host.registry = registry;
    host.ceresReceiptProjection?.dispose();
    host.ceresReceiptProjection = createCeresReceiptProjection(state, host.bus, () => registry.get('physics')?._sg02);
    host.tableVitals = msg.combatDrawTransport && typeof onFlightCommit === 'function'
      ? createRenderVitalEvents() : null;
    host.scheduledVitals?.dispose();
    host.scheduledVitals = host.tableVitals ? null : createScheduledVitalProjection(state, host.bus, host.vitalShadow, () => state.run?.ruleset === SWARM_RULESET);
    // Sim-shaped facade for shared call sites (drain ctx, rpc handlers).
    host.sim = { helpers, spawn: (spec) => runtime.spawn(spec) };

    if (typeof onFlightCommit === 'function' && msg.combatDrawTransport) {
      const physicsSystem = runtime.getSystem('physics');
      const inputSystem = runtime.getSystem('input');
      const saveSystem = runtime.getSystem('save');
      inputSystem?.setFlightActionContext?.(host.lifecycleGeneration);
      if (typeof onFlightSpawn === 'function') {
        host.bus.on('entity:spawned', (payload) => onFlightSpawn(state, payload?.entity ?? state.entities.get(payload?.id)));
      }
      host.liveStep = createLiveFlightStep({
        extendedTiming: msg.extendedFlightTiming === true,
        step: (dt, boundary) => runtime.step(dt, boundary),
        currentTick: () => state.tick,
        canStep: () => shouldSkipFullTickSystems(state) || physicsSystem.canStepAuthoritativeWorld(state),
        nativeCompleted: (tick) => physicsSystem.hasCompletedAuthoritativeStep(state, tick),
        onCommit: (tick) => inputSystem?.commitFlightActions?.(tick) ?? 0,
        onBoundary: () => saveSystem?.finishSaveStep?.(),
        beforePublish: () => {
          flushTurnJournalRebuild(activeTurn);
          return !host.journal?.needsRebuild();
        },
        pictureHeld: () => isDeferredGameNewRebuild(activeTurn) || pictureTableGrowing?.() === true,
        publish: (watermarks) => onFlightCommit(state, watermarks),
      });
    }
    // Wire-side input boundary: the worker captures the same fields the main
    // lane's inputCommandSnapshots ring captures when an observer requests them.
    // Live play needs only the newest input attribution and a capture count.
    const shipInputSnapshots = msg.shipInputSnapshots !== false;
    host.inputPublishes = [];
    const tickMeta = { lifecycleGeneration: 0 };
    host.tickBoundary = {
      publishInputCommand(input, actualTick, activityStamp) {
        host.lastInputSeq = Number.isSafeInteger(input?._activitySeq) ? input._activitySeq : 0;
        host.lastInputWallMs = Number.isFinite(activityStamp?.wallMs) ? activityStamp.wallMs : 0;
        // Record resolved intent once per executed tick. A zero-step wake or
        // a batch of pointer messages is not a simulation command.
        tickMeta.lifecycleGeneration = host.lifecycleGeneration;
        host.inputHistory.record(actualTick, input, tickMeta);
        if (shipInputSnapshots) {
          host.inputPublishes.push({
            actualTick, inputSeq: host.lastInputSeq, inputWallMs: host.lastInputWallMs,
            input: canonicalClone(input),
          });
        }
      },
    };
    const inputTape = host.referenceInputTape;
    if (inputTape) {
      const inputSystem = registry.get('input');
      const ingest = (descriptor) => inputSystem.ingestLaneDomEvent(descriptor);
      const resetControls = () => {
        inputSystem.releaseHeldControls('input-context-changed');
        // The lane's last projected cursor persists across held-control releases.
        ingest({ type: 'cursorProjection', x: 0, z: 0 });
      };
      host.tickBoundary.beforeInputSample = () => {
        inputTape.apply(state, host.lifecycleGeneration, ingest, captureReferenceTapeComparison, resetControls);
      };
      bus.on('entity:spawned', () => inputTape.count('births'));
      bus.on('entity:destroyed', () => inputTape.count('retirements'));
      bus.on('combat:fire', () => inputTape.count('fires'));
      bus.on('projectile:hit', () => inputTape.count('projectileHits'));
      bus.on('combat:collisionConsequence', () => inputTape.count('collisionConsequences'));
    }

    installRpcHandlers(host.state, host.sim, registry);
    installBridgeCapture(host.bus, msg.bridgeAll === true, msg.incarnation);

    const initRebuild = rebuildJournalIfNeeded();
    if (initRebuild && !initRebuild.failed && initRebuild.end > initRebuild.start) {
      initRebuild.pack = packJournalRange(journal, initRebuild.start, initRebuild.end, host.scratch);
      initRebuild.spawnInfos = [];
      for (const entityId of initRebuild.pack.spawnEntityIds) {
        const info = entityInfoBlock(host.state, entityId, host);
        if (info) initRebuild.spawnInfos.push(info);
      }
    }
    host.committedJournalSequence = journal.getWriteSequence();
    journal.markTransferredThrough(host.committedJournalSequence);
    const initAux = diffAuxTables(host.state);
    const initDomains = diffDomains(host.state);
    if (!host.tableVitals) collectEntityVitals(host.state, host.vitalShadow, host.vitalSeen, true);
    host.ready = true;
    return {
      nativeReceipt,
      lifecycleGeneration: host.lifecycleGeneration,
      journalSequence: host.committedJournalSequence,
      initRebuild,
      weaponVfxProjectiles: host.liveStep ? undefined : collectWeaponVfxProjectiles(host.state),
      auxUpserts: initAux.upserts,
      auxRemovals: initAux.removals,
      collectProbe: null,
      domainUpdates: initDomains.updates,
      timeEffectsSnapshot: host.timeEffectsAuthority ? readLocalTimeEffectsSnapshot(state) : undefined,
      domainShipBytes: initDomains.shipBytes,
      domainDiffMs: initDomains.diffMs,
      domainAbsentKeys: DOMAIN_MIRROR_KEYS.filter((key) => resolveDomainValue(host.state, key) === undefined),
      scenarioContractSha256: contract.sha256,
      profile: 'production',
    };
  }

  async function openSimulationTurn(msg, localClock = false) {
    if (host.authorityFault) throw host.authorityFault;
    const { state, sim, journal } = host;
    const workStart = nowNs();
    const arrivalNs = nowNs();
    const steps = Number.isSafeInteger(msg.steps) ? Math.max(0, msg.steps) : 1;
    const turn = {
      msg, state, journal, workStart, arrivalNs, steps, drainNs: 0, stepsStartNs: 0,
      drain: null, journalStart: host.committedJournalSequence, fullRebuild: null,
      workBudgetNs: null, stepsExecuted: 0, bootProcessed: false,
    };
    const previousTurn = activeTurn;
    activeTurn = turn;
    try {
      host.liveStep?.publishLatest();
      if (msg.commands?.length) host.liveStep?.invalidatePublication();
      host.registry.get('save')?.beginSaveStep?.();

      // Drain in wire order even at zero steps so pause, load and save commands still take effect.
      if (Number.isSafeInteger(msg.generation) && msg.generation >= 0) {
        host.lifecycleGeneration = msg.generation;
        setTimeEffectsGeneration(state, msg.generation);
      }
      applyPresentationTimeEffects(msg.timeEffectsSnapshot, host.lifecycleGeneration);
      const drain = drainSimCommandEnvelopes(msg.commands || [], {
        state,
        // Internal local-clock marker (never a wire field): the worker-local
        // tick path suppresses only the discarded camera/timeEffects receipts.
        localClock: localClock === true,
        helpers: sim.helpers,
        bus: host.bus,
        sim,
        registry: host.registry,
        rpcHandlers: host.rpcHandlers,
        admissionGeneration: msg.admissionGeneration,
        promote: { farActor: promoteFarActor, asteroidRock: promoteAsteroidFieldRock },
        // Stage-8 realms: only the production lane sends these; the same hooks
        // keep both lanes' drain call-site identical.
        ingestDomEvent: (d) => {
          const inp = host.registry && host.registry.get && host.registry.get('input');
          if (continueGate.held && d?.type !== 'blur') return false;
          if (host.referenceInputTape?.suppressLiveEvent(state, host.lifecycleGeneration, d?.type)
              && !shouldSkipFullTickSystems(state)) return false;
          if (typeof inp?.ingestLaneDomEvent !== 'function') return false;
          inp.ingestLaneDomEvent(d);
          return true;
        },
        suppressInputWrite: host.referenceInputTape
          ? (path) => host.referenceInputTape.suppressLiveInputWrite(state, host.lifecycleGeneration, path)
          : undefined,
        applyUiFold: (p) => {
          if (!p || typeof p !== 'object') return;
          host.modalActive = p.modalActive === true;
          host.screenStackLen = Number.isSafeInteger(p.screenStackLen) ? Math.max(0, p.screenStackLen) : 0;
          setLaneModalActive(host.modalActive);
          // The live renderer owns the arrival hold and its release. Apply the
          // ordered edge before stepping so the existing freeze runs keepalives.
          if (state.render && typeof p.sectorShellAdmission === 'boolean') {
            // The lane's render replica has no renderer: it carries a bare `loadSession` stand-in
            // with just the `holds` group the sim reads (the render thread's real session has more).
            if (!state.render.loadSession) {
              Object.defineProperty(state.render, 'loadSession', {
                value: { holds: {} }, writable: true, configurable: true, enumerable: false,
              });
            }
            // An arrival hold belongs to a flight arrival. A restore or menu owns its own holds,
            // so a page edge from before the swap must not freeze the restored flight.
            state.render.loadSession.holds.sectorShellAdmission = p.sectorShellAdmission === true && state.mode === 'flight';
          }
          // The sim reads ui.screenStack's DEPTH for neutralization; contents are
          // presentation-owned and never cross the lane.
          if (state.ui && Array.isArray(state.ui.screenStack)) {
            state.ui.screenStack.length = host.screenStackLen;
            for (let i = 0; i < host.screenStackLen; i++) {
              if (state.ui.screenStack[i] === undefined) state.ui.screenStack[i] = true;
            }
          }
        },
        setViewport: (w, h) => applyLaneViewport(w, h),
        keepalive: (wallDt) => {
          // Mirror createRegistry.keepalive's frozen-window body against the
          // worker's systems: input/save tick at dt 0, the yard runs on wall
          // clock (the whole point of shipping wallDt across the lane).
          const reg = host.registry;
          if (!reg || !Number.isFinite(wallDt)) return;
          const inputSys = reg.get && reg.get('input');
          if (inputSys && typeof inputSys.update === 'function') inputSys.update(0, state);
          const saveSys = reg.get && reg.get('save');
          if (saveSys && typeof saveSys.update === 'function') saveSys.update(0, state);
          const yard = reg.get && reg.get('stationServices');
          if (yard && typeof yard.update === 'function' && wallDt > 0) yard.update(wallDt, state);
        },
        emitBusEvent: (type, payload) => {
          if (!host.bus || typeof host.bus.emit !== 'function' || typeof type !== 'string') return;
          if (type === 'game:load' && !beginWorkerRestore(payload, msg.admissionGeneration)) return;
          restoreEventReferences(payload, state.entities);
          host.lastBusEmit = type;
          host.suppressedEmitTypes.set(type, (host.suppressedEmitTypes.get(type) | 0) + 1);
          try { host.bus.emit(type, payload); } finally { host.suppressedEmitTypes.set(type, host.suppressedEmitTypes.get(type) - 1); }
          if ((type === 'game:exitToMenu' || type === 'game:startFailed') && deferredNewGamePrelude !== null) {
            // A cancelled launch no longer waits for a boot rebuild that will not arrive.
            deferredNewGamePrelude = null;
            flushTurnJournalRebuild(activeTurn, { force: true });
          }
        },
        // Stage-9 remediation: consumes the staged new-game receipt at the
        // first post-boot 'flight' transition and emits game:started once on the
        // worker bus — mirroring enterFlight()'s ordering (mode:changed →
        // game:started) with no forwarded main emit. The bridge ships the receipt
        // back so main-side subscribers fire exactly once; sim-side subscribers
        // fire here exactly once. Called from the MODE command apply.
        emitPendingGameStarted: (mode) => {
          if (mode === 'menu') { continueGate.abort(); host.pendingGameStarted = null; }
          if (mode !== 'flight' || !host.pendingGameStarted || !host.bus) return false;
          const payload = host.pendingGameStarted;
          if (onRestorePicture && Number.isSafeInteger(msg.admissionGeneration)) {
            Object.assign(payload, nativeReceipt, { launchGeneration: msg.admissionGeneration });
          }
          host.pendingGameStarted = null;
          // The main realm releases its own veil separately. Retire only the sim boot lease;
          // any mirrored loading/pause hold continues to own the first-picture boundary.
          createTimeEffects(state).clear('runtime:loading');
          host.gameStartedEmits += 1;
          try { host.bus.emit('game:started', payload); } catch (_) {}
          return true;
        },
      });
      // Async rpc ops (physicsPrep, newGame) resolve inside this directive window —
      // still before the tick steps, preserving drain-before-step ordering.
      // Each settled rpc clears only its own declared wait (see the publisher).
      if (onOperationSlice) for (let i = 0; i < drain.rpcAcks.length; i++) {
        onOperationSlice({ rpcId: drain.rpcAcks[i]?.id });
      }
      for (const pending of drain.pendingRpcs) {
        const native = pending.op === 'physicsPrep' || pending.op === 'newGameBoot' || pending.op === 'saveLoad';
        try {
          const result = await pending.promise;
          drain.rpcAcks.push({ id: pending.id, ok: true, result });
          host.lastRpcAck = { op: pending.op, ok: true };
        } catch (e) {
          drain.rpcAcks.push({
            id: pending.id, ok: false, reason: String((e && e.message) || e), op: pending.op,
            ...(typeof e?.code === 'string' ? { code: e.code } : {}),
            ...(typeof e?.stage === 'string' ? { stage: e.stage } : {}),
          });
          host.lastRpcAck = { op: pending.op, ok: false, reason: String((e && e.message) || e) };
        }
        if (native) drain.rpcAcks.at(-1).nativeReceipt = nativeReceipt;
        // This rpc's own finally: clears only its entry in the publisher.
        onOperationSlice?.({ rpcId: pending.id });
      }
      host.lastInputSeq = drain.inputSeq || 0;
      host.lastInputWallMs = drain.inputWallMs || 0;
      host.commandDropped += drain.dropped;
      reconcileLaneComponentSelection(state);
      // Phase split for the lane's freeze forensics: workMs alone cannot tell a
      // contact-storm step batch from a command drain or a vitals/pack tail.
      const drainNs = nowNs() - workStart;
      const stepsStartNs = nowNs();

      // Present-side ack: main consumed up to ackJournalEnd → free the ring slots.
      if (Number.isSafeInteger(msg.ackJournalEnd) && msg.ackJournalEnd > 0) {
        journal.discardThrough(msg.ackJournalEnd);
      }

      host.inputPublishes.length = 0;
      // Work budget: the local-clock catch-up path (workBudgetMs set by the
      // worker pump) may stop early once the reply has consumed its share of the
      // frame. The clock can keep any remaining steps as debt for a later task
      // instead of compounding one heavy step into a multi-hundred-ms reply.
      // Explicit-step directives carry no budget and always run exactly.
      const workBudgetNs = Number.isFinite(msg.workBudgetMs) && msg.workBudgetMs > 0
        ? msg.workBudgetMs * 1e6
        : null;
      turn.drainNs = drainNs;
      turn.stepsStartNs = stepsStartNs;
      turn.drain = drain;
      turn.workBudgetNs = workBudgetNs;
      turn.bootProcessed = turnRequestsNewGameBoot(msg);
      if (unattachedJournalRebuild) {
        turn.fullRebuild = unattachedJournalRebuild;
        turn.journalStart = unattachedJournalRebuild.start;
        unattachedJournalRebuild = null;
      }
      finishOpenTurnRebuild(turn);
      return turn;
    } finally {
      activeTurn = previousTurn;
    }
  }

  async function advanceSimulationTurn(turn) {
    const previousTurn = activeTurn;
    activeTurn = turn;
    try {
      const { state, journal, steps, workStart, workBudgetNs } = turn;
      let stepsExecuted = 0;
      const saveSystem = host.registry.get('save');
      // Paused and command-only turns still commit purchases and quit requests.
      if (!steps || continueGate.held) saveSystem?.finishSaveStep?.();
      // Steps that share a service turn still run the same authored schedule.
      state.simCatchupIndex = 0;
      for (let s = 0; s < steps && !continueGate.held; s++) {
        if (s > 0) {
          saveSystem?.beginSaveStep?.();
          reconcileLaneComponentSelection(state);
        }
        let stepPhase = null;
        const eventBoundary = host.pendingEvents.length;
        try {
          noteLaneWindow(); // a new run or a load brings a fresh record
          if (host.liveStep) stepPhase = host.liveStep.advance(SIM_DT, host.tickBoundary);
          else {
            stepPhase = host.runtime.step(SIM_DT, host.tickBoundary);
            if (stepPhase === 'gameplay') host.registry.get('input')?.commitFlightActions?.(state.tick);
            saveSystem?.finishSaveStep?.();
          }
        } catch (error) {
          // Quarantine pending save jobs and events from the failed tick.
          host.pendingEvents.length = eventBoundary;
          // The truncation above can remove ambient records admitted during
          // the failed step from the FIFO; release those reservoir entries
          // too, or they would keep claiming window seats (and stay
          // replaceable) after rollback. The length-truncation protocol
          // itself is unchanged; surviving membership is decided against one
          // Set built for this rollback (same verdicts, same entry order).
          const impactQos = host.ambientImpactQos;
          if (impactQos && impactQos.entries.length) {
            const deliveredEvents = new Set(host.pendingEvents);
            impactQos.entries = impactQos.entries.filter(
              (entry) => deliveredEvents.has(entry.event));
          }
          host.authorityFault = error instanceof Error ? error : new Error(String(error));
          host.registry.get('save')?.quarantineAuthority?.();
          const input = host.registry.get('input');
          input?.releaseHeldControls?.('authority-fault');
          input?.setFlightActionContext?.(host.lifecycleGeneration, 'authority-fault');
          throw host.authorityFault;
        }
        if (stepPhase === 'blockedPhysics') break;
        if (host.timeEffectsAuthority && stepPhase !== 'keepalive') effectiveFlightScale(state);
        if (stepPhase === 'gameplay') host.referenceInputTape?.commit(state, captureReferenceTapeComparison);
        stepsExecuted++;
        // A step event can request a rebuild; finish it before the table publishes this step.
        flushTurnJournalRebuild(turn);
        // Shared pose table (browser worker): publish this step's poses latest-wins, outside the
        // reply journal. Read-only of sim state; production lane only. Every executed step
        // reaches the callback with its phase, including a frozen keepalive step, so the
        // worker can consume that step's scheduled slot without publishing a picture for it.
        if (typeof onStep === 'function') {
          try { onStep(state, journal, stepPhase); } // the picture feed never breaks a step
          catch (error) { dedupError('sim/picture-feed', '[SpaceFace] picture feed failed', error); }
        }
        // Crash probe (--probe crash, init.crashAt): an unhandled step exception
        // must surface to the main lane as a rejected directive — the same
        // fail-closed shape a real worker throw produces.
        if (host.crashAt != null && state.tick === host.crashAt) {
          throw new Error(`worker step crash injected at tick ${state.tick} (probe)`);
        }
        if (workBudgetNs != null && s + 1 < steps
            && (nowNs() - workStart) >= workBudgetNs) break;
      }
      // Between batches nothing is a catch-up step (save capture, RPCs, the reply tail).
      state.simCatchupIndex = 0;
      turn.stepsExecuted = stepsExecuted;
    } finally {
      activeTurn = previousTurn;
    }
  }

  function projectSimulationTurn(turn, journalScratch = null) {
    const { msg, state, journal, workStart, arrivalNs, steps, drainNs, stepsStartNs,
      drain, stepsExecuted } = turn;
    const { scratch } = host;
    let journalStart = turn.journalStart;
    let completedTick = null;
    let journalEnd = journal.getWriteSequence();
    let fullRebuild = turn.fullRebuild;
    if (journal.needsRebuild()) {
      const rebuild = flushTurnJournalRebuild(turn);
      if (rebuild) {
        fullRebuild = rebuild;
      } else {
        // The rebuild is still held (deferred prelude or failed rebuild). Requesting it
        // cleared retained records, so this turn cannot ship a non-empty range.
        fullRebuild = null;
        turn.fullRebuild = null;
        journalStart = journal.getWriteSequence();
        journalEnd = journalStart;
      }
    }
    if (fullRebuild) {
      // Production parity: a mid-tick rebuild replaces the tick range with the rebuild's
      // spawn set; records appended after an early flush stay in the same turn range.
      journalStart = fullRebuild.start;
      journalEnd = journal.getWriteSequence();
    }
    if (stepsExecuted > 0) {
      completedTick = makeCompletedTick(journalStart, journalEnd);
    }
    const workNs = nowNs() - workStart;
    const stepsNs = nowNs() - stepsStartNs;
    host.totalWorkNs += workNs;
    host.tickCount += stepsExecuted;

    const packStart = nowNs();
    let pack;
    try {
      pack = packJournalRange(journal, journalStart, journalEnd, scratch, journalScratch,
        state.playerId, state.entities, host.lifecycleGeneration);
    } catch (error) {
      const diag = journal.getDiagnostics ? journal.getDiagnostics() : {};
      throw new Error(`journal pack failed for (${journalStart}, ${journalEnd}] tick=${msg.tick}: ${error.message} ` +
        `| oldest=${diag.oldestSequence} pending=${diag.pending} writeSeq=${diag.writeSequence} ` +
        `rebuilds=${diag.rebuildCount} lastRebuild=(${diag.lastRebuildStart},${diag.lastRebuildEnd}] ` +
        `discards=${diag.discardCount} committed=${host.committedJournalSequence}`);
    }
    // The next directive can arrive before presentation ACKs this pack. Freeze
    // its retained records now so later poses append beyond the transfer cursor.
    journal.markTransferredThrough(journalEnd);
    host.committedJournalSequence = journalEnd;
    // Named reply rows (profile gate only): the reply tail split into what it is made of.
    const replyProfiler = host.systemProfileRequested ? getSimStepProfiler() : null;
    let replyMark = replyProfiler ? nowNs() : 0;
    const replyRow = (id) => {
      if (!replyProfiler) return;
      const at = nowNs();
      replyProfiler.recordOutsideTick(id, Number(at - replyMark));
      replyMark = at;
    };
    const spawnInfos = [];
    for (const entityId of pack.spawnEntityIds) {
      const info = entityInfoBlock(state, entityId, host);
      if (info) spawnInfos.push(info);
    }
    replyRow('lane.reply.spawnInfo');
    const packNs = nowNs() - packStart;
    host.totalPackNs += packNs;

    // E2 per-system profile summary: bounded, one per simulated second, only while the
    // host asked for profiling. This is the worker realm's own export.
    let systemProfile;
    if (host.systemProfileRequested) {
      const profiler = getSimStepProfiler();
      host.systemProfileReplyCountdown = (host.systemProfileReplyCountdown | 0) - stepsExecuted;
      if (host.systemProfileReplyCountdown <= 0) {
        const snapshot = profiler.snapshot();
        systemProfile = {
          ...snapshot,
          systems: snapshot.systems.slice(0, 120),
        };
        host.systemProfileReplyCountdown = 60;
      }
    }

    replyMark = replyProfiler ? nowNs() : 0;
    const events = drainEvents();
    replyRow('lane.reply.events');
    // The domain cadence is independent of periodic vitals and explicit detail requests.
    const replyDetail = msg.replyDetail !== false;
    // Adventure can admit late world-owned dressing outside entity:spawned.
    // Keep its existing census cadence until that owner exposes its live rows.
    const vitalsMode = msg.vitalsMode === 'scheduled' && state.run?.ruleset !== SWARM_RULESET
      ? (replyDetail ? 'full' : 'none') : msg.vitalsMode ?? (replyDetail ? 'full' : 'none');
    let entityVitals = [];
    const vitalsIndex = host.ceresReceiptProjection?.beginIndex();
    if (host.tableVitals) {
      entityVitals = host.tableVitals.drain(state, vitalsIndex);
    } else if (vitalsMode === 'scheduled') {
      entityVitals = host.scheduledVitals.collect(vitalsIndex);
    } else if (vitalsMode === 'full') {
      entityVitals = collectEntityVitals(state, host.vitalShadow, host.vitalSeen, true, vitalsIndex);
      host.scheduledVitals.clearEvents();
    }
    // Native readiness and role clears travel on each reply, including light replies.
    host.ceresReceiptProjection?.append(entityVitals, host.lifecycleGeneration, !!host.tableVitals, vitalsIndex);
    replyRow('lane.reply.vitals');
    const aux = replyDetail || !host.tableVitals ? diffAuxTables(state) : EMPTY_AUX_READ;
    host.auxUpsertsTotal += aux.upserts.length;
    host.auxRemovalsTotal += aux.removals.length;
    replyRow('lane.reply.aux');
    const domains = replyDetail
      ? diffDomains(state)
      : EMPTY_DOMAIN_READ;
    replyRow('lane.reply.domains');
    const warmStubs = host.warmStubs.length ? host.warmStubs.splice(0) : null;
    const weaponVfxProjectiles = host.liveStep ? undefined : collectWeaponVfxProjectiles(state);
    const boundaryMs = Number(nowNs() - workStart) / 1e6;
    return {
      tick: msg.tick,
      lifecycleGeneration: host.lifecycleGeneration,
      arrivalNs,
      completedTick,
      auxUpserts: aux.upserts,
      auxRemovals: aux.removals,
      // collectProbe ships ONLY under its flag (item D-F3):
      // flag off = zero probe allocation on production ticks.
      collectProbe: (completedTick && msg.aux === true) ? collectProbeBlock(state) : null,
      domainUpdates: domains.updates,
      timeEffectsSnapshot: host.timeEffectsAuthority ? readLocalTimeEffectsSnapshot(state) : undefined,
      domainShipBytes: domains.shipBytes,
      domainMarketShipBytes: domains.marketShipBytes || 0,
      domainDiffMs: domains.diffMs,
      journalStart,
      journalEnd,
      journalFullRebuild: fullRebuild !== null,
      journalRebuildGeneration: fullRebuild ? fullRebuild.generation : 0,
      journalValid: !journal.needsRebuild(),
      pack,
      spawnInfos,
      admissionGeneration: spawnInfos.length ? msg.admissionGeneration : undefined,
      weaponVfxProjectiles,
      events,
      warmStubs,
      foldsApplied: drain.foldsApplied || 0,
      rpcAcks: drain.rpcAcks,
      settingsAcks: drain.settingsAcks,
      spawnAcks: drain.spawnAcks,
      commandAcks: drain.commandAcks,
      // Applied-envelope list ships only when the directive asks for it — the
      // commands probe's coverage evidence; zero per-tick wire cost otherwise.
      inputPublishes: host.inputPublishes.length ? host.inputPublishes.splice(0) : undefined,
      inputPublishCount: stepsExecuted,
      entityVitals,
      workMs: Number(workNs) / 1e6,
      drainMs: Number(drainNs) / 1e6,
      stepsMs: Number(stepsNs) / 1e6,
      tailMs: (Number(boundaryMs) * 1e6 - Number(drainNs) - Number(stepsNs) - Number(packNs)) / 1e6,
      packMs: Number(packNs) / 1e6,
      stepsRequested: steps,
      stepsExecuted,
      boundaryMs,
      sendNs: 0, // stamped just before postMessage/dispatch resolve
      stateTick: state.tick,
      simTime: state.simTime,
      systemProfile,
    };
  }

  async function handleTick(msg) {
    const turn = await openSimulationTurn(msg);
    await advanceSimulationTurn(turn);
    return projectSimulationTurn(turn);
  }

  async function handleFinalize() {
    const { state, journal } = host;
    const snapshot = snapshotSimState(state);
    const sha256 = hashSnapshot(snapshot);
    const journalDiag = journal && typeof journal.getDiagnostics === 'function'
      ? journal.getDiagnostics()
      : null;
    const mem = realmMemoryUsage();
    return {
      sha256,
      stateTick: state.tick,
      entityCount: state.entityList.length,
      journalDiag,
      journalRebuildCount: host.journalRebuildCount,
      rebuildReasons: host.rebuildReasons,
      suppressedSpawns: host.suppressedSpawns,
      identityOffenders: host.identityOffenders,
      droppedEventCount: host.droppedEventCount,
      droppedEventTypes: host.droppedEventTypes,
      unintentionalDrops: host.unintentionalDrops,
      unintentionalDropTypes: host.unintentionalDropTypes,
      dropSamples: host.dropSamples,
      emittedEventCounts: host.emittedEventCounts,
      unbridgeable: host.unbridgeable,
      commandDropped: host.commandDropped,
      inputTape: host.inputHistory ? host.inputHistory.toTape() : null,
      tickCount: host.tickCount,
      auxRowsShipped: host.auxShipped.size,
      auxUpsertsTotal: host.auxUpsertsTotal,
      auxRemovalsTotal: host.auxRemovalsTotal,
      auxJournalArmed: host.auxJournalArmed,
      auxJournalDirtyAdds: host.auxJournalDirtyAdds,
      auxJournalSkippedRows: host.auxJournalSkippedRows,
      warmStubCount: host.warmStubs ? host.warmStubCount : 0,
      domainLeafPaths: host.domainDiffer ? [...host.domainDiffer.paths.values()].filter((n) => n.leaf).length : 0,
      domainUpdatesTotal: host.domainUpdatesTotal,
      domainShipBytesTotal: host.domainShipBytesTotal,
      domainSignedBytesTotal: host.domainSignedBytesTotal,
      domainShipBytesMax: host.domainShipBytesMax,
      domainOversize: host.domainOversize,
      domainShipPerPath: [...host.domainShipPerPath.entries()]
        .sort((a, b) => b[1].bytes - a[1].bytes).slice(0, 40)
        .map(([path, s]) => ({ path, ships: s.ships, bytes: s.bytes })),
      avgDomainDiffMs: host.tickCount > 0 ? Number(host.domainDiffNsTotal) / 1e6 / host.tickCount : 0,
      maxDomainDiffMs: host.domainDiffMsMax,
      avgWorkMs: host.tickCount > 0 ? Number(host.totalWorkNs) / 1e6 / host.tickCount : 0,
      avgPackMs: host.tickCount > 0 ? Number(host.totalPackNs) / 1e6 / host.tickCount : 0,
      workerRssBytes: mem.rss,
      workerHeapUsedBytes: mem.heapUsed,
    };
  }

  function handleShutdown() {
    if (closed) return;
    closed = true;
    host.ready = false;
    try {
      host.detachBridge?.();
      host.detachBridge = null;
      continueGate.abort();
      host.scheduledVitals?.dispose();
      host.scheduledVitals = null;
      host.ceresReceiptProjection?.dispose();
      host.ceresReceiptProjection = null;
      host.missionBoardMirrorUnsubscribe?.();
      host.missionBoardMirrorUnsubscribe = null;
      host.runShopMirrorUnsubscribe?.();
      host.runShopMirrorUnsubscribe = null;
      host.playerTruthImpulseObserver.dispose();
      // Quit drains the active run before its channel is released. Teardown never writes.
      host.playerPort?.close();
      host.saveClient?.close();
    } finally {
      // One closer failing must not leave the lane's world claimed: every later launch would refuse it.
      try {
        if (host.runtime && typeof host.runtime.dispose === 'function') host.runtime.dispose();
      } finally {
        // Only the host that took the lane's world may drop it, after its run has let go of the columns.
        releaseLaneBattle(battle);
        battle = null;
      }
    }
  }

  function applyPresentationTimeEffects(snapshot, generation) {
    if (!host.state || !snapshot) return false;
    host.timeEffectsAuthority = true;
    createTimeEffects(host.state);
    setTimeEffectsGeneration(host.state, generation);
    return applyRemoteTimeEffectsSnapshot(host.state, 'presentation', snapshot);
  }

  // Dispatch table — the adapters (worker_threads or in-process) call this;
  // reply objects are IDENTICAL in both lanes.
  return {
    host,
    async init(msg) {
      if (nativeReceipt || closed) throw new Error('Simulation host already initialized or retired');
      nativeReceipt = Object.freeze({ attemptId: msg.attemptId ?? msg.seq, incarnation: msg.incarnation });
      try { return await handleInit(msg); }
      catch (error) {
        handleShutdown();
        throw error;
      }
    },
    async tick(msg) { return handleTick(msg); },
    openSimulationTurn,
    advanceSimulationTurn,
    projectSimulationTurn,
    async finalize() { return handleFinalize(); },
    shutdown() { handleShutdown(); },
    failSaveWriter() { host.saveClient.failSaveWriter(); },
    attachSaveWriter(port) { host.saveClient.attachSaveWriter(port); },
    hasPendingDurable() { return host.pendingEvents.length > 0; },
    flightStepDiagnostics(window) { return host.liveStep?.diagnostics(window) ?? null; },
    releaseFlightControls(reason, context) {
      const inputSystem = host.registry?.get('input');
      inputSystem?.releaseHeldControls?.(reason);
      if (Number.isSafeInteger(context)) {
        inputSystem?.setFlightActionContext?.(context, reason);
        host.domainDiffer?.invalidateSubtree('input', { republish: true });
      }
    },
    peekFlightActionReceipts() { return host.registry?.get('input')?.peekFlightActionReceipts?.() ?? null; },
    acknowledgeFlightActions(sequence) { host.registry?.get('input')?.acknowledgeFlightActions?.(sequence); },
    continueAdmissionHeld() { return continueGate.held; },
    inspectContinueAdmission(receipt, admission) {
      return continueGate.disposition(receipt, host.state, admission);
    },
    resolveContinueAdmission(receipt, admission, allowOpen = true) {
      const state = host.state;
      const status = allowOpen ? continueGate.disposition(receipt, state, admission) : 'inactive-control';
      if (status === 'accepted') continueGate.open(receipt, state, admission);
      return { status, mode: state.mode, tick: state.tick, playerId: state.playerId,
        playerGeneration: state.entities.get(state.playerId)?.occupantGeneration ?? null,
        sectorId: state.world?.currentSectorId ?? null, enterSerial: state.world?.enterSerial ?? null,
        pauseSources: Object.entries(createTimeEffects(state).describeRequests())
          .filter(([, request]) => request.scale === 0).slice(0, 8).map(([source]) => source) };
    },
    applyPresentationTimeEffects,
    /** E2: the realm's per-system step profile (also rides the tick reply while enabled). */
    systemProfile() { return getSimStepProfiler().snapshot(); },
    setSystemProfileEnabled(on) { return getSimStepProfiler().setEnabled(on); },
    effectiveTimeScale() {
      // Time effects maintain this minimum on every request, release and
      // snapshot. A wake or pause query must never rescan the encounter.
      return host.timeEffectsAuthority && host.state ? host.state.timeScale : null;
    },
  };
}
