// One cast and decision clock for squads, counterplay and pack pilots.
//
// WHAT EACH UNIT DOES
//   * Context steering (contextSteering.js): goals write interest over 16 directions, threats write
//     danger, the safest most-interesting direction wins. Interest: the attack goal (a ring slot
//     around the player's PREDICTED position, an intercept point on a run), the flight's flow
//     (alignment) and its centre (cohesion), a parking point inside a flight for the Zealot.
//     Danger: rocks and hulls along each direction (swept circles from a per-unit hazard cache),
//     flight-mates and other ships on a collision course (reciprocal: each side takes half the
//     avoidance, from relative velocity and time to closest approach), the player's hull outside
//     a committed run, and incoming thrown bodies for kinds that dodge.
//   * Time-to-collision braking near big bodies; lead pursuit and predictive aim at the player.
//   * A small role script per archetype (data in src/data/aiBehaviours.js): approach → tell →
//     strike → recover, publishing the same ai:telegraph / ai:doctrinePhase events and going
//     through the same applyAIFiringIntent → engagementAuthority gate as every other hull.
//
// WHAT IT SHARES
//   One uniform grid of all live ships is built per tick (counting-sort into flat Int32Arrays);
//   flights (data.ai.wingId) get one centroid/flow row per tick; thrown bodies are collected once
//   per tick and only if a dodging kind is present. Each unit re-picks its hazards on a staggered
//   3-tick cadence from the shared step grid, moving obstacles before fixed cover.
//
// LEVEL OF DETAIL
//   Near the player every unit thinks every tick. Farther units think every 2nd / 6th tick on an
//   id-hashed phase and re-submit their last motor command in between. Deterministic: stable id
//   order, tick counters, no randomness, no wall clock.
//
// Planning only: motion leaves as normalized thruster requests through the maneuver port.

import { finite, clamp, positive } from '../../core/math.js';
import { AI_CONTRACT_VERSION, ManeuverKind, wrapAngle, hashUnit, TraceLayer, assertAIPorts, stableId, resultFreezer } from '../contracts.js';
import { createCsrGrid } from '../../core/csrGrid.js';
import { queryStepObstacles, stepSpatialCellSize } from '../../core/spatialQuery.js';
import { SIM_DT } from '../../core/clock.js';
import { createPackPilot, planPackPilot } from '../enemyMind/runtime.js';
import { ENEMY_MIND_TUNING } from '../../data/enemyMindTuning.js';
import { enemyJobFor } from '../../data/enemyJobs.js';
import { clearsMachine, coverOnApproach, crossingRecipe, machineApproach } from './geometry.js';
import { ObserverGroups, cancelDoctrineRow, pressedOnPost, samplePilotFrames, SENSOR_PERIOD, stepDoctrineRow } from './worldView.js';
import { holdControlRequest, writeControlRequest, writeCoreMotor } from './motor.js';
import { resolvePilotHelm } from './helm.js';
import { resumeFighter } from './save.js';
import {
  CONTEXT_SLOTS, clearMap, writeInterest, addInterest, writeDanger, writeSweptCircleDanger,
  chooseDirection, favorOpenShoulder,
} from './steer.js';
import { announcePackWindup, announcePackPhase, announceSearch, announceWoundedFallback, packTellTicks } from './effects.js';
import { capitalBossOrder } from '../capitalBossOrders.js';
import { pdGlassPosition, pdScreenPosition, resolvePdCharge } from '../pdScreen.js';
import { corsairWingPass } from '../corsairWing.js';
import { HUNT_SPEED_MULT, packArchetypeFor, pairRadius, pairReach, swarmCommandRole, waitPairFor, PACK_FIRE_PHASE_BY_DOCTRINE, PACK_TELL_FLOOR_TICKS } from '../../data/aiBehaviours.js';
import { applyAIFiringIntent, clearAIFiringIntent } from '../../systems/aiFireIntent.js';
import { playerFixFor, AWARENESS_SEARCH_S } from '../playerAwareness.js';
import { cloakRuntimeFor } from '../../systems/cloak.js';
import { authorizeAIEngagement, isHostileForAI, ordinarySwarmFighter, pilotGrip, playerGripsFighter } from '../engagementAuthority.js';
import { adventurePilotEngaged } from '../adventureSenses.js';
import { SIM_TIER } from '../../world/activityClassification.js';
import { overrideDirectiveForWingOrder, authoritativeAssignmentTargetId, hasFleeOrder, normalizeRoe, RulesOfEngagement } from '../doctrine.js';
import { shovePanicLive } from '../shovePanic.js';
import { pilotPowerHolds } from '../../combat/haulState.js';
import { isTumbling } from '../../combat/tumbleStatus.js';
import { driveCounterplay, isCounterplayActor, isCounterplayOwned } from '../counterplay/live.js';
import { isDynamicPhysicsBodyEntity, shouldSyncPhysicsBodyEntity } from '../../core/physicsAuthority.js';
import { modelTruthPlanarRadius } from '../../data/modelTruth.js';
import { entityIndexLane } from '../../core/entityIndexRead.js';
import { LOOSE_TAG, queryTagMembers } from '../../core/entityQuery.js';

import { enemyMindDirectiveInput } from '../enemyMind/adapter.js';
import { EncounterDirector } from '../director.js';
import { ManeuverPlanner } from '../maneuver.js';
import { PerceptionMemory, aggregatePerceivedTelemetry } from '../perception.js';
import { BehaviorExecutor, ShipUtilitySelector } from '../shipDecision.js';
import { SquadCommander } from '../squad.js';
import { ExplainabilityTrace } from '../trace.js';
import { CombatDoctrineRuntime, normalizeCombatDoctrineId, DOCTRINE_TIMINGS } from '../combatDoctrine.js';
import { normalizeFactionBehaviorProfile } from '../factionBehavior.js';
import { shouldOwnerThink } from '../../core/activityScheduler.js';
import { TABLE_AI_AUTHORITY_WU } from '../../render/tabletopPolicy.js';
import { getSimStepProfiler, nowNs } from '../../core/simStepProfiler.js';

import { planSquadMember } from './groupOrders.js';
import { createFodderCohortDirector } from '../fodderCohort.js';

const NORMALIZED_ROSTER_FLAG = '__spacefaceNormalizedAIRoster';
const DOCTRINE_REFRESH_TICKS = 3;
const RACK_APPROACH = DOCTRINE_TIMINGS.ranged.cooldownTicks + PACK_TELL_FLOOR_TICKS;

// CW-AI item 7 — fodder packs at ~60 WU, light/medium fly loose at ~90, heavy keeps the authored
// 118. ManeuverPlanner resolves its config once at construction, so the tier reaches the
// separation step through a live numeric cell the planner reads on every plan. A caller-supplied
// numeric radius still wins (the cell is only installed when the config omitted one).
const DEFAULT_FRIENDLY_SEPARATION_RADIUS = 118;
const FODDER_FRIENDLY_SEPARATION_RADIUS = 60;
const LOOSE_FRIENDLY_SEPARATION_RADIUS = 90;

/** The authored friendly-separation clearance for one thrown-body tier. */
export function friendlySeparationRadiusForTier(tier) {
  if (tier === 'fodder') return FODDER_FRIENDLY_SEPARATION_RADIUS;
  if (tier === 'light' || tier === 'medium') return LOOSE_FRIENDLY_SEPARATION_RADIUS;
  return DEFAULT_FRIENDLY_SEPARATION_RADIUS;
}

export const PACK_PHASE = Object.freeze({ APPROACH: 0, WINDUP: 1, STRIKE: 2, RECOVER: 3 });

// Wounded fallback: a pack hull beaten below 30 % breaks off once, runs out the clock on a
// recovery leg, and only then rejoins the script — a wounded animal read, not a freeze.
export const WOUNDED_FALLBACK_HULL_FRAC = 0.30;
export const WOUNDED_FALLBACK_TICKS = 150;
const APPROACH_PHASE_NAME = 'ingress';
const RECOVER_PHASE_NAME = 'extend';

const NEIGHBOR_WU = 170;
// The query reaches past the lookahead far enough to catch a big station whose skin is already
// close.
const HAZARD_QUERY_WU = 420;
const HAZARD_SLOTS = 8;
const HAZARD_REFRESH_TICKS = 3;
const SURFACE_WATCH_WU = 220;
const SURFACE_TOUCH_SPEED = 14;
const SURFACE_DECEL = 70;
const SURFACE_MARGIN_WU = 10;
const FIRE_RECHECK_TICKS = 6;
const HAZARD_CLEARANCE = 22;
const HOLD_CLEARANCE = 6;
const LOOSE_RADIUS_WU = 20; // no bigger than this and it is something to throw, not a wall
const LOOSE_BRUSH_WU = 4; // a pack ship brushes past one this close, shoving it,
const LOOSE_TOUCH_SPEED = 28; // at a pace that does not crumple it
const LOOSE_LYING_SPEED = 45; // slower than this it is lying on the floor, not flying at anyone,
const LOOSE_SHOVE_MASS = 20; // and no heavier than this (a spilled crate, a wreck) a hull shoves through
// A small Swarm ship flying back to the pilot looks this far ahead, so it threads loose rocks
// instead of milling behind them.
const RETURN_LOOK_WU = 90;
// S11 last-few hunt: outside its own ring the hull stops orbiting and flies at the player.
// The request flags boost, so the physics ceiling is the hull's real boosted top speed; this
// multiplier is only the desired-velocity line the controller tracks.
const HUNT_APPROACH_PAD_WU = 80;
// A light Swarm hull well outside the picture opens its throttle, and is back at hunt speed before it is seen.
const SPRINT_FROM_WU = 320;
const SPRINT_PER_WU = 0.7;
const SPRINT_SPEED_MULT = 3.8;
// A Swarm ship outside its leash this long stops drifting and flies back in at hunt speed: three seconds
// for the big ones, one for the pack. A pack ship that has only just come through its door has never been
// inside, so it flies in at hunt speed from the start.
const FAR_RETURN_TICKS = 180;
const PACK_RETURN_TICKS = 60;
// A box obstacle's nearest surface point is steered round as a small disc of this radius.
const BOX_SURFACE_RADIUS = 4;
const TTC_BRAKE_S = 1.5;
const AVOID_HORIZON_S = 1.1;
const BODY_SPEED_MIN = 120;
const DODGE_LOOKAHEAD = 1.2;
const DODGE_CLEARANCE = 26;
const AUTH_RETRY_TICKS = 15;
const SHOT_SPEED_REF = 620;
const DODGE_WINDUP_TICKS = { light: 6, medium: 18 };
const DODGE_COOLDOWN_TICKS = { light: 240, medium: 120 };

const PLANT_BRAKE = 3;

/** Is this live hull one the core brain should own? Pure; the caller supplies the state. */
export function isCorePackCandidate(entity, state) {
  const d = entity?.data;
  const kind = d?.lootTableId || d?.enemyTypeId;
  if (!d?.ai || isCounterplayOwned(entity, state)) return false;
  if (d.runCohort === 'survival' && swarmCommandRole(d, kind)) {
    return entity.type === 'ship' && entity.alive !== false && entity.id !== state.playerId;
  }
  if (!eligibleRole(kind, d.ai, d.swarmFeel === true)) return false;
  if (d.runCohort === 'survival') return packAvailable(state, entity) && !playerGripsFighter(state, entity);
  const link = pilotGrip(state);
  return state.run?.kind === 'adventure' && packArchetypeFor(kind)?.adventure === true
    && pursuitLive(state, entity, d, d.ai, state.entities.get(state.playerId), pursuitOrder(d.ai, state.playerId, kind))
    && !(link?.targetId === entity.id && (link.targetGeneration == null || link.targetGeneration === entity.occupantGeneration));
}

// Only move a live, committed player pursuit onto the crossing motor. The
// encounter controller still owns a hail, a cargo interception, a return to
// post or an authored formation. Re-evaluate the order before every handoff.
function pursuitOrder(ai, playerId, kind) {
  const order = ai.activity;
  // A far-spawned hull spends its first ticks on the squad stack, where the tactical
  // identity stamp rewrites its stock doctrine to its pack row's doctrine (a Wasp's
  // interceptor_flyby becomes swarm_pack) before it ever sees the pilot. Accepting only
  // the stock flyby would lock such a hull out of the pack for good, so the archetype's
  // own doctrine counts alongside it. Rows that fly a doctrine (useDoctrine) are still
  // gated to their stock id by eligibleRole.
  if ((ai.combatDoctrineId !== 'interceptor_flyby'
    && ai.combatDoctrineId !== packArchetypeFor(kind)?.doctrineId) || order?.kind !== 'attack_run'
    || (order.targetId != null && order.targetId !== playerId)
    || normalizeRoe(ai.roe) !== RulesOfEngagement.WEAPONS_FREE) return null;
  return order.targetId === playerId && typeof order.reason === 'string'
    && order.reason.startsWith('ambush_snare:conflict') ? 'ambush' : 'pursuit';
}

// Only pursuit orders watch the live leash and hostility. The fire gate can
// advance senses without emitting ai:senseTransition, so read that bit too.
function pursuitLive(state, e, d, ai, player, pursuit) {
  if (!pursuit || !player?.alive || e.type !== 'ship' || e.alive === false || e === player || !e.pos
    || d.boss || d.nemesis || d.missionTag || d.storyTag || d.bountyTarget || d.aceId || d.aceMemory?.aceId
    || d.counterVerb || d.predationRole || d.ambientRaidId || d.onboardingRaidWing || ai.aceId) return false;
  if (ai.passive || ai.lawful || ai.cohortRecipe || ai.fodderRecipe || ai.choreographyRecipe
    || (ai.squadRecipe && !ai.autoSquadRecipe)) return false;
  if (ai.pirateDisengaged || ai.motiveSatisfied || ai.securityTargetId != null
    || (ai.retaliationTargetId != null && ai.retaliationTargetId !== player.id)) return false;
  const tier = e.activity?.simTier;
  if (tier && !e.activity.pinnedExact && tier !== SIM_TIER.S0_EXACT && tier !== SIM_TIER.S1_NEAR) return false;
  const order = ai.activity;
  if (order.anchor && order.leashRadius > 0) {
    const dx = e.pos.x - order.anchor.x, dz = e.pos.z - order.anchor.z;
    if (dx * dx + dz * dz > order.leashRadius * order.leashRadius) return false;
  }
  return (pursuit === 'ambush' || adventurePilotEngaged(state, e)) && isHostileForAI(state, e, player);
}

function packAvailable(state, e) {
  if (!ordinarySwarmFighter(state, e) || !e.data.ai || e.data.swarmChoirSinger === true
    || e.data.swarmBossWing != null) return false;
  // The tactical planner sees the named siege or escort target.
  const target = authoritativeAssignmentTargetId(e.data.ai.activity);
  return target == null || target === state.playerId;
}

export function autoSquadKeyFor(ai) {
  return ai.squadId || ai.wingId || ai.encounterId || null;
}

function eligibleRole(kind, ai, swarm) {
  if (enemyJobFor(kind)?.brain !== 'pack') return null;
  const role = packArchetypeFor(kind, swarm);
  // Scripted wings and an alternate doctrine keep their assigned planner.
  if (role?.useDoctrine && ((ai.combatDoctrineId && ai.combatDoctrineId !== role.doctrineId)
    || (ai.squadRecipe && !ai.autoSquadRecipe))) return null;
  return role;
}

// The ship lane supplies the order. The weak index follows a life when removals
// move its slot. Only a change of owner or formation changes the ordered views.
export class FighterCast {
  constructor() {
    this.squadShips = [];
    this.pack = [];
    this.formationShips = [];
    this.temporaryOrders = [];
    this.membership = 0;
    this.counterplay = [];
    this.visible = [];
    this.order = [];
    this.excluded = new Set();
    this.reset();
  }

  reset() {
    this.rows = new WeakMap();
    this.order.length = this.temporaryOrders.length = 0;
    this.excluded.clear();
    this.formationShips.length = 0;
    this.hasCohorts = false;
    this.squadShips.length = this.pack.length = this.counterplay.length = this.visible.length = 0;
    this.gripped = this.gripId = this.gripGeneration = null;
    this.crew = undefined;
    this.jobs = null;
    this.world = null;
    this.tick = -1;
  }

  invalidate(entity) {
    const row = this.rows.get(entity);
    if (row) row.dirty = true;
  }

  update(state, ships, allowPack, allowDoctrine, transfer, jobs) {
    if (this.world !== state) {
      if (this.world) this.reset();
      this.world = state;
    }
    this.tick = state.tick;
    const grip = pilotGrip(state);
    // Restore and direct attachment writes can change the link without an event.
    if (this.gripId !== grip?.targetId || this.gripGeneration !== grip?.targetGeneration) {
      if (this.gripId != null) this.invalidate(state.entities.get(this.gripId));
      if (grip) this.invalidate(state.entities.get(grip.targetId));
      this.gripId = grip?.targetId;
      this.gripGeneration = grip?.targetGeneration;
    }
    const pilot = allowPack && allowDoctrine && state.run?.kind === 'adventure'
      ? state.entities.get(state.playerId) : null;
    const rebind = this.playerId !== state.playerId || this.pilot !== pilot
      || this.allowPack !== allowPack || this.allowDoctrine !== allowDoctrine;
    this.playerId = state.playerId;
    this.pilot = pilot;
    this.allowPack = allowPack;
    this.allowDoctrine = allowDoctrine;
    this.jobs = jobs || null;
    // Dispatch/finish identify the only two jobs that may hold a rescue
    // lease. Their actual control claims can still be revoked silently.
    if (this.crew === undefined && jobs?.crewResponse) this.crew = jobs.crewResponse();
    const crew = this.crew;
    let changed = this.order.length !== ships.length;
    this.temporaryOrders.length = 0;
    for (let i = 0; i < ships.length; i++) {
      const e = ships[i], d = e.data, ai = d?.ai;
      let row = this.order[i];
      if (row?.entity !== e) {
        row = this.rows.get(e);
        changed = true;
      }
      if (!row || row.id !== e.id || row.generation !== e.occupantGeneration) {
        row = { entity: e, id: e.id, generation: e.occupantGeneration, slotIndex: -1, dirty: true };
        this.rows.set(e, row);
        changed = true;
      }
      this.order[i] = row;
      const kind = d?.lootTableId || d?.enemyTypeId;
      // Leases, a controller's score, and a pursuit's leash/hostility can
      // change silently. Only the pilots subject to those rules poll them.
      const leased = !!(d?.jobId && (
        ((crew === undefined || crew?.jobId === d.jobId || crew?.casualtyJobId === d.jobId)
          && jobs?.crewResponseOwnsFlight?.(e)) || jobs?.ceresTenderOwnsFlight?.(e)));
      const controlled = (d?.counterplayControllerId != null || ai?.counterplayDoctrineId != null)
        && isCounterplayOwned(e, state);
      if (rebind || row.dirty || row.ai !== ai || row.kind !== kind || row.doctrine !== ai?.combatDoctrineId
        || (row.adventure && (row.roe !== ai?.roe || !sameOrder(row, ai?.activity)))) {
        row.dirty = true;
        row.adventure = !!(pilot && ai && packArchetypeFor(kind)?.adventure);
        row.pursuit = row.adventure ? pursuitOrder(ai, pilot.id, kind) : null;
      }
      // A lit Dart keeps its helm through the fuse cue and the committed run even when the
      // pursuit reading lapses mid-run (cloak, sense drop): the lane was fixed on the last
      // visible lead, and handing the hull back to the squad stack would let the maneuver
      // planner re-solve an intercept against the live target. Grip, death, lease and the
      // tumble/redirect exits still take the helm first (bind owner order, _think exits).
      const committedDart = row.owner === 'pack' && row.arch?.attack === 'ram_fuse'
        && (row.phase === PACK_PHASE.WINDUP || row.phase === PACK_PHASE.STRIKE);
      const sector = (row.pursuit !== null && pursuitLive(state, e, d, ai, pilot, row.pursuit))
        || committedDart;
      const retained = !row.dirty && row.type === e.type
        && row.alive === e.alive && row.jobId === d?.jobId && row.leased === leased
        && row.controller === d?.counterplayControllerId && row.counter === ai?.counterplayDoctrineId
        && row.controlled === controlled && row.sector === sector
        && row.revision === ai?.rosterRevision && row.runCohort === d?.runCohort
        && (!row.swarm || sameSwarmOrder(row, d, ai))
        && (row.owner === 'pack' || sameSquadRole(row, ai));
      if (!retained && this.bind(row, kind, sector, controlled, leased, grip, transfer)) changed = true;
      // Restore temporary orders in ship order after admission. Direct writes
      // and loaded orders are visible even while the roster stays unchanged.
      if (ai && row.owner !== 'counterplay' && (ai.shovePanic || ai.shovePanicBase
          || ai.ventPress || Object.hasOwn(ai, 'ventPressBase'))) this.temporaryOrders.push(e);
    }
    if (!changed) return this.counterplay.length ? this.visible : ships;
    this.membership++;
    this.order.length = ships.length;
    this.excluded.clear();
    this.squadShips.length = this.pack.length = this.counterplay.length = this.visible.length = 0;
    this.formationShips.length = 0;
    this.gripped = null;
    this.hasCohorts = false;
    for (const row of this.order) {
      const e = row.entity;
      if (row.owner === 'counterplay') {
        this.excluded.add(e);
        this.counterplay.push(e);
        continue;
      }
      row.slotIndex = this.visible.length;
      this.visible.push(e);
      if (row.owner === 'grip') {
        this.excluded.add(e);
        this.gripped = e;
      } else if (row.owner === 'pack') {
        this.pack.push(row);
      } else if (row.owner === 'squad') {
        this.squadShips.push(e);
        if (row.cohort) this.hasCohorts = true;
        if (row.formation) this.formationShips.push(e);
      }
    }
    return this.counterplay.length ? this.visible : ships;
  }

