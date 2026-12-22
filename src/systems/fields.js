import {
  FIELD_EMITTER_TYPE as EMITTER_TYPE, FIELD_PHASE_ACTIVE, FIELD_PHASE_DISSIPATING,
  fieldLifecyclePhase,
  collectorFitted, pilotFieldDurationMult, playerFieldSpec, isForceableFieldBody, pullMarkTargetEligible,
  fieldBodyMembershipProfile, fieldBodyProfile, fieldVelocityTermApplies, fieldEntityIsPrimed, gooStatus,
  EMPTY_SNAPSHOT,
} from '../core/fields/fieldReadModel.js';
import { oneFeelPhaseTable, oneFeelCooldownS, oneFeelPhaseAt } from '../data/swarmFeelProfile.js';
import { getSimStepProfiler, nowNs } from '../core/simStepProfiler.js';
export {
  FIELD_VELOCITY_TERM_TYPES, FIELD_WINDUP_S, FIELD_DISSIPATE_S,
  FIELD_PHASE_WINDING, FIELD_PHASE_ACTIVE, FIELD_PHASE_DISSIPATING,
  fieldLifecyclePhase, collectorFitted, radialFieldDeployCenter, playerFieldSpec,
  isForceableFieldBody, pullMarkTargetEligible, fieldBodyProfile,
  fieldVelocityTermApplies, fieldEntityIsPrimed, activeFieldSnapshot,
} from '../core/fields/fieldReadModel.js';
// PQ-012 / SF-12 — Continuous field system (lifecycle / input / force application / presentation).
//
// Drives the ONE field kernel (src/core/fields/fieldKernel.js) and its three player-facing
// consumers, all reachable on the default route via real input (the five powers, powerVerbs.js):
//   • Well     (PULL, 1)  — deployed at the aim point; PULLS light bodies/projectiles/marked targets,
//                           and marks the locked target it lands on (_pullMarkLockedTarget).
//   • Repulsor (SHOVE, 2) — a ship-centred pulse. Bomb owns manual detonation.
//   • Plow (RIG, 5) — the ship's forward wedge. Press again to launch its load.
//
// Physics: every force crosses the SG-02 command membrane as an ADDITIVE impulse
// (queuePhysicsImpulse — the proven dockingCorridor/Tideline pattern: a·mass·dt per tick). It
// NEVER calls writePhysicsControl (that would replace flight's control command) and never writes
// e.vel or touches Rapier. Registered immediately BEFORE `physics` so impulses land in the same
// tick's solve.
//
// Determinism & golden safety: pure functions of positions / authored strengths / state.simTime.
//
// Save policy: PQ-146 preserves deployed force geometry, emitter identity, expiry and cooldown.
// Old saves without field data still normalize away; sector changes and new games clear fields.

import { FIELD_DEFS, FIELD_KINDS, FIELD_MAX_ACTIVE, FIELD_END_REASONS, FIELD_PALETTE, FIELD_VOLUMES, FIELD_COUPLING, FIELD_FAMILY_READ, WELL_CLUSTER, WELL_GRIND, fieldVolumeOf } from '../data/fields.js';
import { createFieldKernel, couplingScale, fieldAffectsBody, fieldContainsPoint, fieldRawAcceleration, sampleFieldAcceleration } from '../core/fields/fieldKernel.js';
import { createFieldStepAccelerator, queryFieldBodies } from '../core/fields/fieldStepAccelerator.js';
import {
  classifyClusterReceipt,
  mergeClusterSecondaries,
  rateClusterMoment,
} from '../core/fields/clusterDetonate.js';
import { queryPhysicalBodies, deliverPhysicalImpulseDetailed, deliverContinuousImpulseInto } from '../combat/physicalEffects.js';
import { syncStepSpatialQuery } from '../core/spatialQuery.js';
import { isFloorLawBody } from '../data/arenaFloorLaw.js';
import { isAnchoredPhysicalBody } from '../core/physicalResponse.js';
import { queuePhysicsImpulse, queuePhysicsTorqueImpulse, resolvePhysicsBodySpec } from '../core/physicsAuthority.js';
import { entityIndexLaneVersion } from '../world/livingWorldViews.js';
import { isDynamicPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { Masks, occupantGenerationOf } from '../core/entity.js';
import { getCombatKernel } from '../combat/kernel.js';
import { ensureCombatant } from '../combat/runtime.js';
import { publishHitstunImpulse, readRecentImpulseProvenance, recordImpulseProvenance, refreshAssistChainRoot, signedHitSide } from '../combat/impulseKernel.js';
import { GRAVITY_MARK_STATUS_ID, PINNED_STATUS_ID, STATUS_DEFS, UNMOORED_STATUS_ID } from '../data/combatDefs.js';
import { bombDef, resolvedBombDef } from '../data/bombs.js';
import { bombFieldEnvelope, bombSurfaceFalloff, fillBombViscosityImpulse } from '../combat/bombDynamics.js';
import {
  ORBIT_NODE_TYPE,
  attachOrbitWorld,
  resetOrbitWorld,
  syncOrbitRuntime,
} from './orbitNodeRuntime.js';
import { planNpcFieldDeploy, npcFieldRole, CIVILIAN_CLEARING_TYPES } from '../ai/npcFieldDeploy.js';
import { applyThermalFields, normalizeThermalRecipe, thermalPointCooled } from '../core/fields/thermalFields.js';
import { createCollectorKnots } from '../matter/collectorKnot.js';
import { COLLECTOR_KNOT } from '../data/collectorKnot.js';
import { isSwarmSpecialistRun, swarmSpecialistKind, SWARM_SPECIALIST_TUNING } from '../data/swarmSpecialists.js';
import { swarmFieldCooldownScale } from './playerModifiers.js';
import {
  powerContact, powerOutcome, broodPowerPass,
  PILOT_ECHO_DELAY_S,
  PILOT_ECHO_STRENGTH,
  pilotHas,
  pilotPowerCooldownScale,
  pilotPowerDepthScale,
} from './powerVerbs.js';
import { syncRookReceivingBrake, noteRookPadSpawned, resetRookPadIndex, resolveRookPadEntity } from './rookReceivingBrake.js';
import { syncKesslerDeckDamping } from './kesslerDeckDamping.js';
import { lockedBody } from '../combat/aimPoint.js';
import { ensurePlow, launchPlow, tickPlow, plowFieldExclusionIds } from './plow.js';
import { entityIndexMarked, entityIndexVersion } from '../core/entityIndexRead.js';

const EMITTER_MATERIAL = 'projectile'; // ghost collider: projectile sweeps can hit it, ships don't broadphase against it
// PQ-147.01 — NPC tools share the kernel but not the player's four-slot cap.
const FIELD_NPC_MAX_ACTIVE = 4;
const NPC_CONE_HOLD_TICKS = 180;
// OVH-01c2 — Conjurer tuning (Echo's delay/strength live in powerVerbs' shared seam). Combo
// needs two different powers on one body within this window, and pays out at most once per body
// per window. PT-FIX-C item 4: at most this many bodies detonate per tick (queued during the
// force pass, fired from the drain after it — never synchronously, never recursively).
export const PILOT_COMBO_WINDOW_S = 2;
export const PILOT_COMBO_MAX_BLASTS_PER_TICK = 8;
const PILOT_COMBO_LEDGER_CAP = 64;
// Discover new NPC field deploys on this cadence; live cone geometry stays every tick.
const NPC_FIELD_PLAN_PERIOD_TICKS = 4;
// SF-041 (PB-ORD-C): 'mine' rides the loose-body family — a Well/Repulsor cone moves a placed
// mine as the physical body it is (dynamic Rapier hull, displacement only: fields never arm,
// trigger, or damage it; the mines owner keeps that law). Displaced mines keep their owner,
// arm clock and trigger eligibility because those ride the entity's own data.
const FIELD_LOOSE_TYPES = new Set(['asteroid', 'pickup', 'wreck', 'payload', 'mine', 'cargo_pod', 'debris']);
// Passive room-wide ambient fields (tag: 'environmental', ownerId == null) drift loose terrain
// gently rather than accelerating resting rocks into 150+ WU/s projectiles across the room.
// Player powers, NPC fields, tethered bodies, and player-thrown bodies bypass this completely.
const AMBIENT_TERRAIN_TYPES = new Set(['asteroid', 'wreck', 'debris', 'payload', 'cargo_pod']);
const AMBIENT_TERRAIN_DRIFT_CAP_WU_S = 14;
const AMBIENT_TERRAIN_CONE_DRIFT_CAP_WU_S = 24;

function fieldEnergisesBody(field, targetEntity = null, playerId = null) {
  if (!field) return false;
  // SWARM-TRUTH-1: only player-owned fields energise ships (or rocks/loose bodies).
  // Enemy anchor snares and ambient environmental room fields never energise ships
  // or loose cover into autonomous lethal collision cascades.
  if (field.ownerId != null) {
    return playerId != null && field.ownerId === playerId;
  }
  if (targetEntity && (targetEntity.type === 'ship' || targetEntity.type === 'drone')) {
    return false;
  }
  return field.tag !== 'environmental' && field.tag !== 'external';
}

function allPassiveOrEnemyTerrainFields(mf, playerId) {
  if (!mf || mf.length === 0) return false;
  for (let i = 0; i < mf.length; i++) {
    const f = mf[i];
    if (!f || f.kind === FIELD_KINDS.LANE) return false;
    if (f.ownerId != null) {
      if (playerId != null && f.ownerId === playerId) return false;
      continue;
    }
    if (f.tag !== 'environmental') return false;
  }
  return true;
}

function passiveEnvironmentalHasCone(mf) {
  for (let i = 0; i < mf.length; i++) {
    if (mf[i] && mf[i].kind === FIELD_KINDS.CONE) return true;
  }
  return false;
}

function passiveEnvironmentalHasDamping(mf) {
  for (let i = 0; i < mf.length; i++) {
    if (mf[i] && mf[i].damping > 0) return true;
  }
  return false;
}
// THE WORLD ANSWERS C5 — a PLAYER well that drags a loaded route hauler off the line it was
// flying is a fact the world reads (traffic bunches the escorts, the destination's trade dips).
// The measure is how far the hull sits from its own dead-reckoned line since it entered the well
// (entry position + entry velocity × time): honest for a cruising hauler and a parked one alike.
// One `well:haulerDragged` receipt per (well, hauler) pair per well lifetime.
export const WELL_HAULER_DRAG_THRESHOLD = 45;   // WU off the pre-well line before the receipt fires
export const WELL_HAULER_DRAG_GAP_TICKS = 30;   // a pair unseen this long starts a fresh measure
export const WELL_HAULER_DRAG_ROLES = Object.freeze(new Set(['hauler', 'tanker', 'arclight', 'ore_carrier']));
const WELL_HAULER_DRAG_FIRED_CAP = 512;
const MASS_STATE_TYPES = new Set(['ship', 'drone', 'payload', 'asteroid', 'wreck', 'pickup']);
const MASS_STATE_DURATION_TICKS = 90;
const MASS_STATE_REFRESH_LEAD_TICKS = 30;

function hasOwnEnumKey(obj) {
  if (!obj) return false;
  for (const _k in obj) return true;
  return false;
}


/** Membership / scavenger-discover rescan while latched (0.5 s @ 60 Hz). */
const FIELDS_IDLE_QUIET_RESCAN_TICKS = 30;

/** Membership lanes for the idle quiet latch — the NPC-field-role census reads
 * index.aiShips (⊆ shipLike) only, so asteroid/pickup churn no longer wakes it. */
const FIELDS_IDLE_QUIET_LANES = ['shipLike'];

function fieldsMembershipVersion(state) {
  const lane = entityIndexLaneVersion(state, FIELDS_IDLE_QUIET_LANES);
  return lane === -1 ? entityIndexVersion(state) : lane;
}

function fieldsIdleSnapshot(rt, kernel, state) {
  const ms = state && state.massSeed;
  if (ms && (ms.phase === 'active' || ms.phase === 'warning')) return false;
  const kernelCount = kernel && typeof kernel.list === 'function'
    ? kernel.list().length
    : 0;
  return !rt.coneActive
    && !rt.skimActive
    && !rt.skimFieldId
    && kernelCount === 0
    && !hasOwnEnumKey(rt.deployed)
    && !hasOwnEnumKey(rt.anchored)
    && !hasOwnEnumKey(rt.npcFields)
    && !hasOwnEnumKey(rt.hitches);
}

/** Awake ships that can arm an NPC cone/well — latch refuses while any are present. */
function anyNpcFieldRoleInterest(state) {
  const index = state && state.entityIndex;
  const ships = (index && index.aiShips)
    || (index && index.ships)
    || (state && state.entityList)
    || [];
  const playerId = state && state.playerId;
  for (let i = 0; i < ships.length; i++) {
    const entity = ships[i];
    if (!entity || entity.type !== 'ship' || entity.id === playerId) continue;
    if (entity.alive === false) continue;
    if (entity.physicsSleeping === true) continue;
    if (npcFieldRole(entity)) return true;
  }
  return false;
}

function finite(value, fallback = 0) { return Number.isFinite(value) ? value : fallback; }

/**
 * Read-only: the station a traffic hull is bound for. Traffic's freighter record carries the
 * station ENTITY id; the receipt names the stable `data.stationId`. Receipt-time only (rare).
 */
function haulerDestinationStationId(state, hull) {
  const freighters = state && state.traffic && state.traffic.freighters;
  if (!Array.isArray(freighters) || !state.entities || typeof state.entities.get !== 'function') return null;
  for (let i = 0; i < freighters.length; i++) {
    const row = freighters[i];
    if (!row || row.id !== hull.id) continue;
    const station = row.targetId != null ? state.entities.get(row.targetId) : null;
    const id = station && station.data && station.data.stationId;
    return typeof id === 'string' && id ? id : null;
  }
  return null;
}
function positive(value, fallback) { return Number.isFinite(value) && value > 0 ? value : fallback; }
function nowOf(state) { return Number.isFinite(state.simTime) ? state.simTime : state.tick / 60; }

// INF-042 lifecycle: a deployed Well or Repulsor builds, sustains, and dissipates. The kernel
// enforces the SAME phase the records publish — strength itself ramps — so the visual
// lifecycle and the hazard lifecycle cannot disagree: no invisible active field, no
// harmful-looking expired one. Spans are short against a 9s well; pause freezes them with
// simTime; cancellation and sector exit remove the field outright (a killed field
// dissipates nothing). Cone, sheet, seed, and NPC snares (no deploy clock) stay full-force.
/**
 * Enforce the lifecycle on kernel records in place: the sampler, the predictor, and the
 * published records all read this same strength afterwards, so one number is the hazard
 * and the picture. Only clocked Well/Repulsor deployments ramp; everything else passes
 * through untouched.
 */
export function applyFieldLifecycle(fieldsList, now) {
  if (!Array.isArray(fieldsList)) return;
  for (const f of fieldsList) {
    if (!f || (f.kind !== FIELD_KINDS.WELL && f.kind !== FIELD_KINDS.REPULSOR)) continue;
    if (!Number.isFinite(f.createdAt) || !Number.isFinite(f.expireAt)) continue;
    if (f.baseStrength == null) f.baseStrength = f.strength;
    const { phase, mult } = fieldLifecyclePhase(f.createdAt, f.expireAt, now);
    f.lifecyclePhase = phase;
    f.strength = f.baseStrength * mult;
  }
}

function massStatePolarity(kind) {
  if (kind === FIELD_KINDS.WELL) return 1;
  if (kind === FIELD_KINDS.REPULSOR) return -1;
  return 0;
}

/**
 * Reserved-id spawns (tests, authored hulls) do not bump nextEntityId. A field emitter that
 * then allocateEntityId()'s into an occupied slot replaces the player or the pinned target, so
 * the Repulsor never lands on the body the Well just held. Skip occupied ids before every emitter
 * spawn; this is not a second id allocator, it only keeps the existing counter honest.
 */
function advanceEntityIdPastOccupied(state) {
  if (!state || !state.entities || typeof state.entities.has !== 'function') return;
  if (Array.isArray(state.freeIds) && state.freeIds.length > 0) {
    state.freeIds = state.freeIds.filter((id) => Number.isSafeInteger(id) && id > 0 && !state.entities.has(id));
  }
  let next = Number.isSafeInteger(state.nextEntityId) && state.nextEntityId > 0 ? state.nextEntityId : 1;
  while (state.entities.has(next)) next += 1;
  state.nextEntityId = next;
}

function cancelConsumeWithPartners(kernel, entity, runtime, statusId) {
  const def = kernel && kernel.catalog && kernel.catalog.statuses && kernel.catalog.statuses.get(statusId);
  if (!def || !kernel.statuses || typeof kernel.statuses.clear !== 'function') return;
  for (const interaction of def.interactions || []) {
    if (!interaction || interaction.consumeWith !== true) continue;
    const other = interaction.with;
    if (!other || other === statusId) continue;
    kernel.statuses.clear(entity, runtime, other, 'polarity_cancel');
  }
}

function npcConeRoleLabel(entity) {
  const data = entity && entity.data || {};
  const ai = data.ai || {};
  const role = data.trafficRole || data.role || ai.role;
  if (role) return String(role);
  if (ai.doctrine === 'scavenger') return 'scavenger';
  return 'scavenger';
}

function defaultRuntime() {
  return {
    schemaVersion: 1,
    // Deployed Well/Repulsor emitters: fieldId -> { fieldId, kind, emitterId, deployedAt, expireAt }
    deployed: {},
    coneActive: false,
    coneFieldId: null,
    skimActive: false,
    skimFieldId: null,
    // Runtime-only deploy cooldowns (NON-serialized). Cleared on lifecycle boundaries.
    cooldowns: { well: 0, repulsor: 0 },
    lastDenial: null,
    // Published presentation/predictor mirrors (rebuilt each tick).
    snapshot: [],   // id-sorted normalized field records — the PURE predictor seam consumer input
    active: [],     // per-field presentation records for VFX/HUD
    anchored: {},   // hull-anchored fields: fieldId -> { fieldId, sourceId, defKey, activateTick }
    npcFields: {},  // sourceId -> { fieldId, kind, holdUntilTick }
    hitches: {},    // entityId -> { fieldId, sourceId } — PQ-147.02 seed lock
    orbit: { count: 0, nodes: [] },
    // PQ-147.03 — last rated cluster-and-detonate moment (receipts, not a scripted explode).
    cluster: { fieldId: null, primedId: null, actionTick: null, count: 0, kinds: [], rated: false },
    telemetry: { fields: 0, queries: 0, affected: 0, appliedAccelSum: 0, orbitNodes: 0 },
    count: 0,
    liveCount: 0,
  };
}

function ensureRuntime(state) {
  const f = state.fields;
  if (f && f.schemaVersion === 1) {
    if (!f.anchored || typeof f.anchored !== 'object') f.anchored = {};
    if (!f.orbit || typeof f.orbit !== 'object') f.orbit = { count: 0, nodes: [] };
    if (f.telemetry && typeof f.telemetry === 'object' && f.telemetry.orbitNodes == null) {
      f.telemetry.orbitNodes = 0;
    }
    if (f.skimActive == null) f.skimActive = false;
    if (!Object.prototype.hasOwnProperty.call(f, 'skimFieldId')) f.skimFieldId = null;
    if (!f.npcFields || typeof f.npcFields !== 'object') f.npcFields = {};
    if (!f.hitches || typeof f.hitches !== 'object') f.hitches = {};
    if (!f.cluster || typeof f.cluster !== 'object') {
      f.cluster = { fieldId: null, primedId: null, actionTick: null, count: 0, kinds: [], rated: false };
    }
    return f;
  }
  state.fields = defaultRuntime();
  return state.fields;
}

// powerRail.js already reads slot 8 from planetRuntime.record.collectorOn or planet.collectorOn.
// PlanetRuntime writes collectorOn under planet.player only — feed the existing hook, do not
// restyle the rail.
function feedRailHooks(state, rt) {
  if (!state) return;
  const planet = state.planet;
  const playerPlanet = planet && planet.player;
  if (playerPlanet && typeof playerPlanet.collectorOn === 'boolean') {
    planet.collectorOn = !!playerPlanet.collectorOn;
    if (!state.planetRuntime || state.planetRuntime.fieldsRailMirror) {
      state.planetRuntime = {
        fieldsRailMirror: true,
        collectorOn: planet.collectorOn,
        record: { collectorOn: planet.collectorOn },
      };
    }
  }
  if (rt) {
    rt.skimActive = !!(rt.skimFieldId);
  }
}

function playerOwnedFieldCount(kernel) {
  if (!kernel || typeof kernel.list !== 'function') return 0;
  const list = kernel.list();
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    const tag = list[i] && list[i].tag;
    if (tag === 'external' || tag === 'environmental' || tag === 'npc' || tag === ORBIT_NODE_TYPE) continue;
    n++;
  }
  return n;
}

function npcOwnedFieldCount(kernel) {
  if (!kernel || typeof kernel.list !== 'function') return 0;
  const list = kernel.list();
  let n = 0;
  for (let i = 0; i < list.length; i++) {
    if (list[i] && list[i].tag === 'npc') n++;
  }
  return n;
}

// Materials a selective plane or boundary lets through. They take no force from
// that field. The contact is a shape cue, stamped once per crossing.
const INERT_PASS_MATERIALS = new Set(['token', 'precursor_composite', 'mineral']);
const INERT_PASS_CAP = 8;
const INERT_PASS_SPEED = 0.5;

function fieldExcludesMaterial(field, category) {
  if (!field || typeof category !== 'string' || !category) return false;
  if (field.kind !== FIELD_KINDS.PLANE && field.kind !== FIELD_KINDS.BOUNDARY) return false;
  const list = field.filters && field.filters.excludeMaterials;
  if (Array.isArray(list)) return list.includes(category);
  return INERT_PASS_MATERIALS.has(category);
}

export const THERMAL_MARK_COLORS = Object.freeze({
  burn: '#e85a20',
  coolant: '#7ec8e8',
});

/** One ring for a burn or a coolant patch. Particles stay at zero; the ring cannot outlive the field. */
export function thermalMarkCue(record, thermal, durationS) {
  if (!record || !record.center || !thermal) return null;
  const life = Math.min(4, Math.max(0, Number(durationS) || 0));
  if (!(life > 0) || !Number.isFinite(record.center.x) || !Number.isFinite(record.center.z)) return null;
  const color = THERMAL_MARK_COLORS[thermal.kind] || THERMAL_MARK_COLORS.burn;
  return {
    id: 'thermal.mark',
    kind: 'thermalMark',
    particles: 0,
    lights: 0,
    position: { x: record.center.x, z: record.center.z },
    radius: record.radius,
    color,
    life,
    thermalKind: thermal.kind,
  };
}

