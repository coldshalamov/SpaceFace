import { finite, clamp, positive } from '../core/math.js';
import { isSwarmSpecialistRun, swarmSpecialistKind } from '../data/swarmSpecialists.js';
import { SensorRows, sensorRow } from '../ai/core/worldView.js';
import { isPdScreenActor } from '../ai/pdScreen.js';
import { swarmWardCandidateId } from '../ai/swarmSpecialistRuntime.js';
import { currentSolidDressingRows, physicalObstacleRadius } from '../core/physicalObstacleQuery.js';
import { entityIndexLane, entityIndexMarked } from '../core/entityIndexRead.js';
import { queryLane } from '../core/entityQuery.js';
import { PHYSICS_MATERIALS } from '../data/physicsMaterials.js';
import { mothlightGunCadence } from '../data/mothlight.js';
import { swarmCharacterFor } from '../data/swarmCharacter.js';
import {
  AI_CONTRACT_VERSION,
  ContactKind,
  DirectorPhase,
  NORMALIZED_SENSOR_FRAME_FLAG,
  NORMALIZED_THRUSTER_REQUEST_FLAG,
  contactOrder,
  hashUnit,
  normalizeSensorFrame,
  stableId,
  wrapAngle,
} from '../ai/contracts.js';
import { activityAllowsOffense, authoritativeAssignmentTargetId, effectiveActivityForAI, normalizeRoe, rosterRevisionFor } from '../ai/doctrine.js';
import { towedLureContactFor } from '../ai/towedLure.js';
import { CombatDoctrineId, normalizeCombatDoctrineId } from '../data/aiPhaseTable.js';
import { SensorReads } from '../ai/combatDoctrine.js';
import { mountFollowsAimAngle } from '../ai/fireDiscipline.js';
import { normalizeFactionBehaviorProfile, sameFactionBehaviorProfile, sameStringList } from '../ai/factionBehavior.js';
import { copySensorContactFields, POOLED_SENSOR_CONTACT } from '../ai/perception.js';
import { authorizeAIEngagement, isHostileForAI, isOffensiveActionDef, playerGripsFighter, projectedHostility, unopposedTeam } from '../ai/engagementAuthority.js';
import { isDynamicPhysicsBodyEntity, writePhysicsControl, writeOwnedPhysicsControl, cancelOwnedPhysicsControl, ensurePhysicsBodySpec } from '../core/physicsAuthority.js';
import { composeEntityDriveAuthority, driveAuthorityUnavailable } from '../core/flight/driveAuthority.js';
import { capitalBossOrder } from '../ai/capitalBossOrders.js';
import { clearAITrigger, recheckStagedAIFiringIntent } from './aiFireIntent.js';
import { resolvePilotHelm } from '../ai/core/helm.js';
import { createFlightProfileReader } from '../core/flightDynamics.js';
import { resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { gatherStepNonProjectiles, gatherStepRadius, orderStepBodies, queryStepRadius, stepSpatialCellSize } from '../core/spatialQuery.js';
import { projectileStoreFor } from '../core/projectileFlight.js';
import { steerManeuverRequest } from '../ai/steeringMotor.js';
import { cloakHidesEntityFrom, cloakRuntimeFor, cloakTimeS } from './cloak.js';
import { modelTruthPlanarRadius } from '../data/modelTruth.js';
import { tableSimAuthorityWuFromState } from '../render/tabletopPolicy.js';
import {
  CERES_ACTIVITY_POCKETS,
  CERES_ACTIVITY_SECTOR_ID,
} from '../data/sectorActivityPockets.js';
import { RECORD_KIND, stableRecordId } from '../world/worldRecords.js';
import { ATTACHMENT_DEFS } from '../data/combatDefs.js';
import { combatReceiptWindow } from '../combat/traceReceipts.js';
import { automaticMasslineBreakAllowed } from '../combat/attachments.js';
import { isRecovering, readRuntimeTumbleStatus } from '../combat/tumbleStatus.js';
import { playerFixFor } from '../ai/playerAwareness.js';
import { turretPhaseEdges as turretPhaseEdgesFor, turretLossCount } from '../combat/turretSubsystems.js';
import {
  entityNeedsAiThink,
  getActivityOwnerEntities,
  getActivityTransitionEntities,
  getActivityInitialInactiveEntities,
} from '../world/activityRuntime.js';

const DEFAULT_SENSOR_RANGE = 1600;
// SIM-WASTE-1: a hazard contact outside the ship's avoidance horizon cannot affect a maneuver
// this tick — the bogey sweep looks at most `speed * 1.25` ahead, and a thrown body can only
// close inside its 1.1 s reflex window. Hazards inside this horizon (plus the hull's own radius)
// stay ordinary contacts, so cover, thrown-body dodges and walls still read; ships, shots,
// objectives and tether lines keep the full sensor range.
const HAZARD_HORIZON_SECONDS = 1.5;
const HAZARD_NEAR_WU = 360;
const DEFAULT_FORMATION_SPACING = 72;
const DEFAULT_FORMATION_BOUND = 170;
const RECENT_EVENT_TICKS = 90;
export const ENCOUNTER_COMMAND_RING_CAPACITY = 128;
const ENCOUNTER_COMMAND_TYPES = new Set(['phase', 'request_reinforcement', 'order_retreat', 'narrative_beat']);
const DIRECTOR_PHASES = new Set(Object.values(DirectorPhase));
const NORMALIZED_ROSTER_FLAG = '__spacefaceNormalizedAIRoster';
const EMPTY_ATTACHMENTS = Object.freeze([]);
const _cloakShipScratch = [];
const _fireClearShipScratch = [];
const _sameLiveOccupant = (state, e) => { const cur = state?.entities?.get?.(e?.id); return !cur || cur === e; };
const EMPTY_CAPABILITIES = Object.freeze([]);
// A fading contact used to be inserted in body order inside the whole wing's
// footprint on crowded maps, but inside the individual footprint on small maps.
// Keep that ordering at the cloak seam without changing how live ships query.
const WING_FADE_MIN_COLLIDABLES = 96;
// INF-029: reported-track grade for a dispatched offender with a dispatch snapshot. Credible
// (above the doctrine 0.55 engagement floor) but never certain: the sighting is old.
const REPORTED_TRACK_CONFIDENCE = 0.6;
const PILOT_FIX_SCRATCH = {};
// Both physics writers copy these fields into the hull's own command slot
// synchronously. Never expose this intermediate record to the AI or a lease.
const maneuverProfile = createFlightProfileReader();
const MANEUVER_CONTROL = {
  source: 'sg06-ai-maneuver', mode: null, maxSpeed: 0, authority: {},
  force: { x: 0, y: 0, z: 0 }, torque: { x: 0, y: 0, z: 0 },
};
const LAW_JOB_RESPONSE_HOLDER = 'lawSecurity';
const CERES_LAW_JOB_SLOTS_BY_ID = new Map(CERES_ACTIVITY_POCKETS.flatMap((pocket) => (
  pocket.actorSlots
    .filter((slot) => slot.lawful === true && slot.jobKind === 'patrol')
    .map((slot) => [slot.id, slot])
)));
const OWNED_TETHER_TAGS = tetherVariants(['cuttable_by_self', 'massline', 'owned_by_self', 'severable']);
const HOSTILE_TETHER_TAGS = tetherVariants(['hostile', 'massline', 'overloadable']);
const LOCKED_TETHER_TAGS = tetherVariants(['hostile', 'massline']);

function tetherVariants(tags) {
  return { taut: Object.freeze(tags), slack: Object.freeze([...tags, 'slack']) };
}
const ATTACHMENT_DEF_BY_ID = new Map(ATTACHMENT_DEFS.map((row) => [row.id, row]));
const SOLID_TAGS = Object.freeze(['solid']);
const COLD_DRESSING_TAGS = Object.freeze(['cold_dressing', 'solid']);
const EMPTY_SUBSYSTEM_FRACTIONS = Object.freeze({});
const CAPABILITY_DEPENDENCIES = Object.freeze({
  drive: Object.freeze(['drive']),
  weapon: Object.freeze(['weapon']),
  sensor: Object.freeze(['sensor']),
  tether: Object.freeze(['tether']),
  power: Object.freeze(['power']),
  ranged: Object.freeze(['weapon', 'sensor']),
  disable: Object.freeze(['weapon', 'sensor']),
  screen: Object.freeze(['drive']),
  steal: Object.freeze(['drive']),
  tug: Object.freeze(['tether']),
  counter_tether_cut: Object.freeze(['sensor']),
  counter_tether_overload: Object.freeze(['drive']),
});

export const aiPorts = {
  name: 'aiPorts',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || (ctx.helpers = {});
    this._pendingManeuvers = new Map();
    // Every hull has one slot at the physics boundary. A row reuses its entry
    // across steps, superseding any order queued before the lease changed.
    this._queueCoreControl = (entity, request, row, submittingCast) => {
      // submitControls checked the live pilot just before staging. A distinct
      // port authority still gets its own vote. Every write is rechecked below.
      if (!submittingCast || submittingCast !== this._cast()) {
        const helm = this._resolveRequestHelm(entity, this.state, 'pack');
        if (!helm.ok) {
          this._rejectManeuver(helm.reason);
          return;
        }
      }
      this._stageManeuver(entity, request, row, 'pack');
    };
    this._capabilityCache = new WeakMap();
    this._subsystemFractionCacheTick = -1;
    this._subsystemFractionPass = 0;
    this._subsystemFractionCache = new WeakMap();
    this._contactRows = new WeakMap();
    this._attachmentCacheTick = -1;
    this._attachmentIndexCache = { all: [], byEntity: new Set() };
    this._recentEventCacheTick = -1;
    this._recentEventsByTarget = new Map();
    this._sensorCandidateScratch = [];
    this._singleSighting = { x: 0, z: 0, vx: undefined, vz: undefined };
    this._routeSensor = sensorRow();
    this._namedSensor = sensorRow();
    this._sensorRows = new SensorRows();
    this._liveSensorBatchRequests = this._sensorRows.requests;
    this._liveSensorBatchEntries = this._sensorRows.entries;
    this._rosterCandidateScratch = [];
    this._rosterSquadsScratch = new Map();
    this._liveRosterScratch = null;
    this._liveRosterSnapshot = null;
    this._rosterPass = 0;
    ensureEncounterState(this.state);
    this._diag = {
      schemaVersion: AI_CONTRACT_VERSION,
      sensorsInstalled: true,
      rosterInstalled: true,
      maneuverInstalled: true,
      encounterInstalled: true,
      acceptedManeuvers: 0,
      flushedManeuvers: 0,
      droppedManeuvers: 0,
      lastDropReason: null,
      acceptedEncounterCommands: 0,
      rejectedEncounterCommands: 0,
      lastEncounterDropReason: null,
      sensorFrames: 0,
      sensorBatches: 0,
      contactBaseHit: 0,
      contactBaseBuild: 0,
      contactBaseMiss: 0,
      hazardContactsSkipped: 0,
    };

    this.helpers.aiSensors = Object.freeze({
      frameFor: (entityId, tick) => this._sensorFrameFor(entityId, tick),
      liveFrameFor: (entityId, tick) => this._sensorFrameFor(entityId, tick, this._routeSensor),
      liveNamedFrameFor: (entityId, tick) => this._sensorFrameFor(entityId, tick, this._namedSensor),
      liveFramesFor: (entityIds, tick, options) => this._sensorFramesFor(entityIds, tick, options),
      pilotReport: (row, witness) => pilotReport(this.state, row, witness),
      disabledNonlethalTargetFor: (entityId) => {
        const entity = getEntity(this.state, entityId);
        const ai = entity && ((entity.data && entity.data.ai) || entity.ai);
        return disabledNonlethalTargetFor(this.state, entity, ai);
      },
    });
    this.helpers.aiRoster = Object.freeze({
      listSquads: (tick) => this._listSquads(tick),
      liveListSquads: (tick) => this._listSquads(tick, { freezeResults: false }),
    });
    this._maneuverActivityOwners = new WeakMap();
    this._maneuverActivityRecords = new WeakMap();
    this.helpers.aiManeuver = Object.freeze({
      request: (request, producer) => this._requestManeuver(request, producer, true),
      claimActivity: (entity, activity, options) => this._claimManeuverActivity(entity, activity, options),
      captureActivity: (entity) => this._captureManeuverActivity(entity),
      cancelActivity: (lease) => this._cancelManeuverActivity(lease),
      // LEAN-SIM A2: the tactical owner's post-steer shaper (see _steeredManeuver).
      setSteeringShaper: (shaper) => { this._steeringShaper = typeof shaper === 'function' ? shaper : null; },
    });
    this.helpers.aiEncounter = Object.freeze({
      issue: (command) => this._issueEncounterCommand(command),
    });
    this.helpers.reauthorizeAICombatAction = (request, actor, def) =>
      reauthorizeQueuedAICombatAction(this.state, request, actor, def);
    this.helpers.inspectAIPorts = () => this.inspect();
  },

  update(dt, state) {
    clearIneligibleAIFiringIntents(state, this.helpers);
    // Each pilot flies its last plan from this tick's pose.
    // A missing request now means the hull relinquished control.
    const core = this.helpers.aiCore;
    if (core && usesSg02DynamicAuthority(state) && sg02Ready(state)) {
      core.submitControls(state, this._queueCoreControl);
    }
    const pending = this._pendingManeuvers;
    if (!pending?.size) return;
    if (!usesSg02DynamicAuthority(state) || !sg02Ready(state)) {
      this._dropPending(usesSg02DynamicAuthority(state) ? 'physics_owner_unavailable' : 'physics_backend_unavailable');
      return;
    }

    // Pack rows already arrive in id order. Only interleaved producers
    // can need a sort. Iterate the live map so a cancelled or replaced
    // lease takes effect even between two physical writes.
    if (this._sortPending) {
      const order = Array.from(pending.values()).sort(compareManeuvers);
      pending.clear();
      for (const entry of order) pending.set(entry.key, entry);
    }
    const cast = this._cast();
    // A live iterator also sees reissued commands. Bound this turn by the
    // submitted controls and never carry a stale drive into the next tick.
    let remaining = pending.size;
    for (const entry of pending.values()) {
      if (remaining-- === 0) {
        pending.clear();
        break;
      }
      pending.delete(entry.key);
      const entity = getEntity(state, entry.request.entityId);
      if (!isLiveCraft(entity) || entity !== entry.entity || entity.occupantGeneration !== entry.generation) {
        this._diag.droppedManeuvers++;
        this._diag.lastDropReason = 'entity_unavailable';
        continue;
      }
      // Final live ownership guard at flush: a grip, lease or crew handoff can land between
      // the planning phase and this write. Physical impulses on the hull are untouched.
      if (entity.id !== state.playerId) {
        if (playerGripsFighter(state, entity) || (cast?.tick === state.tick && cast.gripped === entity)) {
          this._rejectManeuver('helm_transferred');
          continue;
        }
        if (this.helpers.npcJobs?.crewResponseOwnsFlight?.(entity)) {
          this._rejectManeuver('crew_response_owned');
          continue;
        }
        if (this.helpers.npcJobs?.ceresTenderOwnsFlight?.(entity)) {
          this._rejectManeuver('ceres_tender_owned');
          continue;
        }
        const helm = cast
          ? cast.resolveHelm(entity, state, entry.producer)
          : null;
        if (helm && !helm.ok) {
          this._rejectManeuver(helm.reason);
          continue;
        }
      }
      if (!this._writeActivityManeuver(entity, entry, dt, state)) {
        this._diag.droppedManeuvers++;
        this._diag.lastDropReason = 'activity_lease_released';
        continue;
      }
      this._diag.flushedManeuvers++;
    }
  },

  inspect() {
    return Object.freeze({
      ...this._diag,
      pendingManeuvers: this._pendingManeuvers ? this._pendingManeuvers.size : 0,
    });
  },


  // Activity owners opt in; ordinary tactical requests carry no additional lease metadata.
  _claimManeuverActivity(entity, activity, options = {}) {
    const ai = entity && entity.data && entity.data.ai;
    if (!entity || getEntity(this.state, entity.id) !== entity || !ai || ai.activity !== activity || !activity) return null;
    ensurePhysicsBodySpec(entity);
    const previous = this._maneuverActivityOwners.get(entity);
    if (previous) this._cancelManeuverActivity(previous);
    const lease = Object.freeze({});
    this._maneuverActivityRecords.set(lease, { entity, generation: entity.occupantGeneration,
      body: entity.physicsBody, ai, activity, receipt: null,
      onCapture: typeof options?.onCapture === 'function' ? options.onCapture : null });
    this._maneuverActivityOwners.set(entity, lease);
    return lease;
  },

  // Capture snapshots the outgoing lease before title/helm commit, then releases only
  // that owner's packets before capture subscribers can flush or serialize the hull.
  _captureManeuverActivity(entity) {
    const lease = entity && this._maneuverActivityOwners.get(entity);
    const record = this._currentManeuverActivity(lease);
    if (!record) return null;
    return () => {
      if (this._maneuverActivityRecords.get(lease) !== record
        || getEntity(this.state, entity.id) !== entity || entity.occupantGeneration !== record.generation
        || entity.physicsBody !== record.body) return false;
      const ownsActivity = this._maneuverActivityOwners.get(entity) === lease
        && entity.data?.ai === record.ai && record.ai.activity === record.activity;
      this._cancelManeuverActivity(lease);
      // Title/helm commit already succeeded. A cleanup callback cannot roll it back
      // or skip the other hull's release; the owned physics packet is already cancelled.
      if (ownsActivity && record.onCapture) {
        try { record.onCapture(); } catch (_) { return false; }
      }
      return true;
    };
  },

  _currentManeuverActivity(lease) {
    const record = lease && this._maneuverActivityRecords.get(lease);
    const e = record && record.entity;
    return e && this._maneuverActivityOwners.get(e) === lease && getEntity(this.state, e.id) === e
      && e.occupantGeneration === record.generation && e.physicsBody === record.body
      && e.data?.ai === record.ai && record.ai.activity === record.activity ? record : null;
  },

  _cast() {
    return this.helpers?.aiFighterCast || this.helpers?.aiCore?.cast || null;
  },

  _resolveRequestHelm(entity, state, producer) {
    const cast = this._cast();
    if (cast) return cast.resolveHelm(entity, state, producer);
    if (producer === 'pack' && entity.data?.ai?.coreOwned !== true) {
      return { ok: false, reason: 'helm_transferred' };
    }
    if (playerGripsFighter(state, entity)) return { ok: false, reason: 'helm_transferred' };
    if (producer === 'fire') {
      const order = capitalBossOrder(state, entity.id);
      if (order && (order.suppressStockFire === true || order.scoreOwnsAttacks === true)) {
        return { ok: false, reason: 'capital_score' };
      }
      return { ok: true, helm: 'ai' };
    }
    if (driveAuthorityUnavailable(entity, state)) {
      return { ok: false, reason: 'drive_unavailable', phase: 'drive_unavailable' };
    }
    return { ok: true, helm: 'ai' };
  },

  // Pack and squad commands replace the same occupant slot. A new command
  // never inherits the previous producer's activity, even on the same tick.
  _stageManeuver(entity, request, row, producer) {
    const pending = this._pendingManeuvers;
    let entry = row?.controlEntry;
    const key = entry?.key ?? stableId(entity.id);
    if (!entry && producer !== 'pack') entry = pending.get(key);
    if (!entry || entry.entity !== entity || entry.generation !== entity.occupantGeneration) {
      entry = { entity, generation: entity.occupantGeneration, key, request, producer, lease: null };
      if (row) row.controlEntry = entry;
    } else {
      entry.request = request;
      entry.producer = producer;
      entry.lease = null;
    }
    const size = pending.size;
    pending.set(key, entry);
    if (pending.size === size) return entry;
    this._sortPending = size > 0 && (this._sortPending || compareIds(this._lastManeuverId, entity.id) > 0);
    this._lastManeuverId = entity.id;
    return entry;
  },

  _bindManeuverActivity(entity, entry) {
    const lease = this._maneuverActivityOwners.get(entity);
    if (entry && lease && this._currentManeuverActivity(lease)) entry.lease = lease;
  },

  _writeActivityManeuver(entity, entry, dt, state) {
    const record = entry.lease && this._currentManeuverActivity(entry.lease);
    if (entry.lease && record?.entity !== entity) return false;
    const request = this._steeredManeuver(entity, entry.request, state);
    const control = controlFromManeuver(entity, request, dt, state);
    if (record) record.receipt = writeOwnedPhysicsControl(entity, control);
    else writePhysicsControl(entity, control);
    return true;
  },

  // A request that carries a steering goal from an earlier plan tick is flown by the steering
  // motor from the hull's live pose (src/ai/steeringMotor.js). On the plan tick, or when the motor
  // stands down (a shaper rewrote the controls, another hull, no planner runtime) the request is
  // written as it stands. Counters exist only once a goal does.
  // The live controls then pass the tactical owner's post-steer shaper (registered through
  // helpers.aiManeuver.setSteeringShaper): shapers that judge the controls themselves (the heavy
  // turn-carry rule) see the live turn, and a hull the shaper owns outright makes it stand down.
  _steeredManeuver(entity, request, state) {
    const goal = request && request.goal;
    if (!goal || !(goal.planTick < state.tick)) return request;
    let steered = steerManeuverRequest(state, entity, request);
    if (steered && this._steeringShaper) steered = this._steeringShaper(steered, state, entity);
    const diag = this._diag;
    if (steered) {
      diag.steeredManeuvers = (diag.steeredManeuvers | 0) + 1;
      return steered;
    }
    diag.steeringStoodDown = (diag.steeringStoodDown | 0) + 1;
    return request;
  },

  _cancelManeuverActivity(lease) {
    const record = lease && this._maneuverActivityRecords.get(lease);
    const entity = record && record.entity;
    if (!entity || getEntity(this.state, entity.id) !== entity || entity.occupantGeneration !== record.generation
      || entity.physicsBody !== record.body) return false;
    const key = stableId(entity.id);
    const entry = this._pendingManeuvers.get(key);
    if (entry?.lease === lease) this._pendingManeuvers.delete(key);
    if (record.receipt) cancelOwnedPhysicsControl(entity, record.receipt);
    if (this._maneuverActivityOwners.get(entity) === lease) this._maneuverActivityOwners.delete(entity);
    this._maneuverActivityRecords.delete(lease);
    return true;
  },

  _requestManeuver(request = {}, producer = 'request', activity = false) {
    const state = this.state;
    if (!usesSg02DynamicAuthority(state)) return this._rejectManeuver('physics_backend_unavailable');
    if (!sg02Ready(state)) return this._rejectManeuver('physics_owner_unavailable');
    if (!request || request.version !== AI_CONTRACT_VERSION) return this._rejectManeuver('contract_version_mismatch');
    const entity = getEntity(state, request.entityId);
    if (!isLiveCraft(entity)) return this._rejectManeuver('entity_unavailable');
    if (this.helpers.npcJobs?.crewResponseOwnsFlight?.(entity)) return this._rejectManeuver('crew_response_owned');
    if (this.helpers.npcJobs?.ceresTenderOwnsFlight?.(entity)) return this._rejectManeuver('ceres_tender_owned');
    if (entity.physicsBody && entity.physicsBody.dynamic === false) return this._rejectManeuver('body_not_dynamic');
    // Resolve pilot control at submission so one request wins for this life.
    const resolvedProducer = producer === 'ai' ? 'squad'
      : producer === 'counterplay' ? 'counterplay' : 'request';
    const helm = this._resolveRequestHelm(entity, state, resolvedProducer);
    if (!helm.ok) {
      if (helm.reason === 'helm_transferred' && resolvedProducer === 'request' && playerGripsFighter(state, entity)) {
        // A gripped hull accepts no drive; keep the external port's legacy accepted receipt
        // while staging nothing, so the hull keeps its momentum and impulses.
        this._diag.acceptedManeuvers++;
        this._rejectManeuver('helm_transferred');
        if (activity) this._bindManeuverActivity(entity, this._pendingManeuvers.get(stableId(request.entityId)));
        return true;
      }
      return this._rejectManeuver(helm.reason);
    }
    const normalized = normalizeManeuverRequest(request, state.tick);
    const row = this._cast()?.rowFor(entity);
    const entry = this._stageManeuver(entity, normalized, row, resolvedProducer);
    if (activity) this._bindManeuverActivity(entity, entry);
    this._diag.acceptedManeuvers++;
    return true;
  },

  _rejectManeuver(reason) {
    this._diag.droppedManeuvers++;
    this._diag.lastDropReason = reason;
    return false;
  },

  _dropPending(reason) {
    this._diag.droppedManeuvers += this._pendingManeuvers.size;
    this._diag.lastDropReason = reason;
    this._pendingManeuvers.clear();
  },

  _issueEncounterCommand(command = {}) {
    const state = this.state;
    const normalized = normalizeEncounterCommand(command, state && state.tick);
    if (!normalized.ok) {
      this._diag.rejectedEncounterCommands++;
      this._diag.lastEncounterDropReason = normalized.reason;
      return false;
    }
    const encounter = ensureEncounterState(state);
    const record = Object.freeze({
      seq: encounter.nextSeq++,
      ...normalized.command,
    });
    encounter.commands.push(record);
    while (encounter.commands.length > ENCOUNTER_COMMAND_RING_CAPACITY) encounter.commands.shift();
    this._diag.acceptedEncounterCommands++;
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit('ai:encounterCommand', record);
    return true;
  },

  _sensorFrameFor(entityId, tick, row = null) {
    const state = this.state;
    const live = row !== null;
    const freeze = live ? identity : Object.freeze;
    // Keep the observer and range used to submit this query. A synchronous
    // fade listener may replace or damage the next pilot, invalidating both.
    const prepared = row?.requestActive && !row.dressingBatch?.dirty;
    const entity = prepared ? row.request.entity : getEntity(state, entityId);
    if (!entity || !entity.alive) return normalizeSensorFrame(null, entityId, tick);
    const runtime = prepared ? null : combatRuntimeFor(state, entity.id);
    const sensorFraction = prepared ? row.sensorFraction : subsystemFraction(runtime, 'subsystem_sensor');
    const range = prepared ? row.request.r : sensorRangeFor(entity, runtime, sensorFraction);
    const hazardRange = prepared ? row.request.horizon : hazardObservationRange(entity, range);
    // Range and confidence come from the same observer damage sample for this frame.
    const confidenceScale = 0.55 + sensorFraction * 0.45;
    const attachmentIndex = this._attachmentIndex();
    const contacts = entityContacts(state, entity, range, confidenceScale, attachmentIndex,
      freeze, this, row, hazardRange);
    appendAttachmentContacts(state, entity, range, confidenceScale, attachmentIndex.all,
      freeze, contacts, row?.dressingBatch);
    if (!row?.request.reads) {
      appendWellObstacles(state, entity, hazardRange, contacts, freeze);
      appendDressingObstacles(state, entity, hazardRange, contacts, attachmentIndex, freeze, row);
    }
    if (row === this._namedSensor || row?.named) {
      // Match the public frame's stable observation order without constructing
      // a second frozen copy, pilot loadout, capabilities or recent events.
      row.frame.tick = tick;
      row.frame.contacts = contacts.sort(contactOrder);
      return row.frame;
    }
    const frame = live ? row.frame : {};
    if (live) {
      frame.revision++;
      if (frame[NORMALIZED_SENSOR_FRAME_FLAG] !== true) {
        Object.defineProperty(frame, NORMALIZED_SENSOR_FRAME_FLAG, { value: true });
      }
    }
    frame.tick = tick;
    // Fade handlers can change the combat record. Sample it once after contacts.
    const selfRuntime = combatRuntimeFor(state, entity.id);
    // A pack row names what it reads: its doctrine, which never asks for capabilities or events.
    const doctrineOnly = live && !!row?.request.reads;
    frame.self = sensorSelf(state, entity, selfRuntime,
      doctrineOnly ? null : this._capabilitiesFor(entity, tick, selfRuntime), attachmentIndex, freeze, this);
    frame.contacts = contacts;
    frame.events = doctrineOnly ? EMPTY_ATTACHMENTS : this._recentEventsFor(entity, tick, freeze);
    return live ? frame : normalizeSensorFrame(frame, entityId, tick);
  },

  _sensorFramesFor(entityIds, tick, options = null) {
    const ids = Array.isArray(entityIds) ? entityIds : EMPTY_ATTACHMENTS;
    // The public two-argument read returns a durable snapshot. Pack and squad
    // decisions consume synchronous rows and retain their own perception memory.
    const rows = options?.ephemeral ? this._sensorRows : new SensorRows();
    rows.begin(ids.length);
    const { frames, requests, entries, dressing } = rows;
    const state = this.state;
    const index = state.entityIndex;
    try {
      // Ids past the caller's list (named and squad slots) read everything.
      for (let i = 0; i < ids.length; i++) entries[i].request.reads = options?.reads?.[i] ?? SensorReads.ALL;
      if (ids.length > 1) {
        const hasTracks = state.massline2?.cloakTracks?.size;
        if (hasTracks) {
          // The observer ledger normally contains every seen ship. Only an
          // engaged cloak can need the padded footprint or a ghost sweep.
          const cloakRows = entityIndexLane(state, 'shipLike')
            || queryLane(state, 'shipLike', _cloakShipScratch,
              state.entities && typeof state.entities.values === 'function' ? 'map' : 'list');
          for (const ship of cloakRows) {
            if (ship?.alive && hasActiveCloakRuntime(state, ship) && ship.pos && _sameLiveOccupant(state, ship)) {
              dressing.activeCloaks.push(ship);
            }
          }
        }
        dressing.localFades = dressing.activeCloaks.length > 0 && !(entityIndexMarked(index)
          && index.collidables?.length >= WING_FADE_MIN_COLLIDABLES);
        for (let i = 0; i < ids.length; i++) {
          const entity = getEntity(state, ids[i]);
          if (!entity?.alive) continue;
          const entry = entries[i];
          const request = entry.request;
          const runtime = combatRuntimeFor(state, entity.id);
          entry.sensorFraction = subsystemFraction(runtime, 'subsystem_sensor');
          request.id = ids[i];
          request.entity = entity;
          request.x = entity.pos.x;
          request.z = entity.pos.z;
          request.r = sensorRangeFor(entity, runtime, entry.sensorFraction);
          request.horizon = hazardObservationRange(entity, request.r);
          entry.requestActive = true;
          requests.push(request);
        }
        if (requests.length) {
          if (querySensorBatch(state, requests, dressing, rows)) this._diag.sensorSplits = (this._diag.sensorSplits | 0) + 1;
          this._diag.sensorBatches++;
        }
      }
      for (let i = 0; i < ids.length; i++) {
        const entry = entries[i];
        entry.named = options?.namedIds?.has(ids[i]) === true;
        if (entry.requestActive) entry.dressingBatch = dressing;
        frames.set(ids[i], this._sensorFrameFor(ids[i], tick, entry));
        this._diag.sensorFrames++;
      }
      return frames;
    } finally {
      rows.release();
    }
  },

  _listSquads(tick, options = {}) {
    const state = this.state;
    const live = options.freezeResults === false;
    const cast = this.helpers?.aiFighterCast;
    const prior = live && this._liveRosterSnapshot;
    // Every live craft was just partitioned. With only the pilot outside the
    // core, the previous empty roster is still valid. A transition into
    // emptiness must go through reconciliation once to retire old members.
    if (prior?.size === 0 && cast?.tick === tick && tick === state.tick
      && cast.pack.length && (cast.squadShips.length === 0
        || (cast.squadShips.length === 1 && cast.squadShips[0].id === state.playerId))) {
      return this._liveRosterScratch;
    }
    const freeze = live ? identity : Object.freeze;
    const squads = this._rosterSquadsScratch || (this._rosterSquadsScratch = new Map());
    squads.clear();
    const source = getActivityOwnerEntities(state, 'ai');
    const candidates = this._rosterCandidateScratch || (this._rosterCandidateScratch = []);
    const authorityRadius = tableSimAuthorityWuFromState(state);
    const player = getEntity(state, state && state.playerId);
    const playerId = player ? player.id : state && state.playerId;
    const playerTeam = player && player.team;
    const authorityOrigin = player && player.pos || null;
    const excluded = cast?.tick === state.tick && cast.excluded.size ? cast.excluded : null;
    const pass = ++this._rosterPass;
    let retained = !!prior;
    candidates.length = 0;
    for (const entity of source) {
      if (!isLiveCraft(entity) || entity.id === state.playerId) continue;
      const ai = (entity.data && entity.data.ai) || entity.ai;
      const row = cast?.tick === state.tick ? cast.rows.get(entity) : null;
      if (row && row.owner !== 'squad') continue;
      // Explicit passive navigation is also used by civilian vignette choreography.
      // It needs collision-aware movement, not a faction combat doctrine or fire authority.
      if (!ai || (ai.passive && ai.allowPassiveManeuver !== true)) continue;
      // Public roster queries can run before the cast has sampled this step.
      if (ai.coreOwned === true || excluded?.has(entity)) continue;
      // The activity owner view already excludes far S2/S3/S4 actors until their wake. Keep all
      // S0/S1 members in the roster so a near cadence skip does not make a squad disappear; the
      // brain applies the deterministic near cadence (`entityNeedsAiThink`) at its
      // decision boundary.
      candidates.push(entity);
      // Check identity and refresh this row during admission. Source order
      // can change as activity buckets swap without changing the squad.
      if (retained) {
        const snap = prior.get(entity);
        if (!matchesRosterMember(snap, entity, ai, this, tick, pass)) {
          retained = false;
          continue;
        }
        const member = snap.member;
        member.alive = entity.alive !== false;
        member.pos = entity.pos || null;
        member.activity = entity.activity || null;
        member.passive = ai.passive === true;
        member.playerId = playerId;
        member.playerTeam = playerTeam;
        member.authorityOrigin = authorityOrigin;
        member.authorityRadius = authorityRadius;
      }
    }
    if (retained && prior.size === candidates.length) {
      candidates.length = 0;
      return this._liveRosterScratch;
    }
    if (!live) {
      this._liveRosterScratch = null;
      this._liveRosterSnapshot = null;
    }

    // Source order may change with activity-bucket swaps. Canonicalize only on a
    // real roster change. Each squad inherits this same member order.
    candidates.sort((a, b) => compareIds(a.id, b.id));
    const snapshot = live ? new Map() : null;
    for (const entity of candidates) {
      const ai = (entity.data && entity.data.ai) || entity.ai;
      const factionBehavior = normalizeFactionBehaviorProfile(ai.factionPresenceDoctrine);
      const doctrine = String(ai.doctrine || doctrineFor(entity));
      const factionSource = entity.factionId || ai.faction;
      const explicitFaction = factionSource ? String(factionSource) : null;
      const faction = explicitFaction ?? `team_${entity.team == null ? 'unknown' : entity.team}`;
      const squadId = String(ai.squadId || ai.wingId || `${doctrine}:${faction}`);
      let squad = squads.get(squadId);
      if (!squad) {
        squad = {
          id: squadId,
          doctrine,
          faction,
          formation: String(ai.formation || defaultFormation(doctrine)),
          formationSpacing: positive(ai.formationSpacing, DEFAULT_FORMATION_SPACING),
          formationBound: positive(ai.formationBound, DEFAULT_FORMATION_BOUND),
          factionBehavior,
          members: [],
        };
        squads.set(squadId, squad);
      }
      const member = freeze({
        id: entity.id,
        preferredRole: ai.preferredRole || ai.role || null,
        capabilities: this._capabilitiesFor(entity, tick),
        combatDoctrineId: normalizeCombatDoctrineId(ai.combatDoctrineId),
        factionBehavior,
        team: entity.team,
        alive: entity.alive !== false,
        pos: entity.pos || null,
        passive: ai.passive === true,
        playerId,
        playerTeam,
        authorityOrigin,
        authorityRadius,
        activity: entity.activity || null,
      });
      squad.members.push(member);
      if (snapshot) {
        snapshot.set(entity, {
          member,
          seenPass: 0,
          id: entity.id,
          team: entity.team,
          rosterRevision: rosterRevisionFor(entity),
          doctrine,
          explicitFaction,
          squadId: ai.squadId || ai.wingId || '',
          formation: String(ai.formation || defaultFormation(doctrine)),
          formationSpacing: positive(ai.formationSpacing, DEFAULT_FORMATION_SPACING),
          formationBound: positive(ai.formationBound, DEFAULT_FORMATION_BOUND),
          preferredRole: ai.preferredRole || ai.role || '',
          combatDoctrineId: member.combatDoctrineId,
          capabilities: member.capabilities,
          behaviorRaw: ai.factionPresenceDoctrine || null,
          behavior: factionBehavior,
        });
      }
    }

    const roster = [];
    for (const squad of squads.values()) {
      freeze(squad.members);
      roster.push(freeze(squad));
    }
    roster.sort((a, b) => compareText(a.id, b.id));
    Object.defineProperty(roster, NORMALIZED_ROSTER_FLAG, { value: true });
    candidates.length = 0;
    squads.clear();
    if (live) {
      this._liveRosterScratch = roster;
      this._liveRosterSnapshot = snapshot;
    }
    return freeze(roster);
  },

  _capabilitiesFor(entity, tickOverride = null, runtime = undefined) {
    const state = this.state;
    const tick = Number.isInteger(tickOverride) ? tickOverride : (Number.isInteger(state && state.tick) ? state.tick : -1);
    // Roster validation, self and contact construction share one result. Cache by
    // body identity (ids recycle). Between ticks recheck only the facts that can
    // affect capabilities, including in-place subsystem damage and refits.
    const previous = this._capabilityCache.get(entity);
    if (previous?.tick === tick) return previous.value;
    if (runtime === undefined) runtime = combatRuntimeFor(state, entity.id);
    const base = runtime?.capabilities;
    const data = entity.data;
    const ai = data?.ai;
    const authored = ai?.capabilities || EMPTY_CAPABILITIES;
    const role = String(ai?.role || ai?.preferredRole || ai?.archetype || '');
    const weapons = data?.weapons;
    let weaponMask = 0;
    if (Array.isArray(weapons) && weapons.length) {
      weaponMask = 1;
      for (const weapon of weapons) {
        if (weapon?.damageType === 'emp') { weaponMask = 3; break; }
      }
    }
    if (previous && previous.role === role && previous.weaponMask === weaponMask
        && Array.isArray(authored) && sameStringList(authored, previous.authored)
        && matchesCapabilityFlags(previous, base)) {
      previous.tick = tick;
      return previous.value;
    }
    const flags = Object.create(null);
    let flagCount = 0;
    if (base) for (const name in base) {
      if (!Object.hasOwn(base, name)) continue;
      flags[name] = base[name] !== false;
      flagCount++;
    }
    const value = Object.freeze(capabilitiesFor(flags, authored, weaponMask, role.toLowerCase()));
    this._capabilityCache.set(entity, { tick, role, weaponMask, flags, flagCount, value,
      authored: Array.isArray(authored) ? (authored.length ? authored.slice() : EMPTY_CAPABILITIES) : null });
    return value;
  },

  _subsystemFractionsFor(entity, runtime) {
    const state = this.state;
    const tick = Number.isInteger(state && state.tick) ? state.tick : -1;
    if (this._subsystemFractionCacheTick !== tick) {
      this._subsystemFractionCacheTick = tick;
      this._subsystemFractionPass++;
    }
    // One sample per body per tick. Most ticks damage nothing, so the next one
    // keeps the frozen record rather than building and freezing its equal.
    let row = this._subsystemFractionCache.get(entity);
    if (row?.pass === this._subsystemFractionPass) return row.value;
    const sample = sampleSubsystemFractions(runtime?.subsystems, row);
    if (sample !== row) this._subsystemFractionCache.set(entity, row = sample);
    row.pass = this._subsystemFractionPass;
    return row.value;
  },

  // One projection per physical occupant, refreshed once on its first sighting
  // this tick. Each observer still gets a distinct confidence, hostility and fix.
  _contactBaseFor(entity, attachmentIndex, kind, row = this._contactRows.get(entity), sighting = null) {
    const state = this.state;
    if (!row || row.generation !== entity.occupantGeneration || row.base.id !== entity.id) {
      row = { generation: entity.occupantGeneration, base: null };
      this._contactRows.set(entity, row);
      this._diag.contactBaseBuild++;
    } else if (row.tick === state.tick && row.base.kind === kind) {
      return row.base;
    } else if (entity.id === state.playerId) this._diag.contactBaseMiss++;
    else this._diag.contactBaseHit++;
    row.base = buildContactBase(state, entity, combatRuntimeFor(state, entity.id),
      attachmentIndex, kind, identity, row, sighting);
    row.tick = state.tick;
    return row.base;
  },

  _attachmentIndex() {
    const state = this.state;
    const tick = Number.isInteger(state && state.tick) ? state.tick : -1;
    if (this._attachmentCacheTick === tick) return this._attachmentIndexCache;
    const { all, byEntity } = this._attachmentIndexCache;
    all.length = 0;
    byEntity.clear();
    const attachments = state.combat?.attachments?.byId;
    for (const id in attachments) {
      if (!Object.hasOwn(attachments, id)) continue;
      const attachment = attachments[id];
      if (attachment?.state !== 'active') continue;
      all.push(attachment);
      if (attachment.ownerId != null) byEntity.add(attachment.ownerId);
      if (attachment.targetId != null) byEntity.add(attachment.targetId);
    }
    if (all.length > 1) all.sort((a, b) => compareText(String(a.id), String(b.id)));
    this._attachmentCacheTick = tick;
    return this._attachmentIndexCache;
  },

  _recentEventsFor(entity, tick, freeze = Object.freeze) {
    const cache = this._recentEventsByTarget ??= new Map();
    if (this._recentEventCacheTick !== tick) {
      this._recentEventCacheTick = tick;
      this._receiptWindow = combatReceiptWindow(this.state);
      cache.clear();
    }
    const id = entity?.id;
    let list = cache.get(id);
    if (!list) {
      list = recentSensorEvents(this._receiptWindow, tick, id);
      if (list !== EMPTY_ATTACHMENTS) cache.set(id, list);
    }
    if (freeze === identity) return list;
    const out = new Array(list.length);
    for (let i = 0; i < list.length; i++) out[i] = freeze({ ...list[i] });
    return out;
  },
};