  /** Row bound to this exact live occupant, or null. */
  rowFor(entity) {
    if (!entity) return null;
    const row = this.rows.get(entity);
    return row && row.entity === entity && row.id === entity.id
      && row.generation === entity.occupantGeneration ? row : null;
  }

  /**
   * Resolve who owns one hull's helm before a maneuver is computed or written.
   * Checks the current occupant, FighterCast ownership and live phase: player grip,
   * crew/tender lease, counterplay, authored capital score, tumbling and drive authority.
   */
  resolveHelm(entity, state, producer = 'squad') {
    return resolvePilotHelm(this, entity, state, producer);
  }

  bind(row, kind, sector, controlled, leased, grip, transfer) {
    const state = this.world;
    const e = row.entity, d = e.data, ai = d?.ai;
    const held = grip?.targetId === e.id && (sector
      ? grip.targetGeneration == null || grip.targetGeneration === e.occupantGeneration
      : playerGripsFighter(state, e, grip));
    const swarm = d?.runCohort === 'survival' && !!ai;
    const command = this.allowPack && this.allowDoctrine && swarm && e.type === 'ship'
      && e.alive !== false && e.id !== state.playerId ? swarmCommandRole(d, kind) : null;
    const eligible = !held && !controlled && this.allowPack && ai && (command || sector || packAvailable(state, e));
    const arch = eligible ? command || eligibleRole(kind, ai, d.swarmFeel === true) : null;
    const role = arch?.useDoctrine && !this.allowDoctrine ? null : arch;
    const cohort = !!(ai?.cohortRecipe || ai?.fodderRecipe);
    const passive = !!(ai?.passive && !ai.allowPassiveManeuver);
    const owner = e.alive === false ? 'dead' : held ? 'grip'
      : leased ? 'job' : controlled ? 'counterplay' : role ? 'pack'
      : !cohort && passive ? (d.jobId ? 'job' : 'traffic') : 'squad';
    const formation = owner === 'squad' && inFormation(ai, cohort);
    const changed = row.owner !== owner || row.formation !== formation || row.cohort !== cohort;
    const first = row.owner == null;
    // Revoke orders before changing the same row the motor reads. A hunt
    // redirect on a non-doctrine pack pilot keeps its fuse and steering.
    if (first || row.owner !== owner || row.ai !== ai || row.kind !== kind || row.arch !== role
      || row.jobId !== d?.jobId || row.controller !== d?.counterplayControllerId
      || row.counter !== ai?.counterplayDoctrineId
      || (row.doctrine !== ai?.combatDoctrineId && (owner !== 'pack' || role.useDoctrine))) {
      if (!first) transfer?.(e);
      else if (role?.useDoctrine) transfer?.(e, role);
      if (this.allowPack && !role && ai?.coreOwned) {
        delete ai.coreOwned;
        if (first) transfer?.(e);
        clearPackFire(e);
      }
      if (held || leased) clearPackFire(e);
      // A catch cancels the sortie. On release the motor joins the next
      // sensor group. Ordinary job handoffs retain the scheduled turn.
      if (held) row.releasedRole = null;
    }
    const order = ai?.activity;
    Object.assign(row, {
      dirty: false, ai, kind, type: e.type, alive: e.alive, owner, arch: role,
      jobId: d?.jobId, leased, controller: d?.counterplayControllerId, counter: ai?.counterplayDoctrineId,
      controlled, sector, roe: ai?.roe,
      doctrine: ai?.combatDoctrineId, revision: ai?.rosterRevision, cohort, passive, formation,
      runCohort: d?.runCohort, swarm, runRole: d?.runRole, boss: d?.boss, mission: d?.missionTag,
      nemesis: d?.nemesis, singer: d?.swarmChoirSinger, bossWing: d?.swarmBossWing,
      scripted: !!(ai?.squadRecipe && !ai.autoSquadRecipe),
      orderKind: order?.kind, orderTarget: order?.targetId, orderReason: order?.reason,
    });
    return changed;
  }
}

// Direct writes to these fields do not necessarily stamp a roster revision.
function sameSwarmOrder(row, d, ai) {
  return row.runRole === d.runRole && row.boss === d.boss && row.mission === d.missionTag
    && row.nemesis === d.nemesis && row.singer === d.swarmChoirSinger && row.bossWing === d.swarmBossWing
    && row.scripted === !!(ai.squadRecipe && !ai.autoSquadRecipe) && sameOrder(row, ai.activity);
}

function sameOrder(row, order) {
  return row.orderKind === order?.kind && row.orderTarget === order?.targetId && row.orderReason === order?.reason;
}

function inFormation(ai, cohort) {
  return !!ai && (cohort || !!ai.autoSquadRecipe || !!ai.squadRecipe
    || !!ai.choreographyRecipe || autoSquadKeyFor(ai) != null);
}

function sameSquadRole(row, ai) {
  const cohort = !!(ai?.cohortRecipe || ai?.fodderRecipe);
  return row.cohort === cohort && row.passive === !!(ai?.passive && !ai.allowPassiveManeuver)
    && (row.owner !== 'squad' || row.formation === inFormation(ai, cohort));
}

function clearPackFire(e) {
  const data = e.data;
  let intent = data && data.intent;
  if (!intent || (!intent.fire && intent.fireGroup == null)) return;
  if (Object.isFrozen(intent)) intent = data.intent = { ...intent };
  clearAIFiringIntent(intent, 'pack_cycle');
}

// The pilot keeps its clocks across a handoff, never its previous target,
// committed line or last motor command. A new life starts with a bare row.
function takeHelm(row, tick, seed) {
  const { id, entity, arch } = row;
  const returning = row.releasedRole === arch;
  const recovering = returning && !arch.useDoctrine && row.phase === PACK_PHASE.RECOVER;
  const hash = hashUnit(seed, id, 'pack');
  const period = 2 + Math.floor(hash * 2);
  Object.assign(row, {
    releasedRole: null,
    hash, period, decideOffset: Math.floor(hash * period), fireOffset: Math.floor(hash * FIRE_RECHECK_TICKS),
    side: hashUnit(seed, id, 'side') < 0.5 ? -1 : 1,
    phase: recovering ? PACK_PHASE.RECOVER : PACK_PHASE.APPROACH,
    phaseTick: recovering ? row.phaseTick : tick,
    cooldownUntil: returning ? row.cooldownUntil : tick + Math.floor(hashUnit(seed, id, 'first') * 90),
    woundedFallbackUntil: returning ? row.woundedFallbackUntil : -1,
    authRetryAt: returning ? row.authRetryAt : 0,
    cycle: returning ? row.cycle : 0,
    thinkSlot: returning ? row.thinkSlot : undefined, pendingThink: returning && row.pendingThink,
    target: null, targetGeneration: null, frame: null, wing: null, recipe: null,
    mind: returning ? row.mind : null, ward: null, peel: undefined, searching: false, screenPost: null,
    strikeX: 0, strikeZ: 0, closest: Infinity, farTick: returning || arch.useDoctrine ? -1 : Math.max(0, tick - PACK_RETURN_TICKS),
    pass: arch.combSpacing ? { slot: -1, axisX: 0, axisZ: 0, exitSide: 0 } : null,
    // motor
    lastRot: finite(entity.rot), lastRotTick: tick, lastTick: undefined,
    smoothedForward: 0, smoothedRight: 0, smoothedTorqueYaw: 0,
    dirX: Math.cos(finite(entity.rot)), dirZ: Math.sin(finite(entity.rot)),
    lastThinkTick: -1, decideNow: false,
    req: null,
    reqKind: ManeuverKind.INTERCEPT,
    // hazard cache: x, z, r per slot
    hz: row.hz ?? new Float32Array(HAZARD_SLOTS * 3), hzCount: 0, hzTick: -1000,
    hzBodies: row.hzBodies ?? new Array(HAZARD_SLOTS),
    // dodge
    dodgeUntil: 0, dodgeArmTick: -1, dodgeCooldownUntil: returning ? row.dodgeCooldownUntil : 0, dodgeX: 0, dodgeZ: 0,
    dodgeBodyId: null, dodgeGeneration: null, incoming: [],
    fireCheckedTick: -1,
    // the decision-shaped record the shared fire gate reads (mutated, never reallocated)
    fire: {
      entityId: id,
      directive: { objective: { kind: 'focus', targetId: null, targetObserved: true, reason: '' } },
      combatDoctrine: { doctrineId: '', phase: '', fireWindow: true, cycle: 0, phaseStartedTick: 0, targetId: null },
      action: { actionId: 'pack_strike' },
    },
  });
}

export class AICoreBrain {
  constructor({ seed = 1, ports, config = {}, shapeBehavior = null, combatDoctrine = null, cast, flights } = {}) {
    this.seed = (Number(seed) >>> 0) || 1;
    this.records = new Map();
    this.units = [];
    this.doctrineRows = [];
    this.sensorIds = [];
    this.namedIds = new Set();
    this.pilotReports = [];
    this.thinkSlot = 0;
    this.pilotSlot = 0;
    this.flightHeads = [];
    this.screens = new Map();
    this.brokenScreens = new WeakMap();
    this.flightCrossings = [];
    this.hazardSlot = 0;
    this.cap = 0;
    this._grow(64);
    this.shipGrid = createCsrGrid({ capacity: 64 });
    this.shipGridVersion = 0;
    this.neighborWindows = [];
    this.flightKeys = new Map();
    this.flightCount = 0;
    this.flightSum = new Float64Array(64 * 5); // centre x, z, flow direction x, z, n
    this.dodgers = [];
    this.hazardScratch = [];
    this.hazardGaps = new Float64Array(HAZARD_SLOTS);
    this.surfaceLimits = new Float64Array(HAZARD_SLOTS * 3);
    this.hazardDueRecs = [];
    this.pilotMotion = { x: 0, z: 0, vx: 0, vz: 0 };
    this.hazardGroups = new ObserverGroups();
    this.hazardShapes = [];
    this.hazardCenterScratch = { x: 0, z: 0 };
    this.interest = new Float32Array(CONTEXT_SLOTS);
    this.danger = new Float32Array(CONTEXT_SLOTS);
    this.choice = { x: 1, z: 0, danger: 0, interest: 0 };
    this.routePoint = { x: 0, z: 0 };
    this.holdPoint = { x: 0, z: 0 };
    this.linePoint = { x: 0, z: 0 };
    this.screenPoint = { x: 0, z: 0 };
    this.lastStats = { units: 0, thinks: 0, hazardQueries: 0, decides: 0, steers: 0 };

    this.cast = cast ?? new FighterCast();
    this.releasePilot = (entity, firstRole) => {
      if (!firstRole) this.release(entity, this.cast.world);
    };
    this.flights = flights;
    if (ports === undefined) return;
    this.ports = assertAIPorts(ports);
    // Authored owners may shape intent before the single physical planner computes motors.
    this.shapeBehavior = typeof shapeBehavior === 'function' ? shapeBehavior : (behavior) => behavior;
    this.enemyMind = this.ports.enemyMind || null;
    const traceConfig = config.trace === undefined ? { enabled: true, layers: ['behavior'], capacity: 512 } : (config.trace || {});
    this.trace = config.trace instanceof ExplainabilityTrace
      ? config.trace
      : new ExplainabilityTrace(traceConfig);
    this.freezeResults = config.freezeResults !== false;
    const activeTrace = this.trace && this.trace.enabled ? this.trace : null;
    this.memory = new PerceptionMemory({ ...(config.perception || {}), trace: traceForLayer(activeTrace, TraceLayer.PERCEPTION), freezeResults: this.freezeResults });
    this.director = new EncounterDirector({
      config: { ...(config.director || {}), freezeResults: this.freezeResults },
      trace: traceForLayer(activeTrace, TraceLayer.DIRECTOR),
      encounterPort: this.ports.encounter || null,
    });
    this.commander = new SquadCommander({ seed: this.seed, trace: traceForLayer(activeTrace, TraceLayer.SQUAD), config: { ...(config.squad || {}), freezeResults: this.freezeResults } });
    this.selector = new ShipUtilitySelector({ trace: traceForLayer(activeTrace, TraceLayer.UTILITY), config: { ...(config.utility || {}), freezeResults: this.freezeResults } });
    this.executor = new BehaviorExecutor({ actionPort: this.ports.actions, trace: traceForLayer(activeTrace, TraceLayer.BEHAVIOR), config: { ...(config.behavior || {}), freezeResults: this.freezeResults } });
    const maneuverConfig = { ...(config.maneuver || {}) };
    const configuredSeparation = Number(config.maneuver && config.maneuver.friendlySeparationRadius);
    this.friendlySeparationCell = Number.isFinite(configuredSeparation)
      ? null : { value: DEFAULT_FRIENDLY_SEPARATION_RADIUS, valueOf() { return this.value; } };
    if (this.friendlySeparationCell) maneuverConfig.friendlySeparationRadius = this.friendlySeparationCell;
    this.maneuver = new ManeuverPlanner({ seed: this.seed, trace: traceForLayer(activeTrace, TraceLayer.MANEUVER), config: maneuverConfig });
    this.combatDoctrine = combatDoctrine || new CombatDoctrineRuntime({ seed: this.seed, levelApproach: maneuverConfig.levelApproach });
    const runtimeConfig = config.runtime && typeof config.runtime === 'object' ? config.runtime : {};
    this.memberBatchSize = normalizeOptionalPositiveInt(runtimeConfig.memberBatchSize);
    this.memberBatchTargetTicks = normalizePositiveInt(runtimeConfig.memberBatchTargetTicks, 1);
    this.memberBatchSpreadTicks = normalizePositiveInt(runtimeConfig.memberBatchSpreadTicks, 1);
    this.memberBatchEnabled = !!this.memberBatchSize || this.memberBatchTargetTicks > 1;
    this.memberCursor = 0;
    this.refreshFromTick = 0;
    // The system calls update() every fixed tick and each hull's full think lands only on its
    // stagger slot — the refresh window is then a single tick, which is exactly the schedule the
    // stagger was written for.
    this.thinkPeriodTicks = normalizePositiveInt(runtimeConfig.decisionIntervalTicks, 1);
    // The per-hull refresh slot follows the think interval (id % 6 at the production 6-tick
    // interval: 10 Hz decisions, steering still every step), and the non-doctrine member batch
    // spreads over the same period. A brain pinned at or below the legacy 3-tick slot keeps it.
    this.refreshPeriodTicks = Math.max(DOCTRINE_REFRESH_TICKS, this.thinkPeriodTicks);
    if (this.memberBatchSpreadTicks > 1) {
      this.memberBatchSpreadTicks = Math.max(this.memberBatchSpreadTicks, this.refreshPeriodTicks);
    }
    // Stagger group updates while keeping their three-tick cadence.
    this.pacedPeriodTicks = Math.min(this.thinkPeriodTicks, DOCTRINE_REFRESH_TICKS);
    // At 60 Hz the three call-paced systems still update twice in a six-tick
    // decision window. Stagger the expensive work after the initial command.
    this.phaseOwners = this.thinkPeriodTicks >= 6;
    this.lastDirectorTick = -Infinity;
    this.lastDirectorResult = null;
    this.lastTelemetry = null;
    // The enemy mind is likewise a think system: it used to see one call per interval, so on the
    // phased schedule it updates on the same interval and its last plan map stands between calls.
    this.lastMindTick = -Infinity;
    this.lastMindPlans = null;
    // The squad commander is the third call-paced thinker: formationHeading slews by
    // formationTurnPerTick once per update(), so it holds the same think interval and each
    // squad's last record stands on the ticks in between.
    this.lastCommanderTick = -Infinity;
    this.lastSquadResults = new Map();
    // The member set that ran the full think pipeline on the most recent update — the system
    // layer reads it to keep think-tick side effects on the same per-hull cadence.
    this.lastDueMembers = new Set();
    // Hull-level urgent thinks: a hit (or an inbound projectile warning) asks the member's full
    // think to run on the next tick instead of waiting for its cohort slot. Consumed on use.
    this.requestedThinkIds = new Set();
    this.urgentScratch = new Set();
    this.mindDirectiveScratch = new Map();
    this.perceptionCache = new Map();
    this.lastDecisionByEntity = new Map();
    this.orderedMemberScratch = [];
    this.refreshMemberIdsScratch = [];
    this.sleepGate = {
      owner: { ai: { combatant: false } },
      options: { sleepPeriodTicks: 8, activePeriodTicks: 1, nearPeriodTicks: 1 },
    };
    this.liveSensorBatchOptions = { ephemeral: true };
    this.syncedRoster = null;
    this.syncedMembership = null;
    this.activeMemberScratch = new Set();
    this.resultSquadsScratch = [];
    this.resultDecisionsScratch = [];
    this.actionContextScratch = { tick: 0, perception: null, directive: null };
    this.liveSquadScratch = new Set();
    this.liveEntityScratch = new Set();
    this.entitySquad = new Map();
    this.lastTick = -1;
    this.lastResult = null;
    this.fodderCohorts = createFodderCohortDirector({ seed: this.seed });
    this.maneuver.squadFrames?.attachCohorts?.(this.fodderCohorts);
  }

  _applyFriendlySeparationTier(self) {
    if (!this.friendlySeparationCell) return;
    this.friendlySeparationCell.value = friendlySeparationRadiusForTier(self && self.bodyDodgeTier);
  }