export const fields = {
  name: 'fields',

  init(ctx) {
    for (const unsub of this._lifecycleUnsubs || []) unsub();
    this._lifecycleUnsubs = [];
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || {};
    this.registry = ctx.registry || null;
    this._kernel = createFieldKernel();
    this._orbitWorld = attachOrbitWorld(this._kernel);
    this._orbitScanned = false;
    this._combatKernel = getCombatKernel(ctx);
    // Reused scratch — zero per-tick allocation in the force loop.
    this._queryOut = [];
    this._looseListsScratch = [null, null, null];
    this._impulseScratch = { x: 0, y: 0, z: 0 };
    // Stunt-evidence reuse: one record per field object (kernel retains field records and mutates
    // them in place, so the WeakMap drops rows with expired fields). queuePhysicsImpulse copies
    // kind/tick/provenance onto the pooled impulse vector synchronously, and every command drains
    // in the physics step before the next fields tick can rewrite the row — so a shared row per
    // (field, tick) is observably identical to the old fresh-object-per-entity evidence.
    this._evidenceRows = new WeakMap();
    this._evidenceAmbiguous = { kind: 'field', tick: 0, provenance: null };
    this._fieldStepAccelerator = createFieldStepAccelerator();
    this._affected = this._fieldStepAccelerator.affectedView;
    this._acceptedFieldAccel = new WeakMap();
    this._fieldForcePass = 0;
    this._massStateFields = new Map();
    this._massStateStrengths = new Map();
    // PB-ORD-B pin watch: bodies already inside a pin-capable field this force pass.
    this._pinWatch = [];
    this._pinWatchSeen = new Set();
    this._familyPrevPins = new Set();
    // GP05: mine inside-history keyed by id -> occupant generation, so a
    // recycled id cannot inherit its predecessor's was/left history.
    this._familyPrevMines = new Map();
    this._familyShell = null;
    this._familySlice = createFamilySlice();
    this._familyDiag = createFamilyDiag();
    this._accel = { ax: 0, az: 0 };
    this._massStateAccel = { ax: 0, az: 0 };
    this._wellScratch = { ax: 0, az: 0 };
    this._wellContributions = { entries: [], count: 0 };
    this._wellAccum = new WeakMap();
    this._wellBodies = new Set();
    this._pressureHits = new Map();
    this._haulerDrag = new WeakMap();
    this._haulerDragFired = new Set();
    this._shoveAccum = new WeakMap();
    // PQ-137.09 grind ledger: pairKey -> { aId, bId, fieldId, ticks, lastTick, announced }
    this._grindPairs = new Map();
    this._grindScratch = [];
    this._flingPairs = new Map();
    this._clusterCargo = new Set();
    this._clusterTerrain = new Set();
    this._clusterSecondaries = [];
    this._clusterCtx = {
      primedId: null,
      playerId: null,
      actionTick: 0,
      cargoIds: this._clusterCargo,
      terrainIds: this._clusterTerrain,
      primedTumbled: false,
      chainStarted: false,
      entityOf: null,
    };
    this._membershipProfile = {};
    this._inertOccupancy = new Set();
    this._inertTouched = new Set();
    this._coneCenter = { x: 0, z: 0 };
    this._coneDir = { x: 1, z: 0 };
    // Mass Seed hitch post: the live seed mirrors into a kernel lock-ring; ring-entry edges
    // (rope-delivered bodies and loose mass drifting in) latch hitches through it.
    this._seedLockFieldId = null;
    this._insideRing = new Map();
    this._fieldsIdleQuiet = null;
    // Attended Rook receiving brake (PRI-10c): edge-cue memory + one impulse per tick.
    this._rookBrakeCue = null;
    this._rookBrakeTick = -1;
    // Pull collector knots (packet 05): a library between this emitter owner, the shared capture
    // seam and Gyre's thrown-aggregate lifecycle. Runtime only, never serialized.
    this._knots = createCollectorKnots(this);
    // OVH-01c2 — Conjurer runtime-only state: the pending Echo queue (second fires at half
    // strength 0.5 s later) and the Combo touch ledger + queue (two different powers on one body
    // within 2 s detonate — queued during the force pass, fired after it). Cleared with every
    // other fields boundary in _clearAll.
    this._pilotEcho = [];
    this._comboTouches = new Map();
    this._comboQueue = [];
    ensureRuntime(ctx.state);
    if (this.bus && typeof this.bus.on === 'function') {
      this._lifecycleUnsubs = [
        this.bus.on('sector:exit', () => this._clearAll(FIELD_END_REASONS.cleared, 'sector_exit')),
        this.bus.on('sector:enter', () => this._clearAll(FIELD_END_REASONS.cleared, 'sector_enter')),
        this.bus.on('game:new', () => this._clearAll(FIELD_END_REASONS.cleared, 'new_game')),
        this.bus.on('run:waveCleared', () => this._releaseSwarmSpecialistAnchors('wave_cleared')),
        this.bus.on('run:ended', () => { this._releaseSwarmSpecialistAnchors('run_ended'); this._clearPilotQueues(); }),
        this.bus.on('game:newGame', () => this._clearPilotQueues()),
        // evolution_black_hole (Pilot Tree, 2026-11-20): going dark leaves a Pull well, twice as
        // strong, where the ship was — the pack chasing you falls into it. Queued like an Echo so
        // it deploys inside this system's own tick, free of the Pull cooldown.
        this.bus.on('cloak:engaged', () => this._queueBlackHole()),
        // Victory is a terminal phase reached by transition — no run:ended follows it, and the
        // wave owner may carry cohort bodies across run:started, so anchors release here.
        this.bus.on('run:transitioned', (p) => {
          if (p && (p.phase === 'victory' || p.phase === 'ended')) this._releaseSwarmSpecialistAnchors('run_transitioned');
        }),
        this.bus.on('save:loaded', () => {
          if(!this._restoredOnLoad)this._clearAll(FIELD_END_REASONS.cleared, 'save_loaded');
          this._restoredOnLoad=false;
          this._rebuildAnchoredFieldsFromEntities();
        }),
        this.bus.on('entity:spawned', (payload) => this._onEntitySpawned(payload)),
        this.bus.on('fields:deployed', (p) => this._onWellDeployed(p)),
        this.bus.on('fields:contacts', p => {
          if (this._collectingLoads) this._castLoads = p.contacts;
        }),
        this.bus.on('chain:slam', (p) => this._onClusterReceipt('chain:slam', p)),
        this.bus.on('chain:detonated', (p) => this._onClusterReceipt('chain:detonated', p)),
        this.bus.on('charge:detonated', (p) => this._onClusterReceipt('charge:detonated', p)),
        this.bus.on('combat:tumbled', (p) => this._onClusterReceipt('combat:tumbled', p)),
        this.bus.on('combat:collisionConsequence', (p) => this._onClusterReceipt('combat:collisionConsequence', p)),
        this.bus.on('physics:impact', (p) => this._onClusterReceipt('physics:impact', p)),
        // Re-roping a hitched body is the manual release: the latch path is player-only, so a
        // hitch on the seed ring is cut by roping the same body again.
        this.bus.on('tether:latched', (p) => this._onTetherLatchedForHitch(p)),
        // OVH-01c2 conjurer_combo — the Bomb's blast touches every body it reaches; the combo
        // ledger (this file) already sees the four field powers per tick in _applyForces.
        this.bus.on('bombs:detonated', (p) => this._noteBombComboTouch(p || {})),
        this.bus.on('charge:detonated', (p) => this._noteBombComboTouch(p || {})),
      ];
    }
  },

  newGame() {
    this._clearAll(FIELD_END_REASONS.cleared, 'new_game');
  },

  serialize() {
    const rt=ensureRuntime(this.state);
    // orbit_node fields are pure functions of (host, simTime, index) — they respawn on the
    // first orbit rescan; persisting them would restore orphaned frozen repulsors.
    const durable = this._kernel.list().filter(f=>f.tag!=='external'&&f.tag!==ORBIT_NODE_TYPE);
    // Finite source attacks must not disappear behind an unrelated mature deploy ledger.
    const ordered = [...durable.filter(f=>f.thermal), ...durable.filter(f=>!f.thermal)];
    return {revision:1,fields:ordered.slice(0,32).map(f=>({...f,
      durationS:Number.isFinite(f.durationS)?f.durationS:null,expireAt:Number.isFinite(f.expireAt)?f.expireAt:null})),
      deployed:rt.deployed,anchored:rt.anchored,npcFields:rt.npcFields,hitches:rt.hitches,cooldowns:rt.cooldowns};
  },
  deserialize(raw,remap=new Map()) {
    for (const _ of this.deserializeChunked(raw, remap)) { /* sync lane: every batch inline */ }
  },

  // Generator twin so the async restore lane can paint between kernel/hitch/NPC sections —
  // a mature deploy ledger is the heavy stretch on this path. Yields sit only at section
  // boundaries; the register order is the sync lane's, so the run stays bit-identical.
  *deserializeChunked(raw,remap=new Map()) {
    this._restoredOnLoad=false;
    // A loaded world inherits no Echo, Combo ledger or queued Combo from the session before it.
    this._clearPilotQueues();
    if(raw?.revision!==1||!Array.isArray(raw.fields))return;
    const mapped=id=>id==null?id:remap.get(String(id))??id,rt=defaultRuntime();
    this._kernel.clear();
    // Consequence contact/debt is transient; Continue cannot release a prior world's debt.
    this._wellAccum = new WeakMap(); this._wellBodies.clear(); this._grindPairs.clear();
    this._wellContributions.entries.length = 0; this._wellContributions.count = 0;
    // Kernel fields are rebuilt from the save; the orbit world must not keep stale
    // node ids (they'd block respawn via hostHasNodes) — and _orbitScanned resets so
    // the first post-load idle tick rescans immediately rather than waiting a cadence.
    if (this._orbitWorld) resetOrbitWorld(this._orbitWorld);
    this._orbitScanned = false;
    this._seedLockFieldId = null;
    let restored = 0;
    for(const saved of raw.fields.slice(0,32)) {
      const f=structuredClone(saved);
      // Legacy saves may carry orbit_node entries — poses are recomputed from the
      // live host on the next rescan; restoring them would freeze orphan repulsors.
      if(f.tag===ORBIT_NODE_TYPE)continue;
      const sourceId=mapped(f.sourceId),ownerId=mapped(f.ownerId);
      if(sourceId!=null&&!this.state.entities.get(sourceId))continue;
      if(f.expireAt!=null&&f.expireAt<=nowOf(this.state))continue;
      if(f.filters?.includeId!=null){
        f.filters.includeId=mapped(f.filters.includeId);
        f.filters.excludeId=mapped(f.filters.excludeId);
        const target=this.state.entities.get(f.filters.includeId);
        if(Number.isSafeInteger(target?.occupantGeneration))f.filters.includeGeneration=target.occupantGeneration;
      }
      const thermalOwner=this.state.entities.get(ownerId);
      if(f.thermal&&thermalOwner?.data?.kilnbackKey===f.thermal.sourceKey)
        f.thermal.ownerLife=thermalOwner.occupantGeneration;
      const record=this._kernel.register({...f,sourceId,ownerId,durationS:f.durationS??Infinity});
      if(f.expireAt!=null)record.expireAt=f.expireAt;
      const d=raw.deployed?.[f.id];
      if(d&&this.state.entities.get(mapped(d.emitterId)))rt.deployed[f.id]={...d,emitterId:mapped(d.emitterId),expireAt:d.expireAt??Infinity};
      const a=raw.anchored?.[f.id];if(a)rt.anchored[f.id]={...a,sourceId:mapped(a.sourceId)};
      if (++restored % 8 === 0) yield 'fields-kernel-batch';
    }
    yield 'fields-kernel';
    for(const [id,h] of Object.entries(raw.hitches??{})){const eid=mapped(id);const ent=this.state.entities.get(eid)||this.state.entities.get(Number(eid));if(ent&&this._kernel.has(h.fieldId))rt.hitches[eid]={...h,sourceId:mapped(h.sourceId),generation:ent.occupantGeneration??null};}
    yield 'fields-hitches';
    // NPC cone recs are id-keyed mirror state for kernel fields already restored
    // above — without them the field lives on as an orphan nobody retires.
    for(const [sid,rec] of Object.entries(raw.npcFields??{})){
      if(!rec||!this._kernel.has(rec.fieldId))continue;
      const restored={...rec,sourceId:mapped(rec.sourceId??sid)};
      // Occupant tokens never round-trip a save: re-stamp from the live source hull so
      // a restored cone keeps its generation proof instead of carrying a dead token.
      restored.sourceGeneration=this.state.entities.get(restored.sourceId)?.occupantGeneration??null;
      if(rec.industrial===true){
        restored.targetId=mapped(rec.targetId);
        restored.targetGeneration=this.state.entities.get(restored.targetId)?.occupantGeneration;
      }
      rt.npcFields[mapped(sid)]=restored;
    }
    rt.cooldowns=raw.cooldowns??rt.cooldowns;
    this.state.fields=rt;this._restoredOnLoad=true;
  },

  /**
   * PQ-140.02 field-disruptor: collapse every player-owned well/repulsor/cone whose emitter sits
   * inside `radius` of `origin`. Anchor snares (enemy-owned) are not the player's plan and stay.
   */
  disruptNear(state, origin, radius, sourceId = null) {
    if (!origin || !Number.isFinite(origin.x) || !Number.isFinite(origin.z)) return 0;
    const rt = ensureRuntime(state);
    const r = Number.isFinite(radius) && radius > 0 ? radius : 420;
    const r2 = r * r;
    let n = 0;
    for (const rec of Object.values(rt.deployed || {})) {
      if (!rec) continue;
      const emitter = state.entities && state.entities.get && state.entities.get(rec.emitterId);
      const pos = (emitter && emitter.pos) || rec.center;
      if (!pos) continue;
      const dx = pos.x - origin.x;
      const dz = pos.z - origin.z;
      if ((dx * dx + dz * dz) > r2) continue;
      this._retireDeployed(state, rt, rec, FIELD_END_REASONS.disrupted);
      n += 1;
    }
    if (rt.coneActive) {
      const player = this._player(state);
      if (player && player.pos) {
        const dx = player.pos.x - origin.x;
        const dz = player.pos.z - origin.z;
        if ((dx * dx + dz * dz) <= r2) {
          this._setConeActive(state, rt, false, FIELD_END_REASONS.disrupted);
          n += 1;
        }
      }
    }
    if (n > 0 && this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('fields:specialistDisrupt', { sourceId, count: n, radius: r });
    }
    return n;
  },

  /**
   * PQ-147.02 — plant a hostile/environmental field that can trap the player.
   * tag npc/environmental so it does not eat the player deploy cap. No owner exclude
   * unless the caller passes filters. Well/repulsor/seed spawn a shootable emitter.
   */
  plantField(state, spec = {}) {
    const s = state && state.entities ? state : this.state;
    if (!this._kernel || !s) return null;
    const defKey = String(spec.defKey || spec.kind || 'well');
    const def = FIELD_DEFS[defKey];
    if (!def) return null;
    const rt = ensureRuntime(s);
    const now = nowOf(s);
    const fieldId = String(spec.id || `field_plant_${defKey}_${s.tick}`);
    const cx = finite(spec.center && spec.center.x);
    const cz = finite(spec.center && spec.center.z);
    let sourceId = spec.sourceId != null ? spec.sourceId : null;
    let emitter = null;
    const wantEmitter = spec.emitter !== false
      && (defKey === 'well' || defKey === 'repulsor' || defKey === 'seed');
    if (wantEmitter) {
      const spawnEntity = this.helpers && this.helpers.spawnEntity;
      if (typeof spawnEntity === 'function') {
        advanceEntityIdPastOccupied(s);
        const hull = positive(def.hull, 42);
        const rad = positive(def.emitterRadius, 6);
        emitter = spawnEntity({
          type: EMITTER_TYPE,
          pos: { x: cx, z: cz },
          vel: { x: 0, z: 0 },
          rot: 0,
          radius: rad,
          hull,
          hullMax: hull,
          collides: true,
          collisionMask: Masks.PROJECTILE,
          physicsBody: { dynamic: false, ccd: false, material: EMITTER_MATERIAL, mass: 20, radius: rad },
          team: spec.team != null ? spec.team : 1,
          ownerId: spec.ownerId != null ? spec.ownerId : null,
          ttl: Infinity,
          data: {
            kind: 'field_emitter',
            fieldEmitter: true,
            fieldKind: defKey,
            fieldId,
            planted: true,
            radius: def.radius,
          },
        });
        if (emitter) sourceId = emitter.id;
      }
    }
    const dir = spec.dir || { x: 1, z: 0 };
    const record = this._kernel.register({
      id: fieldId,
      kind: def.kind,
      volume: fieldVolumeOf(def),
      center: { x: cx, z: cz },
      dir,
      radius: positive(spec.radius, def.radius),
      strength: spec.strength != null ? spec.strength : def.strength,
      damping: spec.damping != null ? spec.damping : (def.damping || 0),
      falloff: positive(spec.falloff, def.falloff),
      halfAngleRad: def.halfAngleRad,
      edgeSoftRad: def.edgeSoftRad,
      halfWidth: def.halfWidth,
      lockStrength: spec.lockStrength != null ? spec.lockStrength : (def.lockStrength || 0),
      durationS: spec.durationS != null ? spec.durationS : Infinity,
      sourceId,
      ownerId: spec.ownerId != null ? spec.ownerId : sourceId,
      team: spec.team,
      createdAt: now,
      tag: spec.tag || 'npc',
      maxAffected: spec.maxAffected,
      filters: spec.filters === undefined ? null : spec.filters,
    });
    if (emitter) {
      rt.deployed[fieldId] = {
        fieldId,
        kind: defKey,
        emitterId: emitter.id,
        deployedAt: now,
        expireAt: Infinity,
        planted: true,
      };
    }
    this.bus.emit('fields:deployed', {
      fieldId,
      kind: defKey,
      sourceId,
      planted: true,
      center: { x: cx, z: cz },
      radius: record.radius,
    });
    return { fieldId: record.id, emitterId: emitter && emitter.id, record };
  },

  latchFieldHitch(state, entityId, fieldId) {
    const s = state && state.entities ? state : this.state;
    if (!this._kernel || entityId == null || !fieldId) return null;
    const field = this._kernel.get(fieldId);
    if (!field) return null;
    const rt = ensureRuntime(s);
    // Entity ids recycle: record the latched body's occupant token so _syncHitches
    // can tell "our hitched body still lives" from "a new hull took the id" — only
    // the real occupant may hold the frame lock (deserialize re-stamps this).
    const ent = s.entities && s.entities.get
      ? (s.entities.get(entityId) || s.entities.get(Number(entityId)))
      : null;
    const rec = { fieldId, sourceId: field.sourceId, attachedAt: nowOf(s),
      generation: ent ? (ent.occupantGeneration ?? null) : null };
    rt.hitches[entityId] = rec;
    this.bus.emit('fields:hitchLatched', { entityId, fieldId, sourceId: rec.sourceId });
    return rec;
  },

  cutFieldHitch(state, entityId) {
    const s = state && state.entities ? state : this.state;
    if (entityId == null) return false;
    const rt = ensureRuntime(s);
    const hitch = rt.hitches[entityId] || rt.hitches[String(entityId)];
    if (!hitch) return false;
    delete rt.hitches[entityId];
    delete rt.hitches[String(entityId)];
    this.bus.emit('fields:hitchCut', { entityId, fieldId: hitch.fieldId, sourceId: hitch.sourceId });
    return true;
  },

  // Re-roping a hitched body is the manual release. The latch event is emitted only by the
  // player's latch path, so this can never cut an NPC's rope.
  _onTetherLatchedForHitch(payload) {
    if (!payload || payload.targetId == null) return;
    this.cutFieldHitch(this.state, payload.targetId);
  },

  // The Mass Seed's lock-ring is a real kernel field while the seed lives: FIELD_DEFS.seed
  // carries lockStrength 400 and the kernel's hitch branch is already implemented — it just
  // never had a producer. tag 'external' keeps the mirror out of serialize, the deploy cap,
  // and the Intake-funnel publish records (_publishSeedVolume already draws the ring).
  _syncSeedLockField(state, rt) {
    const ms = state && state.massSeed;
    const live = !!ms && (ms.phase === 'active' || ms.phase === 'warning');
    const seedEnt = live && ms.seedId != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(ms.seedId)
      : null;
    const fieldId = seedEnt && seedEnt.alive !== false ? `field_seed_lock_${ms.seedId}` : null;
    if (fieldId) {
      // Defensive: a different seed's mirror must never linger — seedId changes pass through a
      // null-fieldId tick today, but a skipped tick would leak the stale field and its hitches.
      if (this._seedLockFieldId && this._seedLockFieldId !== fieldId
        && this._kernel.has(this._seedLockFieldId)) {
        this._kernel.unregister(this._seedLockFieldId);
      }
      let rec = this._kernel.get(fieldId);
      const sx = finite(seedEnt.pos && seedEnt.pos.x);
      const sz = finite(seedEnt.pos && seedEnt.pos.z);
      if (!rec) {
        const def = FIELD_DEFS.seed;
        rec = this._kernel.register({
          id: fieldId,
          kind: FIELD_KINDS.WELL,
          volume: FIELD_VOLUMES.RING,
          center: { x: sx, z: sz },
          radius: def.radius,
          strength: 0,
          falloff: def.falloff,
          durationS: Infinity,
          // sourceId MUST be the seed entity id: hitchLockAcceleration matches
          // field.sourceId against profile.hitchedTo, which comes from rt.hitches[].sourceId.
          sourceId: ms.seedId,
          ownerId: ms.ownerId,
          team: seedEnt.team != null ? seedEnt.team : null,
          createdAt: nowOf(state),
          lockStrength: def.lockStrength,
          tag: 'external',
        });
        // CV-EAR: the lock-ring appearing IS the seed's deploy — publish it so the audio
        // voice path (fields:deployed → accessibility cue) hears it like every other power.
        this.bus.emit('fields:deployed', {
          fieldId, kind: 'seed', sourceId: ms.seedId, ownerId: ms.ownerId,
          center: { x: sx, z: sz }, radius: def.radius,
        });
      } else {
        rec.center.x = sx;
        rec.center.z = sz;
      }
      this._seedLockFieldId = fieldId;
      return;
    }
    if (this._seedLockFieldId && this._kernel.has(this._seedLockFieldId)) {
      const deadId = this._seedLockFieldId;
      this._kernel.unregister(deadId);
      for (const id of Object.keys(rt.hitches || {})) {
        if (rt.hitches[id] && rt.hitches[id].fieldId === deadId) delete rt.hitches[id];
      }
    }
    this._seedLockFieldId = null;
  },

  // Ring-entry edge trigger: a body the rope delivers into the lock-ring (or loose mass that
  // drifts in) latches a hitch and gets clamped to the anchor. Edge-triggered, never level —
  // a body freed inside the ring by re-roping must not re-latch until it exits and returns.
  // Ships and drones never auto-catch: the ring is a parking tool, not a passive trap.
  _syncHitches(state, rt) {
    if (rt.hitches) {
      for (const id of Object.keys(rt.hitches)) {
        const rec = rt.hitches[id];
        // Object.keys stringifies numeric entity ids — look up both forms or every
        // legitimate hitch is swept the tick after it latches.
        const ent = state.entities && state.entities.get
          ? (state.entities.get(id) || state.entities.get(Number(id)))
          : null;
        // A live occupant at a recycled id is not the body that latched — without the
        // generation proof the hitch frame-locks a foreign hull until it leaves range.
        const recycled = rec && rec.generation != null
          && (ent ? ent.occupantGeneration : null) !== rec.generation;
        if (!rec || !ent || ent.alive === false || recycled || !this._kernel.has(rec.fieldId)) delete rt.hitches[id];
      }
    }
    const field = this._seedLockFieldId ? this._kernel.get(this._seedLockFieldId) : null;
    // Two-map swap keeps the edge memory zero-alloc: prev holds last tick's membership,
    // ring is the cleared spare written fresh this tick.
    const prev = this._insideRing || (this._insideRing = new Map());
    const ring = this._insideRingPrev || (this._insideRingPrev = new Map());
    ring.clear();
    this._insideRing = ring;
    this._insideRingPrev = prev;
    if (!field) return;
    const latch = (ent) => {
      if (!ent || ent.id == null || !ent.pos || ent.alive === false) return;
      // The anchor itself is never its own catch — roping the seed is the primary verb and a
      // self-hitch is pure toast/cue noise — and only bodies the kernel can move take a hitch
      // (a tethered station or chunk of static rock would be a junk record).
      if (ent.id === field.sourceId || ent.type === 'massSeed') return;
      if (!isDynamicPhysicsBodyEntity(ent)) return;
      const inside = fieldContainsPoint(field, ent.pos.x, ent.pos.z);
      ring.set(ent.id, inside);
      if (!inside || prev.get(ent.id) === true) return;
      if (rt.hitches[ent.id] || rt.hitches[String(ent.id)]) return;
      if (Object.keys(rt.hitches).length >= 16) return;
      const rec = this.latchFieldHitch(state, ent.id, field.id);
      if (rec) {
        this.bus.emit('toast', { text: 'Hitched to the anchor', kind: 'info', ttl: 1.6 });
        this.bus.emit('audio:cue', { id: 'lock_acquired' });
        this._emitDeployCue('seed', field.center.x, field.center.z, field.radius);
      }
    };
    // The rope is the delivery verb: whatever the player is towing gets checked this tick.
    const tether = state.player && state.player.tether;
    const tetheredId = tether && tether.active ? tether.targetId : null;
    if (tetheredId != null) {
      const ent = state.entities && state.entities.get
        ? (state.entities.get(tetheredId) || state.entities.get(String(tetheredId)))
        : null;
      latch(ent);
    }
    // Loose mass drifting through the ring is caught: same edge rule, same latch.
    const index = state && state.entityIndex;
    const lists = [];
    if (entityIndexMarked(index)) {
      lists.push(index.asteroids, index.pickups, index.wrecks, index.payloads, index.mines);
    } else {
      lists.push(state && state.entityList);
    }
    for (const list of lists) {
      if (!Array.isArray(list)) continue;
      for (const ent of list) {
        if (!ent || ent.alive === false || !ent.pos) continue;
        if (!FIELD_LOOSE_TYPES.has(ent.type) && !(ent.data && ent.data.majorDebris)) continue;
        latch(ent);
      }
    }
  },

  update(dt, state) {
    // A wave transition can retire the population before its step.
    broodPowerPass.get(state)?.finish();
    // Even a skipped force tick retires feedback from the preceding pass.
    this._fieldForcePass++;
    const rt = ensureRuntime(state);
    this._familyDt = dt;
    // OVH-01c2 conjurer_echo — a pending second fire lands before any idle/quiet latch can
    // starve it (the first fire keeps the kernel non-idle for its whole duration anyway).
    this._drainPilotEcho(state, rt);
    // The set of entity ids a live field claims this tick, published for the activity
    // classifier's FIELD_DRIVEN pin — a shelved hull freezes mid-pull and strands its queued
    // impulses forever. Cleared up front so every no-force path (gate/non-flight/quiet/idle)
    // leaves it empty; _applyForces refills it once field force runs.
    const fieldsRuntime = state.fieldsRuntime || (state.fieldsRuntime = {});
    const affectedIds = this._affectedIds || (this._affectedIds = new Set());
    affectedIds.clear();
    fieldsRuntime.affectedIds = affectedIds;
    if (state.mode !== 'flight') {
      // Not flying (docked / station): apply no forces, but still tick expiry + destruction so a
      // field never outlives its bounded lifetime while the player is away, and keep the cone off.
      if (rt.coneActive) this._setConeActive(state, rt, false, FIELD_END_REASONS.toggledOff);
      if (this._comboQueue) this._comboQueue.length = 0;
      this._syncSkimSheet(state, rt);
      this._syncEmitters(state, rt, /*applyForces*/ false, dt);
      this._syncSeedLockField(state, rt);
      this._syncHitches(state, rt);
      // Deferred well-contact records must drain while docked too — otherwise a body
      // touched just before docking holds stale bookkeeping until the next flight.
      this._flushEndedWells(state);
      this._publish(state, rt, 0, 0, 0);
      this._fieldsIdleQuiet = null;
      state.fieldsRuntime = state.fieldsRuntime || {};
      state.fieldsRuntime.quietLatched = false;
      return;
    }
    const casts = this._handleInput(state, rt);
    // The receiving brake rides input like the cone: it must run before the idle-quiet
    // latch below, or a long quiet tow would pause the brake the player is holding.
    syncRookReceivingBrake(this, state, dt);
    // The Tethys deck's drag rides the same seam: impulses queued on pods the
    // scale owner already recorded, before the idle-quiet latch can skip a tick.
    syncKesslerDeckDamping(this, state, dt);
    // Skim sheet mirrors the planet collector latch — must run even when the kernel is empty
    // so turning the scoop on can arm a sheet without a pre-existing field.
    this._syncSkimSheet(state, rt);
    // Quiet flight: no player cone/deployed/anchored/npc/skim and an empty kernel — after
    // npc-plan-cadence, deepen with an idle quiet latch: skip the discover walk and the
    // quiet-path producers for up to 0.5 s while membership is stable; wake on entity-index
    // bump, rescan, or leaving idle (input/skim already ran above and clear idle when the
    // player deploys). A queued Combo keeps the tick live: the well that set it up may already have expired, and
    // the queue drains only after the force pass (agy2 delta review).
    let idle = fieldsIdleSnapshot(rt, this._kernel, state) && !(this._comboQueue && this._comboQueue.length > 0);
    if (idle) {
      const membership = fieldsMembershipVersion(state);
      const tick = state.tick | 0;
      const quiet = this._fieldsIdleQuiet;
      if (quiet
        && membership !== null
        && quiet.membership === membership
        && ((tick - (quiet.armedTick | 0)) < FIELDS_IDLE_QUIET_RESCAN_TICKS)
        && (!this._wellBodies || this._wellBodies.size === 0)) {
        state.fieldsRuntime = state.fieldsRuntime || {};
        state.fieldsRuntime.quietLatched = true;
        // Kernel is empty, but a tar cloud or a mine on the rim still needs its read.
        this._publishFamilyRead(state, rt, dt);
        return;
      }
      // Refuse latch while any awake scavenger/sweeper/salvor/anchor role exists — those
      // still need the cadenced discover walk so loose-mass cones can arm (PQ-147.01).
      // Also refuse if entity index is absent (membership is null) so fallback stays truthful.
      const refuseLatch = membership == null || anyNpcFieldRoleInterest(state);
      if (refuseLatch) this._fieldsIdleQuiet = null;
      // Producers must stay live while unlatched-idle: a mass-seed ring or a newly
      // orbit-capable host has to bootstrap out of an empty kernel, the cadenced
      // NPC discover lets a scavenger spin up, and deferred well bookkeeping
      // still needs its flush so external unregisters retire cleanly.
      this._syncSeedLockField(state, rt);
      this._syncNpcFields(state, rt);
      // First-ever scan fires immediately so a fitted host doesn't wait out the
      // cadence; later rescans ride the NPC plan period.
      if (this._orbitScanned !== true || ((state.tick | 0) % NPC_FIELD_PLAN_PERIOD_TICKS) === 0) this._syncOrbit(state);
      // Hitch bookkeeping must still run: its prev/inside swap is what ages out
      // ring-membership memory, and a same-tick latch on a just-registered seed
      // ring matches the non-idle order.
      this._syncHitches(state, rt);
      this._flushEndedWells(state);
      idle = fieldsIdleSnapshot(rt, this._kernel, state);
      if (idle) {
        if (!refuseLatch) this._fieldsIdleQuiet = { membership, armedTick: tick };
        this._publish(state, rt, 0, 0, 0);
        state.fieldsRuntime = state.fieldsRuntime || {};
        state.fieldsRuntime.quietLatched = !refuseLatch;
        return;
      }
      // A producer armed something (seed ring / NPC cone / hitch) — fall through
      // to the live force path with the latch disarmed.
      this._fieldsIdleQuiet = null;
    } else if (this._fieldsIdleQuiet) {
      this._fieldsIdleQuiet = null;
    }
    this._syncCone(state, rt, casts?.find(c => c.power === 'rig')?.contacts);
    this._syncNpcFields(state, rt);
    this._syncAnchoredFields(state, rt);
    this._syncOrbit(state);
    this._syncEmitters(state, rt, /*applyForces*/ true, dt);
    this._knots.tick(state, rt, dt);
    this._knots.publish(state, collectorFitted(state));
    this._syncSeedLockField(state, rt);
    this._syncHitches(state, rt);
    // _syncEmitters returns nothing; force application happens in _applyForces so the accel sum can
    // be published. Order: geometry settled → forces → publish.
    this._collectingLoads = !!casts;
    const applied = this._applyForces(dt, state, rt);
    this._collectingLoads = false;
    if (casts) for (const cast of casts) this._reportCast(state, cast, dt);
    this._castLoads = null;
    // PT-FIX-C item 4 — queued combos fire HERE, after the force pass: iterative, capped, and
    // never inside the membership loop that queued them.
    this._drainComboQueue(state);
    const ph = getSimStepProfiler();
    const phT = ph.active ? nowNs() : 0;
    this._publish(state, rt, applied.queries, applied.affected, applied.accelSum);
    if (ph.active) ph.record('fields.publish', nowNs() - phT);
    state.fieldsRuntime = state.fieldsRuntime || {};
    state.fieldsRuntime.quietLatched = false;
  },

  _onEntitySpawned(payload) {
    const entity = payload && payload.entity;
    if (!entity || entity.alive === false) return;
    if (entity.data?.rookBooth === true) noteRookPadSpawned(this.state, entity);
    this._registerAnchoredField(entity);
  },

  _registerAnchoredField(entity) {
    const data = entity && entity.data;
    const anchor = data && data.fieldAnchor;
    if (!anchor || !this._kernel) return null;
    const defKey = String(anchor.defKey || anchor.fieldDef || 'anchorSnare');
    const def = FIELD_DEFS[defKey];
    if (!def) return null;
    const rt = ensureRuntime(this.state);
    const existing = Object.values(rt.anchored).find((rec) => rec && rec.sourceId === entity.id);
    if (existing && this._kernel.has(existing.fieldId)) return existing.fieldId;
    // An enemy snare is not one of the player's six wells. Filling the player cap
    // used to refuse the anchor, so the kite plan survived the specialist.
    if (defKey !== 'anchorSnare' && playerOwnedFieldCount(this._kernel) >= FIELD_MAX_ACTIVE) return null;
    const now = nowOf(this.state);
    const swarmAnchor = isSwarmSpecialistRun(this.state) && data.runCohort === 'survival'
      && swarmSpecialistKind(data.lootTableId || data.enemyTypeId) === 'anchor';
    const swarmTuning = SWARM_SPECIALIST_TUNING.anchor;
    const spinupTicks = swarmAnchor ? 0
      : Math.max(0, Math.floor(Number(anchor.spinupTicks ?? def.spinupTicks) || 0));
    const fieldId = String(anchor.fieldId || `field_anchor_${entity.id}`);
    const radius = swarmAnchor ? swarmTuning.activeRadius : positive(anchor.radius, def.radius);
    const strength = swarmAnchor ? swarmTuning.activeStrength : positive(anchor.strength, def.strength);
    const record = this._kernel.register({
      id: fieldId,
      kind: def.kind,
      center: { x: entity.pos.x, z: entity.pos.z },
      radius,
      strength: swarmAnchor || spinupTicks > 0 ? 0 : strength,
      damping: positive(anchor.damping, def.damping || 0),
      falloff: positive(anchor.falloff, def.falloff),
      // SWARM-GRIND-01 — annular hold keys ride the anchor like every other authored shape
      // knob. Zero/nonpositive reads as "no dead zone" exactly as it does on a def.
      innerRadius: positive(anchor.innerRadius, def.innerRadius || 0),
      innerSoft: positive(anchor.innerSoft, def.innerSoft || 0),
      innerDamping: positive(anchor.innerDamping, def.innerDamping || 0),
      durationS: Infinity,
      sourceId: entity.id,
      ownerId: entity.id,
      team: entity.team,
      createdAt: now,
      maxAffected: positive(anchor.maxAffected, def.maxAffected),
      tag: swarmAnchor ? 'swarm_specialist' : anchor.presentationTag || 'environmental',
      filters: {
        ...(anchor.filters && typeof anchor.filters === 'object' ? anchor.filters : {}),
        excludeId: entity.id,
      },
    });
    rt.anchored[fieldId] = {
      fieldId,
      defKey,
      sourceId: entity.id,
      // Spawn-time equipment: the well arms itself once the authored spinup elapses (the
      // pre-PB-TAC-B behavior, kept for hull-only fixtures and save rebuilds). The SF-049
      // doctrine cycle — driven through setAnchorArmed by the specialist verb — modulates
      // `armed` per engagement: disarmed on the approach/recovery legs, re-armed with a fresh
      // spinup only across the telegraphed commit.
      armed: !swarmAnchor,
      spinupTicks,
      activateTick: (this.state.tick | 0) + spinupTicks,
      strength,
      radius,
      swarmSpecialist: swarmAnchor,
    };
    this.bus.emit('fields:anchorRegistered', {
      fieldId,
      sourceId: entity.id,
      kind: defKey,
      radius,
      activateTick: rt.anchored[fieldId].activateTick,
    });
    this._emitDeployCue('well', entity.pos.x, entity.pos.z, radius);
    return record.id;
  },

  _releaseSwarmSpecialistAnchors(reason = 'release') {
    if (!this._kernel || !this.state) return 0;
    const rt = ensureRuntime(this.state);
    let count = 0;
    for (const [fieldId, rec] of Object.entries(rt.anchored || {})) {
      if (!rec?.swarmSpecialist) continue;
      this._kernel.unregister(fieldId, reason);
      delete rt.anchored[fieldId];
      if (this.bus) this.bus.emit('fields:ended', { fieldId, sourceId: rec.sourceId,
        kind: rec.defKey, reason });
      count++;
    }
    return count;
  },

  /** Register a newly-created anchored body before its synchronous purchase transaction commits. */
  registerAnchoredField(state, entity) {
    const s = state && state.entities ? state : this.state;
    if (!s || s !== this.state || !entity || entity.alive === false
      || !entity.data?.fieldAnchor || !this._kernel) return null;
    return this._registerAnchoredField(entity);
  },

  _syncAnchoredFields(state, rt) {
    const ids = Object.keys(rt.anchored || {});
    for (const fieldId of ids) {
      const rec = rt.anchored[fieldId];
      const entity = state.entities && state.entities.get ? state.entities.get(rec.sourceId) : null;
      if (!entity || entity.alive === false) {
        this._kernel.unregister(fieldId);
        delete rt.anchored[fieldId];
        this.bus.emit('fields:ended', { fieldId, kind: rec.defKey, reason: FIELD_END_REASONS.destroyed });
        continue;
      }
      // The force owner must honor incapacitation even when tactical AI skips this hull.
      // Latch interruption once so repeated disabled ticks cannot postpone recovery forever.
      if (rec.swarmSpecialist === true && (entity.data?.disabled === true
        || entity.data?.stunned === true || entity.hull <= 0)) {
        rec.armed = false;
        const view = entity.data?.swarmSpecialist;
        if (view && !view.interrupted) {
          view.interrupted = true;
          view.interruptedAt = state.tick | 0;
          view.phase = 'recovery';
          view.phaseStartedAt = view.interruptedAt;
          view.phaseEndsAt = view.interruptedAt + SWARM_SPECIALIST_TUNING.anchor.recoveryTicks;
        }
        if (view) view.anchorActive = false;
      }
      this._kernel.update(fieldId, {
        center: { x: entity.pos.x, z: entity.pos.z },
        // SF-049: `armed` is the doctrine cycle's gate (default true for hull-record rebuilds).
        // An unarmed or still-spinning well exerts no pull — the zone bites only after its
        // controller telegraphed the commit and the spinup elapsed.
        strength: rec.armed !== false && (state.tick | 0) >= rec.activateTick ? rec.strength : 0,
      });
    }
  },

  /**
   * SF-049 (PB-TAC-B): the anchor doctrine cycle's handle on its well. The specialist verb
   * drives it per decision tick: armed across the telegraphed commit (field_spool ->
   * anchor_hold), disarmed on every other leg, so a recovery always separates two bites and a
   * re-arm restarts the hull's own spinup. Idempotent while the request is unchanged — an
   * already-armed well is NOT re-spun. Returns the live record state (the owner's confirmation)
   * or null when no well belongs to this source.
   */
  setAnchorArmed(state, sourceId, armed, tick = null) {
    const s = state && state.entities ? state : this.state;
    if (!s || sourceId == null) return null;
    const rt = ensureRuntime(s);
    const rec = Object.values(rt.anchored || {}).find((row) => row && row.sourceId === sourceId);
    if (!rec) return null;
    const want = armed === true;
    if (rec.armed !== want) {
      rec.armed = want;
      if (want) {
        const now = Number.isInteger(tick) ? tick : (s.tick | 0);
        rec.activateTick = now + (Number(rec.spinupTicks) || 0);
      }
    }
    return { fieldId: rec.fieldId, armed: rec.armed === true, activateTick: rec.activateTick, radius: rec.radius };
  },

  /** Retire every anchored field owned by this physical entity immediately. */
  unregisterAnchoredFields(state, sourceId, reason = 'owner_removed') {
    const s = state && state.entities ? state : this.state;
    if (!s || sourceId == null || !this._kernel) return 0;
    const rt = ensureRuntime(s);
    let removed = 0;
    for (const [fieldId, rec] of Object.entries(rt.anchored || {})) {
      if (!rec || rec.sourceId !== sourceId) continue;
      this._kernel.unregister(fieldId, 'retired');
      delete rt.anchored[fieldId];
      if (this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('fields:ended', { fieldId, kind: rec.defKey, reason });
      }
      removed++;
    }
    return removed;
  },

  _rebuildAnchoredFieldsFromEntities() {
    const state = this.state;
    if (!state) return;
    const source = state.entityList || [];
    for (const entity of source) {
      if (entity && entity.alive !== false) this._registerAnchoredField(entity);
    }
  },

  // ── input / deploy ─────────────────────────────────────────────────────────────────────────

  _handleInput(state, rt) {
    const actions = state.input && state.input.actions;
    if (!actions) return;
    if (!actions.deployWell && !actions.deployRepulsor && !actions.toggleClearingCone) return;
    const casts = [];
    if (actions.deployWell) { actions.deployWell = false; this._deployRadial(state, rt, 'well', { casts }); }
    if (actions.deployRepulsor) { actions.deployRepulsor = false; this._deployRadial(state, rt, 'repulsor', { casts }); }
    if (actions.toggleClearingCone) { actions.toggleClearingCone = false; this._toggleCone(state, rt, casts); }
    return casts;
  },

  // Only the first force pass of a manual deployment reports. Reuse the admitted
  // lives and solver feedback, including mass, status, cap and constraint exclusions.
  _reportCast(state, cast, dt) {
    const { fieldId, power, contacts, readyAt } = cast;
    const field = this._kernel.get(fieldId);
    if (!field) return powerOutcome(this.bus, state, power, 'miss');
    const selected = lockedBody(state);
    let immune = null;
    if (selected && fieldContainsPoint(field, selected.pos.x, selected.pos.z)
      && (!isForceableFieldBody(selected) || selected.physicsBody === false
        || !couplingScale(fieldBodyProfile(selected, state)))) immune = selected;
    // Prefer the solver's own per-field contribution, including a pressure front.
    // Its drawing pool is capped. Additional bodies still have per-slot feedback.
    const seen = new Set();
    for (const load of this._castLoads || []) {
      if (load.fieldId !== fieldId) continue;
      const body = state.entities.get(load.targetId);
      if (!body || body.occupantGeneration !== load.generation) continue;
      contacts.push(powerContact(body, load.dx, load.dz));
      seen.add(body.id);
    }
    for (const [body, membership] of this._affected) {
      if (seen.has(body.id) || !membership.includes(field)) continue;
      const sample = this._acceptedSampleIfCurrent(body);
      if (!sample) {
        if (!immune && !couplingScale(fieldBodyProfile(body, state))) immune = body;
        continue;
      }
      let { ax, az } = sample;
      if (membership.length > 1) {
        // The delivered sum can include an opposing well. Attribute only this
        // field's share, using the kernel's own post-cap contribution rows.
        const profile = fieldBodyProfile(body, state);
        profile.primed = fieldEntityIsPrimed(this.registry, state, body);
        const receipt = { entries: [] };
        sampleFieldAcceleration(body.pos, fieldVelocityTermApplies(body, profile) ? body.vel : null,
          membership, nowOf(state), profile, {}, receipt);
        const part = receipt.entries.find(row => row.field === field);
        if (!part) continue;
        ax = part.ax; az = part.az;
      }
      if (ax || az) contacts.push(powerContact(body, ax * dt, az * dt));
    }
    // Collateral movement still reaches the field effects when the marked hull resists.
    const blockedLock = immune && immune === selected && !contacts.some(c => c.targetId === selected.id);
    const report = { power, contacts, target: immune, pos: field.center, readyAt, selected, blockedLock, collector: cast.collector };
    if (power !== 'rig' && state.swarmBrood?.aliveCount && state.run?.phase === 'active') {
      let pass = broodPowerPass.get(state);
      if (!pass) {
        const pending = new Map();
        pass = {
          add(id, serial, x, z, dx, dz) {
            pending.get(id)?.contacts.push({ targetId: 'brood:' + serial, targetGeneration: serial,
              x, z, dx, dz, effect: 'impulse' });
          },
          finish: () => {
            broodPowerPass.delete(state);
            for (const cast of pending.values()) this._finishCast(state, cast);
          },
          pending,
        };
        broodPowerPass.set(state, pass);
      }
      pass.pending.set(fieldId, report);
    } else this._finishCast(state, report);
  },

  _finishCast(state, cast) {
    const { power, contacts, target: immune } = cast;
    const captured = contacts.some(c => c.effect === 'capture');
    const result = cast.blockedLock ? 'immune' : captured ? 'captured' : contacts.length ? 'hit' : immune ? 'immune'
      : power === 'rig' ? 'opened' : cast.collector ? 'deployed' : 'miss';
    powerOutcome(this.bus, state, power, result, cast);
  },

  /**
   * conjurer_echo — fire the remembered second shot: the SAME deploy path (a real emitter, a real
   * kernel field, real force) at the first fire's aim point and radius, at half its strength,
   * free of the cooldown the first shot started. Sim time only; the queue is bounded and cleared
   * on every fields boundary.
   */
  _queueBlackHole() {
    const state = this.state;
    if (!state || !pilotHas(state, 'evolution_black_hole')) return;
    const player = this._player(state);
    if (!player || !player.pos) return;
    const queue = this._pilotEcho || (this._pilotEcho = []);
    if (queue.length >= 8) queue.shift();
    queue.push({ kind: 'well', center: { x: player.pos.x, z: player.pos.z }, at: nowOf(state), scale: 2 });
  },

  _drainPilotEcho(state, rt) {
    const queue = this._pilotEcho;
    if (!queue || queue.length === 0) return;
    const now = nowOf(state);
    for (let i = queue.length - 1; i >= 0; i--) {
      const rec = queue[i];
      if (rec.at > now) continue;
      queue.splice(i, 1);
      this._deployRadial(state, rt, rec.kind, {
        free: true,
        echo: true,
        center: rec.center,
        radius: rec.radius,
        strength: rec.strength,
        strengthScale: Number.isFinite(rec.scale) ? rec.scale : PILOT_ECHO_STRENGTH,
      });
    }
  },

  /** The Bomb's blast touches every body it reaches (bombs.js and impulseCharges receipts).
   * PT-FIX-C item 4 — a combo's OWN detonation receipt (trigger 'pilot_combo') never touches:
   * combos must not breed combos, whatever else the blast sets off. */
  _noteBombComboTouch(payload) {
    const state = this.state;
    if (!state || payload.ownerId == null || String(payload.ownerId) !== String(state.playerId)) return;
    if (payload.trigger === 'pilot_combo') return;
    if (!Array.isArray(payload.hits)) return;
    for (const id of payload.hits) {
      const body = state.entities && state.entities.get ? state.entities.get(id) : null;
      if (body) this._notePowerComboTouch(state, body, 'bomb');
    }
  },

  /** One body's membership in the live player power fields this force pass (Pull/Shove/Rig/Pin). */
  _noteFieldComboTouches(state, rt, body, fields) {
    if (!pilotHas(state, 'conjurer_combo')) return;
    for (let i = 0; i < fields.length; i++) {
      const verb = this._playerPowerVerbOfField(state, rt, fields[i]);
      if (verb) this._notePowerComboTouch(state, body, verb);
    }
  },

  _playerPowerVerbOfField(state, rt, field) {
    if (!field || field.ownerId == null || String(field.ownerId) !== String(state.playerId)) return null;
    const deployed = rt.deployed[field.id];
    if (deployed && deployed.powerVerb) return deployed.powerVerb;
    if (rt.coneFieldId === field.id) return 'rig';
    if (rt.skimFieldId === field.id) return 'rig';
    if (this._seedLockFieldId === field.id) return 'pin';
    return null;
  },

  /**
   * conjurer_combo — a body touched by two different powers inside PILOT_COMBO_WINDOW_S detonates:
   * the Bomb's blast at 60 % strength at that body (impulseCharges owns the blast; the detonation
   * is credited to the player), at most once per body per window. PT-FIX-C item 4: the touch only
   * QUEUES — the blast fires from _drainComboQueue after the force pass, at most
   * PILOT_COMBO_MAX_BLASTS_PER_TICK per tick, so a pack of bodies can never recurse or spike a
   * single tick. The ledger row carries the body's occupant generation, so a recycled id
   * inherits nothing. Sim time only; cleared with the fields runtime.
   */
  _notePowerComboTouch(state, body, power) {
    if (!pilotHas(state, 'conjurer_combo')) return;
    if (!body || body.alive === false || body.id === state.playerId || !body.pos) return;
    const now = nowOf(state);
    const generation = occupantGenerationOf(body);
    let rec = this._comboTouches.get(body.id);
    if (!rec || rec.generation !== generation || now - rec.lastAt > PILOT_COMBO_WINDOW_S) {
      if (this._comboTouches.size >= PILOT_COMBO_LEDGER_CAP) {
        // Insertion-order FIFO: the oldest row dies, never the just-touched body.
        this._comboTouches.delete(this._comboTouches.keys().next().value);
      }
      rec = { generation, touches: new Map(), lastAt: now, detonatedAt: -Infinity };
      this._comboTouches.set(body.id, rec);
    }
    let partner = null;
    for (const [verb, at] of rec.touches) {
      if (verb !== power && now - at <= PILOT_COMBO_WINDOW_S) { partner = verb; break; }
    }
    rec.touches.set(power, now);
    rec.lastAt = now;
    if (partner == null || now - rec.detonatedAt < PILOT_COMBO_WINDOW_S) return;
    // Close the row and queue: "once per body per window" is paid HERE, whether or not this
    // tick's blast cap has room left for it. The blast itself never runs inside the force pass
    // or inside a detonation receipt.
    rec.touches.clear();
    rec.detonatedAt = now;
    const queue = this._comboQueue || (this._comboQueue = []);
    if (queue.length >= PILOT_COMBO_MAX_BLASTS_PER_TICK) return;
    queue.push({ body, partner, power, at: now });
  },

  /**
   * Fire the queued combos — iteratively, after the force pass, at most
   * PILOT_COMBO_MAX_BLASTS_PER_TICK per tick. Entries the cap cannot serve this tick are spent
   * (their rows already closed); a blast's own receipt is ignored by _noteBombComboTouch, so
   * nothing here can re-enter the queue synchronously.
   */
  _drainComboQueue(state) {
    const queue = this._comboQueue;
    if (!queue || queue.length === 0) return;
    const charges = this.registry && typeof this.registry.get === 'function'
      ? this.registry.get('impulseCharges') : null;
    if (!charges || typeof charges.comboBlast !== 'function') {
      queue.length = 0;
      return;
    }
    const now = nowOf(state);
    let fired = 0;
    while (queue.length > 0 && fired < PILOT_COMBO_MAX_BLASTS_PER_TICK) {
      const entry = queue.shift();
      const body = entry.body;
      if (!body || body.alive === false || !body.pos) continue;
      if (now - entry.at > PILOT_COMBO_WINDOW_S) continue; // the window closed while queued
      const result = charges.comboBlast(state, { x: body.pos.x, z: body.pos.z }, state.playerId, {
        trigger: 'pilot_combo',
      });
      if (!result) continue;
      fired += 1;
      this.bus.emit('pilot:comboDetonated', {
        sourceId: state.playerId,
        targetId: body.id,
        powers: [entry.partner, entry.power],
        pos: { x: body.pos.x, z: body.pos.z },
        tick: state.tick,
      });
    }
    queue.length = 0;
  },

  _player(state) {
    return state.entities && state.entities.get ? state.entities.get(state.playerId) : null;
  },

  _deployBlocked(state, player) {
    if (!player || !player.alive) return true;
    if (player.flags && player.flags.docked) return true;
    if (state.ui && state.ui.screenStack && state.ui.screenStack.length > 0) return true;
    return false;
  },

  /**
   * One-off Shove of a chosen radius (Swarm drop `big_bang`, src/systems/swarmDrops.js): the SAME
   * repulsor deploy as the Shove key — emitter, kernel record, phase table, retirement — but at
   * `radius`, free of the player's cooldown and without starting one. Returns the field id or null.
   */
  deployOneOffShove(radius) {
    const state = this.state;
    if (!state || !(Number(radius) > 0)) return null;
    const rt = ensureRuntime(state);
    this._deployRadial(state, rt, 'repulsor', { radius: Number(radius), free: true });
    const player = this._player(state);
    const fieldId = player ? `field_repulsor_oneoff_${state.tick}_${player.id}` : null;
    return fieldId && rt.deployed[fieldId] ? fieldId : null;
  },

  _deployRadial(state, rt, kind, opts = null) {
    const free = !!(opts && opts.free);
    const player = this._player(state);
    if (this._deployBlocked(state, player)) return;
    // The Collector Maw (packet 05) makes Pull a collector with an explicit next action: with a knot
    // the key is its focus/commit (never a second deploy that could steal the ball), with an empty
    // collector it replaces it, otherwise it drops one. Fitting is the role choice; the rail and the
    // held-key preview print the current role and next action.
    let collector = false;
    let replacing = null;
    const echoDeploy = !!(opts && opts.echo);
    if (kind === 'well' && !echoDeploy && collectorFitted(state)) {
      const intent = this._knots.intent(state, rt);
      if (intent === 'busy') return powerOutcome(this.bus, state, 'pull', 'busy');
      if (intent === 'release') {
        const target = state.entities.get(state.fieldsRuntime?.collector?.coreId);
        const release = this._knots.commit(state, rt, player);
        powerOutcome(this.bus, state, 'pull', release.ok ? 'released' : 'busy', { target });
        this._knots.publish(state, true);
        return;
      }
      collector = true;
      if (intent === 'replace') replacing = this._knots.own(state, rt);
    }
    const def = collector
      ? { ...FIELD_DEFS.well, durationS: COLLECTOR_KNOT.durationS, cooldownS: COLLECTOR_KNOT.cooldownS, hull: COLLECTOR_KNOT.hull }
      : FIELD_DEFS[kind];
    const now = nowOf(state);
    // S1 feel (audit P4/P5), one feel in both doors since EC-G18: Pull deploys as a
    // yank-and-hold and Shove as a punch that fades — a phase table stamped onto the same
    // kernel record, in Adventure exactly as in Swarm. Only the collector knot keeps its def.
    // POWERS-PHYSICS-1's tuning rides the same table when its switch is on, so the live field
    // and the preview read one law (never a second force path).
    const swarmPhases = collector ? null : oneFeelPhaseTable(kind, pilotFieldDurationMult(kind, player, state));
    const deployDurationS = swarmPhases ? swarmPhases.punchS + swarmPhases.fadeS : def.durationS;
    // A01-05 Wide Bore take: power cooldowns read the run ledger's own multiplier.
    // OVH-01c2 conjurer_quick_cast: …and the pilot record's own (×0.75 with the node).
    const deployCooldownS = (swarmPhases ? oneFeelCooldownS(kind) : def.cooldownS)
      * swarmFieldCooldownScale(state)
      * pilotPowerCooldownScale(state, kind === 'well' ? 'pull' : 'shove');
    const cd = rt.cooldowns[kind] || 0;
    if (!free && now < cd) {
      rt.lastDenial = { kind, reason: 'cooldown', at: now, readyAt: cd };
      this.bus.emit('fields:deployDenied', { kind, reason: 'cooldown', readyAt: cd });
      powerOutcome(this.bus, state, kind === 'well' ? 'pull' : 'shove', 'cooldown', { readyAt: cd });
      this.bus.emit('toast', { text: `${kind === 'well' ? 'Pull' : 'Shove'} recharging — ${Math.ceil(cd - now)}s`, kind: 'warn', ttl: 1.6 });
      return;
    }

    // Placement: the Well is thrown to the aim point (up to deployRange); the Repulsor drops at the
    // ship (behind you mid-chase). The one rule the held-key preview also reads.
    const spec = collector
      ? { ...playerFieldSpec(kind, player, state), durationS: def.durationS }
      : { ...playerFieldSpec(kind, player, state), durationS: deployDurationS };
    // Authored one-off radii (Swarm drops) override the player's resolved cast.
    if (opts && opts.radius > 0) spec.radius = opts.radius;
    // OVH-01c2 conjurer_echo — the second fire lands at the aim the first one used, and
    // conjurer_deep_cast — a held Pull key deepens the well it releases (aimed powers only; the
    // collector knot and the press-fired Shove keep their authored strength).
    if (opts && opts.center) spec.center = opts.center;
    if (kind === 'well' && !collector) spec.strength *= pilotPowerDepthScale(state, 'pull');
    if (opts && Number.isFinite(opts.strength)) spec.strength = opts.strength;
    if (opts && opts.strengthScale > 0) spec.strength *= opts.strengthScale;
    const cx = spec.center.x, cz = spec.center.z;

    // Replacing an empty collector: recall the old emitter first (its cooldown gate passed above).
    if (replacing) {
      this._retireDeployed(state, rt, replacing.rec, FIELD_END_REASONS.replaced);
      this.bus.emit('toast', { text: 'Collector recalled — new one dropped', kind: 'info', ttl: 1.4 });
    }
    // Enforce the active-field cap by retiring the oldest deployed emitter (bounded work + read).
    this._enforceCap(state, rt);

    const spawnEntity = this.helpers && this.helpers.spawnEntity;
    if (typeof spawnEntity !== 'function') return;
    advanceEntityIdPastOccupied(state);
    const fieldId = free ? `field_${kind}_oneoff_${state.tick}_${player.id}` : `field_${kind}_${state.tick}_${player.id}`;
    const expireAt = now + deployDurationS;
    const emitter = spawnEntity({
      type: EMITTER_TYPE,
      pos: { x: cx, z: cz },
      vel: { x: 0, z: 0 },
      rot: 0,
      radius: def.emitterRadius,
      hull: def.hull,
      hullMax: def.hull,
      collides: true,
      collisionMask: Masks.PROJECTILE, // shootable by projectile sweeps only (mine/mass-seed family)
      physicsBody: { dynamic: false, ccd: false, material: EMITTER_MATERIAL, mass: 20, radius: def.emitterRadius },
      team: player.team,
      ownerId: player.id,
      ttl: deployDurationS + 1, // hard backstop; the system despawns on expireAt first
      data: {
        kind: 'field_emitter',
        fieldEmitter: true,
        fieldKind: kind,
        fieldId,
        ownerId: player.id,
        radius: spec.radius,
        expireAt,
        collector: collector || undefined,
      },
    });
    if (!emitter) {
      if (opts?.casts) powerOutcome(this.bus, state, kind === 'well' ? 'pull' : 'shove', 'full');
      return;
    }

    this._kernel.register({
      ...spec,
      id: fieldId,
      sourceId: emitter.id,
      createdAt: now,
      // The deploying hull never feels its own tool (same rule the enemy anchor snare applies to
      // its source hull): the Well/Repulsor exist to move OTHER bodies. Without this the
      // ship-centered Repulsor flings the player off-center on the first drift tick, and a
      // well dropped on the cursor yanks the player's own approach path.
      filters: { excludeId: player.id },
    });
    rt.deployed[fieldId] = collector
      ? { fieldId, kind, emitterId: emitter.id, deployedAt: now, expireAt, collector: true }
      : { fieldId, kind, emitterId: emitter.id, deployedAt: now, expireAt,
          // S1: the kernel record stays normalized, so the phase table rides the deployed
          // receipt; _applySwarmDeployedPhases rewrites strength/damping each force pass.
          swarmFeelPhases: swarmPhases || undefined,
          baseStrength: spec.strength, baseDamping: spec.damping || 0,
          // POWERS-PHYSICS-1 — the authored falloff the yank flattens from and returns to.
          baseFalloff: spec.falloff,
          // OVH-01c2 conjurer_combo — names the power whose field this is (key fires and their
          // echoes; a swarm drop's one-off free deploy stays unnamed).
          powerVerb: (!free || echoDeploy) ? (kind === 'well' ? 'pull' : 'shove') : undefined };
    if (!free) rt.cooldowns[kind] = now + deployCooldownS;
    opts?.casts?.push({ fieldId, power: kind === 'well' ? 'pull' : 'shove',
      contacts: [], readyAt: rt.cooldowns[kind], collector });
    rt.lastDenial = null;

    this.bus.emit('fields:deployed', collector
      ? { fieldId, kind, sourceId: emitter.id, center: { x: cx, z: cz }, radius: def.radius, expireAt, collector: true }
      : { fieldId, kind, sourceId: emitter.id, center: { x: cx, z: cz }, radius: spec.radius, expireAt });
    this._emitDeployCue(kind, cx, cz, spec.radius);
    if (kind === 'well') this._pullMarkLockedTarget(state, player, cx, cz, spec.radius, fieldId);
    if (collector) this._knots.publish(state, true);
    // OVH-01c2 conjurer_echo — the key's own fire schedules its second: half strength, 0.5 s of
    // sim time later, at this same aim point. The queue is bounded and dies on every boundary.
    if (!free && !collector && pilotHas(state, 'conjurer_echo')) {
      const queue = this._pilotEcho || (this._pilotEcho = []);
      if (queue.length >= 8) queue.shift();
      queue.push({
        kind,
        center: { x: cx, z: cz },
        radius: spec.radius,
        strength: spec.strength,
        at: now + PILOT_ECHO_DELAY_S,
      });
    }
    // CV-EAR: no generic UI confirm here — each power's own deploy voice arrives via the
    // fields:deployed → accessibility-cue path in audioSystem.
  },

  // PULL = the Well + the Gravity Marker (owner 2026-10-22, design/expansion/05_ASSET_ROSTER.md
  // §7.3). A well that lands on the player's locked target marks it, so the well grips it three
  // times as hard: the same GRAVITY_MARK status the retired marker gun applied (status →
  // fieldCoupling multiplier → fieldResponseMult in the field kernel). The status is scheduled
  // directly, like the well's own PINNED status, not routed as a hit, so dropping a well is never an
  // assault. Only a hostile hull or a non-ship body (rock, wreck, pod, cargo) is marked; a locked
  // civilian is left alone.
  _pullMarkLockedTarget(state, player, cx, cz, radius, fieldId) {
    const target = lockedBody(state);
    if (!target || target.physicsBody === false || !isForceableFieldBody(target) || !couplingScale(fieldBodyProfile(target, state))) return false;
    if (!pullMarkTargetEligible(state, player, target, cx, cz, radius)) return false;
    const kernel = this._combatKernel;
    if (!kernel || !kernel.statuses || typeof kernel.statuses.schedule !== 'function') return false;
    const runtime = ensureCombatant(state, target, kernel.catalog);
    if (!runtime) return false;
    kernel.statuses.schedule(target, runtime, { id: GRAVITY_MARK_STATUS_ID, stacks: 1 }, {
      attackerId: player.id,
      actionId: `field:${fieldId}:pull_mark`,
    });
    this.bus.emit('fields:pullMarked', { fieldId, targetId: target.id, targetGeneration: target.occupantGeneration });
    return true;
  },

  _toggleCone(state, rt, casts) {
    const player = this._player(state);
    if (this._deployBlocked(state, player)) return;
    // R17 / 03 §4: the second press fires the pack. Everything aboard leaves along the nose,
    // energised, and the Plow closes.
    const contacts = [];
    if (rt.coneActive && ensurePlow(rt).held.length > 0) {
      launchPlow({ state, rt, player, bus: this.bus, contacts });
    }
    const center = rt.coneActive && this._kernel.get(rt.coneFieldId)?.center;
    this._setConeActive(state, rt, !rt.coneActive, FIELD_END_REASONS.toggledOff);
    if (rt.coneActive) casts.push({ fieldId: rt.coneFieldId, power: 'rig', contacts });
    else powerOutcome(this.bus, state, 'rig', contacts.length ? 'launched' : 'folded', { contacts, selected: lockedBody(state), pos: center });
  },

  _setConeActive(state, rt, active, offReason) {
    if (active === rt.coneActive) return;
    const player = this._player(state);
    if (active) {
      if (this._deployBlocked(state, player)) return;
      const now = nowOf(state);
      const fieldId = `field_cone_${player.id}`;
      const coneSpec = playerFieldSpec('cone', player, state);
      const center = coneSpec.center;
      // R17: the wedge force shoves SHIPS aside; loose mass is captured by the Plow (plow.js).
      this._kernel.register({
        ...coneSpec, id: fieldId, sourceId: player.id, createdAt: now,
        filters: { ...(coneSpec.filters || {}), types: ['ship'] },
      });
      ensurePlow(rt).held.length = 0;
      rt.coneActive = true;
      rt.coneFieldId = fieldId;
      // CV-EAR: the cone's deploy is a fields:deployed emit like every other power (the wedge
      // only used coneToggled before, so the audio voice path never saw a player cone open).
      this.bus.emit('fields:deployed', {
        fieldId, kind: 'cone', sourceId: player.id, center, radius: coneSpec.radius, isPlayer: true,
      });
      this.bus.emit('fields:coneToggled', { active: true, fieldId });
    } else {
      if (rt.coneFieldId) this._kernel.unregister(rt.coneFieldId);
      const wasId = rt.coneFieldId;
      // Closing for any other reason (disrupted, docked, toggled with nothing aboard) lets go.
      const dropped = ensurePlow(rt).held.length;
      ensurePlow(rt).held.length = 0;
      if (dropped > 0) this.bus.emit('fields:plowDropped', { count: dropped, reason: offReason });
      rt.coneActive = false;
      rt.coneFieldId = null;
      this.bus.emit('fields:coneToggled', { active: false, fieldId: wasId, reason: offReason });
      this.bus.emit('audio:cue', { id: 'ui_deny', gain: 0.4 });
    }
  },

  _syncCone(state, rt, contacts) {
    if (!rt.coneActive || !rt.coneFieldId) return;
    const player = this._player(state);
    if (!player || !player.alive || (player.flags && player.flags.docked)) {
      this._setConeActive(state, rt, false, FIELD_END_REASONS.toggledOff);
      return;
    }
    const def = FIELD_DEFS.cone;
    const rot = finite(player.rot);
    this._coneDir.x = Math.cos(rot); this._coneDir.z = Math.sin(rot);
    this._coneCenter.x = player.pos.x + this._coneDir.x * def.originGap;
    this._coneCenter.z = player.pos.z + this._coneDir.z * def.originGap;
    const cone = this._kernel.update(rt.coneFieldId, { center: this._coneCenter, dir: this._coneDir });
    tickPlow({ state, rt, player, coneRadius: cone?.radius, contacts, dt: this._familyDt, helpers: this.helpers, bus: this.bus });
  },

  /**
   * PQ-147.01 — scavenger-doctrine NPCs hold a clearing cone when loose mass is nearby.
   * Same kernel, same wedge volume as the player cone. Not a damage aura.
   */
  applyNpcFieldPlan(state, entity) {
    if (!entity || entity.alive === false || entity.type !== 'ship') return null;
    if (state && entity.id === state.playerId) return null;
    const rt = ensureRuntime(state || this.state);
    const live = rt.npcFields[entity.id];
    const plan = planNpcFieldDeploy(entity, state || this.state, { radius: FIELD_DEFS.cone.radius,
      targetId: live?.targetId, targetGeneration: live?.targetGeneration });
    const tick = (state && state.tick) | 0;
    let wantOn = !!(plan && plan.action === 'on' && plan.kind === 'cone');
    if (!wantOn && live && live.industrial !== true && plan?.industrial !== true
      && plan?.reason !== 'combat_stood_down'
      && live.kind === 'cone' && tick < live.holdUntilTick) wantOn = true;
    if (wantOn && entity.flags && entity.flags.docked) wantOn = false;
    if (wantOn) {
      if (live && live.kind === 'cone' && this._kernel && this._kernel.has(live.fieldId)) {
        if ((live.industrial === true) === (plan?.industrial === true)) {
          if (plan && plan.action === 'on') live.holdUntilTick = tick + NPC_CONE_HOLD_TICKS;
          if (plan?.industrial === true) {
            const field = this._kernel.update(live.fieldId, { strength: plan.strength });
            field.filters.includeId = live.targetId = plan.massId;
            field.filters.includeGeneration = live.targetGeneration = plan.massGeneration;
          }
          return live.fieldId;
        }
        // A legacy saved worker cone (or a changed role) must adopt its current work policy
        // before this tick's forces. Combat cones retain their existing lifetime and hold.
        this._setNpcCone(state || this.state, rt, entity, false);
      }
      return this._setNpcCone(state || this.state, rt, entity, true, plan);
    }
    if (live) this._setNpcCone(state || this.state, rt, entity, false);
    return null;
  },

  _setNpcCone(state, rt, entity, active, plan = null) {
    if (!entity || !this._kernel) return null;
    const live = rt.npcFields[entity.id];
    if (active) {
      if (live && live.kind === 'cone' && this._kernel.has(live.fieldId)) return live.fieldId;
      if (npcOwnedFieldCount(this._kernel) >= FIELD_NPC_MAX_ACTIVE) return null;
      const def = FIELD_DEFS.cone;
      const industrial = plan?.industrial === true;
      const radius = industrial ? plan.radius : def.radius;
      const now = nowOf(state);
      const rot = finite(entity.rot);
      const dir = { x: Math.cos(rot), z: Math.sin(rot) };
      const center = { x: entity.pos.x + dir.x * def.originGap, z: entity.pos.z + dir.z * def.originGap };
      const fieldId = `field_cone_npc_${entity.id}`;
      this._kernel.register({
        id: fieldId,
        kind: def.kind,
        center,
        dir,
        radius,
        strength: industrial ? plan.strength : def.strength,
        falloff: def.falloff,
        halfAngleRad: def.halfAngleRad,
        edgeSoftRad: def.edgeSoftRad,
        volume: fieldVolumeOf(def),
        durationS: Infinity,
        sourceId: entity.id,
        ownerId: entity.id,
        team: entity.team,
        createdAt: now,
        tag: 'npc',
        filters: industrial ? { excludeId: entity.id, types: CIVILIAN_CLEARING_TYPES,
          includeId: plan.massId, includeGeneration: plan.massGeneration } : { excludeId: entity.id },
        ...(industrial ? { maxAffected: 1 } : {}),
      });
      const deployRole = npcConeRoleLabel(entity);
      rt.npcFields[entity.id] = {
        fieldId,
        kind: 'cone',
        sourceId: entity.id,
        // The id recycles; the occupant token is the proof the cone still belongs to
        // the hull that deployed it (deserialize re-stamps it from the live source).
        sourceGeneration: entity.occupantGeneration ?? null,
        role: deployRole,
        ...(industrial ? { industrial: true, targetId: plan.massId, targetGeneration: plan.massGeneration } : {}),
        holdUntilTick: (state.tick | 0) + NPC_CONE_HOLD_TICKS,
      };
      this.bus.emit('fields:deployed', {
        fieldId,
        kind: 'cone',
        sourceId: entity.id,
        npc: true,
        role: deployRole,
        center,
        radius,
      });
      this.bus.emit('fields:coneToggled', { active: true, fieldId, sourceId: entity.id, npc: true });
      this._emitDeployCue('cone', center.x, center.z, radius);
      // A deployment callback can stand the pirate down synchronously. Do not
      // leave a just-published combat cone armed until the following tick.
      if (!industrial && rt.npcFields[entity.id]?.fieldId === fieldId
        && planNpcFieldDeploy(entity, state)?.reason === 'combat_stood_down') {
        this._setNpcCone(state, rt, entity, false);
        return null;
      }
      return fieldId;
    }
    if (!live) return null;
    if (live.fieldId) this._kernel.unregister(live.fieldId);
    delete rt.npcFields[entity.id];
    this.bus.emit('fields:ended', { fieldId: live.fieldId, kind: live.kind, reason: FIELD_END_REASONS.toggledOff });
    this.bus.emit('fields:coneToggled', { active: false, fieldId: live.fieldId, sourceId: entity.id, npc: true });
    return null;
  },

  _syncNpcFields(state, rt) {
    const npcFields = rt.npcFields || {};
    const ids = Object.keys(npcFields);
    const tick = (state.tick | 0);
    for (let i = 0; i < ids.length; i++) {
      const sourceId = ids[i];
      const rec = npcFields[sourceId];
      const entity = state.entities && state.entities.get ? state.entities.get(Number(sourceId) || sourceId) : null;
      const live = entity && entity.alive !== false ? entity : null;
      const resolved = live || (state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(sourceId)
        : null);
      const hull = resolved && resolved.alive !== false ? resolved : null;
      // A live hull at a recycled id is a foreign occupant, not the cone's deployer —
      // without the generation proof the cone re-centers on it and inherits the record.
      const recycled = !!(rec && rec.sourceGeneration != null
        && (hull ? hull.occupantGeneration : null) !== rec.sourceGeneration);
      if (!hull || recycled) {
        if (rec && rec.fieldId && this._kernel) this._kernel.unregister(rec.fieldId);
        delete npcFields[sourceId];
        if (rec) this.bus.emit('fields:ended', { fieldId: rec.fieldId, kind: rec.kind, reason: FIELD_END_REASONS.destroyed });
        continue;
      }
      if (rec.kind !== 'cone' || !rec.fieldId) continue;
      const def = FIELD_DEFS.cone;
      const rot = finite(hull.rot);
      this._coneDir.x = Math.cos(rot); this._coneDir.z = Math.sin(rot);
      this._coneCenter.x = hull.pos.x + this._coneDir.x * def.originGap;
      this._coneCenter.z = hull.pos.z + this._coneDir.z * def.originGap;
      this._kernel.update(rec.fieldId, { center: this._coneCenter, dir: this._coneDir });
      // Live cones refresh/retire every tick (hold window + loose-mass probe). Cheap vs the
      // all-ship discover walk below — typically 0–4 owners.
      this.applyNpcFieldPlan(state, hull);
    }
    // Discover new NPC deploys on cadence. Quiet traffic paid a full aiShips walk every
    // tick even when nobody held a scavenger role; live geometry stays above.
    if ((tick % NPC_FIELD_PLAN_PERIOD_TICKS) !== 0) return;
    const ships = (state.entityIndex && state.entityIndex.aiShips)
      || (state.entityIndex && state.entityIndex.ships)
      || state.entityList
      || [];
    for (let i = 0; i < ships.length; i++) {
      const entity = ships[i];
      if (!entity || entity.type !== 'ship' || entity.id === state.playerId) continue;
      if (npcFields[entity.id] || npcFields[String(entity.id)]) continue;
      if (entity.physicsSleeping === true) continue;
      this.applyNpcFieldPlan(state, entity);
    }
  },

  // PQ-147.00 — Skim Collector is a ship-attached scoop SHEET. PlanetRuntime owns collectorOn;
  // this system only mirrors that latch into the kernel so the volume bends loose mass.
  _syncSkimSheet(state, rt) {
    const player = this._player(state);
    const planet = state.planet;
    const collectorOn = !!(planet && planet.player && planet.player.collectorOn);
    const want = collectorOn
      && state.mode === 'flight'
      && player
      && player.alive
      && !(player.flags && player.flags.docked);
    if (!want) {
      if (rt.skimFieldId && this._kernel) this._kernel.unregister(rt.skimFieldId);
      rt.skimActive = false;
      rt.skimFieldId = null;
      return;
    }
    const def = FIELD_DEFS.skim;
    const spec = playerFieldSpec('skim', player, state);
    const { center, dir } = spec;
    const fieldId = rt.skimFieldId || `field_skim_${player.id}`;
    if (!this._kernel.has(fieldId)) {
      this._kernel.register({ ...spec, id: fieldId, sourceId: player.id, createdAt: nowOf(state) });
      rt.skimFieldId = fieldId;
      this._emitDeployCue('sheet', center.x, center.z, def.radius);
      // CV-EAR: the sheet opening IS the skim deploy — publish it so the audio voice path
      // (fields:deployed → accessibility cue) hears it like every other power.
      this.bus.emit('fields:deployed', {
        fieldId, kind: 'skim', sourceId: player.id, center, radius: def.radius, isPlayer: true,
      });
    } else {
      this._kernel.update(fieldId, { center, dir });
    }
    rt.skimActive = true;
  },

  // ── lifecycle: expiry + destruction cleanup (brief req 8) ────────────────────────────────────

  _syncOrbit(state) {
    if (!this._orbitWorld) this._orbitWorld = attachOrbitWorld(this._kernel);
    this._orbitScanned = true;
    syncOrbitRuntime(this, state);
  },

  _enforceCap(state, rt) {
    const ids = Object.keys(rt.deployed);
    if (playerOwnedFieldCount(this._kernel) < FIELD_MAX_ACTIVE) return;
    // Retire the oldest deployed emitter so a new deploy always fits under the cap.
    let oldest = null;
    for (const id of ids) {
      const rec = rt.deployed[id];
      if (!oldest || rec.deployedAt < oldest.deployedAt) oldest = rec;
    }
    if (oldest) this._retireDeployed(state, rt, oldest, FIELD_END_REASONS.replaced);
  },

  _syncEmitters(state, rt, applyForces, dt) {
    const now = nowOf(state);
    const ids = Object.keys(rt.deployed);
    for (const id of ids) {
      const rec = rt.deployed[id];
      const entity = state.entities && state.entities.get ? state.entities.get(rec.emitterId) : null;
      if (!entity || entity.alive === false) {
        // Destroyed (shot down) or swept: unregister the field the SAME tick, no orphan force/VFX.
        this._retireDeployed(state, rt, rec, FIELD_END_REASONS.destroyed);
        continue;
      }
      if (now >= rec.expireAt) {
        entity.alive = false;
        this._retireDeployed(state, rt, rec, FIELD_END_REASONS.expired);
        continue;
      }
      // Keep the kernel geometry aligned with the (static) emitter position defensively.
      this._kernel.update(rec.fieldId, { center: { x: entity.pos.x, z: entity.pos.z } });
    }
  },

  _retireDeployed(state, rt, rec, reason) {
    this._kernel.unregister(rec.fieldId);
    delete rt.deployed[rec.fieldId];
    // A collector's knot is physical matter: when its emitter leaves (expired, shot down, replaced)
    // the knot is set free as an ordinary body with its authored lifetime back — never deleted.
    if (rec.collector && this._knots) {
      this._knots.free(rec.fieldId, reason);
      this._knots.publish(state, collectorFitted(state));
    }
    const entity = state.entities && state.entities.get ? state.entities.get(rec.emitterId) : null;
    if (entity && entity.alive !== false && reason !== FIELD_END_REASONS.expired) entity.alive = false;
    // Retirement NEVER touches the cooldown. The recharge starts on the key press that deployed
    // the field (once, in _deployRadial) and lasts its authored number; a field living its own
    // lifetime, ending early, being shot down or being replaced must not extend it. Before this,
    // Pull showed 6 s but came back after duration + 7 s (10.2 s) and Shove after 1.85 + 8 (9.85).
    if (rt.hitches) {
      for (const id of Object.keys(rt.hitches)) {
        if (rt.hitches[id] && rt.hitches[id].fieldId === rec.fieldId) delete rt.hitches[id];
      }
    }
    if (this._pressureHits) this._pressureHits.delete(rec.fieldId);
    // The cluster watch belongs to this field: once it retires, later detonation receipts must
    // not keep accumulating secondaries under a dead well's id and publish a phantom premium cue.
    if (rt.cluster && rt.cluster.fieldId === rec.fieldId) {
      rt.cluster = null;
      this._clusterSecondaries = [];
    }
    const pos = entity && entity.pos ? { x: entity.pos.x, z: entity.pos.z } : null;
    this._emitCollapseCue(rec.kind, pos);
    this.bus.emit('fields:ended', { fieldId: rec.fieldId, kind: rec.kind, reason });
    if (reason === FIELD_END_REASONS.destroyed || reason === FIELD_END_REASONS.expired) {
      this.bus.emit('audio:cue', { id: 'sfx_explosion_small', gain: 0.35 });
    } else if (reason === FIELD_END_REASONS.replaced && !rec.planted && !rec.collector) {
      // Cap replacement has no explosion cue. Only the player's own oldest emitter is announced.
      this.bus.emit('toast', {
        text: `Oldest ${rec.kind === 'well' ? 'Pull well' : 'Shove field'} was replaced`,
        kind: 'warn',
        ttl: 1.6,
      });
    }
  },

  _clearPilotQueues() {
    if (this._pilotEcho) this._pilotEcho.length = 0;
    if (this._comboTouches) this._comboTouches.clear();
    if (this._comboQueue) this._comboQueue.length = 0;
  },

  _clearAll(reason, why) {
    const state = this.state;
    if (!state) return;
    const rt = ensureRuntime(state);
    if (this._knots) this._knots.clear(why || reason); // set every knot free before its emitter goes
    for (const id of Object.keys(rt.deployed)) {
      const rec = rt.deployed[id];
      const entity = state.entities && state.entities.get ? state.entities.get(rec.emitterId) : null;
      if (entity && entity.alive !== false) entity.alive = false;
    }
    if (this._orbitWorld) resetOrbitWorld(this._orbitWorld);
    this._orbitScanned = false;
    if (this._kernel) this._kernel.clear();
    // OVH-01c2 — a pending Echo never crosses a boundary, and a stale Combo ledger or queue must
    // not carry touches into a fresh sector or run.
    if (this._pilotEcho) this._pilotEcho.length = 0;
    if (this._comboTouches) this._comboTouches.clear();
    if (this._comboQueue) this._comboQueue.length = 0;
    this._acceptedFieldAccel = new WeakMap();
    if (this._fieldStepAccelerator) this._fieldStepAccelerator.reset();
    this._fieldForcePass++;
    this._seedLockFieldId = null;
    if (this._insideRing) this._insideRing.clear();
    if (this._insideRingPrev) this._insideRingPrev.clear();
    this._wellAccum = new WeakMap();
    this._wellBodies = new Set();
    this._pressureHits = new Map();
    this._haulerDrag = new WeakMap();
    if (this._haulerDragFired) this._haulerDragFired.clear();
    if (this._pinWatch) this._pinWatch.length = 0;
    this._shoveAccum = new WeakMap();
    if (this._pinWatchSeen) this._pinWatchSeen.clear();
    if (this._familyPrevPins) this._familyPrevPins.clear();
    if (this._familyPrevMines) this._familyPrevMines.clear();
    resetFamilySlice(this._familySlice);
    resetFamilyDiag(this._familyDiag);
    if (this._grindPairs) this._grindPairs.clear();
    if (this._wellContributions) { this._wellContributions.entries.length = 0; this._wellContributions.count = 0; }
    if (this._flingPairs) this._flingPairs.clear();
    if (this._clusterCargo) this._clusterCargo.clear();
    if (this._clusterTerrain) this._clusterTerrain.clear();
    this._clusterSecondaries = [];
    if (this._clusterCtx) {
      this._clusterCtx.primedId = null;
      this._clusterCtx.actionTick = 0;
      this._clusterCtx.primedTumbled = false;
      this._clusterCtx.chainStarted = false;
    }
    this.bus && this.bus.emit && this.bus.emit('fields:cleared', { reason, why });
    state.fields = defaultRuntime();
    if (this._knots) this._knots.publish(state, collectorFitted(state)); // mirror follows the reset
    this._fieldsIdleQuiet = null;
    // The kept pad id belongs to the sector/lifecycle that just ended: drop it,
    // then take the one bounded transition scan — a pad already materialized on
    // load resolves here; a deferred spawn lands through entity:spawned.
    resetRookPadIndex(state);
    resolveRookPadEntity(state);
    this._rookBrakeCue = null;
    state.fieldsRuntime = state.fieldsRuntime || {};
    state.fieldsRuntime.quietLatched = false;
  },

  // ── PQ-013 external authored profiles (the planet's attraction rides the SAME kernel) ─────────
  //
  // A long-lived, authored world profile (STEP 12: "the planet's attraction rides the SAME kernel
  // as a large authored field profile — NO bespoke planet gravity path"). It shares register/
  // unregister, falloff, the acceleration cap, the coupling shrug, the force membrane and the pure
  // predictor seam with the player tools, but it is NOT a deploy: no emitter entity, no cooldown,
  // no cap slot, no Intake-funnel VFX (tag 'external' filters it out of rt.active). _clearAll
  // (sector transitions / load / new game) wipes it with everything else — the owning system
  // (planetRuntime) re-registers on its next tick, which is exactly the transient-save contract.
  registerExternal(spec) {
    if (!this._kernel || !spec) return null;
    return this._kernel.register({ ...spec, tag: 'external', durationS: Infinity });
  },

  // SF-22: authored environmental machinery uses the same force/predictor path but deliberately
  // opts into the pooled world-space field presentation. It remains external to player deploy
  // lifecycle/cooldowns; the owning environment adapter unregisters it on calm/sector/load.
  registerEnvironmental(spec) {
    if (!this._kernel || !spec) return null;
    return this._kernel.register({ ...spec, tag: 'environmental', durationS: Infinity });
  },

  // Finite zero-force recipes share expiry, persistence and field geometry. Damage stays in SG-03.
  registerThermal(spec) {
    const thermal = normalizeThermalRecipe(spec?.thermal);
    if (!this._kernel || !thermal || !Number.isFinite(spec.durationS) || spec.durationS <= 0
      || spec.durationS > 4 || !Number.isFinite(spec.radius) || spec.radius <= 0 || spec.radius > 160) return null;
    if (this._kernel.has(spec.id)) return this._kernel.get(spec.id);
    if (this._kernel.list().filter(f => f.thermal).length >= 16) return null;
    const record = this._kernel.register({ ...spec, thermal, strength: 0, damping: 0,
      lockStrength: 0, tag: 'thermal', sourceId: null, createdAt: nowOf(this.state), maxAffected: 32 });
    this.bus.emit('fields:thermalCreated', { fieldId: record.id, kind: thermal.kind,
      sourceKey: thermal.sourceKey, center: { ...record.center }, dir: { ...record.dir },
      radius: record.radius, halfAngleRad: record.halfAngleRad, expireAt: record.expireAt });
    const mark = thermalMarkCue(record, thermal, spec.durationS);
    if (mark) this.bus.emit('presentation:vfxCue', mark);
    return record;
  },
  thermalPointCooled(point) { return !!this._kernel && thermalPointCooled(this._kernel.list(), point); },
  thermalFieldsForSource(sourceKey, ownerLife = null) {
    const now = nowOf(this.state);
    return (this._kernel?.list() || []).filter(f => f.thermal?.sourceKey === sourceKey
      && (ownerLife == null || f.thermal.ownerLife === ownerLife)
      && f.createdAt <= now && f.expireAt > now).slice(0, 16).map(f => ({
        id: f.id, kind: f.thermal.kind, ownerLife: f.thermal.ownerLife,
        center: { ...f.center }, dir: { ...f.dir }, radius: f.radius,
        halfAngleRad: f.halfAngleRad, createdAt: f.createdAt, expireAt: f.expireAt }));
  },

  unregisterExternal(id) {
    return this._kernel ? this._kernel.unregister(id) : false;
  },

  updateExternal(id, patch) {
    return this._kernel ? this._kernel.update(id, patch) : null;
  },

  hasExternal(id) {
    return !!(this._kernel && this._kernel.has(id));
  },

  // SWARM-07 B1 — read-only kernel access for second-population force consumers (the Brood
  // tier). Returns the kernel's cached id-sorted field list — the SAME records the sampler
  // sums, in the SAME stable order — so a consumer can sample field force without its own
  // registry of deploys. Read-only by contract: the list is the kernel's live cache and must
  // not be stored or mutated.
  kernelList() {
    return this._kernel ? this._kernel.list() : [];
  },

  // Feedback from the latest accepted force pass, current or previous tick. This does not
  // predict the later field tick's membership or repeat its promotion/capacity admission.
  readAcceptedFieldAcceleration(entity, out = null) {
    const state = this.state;
    if (state?.mode !== 'flight'
      || !entity || entity.alive === false || state.entities?.get(entity.id) !== entity
      || entity.flags?.docked || (entity.id === state.playerId && state.ui?.docked)) return null;
    const sample = this._acceptedSampleIfCurrent(entity);
    if (!sample) return null;
    const result = out || {};
    result.ax = sample.ax; result.az = sample.az; result.tick = sample.tick;
    return result;
  },

  // inf-plow-turn — the second reader of the same accepted-force receipt: the OWNER IDS of the
  // fields whose accepted force last moved this body, under the identical validity contract
  // (this or the previous tick's pass, same occupant generation, every contributing field
  // still live). Read-only; null when no current accepted sample exists. Consumers decide
  // what an owner's force MEANS — fields only vouches for whose force it was.
  readAcceptedFieldOwnerIds(entity) {
    const state = this.state;
    if (state?.mode !== 'flight'
      || !entity || entity.alive === false || state.entities?.get(entity.id) !== entity
      || entity.flags?.docked || (entity.id === state.playerId && state.ui?.docked)) return null;
    const sample = this._acceptedSampleIfCurrent(entity);
    if (!sample) return null;
    const owners = [];
    for (let i = 0; i < sample.fields.length; i++) {
      const owner = sample.fields[i].ownerId;
      if (owner != null && !owners.some((seen) => String(seen) === String(owner))) owners.push(owner);
    }
    return owners;
  },

  // The accepted-force sample for this body, if it is still current. Shared validity half of
  // the two public reads above; the entity-side guards stay with each caller.
  _acceptedSampleIfCurrent(entity) {
    const state = this.state;
    const slot = this._fieldStepAccelerator && this._fieldStepAccelerator.peekSlot(entity);
    const sample = slot && slot.feedback;
    const age = state.tick - sample?.tick;
    if (!sample || !sample.fields || sample.pass !== this._fieldForcePass || (age !== 0 && age !== 1)
      || sample.generation !== entity.occupantGeneration) return null;
    const now = nowOf(state);
    for (let i = 0; i < sample.fields.length; i++) {
      const field = sample.fields[i];
      if (this._kernel?.get(field.id) !== field || field.expireAt <= now) return null;
    }
    return sample;
  },

  // ── force application (the ONE kernel → membrane) ────────────────────────────────────────────

  _collectFieldCandidates(field, state, out, envelope = (field.kind === FIELD_KINDS.SHEET || field.kind === FIELD_KINDS.LANE)
    ? Math.hypot(finite(field.radius, 0), finite(field.halfWidth, 0)) : finite(field.radius, 0)) {
    // One retained options record: the predicate reads the field being gathered from
    // `_gatherField`, so a step allocates neither the options object nor the closure.
    this._gatherField = field;
    const opts = this._gatherOpts || (this._gatherOpts = {
      queryLive: queryFieldBodies,
      contains: e => {
        const gathered = this._gatherField;
        const inside = fieldContainsPoint(gathered, e.pos.x, e.pos.z);
        // queryPhysicalBodies drops non-dynamic bodies upstream of the force loop, so the
        // kinematic refusal never reaches the gather below. Noting it here — inside the
        // pre-eligibility predicate — keeps the pin read's 'kinematic' row honest.
        if (inside) this._noteFamilyPin(gathered, e, true);
        return inside;
      },
    });
    return queryPhysicalBodies(state, field.center, envelope, this.helpers, out, opts);
  },

  _considerMassState(field, entity) {
    if (!field || field.tag != null || field.ownerId == null) return;
    if (field.kind !== FIELD_KINDS.WELL && field.kind !== FIELD_KINDS.REPULSOR) return;
    if (!MASS_STATE_TYPES.has(entity.type) || String(entity.id) === String(field.ownerId)) return;
    // PQ-147.03 — a primed light is ammunition. Pinning it would park the detonator in the clump.
    if (field.kind === FIELD_KINDS.WELL && this._isPrimedLight(entity, this.state)) return;
    fieldRawAcceleration(field, entity.pos.x, entity.pos.z, this._massStateAccel);
    const strength = this._massStateAccel.ax * this._massStateAccel.ax
      + this._massStateAccel.az * this._massStateAccel.az;
    if (!(strength > 0)) return;
    const previousField = this._massStateFields.get(entity);
    if (previousField) {
      const prevPol = massStatePolarity(previousField.kind);
      const nextPol = massStatePolarity(field.kind);
      if (prevPol && nextPol && prevPol !== nextPol) {
        // Opposite polarity: the newer field is the counterplay verb. Strength does not
        // veto it — a Well sitting on a body must not swallow a later Repulsor.
        const prevCreated = finite(previousField.createdAt);
        const nextCreated = finite(field.createdAt);
        const newer = nextCreated > prevCreated
          || (nextCreated === prevCreated && String(field.id) > String(previousField.id));
        if (!newer) return;
        this._massStateStrengths.set(entity, strength);
        this._massStateFields.set(entity, field);
        return;
      }
    }
    const previous = this._massStateStrengths.get(entity);
    if (previous != null && previous >= strength) return;
    this._massStateStrengths.set(entity, strength);
    this._massStateFields.set(entity, field);
  },

  _refreshMassState(state, entity, field) {
    const statusId = field.kind === FIELD_KINDS.WELL ? PINNED_STATUS_ID : UNMOORED_STATUS_ID;
    const kernel = this._combatKernel;
    if (!kernel || !kernel.statuses) return;
    const runtime = ensureCombatant(state, entity, kernel.catalog);
    if (!runtime) return;
    cancelConsumeWithPartners(kernel, entity, runtime, statusId);
    const tick = state.tick >>> 0;
    const active = runtime.statuses && runtime.statuses[statusId];
    if (active && active.expiresTick > tick + MASS_STATE_REFRESH_LEAD_TICKS) return;
    const alreadyPending = (runtime.pendingStatuses || []).some((pending) => pending
      && pending.id === statusId && pending.applyTick >= tick);
    if (alreadyPending) return;
    kernel.statuses.schedule(entity, runtime, {
      id: statusId,
      stacks: 1,
      durationTicks: MASS_STATE_DURATION_TICKS,
    }, {
      attackerId: field.ownerId,
      actionId: `field:${field.id}`,
    });
  },

  // S1 (audit P4/P5) — a Swarm-deployed well/repulsor runs the profile phase table carried
  // on its deployed receipt: punchS at punchStrengthMult (and the well's lower yank damping),
  // then the fade beat — the well holds at authored strength, the repulsor berm fades to
  // nothing. Runs after applyFieldLifecycle so the profile's values own the tick's sampling.
  _applySwarmDeployedPhases(state, rt, now) {
    const deployed = rt && rt.deployed;
    if (!deployed || !this._kernel || typeof this._kernel.get !== 'function') return;
    for (const fieldId in deployed) {
      const dep = deployed[fieldId];
      const p = dep && dep.swarmFeelPhases;
      if (!p) continue;
      const rec = this._kernel.get(fieldId);
      if (!rec) continue;
      const baseStrength = Number.isFinite(dep.baseStrength) ? dep.baseStrength : rec.strength;
      const baseDamping = Number.isFinite(dep.baseDamping) ? dep.baseDamping : (rec.damping || 0);
      const elapsed = Math.max(0, now - (Number.isFinite(dep.deployedAt) ? dep.deployedAt : rec.createdAt));
      let strength;
      let damping;
      let phase;
      const at = oneFeelPhaseAt(p, elapsed);
      strength = baseStrength * at.strengthMult;
      damping = baseDamping * at.dampingMult;
      phase = at.punch || at.fadeTo >= 1 ? FIELD_PHASE_ACTIVE : FIELD_PHASE_DISSIPATING;
      rec.lifecyclePhase = phase;
      // POWERS-PHYSICS-1 — the yank flattens the falloff so it grips the whole ring; it returns
      // to the authored law on the fade beat and on every field whose receipt has no v2 row.
      const falloff = Number.isFinite(at.falloff)
        ? at.falloff
        : (Number.isFinite(dep.baseFalloff) ? dep.baseFalloff : rec.falloff);
      if (typeof this._kernel.update === 'function') this._kernel.update(fieldId, { strength, damping, falloff });
      else { rec.strength = strength; rec.damping = damping; rec.falloff = falloff; }
    }
  },

  _applyForces(dt, state, rt) {
    // Sub-phase attribution for the step profiler: one boolean read per tick when it is off.
    const ph = getSimStepProfiler();
    const phOn = ph.active;
    let phT = phOn ? nowNs() : 0;
    const pass = ++this._fieldForcePass;
    const now = nowOf(state);
    if (this._kernel && typeof this._kernel.expire === 'function') this._kernel.expire(now);
    const fieldsList = this._kernel.list();
    // INF-042: the lifecycle runs before sampling, so force, predictor, and records agree.
    applyFieldLifecycle(fieldsList, now);
    // S1: after the generic ramp so the profile's phase table wins the tick for its records.
    this._applySwarmDeployedPhases(state, rt, now);
    if (fieldsList.length > 0 && dt > 0) syncStepSpatialQuery(state);
    if (fieldsList.some(f => f.thermal)) applyThermalFields({ state, fields: fieldsList,
      kernel: this._combatKernel, dt, bus: this.bus, candidatesFor: field => {
        this._collectFieldCandidates(field, state, this._queryOut); return this._queryOut;
      } });
    if (fieldsList.length === 0 || dt <= 0) {
      if (fieldsList.length === 0) {
        this._pinWatch.length = 0;
        this._pinWatchSeen.clear();
        this._massStateFields.clear();
        this._massStateStrengths.clear();
        if (this._inertTouched) this._inertTouched.clear();
        this._flushInertOccupancy();
      }
      this._flushEndedWells(state);
      return { queries: 0, affected: 0, accelSum: 0 };
    }
    if (this._inertTouched) this._inertTouched.clear();
    this._pinWatch.length = 0;
    this._pinWatchSeen.clear();
    this._massStateFields.clear();
    this._massStateStrengths.clear();

    // Data-oriented hot path: one shared membership gather, cached body admission rows,
    // and a flat force pass. The accelerator owns only discovery/sampling; the gameplay
    // consequence methods below remain the single owners of tumble, well debt and cluster reads.
    const accelerator = this._fieldStepAccelerator;
    accelerator.clearAffected();
    const affectedIds = this._affectedIds || (this._affectedIds = new Set());
    const metaSummary = accelerator.prepareFieldMetas(this, fieldsList, state.playerId, state.tick);
    const membership = accelerator.runMembershipPass(
      this, state, rt, fieldsList, metaSummary, affectedIds,
      pilotHas(state, 'conjurer_combo'), ph, phOn, phT,
      plowFieldExclusionIds(rt, state.tick, this._plowExclusions ??= new Set()),
    );
    const queries = membership.queries;
    phT = membership.phT;
    if (phOn) { ph.record('fields.members', nowNs() - phT); phT = nowNs(); }

    const result = accelerator.runForcePass(
      this, state, rt, fieldsList, metaSummary, dt, now, pass,
    );
    if (phOn) { ph.record('fields.forces', nowNs() - phT); phT = nowNs(); }
    this._detectWellGrind(state);
    this._flushEndedWells(state);
    this._publishClusterWatch(state);
    this._flushInertOccupancy();
    if (phOn) ph.record('fields.post', nowNs() - phT);
    return { queries, affected: result.affected, accelSum: result.accelSum };
  },
  // One stamp per crossing. A body that stays inside does not stamp again.
  // Leaving clears the slot so the next entry can. The set is capped so a
  // crowd of ore cannot fill the bus.
  _noteInertFieldPass(entity, field, state) {
    if (!entity || entity.id == null || !field || !entity.pos) return;
    if (!this._inertOccupancy) this._inertOccupancy = new Set();
    if (!this._inertTouched) this._inertTouched = new Set();
    const key = `${entity.id}|${field.id}`;
    this._inertTouched.add(key);
    const speed = Math.hypot(finite(entity.vel && entity.vel.x), finite(entity.vel && entity.vel.z));
    if (!(speed > INERT_PASS_SPEED)) return;
    if (this._inertOccupancy.has(key) || this._inertOccupancy.size >= INERT_PASS_CAP) return;
    this._inertOccupancy.add(key);
    const rt = ensureRuntime(state);
    const log = rt.inertFieldPass || (rt.inertFieldPass = []);
    if (log.length >= INERT_PASS_CAP) log.shift();
    log.push({
      entityId: entity.id,
      fieldId: field.id,
      fieldKind: field.kind,
      x: entity.pos.x,
      z: entity.pos.z,
      tick: state.tick | 0,
    });
    if (!this.bus || typeof this.bus.emit !== 'function') return;
    const radius = Math.max(2, Math.min(18, Number(entity.radius) || 4));
    this.bus.emit('presentation:vfxCue', {
      id: 'inertFieldPass',
      lane: 'field',
      kind: 'inertFieldPass',
      shape: 'ring',
      bloomIndependent: true,
      particles: 0,
      lights: 0,
      position: { x: entity.pos.x, z: entity.pos.z },
      radius,
      flashReduced: true,
    });
  },

  _flushInertOccupancy() {
    const held = this._inertOccupancy;
    const touched = this._inertTouched;
    if (!held || !touched) return;
    for (const key of held) {
      if (!touched.has(key)) held.delete(key);
    }
    touched.clear();
  },

  /**
   * PQ-137.09 — "wells … prime on grind."
   *
   * A well converges the hulls it holds onto each other (FIELD_DEFS.well.damping gives that
   * convergence a 45 WU/s equilibrium instead of an unbounded fall). Two hulls that stay in
   * surface contact inside the well for WELL_GRIND.ticks consecutive ticks are no longer two
   * ships near each other; they are one clump being worked against itself, and the well hands
   * them to the chain owner as primed. This system only OBSERVES — it emits `well:grind` and
   * never writes primed state (single writer: src/systems/impulseCharges.js).
   *
   * Bounded: membership is `_wellBodies` (ships/drones under a well, player excluded), truncated
   * to WELL_GRIND.maxPairBodies in id-sorted order so the pairwise test is deterministic and its
   * cost cannot grow with population.
   */
  _detectWellGrind(state) {
    const ledger = this._grindPairs;
    if (!ledger) return;
    const tick = state.tick | 0;
    const bodies = this._grindScratch;
    bodies.length = 0;
    for (const entity of this._wellBodies) {
      if (!entity || entity.alive === false || !entity.pos) continue;
      const rec = this._wellAccum.get(entity);
      if (!rec || !rec.touched) continue;
      bodies.push(entity);
    }
    if (bodies.length >= 2) {
      // Id-sorted: the pair scan, the ledger keys and the emission order are then identical on
      // every replay of the same seed regardless of Set insertion history.
      sortByPrecomputedId(bodies, strictEntityIdSortKey);
      if (bodies.length > WELL_GRIND.maxPairBodies) bodies.length = WELL_GRIND.maxPairBodies;
      for (let i = 0; i < bodies.length; i++) {
        const a = bodies[i];
        for (let j = i + 1; j < bodies.length; j++) {
          const b = bodies[j];
          const dx = b.pos.x - a.pos.x;
          const dz = b.pos.z - a.pos.z;
          const gap = Math.hypot(dx, dz) - finite(a.radius, 0) - finite(b.radius, 0);
          if (gap > WELL_GRIND.contactSlackWu) continue;
          const key = `${a.id}|${b.id}`;
          const grind = this._wellAccum.get(a) || this._wellAccum.get(b);
          let pair = ledger.get(key);
          // A same-id replacement is a new contact history, not the old 24-tick grind.
          if (!pair || (pair.field !== grind.field && this._kernel?.retirementReason(pair.field) === 'retired')) {
            pair = { aId: a.id, bId: b.id, ticks: 0, lastTick: tick, announced: false, fieldId: null, field: grind.field };
            ledger.set(key, pair);
          }
          pair.field = grind.field;
          pair.ticks += 1;
          pair.lastTick = tick;
          const rec = this._wellAccum.get(a) || this._wellAccum.get(b);
          pair.fieldId = (rec && rec.fieldId) || pair.fieldId;
          if (!pair.announced && pair.ticks >= WELL_GRIND.ticks) {
            pair.announced = true;
            this.bus.emit('well:grind', {
              schemaVersion: 1,
              aId: a.id,
              bId: b.id,
              fieldId: pair.fieldId,
              ownerId: pair.field && pair.field.ownerId != null ? pair.field.ownerId : null,
              ticks: pair.ticks,
              pos: { x: (a.pos.x + b.pos.x) * 0.5, z: (a.pos.z + b.pos.z) * 0.5 },
              tick,
            });
          }
        }
      }
    }
    // A pair that broke contact this tick loses its streak: a grind is CONSECUTIVE contact, and
    // pruning here is also what keeps the ledger from growing without bound.
    for (const [key, pair] of ledger) {
      if (pair.lastTick !== tick) ledger.delete(key);
    }
  },

  // Same computation as stuntEvidence.fieldEvidenceInput — first containing field wins,
  // a second match collapses to provenance:null — but returns retained per-field records
  // instead of a fresh evidence object per affected body. See init for the lifetime argument.
  // Fast path for _applyForces: `mf` already contains only fields that passed
  // radius > 0 && center && fieldContainsPoint && fieldAffectsBody for this entity.
  _fieldEvidenceFromMembership(mf, state) {
    if (!mf || mf.length === 0) return null;
    if (mf.length > 1) {
      const ambiguous = this._evidenceAmbiguous;
      ambiguous.tick = state.tick;
      return ambiguous;
    }
    const match = mf[0];
    let row = this._evidenceRows.get(match);
    if (!row) {
      row = {
        kind: 'field',
        tick: 0,
        provenance: { actorId: null, tag: `field_${match.kind}`, field: { id: null, ownerId: null, kind: null, x: 0, z: 0, radius: 0 } },
      };
      this._evidenceRows.set(match, row);
    }
    const p = row.provenance, pf = p.field;
    row.tick = state.tick;
    p.actorId = match.ownerId;
    pf.id = match.id; pf.ownerId = match.ownerId; pf.kind = match.kind;
    pf.x = match.center.x; pf.z = match.center.z; pf.radius = match.radius;
    return row;
  },

  // POWERS-PHYSICS-1 v2 — a Shove is a front, not a zone. The Bernoulli falloff is right for a
  // sustained medium, but inside a 0.35 s punch it leaves the outer band of the ring almost
  // nothing to deliver: an 11 t hull at 150 of 170 WU left at 16 WU/s, and at 169 at 0.17. The
  // punch therefore carries one pressure impulse per body, delivered the tick the front travelling
  // at R/punchS reaches it (so a hull at the rim is hit at the end of the punch, not the start)
  // and scaled by the same mass coupling every field obeys (a heavy still shrugs). It is ONE
  // momentum write through the ordinary membrane, followed by the ordinary hitstun receipt with
  // the delivered Δv — the existing law reads it and starts the tumble. Absent a v2 receipt the
  // row has no punchPressure and nothing is added.
  _applyPressureFront(state, rt, entity, fieldsList, profile, dt, now, contacts) {
    if (!(dt > 0) || !rt || !rt.deployed) return;
    for (let i = 0; i < fieldsList.length; i++) {
      const field = fieldsList[i];
      if (!field || field.kind !== FIELD_KINDS.REPULSOR) continue;
      const dep = rt.deployed[field.id];
      const p = dep && dep.swarmFeelPhases;
      if (!p || !(p.punchPressure > 0) || !Number.isFinite(p.punchS) || !(p.punchS > 0)) continue;
      const elapsed = now - (Number.isFinite(dep.deployedAt) ? dep.deployedAt : field.createdAt);
      if (elapsed < 0 || elapsed > p.punchS) continue;
      const dx = entity.pos.x - field.center.x;
      const dz = entity.pos.z - field.center.z;
      const r = Math.hypot(dx, dz);
      if (!(r > 1e-4) || r >= field.radius) continue;
      // The front's arrival at this radius. One tick of slack so a 60 Hz step can catch it.
      if (elapsed + dt < (r / field.radius) * p.punchS) continue;
      const hits = this._pressureHits || (this._pressureHits = new Map());
      let seen = hits.get(field.id);
      if (!seen) { seen = new Set(); hits.set(field.id, seen); }
      if (seen.has(entity.id)) continue;
      seen.add(entity.id);
      // Δv the front delivers: pressure x punch duration, growing toward the rim (r/R)^power.
      const gate = Math.pow(Math.min(1, r / field.radius), Number.isFinite(p.pressurePower) ? p.pressurePower : 1);
      const dv = p.punchPressure * p.punchS * gate * couplingScale(profile);
      const mass = positive(entity.physicsBody && entity.physicsBody.mass, positive(entity.mass, 1));
      if (!(dv > 0) || !(mass > 0)) continue;
      const ux = dx / r, uz = dz / r;
      const delivered = deliverPhysicalImpulseDetailed(
        state, entity, { x: ux * dv * mass, y: 0, z: uz * dv * mass },
        this._fieldEvidenceFromMembership([field], state),
        { scaleEnvironment: false, continuous: false, dt },
      );
      if (!delivered.accepted || !(delivered.deltaV > 0)) continue;
      if (contacts && contacts.length < (entity.id === state.player?.targetId ? 52 : 48)) {
        contacts.push({ fieldId: field.id, kind: field.kind, targetId: entity.id,
          generation: entity.occupantGeneration, dx: ux * delivered.deltaV, dz: uz * delivered.deltaV });
      }
      const owner = state.entities && state.entities.get ? state.entities.get(field.ownerId) : null;
      publishHitstunImpulse(this.bus, {
        source: 'weapon', victimId: entity.id, attackerId: field.ownerId,
        attackerMass: owner ? resolvePhysicsBodySpec(owner).mass : 16,
        victimMass: mass,
        deltaV: delivered.deltaV,
        dirX: ux * delivered.deltaV, dirZ: uz * delivered.deltaV,
        hitSide: signedHitSide(entity, { x: ux, z: uz }, { pos: field.center }, entity.id),
        provenance: {
          actorId: field.ownerId,
          tag: `field_${field.kind}`,
          appliedTick: state.tick,
          fieldId: field.id,
          deploymentId: field.id,
        },
        tick: state.tick,
      });
    }
  },

  // A sustained clearing force must break a hull's helm and roll loose rubble,
  // otherwise the pilot sees a sliding target still firing back through the cone.
  // Accumulate only delivered motion, over a short window; one 60 Hz tick is too
  // small to satisfy the existing impulse-to-tumble law on its own.
  _applyFieldTumble(entity, fieldsList, profile, accel, dt, state) {
    if (entity.id === state.playerId || isAnchoredPhysicalBody(entity)) return;
    // Only active combat/player fields (ownerId != null or non-environmental) break ship helms
    // via sustained hitstun; passive ambient room fields still gently roll loose rubble.
    const loose = FIELD_LOOSE_TYPES.has(entity.type);
    const playerId = state.playerId;
    let field = null;
    for (let i = 0; i < fieldsList.length; i++) {
      const f = fieldsList[i];
      if (!f || (f.kind !== FIELD_KINDS.CONE && f.kind !== FIELD_KINDS.REPULSOR)) continue;
      if (!loose && !fieldEnergisesBody(f, entity, playerId)) continue;
      field = f;
      break;
    }
    if (!field) return;
    const magnitude = Math.hypot(accel.ax, accel.az);
    if (!(magnitude > 0)) return;
    const side = signedHitSide(entity, { x: accel.ax, z: accel.az }, { pos: field.center }, entity.id);
    if (FIELD_LOOSE_TYPES.has(entity.type)) {
      const spec = resolvePhysicsBodySpec(entity);
      const targetSpin = side * Math.min(1.8, magnitude / 110);
      const change = (targetSpin - finite(entity.angVel)) * Math.min(1, dt * 3);
      queuePhysicsTorqueImpulse(entity, { x: 0, y: spec.inertiaY * change, z: 0 }, { tick: state.tick, kind: 'field_tumble' });
      return;
    }
    if (entity.type !== 'ship' && entity.type !== 'drone') return;
    let rec = this._shoveAccum.get(entity);
    if (!rec || rec.fieldId !== field.id || state.tick - rec.tick > 1) {
      rec = { fieldId: field.id, dx: 0, dz: 0, seconds: 0, tick: state.tick };
      this._shoveAccum.set(entity, rec);
    }
    rec.dx += accel.ax * dt; rec.dz += accel.az * dt;
    rec.seconds += dt; rec.tick = state.tick;
    if (rec.seconds + 1e-6 < 0.25) return;
    const owner = state.entities?.get(field.ownerId);
    publishHitstunImpulse(this.bus, {
      source: 'weapon', victimId: entity.id, attackerId: field.ownerId,
      attackerMass: owner ? resolvePhysicsBodySpec(owner).mass : 16,
      victimMass: resolvePhysicsBodySpec(entity).mass,
      deltaV: Math.hypot(rec.dx, rec.dz), dirX: rec.dx, dirZ: rec.dz, hitSide: side,
      provenance: {
        actorId: field.ownerId,
        tag: `field_${field.kind}`,
        appliedTick: state.tick,
        fieldId: field.id,
        deploymentId: field.id,
      },
      tick: state.tick,
    });
    rec.dx = rec.dz = rec.seconds = 0;
  },

  _accumulateWellDelta(entity, fieldsList, profile, appliedAccel, dt, state, contributions) {
    if (!entity || entity.id === state.playerId) return;
    if (entity.type !== 'ship' && entity.type !== 'drone') return;
    const swarmRun = !!(state.run && state.run.kind === 'survival' && state.run.ruleset === 'swarm');
    let exitWell = null, grindWell = null;
    for (const field of fieldsList) {
      if (!field || field.kind !== FIELD_KINDS.WELL || !fieldAffectsBody(field, profile)) continue;
      fieldRawAcceleration(field, entity.pos.x, entity.pos.z, this._wellScratch, entity.vel);
      if (this._wellScratch.ax === 0 && this._wellScratch.az === 0) continue;
      const playerOwned = state.playerId != null && field.ownerId != null && field.ownerId === state.playerId;
      // SWARM-TRUTH-1: well:grind priming only from player-owned fields (never enemy anchor snares
      // or ambient room wells); in Swarm, enemy wells also never exit-tumble enemy ships.
      if (!exitWell && (playerOwned || !swarmRun) && field.wellConsequences?.exitHitstun !== false) exitWell = field;
      if (!grindWell && playerOwned && field.wellConsequences?.grindPriming !== false) grindWell = field;
    }
    if (!exitWell && !grindWell) return;
    let rec = this._wellAccum.get(entity);
    if (!rec) {
      rec = { dx: 0, dz: 0, attackerId: null, attackerMass: 1, touched: false,
        exitTouched: false, settledDebt: false, fieldId: null, field: null, sources: new Map() };
      this._wellAccum.set(entity, rec); this._wellBodies.add(entity);
    }
    this._pruneWellContributions(rec);
    if (grindWell) { rec.touched = true; rec.fieldId = grindWell.id; rec.field = grindWell; }
    if (!exitWell) return;
    // Retain the existing ONE aggregate release and last-effective-well attribution. The
    // source ledger exists only to subtract explicit opt-outs/administrative retirements.
    // An ordinary repulsor/cone overlapping a Well keeps its legacy contribution.
    const receipt = contributions || this._wellContributions;
    if (!contributions) {
      const vel = fieldVelocityTermApplies(entity, profile) ? entity.vel : null;
      sampleFieldAcceleration(entity.pos, vel, fieldsList, nowOf(state), profile, this._wellScratch, receipt);
    }
    let ax = finite(appliedAccel?.ax), az = finite(appliedAccel?.az);
    for (let n = 0; n < receipt.count; n++) {
      const row = receipt.entries[n], field = row.field;
      if (field.wellConsequences?.exitHitstun === false) { ax -= row.ax; az -= row.az; continue; }
      if (row.ax === 0 && row.az === 0) continue;
      let source = rec.sources.get(field);
      if (!source) { source = { dx: 0, dz: 0 }; rec.sources.set(field, source); }
      source.dx += row.ax * dt; source.dz += row.az * dt;
    }
    rec.dx += ax * dt; rec.dz += az * dt;
    rec.exitTouched = true;
    rec.attackerId = exitWell.ownerId;
    const owner = exitWell.ownerId != null && state.entities?.get ? state.entities.get(exitWell.ownerId) : null;
    rec.attackerMass = positive(owner && (owner.physicsBody?.mass || owner.mass), 1);
  },

  _pruneWellContributions(rec) {
    if (!rec.sources) return;
    for (const [field, source] of rec.sources) {
      const reason = this._kernel.retirementReason(field);
      if (reason === 'retired') { rec.dx -= source.dx; rec.dz -= source.dz; }
      // Expiry/gameplay termination retains earned aggregate debt, without retaining old objects
      // while another Well holds the body. Administrative retirement cancels only that source.
      if (reason && reason !== 'retired') rec.settledDebt = true;
      if (reason) rec.sources.delete(field);
    }
    if (rec.sources.size === 0 && !rec.settledDebt) { rec.dx = 0; rec.dz = 0; }
  },

  _flushEndedWells(state) {
    if (!this._wellBodies || this._wellBodies.size === 0) return;
    for (const entity of this._wellBodies) {
      const rec = this._wellAccum.get(entity);
      if (rec) {
        this._pruneWellContributions(rec);
        if (!rec.exitTouched) {
          this._publishWellHitstun(entity, rec, state);
          rec.dx = 0; rec.dz = 0; rec.settledDebt = false; rec.sources?.clear();
        }
        if (rec.touched || rec.exitTouched) { rec.touched = false; rec.exitTouched = false; continue; }
      }
      this._wellBodies.delete(entity); this._wellAccum.delete(entity);
    }
  },

  _publishWellHitstun(entity, rec, state) {
    if (!entity || !rec) return;
    const deltaV = Math.hypot(rec.dx, rec.dz);
    if (!(deltaV > 0)) return;
    const victimMass = positive(entity.physicsBody && entity.physicsBody.mass, positive(entity.mass, 1));
    publishHitstunImpulse(this.bus, {
      source: 'well',
      victimId: entity.id,
      attackerId: rec.attackerId,
      attackerMass: rec.attackerMass,
      victimMass,
      deltaV,
      dirX: rec.dx,
      dirZ: rec.dz,
      hitSide: signedHitSide(entity, { x: rec.dx, z: rec.dz }, {
        pos: {
          x: finite(entity.pos && entity.pos.x),
          z: finite(entity.pos && entity.pos.z) + Math.max(4, (entity.radius || 8) * 0.75),
        },
      }, entity.id),
      tick: state && state.tick,
    });
  },

  // ── PQ-147.03 cluster and detonate (observe the 137.09 primed-light seam) ────────────────────

  _isPrimedLight(entity, state) {
    // One implementation: the exported helper IS the observation; this method only supplies
    // the system's own registry/state defaults.
    return fieldEntityIsPrimed(this.registry, state || this.state, entity);
  },

  _onWellDeployed(payload) {
    if (!payload || payload.kind !== 'well') return;
    const state = this.state;
    if (!state) return;
    const rt = ensureRuntime(state);
    this._beginClusterWatch(state, rt, payload.fieldId, payload.sourceId);
  },

  _beginClusterWatch(state, rt, fieldId, sourceId) {
    const tick = state.tick | 0;
    this._clusterSecondaries = [];
    this._clusterCargo.clear();
    this._clusterTerrain.clear();
    const ctx = this._clusterCtx;
    ctx.primedId = null;
    ctx.playerId = state.playerId;
    ctx.actionTick = tick;
    ctx.primedTumbled = false;
    ctx.chainStarted = false;
    ctx.entityOf = (id) => (state.entities && state.entities.get ? state.entities.get(id) : null);
    const field = this._kernel && typeof this._kernel.get === 'function' && fieldId != null
      ? this._kernel.get(fieldId)
      : null;
    rt.cluster = {
      fieldId: fieldId || null,
      primedId: null,
      actionTick: tick,
      sourceId: sourceId != null ? sourceId : null,
      // fields:deployed's sourceId is the emitter entity, not the deployer — the field's own
      // ownerId is the author of the moment.
      ownerId: (field && field.ownerId != null) ? field.ownerId : (sourceId != null ? sourceId : null),
      pos: (field && field.center) ? { x: field.center.x, z: field.center.z } : null,
      count: 0,
      kinds: [],
      rated: false,
    };
    if (this._flingPairs) this._flingPairs.clear();
  },

  /**
   * THE WORLD ANSWERS C5 — a player-owned well dragging a loaded route hauler off its line.
   * Hot path (once per well-claimed body per tick): the per-hull measure lives in a WeakMap and is
   * reused in place; the only allocations are the first-contact record and the single receipt.
   * Traffic (`well:haulerDragged` listener) owns the escorts, the bark, and the lane impulse.
   */
  _noteWellHaulerDrag(entity, well, state) {
    if (!entity || !well || !entity.pos || entity.type !== 'ship') return;
    if (well.ownerId == null || well.ownerId !== state.playerId) return;
    const data = entity.data;
    if (!data || !WELL_HAULER_DRAG_ROLES.has(data.trafficRole)) return;
    const manifest = data.cargoManifest;
    if (!(manifest && manifest.totalQty > 0)) return;
    const tick = state.tick | 0;
    const now = Number.isFinite(state.simTime) ? state.simTime : tick / 60;
    let rec = this._haulerDrag.get(entity);
    if (!rec || rec.fieldId !== well.id || tick - rec.lastTick > WELL_HAULER_DRAG_GAP_TICKS) {
      if (rec && rec.fieldId === well.id && rec.fired) { rec.lastTick = tick; return; }
      rec = {
        fieldId: well.id, t0: now, x0: entity.pos.x, z0: entity.pos.z,
        vx: finite(entity.vel && entity.vel.x), vz: finite(entity.vel && entity.vel.z),
        lastTick: tick, fired: false,
      };
      this._haulerDrag.set(entity, rec);
      return;
    }
    rec.lastTick = tick;
    if (rec.fired) return;
    const dt = now - rec.t0;
    const dx = entity.pos.x - (rec.x0 + rec.vx * dt);
    const dz = entity.pos.z - (rec.z0 + rec.vz * dt);
    const deflection = Math.hypot(dx, dz);
    if (!(deflection >= WELL_HAULER_DRAG_THRESHOLD)) return;
    rec.fired = true;
    const key = `${well.id}|${entity.id}`;
    const fired = this._haulerDragFired;
    if (fired.has(key)) return;
    if (fired.size >= WELL_HAULER_DRAG_FIRED_CAP) fired.clear();
    fired.add(key);
    this.bus.emit('well:haulerDragged', {
      schemaVersion: 1,
      wellId: well.id,
      actorId: well.ownerId,
      haulerId: entity.id,
      factionId: data.factionId != null ? data.factionId : (entity.factionId != null ? entity.factionId : null),
      destStationId: haulerDestinationStationId(state, entity),
      sectorId: (state.world && state.world.currentSectorId) || null,
      deflectionWu: Math.round(deflection * 100) / 100,
      tick,
    });
  },

  _noteWellClusterBody(entity, fieldsList, profile, accel, state) {
    if (!entity || !entity.pos) return;
    if (entity.type === 'pickup' || entity.type === 'payload' || entity.type === 'wreck') {
      this._clusterCargo.add(entity.id);
    }
    if (entity.type === 'asteroid' || entity.type === 'station') {
      this._clusterTerrain.add(entity.id);
    }
    if (!fieldsList) return;
    let well = null;
    for (let i = 0; i < fieldsList.length; i++) {
      const field = fieldsList[i];
      if (!field || field.kind !== FIELD_KINDS.WELL) continue;
      // External strength-0 lock rings are parking tools, not wells — without the tag/strength
      // gate a seed mirror (id-sorted before field_well_*) steals cluster attribution and can
      // emit a well:fling it never produced.
      if (field.tag != null || !(field.strength > 0)) continue;
      if (!fieldAffectsBody(field, profile)) continue;
      well = field;
      break;
    }
    if (!well) return;
    this._noteWellHaulerDrag(entity, well, state);
    const rt = ensureRuntime(state);
    if (!rt.cluster || rt.cluster.actionTick == null) {
      this._beginClusterWatch(state, rt, well.id, well.ownerId);
    }
    const primed = profile.primed === true || this._isPrimedLight(entity, state);
    if (primed && rt.cluster.primedId == null) {
      rt.cluster.primedId = entity.id;
      this._clusterCtx.primedId = entity.id;
    }
    if (!primed) return;
    const mag = Math.hypot(finite(accel && accel.ax), finite(accel && accel.az));
    if (!(mag >= WELL_CLUSTER.flingMinAccel)) return;
    const key = `${well.id}|${entity.id}`;
    let rec = this._flingPairs.get(key);
    if (!rec) {
      rec = { ticks: 0, announced: false, fieldId: well.id, targetId: entity.id, ownerId: well.ownerId };
      this._flingPairs.set(key, rec);
    }
    rec.ticks += 1;
    if (rec.announced || rec.ticks < WELL_CLUSTER.flingTicks) return;
    rec.announced = true;
    this.bus.emit('well:fling', {
      schemaVersion: 1,
      actorId: rec.ownerId ?? null,
      wellId: rec.fieldId,
      sourceId: rec.fieldId,
      targetId: rec.targetId,
      victimId: rec.targetId,
      primed: true,
      tick: state.tick | 0,
    });
  },

  _onClusterReceipt(eventName, payload) {
    const state = this.state;
    if (!state || !payload) return;
    const rt = state.fields;
    if (!rt || !rt.cluster || rt.cluster.actionTick == null) return;
    const ctx = this._clusterCtx;
    ctx.playerId = state.playerId;
    ctx.actionTick = rt.cluster.actionTick;
    ctx.primedId = rt.cluster.primedId;
    ctx.nowTick = state.tick | 0;
    const incoming = classifyClusterReceipt(eventName, payload, ctx);
    if (!incoming.length) return;
    // The watch position is the well's kernel center; only when the kernel record is missing
    // does a receipt that actually produced secondaries get to stamp it — ambient impacts and
    // unrelated detonations carry their own pos and would misplace the presentation.
    if (rt.cluster.pos == null && payload.pos && Number.isFinite(payload.pos.x)) {
      rt.cluster.pos = { x: payload.pos.x, z: payload.pos.z };
    }
    this._clusterSecondaries = mergeClusterSecondaries(this._clusterSecondaries, incoming);
    const rating = rateClusterMoment(this._clusterSecondaries);
    rt.cluster.count = rating.count;
    rt.cluster.kinds = rating.kinds;
    rt.cluster.rated = rating.rated;
    if (rating.rated && !rt.cluster.published) {
      rt.cluster.published = true;
      this.bus.emit('fields:clusterDetonate', {
        schemaVersion: 1,
        fieldId: rt.cluster.fieldId,
        primedId: rt.cluster.primedId,
        ownerId: rt.cluster.ownerId != null ? rt.cluster.ownerId : rt.cluster.sourceId,
        sourceId: rt.cluster.sourceId,
        pos: rt.cluster.pos || null,
        tier: rating.tier,
        secondaries: this._clusterSecondaries.slice(),
        count: rating.count,
        kinds: rating.kinds,
        rated: true,
        tick: state.tick | 0,
      });
    }
  },

  _publishClusterWatch(state) {
    const rt = state && state.fields;
    if (!rt || !rt.cluster || rt.cluster.actionTick == null) return;
    if (rt.cluster.captureAnnounced) return;
    let primed = null;
    let neighbors = 0;
    for (const entity of this._wellBodies) {
      if (!entity || entity.alive === false) continue;
      if (this._isPrimedLight(entity, state)) {
        primed = entity;
        if (rt.cluster.primedId == null) {
          rt.cluster.primedId = entity.id;
          this._clusterCtx.primedId = entity.id;
        }
      } else {
        neighbors += 1;
      }
    }
    neighbors += this._clusterCargo.size;
    if (!primed || neighbors < WELL_CLUSTER.minNeighbors) return;
    rt.cluster.captureAnnounced = true;
    this.bus.emit('well:capture', {
      schemaVersion: 1,
      actorId: rt.cluster.sourceId ?? null,
      wellId: rt.cluster.fieldId,
      sourceId: rt.cluster.fieldId,
      targetId: primed.id,
      victimId: primed.id,
      bodies: neighbors + 1,
      tick: state.tick | 0,
    });
  },

  // ── presentation publish (VFX/HUD/predictor mirror) ──────────────────────────────────────────

  _publish(state, rt, queries, affected, accelSum) {
    const fieldsList = this._kernel.list();
    rt.snapshot = fieldsList; // the PURE predictor seam: id-sorted normalized records (no alloc)
    // Reuse the active array + its record objects in place (bible §10: no per-tick allocation in an
    // update path). Bounded by FIELD_MAX_ACTIVE; VFX/HUD read this on the SAME tick it is written.
    const active = rt.active;
    const engaged = affected > 0;
    let n = 0;
    for (let i = 0; i < fieldsList.length; i++) {
      const f = fieldsList[i];
      // PQ-013: external authored profiles (the planet's attraction) stay in the SNAPSHOT (the
      // predictor must see the bend) but out of the deploy-tool presentation records — the planet
      // carries its own visual language (bands/sheath), never an Intake funnel or a HUD chip.
      if (f.tag === 'external' || f.tag === ORBIT_NODE_TYPE || f.thermal) continue;
      let rec = active[n];
      if (!rec) rec = active[n] = { center: { x: 0, z: 0 }, dir: { x: 1, z: 0 } };
      n++;
      rec.id = f.id; rec.kind = f.kind;
      // Presentation uses these identities to exclude the emitter from surface deflection.
      rec.sourceId = f.sourceId ?? null; rec.ownerId = f.ownerId ?? null;
      rec.tag = f.tag;
      rec.center.x = f.center.x; rec.center.z = f.center.z;
      rec.dir.x = f.dir.x; rec.dir.z = f.dir.z;
      rec.radius = f.radius; rec.strength = f.strength; rec.falloff = f.falloff;
      // INF-042: the enforced phase travels with the record, so the VFX owner and the HUD
      // word the same lifecycle the kernel is forcing. Unphased kinds read active.
      rec.phase = f.lifecyclePhase || FIELD_PHASE_ACTIVE;
      rec.halfAngleRad = f.halfAngleRad; rec.halfWidth = f.halfWidth;
      rec.volume = f.volume || fieldVolumeOf(f);
      rec.palette = FIELD_PALETTE[f.kind] || FIELD_PALETTE[rec.volume] || null;
      rec.expireAt = f.expireAt;  // Infinity for the sustained cone; the HUD countdown chip reads it
      // engaged = this tick actually pulled/pushed a body: a contact-response cue, NOT an
      // animation power switch. Presence in active owns the powered lifecycle; empty-space
      // fields still build, sustain and dissipate (force-language lifecycle v2).
      rec.engaged = engaged;
      // PQ-139.05: wells publish RAW kernel radius/strength for the DistortionField producer.
      // Non-wells stay at zero. Presentation only — kernel forces are unchanged. The refraction
      // pass is a SpaceRenderGraph composite sample and is not visible when
      // settings.video.renderGraph is false.
      const isWell = f.kind === FIELD_KINDS.WELL;
      rec.distortionRadius = isWell ? finite(f.radius, 0) : 0;
      rec.distortionStrength = isWell ? Math.max(0, finite(f.strength, 0)) : 0;
    }
    n = this._publishSeedVolume(state, active, n);
    active.length = n; // trim retired fields
    feedRailHooks(state, rt);
    this._publishFamilyRead(state, rt, this._familyDt);
    const tel = rt.telemetry;
    tel.fields = fieldsList.length; tel.queries = queries; tel.affected = affected; tel.appliedAccelSum = accelSum;
    tel.orbitNodes = rt.orbit && Number.isInteger(rt.orbit.count) ? rt.orbit.count : 0;
    rt.count = fieldsList.length;
    rt.liveCount = fieldsList.length;
    if (state && state.player) state.player.fieldCount = fieldsList.length;
  },

  // Mass Seed is a Rapier lock, not a gravity well. Publish a RING volume so the rail/drills/VFX
  // grammar can name the shape without drawing a sphere or inventing a second force owner.
  _publishSeedVolume(state, active, n) {
    const ms = state && state.massSeed;
    const phase = ms && ms.phase;
    const live = phase === 'travel' || phase === 'locking' || phase === 'active' || phase === 'warning';
    if (!live) return n;
    const def = FIELD_DEFS.seed;
    let sx = finite(ms.lockPos && ms.lockPos.x);
    let sz = finite(ms.lockPos && ms.lockPos.z);
    const seedEnt = ms.seedId != null && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(ms.seedId)
      : null;
    if (seedEnt && seedEnt.pos) {
      sx = finite(seedEnt.pos.x, sx);
      sz = finite(seedEnt.pos.z, sz);
    }
    let rec = active[n];
    if (!rec) rec = active[n] = { center: { x: 0, z: 0 }, dir: { x: 1, z: 0 } };
    rec.id = 'field_seed_present';
    rec.sourceId = ms.seedId ?? null; rec.ownerId = ms.ownerId ?? null;
    rec.kind = 'seed';
    rec.tag = 'power';
    rec.volume = fieldVolumeOf(def);
    rec.center.x = sx; rec.center.z = sz;
    rec.dir.x = 1; rec.dir.z = 0;
    rec.radius = def.radius;
    rec.strength = 0;
    rec.phase = FIELD_PHASE_ACTIVE;
    rec.falloff = 1;
    rec.halfAngleRad = 0;
    rec.halfWidth = 0;
    rec.palette = FIELD_PALETTE.seed;
    rec.expireAt = Infinity;
    rec.engaged = true;
    rec.distortionRadius = 0;
    rec.distortionStrength = 0;
    // Hitch badge: the ring is a parking tool — HUD/VFX consumers can show what's clamped.
    const hitches = state.fields && state.fields.hitches;
    rec.hitchedCount = hitches ? Object.keys(hitches).length : 0;
    return n + 1;
  },

  // ── VFX cues (presentation bus; renderer consumes — no renderer fork) ─────────────────────────

  _emitDeployCue(kind, x, z, radius) {
    const pal = FIELD_PALETTE[kind] || FIELD_PALETTE.well;
    const color = kind === 'repulsor'
      ? pal.coreWarm
      : (pal.core || pal.scoop || pal.ring || pal.filament || '#39d0ff');
    this.bus.emit('presentation:vfxCue', {
      id: `field.${kind}.deploy`,
      lane: 'field',
      family: 'field',
      field: true,
      volume: fieldVolumeOf(kind),
      particles: 20,
      lights: 1,
      magnitude: 0.9,
      radius,
      position: { x, z },
      material: 'energy',
      color,
      flashReduced: true,
    });
  },

  // Bodies already gathered for the force pass. Kinematic and other refusals stay in the
  // watch so the pin read can say why they were not held. This does not write a force.
  _noteFamilyPin(field, entity, knownInside = false) {
    if (!field || field.tag != null || field.ownerId == null) return;
    if (field.kind !== FIELD_KINDS.WELL && field.kind !== FIELD_KINDS.REPULSOR) return;
    if (!entity || entity.alive === false || !entity.pos) return;
    if (!MASS_STATE_TYPES.has(entity.type) && entity.type !== 'station') return;
    if (this._pinWatch.length >= FIELD_FAMILY_READ.maxPinWatch) return;
    if (this._pinWatchSeen.has(entity)) return;
    if (!knownInside && !fieldContainsPoint(field, entity.pos.x, entity.pos.z)) return;
    this._pinWatchSeen.add(entity);
    this._pinWatch.push(entity);
  },

  _publishFamilyRead(state, rt, dt) {
    const shell = this._familyShell || (this._familyShell = createFamilyShell());
    const list = this._kernel && typeof this._kernel.list === 'function' ? this._kernel.list() : EMPTY_SNAPSHOT;
    const step = Number.isFinite(dt) ? dt : (Number.isFinite(this._familyDt) ? this._familyDt : 1 / 60);
    readFieldFamily({
      state,
      fields: list,
      now: nowOf(state),
      dt: step,
      pinWatch: this._pinWatch,
      massFields: this._massStateFields,
      prevPins: this._familyPrevPins,
      prevMines: this._familyPrevMines,
      familySlice: this._familySlice || (this._familySlice = createFamilySlice()),
      diag: this._familyDiag || (this._familyDiag = createFamilyDiag()),
      isPrimed: (entity) => this._isPrimedLight(entity, state),
    }, shell);
    rt.familyRead = shell;
  },

  _emitCollapseCue(kind, pos) {
    if (!pos) return;
    this.bus.emit('presentation:vfxCue', {
      id: `field.${kind}.collapse`,
      lane: 'field',
      particles: 16,
      lights: 1,
      magnitude: 0.8,
      position: { x: pos.x, z: pos.z },
      material: 'energy',
      flashReduced: true,
    });
  },
};