/**
 * Passive/hold-fire actors are intentionally absent from tactical decisions, so they need a
 * separate fail-closed disarm sweep. This runs before the AI maneuver port's early return and
 * prevents a fire bit from surviving an encounter phase or save/load role transition.
 */
function clearIneligibleAIFiringSource(state, helpers, source, demoted = false) {
  let cleared = 0;
  for (const entity of source || EMPTY_ATTACHMENTS) {
    if (!entity || entity.id === state.playerId || entity.type !== 'ship' || entity.alive === false) continue;
    const data = entity.data;
    const intent = data?.intent || entity.intent;
    if (!intent || (!intent.fire && intent.fireGroup == null) || !_sameLiveOccupant(state, entity)) continue;
    const ai = (data && data.ai) || entity.ai;
    const disabledNonlethalTarget = disabledNonlethalTargetFor(state, entity, ai);
    const teamTwoDisarmed = entity.team === 2
      && !authorizedCeresLawJobResponse(state, entity, ai, helpers);
    const ineligible = demoted || !ai || ai.passive || teamTwoDisarmed
      || normalizeRoe(ai.roe, ai.passive ? 'hold_fire' : 'weapons_free') === 'hold_fire'
      || !activityAllowsOffense(effectiveActivityForAI(ai))
      || disabledNonlethalTarget;
    if (!ineligible) {
      const blocked = aiFiringOwnerBlock(state, entity, helpers);
      if (blocked) {
        recheckStagedAIFiringIntent(entity, state, blocked);
        cleared++;
        continue;
      }
      // Recheck target, owner, engagement and fire permission on the live state at flush.
      recheckStagedAIFiringIntent(entity, state);
      continue;
    }
    intent.fire = false;
    intent.fireGroup = null;
    if (disabledNonlethalTarget) {
      intent.fireBlockReason = 'target_disabled_nonlethal';
      intent.fireBlockerId = disabledNonlethalTarget.id;
    }
    cleared++;
  }
  return cleared;
}