  update(tick, authoredEncounter = {}, turn = null) {
    if (!Number.isInteger(tick) || tick < 0) throw new RangeError('AI tick must be a non-negative integer');
    if (tick <= this.lastTick) throw new RangeError(`AI tick must advance monotonically (last=${this.lastTick}, next=${tick})`);
    // The refresh window is every tick since the previous think (just this tick on the first
    // one), so a 20 Hz update still honours each hull's id bucket. A hull whose stagger slot fell
    // inside it is due now.
    this.refreshFromTick = this.lastTick >= 0 ? this.lastTick + 1 : tick;
    this.lastTick = tick;
    // A decision interval above one tick spreads the full think across the roster: an off-slot
    // member replays its last decision while the roster works through the interval.
    const profiler = getSimStepProfiler();
    const profiling = profiler.active;
    let phaseStart = profiling ? nowNs() : 0;

    if (turn) {
      const { state } = turn.ctx;
      if (turn.pilot) {
        this.admitFighters(state, turn.pilot, turn.ships, tick, this.cast);
        turn.pilot.restoredFighters = null;
      }
      turn.prepare(state, tick, this);
      const { squads, cohorts } = this.flights;
      const frames = this.maneuver.squadFrames;
      if (frames?.stepAll && (squads.groups.length || frames.activeSquadCount())) {
        frames.stepAll(tick, turn.dt, squads.groups, id => state.entities.get(id), e => isTumbling(state, e));
      }
      if (cohorts.groups.length || this.fodderCohorts.activeCohortCount()) {
        this.fodderCohorts.stepAll(tick, turn.dt, cohorts.groups, id => state.entities.get(id), state);
      }
    }
    const rosterSource = !this.freezeResults && typeof this.ports.roster.liveListSquads === 'function'
      ? this.ports.roster.liveListSquads(tick)
      : this.ports.roster.listSquads(tick);
    const roster = normalizeRoster(rosterSource, this.freezeResults);
    // The live roster owner returns the same array only after checking every
    // admitted hull. A new array, a forgotten actor or restored map requires
    // a new binding. Held orders otherwise keep the previous member order.
    const retained = roster === this.syncedRoster && this.entitySquad === this.syncedMembership;
    const orderedMembers = retained ? this.orderedMemberScratch : this._syncRoster(roster);

    // Consume interrupts as one batch. Requests arriving inside a sensor
    // callback belong to the next turn, even if they name the same pilot.
    const urgentThisTick = this.requestedThinkIds.size ? this.requestedThinkIds : null;
    if (urgentThisTick) {
      this.requestedThinkIds = this.urgentScratch;
      this.urgentScratch = urgentThisTick;
      this.requestedThinkIds.clear();
    }
    // One ordered cache serves the director, squad commander and held turns.
    // Re-key it on a membership change so reports retain the roster's order.
    const prior = this.perceptionCache;
    const perceptionsByEntity = retained ? prior : (this.perceptionCache = new Map());
    const activeMembers = this.memberBatchEnabled ? this._activeDecisionMembers(orderedMembers, tick) : null;
    // Combat members beyond FAR_DOCTRINE_WU of the player refresh perception/doctrine at half rate
    // (decisions are replayed from cache in between), staggered by id so the load stays flat.
    const player = this.memberBatchEnabled && typeof this.ports.world?.player === 'function'
      ? this.ports.world.player() : null;
    const farOrigin = this.memberBatchEnabled ? this._farOrigin(player) : null;
    if (profiling) {
      profiler.record('tacticalAI.brain.roster', nowNs() - phaseStart);
      phaseStart = nowNs();
    }
    // Classify once. Both the sensor and the action selector must see a hit
    // interrupt, including when a non-batched sensor supplies the observation.
    const refreshIds = this.refreshMemberIdsScratch;
    refreshIds.length = 0;
    const dueMembers = this.lastDueMembers;
    dueMembers.clear();
    for (const member of orderedMembers) {
      // Keep the map in roster order for telemetry. Subsequent ticks update
      // only the slots whose sensors actually took a new observation.
      if (!retained) perceptionsByEntity.set(member.id, prior.get(member.id));
      if (!this.memberBatchEnabled || !prior.has(member.id)
        || urgentThisTick?.has(member.id)
        || memberRefreshDue(this.sleepGate, member, tick, activeMembers, player, farOrigin, this.refreshFromTick, this.refreshPeriodTicks)) {
        refreshIds.push(member.id);
        dueMembers.add(member.id);
      }
    }
    const pilotTurn = turn && (turn.pilot || this.cast.counterplay.length);
    const liveFrames = pilotTurn ? this.observePilots(turn, tick, refreshIds)
      : refreshIds.length && !this.freezeResults && typeof this.ports.sensors.liveFramesFor === 'function'
      ? this.ports.sensors.liveFramesFor(refreshIds, tick, this.liveSensorBatchOptions) : null;
    if (profiling) {
      profiler.record('tacticalAI.brain.sensorBatch', nowNs() - phaseStart);
      phaseStart = nowNs();
    }
    if (pilotTurn && this.units.length) {
      this.planFighters(turn.ctx.state, turn.pilot, tick);
      if (profiling) {
        profiler.record('tacticalAI.brain.planFighters', nowNs() - phaseStart);
        phaseStart = nowNs();
      }
    }
    for (const id of refreshIds) {
      const frame = liveFrames && liveFrames.has(id)
        ? liveFrames.get(id)
        : !this.freezeResults && typeof this.ports.sensors.liveFrameFor === 'function'
          ? this.ports.sensors.liveFrameFor(id, tick)
          : this.ports.sensors.frameFor(id, tick);
      const perception = this.memory.observe(id, frame, tick);
      perceptionsByEntity.set(id, perception);
    }
    if (profiling) {
      profiler.record('tacticalAI.brain.observe', nowNs() - phaseStart);
      phaseStart = nowNs();
    }

    const freeze = resultFreezer(this.freezeResults);
    if (this.lastDirectorResult == null || this._ownerDue(tick, this.lastDirectorTick, 1)) {
      const reports = this.pilotReports;
      reports.length = 0;
      const reportFor = this.ports.sensors.pilotReport;
      if (turn && reportFor) {
        for (const row of this.units) {
          const report = reportFor(row);
          if (report) reports.push(report);
        }
        for (const actor of this.cast.counterplay) {
          if (!this.namedIds.has(actor.id)) continue;
          const row = this.cast.rows.get(actor);
          const report = reportFor(row, row.witness);
          if (report) reports.push(report);
        }
      }
      const screen = turn?.ctx.helpers.capitalScreen?.();
      const run = turn?.ctx.state.run;
      if (run?.kind === 'survival' && run.phase !== 'inactive') authoredEncounter = {
        ...authoredEncounter, waveOwned: true, screen,
        reinforcementPackageId: screen?.packageId,
        pendingReinforcements: (authoredEncounter.pendingReinforcements || 0) + (screen?.inbound ?? 0),
      };
      this.lastTelemetry = aggregatePerceivedTelemetry(perceptionsByEntity.values(), freeze, reports, screen);
      // A paced director still owes the score its dwell in fixed ticks. A
      // pause or sector jump never buys a catch-up or an instant escalation.
      const elapsed = screen && Number.isFinite(this.lastDirectorTick)
        ? Math.min(this.pacedPeriodTicks, tick - this.lastDirectorTick) : 1;
      this.lastDirectorResult = this.director.update(tick, this.lastTelemetry, authoredEncounter || {}, elapsed);
      this.lastDirectorTick = tick;
    }
    const telemetry = this.lastTelemetry;
    const director = this.lastDirectorResult;
    const squads = this.freezeResults ? [] : this.resultSquadsScratch;
    const decisions = this.freezeResults ? [] : this.resultDecisionsScratch;
    squads.length = 0;
    decisions.length = 0;

    // The commander paces in calls like the director and mind, so it advances on the think
    // interval only; on the ticks between, each squad's last record stands — the same
    // directives the legacy inter-think cadence replayed.
    const commanderDue = this._ownerDue(tick, this.lastCommanderTick, 2);
    if (commanderDue) this.lastCommanderTick = tick;
    // Freeze the command/perception boundary before any pilot acts. Enemy Mind exchanges only
    // delayed self-reports; it never receives the director, action port or authoritative world.
    const mindDue = this.enemyMind && this._ownerDue(tick, this.lastMindTick, 0);
    let mindPlans = this.lastMindPlans;
    if (mindDue) {
      const directivesByEntity = this.freezeResults ? new Map() : this.mindDirectiveScratch;
      directivesByEntity.clear();
      for (const squadDef of roster) {
        const result = this._squadResult(squadDef, tick, perceptionsByEntity, director, commanderDue);
        for (const member of squadDef.members) {
          const perception = perceptionsByEntity.get(member.id);
          const directive = result.directives.get(member.id);
          if (perception && directive) directivesByEntity.set(member.id, enemyMindDirectiveInput(
            overrideDirectiveForWingOrder(directive, perception, freeze), perception));
        }
      }
      mindPlans = this.lastMindPlans = this.enemyMind.update({ tick, roster, perceptionsByEntity, directivesByEntity });
      this.lastMindTick = tick;
    }
    if (profiling) {
      profiler.record('tacticalAI.brain.directorAndMind', nowNs() - phaseStart);
      phaseStart = nowNs();
    }

    for (const squadDef of roster) {
      const squadResult = mindDue ? this.lastSquadResults.get(squadDef.id)
        : this._squadResult(squadDef, tick, perceptionsByEntity, director, commanderDue);
      // Commander results are replaced on a new order. Publish their ordered member list
      // once per order instead of rebuilding the same array on every steering step.
      let orders = squadResult.orders;
      if (!orders) {
        orders = freeze({
          squadId: squadResult.squadId,
          tick: squadResult.tick,
          tactic: squadResult.tactic,
          focusTargetId: squadResult.focusTargetId,
          directives: freeze([...squadResult.directives.values()]),
        });
        if (!this.freezeResults) squadResult.orders = orders;
      }
      squads.push(orders);
      const liveState = turn && turn.ctx ? turn.ctx.state : null;
      for (const member of squadDef.members) {
        const entity = liveState?.entities && typeof liveState.entities.get === 'function'
          ? liveState.entities.get(member.id) : null;
        if (entity && liveState && this.cast) {
          const helm = this.cast.resolveHelm(entity, liveState, 'squad');
          // Tumbling is resolved by the planner's own held request; every other lost helm
          // stops the maneuver before the planner computes one.
          if (!helm.ok && helm.phase !== 'tumbling') continue;
        }
        const decision = planSquadMember(this, tick, member, squadResult,
          perceptionsByEntity.get(member.id), mindPlans, freeze);
        if (!decision) continue;
        if (this.memberBatchEnabled || decision.enemyMind) this.lastDecisionByEntity.set(member.id, decision);
        const order = turn ? turn.shapeOrder(decision, dueMembers.has(member.id)) : decision;
        this.ports.maneuver.request(order.maneuver);
        decisions.push(order);
      }
    }

    const resultSquads = this.freezeResults ? squads.slice() : squads;
    const resultDecisions = this.freezeResults ? sortRosterRows(decisions, true) : decisions;
    const result = freeze({
      version: AI_CONTRACT_VERSION,
      tick,
      director,
      telemetry,
      squads: freeze(resultSquads),
      decisions: freeze(resultDecisions),
    });
    this.lastResult = result;
    if (profiling) profiler.record('tacticalAI.brain.decisionsAndManeuvers', nowNs() - phaseStart);
    return result;
  }

  nextDecisionTick(id, earliest) {
    if (!this.memberBatchEnabled) return earliest;
    // A charged gun needs the actual doctrine bucket, including string ids.
    const member = { id };
    for (let t = earliest; t < earliest + this.refreshPeriodTicks; t++) {
      if (doctrineRefreshDue(member, t, null, t, this.refreshPeriodTicks)) return t;
    }
    return earliest;
  }

  inspect(query = {}) {
    if (typeof query !== 'object') return this.inspectFighter(query);
    const entityId = query.entityId;
    const squadId = query.squadId;
    const traceQuery = query.trace || {};
    return Object.freeze({
      version: AI_CONTRACT_VERSION,
      tick: this.lastTick,
      fighter: entityId == null ? null : this.inspectFighter(entityId),
      dependencyContract: Object.freeze({
        sensors: 'sensor frames only',
        actions: 'SG-03 ActionDef port only',
        maneuver: 'SG-02 physical request port only',
      }),
      director: this.director.inspect(),
      squads: squadId == null ? this.commander.inspect() : this.commander.inspect(squadId),
      perception: entityId == null ? this.memory.inspect() : this.memory.inspect(entityId),
      behavior: entityId == null ? this.executor.inspect() : this.executor.inspect(entityId),
      maneuver: entityId == null ? this.maneuver.inspect() : this.maneuver.inspect(entityId),
      combatDoctrine: this.combatDoctrine.inspect(entityId),
      enemyMind: this.enemyMind ? this.enemyMind.inspect(entityId ?? null) : null,
      trace: this.trace.query({
        ...traceQuery,
        entityId: entityId === undefined ? traceQuery.entityId : entityId,
        squadId: squadId === undefined ? traceQuery.squadId : squadId,
      }),
      lastResult: this.lastResult,
    });
  }

  /** Ask for the member's full think on the next turn regardless of its cohort slot —
   * the receipt a hit or an inbound projectile owes the victim (deterministic: the events that
   * request it are sim-ordered). No-op for members the roster does not carry. */
  requestThink(entityId) {
    if (entityId == null) return;
    this.requestedThinkIds.add(entityId);
  }

  forgetEntity(entityId, keepDoctrine = false) {
    this.memory.forgetEntity(entityId);
    this.requestedThinkIds.delete(entityId);
    this.executor.forget(entityId);
    this.maneuver.forget(entityId);
    if (!keepDoctrine) this.combatDoctrine.forget(entityId);
    if (this.enemyMind) this.enemyMind.forget(entityId);
    if (typeof this.ports.actions.forget === 'function') this.ports.actions.forget(entityId);
    this.perceptionCache.delete(entityId);
    this.lastDecisionByEntity.delete(entityId);
    this.lastMindPlans?.delete(entityId);
    const squadId = this.entitySquad.get(entityId);
    if (this.entitySquad.delete(entityId)) {
      this.syncedRoster = null;
      // A new occupant cannot inherit this squad's target. During a roster
      // rebuild an already replaced squad no longer has a held order.
      if (this.lastSquadResults.delete(squadId)) this.commander.unregisterSquad(squadId);
    }
  }

  _farOrigin(player) {
    if (player && player.pos && Number.isFinite(player.pos.x) && Number.isFinite(player.pos.z)) return player.pos;
    // Production has no world port, so the far rule reads the pilot's position through the
    // system's farOrigin port.
    if (this.ports && typeof this.ports.farOrigin === 'function') {
      const pos = this.ports.farOrigin();
      return pos && Number.isFinite(pos.x) && Number.isFinite(pos.z) ? pos : null;
    }
    return null;
  }

  _ownerDue(tick, last, phase) {
    const period = this.pacedPeriodTicks;
    if (!this.phaseOwners || phase === 0) return tick - last >= period;
    // Keep Enemy Mind on its original clock (the only owner that samples the
    // run's RNG). Offset the others from that clock even if the run starts at 1.
    if (last === -Infinity) return true;
    const anchor = this.lastMindTick === -Infinity ? 0 : this.lastMindTick;
    const slot = anchor + phase;
    return Math.floor((tick - slot) / period) > Math.floor((last - slot) / period);
  }

  _activeDecisionMembers(orderedMembers, tick) {
    const selected = this.activeMemberScratch;
    selected.clear();
    const count = orderedMembers.length;
    if (count === 0) {
      this.memberCursor = 0;
      return selected;
    }
    const configured = this.memberBatchSize || Math.ceil(count / this.memberBatchTargetTicks);
    const batchSize = Math.max(1, Math.min(count, configured));
    if (this.memberBatchSpreadTicks > 1 && this.memberBatchSize) {
      // Walk every tick since the last think (at most one full spread window), so a brain that
      // thinks every third tick still selects one member per elapsed phase and advances the
      // cursor once per window, exactly as the per-tick schedule would have.
      const spread = this.memberBatchSpreadTicks;
      const from = this.refreshFromTick < tick ? Math.max(this.refreshFromTick, tick - spread + 1) : tick;
      for (let t = from; t <= tick; t++) {
        const phase = t % spread;
        // Invert floor(k * spread / batchSize) to visit only this phase.
        const first = Math.ceil(phase * batchSize / spread);
        const end = Math.ceil((phase + 1) * batchSize / spread);
        for (let k = first; k < end; k++) selected.add(orderedMembers[(this.memberCursor + k) % count].id);
        if (phase === spread - 1) {
          this.memberCursor = (this.memberCursor + batchSize) % count;
        }
      }
      return selected;
    }
    if (batchSize >= count) {
      this.memberCursor = 0;
      for (const member of orderedMembers) selected.add(member.id);
      return selected;
    }
    for (let offset = 0; offset < batchSize; offset++) {
      selected.add(orderedMembers[(this.memberCursor + offset) % count].id);
    }
    this.memberCursor = (this.memberCursor + batchSize) % count;
    return selected;
  }

  _actionContext(tick, perception, directive) {
    if (this.freezeResults) return Object.freeze({ tick, perception, directive });
    const context = this.actionContextScratch;
    context.tick = tick;
    context.perception = perception;
    context.directive = directive;
    return context;
  }

  // Think-interval squad record. On a due tick every squad re-runs the commander; between those
  // ticks the cached record stands. A squad with no record (registered mid-interval) still gets
  // its first update now — without touching the shared cadence mark.
  _squadResult(squadDef, tick, perceptionsByEntity, director, due) {
    let result = due ? null : this.lastSquadResults.get(squadDef.id) || null;
    if (!result) {
      result = this.commander.update(squadDef.id, tick, perceptionsByEntity, director);
      this.lastSquadResults.set(squadDef.id, result);
    }
    return result;
  }

  _syncRoster(roster) {
    const liveSquads = this.liveSquadScratch;
    const liveEntities = this.liveEntityScratch;
    const ordered = this.orderedMemberScratch;
    ordered.length = 0;
    liveSquads.clear();
    liveEntities.clear();

    const normalized = roster[NORMALIZED_ROSTER_FLAG] === true;
    for (const squad of roster) {
      liveSquads.add(squad.id);
      if (!this.commander.matchesRoster(squad)) {
        this.commander.unregisterSquad(squad.id);
        this.lastSquadResults.delete(squad.id);
        this.commander.registerSquad(squad, false);
      }
      for (const member of squad.members) {
        if (liveEntities.has(member.id)) throw new Error(`AI entity ${member.id} appears in more than one squad`);
        liveEntities.add(member.id);
        if (this.entitySquad.get(member.id) !== squad.id) this.entitySquad.set(member.id, squad.id);
        ordered.push(member);
      }
    }
    for (const squadId of this.commander.squads.keys()) {
      if (liveSquads.has(squadId)) continue;
      this.commander.unregisterSquad(squadId);
      this.lastSquadResults.delete(squadId);
    }
    for (const entityId of this.entitySquad.keys()) {
      if (!liveEntities.has(entityId)) this.forgetEntity(entityId);
    }
    this.syncedRoster = normalized ? roster : null;
    this.syncedMembership = this.entitySquad;
    return normalized ? ordered : sortRosterRows(ordered);
  }

  _grow(n) {
    const cap = Math.max(n, this.cap * 2);
    const keep = (Old, T) => { const a = new T(cap); if (Old) a.set(Old.subarray(0, this.cap)); return a; };
    this.px = keep(this.px, Float32Array); this.pz = keep(this.pz, Float32Array);
    this.vx = keep(this.vx, Float32Array); this.vz = keep(this.vz, Float32Array);
    this.rad = keep(this.rad, Float32Array);
    this.mate = keep(this.mate, Uint8Array);
    this.neighborScratch = keep(this.neighborScratch, Int32Array);
    this.cap = cap;
  }

  reset() {
    this.records.clear();
    this.screens.clear();
    this.brokenScreens = new WeakMap();
    this.units.length = this.dodgers.length = 0;
    this.cast.reset();
    this.shipGrid.build(this.px, this.pz, 0);
    this.shipGridVersion++;
    this.doctrineRows.length = this.sensorIds.length = this.thinkSlot = 0;
    this.flightHeads.length = this.pilotSlot = 0;
    this.hazardSlot = 0;
    this.hazardScratch.length = 0;
    this.flightKeys.clear();
  }

  /** Revoke the old helm before a role or life changes. */
  release(entity, state) {
    const rec = this.records.get(entity.id);
    if (rec) this._release(entity.id, rec, state);
  }