function statusById(id) {
  for (let i = 0; i < STATUS_DEFS.length; i++) {
    if (STATUS_DEFS[i] && STATUS_DEFS[i].id === id) return STATUS_DEFS[i];
  }
  return null;
}
const PIN_STATUS_DEF = statusById(PINNED_STATUS_ID);
const PIN_MASS_SCALE = PIN_STATUS_DEF && PIN_STATUS_DEF.effects && PIN_STATUS_DEF.effects.physicsResponse
  ? PIN_STATUS_DEF.effects.physicsResponse.massScale
  : 6;
const GOO_STATUS_DEF = statusById('status_goo');
const GOO_MAX_STACKS = GOO_STATUS_DEF && GOO_STATUS_DEF.stacking ? GOO_STATUS_DEF.stacking.maxStacks : 3;
const GOO_MOVEMENT = GOO_STATUS_DEF && GOO_STATUS_DEF.effects && GOO_STATUS_DEF.effects.multipliers
  ? GOO_STATUS_DEF.effects.multipliers.movement
  : 0.72;

const _famAccel = { ax: 0, az: 0 };
const _famRaw = { ax: 0, az: 0 };
const _famVisc = { x: 0, y: 0, z: 0 };
const _famVel = { x: 0, z: 0 };
const _famFrame = { x: 0, z: 0 };
const _famProfile = {
  mass: 1, type: null, team: null, id: null, fieldResponseMult: 1,
  physicsMassScale: 1, boosting: false, hitchedTo: null, primed: false, dynamic: true, kinematic: false,
};
const _goo = [];
const _gooDefs = [];
const _tools = [];
const _held = [];
const _heldSet = new Set();
const _releasedIds = [];