function aiFiringOwnerBlock(state, entity, helpers) {
  if (!entity || entity.id === state.playerId) return null;
  const jobs = helpers && helpers.npcJobs;
  const jobId = entity.data && entity.data.jobId;
  if (jobs && jobId) {
    if (jobs.crewResponseOwnsFlight?.(entity)) return 'crew_response_owned';
    if (jobs.ceresTenderOwnsFlight?.(entity)) return 'ceres_tender_owned';
  }
  const order = capitalBossOrder(state, entity.id);
  if (order && (order.suppressStockFire === true || order.scoreOwnsAttacks === true)) {
    return 'capital_score';
  }
  const cast = helpers && (helpers.aiFighterCast || helpers.aiCore?.cast);
  if (cast) {
    const helm = cast.resolveHelm(entity, state, 'fire');
    if (!helm.ok) return helm.reason;
    return null;
  }
  if (playerGripsFighter(state, entity)) return 'helm_transferred';
  return null;
}

export function clearIneligibleAIFiringIntents(state, helpers = null) {
  if (!state) return 0;
  // Production flight owns a classified activity frame. Direct callers and non-flight fixtures
  // may intentionally omit the frame; retain the broad fallback there so this fail-closed
  // transition sweep remains usable outside the fixed-step owner.
  const useActivityView = state.mode === 'flight' && Number.isFinite(state.simTime);
  if (useActivityView) {
    return clearIneligibleAIFiringSource(state, helpers, getActivityOwnerEntities(state, 'ai'))
      + clearIneligibleAIFiringSource(state, helpers, getActivityTransitionEntities(state), true)
      + clearIneligibleAIFiringSource(state, helpers, getActivityInitialInactiveEntities(state), true);
  }
  const index = state.entityIndex;
  const source = entityIndexMarked(index) && Array.isArray(index.aiShips)
    ? index.aiShips
    : queryLane(state, 'ships', _fireClearShipScratch,
      Array.isArray(state.entityList) ? 'list' : 'map');
  return clearIneligibleAIFiringSource(state, helpers, source);
}