  releaseAll(state) {
    for (const [id, rec] of this.records) this._release(id, rec, state);
    this.units.length = this.dodgers.length = 0;
    this.flightHeads.length = 0;
  }

  has(entityId) { return this.records.has(entityId); }
  get squadShips() { return this.cast.squadShips; }

  inspectFighter(entityId) {
    const r = this.records.get(entityId);
    return r ? { phase: r.phase, cycle: r.cycle, doctrineId: r.fire.combatDoctrine?.doctrineId || r.arch.doctrineId } : null;
  }

  /**
   * One pass for the whole pack. `ships` is the tick's shipLike view; `ctx` carries the bus and
   * the maneuver port. Returns the number of units driven.
   */
  step(state, ctx, ships, tick, cast = null) {
    if (!cast) {
      cast = this.cast;
      ships = cast.update(state, ships, true, !!(ctx.sensors?.liveFramesFor && ctx.doctrines && ctx.publishDoctrine),
        this.releasePilot);
    }
    this.admitFighters(state, ctx, ships, tick, cast);
    samplePilotFrames(this, ctx.sensors, tick);
    return this.planFighters(state, ctx, tick);
  }

  admitFighters(state, ctx, ships, tick, cast) {
    const player = state.entities && state.entities.get(state.playerId);
    const playerLive = !!(player && player.alive !== false && player.pos);
    // FighterCast reissues the ordered view only on a membership or
    // ownership change. Keep its stable id order for decisions until then.
    if (this.cast !== cast || cast.membership == null || this.boundMembership !== cast.membership
        || this.records.size !== cast.pack.length || this.units.length !== cast.pack.length) {
      this.cast = cast;
      this._bindFighters(state, ctx, tick, cast);
      this.boundMembership = cast.membership;
    }
    const units = this.units;
    this.doctrineRows.length = 0;
    this.flightHeads.length = 0;
    if (units.length) this._snapshot(ships, cast.pack, playerLive ? player : null, state, tick);
    if (this.screens.size) this._updateScreens(ctx, playerLive ? player : null, tick, cast.gripped);
    if (!units.length) {
      this.dodgers.length = 0;
      this.lastStats.units = this.lastStats.thinks = this.lastStats.hazardQueries = this.lastStats.sensorRows = 0;
      this.lastStats.decides = this.lastStats.steers = 0;
      return 0;
    }
    this.ctx = ctx;
    if (this.maxDodgeRadius >= 0) this._projectBodies(state);
  }

  _bindFighters(state, ctx, tick, cast) {
    const units = this.units;
    units.length = 0;
    let sorted = true;
    for (const row of cast.pack) {
      const e = row.entity, arch = row.arch;
      let rec = this.records.get(e.id);
      if (rec !== row) {
        if (rec?.arch.useDoctrine) {
          if (rec.entity === e && rec.generation === e.occupantGeneration) cancelDoctrineRow(rec, ctx, state, tick);
          else ctx.doctrines.forget(e.id);
        }
        rec = row;
        takeHelm(rec, tick, this.seed);
        if (arch.attack !== 'ram_fuse' && !rec.mind) {
          rec.mind = createPackPilot(this.seed, e.id, arch, tick, this.pilotSlot++);
        }
        if (arch.useDoctrine) {
          if (rec.thinkSlot == null) {
            rec.thinkSlot = this.thinkSlot;
            this.thinkSlot = (this.thinkSlot + 1) % SENSOR_PERIOD;
          }
          rec.fire.combatDoctrine = null;
        }
        if (ctx.restoredFighters) resumeFighter(rec, ctx.restoredFighters.get(e.id), state, ctx.doctrines);
        rec.nextHazard = tick + 1 + this.hazardSlot;
        this.hazardSlot = (this.hazardSlot + 1) % HAZARD_REFRESH_TICKS;
        this.records.set(e.id, rec);
        this._adopt(e, arch);
        row.doctrine = e.data.ai.combatDoctrineId;
      }
      rec.seen = tick;
      if (units.length && units[units.length - 1].id > rec.id) sorted = false;
      units.push(rec);
    }
    if (this.records.size !== units.length) {
      for (const [id, rec] of this.records) if (rec.seen !== tick) this._release(id, rec, state);
    }
    if (!sorted) units.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }

  observePilots(turn, tick, squadIds) {
    const { ctx } = turn;
    const { cast } = this;
    const { state } = ctx;
    const named = this.namedIds;
    named.clear();
    for (const actor of cast.counterplay) {
      cast.rows.get(actor).witness = null;
      if (isCounterplayActor(actor, state) && (!actor.data.homeSectorId
        || actor.data.homeSectorId === state.world?.currentSectorId)) named.add(actor.id);
    }
    for (const ship of cast.squadShips) {
      if (ship.data?.nemesis && !this.lastDueMembers.has(ship.id)) named.add(ship.id);
    }
    const frames = this.turnFrames = samplePilotFrames(this, this.ports.sensors, tick, squadIds, named);
    if (cast.counterplay.length) driveCounterplay({ ctx, entities: cast.counterplay,
      sensorPort: this.ports.sensors, maneuverPort: this.ports.maneuver, frames, rows: cast.rows });
    return frames;
  }

  // Only the numbers are shared: a cloaked pilot still has a separate
  // remembered fix per observer. Catch-up steering takes a new reading.
  _samplePilot(player) {
    const motion = this.pilotMotion;
    motion.x = player.pos.x;
    motion.z = player.pos.z;
    motion.vx = player.vel ? player.vel.x : 0;
    motion.vz = player.vel ? player.vel.z : 0;
  }

  planFighters(state, ctx, tick) {
    const units = this.units;
    const player = state.entities?.get(state.playerId);
    const playerLive = !!(player && player.alive !== false && player.pos);
    this.trackObservers = !!state.aiAwareness || cloakRuntimeFor(state, player)?.active === true;
    if (playerLive) this._samplePilot(player);
    let thinks = 0;
    let hazardQueries = 0;
    this.planBudget = ENEMY_MIND_TUNING.maxThinksPerUpdate;
    // Decide and hazard due-ness first, in stable unit order. Pilots due this
    // tick share one broad obstacle query per occupied cell group (SIM-32);
    // each pilot still picks its own hazard slots from the shared candidates.
    const due = this.hazardDueRecs;
    due.length = 0;
    for (let i = 0; i < units.length; i++) {
      const rec = units[i];
      const e = rec.entity;
      // Decide every second or third tick, staggered by this pilot's hash; steering below
      // runs every step regardless. A hit, a lit fuse, an expiring tell, a lost target or a
      // threat on the Rope decides at once (decideUrgentNow), so warnings and shot timing
      // keep their exact tick while the standing cadence costs a third of the old near rate.
      let decide = rec.arch.useDoctrine ? !!rec.frame
        : ((tick + rec.decideOffset) % rec.period) === 0 || rec.req == null || rec.decideHull === undefined;
      const hull = e.hull;
      const urgentHit = Number.isFinite(hull) && Number.isFinite(rec.decideHull) && hull < rec.decideHull;
      if (!decide && (urgentHit || decideUrgentNow(rec, state, ctx, tick))) decide = true;
      rec.planNow = urgentHit;
      rec.decideNow = decide;
      if (decide) {
        thinks++;
        rec.decideHull = Number.isFinite(hull) ? hull : (rec.decideHull ?? 0);
      }
      // Every motor steers each tick. Waiting for the unrelated attack clock
      // here would delay a slot and bunch later refreshes onto the same tick.
      if (rec.hzTick < 0 || tick >= rec.nextHazard) {
        if (rec.hzTick >= 0) rec.nextHazard = tick + HAZARD_REFRESH_TICKS;
        due.push(rec);
      }
    }
    if (due.length) {
      this._refreshHazardsBatch(state, due, tick);
      hazardQueries += due.length;
      due.length = 0;
    }
    for (let i = 0; i < units.length; i++) {
      const rec = units[i];
      this._think(state, ctx, rec, tick, playerLive ? player : null, rec.decideNow);
      if (rec.arch.useDoctrine) rec.frame = null;
    }
    this.lastStats.units = units.length;
    this.lastStats.thinks = thinks;
    this.lastStats.decides = thinks;
    this.lastStats.steers = units.length;
    this.lastStats.hazardQueries = hazardQueries;
    return units.length;
  }

  _adopt(e, arch) {
    const ai = e.data.ai;
    ai.coreOwned = true;
    // A role cluster may have been stamped as a passive cohort member before adoption; the pack
    // brain flies AND fights, so it takes the hull back from that unarmed path.
    if (ai.passive === true && ai.allowPassiveManeuver === false) {
      ai.passive = false;
      delete ai.allowPassiveManeuver;
    }
    delete ai.squadRecipe; delete ai.autoSquadRecipe; delete ai.squadFrameId;
    if (ai.autoSquadSocket === true) { delete ai.squadSocket; delete ai.autoSquadSocket; }
    if (arch.doctrineId && ai.combatDoctrineId !== 'pack_pursuit') ai.combatDoctrineId = arch.doctrineId;
  }

  _release(id, rec, state) {
    this.records.delete(id);
    if (rec.arch.useDoctrine) {
      if (state && state.entities.get(id) === rec.entity && rec.entity.alive !== false
        && rec.generation === rec.entity.occupantGeneration) cancelDoctrineRow(rec, this.ctx, state, state.tick);
      else this.ctx?.doctrines?.forget(id);
    }
    const ai = rec.entity && rec.entity.data && rec.entity.data.ai;
    rec.releasedRole = rec.arch;
    // A completed shot still owes its recovery, even if the grip interrupted
    // the pass before the ordinary transition to RECOVER.
    if (!rec.arch.useDoctrine && rec.phase === PACK_PHASE.STRIKE) {
      rec.phase = PACK_PHASE.RECOVER;
      rec.phaseTick = state.tick;
    }
    if (rec.mind) {
      rec.mind.order = rec.mind.plan = null;
      rec.mind.obs.friends.length = 0;
      rec.mind.report.readyAt = rec.mind.prior.readyAt = Infinity;
    }
    rec.target = rec.nextPeer = rec.frame = rec.req = null;
    rec.targetGeneration = null;
    rec.hzBodies.fill(null);
    rec.incoming.length = 0;
    if (ai && rec.entity.alive !== false && rec.entity.occupantGeneration === rec.generation) {
      delete ai.coreOwned;
      clearPackFire(rec.entity);
    }
  }

  _snapshot(ships, units, player, state, tick) {
    const n = ships.length;
    if (n > this.cap) this._grow(n);
    let rebuild = this.shipGrid.count !== n;
    const keys = this.flightKeys;
    keys.clear();
    let count = 0, row = 0;
    this.dodgers.length = n;
    this.maxDodgeRadius = -1;
    this.playerRow = -1;
    // Accumulate flight sums alongside the grid before sorting decisions by id.
    for (let i = 0; i < n; i++) {
      const e = ships[i];
      const pos = e && e.alive !== false && e.pos;
      const vel = pos && e.vel;
      const x = pos ? pos.x : 1e9, z = pos ? pos.z : 1e9;
      this.px[i] = x; this.pz[i] = z;
      // CSR orders numeric rows, not identities. A same-cell swap or a new
      // occupant keeps that exact order. Test the rounded columns it sorts.
      if (!rebuild && !this.shipGrid.containsRow(i, this.px[i], this.pz[i])) rebuild = true;
      this.vx[i] = vel ? vel.x : 0; this.vz[i] = vel ? vel.z : 0;
      const radius = finite(e?.radius, 12);
      this.rad[i] = pos ? radius : 0;
      this.mate[i] = e?.data?.ai?.coreOwned === true ? 1 : 0;
      if (e === player) this.playerRow = i;
      this.dodgers[i] = null;
      if (row === units.length || units[row].slotIndex !== i) continue;
      const rec = units[row++];
      rec.seen = tick;
      const arch = rec.arch;
      // Sensor slots follow ship order, including score changes between decisions.
      if (arch.useDoctrine && !(arch.capital && capitalBossOrder(state, e.id)?.scoreOwnsAttacks)) {
        this.doctrineRows.push(rec);
      }
      if (arch.dodgeTier !== 'fodder' && arch.dodgeTier !== 'heavy' && arch.danger.body > 0) {
        this.dodgers[i] = rec;
        rec.incoming.length = 0;
        // Include the actual coordinate rounding error of the Float32 grid.
        const pad = Math.max(Math.abs(this.px[i] - x), Math.abs(this.pz[i] - z));
        this.maxDodgeRadius = Math.max(this.maxDodgeRadius, radius + pad);
      }
      const ai = e.data.ai;
      const raider = rec.arch.attack === 'flyby';
      const wing = raider ? autoSquadKeyFor(ai) : ai.wingId || ai.squadId || null;
      if (raider && rec.wing !== wing) rec.recipe = wing == null ? null : crossingRecipe(this.seed, wing);
      if (rec.mind && rec.wing !== wing) {
        rec.mind.order = rec.mind.plan = null;
        rec.mind.obs.friends.length = 0;
      }
      if (rec.pass && rec.wing !== wing && rec.wing != null) rec.pass.slot = -1;
      rec.wing = wing;
      rec.nextPeer = null;
      if (wing == null) { rec.flight = -1; continue; }
      let f = keys.get(wing);
      if (f === undefined) {
        f = count++;
        keys.set(wing, f);
        if (f * 5 + 5 > this.flightSum.length) {
          const next = new Float64Array(this.flightSum.length * 2);
          next.set(this.flightSum);
          this.flightSum = next;
        }
        this.flightSum.fill(0, f * 5, f * 5 + 5);
        const crossings = this.flightCrossings[f];
        if (crossings) crossings.size = crossings.limit = crossings.busy = crossings.seats = crossings.wasps = 0;
      }
      rec.flight = f;
      if (rec.pass) {
        const lanes = this.flightCrossings[f] ||= { size: 0, limit: 0, busy: 0, seats: 0, wasps: 0 };
        lanes.wasps++;
        if (rec.pass.slot >= 0) lanes.seats |= 1 << rec.pass.slot;
      }
      if (raider) {
        // Reserve a slot from flare through release. Count existing passes
        // in the same snapshot as flight spacing, before anyone can claim a
        // new one. A dead, reassigned or gripped pilot vanishes from both.
        const lanes = this.flightCrossings[f] ||= { size: 0, limit: 0, busy: 0, seats: 0, wasps: 0 };
        if (lanes.size++ % rec.recipe.memberCount < rec.recipe.tokens.close_attack) lanes.limit++;
        if (rec.phase === PACK_PHASE.WINDUP || rec.phase === PACK_PHASE.STRIKE) lanes.busy++;
      }
      if (rec.mind) {
        rec.nextPeer = this.flightHeads[f];
        this.flightHeads[f] = rec;
      }
      const s = this.flightSum;
      s[f * 5] += this.px[i]; s[f * 5 + 1] += this.pz[i];
      s[f * 5 + 2] += this.vx[i]; s[f * 5 + 3] += this.vz[i]; s[f * 5 + 4] += 1;
    }
    if (rebuild) {
      this.shipGrid.build(this.px, this.pz, n);
      this.shipGridVersion++;
    }
    this.flightCount = count;
    const s = this.flightSum;
    for (let f = 0; f < count; f++) {
      const k = s[f * 5 + 4] || 1;
      const i = f * 5;
      s[i] /= k; s[i + 1] /= k;
      // Every pilot in the wing uses the same direction, also on catch-up steps.
      const vx = s[i + 2] / k, vz = s[i + 3] / k;
      const speed = Math.sqrt(vx * vx + vz * vz);
      s[i + 2] = speed > 15 ? vx / speed : 0;
      s[i + 3] = speed > 15 ? vz / speed : 0;
    }
  }

  // Query the ship grid once per fast body. Scatter its swept lane only to
  // pilots it can reach, in physics order so simultaneous threats keep priority.
  _projectBodies(state) {
    const scratch = this.neighborScratch;
    if (!entityIndexLane(state, 'physicsBodies')) return;
    for (const b of queryTagMembers(state, LOOSE_TAG)) {
      const type = b?.type;
      // Ordinary rounds are never dodgeable loads. Avoid reading their
      // packed velocity through the entity facade on every combat tick.
      if (!b || type === 'projectile' || type === 'pickup' || type === 'fieldEmitter') continue;
      const v = b.vel;
      if (!v) continue;
      const vx = v.x, vz = v.z;
      if (vx * vx + vz * vz < BODY_SPEED_MIN * BODY_SPEED_MIN
          || b.alive === false || b.collides === false || !b.pos
          || (type === 'ship' && !isTumbling(state, b)) || !shouldSyncPhysicsBodyEntity(b)) continue;
      const x = b.pos.x, z = b.pos.z;
      const dx = vx * DODGE_LOOKAHEAD, dz = vz * DODGE_LOOKAHEAD;
      const reach = this.maxDodgeRadius + finite(b.radius, 12) + DODGE_CLEARANCE;
      const n = this.shipGrid.queryBounds(
        x + Math.min(0, dx) - reach, z + Math.min(0, dz) - reach,
        x + Math.max(0, dx) + reach, z + Math.max(0, dz) + reach, scratch);
      for (let i = 0; i < n; i++) this.dodgers[scratch[i]]?.incoming.push(b);
    }
  }

  // One obstacle query per nearby group. A new tick always uses live poses.
  _refreshHazardsBatch(state, recs, tick) {
    const bins = this.hazardGroups;
    const center = this.hazardCenterScratch;
    const pilot = state.entities?.get(state.playerId)?.pos;
    try {
      if (recs.length === 1) {
        const rec = recs[0];
        rec.hzTick = tick;
        rec.hzCount = 0;
        if (!rec.entity?.pos) return 0;
        const solids = queryStepObstacles(state, rec.entity.pos, HAZARD_QUERY_WU, this.hazardScratch);
        this._selectHazards(rec, solids, false, pilot);
        return 1;
      }
      const cell = stepSpatialCellSize(state);
      for (const rec of recs) {
        rec.hzTick = tick;
        rec.hzCount = 0;
        const pos = rec.entity?.pos;
        if (pos) bins.add(rec, pos.x, pos.z, cell);
      }
      const groups = bins.merge(HAZARD_QUERY_WU);
      for (const group of groups) {
        center.x = (group.minX + group.maxX) * 0.5;
        center.z = (group.minZ + group.maxZ) * 0.5;
        const half = Math.max(group.maxX - group.minX, group.maxZ - group.minZ) * 0.5;
        const solids = queryStepObstacles(state, center, HAZARD_QUERY_WU + half, this.hazardScratch);
        const shared = group.members.length > 1;
        if (shared) this._projectHazards(solids, pilot);
        for (const rec of group.members) this._selectHazards(rec, solids, shared, pilot);
      }
      return groups.length;
    } finally {
      bins.release();
      this.hazardScratch.length = 0;
    }
  }

  // Compact the query in place, preserving moving-before-cover and body ID.
  // Classify the geometry once per group. Only numbers survive in scratch.
  _projectHazards(solids, pilot) {
    let n = 0;
    for (const b of solids) {
      const box = b.data && (b.data.foundryHallBox || b.data.levelSolidBox);
      const r = hazardRadius(b, box, pilot);
      if (!r) continue;
      const { x, z } = b.pos;
      const shape = this.hazardShapes[n] ??= {};
      shape.x = x; shape.z = z; shape.r = r;
      shape.reach = HAZARD_QUERY_WU + (b.radius || 0);
      shape.box = !!box; shape.hx = box?.hx || 0; shape.hz = box?.hz || 0;
      solids[n++] = b;
    }
    solids.length = n;
  }