// Decorate-once id sorts (fh2-engine-sim-34): the String(id) key is computed
// once per element into reused scratch, never per comparison. The order is the
// identical lexicographic String(id) order (stable for equal keys), so every
// consumer sees the same sequence the old per-comparison comparators produced.
const _idSortKeys = [];
const _idSortOrder = [];
const _idSortValues = [];
const _watchScratch = [];

function entityIdSortKey(entity) {
  return entity && entity.id != null ? String(entity.id) : '';
}

function strictEntityIdSortKey(entity) {
  return String(entity.id);
}

function rawIdSortKey(id) {
  return String(id);
}

function sortByPrecomputedId(list, keyOf) {
  const n = list.length;
  if (n < 2) return list;
  const keys = _idSortKeys;
  const order = _idSortOrder;
  const values = _idSortValues;
  keys.length = n;
  order.length = n;
  values.length = n;
  for (let i = 0; i < n; i++) {
    values[i] = list[i];
    order[i] = i;
    keys[i] = keyOf(list[i]);
  }
  order.sort((a, b) => {
    const ka = keys[a];
    const kb = keys[b];
    return ka < kb ? -1 : ka > kb ? 1 : 0;
  });
  for (let i = 0; i < n; i++) list[i] = values[order[i]];
  return list;
}