// NXI-053: SG-03 authorization at request time is advisory — the request can sit queued behind
// notBeforeTick while compliance changes (hold-fire order, motive satisfied, target drifting into
// station protection). The combat kernel calls this hook at the final commit gate so the queued
// shot re-runs the same engagement authority on live state. Response-window and jurisdiction
// checks are not bypassed: they re-evaluate at the commit tick.
export function reauthorizeQueuedAICombatAction(state, request, actor, def) {
  if (!actor || actor.alive === false) return { ok: false, reason: 'actor_missing' };
  if (!isOffensiveActionDef(def)) return { ok: true, reason: 'not_offensive' };
  const entityTargetId = request && request.target && request.target.kind === 'entity'
    ? request.target.entityId
    : null;
  const target = entityTargetId == null ? null : getEntity(state, entityTargetId);
  const authorization = authorizeAIEngagement({
    state,
    self: actor,
    target,
    tick: state && state.tick,
    objectiveReason: request && request.metadata && request.metadata.objectiveReason || null,
  });
  if (!authorization.ok) return { ok: false, reason: `engagement:${authorization.reason}` };
  return { ok: true };
}

function authorizedCeresLawJobResponse(state, entity, ai, helpers) {
  if (!state || !entity || !ai || entity.team !== 2 || ai.lawful !== true || ai.passive !== false
    || ai.engagementTrigger !== 'security_response'
    || state.world?.currentSectorId !== CERES_ACTIVITY_SECTOR_ID) return false;
  const doctrineId = normalizeCombatDoctrineId(ai.combatDoctrineId);
  if (doctrineId !== CombatDoctrineId.INTERCEPTOR_FLYBY) return false;
  const data = entity.data;
  const slotId = typeof data?.activityActorSlotId === 'string' ? data.activityActorSlotId : null;
  const slot = slotId && CERES_LAW_JOB_SLOTS_BY_ID.get(slotId);
  const worldRecordId = slot ? stableRecordId(
    state.meta?.seed,
    CERES_ACTIVITY_SECTOR_ID,
    RECORD_KIND.CONVOY,
    slot.worldRecordSlotId,
  ) : null;
  const jobId = worldRecordId ? `job:${worldRecordId}` : null;
  const targetId = ai.securityTargetId;
  const combat = data && data.combat;
  if (!jobId || !slot || data.worldRecordId !== worldRecordId || data.jobId !== jobId
    || data.ceresActivityCast !== true || data.ceresActivityJobOwned !== true
    || data.sectorId !== CERES_ACTIVITY_SECTOR_ID || targetId == null
    || (data.homeSectorId != null && data.homeSectorId !== CERES_ACTIVITY_SECTOR_ID)
    || (entity.homeSectorId != null && entity.homeSectorId !== CERES_ACTIVITY_SECTOR_ID)
    || !combat || combat.targetId !== targetId || getEntity(state, entity.id) !== entity) return false;

  const target = getEntity(state, targetId);
  if (!target || target.alive === false || !isHostileForAI(state, entity, target)) return false;
  const jobs = helpers && helpers.npcJobs;
  if (!jobs || typeof jobs.byEntity !== 'function' || typeof jobs.controlClaim !== 'function') return false;
  const entry = jobs.byEntity(entity.id);
  const claim = jobs.controlClaim(jobId);
  if (!entry || entry.entityId !== entity.id || entry.sectorId !== CERES_ACTIVITY_SECTOR_ID
    || entry.kind !== 'patrol' || entry.worldRecordId !== worldRecordId
    || entry.job?.kind !== 'patrol' || entry.job?.id !== jobId
    || !claim || claim.holder !== LAW_JOB_RESPONSE_HOLDER || claim.claimedEntityId !== entity.id) {
    return false;
  }

  const incidents = state.lawSecurity && state.lawSecurity.incidents;
  if (!incidents || typeof incidents !== 'object') return false;
  let boundIncident = null;
  for (const key in incidents) {
    if (!Object.prototype.hasOwnProperty.call(incidents, key)) continue;
    const incident = incidents[key];
    if (!incident || incident.status !== 'responding' || incident.attackerId !== targetId
      || !Array.isArray(incident.responderIds) || !incident.responderIds.includes(entity.id)) continue;
    if (claim.claimId === `${LAW_JOB_RESPONSE_HOLDER}:${incident.id}:${jobId}`) {
      boundIncident = incident;
      break;
    }
  }
  if (!boundIncident) return false;
  return authorizeAIEngagement({
    state,
    self: entity,
    target,
    tick: state.tick,
    objectiveReason: `combat_doctrine:${doctrineId}:strike`,
  }).ok;
}

function disabledNonlethalTargetFor(state, entity, ai) {
  const profile = normalizeFactionBehaviorProfile(ai && ai.factionPresenceDoctrine);
  if (!profile || profile.destroyTarget !== false) return null;
  const data = entity && entity.data || {};
  const activity = effectiveActivityForAI(ai);
  const combat = data.combat || {};
  const targetId = combat.targetId ?? (activity && activity.targetId) ?? ai.retaliationTargetId;
  const target = targetId == null ? null : getEntity(state, targetId);
  if (!target || target.alive === false) return null;
  return isDisabled(combatRuntimeFor(state, target.id), target) ? target : null;
}

function ensureEncounterState(state) {
  if (!state.aiEncounter || typeof state.aiEncounter !== 'object') {
    state.aiEncounter = { schemaVersion: AI_CONTRACT_VERSION, nextSeq: 1, commands: [] };
  }
  if (state.aiEncounter.schemaVersion !== AI_CONTRACT_VERSION) state.aiEncounter.schemaVersion = AI_CONTRACT_VERSION;
  if (!Number.isInteger(state.aiEncounter.nextSeq) || state.aiEncounter.nextSeq < 1) state.aiEncounter.nextSeq = 1;
  if (!Array.isArray(state.aiEncounter.commands)) state.aiEncounter.commands = [];
  if (state.aiEncounter.commands.length > ENCOUNTER_COMMAND_RING_CAPACITY) {
    state.aiEncounter.commands.splice(0, state.aiEncounter.commands.length - ENCOUNTER_COMMAND_RING_CAPACITY);
  }
  return state.aiEncounter;
}

function normalizeEncounterCommand(command, fallbackTick = 0) {
  if (!command || typeof command !== 'object') return rejectEncounterCommand('command_invalid');
  const type = String(command.type || '');
  if (!ENCOUNTER_COMMAND_TYPES.has(type)) return rejectEncounterCommand('command_type_invalid');
  const base = {
    version: AI_CONTRACT_VERSION,
    tick: Number.isInteger(command.tick) ? command.tick : (Number.isInteger(fallbackTick) ? fallbackTick : 0),
    type,
  };
  if (type === 'phase') {
    const phase = String(command.phase || '');
    if (!DIRECTOR_PHASES.has(phase)) return rejectEncounterCommand('phase_invalid');
    return acceptEncounterCommand({ ...base, phase });
  }
  if (type === 'request_reinforcement') {
    return acceptEncounterCommand({
      ...base,
      packageId: command.packageId == null ? null : String(command.packageId),
      budgetRemaining: Math.max(0, finiteInt(command.budgetRemaining, 0)),
    });
  }
  if (type === 'order_retreat') {
    return acceptEncounterCommand({ ...base, reason: String(command.reason || 'unspecified') });
  }
  if (type === 'narrative_beat') {
    return acceptEncounterCommand({ ...base, beatIndex: Math.max(0, finiteInt(command.beatIndex, 0)) });
  }
  return rejectEncounterCommand('command_type_invalid');
}

function acceptEncounterCommand(command) {
  return { ok: true, command: Object.freeze(command) };
}

function rejectEncounterCommand(reason) {
  return { ok: false, reason };
}

function controlFromManeuver(entity, request, dt, state) {
  const profile = maneuverProfile(entity, state);
  const authority = composeEntityDriveAuthority(entity, state, state && state.tick, MANEUVER_CONTROL.authority);
  const fx = Math.cos(entity.rot || 0), fz = Math.sin(entity.rot || 0);
  const boostMult = request.boost ? profile.boostMult : 1;
  // Ambient hulls (traffic convoys, job patrol actors) carry an all-zero legacy flightModel —
  // they cruise on the propulsion catalog, not on derived thrust. When a claim re-tasks one for
  // tactical duty (a dispatched responder, a WANTED-status patrol going hostile), the job drive
  // stops and the legacy profile leaves it inert at zero force. The catalog drive is still the
  // hull's real propulsion: fall back to it so the hull can actually answer the order. Tuned
  // combat ships keep their authored flight model untouched.
  const propulsion = (profile.mainAccel > 0 && profile.maxSpeed > 0)
    ? null
    : resolvePropulsionProfile(entity, state);
  const mainAccel = profile.mainAccel > 0
    ? profile.mainAccel
    : finite(propulsion && propulsion.mainAccel, finite(propulsion && propulsion.maxAccel));
  const reverseAccel = profile.reverseAccel > 0
    ? profile.reverseAccel
    : finite(propulsion && propulsion.reverseAccel, mainAccel * 0.6);
  const strafeAccel = profile.strafeAccel > 0
    ? profile.strafeAccel
    : finite(propulsion && propulsion.strafeAccel, mainAccel * 0.7);
  const maxSpeed = profile.maxSpeed > 0
    ? profile.maxSpeed
    : finite(propulsion && propulsion.combatSpeed, finite(propulsion && propulsion.maxSpeed, 120));
  const forwardInput = clamp(request.forceLocal.forward, -1, 1);
  const rightInput = clamp(request.forceLocal.right, -1, 1) * 0.75;  // damp strafe vs forward to make NPCs behave more like they must broadly face their velocity (more regular ship physics)
  const forwardAuthority = forwardInput >= 0 ? authority.forward : authority.reverse;
  const forwardAccel = forwardInput * (forwardInput >= 0 ? mainAccel : reverseAccel) * forwardAuthority * boostMult;
  const rightAccel = rightInput * strafeAccel * authority.strafe * boostMult;
  const force = MANEUVER_CONTROL.force;
  force.x = (fx * forwardAccel - fz * rightAccel) * profile.mass;
  force.z = (fz * forwardAccel + fx * rightAccel) * profile.mass;
  if (request.brake) addBrakeForce(force, entity, profile, dt);
  // Torque must be sized against the body that actually rotates. Tuned hulls keep
  // physicsBody.inertiaY synced to the flight model, but ambient hulls carry the geometric
  // fallback (0.5·mass·radius²) while their zeroed legacy profile reports ~200 — scaling by
  // profile.inertia there undersizes torque ~50× and the hull can never answer a turn order.
  const angularAccel = profile.angularAccel > 0
    ? profile.angularAccel
    : finite(propulsion && propulsion.yawAccel, 0);
  const inertia = positive(entity.physicsBody && entity.physicsBody.inertiaY, positive(profile.inertia, 1));
  const torqueYaw = clamp(request.torqueYaw, -1, 1) * angularAccel * inertia * authority.yaw;
  MANEUVER_CONTROL.mode = profile.mode;
  MANEUVER_CONTROL.torque.y = torqueYaw;
  MANEUVER_CONTROL.maxSpeed = maxSpeed * (request.boost ? profile.boostMaxSpeedMult : profile.normalMaxSpeedMult);
  return MANEUVER_CONTROL;
}

function addBrakeForce(force, entity, profile, dt) {
  const dtSafe = Math.max(1e-6, Number.isFinite(dt) && dt > 0 ? dt : 1 / 60);
  const vx = finite(entity.vel && entity.vel.x);
  const vz = finite(entity.vel && entity.vel.z);
  const lambda = Math.max(0, profile.linearDrag + profile.reverseBrake);
  const scale = Math.exp(-lambda * dtSafe);
  force.x += ((vx * scale) - vx) * profile.mass / dtSafe;
  force.z += ((vz * scale) - vz) * profile.mass / dtSafe;
}

// Steering clearance follows the collider physics actually builds. A measured skin is fixed-body
// geometry only (resolveCollisionProxyManifest refuses it on a dynamic body), so a dynamic hull
// steers on the same gameplay radius its capsule/ball uses; stations and other fixed solids keep
// the measured planar radius. `modelTruthPlanarRadius` returns this exact value for a body with
// no skin, and maneuver's bodyRadius() falls back to `radius` when it is 0.
// Fixed solids resolve their census row once (the lookup allocates); a changed radius, dock
// radius, or data object re-measures.
const STEERING_PLANAR_RADIUS_CACHE = new WeakMap();
function steeringPlanarRadius(entity) {
  if (!entity || isDynamicPhysicsBodyEntity(entity)) return Number(entity && entity.radius) || 0;
  const data = entity.data || null;
  const radius = entity.radius;
  const dockRadius = data ? data.dockRadius : undefined;
  const cached = STEERING_PLANAR_RADIUS_CACHE.get(entity);
  if (cached && cached.data === data && cached.radius === radius && cached.dockRadius === dockRadius) return cached.value;
  const value = modelTruthPlanarRadius(entity);
  STEERING_PLANAR_RADIUS_CACHE.set(entity, { data, radius, dockRadius, value });
  return value;
}

function sensorSelf(state, entity, runtime, capabilities, attachmentIndex, freeze, cacheOwner) {
  const ai = entity.data && entity.data.ai || {};
  const heatMax = positive(runtime && runtime.heatMax, 100);
  const subsystemFractionView = cacheOwner._subsystemFractionsFor(entity, runtime);
  const activity = effectiveActivityForAI(ai);
  const tethered = attachmentIndex.byEntity.has(entity.id);
  const disabled = isDisabled(runtime, entity);
  const bands = writeOperationalBands(cacheOwner._selfBands ??= {}, state, entity, tethered, disabled);
  const ramAuthorized = explicitRamAuthorization(entity, ai, activity, bands)
    || acePassAuthorization(state, entity, ai, activity);
  const specialistKind = isSwarmSpecialistRun(state) && entity.data?.runCohort === 'survival'
    ? (swarmSpecialistKind(entity.data?.lootTableId || entity.data?.enemyTypeId)
      || (entity.data?.swarmChoirSinger === true ? 'warden' : null)) : null;
  const bodyDodgeTier = bodyDodgeTierFor(entity, bands);
  const self = {
    id: entity.id,
    team: entity.team == null ? null : entity.team,
    pos: vec2(entity.pos, freeze),
    vel: vec2(entity.vel, freeze),
    rot: wrapAngle(finite(entity.rot)),
    radius: positive(entity.radius, 1),
    planarRadius: steeringPlanarRadius(entity),
    hullFraction: fraction(entity.hull, entity.hullMax, 1),
    moraleImmune: ai.moraleImmune === true,
    arenaPursuit: entity.data?.runCohort === 'survival' && ai.forcePlayerTarget === true,
    // design/overhaul/03_COMBAT.md §9: the thrown-body table is a per-hull tier, not one boolean.
    // The sheet's dodgeTier wins (it reconciles the five rows where the materialisation band and
    // the design table disagree); hulls with no sheet row fall back to their operational mass band.
    bodyDodgeTier,
    // Legacy compatibility for the planner's ship-collision pass-around: fodder takes the throw
    // it exists for, and heavy/capital hulls are terrain.
    bodyDodge: bodyDodgeTier !== 'fodder' && bodyDodgeTier !== 'heavy' && bodyDodgeTier !== 'capital',
    swarmSpecialistKind: specialistKind,
    swarmWardTargetId: specialistKind === 'warden' ? swarmWardCandidateId(state, entity) : null,
    energyFraction: fraction(entity.cap, entity.capMax, 1),
    heatFraction: clamp(finite(runtime && runtime.heat, 0) / heatMax, 0, 1),
    disabled,
    // INF-021: the helm reads decontrol off the same frame as everything else, so a yanked
    // ship relents instead of thrusting through its own tumble.
    tumbling: readRuntimeTumbleStatus(runtime) !== null,
    // INF-027: post-tumble stabilization reads off the same frame, so tactics can tell a
    // recovering helm (disrupted thrust, silent guns) from a fully re-engaged one.
    recovering: isRecovering(state, entity),
    tethered,
    capabilities,
    subsystemFractions: subsystemFractionView,
    activity,
    roe: normalizeRoe(ai.roe, ai.passive ? 'hold_fire' : 'weapons_free'),
    combatDoctrineId: normalizeCombatDoctrineId(ai.combatDoctrineId),
    factionBehavior: fleetFactionBehavior(state, entity, ai),
    // SF-050: the committed-corridor telegraph must forecast with the speed the battery actually
    // shoots — a doctrine committed at a nominal bolt speed would release a volley visibly off
    // the line the pilot was shown on railgun-fast mounts.
    aimProjectileSpeed: bestAimProjectileSpeed(entity.data && entity.data.weapons),
    // FB-020: capital phase edges read physical mount loss, not hull fraction. The edges are
    // authored on the enemy row; the loss count is the combat runtime's own truth.
    turretPhaseEdges: turretPhaseEdgesFor(entity),
    turretsLost: turretLossCount(runtime),
    ramAuthorized,
    woundedFallbackSpent: ai.woundedFallbackSpent === true,
    // S10: the wave's last-three commit marker — the pursuit doctrine reads it to
    // press the innermost ring and to never buy a wounded retreat.
    swarmLastStand: ai.swarmLastStand === true,
    // S11: the wave owner's last-few hunt order — the doctrine snapshot carries it into the
    // maneuver layer, which closes at boost speed until the hull's own engagement range.
    swarmHunt: ai.swarmHunt === true,
    // S7: the character sheet's 0.6 s tell floor — cohort hulls stretch every doctrine
    // cue beat; unmarked hulls keep the adventure beat.
    swarmTellFloor: ai.swarmTellFloor === true,
    // Named, not spread: a spread drops this large literal to the runtime copy.
    operationalMassBand: bands.operationalMassBand,
    mobilityBand: bands.mobilityBand,
    cargoBand: bands.cargoBand,
    tetherabilityBand: bands.tetherabilityBand,
  };
  if (ai.swarmTellFloor && isPdScreenActor(entity)) {
    self.swarmPdScreen = true;
  }
  // The id allocator recycles numbers. Copy the occupant token the spawn just
  // stamped; omit it when the body has none so a tokenless self stays tokenless.
  const cadence = mothlightGunCadence(state, entity);
  if (cadence) self.mothlightGunCadence = cadence;
  const generation = entity.occupantGeneration;
  if (generation != null && generation !== '') self.occupantGeneration = generation;
  return freeze(self);
}