  _selectHazards(rec, solids, shared, pilot) {
    const { x, z } = rec.entity.pos;
    const hz = rec.hz;
    const bodies = rec.hzBodies ||= new Array(HAZARD_SLOTS);
    const gaps = this.hazardGaps;
    let count = 0;
    let dirty = -2; // All slots on the first overflow. -1 means every gap is current.
    let worst = -1;
    let worstGap = -Infinity;
    for (let i = 0; i < solids.length; i++) {
      let bx, bz, r, box, hx, halfZ;
      if (shared) {
        const shape = this.hazardShapes[i];
        bx = shape.x; bz = shape.z;
        if (Math.abs(bx - x) > shape.reach || Math.abs(bz - z) > shape.reach) continue;
        r = shape.r; box = shape.box; hx = shape.hx; halfZ = shape.hz;
      } else {
        // A solo query already fits the pilot. Skip both projection storage and bounds checks.
        const b = solids[i];
        box = b.data && (b.data.foundryHallBox || b.data.levelSolidBox);
        r = hazardRadius(b, box, pilot);
        if (!r) continue;
        bx = b.pos.x; bz = b.pos.z;
        if (box) { hx = box.hx; halfZ = box.hz; }
      }
      // Each pilot steers off the nearest point on the wall, not its bounding disc.
      const cx = box ? Math.max(bx - hx, Math.min(bx + hx, x)) : bx;
      const cz = box ? Math.max(bz - halfZ, Math.min(bz + halfZ, z)) : bz;
      let slot;
      if (count < HAZARD_SLOTS) slot = count++;
      else {
        if (dirty !== -1) {
          worst = -1;
          worstGap = -Infinity;
          for (let k = 0; k < HAZARD_SLOTS; k++) {
            let kg = gaps[k];
            if (dirty === -2 || k === dirty) {
              // Use the Float32 slots. The candidate's unrounded gap is not equivalent.
              const kx = hz[k * 3] - x;
              const kz = hz[k * 3 + 1] - z;
              kg = Math.sqrt(kx * kx + kz * kz) - hz[k * 3 + 2];
              gaps[k] = kg;
            }
            if (kg > worstGap) { worstGap = kg; worst = k; }
          }
          dirty = -1;
        }
        // Only overflow competes for a slot. Compare the incoming full-precision
        // gap against the saved Float32 coordinates, keeping the first on ties.
        const dx = cx - x, dz = cz - z;
        if (!(worstGap > Math.sqrt(dx * dx + dz * dz) - r)) continue;
        slot = dirty = worst;
      }
      bodies[slot] = solids[i];
      hz[slot * 3] = cx; hz[slot * 3 + 1] = cz; hz[slot * 3 + 2] = r;
    }
    bodies.length = count;
    rec.hzCount = count;
  }