function createFamilyShell() {
  return {
    edge: { active: false, law: 'viscosity', controlFrozen: false, focusId: null, clouds: [] },
    pin: { law: 'mass_response', massScale: PIN_MASS_SCALE, storedImpulse: 0, teleports: false, rows: [] },
    bend: { active: false, samples: [], projectiles: [] },
    breakout: { mines: [] },
  };
}

// fh2-engine-sim-47: per-tick scan budgets for the presentation-only family read.
// Deterministic tick budgets (never wall time): a 2,000-bolt storm refreshes every
// bolt within 8 ticks; an ordinary fight under the cap refreshes every tick.
export const FAMILY_BOLTS_PER_TICK = 256;
export const FAMILY_MINES_PER_TICK = 64;

function createFamilySlice() {
  return { boltCursor: 0, boltPass: 0, lastBoltSweep: 0, mineCursor: 0, boltRows: new Map(), mineRows: new Map() };
}

function createFamilyDiag() {
  return { familyBoltsScanned: 0, familyMinesScanned: 0 };
}

function resetFamilySlice(slice) {
  if (!slice) return;
  slice.boltCursor = 0;
  slice.boltPass = 0;
  slice.lastBoltSweep = 0;
  slice.mineCursor = 0;
  if (slice.boltRows && typeof slice.boltRows.clear === 'function') slice.boltRows.clear();
  if (slice.mineRows && typeof slice.mineRows.clear === 'function') slice.mineRows.clear();
}