/**
 * The fastest projectile speed among mounts whose barrels follow the ship's aim angle
 * (fireDiscipline.mountFollowsAimAngle). This is the speed the doctrine corridor must forecast
 * with — turret/homing/deploy mounts solve their own directions and never fly a committed line.
 * Null when no aim-following mount carries a usable speed; the doctrine falls back to a nominal.
 */
function bestAimProjectileSpeed(weapons) {
  let best = 0;
  for (const w of weapons || []) {
    if (!mountFollowsAimAngle(w)) continue;
    const s = w && w.projSpeed;
    if (Number.isFinite(s) && s > best) best = s;
  }
  return best > 0 ? best : null;
}

// T8 — a named ace that remembers a bungee/slingshot/ram player is authorized ONE head-on ram pass
// per return, whatever its mass band, when it carries the `ram-plate` gimmick. aceMemory arms the
// record (`data.acePass`), speaks the telegraph, and stamps the window; this only reads it, so the
// pass opens one beat after the bark and closes on its own. The impact itself is the ordinary
// collision path — mass and momentum decide, no damage constant lives here.
function acePassAuthorization(state, entity, ai, activity) {
  const data = entity && entity.data;
  const pass = data && data.acePass;
  if (!pass || pass.state !== 'telegraphed') return false;
  if (data.gimmickTag !== 'ram-plate' || !data.styleKit || data.styleKit.style !== 'ram') return false;
  const tick = state && Number.isFinite(state.tick) ? state.tick : 0;
  if (!(tick >= pass.authorizedAtTick && tick <= pass.untilTick)) return false;
  return !!ai && ai.passive !== true
    && ai.sanctuaryWithdrawn !== true
    && !!activity && activity.kind === 'attack_run'
    && !String(activity.reason || '').includes('station_jurisdiction');
}

function explicitRamAuthorization(entity, ai, activity, bands) {
  const intent = entity && entity.data && entity.data.intent || {};
  const trigger = String(ai && ai.engagementTrigger || '');
  const telegraph = String(ai && ai.approachTelegraph || '');
  const activityReason = String(activity && activity.reason || '');
  const heavyEnough = bands && (bands.operationalMassBand === 'heavy' || bands.operationalMassBand === 'capital');
  return intent.ramPlate === true
    && heavyEnough
    && ai && ai.passive !== true
    && ai.sanctuaryWithdrawn !== true
    && activity && activity.kind === 'attack_run'
    && !activityReason.includes('station_jurisdiction')
    && trigger.length > 0 && trigger !== 'demand_pending'
    && telegraph.length > 0;
}

// Massline cloak perception gate (Wave M2 §4.2). True when the cloak runtime is active and the
// observing entity sits OUTSIDE the player's live detection radius — and false while a scanner
// pulse has the cloak burned open (revealUntil). The predicate itself lives in cloak.js
// (cloakHidesEntityFrom) so contacts, weapon locks, and seekers share one rule for the player
// and for cloaked NPCs alike. Exported for check:massline2 (the perception promise is
// contract-tested directly).
export function cloakHidesPlayerFrom(state, self, player) {
  return cloakHidesEntityFrom(state, self, player);
}

// --- Cloak contact-fade ledger --------------------------------------------------------------
// When an established contact goes dark, the sensor frame keeps reporting a GHOST: the last real
// fix dead-reckoned along its last velocity, flagged visible:false with confidence bleeding
// toward the perception floor. PerceptionMemory (read-only) then does the rest — the ghost stays
// out of doctrine reselection (visible===true required), keeps a directive's stale targetId
// resolvable for a couple of seconds, and drops out of snapshots the tick our emitted confidence
// crosses below its 0.08 floor. The ledger lives on state.massline2.cloakTracks: sim-runtime
// truth, never serialized, cleared by cloak.newGame.
const CLOAK_CONTACT_FADE_S = 2.0;   // an established contact goes dark over this window
const CLOAK_TRACK_STALE_S = 30;     // ledger hygiene horizon — far past any tactical need
const CLOAK_TRACK_OBSERVER_CAP = 128;
const CLOAK_TRACK_TARGET_CAP = 64;

function cloakTrackLedger(state) {
  const root = state.massline2 || (state.massline2 = {});
  return root.cloakTracks || (root.cloakTracks = new Map());
}

/** Record the live fix for a cloak-capable contact — the seed the ghost fades from. */
function observerTracks(state, selfId, now) {
  const ledger = cloakTrackLedger(state);
  let tracks = ledger.get(selfId);
  if (!tracks) {
    if (ledger.size >= CLOAK_TRACK_OBSERVER_CAP) pruneCloakTrackLedger(ledger, now);
    tracks = new Map();
    ledger.set(selfId, tracks);
  }
  return tracks;
}

function noteCloakTrackSeen(tracks, targetId, x, z, vx, vz, confidence, now, swept) {
  let track = tracks.get(targetId);
  if (!track) {
    // A complete sweep leaves only current fixes. Subsequent sightings in
    // this observation can only refresh or add more at the same sim time.
    if (!swept && tracks.size >= CLOAK_TRACK_TARGET_CAP) swept = pruneCloakTrackMap(tracks, now);
    track = {
      x: 0, z: 0, vx: 0, vz: 0,
      conf: 1, seenAt: -Infinity,
      hideStart: -1, lost: false, fadedEmitted: false,
    };
    tracks.set(targetId, track);
  }
  track.x = x;
  track.z = z;
  track.vx = vx;
  track.vz = vz;
  track.conf = Number.isFinite(confidence) ? confidence : 1;
  track.seenAt = now;
  track.hideStart = -1;
  track.lost = false;
  track.fadedEmitted = false;
  return swept;
}

/**
 * While a cloak-hidden target's ghost still has life in it, emit a stale-track contact: the last
 * fix drifting on its last velocity, visible:false, confidence decaying linearly to zero. When
 * the fade completes we stop emitting — the memory record then ages out and deletes itself, and
 * 'cloak:faded' fires once so audio/VFX/UI lanes can mark the moment a ship truly went dark.
 */
function emitCloakFadeContact(state, self, other, kind, now, attachmentIndex, freeze, out, records, cacheOwner) {
  const selfId = self && self.id;
  const targetId = other && other.id;
  if (selfId == null || targetId == null) return;
  const track = state.massline2?.cloakTracks?.get(selfId)?.get(targetId);
  // No stored fix (never actually seen, e.g. cloaked before first detection) or already faded:
  // the contact is simply absent — no ghost appears out of thin air.
  if (!track || !Number.isFinite(track.seenAt) || track.lost) return;
  if (track.hideStart < 0) {
    // Anchor the bleed at the true go-dark moment when the cloak runtime stamps one and this
    // observer has not sighted the ship since (a sighting newer than the engage means the hull
    // was still inside the ring — the read itself is then the honest mark). First hidden read
    // stays the fallback; a lazy sensor cadence must not stretch the fade past its window.
    const rt = cloakRuntimeFor(state, other);
    const engagedAt = rt && Number.isFinite(rt.engagedAt) ? rt.engagedAt : -Infinity;
    track.hideStart = (engagedAt > track.seenAt && engagedAt <= now) ? engagedAt : now;
  }
  const age = Math.max(0, now - track.hideStart);
  const fraction = 1 - age / CLOAK_CONTACT_FADE_S;
  if (fraction <= 0) {
    track.lost = true;
    if (!track.fadedEmitted) {
      track.fadedEmitted = true;
      const bus = cacheOwner && cacheOwner.bus;
      if (bus && typeof bus.emit === 'function') {
        bus.emit('cloak:faded', { observerId: selfId, targetId, simTime: now });
        return true;
      }
    }
    return;
  }
  const confidence = Math.max(0, track.conf * fraction);
  const hostile = isHostileForAI(state, self, other);
  const base = cacheOwner._contactBaseFor(other, attachmentIndex, kind);
  const ghost = writeContact(out, records, base, other, confidence, hostile);
  ghost.pos = freeze({ x: track.x + track.vx * age, z: track.z + track.vz * age });
  ghost.vel = freeze({ x: track.vx, z: track.vz });
  ghost.visible = false;
}

function pruneCloakTrackMap(tracks, now) {
  for (const [key, track] of tracks) {
    if (track.lost || now - track.seenAt > CLOAK_TRACK_STALE_S) tracks.delete(key);
    if (tracks.size <= CLOAK_TRACK_TARGET_CAP) return false;
  }
  return true;
}

function pruneCloakTrackLedger(ledger, now) {
  for (const [observerId, tracks] of ledger) {
    let fresh = false;
    for (const track of tracks.values()) {
      if (!track.lost && now - track.seenAt <= CLOAK_TRACK_STALE_S) { fresh = true; break; }
    }
    if (!fresh) ledger.delete(observerId);
    if (ledger.size <= CLOAK_TRACK_OBSERVER_CAP) return;
  }
}

// Entity observations own their slots. Tether contacts are appended separately.
function writeContact(out, records, base, target, confidence, hostile, index = out.length, sighting = null) {
  const threat = !hostile ? 0 : sighting ? (sighting.threat ??= threatFor(target)) : threatFor(target);
  const contact = records
    ? records[index] ??= Object.defineProperty({}, POOLED_SENSOR_CONTACT, { value: true })
    : {};
  copySensorContactFields(contact, base, confidence, threat, hostile);
  out[index] = contact;
  return contact;
}

function hasActiveCloakRuntime(state, other) {
  return cloakRuntimeFor(state, other)?.active === true;
}

function invalidateSensorBatch(batch) {
  batch.dirty = true;
  batch.ready = false;
  batch.pilotFixReady = false;
  for (const wing of batch.sensorWings) wing.clear();
  batch.sensorWings.length = 0;
}

function contactIndex(contacts, id) {
  for (let i = 0; i < contacts.length; i++) if (contacts[i].id === id) return i;
  return -1;
}

// A reported fix overrides only pose and visibility. Project the target itself
// instead of cloning every component and reading every transform accessor.
function writeShipReport(state, self, target, fix, attachmentIndex, freeze, out, records) {
  const hostile = isHostileForAI(state, self, target);
  const pose = fix && { x: fix.x, z: fix.z, vx: 0, vz: 0 };
  const base = buildContactBase(state, target, combatRuntimeFor(state, target.id),
    attachmentIndex, ContactKind.SHIP, freeze, null, pose);
  const track = writeContact(out, records, base, target, fix ? REPORTED_TRACK_CONFIDENCE : 1, hostile);
  if (fix) track.visible = false;
}

function targetCandidate(body) {
  return body.type === 'ship' || body.type === 'drone' || body.data?.swarmFortify?.schemaVersion === 1;
}

function observerCandidates(state, self, range, shipsOnly, checkFades, out) {
  // A live fade may emit and reclassify later bodies, so keep their full order.
  if (checkFades) return queryStepRadius(state, self.pos, paddedSensorRadius(range, stepSpatialCellSize(state)), out);
  if (!shipsOnly) return queryStepRadius(state, self.pos, range, out);
  gatherStepNonProjectiles(state, self.pos, range, out);
  let count = 0;
  for (const body of out) if (targetCandidate(body)) out[count++] = body;
  out.length = count;
  return orderStepBodies(state, out);
}

// While the player's cloak is down every observer gets the same live fix and
// the shared refresh (seePlayer) only needs to run once per clean batch.
// A cloaked pilot keeps the per-observer call, as does a discarded batch.
function pilotFixForBatch(state, self, pilot, batch) {
  if (!batch || batch.dirty || cloakRuntimeFor(state, pilot)?.active === true) {
    return playerFixFor(state, self, PILOT_FIX_SCRATCH);
  }
  if (!batch.pilotFixReady) {
    batch.pilotFixReady = true;
    return playerFixFor(state, self, batch.pilotFix);
  }
  return batch.pilotFix;
}