  _think(state, ctx, rec, tick, player, decide, checkedHelm = null) {
    const e = rec.entity;
    const arch = rec.arch;
    const ai = e.data.ai;
    const ex = e.pos.x; const ez = e.pos.z;
    const evx = e.vel ? e.vel.x : 0; const evz = e.vel ? e.vel.z : 0;
    const rot = finite(e.rot);
    const radius = finite(e.radius, 12);
    const now = finite(state.simTime);
    rec.lastSteerTick = tick;

    // A tumbling hull has lost its helm: no drive, no torque, no gun.
    const dart = arch.attack === 'ram_fuse';
    const redirected = dart && (e.data.detonatorLineRelease || ctx.isLineDart?.(e));
    // An ordinary AI helm already checked tumble and capital authority.
    // Scores and transferred controllers can return before the tumble gate.
    const helm = redirected ? null : checkedHelm || this.cast.resolveHelm(e, state, 'pack');
    if (redirected || helm.phase === 'tumbling' || (helm.helm !== 'ai' && isTumbling(state, e))) {
      if (rec.pass) { rec.pass.slot = -1; rec.pass.exitSide = 0; }
      if (arch.useDoctrine) {
        cancelDoctrineRow(rec, ctx, state, tick);
        rec.phase = PACK_PHASE.RECOVER;
      } else this._setPhase(ctx, rec, PACK_PHASE.RECOVER, tick, player);
      clearPackFire(e);
      holdControlRequest(rec, e.id, tick, rot,
        redirected ? 'dart_redirected' : 'pack_tumbling');
      rec.lastTick = tick;
      return;
    }
    if (!helm.ok) {
      clearPackFire(e);
      if (helm.reason === 'drive_unavailable') {
        if (arch.useDoctrine) cancelDoctrineRow(rec, ctx, state, tick);
        holdControlRequest(rec, e.id, tick, rot, helm.reason);
        rec.lastTick = tick;
      }
      return;
    }
    if (!player) {
      if (arch.useDoctrine) cancelDoctrineRow(rec, ctx, state, tick);
      clearPackFire(e);
      writeControlRequest(rec, e.id, tick, ManeuverKind.HOLD, rot, 'pack_no_target').brake = true;
      return;
    }

    const score = arch.capital && helm.order;
    if (score?.scoreOwnsAttacks) {
      // The combat score already owns its tell, target, shot and recovery.
      // Drive the actual yaw motor even when the order supplies only a heading.
      if (rec.fire.combatDoctrine) cancelDoctrineRow(rec, ctx, state, tick);
      clearPackFire(e);
      writeCoreMotor(rec, tick, e, rot, evx, evz, 0, 0,
        Number.isFinite(score.heading) ? score.heading : rot, false, e.maxSpeed || arch.speed);
      rec.req = ctx.shapeCapitalMotion(rec.req, state, e);
      return;
    }

    // An authored vignette transit (a plate tow-out, a departing hull) names a world
    // anchor this row flies to instead of its pack cycle. Ordinary lane transit keeps
    // the pack cycle; only the vignette_motion reason claims the helm.
    const transit = ai.activity;
    if (transit?.kind === 'transit' && String(transit.reason || '').startsWith('vignette_motion:')
      && Number.isFinite(transit.anchor?.x) && Number.isFinite(transit.anchor?.z)) {
      if (arch.useDoctrine) cancelDoctrineRow(rec, ctx, state, tick);
      clearPackFire(e);
      const tdx = transit.anchor.x - ex,
        tdz = transit.anchor.z - ez,
        td = Math.hypot(tdx, tdz) || 1,
        tCruise = arch.capital && Number.isFinite(e.maxSpeed) ? e.maxSpeed : arch.speed,
        tSpeed = Math.min(tCruise, Math.max(8, td * 0.7));
      writeCoreMotor(rec, tick, e, rot, evx, evz, tdx / td * tSpeed, tdz / td * tSpeed,
        Math.atan2(tdz, tdx), true, tCruise);
      rec.lastTick = tick;
      return;
    }

    // What this hull knows: the live player, or — while the player is cloaked beyond this
    // hull's sight — the last known position (src/ai/playerAwareness.js, the one shared rule).
    // Only a cloak can give two observers different fixes. Otherwise the
    // shared position and drift are already authoritative.
    const fix = this.trackObservers ? playerFixFor(state, e, this._fix || (this._fix = {})) : null;
    const searching = !!fix && !fix.seen;
    const { x: px, z: pz, vx: pvx, vz: pvz } = fix || this.pilotMotion;
    // A Dart commits on ITS last visible lead. The shared fix can be unseeded when a cloak
    // engages before any fix was taken (then it falls back to the live pose), so the row
    // keeps its own last seen pose and flies blind on that — never on the cloaked hull.
    let dartPx = px; let dartPz = pz; let dartPVx = pvx; let dartPVz = pvz;
    if (dart) {
      if (!searching) { rec.seenPx = px; rec.seenPz = pz; rec.seenPVx = pvx; rec.seenPVz = pvz; }
      else if (Number.isFinite(rec.seenPx)) {
        dartPx = rec.seenPx; dartPz = rec.seenPz; dartPVx = rec.seenPVx; dartPVz = rec.seenPVz;
      }
    }
    if (searching !== (rec.searching === true)) {
      rec.searching = searching;
      announceSearch(ctx.bus, rec, player, px, pz, tick);
    }
    // A lit Dart flies blind on its last visible lead (dartPx above): cloaking neither
    // cancels the cue nor bends a committed lane, and nothing here tracks through cloak.
    if (!dart && !arch.useDoctrine && searching && (rec.phase === PACK_PHASE.WINDUP || rec.phase === PACK_PHASE.STRIKE)) {
      this._setPhase(ctx, rec, PACK_PHASE.RECOVER, tick, player);
    }
    const toPx = px - ex; const toPz = pz - ez;
    const dist = Math.sqrt(toPx * toPx + toPz * toPz) || 1;
    // A close pass can fit entirely between two staggered attack decisions.
    // Keep the minimum at motor cadence, including the extra catch-up step.
    if (rec.phase === PACK_PHASE.STRIKE && !arch.useDoctrine && dist < rec.closest) rec.closest = dist;
    const panicked = shovePanicLive(ai, now);
    // Critic fix 11: rows read their own activity and rules of engagement. A flee order
    // (authored or morale-forced) breaks strikes and steers the row off the player; HOLD_FIRE
    // closes the gun even mid-strike. (The attack_run authoritative-target half lands with the
    // doctrine kinds in stage 1b — stage-1 rows only ever fight the player.)
    const orderedExit = hasFleeOrder(ai);
    // A closed rack must not paint another launch lane. Leave one normal
    // approach and charge before the next pair, and cancel on all the
    // same pressure and cover gates as the other ranged ships.
    const rack = arch.attack === 'gun_hold' && e.data.weapons?.[0];
    const reloading = rack?.picketRack && tick > rack.secondCellAt && tick < rack.nextPairAt - RACK_APPROACH;
    const holdFire = reloading || normalizeRoe(ai.roe) === RulesOfEngagement.HOLD_FIRE;
    const age = tick - rec.phaseTick;
    const cruise = arch.capital && Number.isFinite(e.maxSpeed) ? e.maxSpeed : arch.speed;
    const strikeSpeed = cruise * arch.strikeSpeedMult;
    // S11: the wave owner's last-few hunt order. Outside the hull's own ring it gives up the
    // role script's orbit/recover geometry and flies the pilot down at boost speed; inside the
    // ring it resumes the ordinary approach -> tell -> strike cycle. A hunted hull never buys
    // the wounded fallback retreat.
    let hunting = ai.swarmHunt === true;
    const lastStand = hunting || ai.swarmLastStand === true;
    const mind = rec.mind;
    if (mind && !lastStand && !orderedExit && !searching && !holdFire
        && (tick >= mind.nextTick || rec.planNow === true)
        && (rec.flight >= 0 || e.hull < e.hullMax)
        && this.planBudget > 0) {
      this.planBudget--;
      planPackPilot(rec, this.flightHeads[rec.flight], player, tick, dist);
    }
    rec.planNow = false;
    const order = !lastStand && !searching && !holdFire && mind?.order?.validUntil >= tick * SIM_DT
      ? mind.order : null;
    // A broken pilot gets one finite bail-out. The wave's last stand preempts
    // even an active retreat, and Continue preserves the existing spent latch.
    if (lastStand && tick < rec.woundedFallbackUntil) {
      rec.woundedFallbackUntil = -1;
      rec.cooldownUntil = tick;
      rec.phase = PACK_PHASE.APPROACH;
      rec.phaseTick = tick;
    }
    const hurt = e.hullMax > 0 && e.hull > 0 && e.hull <= e.hullMax * WOUNDED_FALLBACK_HULL_FRAC;
    const broken = order?.verb === 'panic'
      || (order?.verb === 'withdraw' && order.fear >= ENEMY_MIND_TUNING.withdrawFear);
    if (mind && !lastStand && !orderedExit && !ai.woundedFallbackSpent && (hurt || broken)) {
      ai.woundedFallbackSpent = true;
      rec.woundedFallbackUntil = tick + WOUNDED_FALLBACK_TICKS;
      rec.phase = PACK_PHASE.RECOVER;
      rec.phaseTick = tick;
      rec.cooldownUntil = Math.max(rec.cooldownUntil, rec.woundedFallbackUntil);
      announceWoundedFallback(ctx.bus, rec, tick);
    }
    const fleeing = orderedExit || tick < rec.woundedFallbackUntil;
    // Swarm rows keep their distances as side/vertical pairs; `reach` 1 is on the pair's line.
    const { pairs } = arch;
    const stand = pairs ? waitPairFor(state.run?.wave) : null;
    // Pursuit may close distance during recovery but never rewind the attack
    // clock. A Wasp can already signal at 330 WU while pursuit holds to 290.
    // A closed level's hold (the Foundry gatehouse, until its door stands open): ctx.levelHold is
    // null elsewhere. A held hull keeps its approach phase and its guns cold.
    const held = !fleeing && typeof ctx.levelHold === 'function' && ctx.levelHold(e, this.holdPoint) === true;
    if (pairs) {
      const wait = arch.useDoctrine ? FAR_RETURN_TICKS : PACK_RETURN_TICKS;
      if (held && !arch.useDoctrine) rec.farTick = Math.max(0, tick - wait);
      else if (held || fleeing || searching || pairReach(toPx, toPz, pairs.leash) <= 1) rec.farTick = -1;
      else if (rec.farTick < 0) rec.farTick = tick;
      if (!held && rec.farTick >= 0 && tick - rec.farTick >= wait) hunting = true;
    }
    const huntingApproach = hunting && !held && !fleeing
      && dist > (pairs ? pairRadius(toPx / dist, toPz / dist, stand) : Math.max(80, finite(arch.ringWU, 210)))
        + (arch.huntPadWU ?? HUNT_APPROACH_PAD_WU)
      && (arch.useDoctrine || (rec.phase !== PACK_PHASE.WINDUP && rec.phase !== PACK_PHASE.STRIKE));
    const huntSpeed = !pairs || arch.useDoctrine ? cruise * HUNT_SPEED_MULT
      : clamp(cruise * HUNT_SPEED_MULT + (dist - SPRINT_FROM_WU) * SPRINT_PER_WU, cruise * HUNT_SPEED_MULT, cruise * SPRINT_SPEED_MULT);
    // Lead pursuit: where the player will be when we get there.
    const leadT = clamp(dist / Math.max(60, cruise), 0, 1.6);
    const predX = px + pvx * leadT; const predZ = pz + pvz * leadT;

    const pass = rec.pass;
    if (pass && (fleeing || panicked)) { pass.slot = -1; pass.exitSide = 0; }
    if (pass && rec.phase === PACK_PHASE.APPROACH && pass.slot < 0 && rec.flight >= 0
        && !held && !fleeing && !panicked && !searching && !hunting) {
      // Flight slots are reserved in the brain's stable pilot order. The
      // snapshot has already marked every surviving seat, including flares.
      const lanes = this.flightCrossings[rec.flight];
      if (lanes.wasps > 1 && lanes.seats !== -1) {
        const next = ~lanes.seats & (lanes.seats + 1);
        lanes.seats |= next;
        pass.slot = 31 - Math.clz32(next);
        const dx = px - this.flightSum[rec.flight * 5], dz = pz - this.flightSum[rec.flight * 5 + 1];
        const length = Math.hypot(dx, dz);
        pass.axisX = length > 1 ? dx / length : toPx / dist;
        pass.axisZ = length > 1 ? dz / length : toPz / dist;
        if (!rec.cycle) rec.cooldownUntil = tick + 32 + Math.floor(pass.slot / arch.combWidth) * arch.rankDelayTicks;
      }
    }
    const inComb = pass && pass.slot >= 0 && !hunting && !fleeing && !searching;
    const tooth = inComb ? pass.slot % arch.combWidth : 0;
    const offset = tooth ? ((tooth + 1) >> 1) * (tooth % 2 ? 1 : -1) * arch.combSpacing : 0;
    const laneX = offset ? -pass.axisZ * offset : 0, laneZ = offset ? pass.axisX * offset : 0;
    // The first pass out of the door can shoulder the same loose crate or
    // wreck the motor can push. The shot still needs a clear firing lane.
    const fromGate = e.data.foundryGateLane != null && !rec.cycle && state.run?.wave === 1;
    const cover = arch.flankCover && !held && !searching && !hunting && !fleeing
      && rec.phase !== PACK_PHASE.RECOVER ? coverOnApproach(rec, ex, ez, px, pz, radius, fromGate ? canShoulder : null) : null;
    if (!arch.useDoctrine && held && decide) {
      if (rec.phase !== PACK_PHASE.APPROACH) this._setPhase(ctx, rec, PACK_PHASE.APPROACH, tick, player);
      rec.cooldownUntil = Math.max(rec.cooldownUntil, tick + 30);
    }
    // ---- role script ------------------------------------------------------------------------
    const holdsPost = arch.useDoctrine && arch.attack === 'gun_hold';
    const raider = arch.attack === 'flyby';
    if (arch.useDoctrine) {
      const target = rec.fire.combatDoctrine?.targetId;
      const live = target == null ? null : state.entities.get(target);
      const lost = target != null && (!live || live.alive === false || live !== rec.target
        || live.occupantGeneration !== rec.targetGeneration);
      const waiting = raider && rec.phase === PACK_PHASE.APPROACH
        && (!rec.fire.combatDoctrine || rec.fire.combatDoctrine.phase === 'ingress');
      const lanes = waiting && rec.flight >= 0 ? this.flightCrossings[rec.flight] : null;
      if (held || fleeing || searching || panicked || holdFire || lost || (!decide && pressedOnPost(rec)) || (holdsPost && cover)
        || (raider && cover && rec.phase !== PACK_PHASE.STRIKE)) {
        cancelDoctrineRow(rec, ctx, state, tick);
        clearPackFire(e);
        rec.phase = fleeing || panicked ? PACK_PHASE.RECOVER : PACK_PHASE.APPROACH;
      } else if (lanes && lanes.busy >= lanes.limit) {
        clearPackFire(e);
      } else if (decide) {
        const d = stepDoctrineRow(rec, ctx, state, tick);
        if (lanes && d?.windup) lanes.busy++;
        rec.phase = d?.windup ? PACK_PHASE.WINDUP : d?.committedRun ? PACK_PHASE.STRIKE
          : d?.exposedRecovery ? PACK_PHASE.RECOVER : PACK_PHASE.APPROACH;
        rec.phaseTick = d?.phaseStartedTick ?? tick;
        rec.cycle = d?.cycle ?? 0;
        rec.target = d?.targetId == null ? null : state.entities.get(d.targetId);
        rec.targetGeneration = rec.target?.occupantGeneration;
      } else if (rec.fire.combatDoctrine && (e.data.intent?.fire || e.data.intent?.fireGroup != null || corsairWingPass(e, tick))) {
        ctx.refreshFire(rec.fire, e, state, tick, ctx.bus);
      }
    } else if (decide && (panicked || fleeing) && (rec.phase === PACK_PHASE.WINDUP || rec.phase === PACK_PHASE.STRIKE)
        && !(dart && rec.phase === PACK_PHASE.STRIKE)) {
      // A committed Dart keeps its lane through a shove or a flee order; only the tumble,
      // grip and death exits above can take its helm after the fuse transition.
      this._setPhase(ctx, rec, PACK_PHASE.RECOVER, tick, player);
    }
    if (decide && !arch.useDoctrine && fleeing && rec.phase === PACK_PHASE.APPROACH) {
      this._setPhase(ctx, rec, PACK_PHASE.RECOVER, tick, player);
    }
    const zealot = arch.anchorToFlight === 'centroid' && e.data.runCohort === 'survival';
    const formation = zealot && this.screens.get(rec.wing);
    const peel = zealot && rec.peel?.until > tick ? rec.peel : null;
    const waiting = formation?.second === rec && formation.wait;
    // The pilot has parked between machines (ctx.levelLine is null elsewhere): go round for a line
    // before diving, never at him through a wall.
    let diveReach;
    const liningUp = !!pairs && !dart && rec.phase === PACK_PHASE.APPROACH && !held && !fleeing && !searching
      && tick >= rec.cooldownUntil;
    const pocket = liningUp && typeof ctx.levelLine === 'function'
      && ctx.levelLine(e, player, (diveReach = pairReach(toPx, toPz, pairs.dive)) <= 1, this.linePoint);
    const machine = liningUp && !pocket && rec.hzCount && arch.flankCover && !arch.useDoctrine
      && state.run?.wave > 1 && ctx.roomClosed?.()
      && machineApproach(rec, ex, ez, px, pz, radius + BOX_SURFACE_RADIUS, this.linePoint);
    const round = pocket || machine;
    if (decide && arch.tool && !held) ctx.workTool?.(e, state, tick);
    // The phase decision uses the pilot's current pose and live lane. Read
    // phaseTick again since a flee order above can already have reset it.
    if (decide && !arch.useDoctrine) {
      const age = tick - rec.phaseTick;
      switch (rec.phase) {
        case PACK_PHASE.APPROACH: {
          const armed = arch.attack !== 'tow' && !round && !waiting && !peel && !held && !holdFire && !cover && !panicked && !fleeing && !searching && tick >= rec.cooldownUntil
            && (pairs ? (diveReach ?? pairReach(toPx, toPz, pairs.dive)) <= (inComb ? 1.2 : 1) : dist <= arch.ingressWU);
          // Retry is deferred ONLY when an authorization attempt was actually made and denied:
          // bumping while the retry gate itself is closed pushes the deadline 14 ticks further
          // every think, so a wasp denied once inside its no-fire response window never attacks.
          if (armed && tick >= rec.authRetryAt && this._authorized(state, rec, player, tick)) {
            // The first spark is the pilot's cue to sidestep. The lane itself is fixed later,
            // at the fuse transition, on the last visible lead (see WINDUP below).
            if (zealot && !formation) this._deployScreen(rec, player);
            this._beginWindup(ctx, rec, tick, player);
          } else if (armed && tick >= rec.authRetryAt) {
            rec.authRetryAt = tick + AUTH_RETRY_TICKS;
          }
          break;
        }
        case PACK_PHASE.WINDUP: {
          const tell = packTellTicks(arch);
          if (age >= tell) {
            // The fuse transition fixes the lane on the last visible lead: the live fix while
            // seen, this row's own last seen pose when cloaked (dartPx above), so a Dart
            // commits blind instead of tracking through cloak.
            if (dart) lockRunBearing(rec, ex, ez, dartPx, dartPz, dartPVx, dartPVz, strikeSpeed, 0, 0);
            else lockRunBearing(rec, ex, ez, px, pz, pvx, pvz, strikeSpeed, laneX, laneZ);
            rec.closest = dist;
            this._setPhase(ctx, rec, PACK_PHASE.STRIKE, tick, player);
          }
          break;
        }
        case PACK_PHASE.STRIKE: {
          const passed = rec.closest < 140 && dist > rec.closest + 45;
          const done = arch.attack === 'gun_hold'
            ? age >= arch.strikeMaxTicks || (pairs ? pairReach(toPx, toPz, pairs.dive) > 1.4 : dist > arch.ingressWU * 1.4)
            : (age >= arch.strikeMinTicks && passed) || age >= arch.strikeMaxTicks;
          if (done) {
            this._setPhase(ctx, rec, PACK_PHASE.RECOVER, tick, player);
            if (rec.pass && rec.closest > radius + finite(player.radius, 12)) {
              rec.pass.exitSide = rec.strikeX * toPz - rec.strikeZ * toPx > 0 ? -1 : 1;
            }
          }
          break;
        }
        case PACK_PHASE.RECOVER: {
          if (age >= arch.recoverTicks && !panicked && !fleeing) {
            rec.cooldownUntil = tick + Math.floor(arch.cooldownTicks * (0.7 + rec.hash * 0.6));
            this._setPhase(ctx, rec, PACK_PHASE.APPROACH, tick, player);
          }
          break;
        }
        default: break;
      }
    }

    if (dart && (rec.phase === PACK_PHASE.WINDUP || rec.phase === PACK_PHASE.STRIKE)) {
      clearPackFire(e);
      rec.brakeForSurface = false;
      if (rec.phase === PACK_PHASE.WINDUP) {
        // Still lit, still closing on the live intercept (the frozen fix while cloaked).
        // Nothing is locked yet: the lane is fixed at the transition above, and steering
        // authority ends there — STRIKE below burns along the nose and nothing else.
        const ip = intercept(ex, ez, dartPx, dartPz, dartPVx, dartPVz, strikeSpeed);
        const gx = ip.x - ex; const gz = ip.z - ez;
        const gl = Math.sqrt(gx * gx + gz * gz) || 1;
        const pace = cruise * (arch.windupSpeedMult ?? 0.55);
        writeCoreMotor(rec, tick, e, rot, evx, evz, gx / gl * pace, gz / gl * pace,
          Math.atan2(gz, gx), false, cruise);
      } else {
        // Engine only. Neither local avoidance nor the motor may cancel a sideways hit.
        rec.lastRot = rot; rec.lastRotTick = rec.lastTick = tick;
        rec.smoothedRight = rec.smoothedTorqueYaw = 0;
        rec.smoothedForward = clamp((strikeSpeed - Math.hypot(evx, evz)) / 30, 0, 1);
        writeControlRequest(rec, e.id, tick, ManeuverKind.INTERCEPT, rot, 'dart_committed', rec.smoothedForward);
      }
      return;
    }

    // ---- steer (every step): interest, danger, motor ------------------------------------------
    const interest = this.interest; const danger = this.danger;
    clearMap(danger);
    const w = arch.interest;
    let weight = w.goal, width = w.side;
    let speed = cruise;
    let faceX = 0; let faceZ = 0; let aim = false;
    const f = rec.flight;
    const fs = this.flightSum;
    const hasFlight = f != null && f >= 0 && fs[f * 5 + 4] > 1;
    let goalX = 0; let goalZ = 0;
    const doctrine = arch.useDoctrine ? rec.fire.combatDoctrine : null;
    // Once the Bruiser commits it must fly the charge it showed. A new
    // intercept or the surface brake lets it dodge the pilot's sidestep.
    // Keep real thrust and steering limits. Steel and other ships stop it.
    if (pairs && rec.phase === PACK_PHASE.STRIKE && doctrine?.phase === 'commit'
      && doctrine.aimCommit && e.data.lootTableId === 'bruiser_brawler') {
      const heading = doctrine.aimCommit.bearing;
      rec.brakeForSurface = false;
      rec.dirX = Math.cos(heading); rec.dirZ = Math.sin(heading);
      writeCoreMotor(rec, tick, e, rot, evx, evz, rec.dirX * strikeSpeed, rec.dirZ * strikeSpeed, heading, true, cruise);
      return;
    }
    const crossing = raider && doctrine?.aimCommit;
    const wingPass = corsairWingPass(e, tick);
    // The screen moves with the same ward its interception policy protects.
    // Once the capital dies it can rally to a survivor or fight alone.
    let screen = null, screenGap = Infinity;
    if (zealot && !fleeing && !panicked && !searching) {
      screen = rec.screenPost || peel || waiting;
      if (!screen && formation?.wait && formation.first === rec) screen = formation.through;
    }
    if (arch.anchorToFlight === 'ward' && !fleeing && !panicked && !searching && !hunting) {
      if (decide || !rec.ward?.alive || state.entities.get(rec.ward.id) !== rec.ward) {
        rec.ward = resolvePdCharge(e, state, rec.frame);
      }
      if (rec.ward !== e) screen = pairs
        ? pdGlassPosition(e, rec.ward, px, pz, stand, doctrine?.phase === 'shield_dart' ? 0.45 : 0.85, this.screenPoint)
        : pdScreenPosition(rec.ward, player, arch.ringWU, this.screenPoint);
    }
    if (screen || wingPass) {
      // A screen travels with its ward. A passing wing returns to its
      // original seat so a kill leaves a real gap in the volley.
      const seat = screen || wingPass;
      const gx = seat.x - ex, gz = seat.z - ez;
      const distance = Math.hypot(gx, gz);
      if (screen) screenGap = distance;
      goalX = gx / (distance || 1); goalZ = gz / (distance || 1);
      weight = (screen ? 1.4 : 1.6) * w.goal;
      width = screen ? 0.1 : 0.05;
      speed = Math.min(cruise, distance * (screen ? 1.6 : 2));
      aim = !!screen;
    } else if (crossing) {
      // Fly down the same line that was announced. The existing doctrine
      // can wave off an early dodge. A late one leaves the flank exposed.
      faceX = goalX = Math.cos(crossing.bearing);
      faceZ = goalZ = Math.sin(crossing.bearing);
      weight = 1.4 * w.goal; width = 0.05;
      speed = rec.phase === PACK_PHASE.STRIKE ? strikeSpeed : cruise * (arch.windupSpeedMult ?? 0.95);
    } else if (doctrine?.flightPoint && (rec.phase === PACK_PHASE.STRIKE || rec.phase === PACK_PHASE.RECOVER)) {
      // The moving wall cannot pivot to follow a late dodge. Its existing
      // doctrine fixes the destination beyond the pilot, then orders egress.
      const gx = doctrine.flightPoint.x - ex, gz = doctrine.flightPoint.z - ez;
      const length = Math.hypot(gx, gz) || 1;
      goalX = gx / length; goalZ = gz / length;
      weight = 1.4 * w.goal; width = 0.05;
      speed = rec.phase === PACK_PHASE.STRIKE ? strikeSpeed : cruise;
      aim = rec.phase === PACK_PHASE.STRIKE;
    } else if (holdsPost && doctrine?.phase === 'retreat') {
      // A close press breaks the charge. Leave the post nose-first until the doctrine
      // re-arms, even if the rest of this flight is still holding its line.
      goalX = -toPx / dist; goalZ = -toPz / dist;
      weight = 1.5 * w.goal; width = 0.1;
    } else if (holdsPost && doctrine?.aimCommit) {
      goalX = Math.cos(doctrine.aimCommit.bearing);
      goalZ = Math.sin(doctrine.aimCommit.bearing);
      width = 0.1;
    } else if (cover && rec.phase === PACK_PHASE.APPROACH) {
      // Split around real cover. The flank stays stable while the pilot
      // hides, and vanishes as soon as that cover is thrown aside.
      const reach = cover.radius + radius + HAZARD_CLEARANCE + 18;
      const gx = cover.pos.x - ex - rec.side * toPz / dist * reach;
      const gz = cover.pos.z - ez + rec.side * toPx / dist * reach;
      const length = Math.hypot(gx, gz) || 1;
      goalX = gx / length; goalZ = gz / length;
      weight = 1.5 * w.goal; width = 0.08;
    } else if (huntingApproach) {
      // Straight at the pilot (the closed level's route check below still owns partitions).
      goalX = toPx / dist; goalZ = toPz / dist;
      weight = 1.4 * w.goal; width = 0.05;
      speed = huntSpeed;
    } else if (searching) {
      // A visible search, never a freeze: close on the last known position, then spread around
      // it on a per-hull ring that sweeps (hash-phased, side-signed), widening after the first
      // AWARENESS_SEARCH_S so a pack that missed fans out across the area.
      const widen = 1 + clamp((fix.lostFor - AWARENESS_SEARCH_S) / AWARENESS_SEARCH_S, 0, 1.5);
      const ring = (70 + 120 * rec.hash) * widen;
      const ang = rec.hash * Math.PI * 2 + rec.side * fix.lostFor * 0.55;
      const sx = px + Math.cos(ang) * ring - ex; const sz = pz + Math.sin(ang) * ring - ez;
      const sl = Math.sqrt(sx * sx + sz * sz) || 1;
      goalX = sx / sl; goalZ = sz / sl;
      width = 0.3;
      speed = cruise * (sl > 160 ? 0.85 : 0.6);
    } else if (inComb && rec.phase === PACK_PHASE.APPROACH && !panicked) {
      const rank = Math.floor(pass.slot / arch.combWidth);
      const range = pairs ? pairRadius(pass.axisX, pass.axisZ, stand) * (rank ? arch.rankStep : 1)
        : arch.ringWU + Math.min(rank, 1) * arch.separationWU;
      const gx = predX - pass.axisX * range + laneX - ex, gz = predZ - pass.axisZ * range + laneZ - ez;
      const length = Math.hypot(gx, gz) || 1;
      goalX = gx / length; goalZ = gz / length;
      speed = cruise * clamp(length / 90, 0.15, 1);
      aim = true;
    } else if (hasFlight && (!arch.useDoctrine || raider) && rec.phase === PACK_PHASE.APPROACH && !panicked && !fleeing
        && order?.ownManeuver && order.verb !== 'withdraw' && order.verb !== 'panic') {
      // Orders bias the approach only. A committed run, visible obstacle or
      // incoming body still wins, and no radio report can authorize fire.
      const gx = order.goal.x - ex, gz = order.goal.z - ez;
      const length = Math.hypot(gx, gz) || 1;
      goalX = gx / length; goalZ = gz / length;
      aim = order.faceTarget;
    } else if ((holdsPost || arch.attack === 'wake_pass' || arch.attack === 'screen') && !panicked && !fleeing) {
      // Slide across the firing band. Closing or opening the range takes priority over
      // the sideways sweep, so a gunner can't park just outside the map.
      const post = (holdsPost && doctrine?.preferredRange)
        || (pairs ? pairRadius(toPx / dist, toPz / dist, pairs.wait) : arch.ringWU);
      const radial = clamp((dist - post) / 95, -1, 1);
      const tangent = (doctrine?.phase === 'relocate' ? doctrine.side : rec.side) * (1 - 0.85 * Math.abs(radial));
      const length = Math.hypot(radial, tangent) * dist;
      goalX = (toPx * radial - toPz * tangent) / length;
      goalZ = (toPz * radial + toPx * tangent) / length;
      // The Jackal lays its announced trail along its velocity. Turning the
      // gun back to the pilot only after release misses the whole pass.
      aim = arch.attack !== 'wake_pass'
        || (!!pairs && (doctrine?.phase === 'wake_cue' || doctrine?.phase === 'mine_drop'));
      // A hull that must plant (the Anchor) eases onto its post.
      if (holdsPost && !arch.strikeSpeedMult) speed *= clamp(Math.abs(dist - post) / 60, 0.15, 1);
    } else if (rec.phase === PACK_PHASE.STRIKE && arch.attack !== 'gun_hold') {
      goalX = rec.strikeX; goalZ = rec.strikeZ;
      weight = 1.4 * w.goal; width = 0.05;
      speed = strikeSpeed;
      aim = arch.attack === 'gun_pass';
    } else if (rec.phase === PACK_PHASE.WINDUP) {
      const ip = intercept(ex, ez, px, pz, pvx, pvz, strikeSpeed);
      const gx = ip.x + laneX - ex; const gz = ip.z + laneZ - ez; const gl = Math.sqrt(gx * gx + gz * gz) || 1;
      goalX = gx / gl; goalZ = gz / gl;
      width = 0.2;
      speed = cruise * (arch.windupSpeedMult ?? (arch.attack === 'gun_hold' ? 0.4 : 0.95));
      aim = true;
    } else if (rec.phase === PACK_PHASE.RECOVER) {
      // Break off along the run, then swing back to the ring on the far side.
      const rx = rec.strikeX || -toPx / dist; const rz = rec.strikeZ || -toPz / dist;
      if (panicked || fleeing) { goalX = -toPx / dist; goalZ = -toPz / dist; }
      else if (pass?.exitSide && tick - rec.phaseTick < arch.recoverTicks * 2 / 3) {
        // A miss carries through for one third of recovery, then banks
        // away from the last fix. A zero component is a real axis.
        const turn = pass.exitSide * clamp((tick - rec.phaseTick) * 3 / arch.recoverTicks - 1, 0, 1);
        goalX = rec.strikeX - rec.strikeZ * turn;
        goalZ = rec.strikeZ + rec.strikeX * turn;
        speed = strikeSpeed;
      } else if (age < arch.recoverTicks * 0.5) { goalX = rx; goalZ = rz; }
      else {
        const s = this._ringSlot(rec, predX, predZ, ex, ez, arch.ringWU * 1.15, hasFlight ? f : -1, stand);
        goalX = s.x; goalZ = s.z;
      }
      width = 0.25;
    } else {
      // APPROACH / gun_hold STRIKE: a ring slot around the predicted player (or a seat inside the
      // flight for anchorToFlight kinds).
      let gx; let gz;
      if (arch.anchorToFlight === 'centroid' && this.flightCount > 0) {
        const base = this._nearestFlightCentre(ex, ez);
        if (base >= 0) {
          // Sit inside the river, on its player-facing half, never closer than the ring.
          const cx = fs[base] + (px - fs[base]) * 0.15;
          const cz = fs[base + 1] + (pz - fs[base + 1]) * 0.15;
          gx = cx - ex; gz = cz - ez;
          const cd = Math.hypot(cx - px, cz - pz);
          if (cd < 0.8 * (pairs ? pairRadius((cx - px) / (cd || 1), (cz - pz) / (cd || 1), stand) : arch.ringWU)) { gx = ex - px; gz = ez - pz; }
        }
      }
      if (gx === undefined) {
        const s = this._ringSlot(rec, predX, predZ, ex, ez, arch.ringWU, hasFlight ? f : -1, stand);
        gx = s.x; gz = s.z;
      }
      const gl = Math.sqrt(gx * gx + gz * gz);
      if (gl > 1e-3) { goalX = gx / gl; goalZ = gz / gl; }
      // Arrival: settle onto the slot rather than overshooting it, matching the player's drift.
      if (gl < 90) speed = Math.max(cruise * 0.35, cruise * (gl / 90));
      // gun_hold fires from its seat. A swarm wasp keeps its nose on the pilot through its first approach:
      // flying it tail-first it could not come round before the strike, and every opening shot went wide.
      if (rec.phase === PACK_PHASE.STRIKE || (arch.doctrineId === 'swarm_pack' && rec.cycle === 0)) aim = true;
    }
    if (huntingApproach && pairs && !arch.useDoctrine && dist > SPRINT_FROM_WU) {
      // Well outside the picture it flies to where he will be; in a hall the walls turn him first, so to where he is.
      // Unless a wall stands between: pressing on it would only hold the pack back until he has flown past.
      const lead = ctx.roomClosed?.() ? 0 : 1, ip = intercept(ex, ez, px, pz, pvx * lead, pvz * lead, huntSpeed);
      if (!ctx.levelRoute?.(ex, ez, ip.x, ip.z, this.routePoint, e, searching)) {
        const gx = ip.x - ex, gz = ip.z - ez, gl = Math.sqrt(gx * gx + gz * gz) || 1;
        goalX = gx / gl; goalZ = gz / gl;
        weight = 1.4 * w.goal; width = 0.05;
      }
    }
    // A closed level (the Foundry): when the straight line to the player runs into a partition,
    // the goal becomes the gap that makes the shortest path (ctx.levelRoute is null elsewhere).
    let routed = false, openingCrossing = false, governorTop = huntingApproach ? huntSpeed : cruise;
    let holdGap = pairs && huntingApproach ? RETURN_LOOK_WU : Infinity;
    if (held) {
      // Hold the gate point, nose on the pilot: visible, menacing, close enough to read.
      const hx = this.holdPoint.x - ex; const hz = this.holdPoint.z - ez;
      const hl = Math.sqrt(hx * hx + hz * hz);
      weight = 0;
      if (hl > 1e-3) {
        goalX = hx / hl; goalZ = hz / hl;
        weight = 1.4 * w.goal; width = 0.2;
      }
      holdGap = hl;
      speed = cruise * clamp(hl / 90, 0.05, 0.9);
      aim = true;
      routed = true;
    } else if (!((crossing || doctrine?.flightPoint) && rec.phase === PACK_PHASE.STRIKE)
      && typeof ctx.levelRoute === 'function'
      && ctx.levelRoute(ex, ez, screen ? screen.x : px, screen ? screen.z : pz, this.routePoint, e, searching)) {
      const meeting = e.data.openingCrossing;
      openingCrossing = meeting && this.routePoint.x === meeting.x && this.routePoint.z === meeting.z;
      const rx = this.routePoint.x - ex; const rz = this.routePoint.z - ez;
      const rl = Math.sqrt(rx * rx + rz * rz) || 1;
      goalX = rx / rl; goalZ = rz / rl;
      weight = 1.4 * w.goal; width = 0.2;
      // Sent to cut the pilot off, it runs by how far the meeting is. By how near he is, it slows as he comes past.
      if (openingCrossing) governorTop = Math.max(governorTop, Math.min(cruise * SPRINT_SPEED_MULT, cruise * HUNT_SPEED_MULT + (rl - SPRINT_FROM_WU) * SPRINT_PER_WU));
      speed = governorTop;
      // A screen follows the doorway first. Looking through it can reject
      // both free shoulders of a packmate standing in the opening.
      if (pairs && screen && arch.attack === 'screen') holdGap = rl;
      // On the way round an inner wall no ship looks past its next point: a Bruiser at its usual berth fits no slot there.
      if (ctx.roomWalled?.()) holdGap = Math.min(holdGap, rl);
      aim = false;
      routed = true;
    }
    const followLine = !routed && round && !screen && rec.phase === PACK_PHASE.APPROACH;
    if (followLine) {
      const lx = this.linePoint.x - ex; const lz = this.linePoint.z - ez;
      const ll = Math.sqrt(lx * lx + lz * lz) || 1;
      goalX = lx / ll; goalZ = lz / ll;
      weight = 1.4 * w.goal; width = 0.2;
      const rush = huntingApproach && !arch.useDoctrine;
      speed = rush ? huntSpeed : cruise * clamp(ll / 60, 0.35, 1);
      holdGap = rush ? Math.min(ll, RETURN_LOOK_WU) : ll;
      aim = true;
      routed = true;
    }
    // A hold, line or opening can supersede the pursuit goal. Project only
    // the final bearing and initialise the whole compass in that same pass.
    writeInterest(interest, goalX, goalZ, weight, width, true);
    // Flight flow and cohesion as interest terms: the river's shape. A hunt approach is a
    // direct line and must not be bent by the flight's old orbit.
    if (!routed && !screen && !wingPass && !huntingApproach && hasFlight && rec.phase !== PACK_PHASE.STRIKE && !inComb && !pass?.exitSide) {
      const fvx = fs[f * 5 + 2]; const fvz = fs[f * 5 + 3];
      if (fvx || fvz) addInterest(interest, fvx, fvz, w.flow * 0.6);
      const cx = fs[f * 5] - ex; const cz = fs[f * 5 + 1] - ez;
      const cl = Math.sqrt(cx * cx + cz * cz);
      const spread = arch.separationWU * 2.2;
      if (cl > spread) addInterest(interest, cx / cl, cz / cl, w.cohesion * 0.5 * Math.min(1, (cl - spread) / 200));
    }

    // After the doorway, either guard closes on its finite screen post.
    if (screen && !routed && pairs && arch.attack === 'screen' && doctrine?.phase === 'screen_approach'
        && (diveReach ?? pairReach(toPx, toPz, pairs.dive)) > 1) holdGap = screenGap;
    const ttc = this._steerHazards(rec, tick, ex, ez, evx, evz, radius, speed, holdGap, governorTop, followLine && machine,
      openingCrossing && this.routePoint);
    this._avoidShips(rec, ex, ez, evx, evz, radius, danger);
    // Thrown bodies (only kinds that dodge; fodder is ammunition and never sidesteps).
    if (!(crossing && rec.phase === PACK_PHASE.STRIKE)
      && this.dodgers[rec.slotIndex] === rec) {
      this._dodge(rec, tick, ex, ez, radius, danger, interest);
    }

    const c = chooseDirection(interest, danger, this.choice);
    // Smooth the chosen heading so a near-tie between two slots cannot flicker. Keep the raw
    // blended vector: re-storing the NORMALIZED result made an exact reversal (nose +X, goal
    // -X) latch at +X forever, because every blend stayed on the same side of zero. The hunt
    // order exposed that as a straggler burning away from the pilot.
    const blend = rec.phase === PACK_PHASE.STRIKE || tick < rec.dodgeUntil ? 0.6 : 0.35;
    let sx = rec.dirX + (c.x - rec.dirX) * blend;
    let sz = rec.dirZ + (c.z - rec.dirZ) * blend;
    let dl = Math.sqrt(sx * sx + sz * sz);
    if (dl < 1e-4) { sx = c.x; sz = c.z; dl = 1; }
    const dx = sx / dl; const dz = sz / dl;
    rec.dirX = sx; rec.dirZ = sz;
    // Danger slows; time-to-collision with a big body brakes.
    speed *= 1 - 0.55 * clamp(c.danger, 0, 1);
    if (ttc < TTC_BRAKE_S) speed *= Math.max(0.25, ttc / TTC_BRAKE_S);
    // Feed the player's drift into the slot chase so a held ring holds while the player moves.
    let vdx = dx * speed; let vdz = dz * speed;
    if (screen && !routed) {
      const glass = pairs && arch.attack === 'screen';
      vdx += glass ? pvx : rec.ward?.vel?.x || 0;
      vdz += glass ? pvz : rec.ward?.vel?.z || 0;
    } else if (holdsPost && !arch.strikeSpeedMult && (rec.phase === PACK_PHASE.WINDUP || rec.phase === PACK_PHASE.STRIKE)) {
      // Planted: a heavy hull fires its brakes, it does not coast to a stop.
      vdx = -PLANT_BRAKE * evx; vdz = -PLANT_BRAKE * evz;
    } else if (holdsPost && doctrine?.aimCommit && !routed && tick >= rec.dodgeUntil) {
      // The muzzle settles on its announced line. A thrown body can still force a dodge.
      vdx = 0; vdz = 0;
    } else if (!openingCrossing && !wingPass
      && (rec.phase === PACK_PHASE.APPROACH || (rec.phase === PACK_PHASE.STRIKE && arch.attack === 'gun_hold'))) {
      // The opening crossing already leads the pilot. Adding his drift again
      // sends the pack past the bend or down the hall alongside him.
      vdx += pvx * 0.6; vdz += pvz * 0.6;
    }
    // Surface governor: toward every nearby solid, the commanded closing speed may never exceed
    // what the hull can still shed before the surface (v² = 2·a·gap), and never more than the
    // gentle-touch speed at contact. A light hull that meets a wall faster than ~30 WU/s
    // crumples (impulseKernel TERRAIN_CRUMPLE_LAW), so competent pilots never arrive faster.
    const surface = this.surfaceLimits;
    for (let i = 0; i < this.surfaceLength; i += 3) {
      const nx = surface[i], nz = surface[i + 1], allowed = surface[i + 2];
      const want = vdx * nx + vdz * nz;
      if (want > allowed) { vdx -= (want - allowed) * nx; vdz -= (want - allowed) * nz; }
    }

    // ---- facing: predictive aim while armed, flight direction otherwise ---------------------
    if (wingPass) {
      faceX = wingPass.rightZ; faceZ = -wingPass.rightX;
    } else if (doctrine?.aimCommit) {
      if (!crossing) {
        faceX = Math.cos(doctrine.aimCommit.bearing);
        faceZ = Math.sin(doctrine.aimCommit.bearing);
      }
    } else if (aim) {
      const t = dist / SHOT_SPEED_REF;
      faceX = px + pvx * t - ex; faceZ = pz + pvz * t - ez;
    } else {
      faceX = vdx; faceZ = vdz;
      if (faceX * faceX + faceZ * faceZ < 100) { faceX = toPx; faceZ = toPz; }
    }
    writeCoreMotor(rec, tick, e, rot, evx, evz, vdx, vdz, Math.atan2(faceZ, faceX),
      rec.phase === PACK_PHASE.STRIKE || tick < rec.dodgeUntil,
      huntingApproach ? huntSpeed : cruise,
      huntingApproach && !wingPass);
    if (arch.capital) rec.req = ctx.shapeCapitalMotion(rec.req, state, e);

    // ---- fire: the shared gate decides every shot -------------------------------------------
    // The full gate (authority, lead, friendly lane, optic lane, line of sight) is the costly
    // half of a pack hull's tick. It runs on strike entry and then every FIRE_RECHECK_TICKS on
    // an id-hashed phase; in between the verdict stands (a 0.1 s sight-line refresh), and a
    // dead or vanished target closes the gun at once.
    if (arch.useDoctrine) return; // publishDoctrine handles cue, gate and intent together.
    if (rec.phase === PACK_PHASE.STRIKE && arch.attack !== 'ram_fuse' && !panicked && !fleeing && !holdFire && !cover && !held
        // Nobody is shot by a ship they cannot see.
        && (!pairs || pairReach(toPx, toPz, pairs.fire) <= 1)) {
      const due = tick === rec.phaseTick || rec.fireCheckedTick < 0
        || tick - rec.fireCheckedTick >= FIRE_RECHECK_TICKS
        || ((tick + rec.fireOffset) % FIRE_RECHECK_TICKS) === 0;
      if (!due) {
        if (player.alive === false) clearPackFire(e);
        return;
      }
      rec.fireCheckedTick = tick;
      const doctrineId = ai.combatDoctrineId || arch.doctrineId;
      const firePhase = PACK_FIRE_PHASE_BY_DOCTRINE[doctrineId] || arch.strikePhase;
      const fire = rec.fire;
      fire.directive.objective.targetId = player.id;
      fire.directive.objective.reason = `combat_doctrine:${doctrineId}:${firePhase}`;
      const cd = fire.combatDoctrine;
      cd.doctrineId = doctrineId; cd.phase = firePhase; cd.cycle = rec.cycle;
      cd.phaseStartedTick = rec.phaseTick; cd.targetId = player.id; cd.fireWindow = true;
      applyAIFiringIntent(fire, state);
    } else {
      clearPackFire(e);
    }
  }