function resetFamilyDiag(diag) {
  if (!diag) return;
  diag.familyBoltsScanned = 0;
  diag.familyMinesScanned = 0;
}

// Conservative reach around a field centre for the family-read bounding box.
// Sheets/lanes extend radius along their axis plus halfWidth laterally (the same
// default fieldContainsPoint uses), so radius + halfWidth covers them.
function familyFieldReach(field) {
  if (!field || !(field.radius > 0)) return 0;
  let reach = field.radius;
  if (field.kind === FIELD_KINDS.SHEET || field.kind === FIELD_KINDS.LANE) {
    reach += field.halfWidth > 0 ? field.halfWidth : 48;
  }
  return reach;
}

function bucketSource(state, key, type) {
  const index = state && state.entityIndex;
  const ready = !!(entityIndexMarked(index) && index.ready === true && Array.isArray(index[key]));
  if (ready) return { source: index[key], ready: true };
  return { source: (state && state.entityList) || null, ready: false, type };
}

function takeRow(pool, index, make) {
  let row = pool[index];
  if (!row) row = pool[index] = make();
  return row;
}

function isLiveGoo(bomb, now) {
  if (!bomb || bomb.alive === false || bomb.type !== 'bomb' || !bomb.pos || !bomb.data) return false;
  const data = bomb.data;
  if (data.retired === true || data.phase !== 'field') return false;
  if (!(data.fieldStartedAt <= now)) return false;
  const field = bombDef(data.bombId).field;
  if (!field || field.kind !== 'goo') return false;
  const envelope = bombFieldEnvelope(now, data.fieldStartedAt, field.durationS, field.endStrength ?? 1);
  return envelope > 0;
}