function entityContacts(state, self, range, confidenceScale, attachmentIndex, freeze, cacheOwner, row, hazardRange) {
  const out = row?.contacts || [];
  out.length = 0;
  const records = row?.contactRecords;
  const dressingBatch = row?.dressingBatch;
  let wing = dressingBatch && !dressingBatch.dirty ? row.request.wing : null;
  // A populated ledger is normal even with no cloaks. Only an established
  // ghost can make the padded annulus visible to an individual observer.
  let checkFades = wing ? wing.outsideCloak : hasTrackedCloak(state, self.id);
  const reads = row?.request.reads ?? SensorReads.ALL;
  const shipsOnly = reads !== SensorReads.ALL;
  const candidates = wing ? row.request.out : observerCandidates(state, self, range,
    shipsOnly, checkFades, cacheOwner._sensorCandidateScratch);
  const rangeSq = range * range;
  // An established fix outside the detection ring becomes a fading ghost.
  // Targeting sees the last observed trajectory, never the hidden live pose.
  const cloakNow = cloakTimeS(state);
  const selfX = finite(self.pos && self.pos.x);
  const selfZ = finite(self.pos && self.pos.z);
  // Smaller sectors deliver ghosts beyond the padded footprint last, in track order.
  const fadeRadius = wing && dressingBatch.localFades ? paddedSensorRadius(range, stepSpatialCellSize(state)) : Infinity;
  const fadeSq = fadeRadius * fadeRadius;
  const rows = cacheOwner._contactRows;
  const sightings = wing && (shipsOnly && !wing.shipsOnly ? wing.targets : wing.sightings);
  const neutralTeam = wing && unopposedTeam(self);
  let seenTracks, swept = false;
  for (let i = 0; i < (wing ? sightings.length : candidates.length); i++) {
    const sighting = wing ? sightings[i] : null;
    const ci = sighting ? sighting.index : i;
    const other = candidates[ci];
    if (!other || other === self || !other.alive) continue;
    const kind = sighting ? sighting.kind : contactKindFor(other);
    if (!kind) continue;
    // A lone observer has no wing to hold motion. Use one borrowed sample
    // for range, the cloak ledger and the immutable fix sent to memory.
    const sample = sighting || cacheOwner._singleSighting;
    if (!sighting) {
      const pos = other.pos;
      sample.x = finite(pos?.x);
      sample.z = finite(pos?.z);
      sample.vx = undefined;
    }
    const { x, z } = sample;
    const dx = selfX - x, dz = selfZ - z;
    const distanceSq = dx * dx + dz * dz;
    const outOfRange = distanceSq > rangeSq;
    // Shared spatial supersets include distant bodies. Only an active cloak can
    // still emit an established ghost outside sensor range; preserve that path.
    const cloaked = sighting ? sighting.cloaked : hasActiveCloakRuntime(state, other);
    // A small sector also has a per-pilot footprint. A cloak inside the
    // wing but outside this pilot's disc belongs at the end, in ledger order.
    if (cloaked && distanceSq > fadeSq) checkFades = true;
    if (cloaked && distanceSq <= fadeSq && cloakHidesEntityFrom(state, self, other)) {
      // A fade can mark an existing fix lost and synchronously run listeners.
      swept = false;
      const dispatched = emitCloakFadeContact(state, self, other, kind, cloakNow, attachmentIndex, freeze, out, records, cacheOwner);
      if (dispatched && dressingBatch) {
        // A newly engaged cloak can appear without an entry in activeCloaks.
        // Resume after this body in id order even on the compact query path.
        if (wing && !dressingBatch.activeCloaks.length) {
          candidates.sort(compareSensorBodyIds);
          i = candidates.indexOf(other);
        } else i = ci;
        invalidateSensorBatch(dressingBatch);
        seenTracks = wing = null;
      }
      continue;
    }
    if (outOfRange || (shipsOnly && kind !== ContactKind.SHIP
        && !(kind === ContactKind.OBJECTIVE && other.data?.swarmFortify?.schemaVersion === 1))) continue;
    // A wing's coarse horizon still needs this observer's exact clearance.
    if (kind === ContactKind.HAZARD) {
      const hazardRadius = hazardRange + (sighting ? sighting.radius : positive(other.radius, 0));
      if (distanceSq > hazardRadius * hazardRadius) {
        if (cacheOwner && cacheOwner._diag) cacheOwner._diag.hazardContactsSkipped++;
        continue;
      }
    }
    const confidence = confidenceFor(Math.sqrt(distanceSq), range, confidenceScale);
    // Even a friendly contact can go dark or become hostile on the next tick.
    // Keep every observation in the cloak ledger before reducing the attack view.
    if (kind === ContactKind.SHIP && self.id != null && other.id != null) {
      seenTracks ??= observerTracks(state, self.id, cloakNow);
      // A packed velocity can cross the transform accessor for every pilot.
      // Sample it on first use. Only the observer's memory survives the turn.
      if (sample.vx === undefined) {
        const vel = other.vel;
        sample.vx = finite(vel?.x);
        sample.vz = finite(vel?.z);
      }
      swept = noteCloakTrackSeen(seenTracks, other.id, x, z, sample.vx, sample.vz, confidence, cloakNow, swept);
    }
    const hostile = sighting
      ? projectedHostility(state, self, other, neutralTeam, sighting.neutralTeam)
      : isHostileForAI(state, self, other);
    if (reads === SensorReads.HOSTILES && !hostile) continue;
    let base = sighting?.base;
    if (!base) {
      const row = rows.get(other);
      if (row && row.tick === state.tick && row.generation === other.occupantGeneration
          && row.base.id === other.id && row.base.kind === kind) base = row.base;
      else base = cacheOwner._contactBaseFor(other, attachmentIndex, kind, row || null, sample);
      if (sighting) sighting.base = base;
    }
    writeContact(out, records, base, other, confidence, hostile, out.length, sighting);
  }
  // The spatial footprint can no longer contain a ship that has moved away. Its
  // established fix still fades even after the live hull leaves the broad phase.
  const tracks = (checkFades || dressingBatch?.dirty) && state.massline2?.cloakTracks?.get(self.id);
  if (tracks) {
    for (const [targetId, track] of tracks) {
      if (track.lost) continue;
      const other = getEntity(state, targetId);
      if (!other?.alive || !hasActiveCloakRuntime(state, other)) continue;
      if (candidates.includes(other)) {
        if (fadeSq === Infinity) continue;
        const dx = selfX - finite(other.pos?.x), dz = selfZ - finite(other.pos?.z);
        if (dx * dx + dz * dz <= fadeSq) continue;
      }
      if (!cloakHidesEntityFrom(state, self, other)) continue;
      const kind = contactKindFor(other);
      if (!kind) continue;
      const dispatched = emitCloakFadeContact(state, self, other, kind, cloakNow, attachmentIndex, freeze, out, records, cacheOwner);
      if (dispatched && dressingBatch) invalidateSensorBatch(dressingBatch);
    }
  }
  // The Crucible pilot is the cohort's broadcast objective. Track that one ship beyond
  // ordinary sensor range so boosting creates a chase, not abandoned enemies. Cloaking
  // still breaks the lock; weapon range and the final firing authority stay unchanged.
  const pilot = self.data?.runCohort === 'survival' && self.data?.ai?.forcePlayerTarget
    ? getEntity(state, state.playerId) : null;
  // One rule with the pack brain (src/ai/playerAwareness.js): the shared awareness fix decides
  // whether this hull still sees a cloaked pilot (reaction window, reveals, the Swarm timeout).
  // Seen: the live track, replacing a fade ghost if the gate left one. Not seen: a reported track
  // at the last known position — the hull flies there and searches; fire still needs a sighting.
  if (pilot?.alive) {
    const fix = pilotFixForBatch(state, self, pilot, dressingBatch);
    const existing = contactIndex(out, pilot.id);
    if (fix.seen && (existing < 0 || out[existing].visible === false)) {
      const hostile = isHostileForAI(state, self, pilot);
      const base = cacheOwner._contactBaseFor(pilot, attachmentIndex, ContactKind.SHIP);
      writeContact(out, records, base, pilot, 1, hostile, existing < 0 ? out.length : existing);
    } else if (!fix.seen && existing < 0) {
      writeShipReport(state, self, pilot, fix, attachmentIndex, freeze, out, records);
    }
  }
  // A dispatch snapshot is a last known position. A live sighting always wins.
  const selfAi = (self.data && self.data.ai) || self.ai || {};
  const securityTargetId = selfAi.securityTargetId;
  const offender = securityTargetId != null ? getEntity(state, securityTargetId) : null;
  if (offender && offender.alive && contactIndex(out, offender.id) < 0
    && !cloakHidesPlayerFrom(state, self, offender)) {
    const snap = selfAi.securityTargetPos;
    const fix = snap && Number.isFinite(Number(snap.x)) && Number.isFinite(Number(snap.z))
      ? { x: Number(snap.x), z: Number(snap.z) } : null;
    writeShipReport(state, self, offender, fix, attachmentIndex, freeze, out, records);
  }
  // A distant assignment tells a squad where to go. Fire still needs a sighting.
  const assignedTargetId = authoritativeAssignmentTargetId(selfAi.activity);
  const assigned = assignedTargetId != null && assignedTargetId !== self.id
    ? getEntity(state, assignedTargetId) : null;
  const assignedKind = assigned ? contactKindFor(assigned) : null;
  const fortifyObjective = assignedKind === ContactKind.OBJECTIVE
    && assigned?.data?.swarmFortify?.schemaVersion === 1;
  if (assigned && assigned.alive && (assignedKind === ContactKind.SHIP || fortifyObjective)
    && contactIndex(out, assigned.id) < 0 && !cloakHidesPlayerFrom(state, self, assigned)) {
    const hostile = isHostileForAI(state, self, assigned);
    const base = cacheOwner._contactBaseFor(assigned, attachmentIndex, assignedKind);
    writeContact(out, records, base, assigned, REPORTED_TRACK_CONFIDENCE, hostile).visible = false;
  }
  // Only a warm, in-range lure emits a signature.
  const towedLure = towedLureContactFor(state, self, state.player?.tether, state.player?.strange?.lit);
  if (towedLure && towedLure.alive !== false && towedLure.pos
    && contactIndex(out, towedLure.id) < 0) {
    const dxl = finite(self.pos && self.pos.x) - finite(towedLure.pos && towedLure.pos.x);
    const dzl = finite(self.pos && self.pos.z) - finite(towedLure.pos && towedLure.pos.z);
    const lureDistanceSq = dxl * dxl + dzl * dzl;
    if (lureDistanceSq <= rangeSq) {
      const base = cacheOwner._contactBaseFor(towedLure, attachmentIndex, ContactKind.OBJECTIVE);
      const hostile = isHostileForAI(state, self, towedLure);
      const confidence = confidenceFor(Math.sqrt(lureDistanceSq), range, confidenceScale);
      writeContact(out, records, base, towedLure, confidence, hostile);
    }
  }
  return out;
}

const WELL_OBSTACLE_TAGS = Object.freeze(['solid', 'field_well']);

function appendWellObstacles(state, observer, range, contacts, freeze) {
  const data = observer.data || {};
  if (data.silhouette !== 'corsair_blade' && observer.silhouette !== 'corsair_blade'
    && data.ai?.combatDoctrineId !== 'interceptor_flyby'
    && !data.aceId && !data.aceMemory?.aceId && !data.ai?.aceId) return;
  const active = state.fields?.active;
  const wells = active?.length ? active : state.fields?.snapshot || [];
  for (let i = 0; i < wells.length; i++) {
    const well = wells[i];
    if (!well || well.kind !== 'well' || well.alive === false
      || (well.ownerId != null && well.ownerId !== state.playerId)) continue;
    const center = well.center || well;
    if (!Number.isFinite(center.x) || !Number.isFinite(center.z) || !(well.radius > 0)
      || Math.hypot(center.x - observer.pos.x, center.z - observer.pos.z) > range) continue;
    contacts.push(freeze({ id: `well:${well.id ?? i}`, kind: ContactKind.WAYPOINT,
      tags: WELL_OBSTACLE_TAGS, pos: freeze({ x: center.x, z: center.z }),
      vel: freeze({ x: 0, z: 0 }), radius: well.radius, planarRadius: well.radius,
      alive: true, valid: true, visible: true, hostile: false, threat: 0, confidence: 1, team: null }));
  }
}

const COLD_DRESSING_CONTACT_CACHE = new WeakMap();

// Cold fixed dressing is not a combat target or entity-index member. Add only its
// physical footprint to navigation, keeping threat, cloak and target selection unchanged.
function admitWingObstacle(wing, row, radius, index) {
  if (!wing.center || !(radius > 0)) return;
  const dx = row.pos.x - wing.center.x, dz = row.pos.z - wing.center.z;
  const reach = wing.reach + radius + 1e-6;
  if (dx * dx + dz * dz <= reach * reach) wing.obstacles.push(index);
}

function appendDressingObstacles(state, observer, range, contacts, attachmentIndex, freeze, sensor) {
  const batch = sensor?.dressingBatch;
  const wing = batch && !batch.dirty ? sensor.request.wing : null;
  let rows = batch?.rows;
  // A dressing revision mid-batch (a synchronous fade listener can rebuild
  // cover) invalidates the admitted rows, radii and wing obstacle lists.
  if (batch && batch.ready && batch.dressingVersion !== state.world?.dressing?.version) batch.ready = false;
  if (!batch || !batch.ready) {
    const admitted = currentSolidDressingRows(state);
    if (batch) {
      rows.length = admitted.length;
      batch.radii.length = admitted.length;
      const wings = wing ? batch.sensorWings : null;
      if (wings) for (const groupWing of wings) groupWing.obstacles.length = 0;
      for (let index = 0; index < admitted.length; index++) {
        const row = admitted[index];
        rows[index] = row;
        const radius = batch.radii[index] = physicalObstacleRadius(row);
        // Each group bound contains its observers' hazard horizons. Preserve
        // source order and still test the exact circle at the observer.
        if (wings) for (const groupWing of wings) admitWingObstacle(groupWing, row, radius, index);
      }
      batch.dressingVersion = state.world?.dressing?.version;
      batch.ready = true;
    } else rows = admitted;
  }
  if (!rows || rows.length === 0) return;
  const obsX = observer.pos.x;
  const obsZ = observer.pos.z;
  const obsId = observer.id;
  const nearby = wing?.obstacles;
  const count = nearby ? nearby.length : rows.length;
  let seen;
  for (let i = 0; i < count; i++) {
    const ri = nearby ? nearby[i] : i;
    const row = rows[ri];
    if (!row || row.id === obsId) continue;
    const radius = batch ? batch.radii[ri] : physicalObstacleRadius(row);
    if (!(radius > 0)) continue;
    const dx = row.pos.x - obsX, dz = row.pos.z - obsZ;
    const maxD = range + radius;
    if (dx * dx + dz * dz > maxD * maxD) continue;
    // A cold row and a live contact may name the same solid. Build the
    // membership index only if a row actually enters this observer's range.
    if (!seen) {
      seen = sensor ? (sensor.obstacleIds ??= new Set()) : new Set();
      seen.clear();
      for (const contact of contacts) seen.add(contact.id);
    }
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    const reusable = freeze === identity && !attachmentIndex.byEntity.has(row.id);
    const cached = reusable && COLD_DRESSING_CONTACT_CACHE.get(row);
    const x = finite(row.pos.x), z = finite(row.pos.z);
    if (cached && cached.radius === radius && cached.mass === row.mass && cached.dataRef === row.data
      && cached.x === x && cached.z === z) {
      contacts.push(cached.contact);
      continue;
    }
    const base = buildContactBase(state, row, null, attachmentIndex, ContactKind.HAZARD, freeze, null);
    const contact = { ...base, radius, planarRadius: radius, team: null, targetId: null,
      objectiveValue: 0, fortifyTarget: false, tags: COLD_DRESSING_TAGS, confidence: 1, threat: 0, hostile: false };
    if (reusable) COLD_DRESSING_CONTACT_CACHE.set(row, { radius, mass: row.mass, dataRef: row.data, x, z, contact });
    contacts.push(contact);
  }
}

function contactVector(previous, x, z, freeze) {
  return previous && previous.x === x && previous.z === z ? previous : freeze({ x, z });
}