  // Recompute the helm on catch-up steps and publish to the same port as squad orders.
  submitControls(state, submit) {
    let written = 0;
    const player = state.entities && typeof state.entities.get === 'function' ? state.entities.get(state.playerId) : null;
    const playerLive = !!(player && player.alive !== false && player.pos);
    this.trackObservers = !!state.aiAwareness || cloakRuntimeFor(state, player)?.active === true;
    const ctx = this.ctx || {};
    for (const rec of this.units) {
      const e = rec && rec.entity;
      if (!e || e.alive === false) continue;
      const live = state.entities && typeof state.entities.get === 'function' ? state.entities.get(e.id) : e;
      if (live !== e || e.occupantGeneration !== rec.generation) continue;
      if (e.data?.ai?.coreOwned !== true) continue;
      const helm = this.cast.resolveHelm(e, state, 'pack');
      if (!helm.ok && helm.phase !== 'tumbling') {
        clearPackFire(e);
        continue;
      }
      if (rec.lastSteerTick !== state.tick) {
        if (playerLive) this._samplePilot(player);
        this._think(state, ctx, rec, state.tick, playerLive ? player : null, false, helm);
      }
      if (!rec.req) continue;
      submit(e, rec.req, rec, this.cast);
      written++;
    }
    return written;
  }

  _authorized(state, rec, player, tick) {
    const arch = rec.arch;
    if (arch.attack === 'ram_fuse') return true; // the dart's weapon is its hull (impulseCharges)
    const ai = rec.entity.data.ai;
    const doctrineId = ai.combatDoctrineId || arch.doctrineId;
    const firePhase = PACK_FIRE_PHASE_BY_DOCTRINE[doctrineId] || arch.strikePhase;
    const verdict = authorizeAIEngagement({ state, self: rec.entity, target: player, tick,
      objectiveReason: `combat_doctrine:${doctrineId}:${firePhase}` });
    return !!(verdict && verdict.ok);
  }

  // One local formation per gate. Pick two neighbours once, from the same
  // snapshot as separation. A turn by the pilot cannot rotate a deployed post.
  _deployScreen(rec, player) {
    if (rec.flight < 0 || this.screens.has(rec.wing) || this.brokenScreens.get(rec.entity) === rec.generation
        && this.brokenScreens.has(rec.entity)) return;
    const i = rec.flight * 5, s = this.flightSum;
    if (s[i + 4] < 3) return;
    const dx = player.pos.x - s[i], dz = player.pos.z - s[i + 1];
    const len = Math.hypot(dx, dz) || 1;
    const fx = dx / len, fz = dz / len;
    let low = 0, high = 0, first, second, near = Infinity, next = Infinity;
    const origin = rec.entity.pos;
    for (let r = this.flightHeads[rec.flight]; r; r = r.nextPeer) {
      if (r === rec) continue;
      const p = r.entity.pos;
      const side = (p.z - s[i + 1]) * fx - (p.x - s[i]) * fz;
      low = Math.min(low, side);
      high = Math.max(high, side);
      if (r.arch !== rec.arch || r.phase !== PACK_PHASE.APPROACH || r.peel?.until > rec.seen) continue;
      const d = (p.x - origin.x) ** 2 + (p.z - origin.z) ** 2;
      if (d > 260 ** 2) continue;
      if (d < near) { second = first; next = near; first = r; near = d; }
      else if (d < next) { second = r; next = d; }
    }
    if (!second) return;
    const flank = high === -low ? rec.side : high < -low ? 1 : -1;
    const nx = -fz * flank, nz = fx * flank;
    const x = s[i] + fx * 22 + nx * 48, z = s[i + 1] + fz * 22 + nz * 48;
    if ((x - origin.x) ** 2 + (z - origin.z) ** 2 > 150 ** 2) return;
    const post = { x, z, nx, nz };
    // Two staggered runs through the outside shoulder. The second is free
    // as soon as the lead crosses the plane, breaks off or leaves the cast.
    const screen = { anchor: rec, doctrineId: rec.arch.doctrineId, post, first, second, fx, fz,
      through: { x: x + fx * 72 + nx * 48, z: z + fz * 72 + nz * 48 },
      wait: { x: x - fx * 85 + nx * 56, z: z - fz * 85 + nz * 56 } };
    this.screens.set(rec.wing, screen);
    rec.screenPost = post;
  }

  _updateScreens(ctx, player, tick, gripped) {
    for (const [wing, screen] of this.screens) {
      const { anchor, first, second, post, fx, fz } = screen;
      const lost = this.records.get(anchor.id) !== anchor;
      const broken = lost && (anchor.entity.alive === false || gripped === anchor.entity
        || anchor.entity.occupantGeneration !== anchor.generation);
      if (lost || !player || anchor.wing !== wing || this.flightSum[anchor.flight * 5 + 4] < 2
          || (anchor.phase !== PACK_PHASE.WINDUP && anchor.phase !== PACK_PHASE.STRIKE)) {
        if (broken) {
          this.brokenScreens.set(anchor.entity, anchor.generation);
          for (const escort of [first, second]) {
            if (this.records.get(escort.id) !== escort || escort.wing !== wing || escort.phase !== PACK_PHASE.APPROACH) continue;
            const side = escort === first ? 108 : -108;
            escort.peel = { x: post.x - fx * 65 + post.nx * side, z: post.z - fz * 65 + post.nz * side,
              until: tick + Math.floor(escort.arch.recoverTicks / 2) };
          }
        }
        this._endScreen(ctx, wing, screen, tick, player, broken);
      } else if (screen.wait) {
        const p = first.entity.pos;
        if (this.records.get(first.id) !== first || first.wing !== wing || first.phase === PACK_PHASE.RECOVER
            || (p.x - post.x) * fx + (p.z - post.z) * fz >= 0) screen.wait = null;
      }
    }
  }

  _endScreen(ctx, wing, screen, tick, player, broken) {
    const { anchor, post } = screen;
    this.screens.delete(wing);
    anchor.screenPost = null;
    ctx.bus?.emit('ai:doctrinePhase', {
      entityId: anchor.id, sourceGeneration: anchor.generation, targetId: player?.id,
      doctrineId: screen.doctrineId, phase: broken ? 'screen_broken' : 'screen_release',
      tick, fireWindow: false, screenPost: post,
    });
  }

  _beginWindup(ctx, rec, tick, player) {
    this._setPhase(ctx, rec, PACK_PHASE.WINDUP, tick, player);
    announcePackWindup(ctx.bus, rec, tick, player);
  }

  _setPhase(ctx, rec, phase, tick, player) {
    if (rec.phase === phase) return;
    if (rec.screenPost && phase === PACK_PHASE.RECOVER) {
      this._endScreen(ctx, rec.wing, this.screens.get(rec.wing), tick, player, false);
    }
    if (rec.pass && (phase === PACK_PHASE.RECOVER || phase === PACK_PHASE.APPROACH)) {
      rec.pass.slot = -1;
      rec.pass.exitSide = 0;
    }
    rec.phase = phase;
    rec.phaseTick = tick;
    if (phase === PACK_PHASE.WINDUP) rec.cycle += 1;
    const arch = rec.arch;
    const doctrineId = rec.entity.data.ai.combatDoctrineId || arch.doctrineId;
    const name = phase === PACK_PHASE.WINDUP ? arch.windupPhase
      : phase === PACK_PHASE.STRIKE ? (PACK_FIRE_PHASE_BY_DOCTRINE[doctrineId] || arch.strikePhase)
        : phase === PACK_PHASE.RECOVER ? (arch.attack === 'ram_fuse' ? 'breakaway' : RECOVER_PHASE_NAME) : APPROACH_PHASE_NAME;
    announcePackPhase(ctx.bus, rec, tick, player, doctrineId, name, phase === PACK_PHASE.STRIKE);
  }

  /** A slot on a ring around the predicted player: the unit's own bearing, spread by flight. */
  _ringSlot(rec, cx, cz, ex, ez, ring, flight, stand = null) {
    let ang;
    if (flight >= 0) {
      const fs = this.flightSum;
      const fb = Math.atan2(fs[flight * 5 + 1] - cz, fs[flight * 5] - cx);
      ang = fb + (rec.hash - 0.5) * 1.1;
    } else {
      const bx = ex - cx, bz = ez - cz;
      const length = Math.sqrt(bx * bx + bz * bz) || 1;
      ang = Math.atan2(bz / length, bx / length);
    }
    // A Swarm ring is as wide and as tall as the glass, not round.
    const ux = Math.cos(ang), uz = Math.sin(ang);
    if (stand) ring = ring / rec.arch.ringWU * pairRadius(ux, uz, stand);
    const tx = cx + ux * ring; const tz = cz + uz * ring;
    const out = this._slot || (this._slot = { x: 0, z: 0 });
    out.x = tx - ex; out.z = tz - ez;
    return out;
  }

  _nearestFlightCentre(ex, ez) {
    const fs = this.flightSum;
    let best = -1; let bestD = 700 * 700;
    for (let f = 0; f < this.flightCount; f++) {
      if (fs[f * 5 + 4] < 3) continue;
      const dx = fs[f * 5] - ex; const dz = fs[f * 5 + 1] - ez;
      const d = dx * dx + dz * dz;
      if (d < bestD) { bestD = d; best = f; }
    }
    return best * 5;
  }