function gooResidual(speed, mass, drag, frame, dt) {
  _famVel.x = speed;
  _famVel.z = 0;
  if (!(dt > 0) || !fillBombViscosityImpulse(_famVisc, _famVel, frame, mass, dt, drag, 1)) return speed;
  return speed + _famVisc.x / mass;
}

function playerEntity(state) {
  if (!state || !state.entities || typeof state.entities.get !== 'function' || state.playerId == null) return null;
  const player = state.entities.get(state.playerId);
  return player && player.alive !== false && player.pos ? player : null;
}

function isPinField(field) {
  return !!(field && field.tag == null && field.ownerId != null
    && (field.kind === FIELD_KINDS.WELL || field.kind === FIELD_KINDS.REPULSOR));
}

function fieldLive(fields, field) {
  if (!field || !fields) return false;
  for (let i = 0; i < fields.length; i++) if (fields[i] === field) return true;
  return false;
}

function anchorOf(type, couple) {
  if (type === 'pickup' || type === 'projectile') return 'full';
  if (couple <= FIELD_COUPLING.minShipCouple + 1e-9) return 'shrug';
  return 'full';
}

function blankPin(row) {
  row.id = null;
  row.phase = 'ineligible';
  row.reason = 'unaffected';
  row.fieldId = null;
  row.fieldKind = null;
  row.fieldX = 0;
  row.fieldZ = 0;
  row.x = 0;
  row.z = 0;
  row.couple = 0;
  row.anchor = 'none';
  row.storedImpulse = 0;
  row.teleports = false;
  row.massScale = PIN_MASS_SCALE;
}

function writeHeldPin(row, entity, field, state) {
  const profile = fieldBodyProfile(entity, state, _famProfile);
  const couple = couplingScale(profile);
  blankPin(row);
  row.id = entity.id;
  row.phase = 'held';
  row.reason = 'held';
  row.fieldId = field.id;
  row.fieldKind = field.kind;
  row.fieldX = field.center.x;
  row.fieldZ = field.center.z;
  row.x = entity.pos.x;
  row.z = entity.pos.z;
  row.couple = couple;
  row.anchor = anchorOf(profile.type, couple);
}

function containingPinField(fields, entity) {
  let best = null;
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (!isPinField(field) || !fieldContainsPoint(field, entity.pos.x, entity.pos.z)) continue;
    if (!best || String(field.id) < String(best.id)) best = field;
  }
  return best;
}

function writeRefusedPin(row, entity, field, state, isPrimed) {
  const profile = fieldBodyProfile(entity, state, _famProfile);
  const couple = couplingScale(profile);
  const primed = typeof isPrimed === 'function' && isPrimed(entity) === true;
  blankPin(row);
  row.id = entity.id;
  row.x = entity.pos.x;
  row.z = entity.pos.z;
  row.couple = couple;
  if (!field) {
    row.reason = 'unaffected';
    return;
  }
  row.fieldId = field.id;
  row.fieldKind = field.kind;
  row.fieldX = field.center.x;
  row.fieldZ = field.center.z;
  if (!MASS_STATE_TYPES.has(entity.type)) {
    row.reason = 'ineligible_type';
    return;
  }
  if (String(entity.id) === String(field.ownerId)
    || (field.filters && field.filters.excludeId != null && profile.id === field.filters.excludeId)) {
    row.reason = 'source_excluded';
    return;
  }
  if (field.kind === FIELD_KINDS.WELL && primed) {
    row.reason = 'primed';
    return;
  }
  if (profile.dynamic === false || profile.kinematic === true) {
    row.reason = 'kinematic';
    return;
  }
  if (!fieldAffectsBody(field, profile)) {
    row.reason = 'unaffected';
    return;
  }
  fieldRawAcceleration(field, entity.pos.x, entity.pos.z, _famRaw, null);
  if (!(Math.hypot(_famRaw.ax, _famRaw.az) > 0)) {
    row.reason = 'unaffected';
    return;
  }
  // The force pass did not keep this body. Same law, not a second pin.
  row.reason = 'unaffected';
}

function pushTool(field) {
  if (!field || !(field.radius > 0) || !(field.strength > 0) || field.tag === 'external') return;
  _tools.push(field);
}

function overlapSample(a, b, out) {
  let x = (a.center.x + b.center.x) * 0.5;
  let z = (a.center.z + b.center.z) * 0.5;
  if (Math.hypot(x - a.center.x, z - a.center.z) < 1 || Math.hypot(x - b.center.x, z - b.center.z) < 1) {
    x = a.center.x + Math.min(a.radius, b.radius) * 0.35;
    z = a.center.z;
  }
  out.x = x;
  out.z = z;
}

function bestOverlap(out) {
  let pair = null;
  let bestDist = Infinity;
  let bestKey = '';
  const radial = [];
  for (let i = 0; i < _tools.length; i++) {
    const field = _tools[i];
    if (field.kind === FIELD_KINDS.WELL || field.kind === FIELD_KINDS.REPULSOR) radial.push(field);
  }
  const pool = radial.length >= 2 ? radial : _tools;
  for (let i = 0; i < pool.length; i++) {
    for (let j = i + 1; j < pool.length; j++) {
      const a = pool[i];
      const b = pool[j];
      const dist = Math.hypot(a.center.x - b.center.x, a.center.z - b.center.z);
      if (dist >= a.radius + b.radius) continue;
      const key = String(a.id) < String(b.id) ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
      if (dist < bestDist - 1e-6 || (Math.abs(dist - bestDist) <= 1e-6 && (bestKey === '' || key < bestKey))) {
        bestDist = dist;
        bestKey = key;
        pair = [a, b];
      }
    }
  }
  if (!pair) return false;
  overlapSample(pair[0], pair[1], out);
  return true;
}

function outsideSample(out) {
  let x = 0;
  let z = 0;
  let reach = 0;
  const source = _tools.length ? _tools : EMPTY_SNAPSHOT;
  for (let i = 0; i < source.length; i++) {
    const field = source[i];
    const edge = Math.abs(field.center.x) + Math.abs(field.center.z) + field.radius;
    if (edge >= reach) {
      reach = edge;
      x = field.center.x;
      z = field.center.z;
    }
  }
  out.x = x + reach + 80;
  out.z = z;
}

function pointInsideAny(fields, x, z) {
  for (let i = 0; i < fields.length; i++) {
    if (fieldContainsPoint(fields[i], x, z)) return true;
  }
  return false;
}

function writeSample(row, fields, x, z, now) {
  row.x = x;
  row.z = z;
  const profile = _famProfile;
  profile.mass = FIELD_COUPLING.refMass;
  profile.type = 'ship';
  profile.team = null;
  profile.id = null;
  profile.occupantGeneration = null;
  profile.fieldResponseMult = 1;
  profile.physicsMassScale = 1;
  profile.boosting = false;
  profile.hitchedTo = null;
  profile.primed = false;
  profile.dynamic = true;
  profile.kinematic = false;
  sampleFieldAcceleration({ x, z }, null, fields, now, profile, _famAccel);
  row.ax = _famAccel.ax;
  row.az = _famAccel.az;
  const contributors = row.contributors || (row.contributors = []);
  let n = 0;
  for (let i = 0; i < fields.length && n < FIELD_FAMILY_READ.maxContributors; i++) {
    const field = fields[i];
    if (!field || !fieldContainsPoint(field, x, z)) continue;
    fieldRawAcceleration(field, x, z, _famRaw, null);
    const contrib = takeRow(contributors, n, () => ({ id: null, kind: null, ax: 0, az: 0 }));
    contrib.id = field.id;
    contrib.kind = field.kind;
    contrib.ax = _famRaw.ax;
    contrib.az = _famRaw.az;
    n++;
  }
  contributors.length = n;
  const resultant = Math.hypot(row.ax, row.az);
  if (n === 0) row.kind = 'inactive';
  else if (resultant < FIELD_FAMILY_READ.equilibriumAccel && n >= 2) row.kind = 'equilibrium';
  else row.kind = 'tendency';
}

function shotOwner(entity) {
  if (!entity) return null;
  if (entity.ownerId != null) return entity.ownerId;
  if (entity.data && entity.data.ownerId != null) return entity.data.ownerId;
  return null;
}

/**
 * PB-ORD-B read of the live field state: tar edge and recovery, pin law, overlap
 * tendency, projectile bend provenance, and mine breakout. Numbers come from the
 * same falloff, viscosity, and acceleration the sim already applies. This function
 * does not write velocity, ownership, or a force.
 */