function buildContactBase(state, other, runtime, attachmentIndex, kind, freeze, row = null, sighting = null) {
  const contact = row?.base || { alive: true, valid: true, visible: true, exposed: false, ownedBySelf: false };
  const store = kind === ContactKind.PROJECTILE ? projectileStoreFor(state) : null;
  const slot = store ? store.boundSlot(other) : -1;
  const data = other.data;
  const capabilities = runtime?.capabilities;
  const weapons = data?.weapons;
  const armed = !!(Array.isArray(weapons) && weapons.length);
  const id = other.id, type = other.type, mass = other.mass;
  const solid = other.collides, faction = other.factionId;
  const disabled = isDisabled(runtime, other);
  const tethered = attachmentIndex.byEntity.has(id);
  // Only tag sets need capability enumeration and sorting. Changing the aim,
  // damage or velocity cannot invalidate the hull's faction and equipment.
  if (!row?.base || row.capabilities !== capabilities || row.armed !== armed
      || row.collides !== solid || row.faction !== faction
      || contact.disabled !== disabled || id === state.playerId) {
    contact.tags = tagsFor(solid, armed, faction, capabilities);
    if (row) {
      row.capabilities = capabilities;
      row.armed = armed;
      row.collides = solid;
      row.faction = faction;
    }
  }
  // Vectors escape into perception memory. Replace a moving fix, never edit
  // coordinates already observed by a pilot whose next turn has not arrived.
  const pos = sighting || other.pos;
  contact.pos = contactVector(contact.pos, finite(pos?.x), finite(pos?.z), freeze);
  if (sighting?.vx !== undefined) {
    contact.vel = contactVector(contact.vel, sighting.vx, sighting.vz, freeze);
  } else {
    const vel = other.vel;
    contact.vel = contactVector(contact.vel, finite(vel?.x), finite(vel?.z), freeze);
  }
  contact.id = id;
  contact.kind = kind;
  contact.team = (slot >= 0 ? store.team[slot] : other.team) ?? null;
  const role = data?.scenarioRole || data?.role || data?.archetype;
  contact.classification = role ? String(role) : type === 'ship' && faction
    ? faction + '_ship' : String(type || 'unknown');
  contact.radius = positive(slot >= 0 ? store.radius[slot] : other.radius, 0);
  contact.planarRadius = slot >= 0 ? contact.radius : steeringPlanarRadius(other);
  const combat = data?.combat;
  contact.targetId = combat ? combat.targetId : null;
  contact.ownerId = (slot >= 0 ? store.owner[slot] : other.ownerId) ?? null;
  contact.disabled = disabled;
  contact.tumbling = readRuntimeTumbleStatus(runtime) !== null;
  contact.tethered = tethered;
  contact.objectiveValue = type === 'pickup' ? 0.7 : Math.max(0, finite(data?.objectiveValue));
  contact.fortifyTarget = data?.swarmFortify?.schemaVersion === 1;
  if (!row?.base || row.mass !== mass) {
    contact.massClass = Math.max(1, Math.round(Math.log2(positive(mass, 1) + 1)));
    if (row) row.mass = mass;
  }
  return writeOperationalBands(contact, state, other, tethered, disabled, data, mass);
}

function appendAttachmentContacts(state, self, range, confidenceScale, attachments, freeze, out, batch) {
  if (!attachments.length) return;
  // One geometry sample per line per synchronous batch. Range, allegiance and
  // the owner's release options still belong to the individual observer.
  const views = batch && !batch.dirty ? batch.tetherViews : null;
  for (let i = 0; i < attachments.length; i++) {
    const attachment = attachments[i];
    let view = views?.[i];
    if (view === undefined) {
      const owner = getEntity(state, attachment.ownerId);
      const target = getEntity(state, attachment.targetId);
      view = owner && target ? { owner, target, pos: freeze(midpoint(owner.pos, target.pos)),
        vel: null, owned: null, foreign: null } : null;
      if (views) views[i] = view;
    }
    if (!view) continue;
    const { owner, target, pos } = view;
    const ownedBySelf = attachment.ownerId === self.id;
    const endpointVisible = ownedBySelf || attachment.targetId === self.id;
    const distance = endpointVisible ? 0 : distance2(self.pos, pos);
    if (distance > range && !endpointVisible) continue;
    if (!view.vel) {
      view.vel = freeze(relativeVelocity(owner, target));
      const slack = positive(attachment.restLength, 0) - distance2(owner.pos, target.pos) >= 6;
      const def = ATTACHMENT_DEF_BY_ID.get(attachment.defId) || null;
      const foreign = automaticMasslineBreakAllowed(def, owner, target) ? HOSTILE_TETHER_TAGS : LOCKED_TETHER_TAGS;
      view.owned = slack ? OWNED_TETHER_TAGS.slack : OWNED_TETHER_TAGS.taut;
      view.foreign = slack ? foreign.slack : foreign.taut;
    }
    const hostile = isHostileForAI(state, self, ownedBySelf ? target : owner);
    out.push({
      id: attachment.id,
      kind: ContactKind.TETHER,
      team: owner.team == null ? null : owner.team,
      classification: attachment.defId || 'massline',
      pos, vel: view.vel,
      radius: 2,
      alive: true,
      valid: true,
      visible: true,
      confidence: endpointVisible ? 1 : confidenceFor(distance, range, confidenceScale),
      hostile,
      threat: hostile ? 0.85 : 0.25,
      targetId: attachment.targetId,
      ownerId: attachment.ownerId,
      attachmentId: attachment.id,
      sourceSocketId: attachment.sourceSocketId || null,
      targetSocketId: attachment.targetSocketId || null,
      exposed: ownedBySelf,
      tethered: endpointVisible,
      disabled: false,
      ownedBySelf,
      objectiveValue: 0,
      massClass: 1,
      operationalMassBand: 'light',
      mobilityBand: 'low',
      cargoBand: 'empty',
      tetherabilityBand: 'poor',
      tags: ownedBySelf ? view.owned : view.foreign,
    });
  }
}

// Trace entries survive many sensor turns. Reuse their immutable sensor
// values, while each turn owns a fresh ordered list for each affected pilot.
const EVENT_READS = new WeakMap();

function recentSensorEvents(receipts, tick, id) {
  const events = id == null ? null : receipts?.byTarget.get(id)?.events;
  if (!events) return EMPTY_ATTACHMENTS;
  let out = null;
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event.seq < receipts.first) break;
    if (event.seq >= receipts.next) continue;
    const age = tick - (Number.isInteger(event.tick) ? event.tick : tick);
    if (age < 0 || age > RECENT_EVENT_TICKS) continue;
    const damage = event.kind === 'damage.routed';
    const type = damage ? 'damage_received' : 'subsystem_disabled';
    const sourceId = damage ? event.actorId ?? null : null;
    const magnitude = damage ? finite(event.applied, 0) : 1;
    const tag = damage ? 'combat' : String(event.subsystemId || 'unknown');
    let read = EVENT_READS.get(event);
    if (!read || read.type !== type || read.sourceId !== sourceId || read.targetId !== event.targetId
        || !Object.is(read.magnitude, magnitude) || read.tags[0] !== tag) {
      read = Object.freeze({ type, sourceId, targetId: event.targetId, magnitude, tags: Object.freeze([tag]) });
      EVENT_READS.set(event, read);
    }
    (out ??= []).push(read);
    if (out.length === 12) break;
  }
  return out ? out.reverse() : EMPTY_ATTACHMENTS;
}

function normalizeManeuverRequest(request, fallbackTick) {
  if (request && request[NORMALIZED_THRUSTER_REQUEST_FLAG] === true && request.tick === fallbackTick) return request;
  const forceLocal = request.forceLocal || {};
  return Object.freeze({
    version: AI_CONTRACT_VERSION,
    entityId: request.entityId,
    tick: Number.isInteger(request.tick) ? request.tick : fallbackTick,
    kind: String(request.kind || 'hold'),
    forceLocal: Object.freeze({
      forward: clamp(finite(forceLocal.forward), -1, 1),
      right: clamp(finite(forceLocal.right), -1, 1),
    }),
    torqueYaw: clamp(finite(request.torqueYaw), -1, 1),
    boost: !!request.boost,
    brake: !!request.brake,
    targetHeading: wrapAngle(finite(request.targetHeading)),
    horizonTicks: clamp(Number.isInteger(request.horizonTicks) ? request.horizonTicks : 30, 1, 240),
    trajectory: Object.freeze(Array.isArray(request.trajectory) ? request.trajectory.slice(0, 8).map((point) => Object.freeze({
      x: finite(point && point.x),
      z: finite(point && point.z),
      tick: Number.isInteger(point && point.tick) ? point.tick : fallbackTick,
    })) : []),
    reason: String(request.reason || 'no_reason'),
    // The plan's steering goal survives a rebuild.
    ...(request.goal ? { goal: request.goal } : null),
  });
}

function matchesCapabilityFlags(previous, base) {
  if (!base) return previous.flagCount === 0;
  let count = 0;
  for (const name in base) {
    if (!Object.hasOwn(base, name)) continue;
    if (previous.flags[name] !== (base[name] !== false)) return false;
    count++;
  }
  return count === previous.flagCount;
}

function capabilitiesFor(flags, authored, weaponMask, role) {
  const out = new Set();
  const add = (capability) => {
    if (typeof capability !== 'string') return;
    const dependencies = CAPABILITY_DEPENDENCIES[capability];
    if (Array.isArray(dependencies)) {
      for (const dependency of dependencies) if (flags[dependency] === false) return;
    } else if (flags[capability] === false) return;
    out.add(capability);
  };
  for (const name in flags) if (flags[name]) out.add(name);
  for (const capability of authored) add(capability);
  if (weaponMask & 1) add('ranged');
  if (weaponMask & 2) add('disable');
  if (role.includes('sniper')) add('ranged');
  if (role.includes('tug')) add('tug');
  if (role.includes('thief')) add('steal');
  if (role.includes('screen')) add('screen');
  if (role.includes('support')) add('disable');
  return [...out].sort();
}

const _fractionIds = [];
const _fractionValues = [];

// Reads each subsystem once. Returns the previous row when it holds the same
// subsystems in the same order at the same health.
function sampleSubsystemFractions(subsystems, previous) {
  let count = 0, changed = !previous;
  for (const id in subsystems) {
    if (!Object.hasOwn(subsystems, id)) continue;
    const subsystem = subsystems[id];
    const value = fraction(subsystem.health, subsystem.maxHealth, 1);
    changed ||= previous.keys[count] !== id || !Object.is(previous.value[id], value);
    _fractionIds[count] = id;
    _fractionValues[count++] = value;
  }
  if (!changed && count === previous.keys.length) return previous;
  const keys = _fractionIds.slice(0, count);
  let value = EMPTY_SUBSYSTEM_FRACTIONS;
  if (count) {
    value = {};
    for (let i = 0; i < count; i++) value[keys[i]] = _fractionValues[i];
    Object.freeze(value);
  }
  return { pass: 0, keys, value };
}

function tagsFor(solid, armed, factionId, capabilities) {
  if (!capabilities && solid === true && !factionId) return SOLID_TAGS;
  const faction = factionId ? String(factionId) : null;
  const tags = [];
  if (solid) tags.push('solid');
  if (armed) tags.push('armed');
  if (faction !== null && (!solid || faction !== 'solid') && (!armed || faction !== 'armed')) {
    tags.push(faction);
  }
  if (capabilities) {
    // Own capability keys are unique. Only the solid, armed and faction tags can overlap them.
    for (const capability of Object.keys(capabilities)) {
      if (capabilities[capability] !== false && capability !== faction
        && (!solid || capability !== 'solid') && (!armed || capability !== 'armed')) {
        tags.push(capability);
      }
    }
  }
  return Object.freeze(tags.sort());
}

function paddedSensorRadius(range, cell) {
  return Math.SQRT2 * (range + cell);
}

function hasTrackedCloak(state, observerId) {
  const tracks = state.massline2?.cloakTracks?.get(observerId);
  if (tracks) for (const [targetId, track] of tracks) {
    if (track.lost) continue;
    const target = getEntity(state, targetId);
    if (target?.alive && hasActiveCloakRuntime(state, target)) return true;
  }
  return false;
}

// Circumscribed circle of a padded-disc bounding box (the enclosure the old
// whole-wing union used, per group).
function groupBounds(box) {
  return { x: (box.minX + box.maxX) * 0.5, z: (box.minZ + box.maxZ) * 0.5,
    radius: Math.hypot(box.maxX - box.minX, box.maxZ - box.minZ) * 0.5 };
}

// Enclose only live sensor discs. Each observer tests its own exact radius.
function gatherGroup(state, batch, wing, center, members) {
  let reach = 0, shipPilots = 0;
  // The circumscribed group query can contain large empty corners and distant
  // scenery. Reject bodies outside all sensor extents before projecting them.
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  for (const r of members) {
    const pad = r.r + 1e-6;
    left = Math.min(left, r.x - pad);
    right = Math.max(right, r.x + pad);
    top = Math.min(top, r.z - pad);
    bottom = Math.max(bottom, r.z + pad);
    const distance = Math.hypot(r.x - center.x, r.z - center.z);
    reach = Math.max(reach, distance + r.r);
    // A ships-only pilot never steers on cover. Its long sensor range
    // must not expand the obstacle search for the rest of a split wing.
    if (r.reads) shipPilots++;
    else wing.reach = Math.max(wing.reach, distance + r.horizon);
  }
  // Most of the Foundry's fixed cover is outside every pilot's avoidance
  // horizon. Sort the admitted sightings only. A cloak fade can run listeners
  // mid-query, so retain the complete ordered candidate list for that path.
  const shipsOnly = shipPilots === members.length;
  const ordered = batch.activeCloaks.length !== 0;
  const query = ordered ? queryStepRadius : shipsOnly ? gatherStepNonProjectiles : gatherStepRadius;
  const bodies = query(state, center, reach + 1e-6, members[0].out);
  // Preserve the original body order for an established fix even when a
  // cloaked hull has since left this group's live sensor discs. A cloak
  // inside any member's padded disc lies inside this group's bounds.
  // If all live cloaks are in the body list the observers already process
  // every possible fade. Avoid walking every observer's entire track map.
  wing.outsideCloak = false;
  for (const ship of batch.activeCloaks) {
    const dx = ship.pos.x - center.x, dz = ship.pos.z - center.z;
    const inside = dx * dx + dz * dz <= center.radius * center.radius;
    if (!inside) wing.outsideCloak = true;
    reconcileCloakCandidate(bodies, ship, inside);
  }
  wing.center = center;
  for (const r of members) {
    r.out = bodies;
    r.wing = wing;
  }
  // Classify and read each body once, in the same order as the query. Skip
  // rocks outside every pilot's steering horizon before the observer loop.
  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i];
    if (shipsOnly && !targetCandidate(body)) continue;
    if (!body.alive) continue;
    const pos = body.pos;
    const x = finite(pos?.x), z = finite(pos?.z);
    const cloaked = hasActiveCloakRuntime(state, body);
    if (!cloaked && (x < left || x > right || z < top || z > bottom)) continue;
    const kind = contactKindFor(body);
    if (!kind) continue;
    let radius = 0;
    if (kind === ContactKind.HAZARD) {
      radius = positive(body.radius, 0);
      const dx = x - center.x, dz = z - center.z;
      const limit = wing.reach + radius + 1e-6;
      if (!cloaked && dx * dx + dz * dz > limit * limit) continue;
    }
    wing.admit(i, body.id, kind, x, z, cloaked, radius, unopposedTeam(body));
  }
  if (!ordered) orderStepBodies(state, wing.sightings);
  // Mixed wings still need every obstacle for navigation. Give the doctrine
  // pilots just the ordered ships, fortifications and potential fade events.
  // Both lists point to the very same motion samples and contact bases.
  wing.shipsOnly = shipsOnly;
  if (shipPilots && !shipsOnly) {
    for (const entry of wing.sightings) {
      if (entry.cloaked || entry.kind === ContactKind.SHIP
          || (entry.kind === ContactKind.OBJECTIVE && bodies[entry.index].data?.swarmFortify?.schemaVersion === 1)) {
        wing.targets.push(entry);
      }
    }
  }
}

// Merge nearby observer cells without reordering the pilot turns.
function querySensorBatch(state, requests, batch, owner) {
  const cell = stepSpatialCellSize(state);
  for (const request of requests) {
    owner.observers.add(request, request.x, request.z, cell, paddedSensorRadius(request.r, cell));
  }
  const groups = owner.observers.merge();
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g];
    const wing = owner.nextWing();
    gatherGroup(state, batch, wing, groupBounds(group), group.members);
  }
  return groups.length > 1;
}