  // Gather the normal, approach limit and brake decision while the live
  // obstacle is in hand. A later change of direction needs only the packed
  // limits, applied in shortlist order so successive projections still match.
  _steerHazards(rec, tick, ex, ez, evx, evz, radius, speed, holdGap, top, machine, crossing) {
    if (!rec.hzCount) {
      this.surfaceLength = 0;
      rec.brakeForSurface = false;
      return Infinity;
    }
    const { hz, hzBodies, arch } = rec;
    const useVelocity = arch.useDoctrine;
    const brace = useVelocity && rec.phase !== PACK_PHASE.STRIKE;
    const reach = Math.max(1, Math.min(holdGap, Math.max(speed, Math.sqrt(evx * evx + evz * evz)) * 1.2));
    const berth = holdGap < Infinity ? HOLD_CLEARANCE : HAZARD_CLEARANCE;
    const surface = this.surfaceLimits;
    let length = 0, brake = false, ttc = Infinity;
    for (let k = 0; k < rec.hzCount; k++) {
      const body = hzBodies[k];
      const i = k * 3;
      if (rec.hzTick !== tick) {
        // A gate may have opened or a rock moved between shortlist refreshes.
        if (!body || body.alive === false || !body.pos || body.collides === false) {
          hzBodies[k] = null;
          continue;
        }
        const pos = body.pos, data = body.data;
        const box = data && (data.foundryHallBox || data.levelSolidBox);
        hz[i] = box ? clamp(ex, pos.x - box.hx, pos.x + box.hx) : pos.x;
        hz[i + 1] = box ? clamp(ez, pos.z - box.hz, pos.z + box.hz) : pos.z;
      }
      const ox = hz[i] - ex, oz = hz[i + 1] - ez, r = hz[i + 2];
      const skin = r + radius;
      const d2 = ox * ox + oz * oz;
      const type = arch.pairs && r <= LOOSE_RADIUS_WU && body.type;
      const loose = type === 'prop' || type === 'asteroid';
      const brush = loose && !useVelocity && !body.data?.foundryHallBox && !body.data?.levelSolidBox;
      // A light crate or a wreck lying still is no wall to a pack ship: it closes no direction and asks
      // for no brake, or a few of them in a row hold the whole pack off a pilot behind them. Rocks stay
      // something to fly round: a pack that ploughs them heaps cover round the pilot it came to shoot.
      const looseWreck = type === 'wreck' && (!useVelocity || (arch.doctrineId === 'brawler_commit'
        && arch.dodgeTier === 'heavy' && freeWreck(this.cast, body)));
      const lying = ((brush && type === 'prop') || looseWreck) && lyingStill(body);
      // A checked passage already clears the hull and surface radius. Two
      // more safety margins would close the lane between adjacent stacks.
      const extra = brush ? -LOOSE_BRUSH_WU : loose || type === 'wreck' ? HOLD_CLEARANCE
        : machine && body.data?.foundryHallPiece === 'obstacle' && !body.data.roomDynamic ? 0 : berth;
      const velocity = useVelocity && body.vel;
      const vx = velocity ? velocity.x : 0, vz = velocity ? velocity.z : 0;
      if (!lying) {
        const t = writeSweptCircleDanger(this.danger, ox, oz, d2, skin + extra, reach,
          evx - (vx || 0), evz - (vz || 0), arch.danger.hazard);
        if (t < ttc) ttc = t;
      }
      const watch = SURFACE_WATCH_WU + skin;
      if (type === 'wreck' || d2 > watch * watch) continue;
      // Two machine corners can brake a Wasp from opposite sides of a clear
      // passage. Keep the brake if either its momentum or its route clips one.
      if (crossing && clearsMachine(body, ex, ez, evx * AVOID_HORIZON_S, evz * AVOID_HORIZON_S,
        crossing, radius + SURFACE_MARGIN_WU)) continue;
      const nd = Math.sqrt(d2) || 1;
      const nx = ox / nd, nz = oz / nd;
      const gap = nd - r - radius;
      const allowed = Math.min(top, (brush ? LOOSE_TOUCH_SPEED : SURFACE_TOUCH_SPEED)
        + Math.sqrt(2 * SURFACE_DECEL * Math.max(0, gap - (brush ? 0 : SURFACE_MARGIN_WU))));
      surface[length++] = nx;
      surface[length++] = nz;
      surface[length++] = allowed;
      const incoming = brace && velocity ? Math.min(0, vx * nx + vz * nz) : 0;
      if (evx * nx + evz * nz - incoming > allowed + 10) brake = true;
    }
    this.surfaceLength = length;
    rec.brakeForSurface = brake;
    return ttc;
  }

  // One narrow phase over the packed pose columns. The old radius query
  // computed each distance twice and fetched live entities for every pair.
  _avoidShips(rec, ex, ez, evx, evz, radius, danger) {
    // Reuse only the ordered row numbers. The observer's unrounded bounds can
    // cross a cell edge while its centre stays put. All motion stays live below.
    const x0 = ex - NEIGHBOR_WU, x1 = ex + NEIGHBOR_WU;
    const z0 = ez - NEIGHBOR_WU, z1 = ez + NEIGHBOR_WU;
    const cell = this.shipGrid.cellSize;
    const left = Math.floor(x0 / cell), right = Math.floor(x1 / cell);
    const top = Math.floor(z0 / cell), bottom = Math.floor(z1 / cell);
    // A formation shares ordered CSR rows when the entire search window
    // matches. Bound the cache independently of pilot count. Collisions
    // merely refill a slot, never change which neighbors it contains.
    const slot = (left * 11 + top * 27 + (right - left) * 19 + (bottom - top) * 7) & 63;
    const view = this.neighborWindows[slot] ??= {};
    if (view.version !== this.shipGridVersion || view.left !== left || view.right !== right
        || view.top !== top || view.bottom !== bottom) {
      if (!view.rows || view.rows.length < this.shipGrid.count) view.rows = new Int32Array(this.cap);
      view.count = this.shipGrid.queryBounds(x0, z0, x1, z1, view.rows);
      view.version = this.shipGridVersion;
      view.left = left; view.right = right; view.top = top; view.bottom = bottom;
    }
    const scratch = view.rows, n = view.count;
    for (let i = 0; i < n; i++) {
      const j = scratch[i];
      if (j === rec.slotIndex) continue;
      const ox = this.px[j] - ex, oz = this.pz[j] - ez;
      const d2 = ox * ox + oz * oz;
      if (!(d2 < NEIGHBOR_WU * NEIGHBOR_WU && d2 > 1e-6)) continue;
      const pilot = j === this.playerRow;
      const mate = !pilot && this.mate[j];
      const skin = radius + this.rad[j];
      const clear = skin + (pilot ? (rec.phase === PACK_PHASE.STRIKE ? 14 : 60)
        : mate ? rec.arch.separationWU * 0.5 : 30);
      if (d2 < clear * clear) {
        const od = Math.sqrt(d2);
        writeDanger(danger, ox / od, oz / od, 0.55 + 0.45 * (1 - od / clear), 1.0);
      }
      // Reciprocal avoidance shades the predicted crossing, not the present bearing.
      const rvx = this.vx[j] - evx, rvz = this.vz[j] - evz;
      const rv2 = rvx * rvx + rvz * rvz;
      if (rv2 <= 1) continue;
      const tca = -(ox * rvx + oz * rvz) / rv2;
      if (!(tca > 0 && tca < AVOID_HORIZON_S)) continue;
      const cx = ox + rvx * tca, cz = oz + rvz * tca;
      const need = skin + (pilot ? 10 : 12);
      if (cx * cx + cz * cz >= need * need) continue;
      const fx = ox + this.vx[j] * tca, fz = oz + this.vz[j] * tca;
      const fl = Math.sqrt(fx * fx + fz * fz) || 1;
      const urgency = (1 - tca / AVOID_HORIZON_S) * (mate ? 0.5 : 0.8);
      writeDanger(danger, fx / fl, fz / fl, urgency, 0.7);
    }
  }

  _dodge(rec, tick, ex, ez, radius, danger, interest) {
    const arch = rec.arch;
    if (tick < rec.dodgeUntil) {
      favorOpenShoulder(rec, danger);
      writeInterest(interest, rec.dodgeX, rec.dodgeZ, 2.2, 0);
      return;
    }
    let threat = null, soonest = Infinity;
    for (const b of rec.incoming) {
      const ox = b.pos.x - ex; const oz = b.pos.z - ez;
      const rvx = b.vel.x; const rvz = b.vel.z;
      const rv2 = rvx * rvx + rvz * rvz;
      const tca = -(ox * rvx + oz * rvz) / rv2;
      if (!(tca > 0 && tca < DODGE_LOOKAHEAD)) continue;
      const mx = ox + rvx * tca; const mz = oz + rvz * tca;
      const miss = Math.sqrt(mx * mx + mz * mz);
      const need = radius + finite(b.radius, 12) + DODGE_CLEARANCE;
      if (miss > need) continue;
      // Its path is danger whether or not we dodge yet.
      const rl = Math.sqrt(rv2);
      writeDanger(danger, -rvx / rl, -rvz / rl, 0.5, 0.5);
      if (tick < rec.dodgeCooldownUntil || tca >= soonest) continue;
      threat = b;
      soonest = tca;
    }
    if (!threat) { rec.dodgeArmTick = -1; rec.dodgeBodyId = null; return; }
    if (rec.dodgeBodyId !== threat.id || rec.dodgeGeneration !== threat.occupantGeneration) {
      rec.dodgeBodyId = threat.id;
      rec.dodgeGeneration = threat.occupantGeneration;
      rec.dodgeArmTick = tick;
      const speed = Math.hypot(threat.vel.x, threat.vel.z);
      const nx = -threat.vel.z / speed, nz = threat.vel.x / speed;
      const across = (threat.pos.x - ex) * nx + (threat.pos.z - ez) * nz;
      const side = Math.abs(across) < 0.5 ? rec.side : across > 0 ? -1 : 1;
      rec.dodgeX = nx * side; rec.dodgeZ = nz * side;
    }
    // A near tie keeps the shoulder chosen at first sight. Real cover
    // can still close that door right up to closest approach.
    favorOpenShoulder(rec, danger);
    if (tick - rec.dodgeArmTick < (DODGE_WINDUP_TICKS[arch.dodgeTier] || 18)) return;
    rec.dodgeUntil = tick + Math.max(6, Math.ceil(soonest * 60));
    rec.dodgeBodyId = null;
    rec.dodgeArmTick = -1;
    rec.dodgeCooldownUntil = tick + (DODGE_COOLDOWN_TICKS[arch.dodgeTier] || 120);
    writeInterest(interest, rec.dodgeX, rec.dodgeZ, 2.2, 0);
  }

}

/** Where to aim a run at speed `s` to meet a target moving at (vx, vz). Falls back to lead 1 s. */
export function intercept(ex, ez, tx, tz, vx, vz, s) {
  const rx = tx - ex; const rz = tz - ez;
  const a = vx * vx + vz * vz - s * s;
  const b = 2 * (rx * vx + rz * vz);
  const c = rx * rx + rz * rz;
  let t = 1;
  if (Math.abs(a) < 1e-6) t = b !== 0 ? -c / b : 1;
  else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const sq = Math.sqrt(disc);
      const t1 = (-b - sq) / (2 * a); const t2 = (-b + sq) / (2 * a);
      t = Math.min(t1 > 0 ? t1 : Infinity, t2 > 0 ? t2 : Infinity);
      if (!Number.isFinite(t)) t = 1;
    }
  }
  t = clamp(t, 0, 2.5);
  const out = INTERCEPT_OUT;
  out.x = tx + vx * t; out.z = tz + vz * t;
  return out;
}
const INTERCEPT_OUT = { x: 0, z: 0 };

function lockRunBearing(rec, ex, ez, px, pz, pvx, pvz, speed, laneX, laneZ) {
  const ip = intercept(ex, ez, px, pz, pvx, pvz, speed);
  const x = ip.x + laneX - ex, z = ip.z + laneZ - ez;
  const len = Math.sqrt(x * x + z * z) || 1;
  rec.strikeX = x / len; rec.strikeZ = z / len;
}

// Something a hull can shove, and not on its way anywhere. A fixed or heavy one is a wall however small.
function canShoulder(b) {
  return (b.type === 'prop' || b.type === 'wreck') && b.radius <= LOOSE_RADIUS_WU && lyingStill(b);
}

function lyingStill(b) {
  if (!isDynamicPhysicsBodyEntity(b) || !((b.physicsBody?.mass ?? b.mass) <= LOOSE_SHOVE_MASS)) return false;
  const v = b.vel;
  return !v || v.x * v.x + v.z * v.z < LOOSE_LYING_SPEED * LOOSE_LYING_SPEED;
}

// A Bruiser can shoulder a little stationary wreck out of a doorway. The
// solver still moves both bodies. A load under control is never loose cover.
function freeWreck(cast, body) {
  if (!cast.world || body.physicsBody === false || body._haul || body.data?.craneHeld) return false;
  if (cast.gripId === body.id && (cast.gripGeneration == null || cast.gripGeneration === body.occupantGeneration)) return false;
  return !pilotPowerHolds(cast.world, body);
}

function hazardRadius(b, box, pilot) {
  if (b.type === 'pickup' || b.type === 'fieldEmitter' || b.type === 'fx') return 0;
  if (box) {
    // The pilot inside a curved hull's bounds proves there is open space.
    if (pilot && Math.abs(pilot.x - b.pos.x) < box.hx && Math.abs(pilot.z - b.pos.z) < box.hz) return 0;
    return BOX_SURFACE_RADIUS;
  }
  const r = steeringRadius(b);
  return r < 6 ? 0 : r;
}

// Surface time and direction costs live in the same sweep.
// Fixed solids steer on their measured skin (the same rule aiPorts' sensor frame uses); dynamic
// bodies on their gameplay radius. Cached per entity object.
const STEER_RADIUS_CACHE = new WeakMap();
function steeringRadius(b) {
  if (isDynamicPhysicsBodyEntity(b)) return finite(b.radius, 0);
  const cached = STEER_RADIUS_CACHE.get(b);
  if (cached && cached.radius === b.radius) return cached.value;
  const value = Math.max(finite(b.radius, 0), finite(modelTruthPlanarRadius(b), 0));
  STEER_RADIUS_CACHE.set(b, { radius: b.radius, value });
  return value;
}

function normalizeRoster(value, freezeResults = true) {
  if (!Array.isArray(value)) throw new TypeError('ports.roster.listSquads() must return an array');
  if (value[NORMALIZED_ROSTER_FLAG] === true) return value;
  const freeze = resultFreezer(freezeResults);
  const squads = value.map((squad, squadIndex) => {
    if (!squad || squad.id == null) throw new TypeError(`squad ${squadIndex} requires id`);
    if (!Array.isArray(squad.members) || squad.members.length === 0) throw new TypeError(`squad ${squad.id} requires members`);
    const members = squad.members.map((member, memberIndex) => {
      const normalized = (member != null && typeof member === 'object') ? member : { id: member };
      if (normalized.id == null) throw new TypeError(`squad ${squad.id} member ${memberIndex} requires id`);
      return freeze({
        id: normalized.id,
        preferredRole: normalized.preferredRole || null,
        capabilities: freeze(Array.isArray(normalized.capabilities) ? [...new Set(normalized.capabilities)].sort() : []),
        combatDoctrineId: normalizeCombatDoctrineId(normalized.combatDoctrineId),
        factionBehavior: normalizeFactionBehaviorProfile(normalized.factionBehavior),
        team: normalized.team,
        alive: normalized.alive !== false,
        pos: normalized.pos || null,
        passive: normalized.passive === true,
        playerId: normalized.playerId,
        playerTeam: normalized.playerTeam,
        authorityOrigin: normalized.authorityOrigin || null,
        authorityRadius: positive(normalized.authorityRadius, TABLE_AI_AUTHORITY_WU),
        activity: normalized.activity || null,
      });
    });
    return freeze({
      id: squad.id,
      doctrine: squad.doctrine || 'balanced',
      faction: squad.faction || 'unknown',
      formation: squad.formation || 'wedge',
      formationSpacing: positive(squad.formationSpacing, 72),
      formationBound: positive(squad.formationBound, 170),
      factionBehavior: normalizeFactionBehaviorProfile(squad.factionBehavior),
      members: freeze(members),
    });
  });
  return sortRosterRows(squads);
}

function sortRosterRows(rows, decisions = false, keys = null) {
  if (rows.length < 2) return rows;
  if (!keys) {
    keys = new Map();
    for (const row of rows) keys.set(row, stableId(decisions ? row?.entityId : row.id));
  }
  return rows.sort((a, b) => {
    const ak = keys.get(a), bk = keys.get(b);
    // Roster ports use locale order. Frozen decision records use code-unit order.
    return decisions ? (ak < bk ? -1 : ak > bk ? 1 : 0) : ak.localeCompare(bk);
  });
}

const FAR_DOCTRINE_WU = 1200;
const FAR_DOCTRINE_WU_SQ = FAR_DOCTRINE_WU * FAR_DOCTRINE_WU;

// Urgent decide triggers (planFighters): events whose reaction must land on this exact tick
// instead of waiting out the pilot's hash-staggered cadence. Shot timing and warnings stay
// exact because the tell expiry and the lit fuse force the decide that consumes them.
function decideUrgentNow(rec, state, ctx, tick) {
  const arch = rec.arch;
  const e = rec.entity;
  if (arch.attack === 'ram_fuse' && rec.phase === PACK_PHASE.WINDUP) return true;
  if (!arch.useDoctrine && rec.phase === PACK_PHASE.WINDUP && tick - rec.phaseTick >= packTellTicks(arch)) return true;
  if (arch.attack === 'ram_fuse' && (e.data?.detonatorLineRelease || ctx?.isLineDart?.(e))) return true;
  if (arch.useDoctrine) {
    const targetId = rec.fire?.combatDoctrine?.targetId;
    if (targetId != null) {
      const live = state.entities?.get(targetId);
      if (!live || live.alive === false || live !== rec.target || live.occupantGeneration !== rec.targetGeneration) return true;
    }
  }
  return false;
}

function doctrineRefreshDue(member, tick, farOrigin = null, fromTick = tick, period = DOCTRINE_REFRESH_TICKS) {
  const id = member.id;
  let bucket = 0;
  if (typeof id === 'number' && Number.isFinite(id)) {
    bucket = Math.abs(Math.floor(id)) % period;
  } else {
    const text = stableId(id);
    let hash = 2166136261;
    for (let index = 0; index < text.length; index++) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 16777619) >>> 0;
    }
    bucket = hash % period;
  }
  // Most pilots are off-slot. Read their pose and test distance only on a possible turn.
  const from = Number.isFinite(fromTick) && fromTick < tick ? Math.max(fromTick, tick - period * 2 + 1) : tick;
  const firstSlot = from + (bucket + period - from % period) % period;
  if (firstSlot > tick) return false;
  let far = false;
  if (farOrigin) {
    const pos = member.pos || (member.self && member.self.pos);
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
      const dx = pos.x - farOrigin.x, dz = pos.z - farOrigin.z;
      far = dx * dx + dz * dz > FAR_DOCTRINE_WU_SQ;
    }
  }
  // Due when this hull's slot tick (tick % period === bucket, and for a far hull only on
  // alternate two-period windows) fell anywhere in (last think, this think]. A brain that thinks
  // every tick sees a one-tick window, which is exactly the original per-tick test. The period
  // is 3 for a brain pinned at the legacy cadence and the production think interval (6).
  for (let t = firstSlot; t <= tick; t += period) {
    if (!far || (Math.floor(t / (period * 2)) & 1) === (bucket & 1)) return true;
  }
  return false;
}

function memberRefreshDue(gate, member, tick, activeMembers, player, farOrigin, fromTick, period) {
  // Only the rotating non-doctrine batch uses the sleep gate. Check it in the sensor pass,
  // after fresh spawns and urgent interrupts, instead of scanning every ship to filter a set.
  // Both roster producers normalize doctrine IDs before publishing a row.
  if (member.combatDoctrineId != null) return doctrineRefreshDue(member, tick, farOrigin, fromTick, period);
  if (!activeMembers.has(member.id)) return false;
  const { owner, options } = gate;
  owner.id = member.id;
  owner.team = member.team;
  owner.alive = member.alive;
  owner.pos = member.pos || member.self?.pos || null;
  owner.ai.passive = member.passive;
  owner.activity = member.activity;
  options.playerId = member.playerId ?? player?.id;
  options.playerTeam = member.playerTeam ?? player?.team;
  options.origin = member.authorityOrigin || player?.pos || null;
  options.authorityRadius = positive(member.authorityRadius, TABLE_AI_AUTHORITY_WU);
  return shouldOwnerThink(tick, owner, options);
}

function normalizeOptionalPositiveInt(value) {
  if (value === undefined || value === null) return null;
  return normalizePositiveInt(value, null);
}

function normalizePositiveInt(value, fallback) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(1, Math.floor(value));
}

function traceForLayer(trace, layer) {
  if (!trace || !trace.enabled) return null;
  if (trace.layers && !trace.layers.has(layer)) return null;
  return trace;
}