export function readFieldFamily(input, shell) {
  const out = shell || createFamilyShell();
  const state = input && input.state;
  const fields = input && Array.isArray(input.fields) ? input.fields : EMPTY_SNAPSHOT;
  const now = input && Number.isFinite(input.now) ? input.now : 0;
  const dt = input && Number.isFinite(input.dt) && input.dt > 0 ? input.dt : 1 / 60;
  const isPrimed = input && input.isPrimed;
  // fh2-engine-sim-47: cursor/table/diag live on the fields instance (passed in
  // by _publishFamilyRead), never on state. A direct caller without a slice gets
  // an ephemeral one and a single full-cycle scan, so its read stays complete.
  const sliceIn = input && input.familySlice && typeof input.familySlice === 'object'
    && input.familySlice.boltRows instanceof Map && input.familySlice.mineRows instanceof Map
    ? input.familySlice : null;
  const slice = sliceIn || createFamilySlice();
  if (!Number.isFinite(slice.boltCursor) || slice.boltCursor < 0) slice.boltCursor = 0;
  if (!Number.isFinite(slice.mineCursor) || slice.mineCursor < 0) slice.mineCursor = 0;
  const boltBudget = sliceIn ? FAMILY_BOLTS_PER_TICK : Number.POSITIVE_INFINITY;
  const mineBudget = sliceIn ? FAMILY_MINES_PER_TICK : Number.POSITIVE_INFINITY;
  const diag = input && input.diag && typeof input.diag === 'object' ? input.diag : null;
  const tick = state && Number.isFinite(state.tick) ? (state.tick | 0) : 0;

  _goo.length = 0;
  // GP04: collect live goo first (bucketSource ready/type/alive rules, then
  // isLiveGoo), and sort only the survivors. Sorting the filtered list with
  // the same String(id) keys gives the identical sequence (stable for ties)
  // the old sort-every-bomb-then-filter pass produced. _goo keeps every live
  // cloud for the overlap loop even when only a prefix is published below.
  const bombBucket = bucketSource(state, 'bombs', 'bomb');
  const bombSource = bombBucket.source;
  if (bombSource) {
    for (let i = 0; i < bombSource.length; i++) {
      const bomb = bombSource[i];
      if (!bomb || bomb.alive === false) continue;
      if (!bombBucket.ready && bomb.type !== 'bomb') continue;
      if (isLiveGoo(bomb, now)) _goo.push(bomb);
    }
  }
  sortByPrecomputedId(_goo, entityIdSortKey);
  // GP04: resolve each live cloud's definition once per read into owner
  // scratch aligned with _goo, before the overlap loop. The outer rows and
  // the inner radius reads reuse these; nothing is cached across reads or
  // by bombId (per-bomb radiusScale overrides stay per-bomb). isLiveGoo
  // above keeps the original bombDef liveness semantics.
  _gooDefs.length = 0;
  for (let i = 0; i < _goo.length; i++) _gooDefs.push(resolvedBombDef(_goo[i].data));
  const player = playerEntity(state);
  // The escape cue belongs to the cloud the hull is deepest in. The first
  // containing id used to win, so a thin overlap hid the tar the player was inside.
  let focus = null;
  let focusFall = 0;
  const cloudCount = Math.min(_goo.length, FIELD_FAMILY_READ.maxClouds);
  for (let i = 0; i < cloudCount; i++) {
    const bomb = _goo[i];
    const data = bomb.data;
    const def = _gooDefs[i];
    const field = def.field;
    const envelope = bombFieldEnvelope(now, data.fieldStartedAt, field.durationS, field.endStrength ?? 1);
    let overlap = 0;
    for (let j = 0; j < _goo.length; j++) {
      const other = _goo[j];
      const otherRadius = _gooDefs[j].radius;
      const dist = Math.hypot(other.pos.x - bomb.pos.x, other.pos.z - bomb.pos.z);
      if (bombSurfaceFalloff(dist, 0, otherRadius) > 0) overlap++;
    }
    const share = 1 / Math.max(1, overlap);
    const radius = def.radius;
    const edgeDist = radius * (1 - FIELD_FAMILY_READ.gooEdgeFraction);
    const centerFall = bombSurfaceFalloff(0, 0, radius);
    const edgeFall = bombSurfaceFalloff(edgeDist, 0, radius);
    const centerDrag = field.dragPerS * envelope * centerFall * share;
    const edgeDrag = field.dragPerS * envelope * edgeFall * share;
    let hx = 1;
    let hz = 0;
    let tracked = null;
    let playerFall = 0;
    if (player) {
      playerFall = bombSurfaceFalloff(Math.hypot(player.pos.x - bomb.pos.x, player.pos.z - bomb.pos.z), 0, radius);
      if (playerFall > 0) {
        tracked = player;
        const dx = player.pos.x - bomb.pos.x;
        const dz = player.pos.z - bomb.pos.z;
        const len = Math.hypot(dx, dz);
        if (len > 1) { hx = dx / len; hz = dz / len; }
      }
    }
    const status = gooStatus(state, tracked);
    _famFrame.x = bomb.vel && Number.isFinite(bomb.vel.x) ? bomb.vel.x : 0;
    _famFrame.z = bomb.vel && Number.isFinite(bomb.vel.z) ? bomb.vel.z : 0;
    const cloud = takeRow(out.edge.clouds, i, () => ({}));
    cloud.id = bomb.id;
    cloud.ownerId = data.ownerId != null ? data.ownerId : null;
    cloud.x = bomb.pos.x;
    cloud.z = bomb.pos.z;
    cloud.radius = radius;
    cloud.envelope = envelope;
    cloud.overlap = overlap;
    cloud.share = share;
    cloud.centerDrag = centerDrag;
    cloud.edgeDrag = edgeDrag;
    cloud.outsideDrag = 0;
    cloud.recoveryX = hx;
    cloud.recoveryZ = hz;
    cloud.clearX = bomb.pos.x + hx * (radius + 8);
    cloud.clearZ = bomb.pos.z + hz * (radius + 8);
    cloud.trackedId = tracked ? tracked.id : null;
    cloud.stacks = status ? status.stacks : 0;
    cloud.maxStacks = GOO_MAX_STACKS;
    cloud.movement = status ? GOO_MOVEMENT : 1;
    cloud.shedding = !!(status && (status.expiresTick == null || status.expiresTick > (state.tick | 0)));
    cloud.controlFrozen = false;
    cloud.probeLight = gooResidual(FIELD_FAMILY_READ.gooProbeSpeed, FIELD_COUPLING.refMass, centerDrag, _famFrame, dt);
    cloud.probeHeavy = gooResidual(FIELD_FAMILY_READ.gooProbeSpeed, 400, centerDrag, _famFrame, dt);
    if (tracked && playerFall > focusFall) {
      focus = cloud.id;
      focusFall = playerFall;
    }
  }
  // GP04: drop the per-read definition references; the next read re-resolves.
  _gooDefs.length = 0;
  out.edge.clouds.length = cloudCount;
  out.edge.active = cloudCount > 0;
  out.edge.law = 'viscosity';
  out.edge.controlFrozen = false;
  out.edge.focusId = focus || (cloudCount ? out.edge.clouds[0].id : null);

  _held.length = 0;
  _heldSet.clear();
  const massFields = input && input.massFields;
  if (massFields && typeof massFields.keys === 'function') {
    for (const entity of massFields.keys()) {
      const field = massFields.get(entity);
      if (!entity || entity.alive === false || !entity.pos || !fieldLive(fields, field)) continue;
      _held.push(entity);
    }
  }
  sortByPrecomputedId(_held, entityIdSortKey);
  let pinCount = 0;
  for (let i = 0; i < _held.length && pinCount < FIELD_FAMILY_READ.maxPins; i++) {
    const entity = _held[i];
    const field = massFields.get(entity);
    const row = takeRow(out.pin.rows, pinCount, () => ({}));
    writeHeldPin(row, entity, field, state);
    _heldSet.add(entity);
    _heldSet.add(String(entity.id));
    pinCount++;
  }
  const watch = input && input.pinWatch;
  if (watch) {
    const sortedWatch = _watchScratch;
    sortedWatch.length = 0;
    for (let i = 0; i < watch.length; i++) sortedWatch.push(watch[i]);
    sortByPrecomputedId(sortedWatch, entityIdSortKey);
    for (let i = 0; i < sortedWatch.length && pinCount < FIELD_FAMILY_READ.maxPins; i++) {
      const entity = sortedWatch[i];
      if (!entity || _heldSet.has(entity) || _heldSet.has(String(entity.id))) continue;
      const field = containingPinField(fields, entity);
      const row = takeRow(out.pin.rows, pinCount, () => ({}));
      writeRefusedPin(row, entity, field, state, isPrimed);
      if (row.reason === 'unaffected') continue;
      pinCount++;
    }
  }
  const prevPins = input && input.prevPins;
  _releasedIds.length = 0;
  if (prevPins && typeof prevPins.forEach === 'function') {
    prevPins.forEach((id) => {
      if (!_heldSet.has(id) && !_heldSet.has(String(id))) _releasedIds.push(id);
    });
  }
  sortByPrecomputedId(_releasedIds, rawIdSortKey);
  for (let i = 0; i < _releasedIds.length && pinCount < FIELD_FAMILY_READ.maxPins; i++) {
    const id = _releasedIds[i];
    const entity = state && state.entities && typeof state.entities.get === 'function' ? state.entities.get(id) : null;
    const row = takeRow(out.pin.rows, pinCount, () => ({}));
    blankPin(row);
    row.id = id;
    row.phase = 'released';
    row.reason = 'released';
    row.storedImpulse = 0;
    row.teleports = false;
    if (entity && entity.pos) {
      row.x = entity.pos.x;
      row.z = entity.pos.z;
    }
    pinCount++;
  }
  out.pin.rows.length = pinCount;
  out.pin.law = 'mass_response';
  out.pin.massScale = PIN_MASS_SCALE;
  out.pin.storedImpulse = 0;
  out.pin.teleports = false;
  if (prevPins && typeof prevPins.clear === 'function') {
    prevPins.clear();
    for (let i = 0; i < _held.length; i++) prevPins.add(_held[i].id);
  }

  _tools.length = 0;
  for (let i = 0; i < fields.length; i++) pushTool(fields[i]);
  const samplePoint = { x: 0, z: 0 };
  let sampleCount = 0;
  if (_tools.length) {
    if (bestOverlap(samplePoint) && sampleCount < FIELD_FAMILY_READ.maxSamples) {
      writeSample(takeRow(out.bend.samples, sampleCount, () => ({})), fields, samplePoint.x, samplePoint.z, now);
      sampleCount++;
    }
    outsideSample(samplePoint);
    if (!pointInsideAny(fields, samplePoint.x, samplePoint.z) && sampleCount < FIELD_FAMILY_READ.maxSamples) {
      writeSample(takeRow(out.bend.samples, sampleCount, () => ({})), fields, samplePoint.x, samplePoint.z, now);
      sampleCount++;
    }
    if (player && pointInsideAny(_tools, player.pos.x, player.pos.z) && sampleCount < FIELD_FAMILY_READ.maxSamples) {
      writeSample(takeRow(out.bend.samples, sampleCount, () => ({})), fields, player.pos.x, player.pos.z, now);
      sampleCount++;
    }
    if (sampleCount < FIELD_FAMILY_READ.maxSamples) {
      const field = _tools[0];
      const inset = Math.min(field.radius * 0.35, Math.max(0, field.radius - 1));
      const ix = field.center.x + inset;
      const iz = field.center.z;
      let duplicate = false;
      for (let s = 0; s < sampleCount; s++) {
        const prev = out.bend.samples[s];
        if (Math.hypot(prev.x - ix, prev.z - iz) < 2) duplicate = true;
      }
      if (!duplicate) {
        writeSample(takeRow(out.bend.samples, sampleCount, () => ({})), fields, ix, iz, now);
        sampleCount++;
      }
    }
  }
  out.bend.samples.length = sampleCount;

  // One bounding box over the non-external tools rejects bolts before any
  // per-field loop; with no tool field the projectile pass is skipped entirely.
  let hasTools = false;
  let boxMinX = Infinity;
  let boxMinZ = Infinity;
  let boxMaxX = -Infinity;
  let boxMaxZ = -Infinity;
  for (let i = 0; i < fields.length; i++) {
    const field = fields[i];
    if (!field || field.tag === 'external' || !(field.radius > 0)) continue;
    if (!field.center || !Number.isFinite(field.center.x) || !Number.isFinite(field.center.z)) continue;
    const reach = familyFieldReach(field);
    if (!(reach > 0)) continue;
    hasTools = true;
    if (field.center.x - reach < boxMinX) boxMinX = field.center.x - reach;
    if (field.center.z - reach < boxMinZ) boxMinZ = field.center.z - reach;
    if (field.center.x + reach > boxMaxX) boxMaxX = field.center.x + reach;
    if (field.center.z + reach > boxMaxZ) boxMaxZ = field.center.z + reach;
  }

  const pBucket = bucketSource(state, 'projectiles', 'projectile');
  const pSource = pBucket.source;
  const pLen = pSource ? pSource.length : 0;
  const boltCycle = Math.max(1, Math.ceil(pLen / FAMILY_BOLTS_PER_TICK));
  // A direct reader can reuse the slice more than once in one sim tick.
  const boltPass = slice.boltPass = (slice.boltPass || 0) + 1;
  let boltsScanned = 0;
  if (!hasTools || !pLen) {
    slice.boltRows.clear();
  } else {
    if (slice.boltCursor >= pLen) slice.boltCursor = 0;
    let cursor = slice.boltCursor;
    let examined = 0;
    while (examined < pLen && boltsScanned < boltBudget) {
      const shot = pSource[cursor];
      cursor = cursor + 1 >= pLen ? 0 : cursor + 1;
      examined++;
      if (!shot || shot.alive === false) continue;
      if (!pBucket.ready && shot.type !== 'projectile') continue;
      boltsScanned++;
      if (!shot.pos || shot.pos.x < boxMinX || shot.pos.x > boxMaxX || shot.pos.z < boxMinZ || shot.pos.z > boxMaxZ) {
        slice.boltRows.delete(shot.id);
        continue;
      }
      let hits = 0;
      let match = null;
      // GP03: one profile evaluation per shot that passes the contains gate,
      // reused for every affects test and the sample below. The helpers between
      // populate and sample (fieldContainsPoint/fieldAffectsBody/
      // sampleFieldAcceleration) only read the profile, so _famProfile is stable.
      let shotProfile = null;
      for (let f = 0; f < fields.length; f++) {
        const field = fields[f];
        if (!field || field.tag === 'external' || !fieldContainsPoint(field, shot.pos.x, shot.pos.z)) continue;
        if (shotProfile === null) shotProfile = fieldBodyProfile(shot, state, _famProfile);
        if (!fieldAffectsBody(field, shotProfile)) continue;
        hits++;
        match = field;
      }
      if (hits === 0) {
        slice.boltRows.delete(shot.id);
        continue;
      }
      const vel = shot.vel || null;
      sampleFieldAcceleration(shot.pos, vel, fields, now, shotProfile, _famAccel);
      let entry = slice.boltRows.get(shot.id);
      if (!entry) {
        entry = { entity: shot, seenTick: tick, generation: null, sampledPass: 0, row: {} };
        slice.boltRows.set(shot.id, entry);
      }
      // GP05: capture the generation the profile already read (no second
      // occupant read — GP03). The row is rebuilt from this shot below, and
      // the scalar marks which occupant the entry row belongs to.
      entry.entity = shot;
      entry.generation = shotProfile.occupantGeneration != null ? shotProfile.occupantGeneration : null;
      entry.sampledPass = boltPass;
      entry.seenTick = tick;
      const row = entry.row;
      row.id = shot.id;
      row.ownerId = shotOwner(shot);
      row.team = shot.team != null ? shot.team : null;
      row.reassigned = false;
      row.ambiguous = hits > 1;
      row.fieldId = hits === 1 && match ? match.id : null;
      row.fieldOwnerId = hits === 1 && match ? match.ownerId : null;
      row.ax = _famAccel.ax;
      row.az = _famAccel.az;
      row.bent = Math.hypot(row.ax, row.az) > FIELD_FAMILY_READ.equilibriumAccel;
      row.x = shot.pos.x;
      row.z = shot.pos.z;
    }
    slice.boltCursor = cursor;
  }
  if (diag) diag.familyBoltsScanned = boltsScanned;
  // A new object under the same id or a pooled object with a new generation
  // invalidates a cached cue even when the cursor skipped it this pass.
  const entitiesMap = state && state.entities instanceof Map ? state.entities : null;
  // Validate every cue we show. Retire hidden rows in bulk once per expiry
  // window, without querying every off-slice occupant on every tick.
  const sweep = !Number.isFinite(slice.lastBoltSweep) || tick < slice.lastBoltSweep
    || tick - slice.lastBoltSweep > boltCycle;
  if (sweep) slice.lastBoltSweep = tick;
  let shotCount = 0;
  for (const [id, entry] of slice.boltRows) {
    if (shotCount >= FIELD_FAMILY_READ.maxProjectiles && !sweep) break;
    if (!entry.entity || entry.entity.alive === false || tick - entry.seenTick > boltCycle) {
      slice.boltRows.delete(id);
      continue;
    }
    if (shotCount >= FIELD_FAMILY_READ.maxProjectiles) continue;
    const occupant = entitiesMap?.get(id);
    // Fresh rows already read the generation through fieldBodyProfile.
    const generation = entry.sampledPass === boltPass ? entry.generation : entry.entity.occupantGeneration;
    if (entry.entity.id !== id || (occupant && occupant !== entry.entity)
      || (entry.generation != null && generation != null && generation !== entry.generation)) {
      slice.boltRows.delete(id);
      continue;
    }
    Object.assign(takeRow(out.bend.projectiles, shotCount, () => ({})), entry.row);
    shotCount++;
  }
  out.bend.projectiles.length = shotCount;
  out.bend.active = shotCount > 0;
  for (let i = 0; i < sampleCount; i++) {
    if (out.bend.samples[i].kind !== 'inactive') out.bend.active = true;
  }

  const prevMines = input && input.prevMines;
  // GP05: prevMines is normally a Map id -> occupant generation (the fields
  // instance's own history). A legacy Set caller is still honored for
  // has/add/delete; its entries carry no generation, so only the slice-entry
  // identity check below can reject a replacement for them.
  const prevIsMap = !!(prevMines && typeof prevMines.get === 'function'
    && typeof prevMines.set === 'function' && typeof prevMines.has === 'function'
    && typeof prevMines.delete === 'function');
  const prevHasMine = (id) => !!(prevMines && typeof prevMines.has === 'function' && prevMines.has(id));
  const prevAddMine = (id, generation) => {
    if (!prevMines) return;
    if (prevIsMap) prevMines.set(id, generation);
    else if (typeof prevMines.add === 'function') prevMines.add(id);
  };
  const prevDeleteMine = (id) => {
    if (prevMines && typeof prevMines.delete === 'function') prevMines.delete(id);
  };
  const mBucket = bucketSource(state, 'mines', 'mine');
  const mSource = mBucket.source;
  const mLen = mSource ? mSource.length : 0;
  const mineCycle = Math.max(1, Math.ceil(mLen / FAMILY_MINES_PER_TICK));
  let minesScanned = 0;
  if (mLen > 0) {
    if (slice.mineCursor >= mLen) slice.mineCursor = 0;
    let cursor = slice.mineCursor;
    let examined = 0;
    while (examined < mLen && minesScanned < mineBudget) {
      const mine = mSource[cursor];
      cursor = cursor + 1 >= mLen ? 0 : cursor + 1;
      examined++;
      if (!mine || mine.alive === false) continue;
      if (!mBucket.ready && mine.type !== 'mine') continue;
      minesScanned++;
      if (!mine.pos) {
        slice.mineRows.delete(mine.id);
        prevDeleteMine(mine.id);
        continue;
      }
      let inside = null;
      let insideDist = Infinity;
      const inBox = hasTools && mine.pos.x >= boxMinX && mine.pos.x <= boxMaxX
        && mine.pos.z >= boxMinZ && mine.pos.z <= boxMaxZ;
      if (inBox) {
        for (let f = 0; f < fields.length; f++) {
          const field = fields[f];
          if (!field || field.tag === 'external' || !(field.radius > 0)) continue;
          if (!fieldContainsPoint(field, mine.pos.x, mine.pos.z)) continue;
          const dist = Math.hypot(mine.pos.x - field.center.x, mine.pos.z - field.center.z);
          if (!inside || dist < insideDist) {
            inside = field;
            insideDist = dist;
          }
        }
      }
      // GP05: reject stale history BEFORE deriving was. A replacement
      // occupant — a new object under a recycled id, or the same pooled
      // object restamped with a new generation — must not inherit the
      // predecessor's inside history when it is visited before the sweep
      // below could retire the old entry. Same-occupant history survives
      // slice aging: prevMines carries the generation even after the
      // mineRows entry ages out, and a match here keeps it.
      let entry = slice.mineRows.get(mine.id);
      let was = prevHasMine(mine.id);
      if (was || entry) {
        const generation = occupantGenerationOf(mine);
        const storedGeneration = prevIsMap ? prevMines.get(mine.id) : undefined;
        const replaced = (!!entry && entry.entity !== mine)
          || (!!entry && entry.generation != null && generation != null && entry.generation !== generation)
          || (!!prevIsMap && storedGeneration != null && generation != null && storedGeneration !== generation);
        if (replaced) {
          if (entry) {
            slice.mineRows.delete(mine.id);
            entry = null;
          }
          prevDeleteMine(mine.id);
          was = false;
        }
      }
      if (!inside && !was) {
        slice.mineRows.delete(mine.id);
        prevDeleteMine(mine.id);
        continue;
      }
      const profile = fieldBodyProfile(mine, state, _famProfile);
      sampleFieldAcceleration(mine.pos, mine.vel || null, fields, now, profile, _famAccel);
      let exitX = 1;
      let exitZ = 0;
      let outward = false;
      let nearRim = false;
      const guide = inside;
      if (guide) {
        const dx = mine.pos.x - guide.center.x;
        const dz = mine.pos.z - guide.center.z;
        const len = Math.hypot(dx, dz);
        if (len > 1e-4) { exitX = dx / len; exitZ = dz / len; }
        outward = (_famAccel.ax * exitX + _famAccel.az * exitZ) > 0;
        nearRim = len >= guide.radius * (1 - FIELD_FAMILY_READ.mineRimFraction);
      }
      const leaving = !!(inside && outward && nearRim);
      const left = was && !inside;
      if (!entry) {
        entry = { entity: mine, seenTick: tick, generation: null, row: {} };
        slice.mineRows.set(mine.id, entry);
      }
      entry.entity = mine;
      entry.generation = profile.occupantGeneration != null ? profile.occupantGeneration : null;
      entry.seenTick = tick;
      const row = entry.row;
      row.id = mine.id;
      row.ownerId = shotOwner(mine);
      row.armed = !!(mine.data && mine.data.armed);
      row.triggered = !!(mine.data && mine.data.triggered);
      row.inside = !!inside;
      row.left = left;
      row.held = !!(inside && !leaving);
      row.breakout = leaving || left;
      row.fieldId = inside ? inside.id : null;
      row.x = mine.pos.x;
      row.z = mine.pos.z;
      row.exitX = exitX;
      row.exitZ = exitZ;
      row.ax = _famAccel.ax;
      row.az = _famAccel.az;
      // Only visited ids retire from prevMines; unvisited mines keep their
      // was history for a later left/breakout row, with its generation.
      if (inside) prevAddMine(mine.id, entry.generation);
      else prevDeleteMine(mine.id);
    }
    slice.mineCursor = cursor;
  }
  if (diag) diag.familyMinesScanned = minesScanned;
  let mineCount = 0;
  for (const [id, entry] of slice.mineRows) {
    if (!entry.entity || entry.entity.alive === false) {
      slice.mineRows.delete(id);
      prevDeleteMine(id);
      continue;
    }
    // GP05: expire known replacements before publishing — authoritative
    // identity first (complete entities map, occupant present), then the
    // pooled case (same object, restamped generation). The aging branch
    // below keeps prevMines, so a same-occupant survivor that was merely
    // unvisited keeps its legitimate was history.
    const occupant = entitiesMap ? entitiesMap.get(id) : null;
    if (entry.entity.id !== id || (occupant && occupant !== entry.entity)) {
      slice.mineRows.delete(id);
      prevDeleteMine(id);
      continue;
    }
    if (entry.generation != null) {
      const generation = occupantGenerationOf(entry.entity);
      if (generation != null && generation !== entry.generation) {
        slice.mineRows.delete(id);
        prevDeleteMine(id);
        continue;
      }
    }
    if (tick - entry.seenTick > mineCycle) {
      slice.mineRows.delete(id);
      continue;
    }
    if (mineCount < FIELD_FAMILY_READ.maxMines) {
      Object.assign(takeRow(out.breakout.mines, mineCount, () => ({})), entry.row);
      mineCount++;
    }
  }
  out.breakout.mines.length = mineCount;
  return out;
}