function reconcileCloakCandidate(candidates, ship, inside) {
  let low = 0, high = candidates.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (compareSensorBodyIds(candidates[mid], ship) < 0) low = mid + 1;
    else high = mid;
  }
  if (candidates[low] === ship) {
    if (!inside) candidates.splice(low, 1);
  } else if (inside) candidates.splice(low, 0, ship);
}

// The step query's body order (spatialQuery compareBodies): numeric ids numerically,
// everything else by string form.
function compareSensorBodyIds(a, b) {
  const left = a && a.id, right = b && b.id;
  if (Number.isFinite(left) && Number.isFinite(right)) return left - right;
  const ls = String(left), rs = String(right);
  return ls < rs ? -1 : (ls > rs ? 1 : 0);
}

// Direct writes that bypass rosterRevision still invalidate the retained squad.
function matchesRosterMember(snap, entity, ai, owner, tick, pass) {
  if (!snap || snap.seenPass === pass || entity.id !== snap.id || entity.team !== snap.team) return false;
  snap.seenPass = pass;
  if (rosterRevisionFor(entity) !== snap.rosterRevision) return false;
  const doctrine = String(ai.doctrine || doctrineFor(entity));
  if (doctrine !== snap.doctrine) return false;
  // Team already matched. Its fallback faction is only needed when building a squad.
  const factionSource = entity.factionId || ai.faction;
  if ((factionSource ? String(factionSource) : null) !== snap.explicitFaction) return false;
  if ((ai.squadId || ai.wingId || '') !== snap.squadId) return false;
  if (String(ai.formation || defaultFormation(doctrine)) !== snap.formation) return false;
  if (positive(ai.formationSpacing, DEFAULT_FORMATION_SPACING) !== snap.formationSpacing) return false;
  if (positive(ai.formationBound, DEFAULT_FORMATION_BOUND) !== snap.formationBound) return false;
  if ((ai.preferredRole || ai.role || '') !== snap.preferredRole) return false;
  if (normalizeCombatDoctrineId(ai.combatDoctrineId) !== snap.combatDoctrineId) return false;
  if (!sameStringList(owner._capabilitiesFor(entity, tick), snap.capabilities)) return false;
  const rawBehavior = ai.factionPresenceDoctrine || null;
  // Same frozen profile object as at build: its normalized form cannot have changed.
  // A replaced object, or a mutable one (which may have been edited in place), is compared
  // field by field against the normalized profile the retained roster was built with.
  if (rawBehavior !== snap.behaviorRaw || !Object.isFrozen(rawBehavior)
      || (Array.isArray(rawBehavior?.firstFireAgainst) && !Object.isFrozen(rawBehavior.firstFireAgainst))) {
    if (!sameFactionBehaviorProfile(rawBehavior, snap.behavior)) return false;
  }
  return true;
}

function writeOperationalBands(out, state, entity, tethered, disabled, data = entity.data, bodyMass = entity.mass) {
  const derivedMass = entity.id === state.playerId ? data?.derived?.operationalMass : null;
  const mass = Number.isFinite(derivedMass) ? Math.max(1, derivedMass)
    : positive(bodyMass, 0) || positive(entity.physicsBody?.mass, 1);
  const maxSpeed = positive(entity.maxSpeed, 0) || positive(entity.flightModel?.maxSpeed, 0);
  const turnRate = positive(entity.turnRate, 0) || positive(entity.flightModel?.maxYawRate, 0);
  const cargoMass = finite(data?.cargoMass, finite(data?.derived?.cargoMass));
  out.operationalMassBand = mass < 40 ? 'light' : mass < 140 ? 'medium' : mass < 700 ? 'heavy' : 'capital';
  out.mobilityBand = maxSpeed >= 135 || turnRate >= 2 ? 'high' : (maxSpeed > 0 && maxSpeed < 80) || (turnRate > 0 && turnRate < 0.8) ? 'low' : 'medium';
  out.cargoBand = cargoMass < 1 ? 'empty' : cargoMass < 10 ? 'light' : cargoMass < 40 ? 'valuable' : 'rich';
  out.tetherabilityBand = tethered ? 'poor' : disabled ? 'excellent' : mass >= 700 ? 'fair' : mass >= 140 ? 'good' : 'excellent';
  return out;
}

// design/overhaul/03_COMBAT.md §9 — the thrown-body tier table. The character sheet names the
// design's combat tier separately from its materialisation band (see src/data/swarmCharacter.js);
// hulls with no roster row keep the operational mass band. Adventure and Swarm share this rule.
const BODY_DODGE_TIERS = new Set(['fodder', 'light', 'medium', 'heavy', 'capital']);

function bodyDodgeTierFor(entity, bands) {
  const enemyId = entity && entity.data && (entity.data.enemyTypeId || entity.data.lootTableId);
  const sheetTier = swarmCharacterFor(enemyId)?.dodgeTier;
  if (BODY_DODGE_TIERS.has(sheetTier)) return sheetTier;
  const band = bands && bands.operationalMassBand;
  return BODY_DODGE_TIERS.has(band) ? band : 'medium';
}

// design/overhaul/03_COMBAT.md §9 / receipt item 7 — pack_pursuit's authored ring. The doctrine
// computes the same ring in packOrbitRangeFor, but the faction standoff profile overwrites it at
// snapshot time. Resolving the faction band to the ring here means the hull actually holds the
// authored 78-150 WU press instead of the faction's sampled standoff. Deterministic: seed + id.
const PACK_ORBIT_RANGE_WU = 130;
const PACK_ORBIT_RING_OFFSETS = Object.freeze([-0.4, -0.1, 0.15]);
const PACK_ORBIT_RING_JITTER = 0.08;
const PACK_RING_PROFILES = new WeakMap();

function fleetFactionBehavior(state, entity, ai) {
  const profile = normalizeFactionBehaviorProfile(ai && ai.factionPresenceDoctrine);
  if (!profile) return null;
  if (normalizeCombatDoctrineId(ai && ai.combatDoctrineId) !== CombatDoctrineId.PACK_PURSUIT) return profile;
  // The ring is fixed by the seed, pilot id and last-stand order. Check
  // those inputs before rebuilding two hash strings for every observation.
  const seed = Number(state?.meta?.seed) || 1;
  const id = entity.id;
  const lastStand = ai?.swarmLastStand === true;
  const cached = PACK_RING_PROFILES.get(entity);
  if (cached && cached.profile === profile && cached.id === id
      && cached.seed === seed && cached.lastStand === lastStand) return cached.value;
  const preferredRange = packOrbitRingFor(seed, id, lastStand);
  const value = preferredRange === profile.preferredRange ? profile
    : normalizeFactionBehaviorProfile({ ...profile, preferredRange });
  PACK_RING_PROFILES.set(entity, { profile, id, seed, lastStand, value });
  return value;
}

function packOrbitRingFor(seed, entityId, lastStand) {
  if (lastStand) {
    return PACK_ORBIT_RANGE_WU * (1 + PACK_ORBIT_RING_OFFSETS[0]);
  }
  const ring = Math.min(PACK_ORBIT_RING_OFFSETS.length - 1,
    Math.floor(hashUnit(seed, entityId, 'pack_orbit_ring') * PACK_ORBIT_RING_OFFSETS.length));
  const jitter = hashUnit(seed, entityId, 'pack_orbit_jitter') - 0.5;
  return PACK_ORBIT_RANGE_WU
    * (1 + PACK_ORBIT_RING_OFFSETS[ring] + jitter * PACK_ORBIT_RING_JITTER);
}

function combatRuntimeFor(state, entityId) {
  return state.combat && state.combat.entities && state.combat.entities[entityId] || null;
}

function sensorRangeFor(entity, runtime, sensorFraction = subsystemFraction(runtime, 'subsystem_sensor')) {
  const ai = entity.data && entity.data.ai || {};
  const base = positive(ai.sensorRange, positive(entity.sensorRange, DEFAULT_SENSOR_RANGE));
  const sensorOnline = !runtime || !runtime.capabilities || runtime.capabilities.sensor !== false;
  return base * (sensorOnline ? 1 : 0.25) * clamp(0.35 + sensorFraction * 0.65, 0.2, 1);
}

// Preserve the steering horizon for the 1.25 s sweep and 1.1 s thrown-body reflex.
function hazardObservationRange(observer, sensorRange) {
  const vel = observer?.vel;
  const speed = Math.hypot(finite(vel?.x), finite(vel?.z));
  const radius = positive(observer?.radius, 0);
  return Math.min(sensorRange, speed * HAZARD_HORIZON_SECONDS + radius + HAZARD_NEAR_WU);
}

function subsystemFraction(runtime, id) {
  const subsystem = runtime && runtime.subsystems && runtime.subsystems[id];
  return subsystem ? fraction(subsystem.health, subsystem.maxHealth, 1) : 1;
}

function contactKindFor(entity) {
  const type = entity.type;
  if (type === 'ship' || type === 'drone') return ContactKind.SHIP;
  if (type === 'projectile') return ContactKind.PROJECTILE;
  const data = entity.data;
  if (data?.swarmFortify?.schemaVersion === 1) return ContactKind.OBJECTIVE;
  if (type === 'asteroid' || type === 'station' || type === 'wreck'
      || type === 'masslineSnare' || type === 'masslineSnareAnchor') return ContactKind.HAZARD;
  // Deliberately jettisoned freight uses a payload body; it remains a sensed cargo objective.
  if (type === 'pickup' || (type === 'payload'
    && data?.kind === 'cargo' && typeof data?.commodityId === 'string'
    && Number(data?.amount) > 0)) return ContactKind.OBJECTIVE;
  // Non-cargo payloads and solid cargo bodies (an ownerless wreck is one) are still
  // physical freight obstacles. Keep them out of objective/attack selection while
  // exposing solid bodies to navigation.
  if ((type === 'payload' || type === 'cargo') && entity.collides === true && entity.physicsBody !== false) {
    const spec = entity.physicsBody;
    const material = spec?.material || 'payload';
    const ghost = spec?.contact?.ghost ?? PHYSICS_MATERIALS[material]?.ghost;
    if (!ghost) return ContactKind.HAZARD;
  }
  return null;
}

// A pack pilot steers from a player fix, even when the score owns its guns.
// Fold that same track into group pressure. Never run a second radius query or
// give a delayed pilot the live fix in place of its witness.
function pilotReport(state, row, witness) {
  const actor = row.entity;
  const player = getEntity(state, state.playerId);
  if (!actor.alive || !player?.alive
    || !projectedHostility(state, actor, player, unopposedTeam(actor), unopposedTeam(player))) return null;
  const report = row.report ??= {
    self: {}, contacts: [], events: [],
    track: { kind: 'ship', hostile: true, alive: true, confidence: 1 },
  };
  const self = report.self;
  self.id = actor.id;
  self.pos = actor.pos;
  self.activity = effectiveActivityForAI(actor.data.ai);
  self.disabled = isDisabled(combatRuntimeFor(state, actor.id), actor);
  self.hullFraction = fraction(actor.hull, actor.hullMax, 1);
  report.contacts.length = 0;
  if (row.owner === 'counterplay') {
    if (!witness || witness.id !== player.id || witness.generation !== (player.occupantGeneration ?? 1)) return report;
  } else if (row.arch?.capital ? !playerFixFor(state, actor, PILOT_FIX_SCRATCH).seen : row.searching) {
    return report;
  }
  const contact = report.track;
  contact.id = player.id;
  contact.pos = witness?.pos ?? player.pos;
  contact.threat = threatFor(witness ?? player);
  report.contacts.push(contact);
  return report;
}

function threatFor(other) {
  const armed = other.data && Array.isArray(other.data.weapons) && other.data.weapons.length ? 0.2 : 0;
  return clamp(0.45 + armed + positive(other.mass, 1) / 400, 0, 1);
}

function isDisabled(runtime, entity) {
  if (!entity || entity.alive === false) return true;
  return !!(runtime && runtime.capabilities && runtime.capabilities.drive === false);
}

function doctrineFor(entity) {
  const ai = entity.data && entity.data.ai || {};
  if (ai.doctrine) return ai.doctrine;
  if (entity.factionId === 'faction_scn') return 'official';
  if (entity.factionId === 'faction_vael' || entity.factionId === 'faction_reach') return 'scavenger';
  return 'balanced';
}

function defaultFormation(doctrine) {
  return doctrine === 'official' ? 'line' : 'wedge';
}

// Only an accepted controller can borrow or replace a ship's command.
export function routeIntentSlot(state, helpers, entity, producer, claimId) {
  const cast = helpers?.aiFighterCast || helpers?.aiCore?.cast;
  if (!state || !resolvePilotHelm(cast, entity, state, producer, helpers?.npcJobs, claimId).ok) return null;
  const data = entity.data ??= {};
  const intent = data.intent ??= {};
  if (Object.isFrozen(intent)) data.intent = { ...intent };
  return data.intent;
}

// Publish the accepted leg immediately: Flight reads it at its usual schedule phase.
export function submitRouteIntent(state, helpers, entity, moveX, moveZ, boost, aimAngle, brake, producer, claimId) {
  const intent = routeIntentSlot(state, helpers, entity, producer, claimId);
  if (!intent) return null;
  intent.moveX = moveX;
  intent.moveZ = moveZ;
  intent.boost = boost;
  // Working routes only disarm. They cannot grant fire or change the last combat verdict.
  clearAITrigger(intent);
  intent.aimAngle = aimAngle;
  if (brake !== undefined) {
    intent.brake = brake;
    intent.rendezvous = undefined;
  }
  return intent;
}

function usesSg02DynamicAuthority(state) {
  const gameplay = state && state.settings && state.settings.gameplay;
  return !!(gameplay && gameplay.physicsBackend === 'rapier-dynamic');
}

function sg02Ready(state) {
  const diag = state && state.physicsRuntime && state.physicsRuntime.diagnostics;
  return !!(diag && diag.backend === 'rapier-dynamic' && diag.sg02Ready === true);
}

function getEntity(state, id) {
  return state && state.entities && state.entities.get ? state.entities.get(id) || null : null;
}

function isLiveCraft(entity) {
  return !!(entity && entity.alive !== false && (entity.type === 'ship' || entity.type === 'drone'));
}

function vec2(value, freeze = Object.freeze) {
  return freeze({ x: finite(value && value.x), z: finite(value && value.z) });
}

function midpoint(a, b) {
  return { x: (finite(a && a.x) + finite(b && b.x)) * 0.5, z: (finite(a && a.z) + finite(b && b.z)) * 0.5 };
}

function relativeVelocity(a, b) {
  return { x: finite(b.vel && b.vel.x) - finite(a.vel && a.vel.x), z: finite(b.vel && b.vel.z) - finite(a.vel && a.vel.z) };
}

function distance2(a, b) {
  return Math.hypot(finite(a && a.x) - finite(b && b.x), finite(a && a.z) - finite(b && b.z));
}

function confidenceFor(distance, range, confidenceScale) {
  return clamp((1 - distance / Math.max(1, range)) * confidenceScale, 0.1, 1);
}

function compareManeuvers(a, b) {
  return compareIds(a.entity.id, b.entity.id);
}

function compareIds(a, b) {
  if (Number.isFinite(a) && Number.isFinite(b)) return a - b;
  return compareText(stableId(a), stableId(b));
}

function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function fraction(value, max, fallback) {
  const denom = positive(max, 0);
  if (!(denom > 0)) return fallback;
  return clamp(finite(value, denom) / denom, 0, 1);
}

function finiteInt(value, fallback = 0) {
  return Number.isInteger(value) ? value : fallback;
}

function identity(value) {
  return value;
}
