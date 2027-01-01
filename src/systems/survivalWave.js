// Survival wave owner (PQ-133 / CRU-012 + CRU-013).
//
// Turns the pure plan from survivalWavePlanner into live hostiles, then reports when the wave is
// resolved. Two rules shape the whole file:
//
//   * Spawning goes through spawnBudget and makeEnemySpawnSpec only (see waveMaterialization.js).
//     A batch that the cap refuses is still DISPATCHED — waiting on bodies the cap will never
//     allow would strand the player in `active` forever with nothing to shoot.
//   * `run:waveCleared` is bookkeeping over THIS wave's own admitted ids. A member resolves on
//     its entity:killed receipt; entity:destroyed stays the backstop for bodies removed without
//     dying (sweeps, carry-overs gone stale). A corpse that lingers as a wreck — or a member
//     whose destroy receipt never arrives — cannot hold its wave open, and a recycled id cannot
//     drop the live body that now carries it. It is never "are there any hostiles left in the
//     sector?" — no phase is inferred from an entity scan (§27.3).
//
// Never writes state.run (runSession is the sole writer) and never touches campaign economy.

import { mulberry32 } from '../core/rng.js';
import { bigSwarmOn } from '../core/bigSwarmFlag.js';
import { LIGHT_ARC, LIGHT_KIND_IDS, waveLightCount } from '../data/lightKinds.js';
import { lightBeatAt, lightEncounterFor } from '../data/lightEncounters.js';
import { activeSwarmSpaceLevel } from './swarmSpaceLevelRuntime.js';
import { swarmRosterFor } from '../data/swarmMode.js';
import { plannedSwarmCourse, swarmCourseFor } from '../data/swarmCourse.js';
import { liveSurvivalRun, WAVE_CLEARED_SEAM } from '../core/runState.js';
import {
  SWARM_SPAWN_RETRY_TICKS,
  findSwarmArrival,
  foundryBoostCrossing,
  foundryBoostObstructed,
  foundryUnderWay,
  foundryLightSeats,
  noteSwarmPilotAction,
  swarmPilotIsActing,
} from './swarmSafety.js';
import { catalogQuestionIssues } from '../data/survivalWaves.js';
import { WAVE_30_FINALE_ENEMY_ID, WAVE_30_SYSTEM_EVENT } from '../data/survivalActs.js';
import { arenaBossIdentityFor } from '../data/arenaBossIdentities.js';
import { bossFightId, stampBoss } from './capitalBossRecord.js';
import { CAPITAL_BOSS_ENCOUNTER_ID } from '../data/encounters/capital-boss.js';
import {
  SWARM_BOSS_ENEMY_ID,
  SWARM_GATE_FLARE_S,
  SWARM_LAST_THREE_DOCTRINE,
  SWARM_LAST_THREE_MAX,
  SWARM_LAST_THREE_OFFSCREEN_WU,
  SWARM_REINFORCE_BATCH,
  SWARM_REINFORCE_SURGE_MAX,
  SWARM_RULESET,
  SWARM_WAVE_DURATION_TICKS,
  expireSwarmPressureHold,
  pickSwarmArchetype,
  resetSwarmPressureState,
  swarmCatalogIssues,
  swarmGateFor,
  swarmLevel,
  swarmPressureAt,
  swarmPressureIsHolding,
  swarmPressureSuppressing,
  swarmReinforceCount,
  swarmStreamSeed,
  tickSwarmPressureHold,
} from '../data/swarmMode.js';
import { validateCombatChoreography } from '../presentation/combatChoreography.js';
import {
  CIRCUIT_DEFEND_AIM_TICKS,
  CIRCUIT_DEFEND_PURSE_CUT,
  CIRCUIT_ESCORT_LANE,
  CIRCUIT_ESCORT_PURSE_CUT,
  CIRCUIT_ESCORT_SPEED,
  CIRCUIT_VIEW_AHEAD,
} from './survivalCircuit.js';
import {
  SURVIVAL_COHORT_TAG,
  SURVIVAL_SPAWN_DISTANCE,
  levelForWave,
  materializeWaveBatch,
} from './waveMaterialization.js';
import { SWARM_THREAT_MARK_SCALE } from '../data/swarmThreatMark.js';
import { turretLossCount } from '../combat/turretSubsystems.js';
import { playerTetherLink } from '../combat/attachments.js';
import { pilotJustThrew, pilotPowerHolds } from '../combat/haulState.js';
import { isRecovering, isTumbling } from '../combat/tumbleStatus.js';
import { activeFoundryHall, pilotReach } from './foundryHallRuntime.js';
import { LAGRANGE_ARENA_ID, lagrangeStarBusy } from './lagrangeCrucible.js';
import {
  foundryHallContains, foundryHallEnclosed, foundryHallOnFreightStrip, foundryHallOnPartition, foundryHallRoute,
  rankFoundryDoors,
} from '../data/foundryHall.js';
import { foundryLevelOf, foundryStageAt } from '../data/foundryStages.js';
import { ringFoundryGate } from '../data/foundryStageCast.js';
import {
  clearLetGo, foundryEndingOf, foundryFlownThrough, foundryWallDown, hurryNextPack, letGo, nobodyToFight, sendFoundryTrain,
  ticksWithNobody,
} from './foundryEndings.js';
import { setEntityDoctrine } from '../ai/doctrine.js';
import { breakSwarmGuard } from '../ai/swarmSpecialistRuntime.js';
import { requestActivityReclassify } from '../world/activityAdmission.js';

/** The light swarm draws its own seeded stream, clear of the ship stream's indices. */
const LIGHT_STREAM = 5000;
/** An authored crowd's arrival keeps this far off the room's edge, star and planet, and turns this way to find room. */
const LIGHT_SPOT_MARGIN = 60;
const LIGHT_SPOT_TURNS = Object.freeze([0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5].map((n) => n * Math.PI / 6));

export const SURVIVAL_WAVE_OWNER_PREFIX = 'survival-wave:';
// The retired Gauntlet's wave-30 Regent fight id. Nothing in the Swarm mints it any more; the
// boss record still names it so an old fight record keeps its stamp.
export const GAUNTLET_REGENT_FIGHT_ID = bossFightId('gauntlet', WAVE_30_SYSTEM_EVENT.wave);

// Three rooted sacs, ahead of the ship, with the far edge inside the swarm picture.
const CIRCUIT_NODE_SPOTS = Object.freeze([
  Object.freeze({ x: -38, z: 86 }),
  Object.freeze({ x: 0, z: 108 }),
  Object.freeze({ x: 40, z: 88 }),
]);

// A core that fell outside the picture is brought forward onto one of these spots.
const CIRCUIT_CORE_SPOTS = Object.freeze([
  Object.freeze({ x: -46, z: 64 }),
  Object.freeze({ x: -16, z: 92 }),
  Object.freeze({ x: 18, z: 90 }),
  Object.freeze({ x: 48, z: 66 }),
]);

/**
 * The opening lesson's pack hold is a ceiling, not a sentence. The tick the board has nothing
 * left to fight — the lone hull dead or disabled — the held schedule advances to this far out,
 * and the wave clock shrinks by the same shift, so the pack still gets its full minute measured
 * from its own arrival. A player who shoots the wasp waits one beat, not forty-five seconds.
 */
export const OPENING_LESSON_RELEASE_TICKS = 3 * 60;

// Re-exported so callers that already import the scale from the wave owner
// stay on the leaf in src/data/swarmThreatMark.js. Do not redeclare 1.12 here.
export { SWARM_THREAT_MARK_SCALE };
// After the lesson the pack arrives in readable groups, a breath apart, instead of the whole
// room landing on a new pilot inside one second.
const OPENING_ARRIVAL_WINDOW_TICKS = 8 * 60;
const OPENING_ARRIVAL_GAP_TICKS = 80;
/** C01-05 — a queued freight ride waits at most 30 s for a string before gating in. */
const SWARM_FREIGHT_RIDE_STALE_TICKS = 30 * 60;
// Swarm fire is not rationed (owner, 2026-11-20: "there just shouldn't be rules that only allow
// like 5 enemies to attack while the others are frozen"). Every cohort hull that can shoot,
// shoots; pressure is shaped by the cast and the tells, never by a shooter cap or arrival hold.
// A breath is SWARM_BREATH_TICKS of held stream; this window is more than two of them. A hold
// still suppressing owed work after it is not a breath — it is the D195 stall, and the owner
// lifts it rather than let a finite round starve on a quota nothing can deliver.
export const SWARM_STALL_RELEASE_TICKS = 9 * 60;

// PRI-11a — round one's opening beat: the authored three land alone, then the package the cast
// owes to the beat follows on a kill, a boost toward a crossing or obstacle, or this deadline. The first
// minute decides everything: the seven have to be in the picture and diving by second eight, and a
// pilot at boost is across the hall in three. The clock is `_elapsedSeconds()`, the file's own
// active-time read, so a paused sim spends nothing.
const SWARM_OPENING_BEAT_S = 1.5;
const FOUNDRY_START_POCKET_WU = 140;

// S7 — the reaver's pack call: the caller announces, then its Wasps ride the ordinary stream
// through a lit gate. 48 ticks (0.8 s) keeps the tell inside the sheet's 0.6 s floor.
const SWARM_PACK_CALL_LEAD_TICKS = 48;
// Called batches seed and gate off a namespace that can never collide with the plan schedule
// or the reinforcement stream's indices.
const SWARM_PACK_CALL_SEED_OFFSET = 0x4000;

/**
 * SWARM REINFORCEMENT (PQ-135).
 *
 * The arc names its batches up front. Swarm fills a finite round quota in paced groups,
 * maintaining concurrency until that quota has arrived. All survivors must be defeated;
 * then the player spends, refits or saves and explicitly starts the next round.
 * Both use materializeWaveBatch and the same physical enemy/weapon builders. Legacy timed
 * plans remain readable, but the current ruleset never ends a round over a living champion.
 */
/** A hull that can neither drive nor shoot, or that is flagged down, no longer fights. */
function memberDisabled(entity, combat) {
  if (!entity) return false;
  if (entity.alive === false) return true;
  if (entity.disabled === true || entity.data?.disabled === true || entity.data?.neutralized === true) return true;
  if (entity.flags && entity.flags.disabled === true) return true;
  if (entity.data && entity.data.ai && entity.data.ai.state === 'disabled') return true;
  if (combat && combat.capabilities
    && combat.capabilities.drive === false && combat.capabilities.weapon === false) return true;
  return false;
}

/**
 * The wave's roster. A Map that counts its own membership changes, so the per-tick census
 * knows whether the pack it counted is still the pack in the room.
 */
class CohortMap extends Map {
  constructor(entries) {
    super();
    this.rev = 0;
    if (entries) for (const [k, v] of entries) super.set(k, v);
  }
  set(key, value) { this.rev++; return super.set(key, value); }
  delete(key) { const had = super.delete(key); if (had) this.rev++; return had; }
  clear() { this.rev++; super.clear(); }
}

export function waveOwnerId(wave) {
  return `${SURVIVAL_WAVE_OWNER_PREFIX}${Number.isInteger(wave) ? wave : 0}`;
}

/**
 * One startup audit over every content catalog this system's pipeline consumes — arc wave
 * recipes plus the catalog-level ids they lean on (question props, role problems, endless
 * overlays — catalogQuestionIssues already runs catalogEnemyIdIssues internally), the swarm
 * roster + boss rotation, and the combat choreography grammars.
 *
 * These validators used to be test-only, so a typo'd enemyId survived until spawn time and
 * surfaced only as a silent wasp fallback from makeEnemySpawnSpec. init() runs this once on
 * the default route's system init and reports every issue. `opts.recipes` exists so the
 * focused test can drive the same collector over a deliberately broken recipe list.
 */
export function collectContentCatalogIssues(opts = {}) {
  const issues = [];
  const pushAll = (source, list) => {
    for (const item of list || []) {
      if (!item) continue;
      issues.push(typeof item === 'string'
        ? { source, path: '', message: item }
        : { source, path: item.path || '', message: item.message || String(item) });
    }
  };
  pushAll('survivalWaves', catalogQuestionIssues(opts.recipes));
  pushAll('swarmMode', swarmCatalogIssues());
  const choreography = validateCombatChoreography();
  if (choreography && choreography.ok === false) {
    pushAll('combatChoreography', choreography.issues);
  }
  return issues;
}

// The leash is the anti-hunt instrument: a cohort hull that stays outside its own fighting
// band for the whole grace window is not fighting — it is trailing a kiting pilot, circling a
// stale point, or parked in the stand-off band. The structural caps below keep large arenas
// readable; the per-hull preferred-range read below tightens them to the fight the hull owns.
const SWARM_STRAGGLER_LEASH_WU = 800;
const SWARM_STRAGGLER_GRACE_TICKS = 8 * 60;
// The order gets two seconds to bite. If the hull is still outside its fight — the measured
// round-six failure was a straight-line hunt pinned behind the Foundry partitions — the wave
// re-admits the body inside the arena rather than making the pilot walk the room.
const SWARM_STRAGGLER_PULL_TICKS = 2 * 60;
const SWARM_BOSS_PULL_TICKS = 22 * 60;
// FOUNDRY-HALL-1: the Foundry is a closed level 5200 x 4000 WU across. A stand-off hull parked
// across it (or behind a partition) is a hunt a stranger never finishes, so inside the level the
// leash is about one screen: past it with no contact for the grace window, the hull commits.
const SWARM_HALL_STRAGGLER_LEASH_WU = 450;
// The pack's last few lights kept their orbiting pursuit long after the round clock ran out, so a
// round with three wasps circling at 70 u/s stayed open for two more minutes (player-truth
// m6-active). Once the clock is spent they stop circling and commit to the pilot: a climax.
const SWARM_LAST_STAND_MAX = 3;
const SWARM_LAST_STAND_DOCTRINE = 'brawler_commit';
// Last-few hunt. The Foundry hall is 5,200 WU across; a tail of one to three Wasps can sit
// 1.8-2.4 km out behind a partition and turn the end of a round into a 20-40 s walk. When the
// round is down to three non-boss hulls and none has been inside this range for six seconds of
// sim time, they receive a real hunt order: close to their own engagement range at boost speed,
// then fight. The boss is exempt (the Maw's stall clock, capitalBossEncounters._stepMawStall, owns boss pressure).
const SWARM_HUNT_MAX = 3;
const SWARM_HUNT_RANGE_WU = 360;
const SWARM_HUNT_QUIET_TICKS = 6 * 60;
const SWARM_HUNT_REASON_PREFIX = 'swarm_hunt:';

function shapeSwarmMemberFire(entity) {
  if (!entity || entity.alive === false || !entity.pos || !entity.data?.ai) return;
  const ai = entity.data.ai;
  // A hive node is a rooted sac with no guns: it holds fire because it has nothing to fire.
  if (entity.data.circuitNode === true) {
    ai.swarmFireHeld = true;
    ai.roe = 'hold_fire';
    return;
  }
  // The threat rim follows this hull's current radius without changing its collision shape.
  const bodyR = Math.max(2, Number(entity.radius) || 2);
  entity.data.swarmMarkRadius = bodyR * SWARM_THREAT_MARK_SCALE;
  ai.swarmFireHeld = false;
}

function swarmStragglerLeashFor(entity, structuralLeash) {
  const activity = entity && entity.data && entity.data.ai && entity.data.ai.activity;
  const preferred = Number.isFinite(activity && activity.preferredRange) ? activity.preferredRange : 240;
  return Math.min(structuralLeash, Math.max(320, preferred + 120));
}

/**
 * A boss fights by its own score and keeps its own distance, so no hunt order touches it. The
 * Corsair Wing is five ordinary Corsairs whose trick is flying together: the last few are a tail
 * like any other, and come.
 */
function swarmBossHoldsOff(census, row) {
  return (row.bossId || row.dataBoss)
    && (row.entity?.data?.swarmBossWing == null || census.actionable > SWARM_HUNT_MAX);
}

// A shelved hull can have no local pilot contact. Both the tail hunt and
// the stray recovery wake it at this instant with the same reported track.
function wakeSwarmHunter(state, entity, reason, startedTick) {
  const data = entity.data;
  data.ai.swarmHunt = true;
  const wakeAt = Number.isFinite(state.simTime) ? state.simTime : Math.max(0, startedTick / 60);
  data.ai.nextEventAtT = wakeAt;
  data.nextEventAtT = wakeAt;
  setEntityDoctrine(entity, {
    activity: { kind: 'attack_run', reason, targetId: state.playerId, anchor: null, startedTick },
  });
  requestActivityReclassify(state, entity);
}

const _wayRound = { x: 0, z: 0 };

/**
 * A ship the pilot can neither shoot nor rope, however near it is: outside the Foundry's walls, or
 * with a partition or the shut gatehouse between them. A boss keeps its own entrance out of the
 * gatehouse, so only the outer walls count against it.
 */
function swarmMemberWalledOff(hall, entity, player, boss) {
  if (!hall) return false;
  if (!foundryHallEnclosed(hall, entity.pos.x, entity.pos.z)) return true;
  return !boss && foundryHallRoute(hall, entity.pos.x, entity.pos.z, player.pos.x, player.pos.z, _wayRound);
}

/** Shut off from the pilot by a standing wall, or out of the staged hall: it can never fly to him. */
function swarmMemberCutOff(hall, joined, entity) {
  return joined != null && !(foundryHallEnclosed(hall, entity.pos.x, entity.pos.z) && joined(entity.pos));
}

/** A ship cut off from the pilot comes in again as an arrival does, by a door on his side of the walls. */
function findSwarmReturnDoor(state, hall, entity, player) {
  for (const door of rankFoundryDoors(hall, player.pos, entity.pos)) {
    // The gatehouse opens only for a pack it has been told of.
    if (door.opening === true) continue;
    const seat = findSwarmArrival(state, entity.pos, Number.isFinite(entity.radius) ? entity.radius : 10,
      { ingress: true, foundryDoorId: door.id });
    if (seat) return seat;
  }
  return null;
}

function findSwarmStragglerPullSeat(state, entity, player, leash) {
  if (!entity || !entity.pos || !player || !player.pos) return null;
  const radius = Number.isFinite(entity.radius) ? entity.radius : 10;
  const hall = activeFoundryHall(state);
  const dx = entity.pos.x - player.pos.x;
  const dz = entity.pos.z - player.pos.z;
  const base = Math.abs(dx) + Math.abs(dz) > 1e-6 ? Math.atan2(dz, dx)
    : (Number(entity.id) || 0) * 2.399963229728653;
  const ring = Math.max(260, leash * 0.8);
  const inside = hall
    ? (pos) => foundryHallContains(hall, pos.x, pos.z, radius, 4)
      && !foundryHallOnFreightStrip(hall, pos.z, radius)
      && !foundryHallOnPartition(hall, pos.x, pos.z, radius + 4)
    : null;
  // Where walls stand, first a place with a straight way to the pilot, then any the search allows.
  const straight = hall?.walls
    ? (pos) => !foundryHallRoute(hall, pos.x, pos.z, player.pos.x, player.pos.z, _wayRound) : null;
  for (const require of straight ? [straight, null] : [null]) for (const offset of [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2,
    Math.PI * 3 / 4, -Math.PI * 3 / 4, Math.PI]) {
    const angle = base + offset;
    const proposed = {
      x: player.pos.x + Math.cos(angle) * ring,
      z: player.pos.z + Math.sin(angle) * ring,
    };
    const seat = findSwarmArrival(state, proposed, radius, {
      anchor: player.pos,
      clearance: 12,
      skipHallPieces: hall != null,
      inside,
      require,
    });
    if (seat) return seat;
  }
  return null;
}

// A hunt order may still be useful. Moving the hull would cut a live
// line, steal the rest of a throw, or move the target of the next shot.
// Read custody only on a recovery attempt, never per body per step.
function inSwarmFight(state, entity) {
  const line = playerTetherLink(state);
  if (line?.targetId === entity.id && (line.targetGeneration == null
    || line.targetGeneration === entity.occupantGeneration)) return true;
  if (pilotPowerHolds(state, entity)) return true;
  if (isTumbling(state, entity) || isRecovering(state, entity) || pilotJustThrew(state, entity)) return true;
  if (entity.data?.energisedBy === state.playerId && entity.data.energisedUntil > state.simTime) return true;
  const sinceHit = state.simTime - entity.lastDamageT;
  return sinceHit >= 0 && sinceHit < 4;
}

function relocateSwarmStraggler(entity, seat) {
  entity.pos.x = seat.x;
  entity.pos.z = seat.z;
  entity.pos.y = 0;
  if (entity.prevPos && typeof entity.prevPos.copy === 'function') entity.prevPos.copy(entity.pos);
  else entity.prevPos = { x: seat.x, y: 0, z: seat.z };
  entity.vel = entity.vel || { x: 0, y: 0, z: 0 };
  entity.vel.x = 0;
  entity.vel.y = 0;
  entity.vel.z = 0;
  entity.angVel = 0;
  entity.flags = entity.flags || {};
  entity.flags.noInterp = true;
}

function waveCircuitDescriptor(spec) {
  return spec ? { stage: spec.stage, localRound: spec.localRound, kind: spec.kind } : null;
}

function playerIsAlive(state) {
  if (!state || state.playerId == null || !state.entities || typeof state.entities.get !== 'function') {
    return false;
  }
  const player = state.entities.get(state.playerId);
  return !!(player && player.alive !== false);
}

const TRANSITIONAL_PHASES = new Set(['cleanup', 'wave_intro', 'arena_intro', 'draft', 'refit']);

export const survivalWave = {
  name: 'survivalWave',

  init(ctx) {
    this.destroy();
    this.state = ctx.state;
    this.bus = ctx.bus || null;
    this.helpers = ctx.helpers || null;
    this.ctx = ctx;
    this._unsubs = [];
    this._letGo = [];
    this._resetWave();
    this._owners = [];
    this._reportContentIssues();
    if (!this.bus || typeof this.bus.on !== 'function') return;
    this._unsubs.push(this.bus.on('run:wavePlanned', (p) => this._onWavePlanned(p)));
    this._unsubs.push(this.bus.on('run:waveStarted', (p) => this._onWaveStarted(p)));
    this._unsubs.push(this.bus.on('run:transitioned', (p) => this._onTransitioned(p)));
    this._unsubs.push(this.bus.on('run:ended', () => this._teardown()));
    this._unsubs.push(this.bus.on('entity:destroyed', (p) => this._onEntityDestroyed(p)));
    this._unsubs.push(this.bus.on('entity:killed', (p) => this._onEntityKilled(p)));
    // combat:damage is synchronous and runs before the lethal check.
    this._unsubs.push(this.bus.on('combat:damage', (p) => this._holdLessonHull(p)));
    this._unsubs.push(this.bus.on('light:killed', (p) => this._onLightKilled(p)));
    // C01-05 — a `rideFreight` schedule entry owes its bodies to the next freight string:
    // when one departs, its members are the arrival seats.
    this._unsubs.push(this.bus.on('freight:departed', (p) => this._onFreightDeparted(p)));
    // FB-024 — a capital score's wing members spawn through the score's own port, mid-wave and
    // outside the schedule. Joining them here keeps the cohort honest: they still have to be
    // defeated before the round clears, and their deaths resolve like any other member's.
    this._unsubs.push(this.bus.on('survivalWave:cohortJoined', (p) => this._onCohortJoined(p)));
    this._unsubs.push(this.bus.on('foundry:gateRung', (p) => this._onGateRung(p)));
  },

  destroy() {
    if (this._characterFightId) {
      this._emit('capitalBoss:detach', { fightId: this._characterFightId });
      this._characterFightId = null;
    }
    if (this._capitalFightId) {
      this._emit('capitalBoss:detach', { fightId: this._capitalFightId });
      this._capitalFightId = null;
    }
    for (const off of this._unsubs || []) if (typeof off === 'function') off();
    this._unsubs = [];
  },

  newGame() {
    this._teardown();
  },

  update() {
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    if (this._letGo?.length) clearLetGo(this.state, this.bus, this.helpers, this._letGo);
    // Across cleanup / introduction / auto-draft the clock is frozen, but an empty board is
    // still an emergency. Use the carried cohort and the current plan through the same
    // materializer so a sixty-second boundary cannot disable the refill.
    // SWARM-08 B5 — once a timed round has CLEARED, the refill stops: its survivors carry into
    // the next round and the armory between rounds must not quietly add bodies to them.
    if (this._swarm && !this._swarm.killTarget && this._plan && !this._cleared
      && TRANSITIONAL_PHASES.has(run.phase)) {
      this._reinforceSwarm(run, { emergencyOnly: true });
      return;
    }
    if (run.phase !== 'active') return;
    if (!this._active) return;

    this._cursor += 1;
    this._maybeReleaseOpeningLesson();
    this._updateOpeningBeat();
    this._flushStaleFreightQueue();
    if (this._stage) this._hurryStage();
    this._dispatchDue();
    this._shapeSwarmFire();
    this._reinforceSwarm(run);
    this._dispatchLight(run);
    this._countLight();
    this._sweepFlares();
    this._commitLastThree();
    this._commitStragglers();
    this._commitHunt();
    this._commitLastStand();
    this._swarmPackCalls();
    this._tickCircuitObjective();
    this._publishWaveProgress();
    this._checkCleared(run);
    this._watchSwarmStall();
  },

  // ---- receipts -------------------------------------------------------------

  _onWavePlanned(payload) {
    // The test flight has only the Brood cohort. No ship schedule or quota.
    if (this.state.run?.telemetry?.saucerFlight) return;
    const run = liveSurvivalRun(this.state);
    if (!run) return;
    const sourcePlan = payload && payload.plan;
    const course = plannedSwarmCourse(run, payload);
    if (sourcePlan?.waveId != null && !course) return;
    const plan = sourcePlan && { ...sourcePlan,
      swarm: sourcePlan.swarm ? { ...sourcePlan.swarm } : sourcePlan.swarm,
      schedule: Array.isArray(sourcePlan.schedule) ? sourcePlan.schedule.map(entry => ({ ...entry })) : sourcePlan.schedule,
    };
    if (!plan || plan.ok === false || !Array.isArray(plan.schedule)) return;
    const wave = Number.isInteger(payload.wave) ? payload.wave : run.wave;
    if (this._wave === wave && this._plan && (this._sourcePlan === sourcePlan || this._started)) return;
    const swarm = plan.swarm && typeof plan.swarm === 'object' ? plan.swarm : null;
    // A swarm wave INHERITS the survivors of the last one. They were never chased down, they still
    // hold their budget slots, and their deaths still count — so the new wave opens under the
    // pressure the old one left behind instead of in a room that was briefly empty.
    //
    // SWARM-08 B5 — a Circuit survive round is timed (no quota). Its survivors must also carry
    // INTO the following finite cohort round, which is the case a plain swarm never hit: carry
    // when the incoming round has no quota (as before) OR when the OUTGOING round had none.
    const incomingQuota = Number.isInteger(swarm && swarm.killTarget) && swarm.killTarget > 0;
    const outgoingTimed = !!this._swarm && !(Number.isInteger(this._swarm.killTarget) && this._swarm.killTarget > 0);
    const canCarry = !!swarm && !!this._swarm && (incomingQuota ? outgoingTimed : true);
    const carried = canCarry ? this._cohort : null;
    const carriedBosses = canCarry ? this._bossIds : null;
    // The new round owns these kills. Keep each ship's original life and
    // reward identity, and leave late corpses and recycled ids ineligible.
    if (carried?.size) {
      for (const [id, { entity }] of carried) {
        if (!entity?.alive || this.state.entities?.get(id) !== entity) continue;
        const data = entity.data;
        if (data?.runCohort === SURVIVAL_COHORT_TAG && data.runWave === this._wave) data.runWave = wave;
      }
    }
    this._resetWave();
    if (carried && carried.size > 0) this._cohort = carried;
    // Carried members are already admitted and occupied when the new round starts: they count
    // toward admission accounting exactly once, and their deaths still resolve the round.
    this._carriedAdmitted = carried ? carried.size : 0;
    // A boss that survived its own wave is still a boss. Carrying the ids keeps a later wave from
    // treating it as ordinary chaff if it is somehow still alive.
    if (carriedBosses && carriedBosses.size > 0) this._bossIds = carriedBosses;
    this._wave = wave;
    this._plan = plan;
    this._sourcePlan = sourcePlan;
    this._cast = course?.cast ?? null;
    // The chord is planted at planning time. Its delayed muscle belongs to that
    // physical room, not a new gate that follows every pilot sidestep.
    const roomPlayer = this.state?.entities?.get?.(this.state.playerId);
    if (swarm?.massGap && Number.isFinite(roomPlayer?.pos?.x)
      && Number.isFinite(roomPlayer?.pos?.z)) {
      this._massGapAnchor = { x: roomPlayer.pos.x, z: roomPlayer.pos.z };
    }
    if (swarm && swarm.circuit && typeof swarm.circuit === 'object') {
      swarm.circuit = {
        ...swarm.circuit,
        fill: 0,
        nodesMarked: 0,
        nodesDown: 0,
        commanderMarked: false,
        commanderDown: false,
      };
    }
    // The planned champion supplies the visible name. The existing arena-law trick
    // remains a gameplay override for compositional bosses that already carry one.
    if (swarm?.boss && swarm.bossTrickId && !swarm.bossScoreId) {
      const arenaTrick = arenaBossIdentityFor(run.arenaId, wave)?.trickId;
      if (arenaTrick) swarm.bossTrickId = arenaTrick;
    }
    this._swarm = swarm;
    // The staged Foundry: the stage this round's ships were dealt from.
    this._stage = swarm?.foundryStage ? foundryStageAt(foundryLevelOf(run), wave) : null;
    this._circuitCores = [];
    this._coresFound = 0;
    this._placeCircuitMark();
    this._pending = plan.schedule.map((entry, index) => ({ entry, index }));
    // A later Swarm wave opens the same way the first one does after its lesson: batch by batch,
    // a breath apart, so the escalation reads as packs arriving instead of one dump in 3 s.
    if (swarm && wave > 1 && !plan.openingLesson) this._spaceOpeningArrivals();
    // PRI-11a — the cast can owe part of the opening to the beat: the flag rides a
    // schedule entry, so the beat's whole law is which packages are still owed, never a
    // second ledger. It re-arms per wave through _resetWave — a Retry lands here with
    // a fresh retireToken before round 1 plans again.
    this._openingBeat = this._pending.some(
      (item) => item && item.entry && item.entry.afterOpeningBeat === true,
    )
      ? {
        wave,
        runToken: run && Number.isInteger(run.retireToken) ? run.retireToken : null,
      }
      : null;
    const rules = plan.completionRules || {};
    const roles = Array.isArray(rules.blockingRoles) ? rules.blockingRoles : [];
    this._blockingRoles = new Set(roles);
    if (swarm) {
      // A pressure hold is a breath between arrivals INSIDE one wave — never a lid on the next
      // wave's opening. Carried across the boundary its suppressed schedule keeps the census at
      // target, so the reservoir is never consulted and the hold cannot spend: the D195 freeze
      // arriving on purpose instead of late. The debt is what lawfully carries — expire the
      // clock, keep `holding`/`stored`/`killsSinceReinforce` on the books, and the new wave's
      // first real deficit pays the owed group through the ordinary spend. A hold the old wave
      // was not owed re-raises only if this wave earns the same air.
      expireSwarmPressureHold();
      const rulesDuration = Number.isInteger(rules.durationTicks) && rules.durationTicks > 0
        ? rules.durationTicks
        : 0;
      const swarmDuration = Number.isInteger(swarm.durationTicks) && swarm.durationTicks > 0
        ? swarm.durationTicks
        : 0;
      this._durationTicks = rulesDuration || swarmDuration || SWARM_WAVE_DURATION_TICKS;
      const reference = Number.isInteger(swarm.rewardReferenceKills) && swarm.rewardReferenceKills > 0
        ? swarm.rewardReferenceKills
        : (Number.isInteger(swarm.quota) && swarm.quota > 0 ? swarm.quota : 10);
      this._rewardReferenceKills = reference;
      // SWARM-08 B5 — carried survivors are part of this round's planned and admitted bodies.
      // The quota the stream owes is still exactly `killTarget` NEW arrivals; adding the carried
      // count to BOTH sides cancels out in the stream math while keeping progress honest.
      this._plannedBodies = (Number.isInteger(swarm.killTarget) && swarm.killTarget > 0
        ? swarm.killTarget : reference) + (Number.isInteger(swarm.killTarget) && swarm.killTarget > 0
        ? this._carriedAdmitted : 0);
      this._concurrent = Number.isInteger(swarm.concurrent) && swarm.concurrent > 0
        ? swarm.concurrent
        : 8;
      // The stake's pressure scale, stamped on the plan beside the concurrency it already moved.
      // Without it the stream would chase the BASELINE pressure curve up to the scaled ceiling —
      // a contracted 65% room that re-fills to 100% is not the contract anyone picked.
      this._pressureScale = Number.isFinite(swarm.pressureScale) && swarm.pressureScale > 0
        ? swarm.pressureScale
        : 1;
      this._reinforceGap = Number.isInteger(swarm.reinforceGapTicks) && swarm.reinforceGapTicks > 0
        ? swarm.reinforceGapTicks
        : 24;
      this._reinforceBatch = Number.isInteger(swarm.reinforceBatch) && swarm.reinforceBatch > 0
        ? swarm.reinforceBatch
        : 3;
      this._spawnDistance = Number.isFinite(swarm.spawnDistance) && swarm.spawnDistance > 0
        ? swarm.spawnDistance
        : SURVIVAL_SPAWN_DISTANCE;
    } else {
      // Publish the wave's planned body count so a readout can say how many are still out there.
      this._plannedBodies = plan.schedule.reduce(
        (sum, entry) => sum + (Number.isInteger(entry.count) ? entry.count : 0),
        0,
      );
    }
    this._planLight(run, wave);
    this._publishThreat();
  },

  _onWaveStarted(payload) {
    const run = liveSurvivalRun(this.state);
    if (!run || run.phase !== 'active') return;
    const wave = payload && Number.isInteger(payload.wave) ? payload.wave : run.wave;
    if (this._plan == null || this._wave !== wave || this._started) return;
    this._started = true;
    this._active = true;
    // Carried survivors were admitted into the room before this round began; count them once so
    // a cohort round cannot clear while a carried body is still flying.
    this._admittedTotal = this._carriedAdmitted > 0 ? this._carriedAdmitted : 0;
    this._requestedTotal = 0;
    this._resolved = 0;
    this._left = 0;
    this._lastThreeAnnounced = false;
    this._huntAnnounced = false;
    this._huntQuietTicks = 0;
    this._releaseHuntOrders();
    this._flares = [];
    this._waveStartedSimTime = this.state && Number.isFinite(this.state.simTime)
      ? this.state.simTime
      : 0;
    this._lastProgressSecond = null;
    // Dispatch tick-0 batches on the same tick the wave goes active so the fight starts
    // immediately instead of one frame late.
    this._cursor = 0;
    // The opening burst counts as this wave's first reinforcement, so the stream waits one full
    // gap before topping up rather than doubling the arrival on tick 0.
    this._lastReinforceTick = 0;
    this._reinforceIndex = 0;
    // R19: a composed round names its cast before contact — the round card and the minimap read
    // this one receipt (the jobs of each arriving group, the cast in plain words, the answer).
    const castRow = this._cast;
    if (castRow && castRow.plan) {
      this._emit('encounter:castAnnounced', {
        wave,
        recipeId: castRow.plan.id,
        line: castRow.plan.line,
        answer: castRow.answer || null,
        jobs: castRow.plan.jobs,
        groups: castRow.plan.groups.map((g) => ({ id: g.id, jobs: g.jobs, formation: g.formation,
          cast: g.cast.map((c) => ({ enemyId: c.enemyId, count: c.count })) })),
        tick: this._cursor,
      });
    }
    this._dispatchDue();
    this._dispatchLight(run);
    this._shapeSwarmFire();
    this._publishWaveProgress({ force: true });
    this._checkCleared(run);
  },

  _onTransitioned(payload) {
    const phase = payload && payload.phase;
    if (phase === 'active') return;
    // Leaving `active` stops dispatch. Live bodies keep their bound budget slots and release
    // themselves through entity:destroyed; this owner is not the entity lifecycle owner.
    this._active = false;
  },

  /** Late joins outside the schedule — today, a capital score's wing screen. */
  _onCohortJoined(payload) {
    if (!payload || payload.wave !== this._wave || !Array.isArray(payload.ids)) return;
    if (!this._active || !this._cohort) return;
    let joined = 0;
    for (const id of payload.ids) {
      if (id == null || this._cohort.has(id)) continue;
      this._cohort.set(id, {
        role: 'wing',
        entity: this.state && this.state.entities && typeof this.state.entities.get === 'function'
          ? this.state.entities.get(id) || null
          : null,
      });
      joined++;
    }
    if (joined > 0) {
      // A late wing is real round work the moment it lands. Count it in the visible bodies left;
      // otherwise a champion screen can hold the round open while the HUD already reads zero.
      this._plannedBodies += joined;
      this._requestedTotal += joined;
      this._admittedTotal += joined;
      this._publishThreat();
    }
  },

  _onEntityDestroyed(payload) {
    const id = payload && payload.id;
    if (id == null || !this._cohort) return;
    const entry = this._cohort.get(id);
    if (!entry) return;
    // Same-tick id reuse, decided by IDENTITY. core recycles a dead body's id into freeIds
    // immediately but QUEUES its entity:destroyed to the end of the step, so a batch dispatched
    // in the same tick can be handed the id of a body whose removal receipt has not been
    // delivered yet. The single-removal path stamps the destroyed object on the receipt — if
    // that object is not the member this id currently names, the receipt belongs to a recycled
    // predecessor and must not drop the live occupant. (spawnBudget's binding applies the same
    // generation check; the batch sweep omits the ref, so the live-occupant guard below stays
    // as the fallback for ref-less receipts.)
    if (payload.entity != null && entry.entity != null && payload.entity !== entry.entity) return;
    const live = this.state && this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(id)
      : null;
    if (live && live !== entry.entity && live.alive !== false
      && live.data && live.data.runCohort === 'survival') return;
    if (live && live === entry.entity && live.alive !== false) return;
    this._resolveCohort(id);
  },

  /**
   * Death resolves a cohort slot at the kill, not at corpse disposal. Combat emits
   * entity:killed synchronously while the body is still in the entity map; a hull that then
   * lingers as a wreck — or is reaped by a path that never emits entity:destroyed — can no
   * longer hold its wave open on a dead entry. entity:destroyed remains the backstop for
   * removals that never went through a kill.
   */
  _onEntityKilled(payload) {
    const id = payload && payload.id;
    if (id == null || !this._cohort) return;
    const entry = this._cohort.get(id);
    if (!entry) return;
    // Stale-receipt guard, same generation rule as the destroyed path: if the id already
    // reports a different occupant, this receipt belongs to a predecessor and the live member
    // keeps its entry. With no recorded ref, only a demonstrably dead (or gone) holder resolves.
    const holder = this.state && this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(id)
      : null;
    if (entry.entity && holder && holder !== entry.entity) return;
    if (!entry.entity && holder && holder.alive !== false) return;
    // SF-069: a receipt for a holder that is demonstrably STILL ALIVE is not a death — the same
    // live-occupant law the destroyed path applies. Every real emitter (combat kill(), kernel
    // onKill, damage fallbackKill) marks the body dead before emitting, so this only refuses a
    // manufactured kill: a surviving enemy can never be counted as resolved.
    if (holder && holder === entry.entity && holder.alive !== false) return;
    this._resolveCohort(id);
  },

  /**
   * A cohort clear counts disabled bodies resolved — so the clear also ends
   * them. Without this they drift on as unowned bodies holding budget slots
   * (slots release only on entity:destroyed) into every later round. The
   * retirement is unattributed: no killer, so no score, no chain, no popup —
   * but the purse still pays the resolved body and the wreck path still runs.
   * Boss-flagged bodies are left to their own machinery, and timed rounds
   * never call this (their survivors carry as pressure by design).
   */
  _retireDisabledLeftovers() {
    if (!this._cohort || this._cohort.size === 0) return;
    const tick = this._cursor;
    for (const [id, member] of this._cohort.entries()) {
      // Damage can mark the admitted hull dead before its lifecycle receipt arrives.
      // Resolve that recorded generation before publishing the clear; aftermath may
      // replace its id with a live wreck before the delayed receipt is delivered.
      if (member.entity && member.entity.alive === false) {
        this._resolveCohort(id);
        continue;
      }
      if (this._bossIds && this._bossIds.has(id)) continue;
      const entity = this._resolveCohortEntity(id, member);
      if (!entity || entity.alive === false) {
        this._resolveCohort(id);
        continue;
      }
      const data = entity.data || {};
      if (data.boss != null) continue;
      const combat = this._combatRuntimes()?.[id];
      // A hull that surrendered, or that the run itself sent out (the authored rout, the
      // Highway Robbery thief away with the purse), resolves the round without a kill: its
      // crew's fate belongs to the aftermath flow. Ordinary flight never resolves a hull.
      if (this._memberOutOfFight(id, entity)) {
        this._resolveCohort(id);
        this._left += 1;
        continue;
      }
      if (!memberDisabled(entity, combat)) continue;
      // The defeat the round already recorded, pronounced honestly: dead
      // before the emit, exactly like every real emitter (SF-069).
      entity.alive = false;
      this._emit('entity:killed', { id, tick });
    }
  },

  _resolveCohort(id) {
    if (!this._cohort) return;
    const entry = this._cohort.get(id);
    if (!entry || !this._cohort.delete(id)) return;
    this._noteCircuitResolution(entry);
    const wasBoss = this._bossIds.has(id);
    this._bossIds.delete(id);
    this._resolved += 1;
    // PRI-11a — a resolution while the opening beat is open is the beat's kill ending:
    // during the beat the authored three are the only cohort the room fields.
    if (this._openingBeat) this._endOpeningBeat('kill');
    // Break the call during its horn and the unlaunched pack never arrives.
    // A normal scheduled seat is still owed. Only actual arrivals can scatter.
    if (entry.entity?.data?.swarmPackCalled && this._pending?.length) {
      this._pending = this._pending.filter(item => item.caller !== entry);
    }
    const pack = entry.entity && entry.entity.data && entry.entity.data.calledPack;
    if (this._swarm && Array.isArray(pack)) {
      for (const waspId of pack) {
        const wing = this._cohort.get(waspId);
        if (wing?.caller !== entry) continue;
        const wasp = wing.entity;
        if (!wasp?.data || wasp.alive === false || this.state.entities.get(waspId) !== wasp) continue;
        wasp.data.ai = wasp.data.ai || {};
        wasp.data.ai.forceFlee = true;
        wasp.data.ai.swarmPanicked = true;
      }
    }
    if (wasBoss && this._bossIds.size === 0) this._routBossPack();
    this._publishThreat();
  },

  /**
   * R45-MAW-END — the boss is down, so the round is over. The last boss hull of a Swarm kill
   * round resolving cancels the arrivals the stream still owes (the quota closes at what
   * landed) and stamps every remaining non-boss cohort hull with the S7 rout. The out-of-fight
   * seam then resolves them without a kill and _checkCleared closes the round while the pack
   * flies out. Nothing is credited here; a routed hull the pilot still catches pays as normal.
   * Every Swarm boss round routs, Circuit stage bosses included; Circuit objective rounds
   * (survive, defend, escort, nodes, hold, collect, commander, reach) carry no kill quota
   * (killTarget 0) and keep their own completion. A boss hull the schedule still owes (a
   * champion wingmate yet to land) means the boss is not down yet.
   */
  _routBossPack() {
    if (this._cleared || !this._active || this._bossRouted) return;
    if (!this._swarm || !(this._swarm.killTarget > 0)) return;
    if (this._owesBossArrival()) return;
    this._bossRouted = true;
    this._pending = [];
    this._freightQueue = [];
    this._plannedBodies = this._admittedTotal;
    if (!this._cohort) return;
    for (const [id, member] of this._cohort.entries()) {
      if (this._isBossHull(id, member)) continue;
      const entity = this._resolveCohortEntity(id, member);
      if (!entity || entity.alive === false) continue;
      entity.data = entity.data || {};
      entity.data.ai = entity.data.ai || {};
      entity.data.ai.forceFlee = true;
      entity.data.ai.swarmPanicked = true;
    }
  },

  /** A boss hull the schedule (or a freight string) still owes — the same marks admission reads. */
  _owesBossArrival() {
    const owesBoss = (item) => {
      const entry = item && item.entry;
      if (!entry || !(Number.isInteger(entry.count) && entry.count > 0)) return false;
      return entry.champion === true || entry.enemyId === SWARM_BOSS_ENEMY_ID
        || (typeof entry.characterScoreId === 'string' && entry.characterScoreId !== '')
        || (entry.role === 'elite' && entry.enemyId === WAVE_30_FINALE_ENEMY_ID);
    };
    return (Array.isArray(this._pending) && this._pending.some(owesBoss))
      || (Array.isArray(this._freightQueue) && this._freightQueue.some(owesBoss));
  },

  _markCircuitMember(member) {
    const spec = this._swarm && this._swarm.circuit;
    const entity = member && member.entity;
    if (!spec || !entity) return;
    if (spec.kind === 'nodes' && (spec.nodesMarked || 0) < (spec.nodeCount || 0)) {
      member.circuitNode = true;
      entity.data = entity.data || {};
      entity.data.circuitNode = true;
      entity.data.scanLabel = 'Hive node';
      const index = spec.nodesMarked || 0;
      const spot = CIRCUIT_NODE_SPOTS[index % CIRCUIT_NODE_SPOTS.length];
      const player = this._playerPos();
      const origin = player && Number.isFinite(player.x) && Number.isFinite(player.z)
        ? player
        : (entity.pos || { x: 0, z: 0 });
      const radius = Number(entity.radius) > 0 ? Number(entity.radius) : 8;
      const dist = Math.hypot(spot.x, spot.z);
      const maxCenter = Math.max(0, CIRCUIT_VIEW_AHEAD - radius);
      let center = dist;
      if (center > maxCenter) center = maxCenter;
      const outside = Math.min(radius + 8, maxCenter);
      if (center < outside) center = outside;
      const scale = dist > 0 ? center / dist : 1;
      const x = origin.x + spot.x * scale;
      const z = origin.z + spot.z * scale;
      member.root = { x, z };
      if (!entity.pos) entity.pos = { x, z };
      else { entity.pos.x = x; entity.pos.z = z; }
      if (entity.vel) { entity.vel.x = 0; entity.vel.z = 0; }
      spec.nodesMarked = index + 1;
    } else if (spec.kind === 'commander' && !spec.commanderMarked) {
      member.isCommander = true;
      entity.data = entity.data || {};
      stampBoss(entity, { kind: 'commander', name: spec.commanderName, wave: this._wave, mode: 'swarm' });
      entity.data.callsign = spec.commanderName;
      spec.commanderMarked = true;
    }
  },

  _noteCircuitResolution(entry) {
    const spec = this._swarm && this._swarm.circuit;
    if (!spec || !entry) return;
    if (spec.kind === 'nodes' && entry.circuitNode) spec.nodesDown = (spec.nodesDown || 0) + 1;
    if (spec.kind === 'commander' && entry.isCommander) {
      spec.commanderDown = true;
      this._emit('run:objectiveKill', {
        name: spec.commanderName,
        word: `${spec.commanderName} down`,
      });
    }
    if (spec.kind === 'collect' && (this._circuitCores?.length || 0) < (spec.coreCount || 0)) {
      const pos = entry.entity && entry.entity.pos;
      if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) this._dropCircuitCore(pos);
    }
  },

  _forgetSpawn(id) {
    if (id == null) return;
    const remove = this.helpers && this.helpers.removeEntity;
    if (typeof remove === 'function') {
      remove(id, { immediate: true });
      return;
    }
    const entities = this.state && this.state.entities;
    if (entities && typeof entities.delete === 'function') entities.delete(id);
  },

  /**
   * Keep a core that already fell in front of the ship. Anything outside that picture
   * is set down on a forward spot so the token can be seen and flown to.
   */
  _circuitCorePos(pos) {
    const player = this._playerPos();
    const radius = 6;
    if (player && pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)
      && Number.isFinite(player.x) && Number.isFinite(player.z)) {
      const dx = pos.x - player.x;
      const dz = pos.z - player.z;
      const dist = Math.hypot(dx, dz);
      if (dz > 16 && Math.abs(dx) <= 80 && dist > 12 && dist + radius <= CIRCUIT_VIEW_AHEAD) {
        return { x: pos.x, z: pos.z };
      }
    }
    const index = this._circuitCores ? this._circuitCores.length : 0;
    const spot = CIRCUIT_CORE_SPOTS[index % CIRCUIT_CORE_SPOTS.length];
    const origin = player && Number.isFinite(player.x) && Number.isFinite(player.z)
      ? player
      : (pos || { x: 0, z: 0 });
    return { x: origin.x + spot.x, z: origin.z + spot.z };
  },

  /** A core is a marker in the fight, not a credit chip and not an invisible coordinate. */
  _dropCircuitCore(pos) {
    const placed = this._circuitCorePos(pos);
    const core = { x: placed.x, z: placed.z, taken: false, markId: null };
    if (!this._circuitCores) this._circuitCores = [];
    this._circuitCores.push(core);
    this._ensureCircuitCoreMark(core);
  },

  _ensureCircuitCoreMark(core) {
    if (!core || core.taken) return;
    const entities = this.state && this.state.entities;
    const existing = core.markId != null && entities && typeof entities.get === 'function'
      ? entities.get(core.markId)
      : null;
    const onSpot = existing && existing.alive !== false && existing.pos
      && existing.collides === false && existing.physicsBody === false
      && existing.data && existing.data.circuitCore === true
      && Math.hypot(existing.pos.x - core.x, existing.pos.z - core.z) < 1;
    if (onSpot) return;
    if (core.markId != null) this._forgetSpawn(core.markId);
    core.markId = null;
    const spawn = this.helpers && this.helpers.spawnEntity;
    if (typeof spawn !== 'function') return;
    const entity = spawn({
      type: 'beacon',
      pos: { x: core.x, z: core.z },
      vel: { x: 0, z: 0 },
      radius: 6,
      mass: 1,
      collides: false,
      physicsBody: false,
      hull: 1,
      hullMax: 1,
      data: {
        parentType: 'story_prop',
        scanLabel: 'Core',
        storyPropKind: 'circuit_core',
        circuitCore: true,
        tetherable: false,
        masslineTetherable: false,
      },
    });
    core.markId = entity && entity.id != null ? entity.id : null;
  },

  _takeCircuitCore(core) {
    if (!core || core.taken) return;
    core.taken = true;
    this._coresFound = (this._coresFound || 0) + 1;
    this._forgetSpawn(core.markId);
    core.markId = null;
  },

  _clearCircuitCores() {
    for (const core of this._circuitCores || []) {
      if (core && core.markId != null) this._forgetSpawn(core.markId);
    }
    this._circuitCores = [];
  },

  _clearCircuitMark() {
    const id = this._circuitMarkId;
    this._circuitMarkId = null;
    if (id == null) return;
    const remove = this.helpers && this.helpers.removeEntity;
    if (typeof remove === 'function') {
      remove(id, { immediate: true });
      return;
    }
    const entities = this.state && this.state.entities;
    if (entities && typeof entities.delete === 'function') entities.delete(id);
  },

  /** A beacon the renderer already draws, sitting on the ring or the gate. Not a combatant. */
  _placeCircuitMark() {
    const spec = this._swarm && this._swarm.circuit;
    if (!spec || (spec.kind !== 'hold' && spec.kind !== 'reach')) return;
    const spot = spec.kind === 'hold' ? spec.zone : spec.gate;
    if (!spot || !Number.isFinite(spot.x) || !Number.isFinite(spot.z)) return;
    const entities = this.state && this.state.entities;
    const existing = this._circuitMarkId != null && entities && typeof entities.get === 'function'
      ? entities.get(this._circuitMarkId)
      : null;
    const onSpot = existing && existing.alive !== false && existing.pos
      && existing.collides === false && existing.physicsBody === false
      && existing.data && existing.data.circuitMark === true
      && Number(existing.data.ringRadius) === Number(spot.radius)
      && Math.hypot(existing.pos.x - spot.x, existing.pos.z - spot.z) < 1;
    if (onSpot) return;
    if (existing) this._clearCircuitMark();
    this._circuitMarkId = null;
    const spawn = this.helpers && this.helpers.spawnEntity;
    if (typeof spawn !== 'function') return;
    const entity = spawn({
      type: 'beacon',
      pos: { x: spot.x, z: spot.z },
      vel: { x: 0, z: 0 },
      radius: 8,
      mass: 1,
      collides: false,
      physicsBody: false,
      hull: 1,
      hullMax: 1,
      data: {
        parentType: 'story_prop',
        scanLabel: spec.kind === 'hold' ? 'Hold ring' : 'Gate',
        storyPropKind: 'circuit_mark',
        circuitMark: true,
        ringRadius: spot.radius,
        tetherable: false,
        masslineTetherable: false,
      },
    });
    this._circuitMarkId = entity && entity.id != null ? entity.id : null;
  },

  _playerPos() {
    const state = this.state;
    const player = state?.entities?.get?.(state.playerId);
    if (!player || player.alive === false || !player.pos) return null;
    return player.pos;
  },

  /** One damageable friendly hull. Missing after it has spawned counts as death. */
  _ensureDefendBeacon() {
    if (this._defendBeaconId != null) return false;
    const spawn = this.helpers && this.helpers.spawnEntity;
    if (typeof spawn !== 'function') return false;
    const pos = this._playerPos() || { x: 0, z: 0 };
    const entity = spawn({
      type: 'beacon',
      pos: { x: pos.x, z: pos.z + 70 },
      vel: { x: 0, z: 0 },
      radius: 7,
      mass: 30,
      collides: true,
      physicsBody: true,
      hull: 90,
      hullMax: 90,
      faction: 'player',
      data: {
        circuitBeacon: true,
        scanLabel: 'Beacon',
        friendly: true,
        tetherable: false,
        masslineTetherable: false,
        ai: { role: 'hold' },
      },
    });
    this._defendBeaconId = entity && entity.id != null ? entity.id : null;
    return this._defendBeaconId != null;
  },

  _defendBeaconLost() {
    const id = this._defendBeaconId;
    if (id == null) return false;
    const entities = this.state && this.state.entities;
    const entity = entities && typeof entities.get === 'function' ? entities.get(id) : null;
    if (!entity || entity.alive === false) return true;
    return Number.isFinite(entity.hull) && entity.hull <= 0;
  },

  _aimCohortAt(id, force) {
    if (id == null || !this._cohort) return;
    const restamp = force || (this._cursor % CIRCUIT_DEFEND_AIM_TICKS === 0);
    for (const member of this._cohort.values()) {
      const entity = member && member.entity;
      if (!entity || entity.alive === false || entity.id === id) continue;
      if (entity.data && (entity.data.circuitBeacon || entity.data.circuitEscort)) continue;
      if (!entity.data) entity.data = {};
      if (!entity.data.ai || typeof entity.data.ai !== 'object') entity.data.ai = {};
      if (!restamp && entity.data.ai.focusTargetId === id) continue;
      entity.data.ai.focusTargetId = id;
      entity.data.ai.targetId = id;
    }
  },

  _aimDefendPack(force) {
    this._aimCohortAt(this._defendBeaconId, force);
  },

  _cutCircuitPurse(reason, cap = CIRCUIT_DEFEND_PURSE_CUT) {
    const run = liveSurvivalRun(this.state);
    const held = run && Number.isFinite(run.credits) ? run.credits : 0;
    const cut = Math.min(held, cap);
    if (!(cut > 0)) return;
    this._emit('run:spendRequested', { credits: cut, reason });
  },

  _escortEntity() {
    const id = this._escortId;
    if (id == null) return null;
    const entities = this.state && this.state.entities;
    return entities && typeof entities.get === 'function' ? entities.get(id) : null;
  },

  /** One slow unarmed hull. The lane is fixed from the ship at the moment it spawns. */
  _ensureEscort() {
    if (this._escortId != null) return false;
    const spawn = this.helpers && this.helpers.spawnEntity;
    if (typeof spawn !== 'function') return false;
    const pos = this._playerPos() || { x: 0, z: 0 };
    const start = { x: pos.x, z: pos.z + CIRCUIT_ESCORT_LANE.startZ };
    const end = { x: pos.x, z: pos.z + CIRCUIT_ESCORT_LANE.endZ };
    const spec = this._swarm && this._swarm.circuit;
    if (spec) {
      spec.laneStart = start;
      spec.laneEnd = end;
      spec.escortSpeed = CIRCUIT_ESCORT_SPEED;
    }
    const entity = spawn({
      type: 'freighter',
      pos: { x: start.x, z: start.z },
      vel: { x: 0, z: CIRCUIT_ESCORT_SPEED },
      radius: 8,
      mass: 80,
      collides: true,
      physicsBody: true,
      hull: 80,
      hullMax: 80,
      faction: 'player',
      data: {
        circuitEscort: true,
        scanLabel: 'Freighter',
        friendly: true,
        unarmed: true,
        weapons: [],
        tetherable: false,
        masslineTetherable: false,
        ai: { role: 'hold' },
      },
    });
    this._escortId = entity && entity.id != null ? entity.id : null;
    this._escortArrived = false;
    return this._escortId != null;
  },

  _escortLost() {
    const id = this._escortId;
    if (id == null) return false;
    const entity = this._escortEntity();
    if (!entity || entity.alive === false) return true;
    return Number.isFinite(entity.hull) && entity.hull <= 0;
  },

  _tickEscort() {
    const spawned = this._ensureEscort();
    this._aimCohortAt(this._escortId, spawned === true);
    const entity = this._escortEntity();
    if (!entity || entity.alive === false || this._escortArrived) return;
    const spec = this._swarm && this._swarm.circuit;
    const end = spec && spec.laneEnd;
    if (!end || !entity.pos) return;
    const dx = end.x - entity.pos.x;
    const dz = end.z - entity.pos.z;
    const dist = Math.hypot(dx, dz);
    const step = CIRCUIT_ESCORT_SPEED / 60;
    if (!(dist > step)) {
      entity.pos.x = end.x;
      entity.pos.z = end.z;
      if (entity.vel) { entity.vel.x = 0; entity.vel.z = 0; }
      this._escortArrived = true;
      return;
    }
    const nx = dx / dist;
    const nz = dz / dist;
    entity.pos.x += nx * step;
    entity.pos.z += nz * step;
    if (entity.vel) {
      entity.vel.x = nx * CIRCUIT_ESCORT_SPEED;
      entity.vel.z = nz * CIRCUIT_ESCORT_SPEED;
    }
  },

  _tickCircuitObjective() {
    const spec = this._swarm && this._swarm.circuit;
    if (!spec) return;
    if (spec.kind === 'defend') {
      const spawned = this._ensureDefendBeacon();
      this._aimDefendPack(spawned === true);
      return;
    }
    if (spec.kind === 'escort') {
      this._tickEscort();
      return;
    }
    if (spec.kind === 'nodes') {
      for (const member of this._cohort.values()) {
        if (!member.circuitNode || !member.entity || !member.root || !member.entity.pos) continue;
        member.entity.pos.x = member.root.x;
        member.entity.pos.z = member.root.z;
        if (member.entity.vel) { member.entity.vel.x = 0; member.entity.vel.z = 0; }
      }
      return;
    }
    const pos = this._playerPos();
    if ((spec.kind === 'hold' || spec.kind === 'reach') && pos) {
      this._placeCircuitMark();
      const zone = spec.kind === 'hold' ? spec.zone : spec.gate;
      const inside = !!(zone && Math.hypot(pos.x - zone.x, pos.z - zone.z) <= zone.radius);
      if (inside) spec.fill = (spec.fill || 0) + 1;
      // The gate is a sit, the same as the hold. Leaving drains the clock; dipping in and out does not add up.
      else spec.fill = Math.max(0, (spec.fill || 0) - 1);
      return;
    }
    if (spec.kind !== 'collect' || !pos) return;
    for (const core of this._circuitCores || []) {
      if (core.taken) continue;
      this._ensureCircuitCoreMark(core);
      if (Math.hypot(pos.x - core.x, pos.z - core.z) <= 48) this._takeCircuitCore(core);
    }
  },

  _circuitObjectiveMet() {
    const spec = this._swarm && this._swarm.circuit;
    if (!spec) return false;
    if (spec.kind === 'nodes') {
      return (spec.nodesMarked || 0) >= (spec.nodeCount || 0) && (spec.nodesDown || 0) >= (spec.nodeCount || 0);
    }
    if (spec.kind === 'hold' || spec.kind === 'reach') return (spec.fill || 0) >= (spec.need || 1);
    if (spec.kind === 'collect') return (this._coresFound || 0) >= (spec.coreCount || 0);
    if (spec.kind === 'commander') return spec.commanderMarked === true && spec.commanderDown === true;
    return false;
  },

  /** Hand the live wave census to runSession, the only writer of state.run. */
  _publishThreat() {
    this._emit('run:threatRequested', {
      threatBudget: this._plannedBodies,
      spawnedThreat: this._admittedTotal,
      resolvedThreat: this._resolved,
    });
  },

  /** A staged round's own schedule is all it deals, so an empty room does not wait for the clock or for a straggler. */
  _hurryStage() {
    if (!this._pending.length || this._openingBeat) { this._nobodyTicks = 0; return; }
    this._nobodyTicks = ticksWithNobody(this.state, this._census(), this._nobodyTicks);
    if (!nobodyToFight(this._nobodyTicks)) return;
    hurryNextPack(this._pending, this._cursor);
    this._nobodyTicks = 0;
  },

  /** The gate lamp of stage 1: everybody still owed comes now. */
  _onGateRung(payload) {
    if (!this._active || payload?.wave !== this._wave || !this._stage?.room.includes('gate_lamp')) return;
    ringFoundryGate(this._pending, this._cursor);
    this._endOpeningBeat('rung');
  },

  // ---- dispatch -------------------------------------------------------------

  _arrivalHeld(entry) {
    return (Number.isInteger(entry.atTick) ? entry.atTick : 0) > this._cursor
      || (entry.afterOpeningBeat === true && !!this._openingBeat) || this._closerHeld(entry);
  },

  _dispatchDue() {
    if (!this._pending || this._pending.length === 0) return;
    const plan = this._plan;
    if (!plan) return;
    const ownerId = waveOwnerId(this._wave);
    if (!this._owners.includes(ownerId)) this._owners.push(ownerId);
    // A held arrival can open on this very tick. Check the live debt, but
    // only snapshot it once a batch can actually be dispatched.
    let first = 0;
    while (first < this._pending.length && this._arrivalHeld(this._pending[first].entry)) first++;
    if (first === this._pending.length) return;
    const run = liveSurvivalRun(this.state);
    const seed = run && Number.isInteger(run.seed) ? run.seed : 1;
    const pressCast = this._cast?.pressApproaches ? this._cast : null;
    // The swarm always materializes at swarmLevel 1 so scaleCombatant cannot inflate hull.
    const level = this._swarm ? swarmLevel(this._wave) : levelForWave(this._wave);

    // Read a copy: a row that is both short of ledger and partly refused leaves two debts, and the second one
    // written over the next unread row made this loop chase its own tail until the array blew up.
    const due = this._pending.slice(first);
    let write = first;
    for (const item of due) {
      const entry = item.entry;
      // A late lifecycle receipt can leave a dead caller on the roster.
      if (item.caller && (item.caller.entity.alive === false
        || this._cohort.get(entry.callerId) !== item.caller
        || this.state.entities.get(entry.callerId) !== item.caller.entity)) continue;
      // Earlier dispatches can change the live hold on a later entry.
      if (this._arrivalHeld(entry)) {
        this._pending[write++] = item;
        continue;
      }
      const atTick = Number.isInteger(entry.atTick) ? entry.atTick : 0;
      const mawReserve = run?.ruleset === SWARM_RULESET && this._swarm?.bossScoreId === CAPITAL_BOSS_ENCOUNTER_ID
        && entry.staged === true && entry.enemyId === 'detonator_dart';
      const maw = mawReserve ? this.state.capitalBossEncounters?.fights?.[bossFightId('swarm', this._wave)] : null;
      // A materialized champion can have no score listener in a compatibility host.
      // In that case the reserve remains ordinary wave debt and cannot strand the round.
      if (mawReserve && (maw || !this._capitalFightId) && maw?.mawSupplyRequestedAt == null && !maw?.mawSupplyTell
          && !maw?.bossKilled && maw?.phase !== 'disabled' && !maw?.terminal) {
        this._pending[write++] = item;
        continue;
      }
      // C01-05 round 12 — a delivery batch does not gate in. It waits on the freight
      // queue; the next string's members are its seats (see _onFreightDeparted).
      if (entry.rideFreight === true) {
        (this._freightQueue ||= []).push({ ...item, queuedAt: this._cursor });
        continue;
      }
      const holding = this._swarm && swarmPressureSuppressing();
      // A wipe is an earned breath, including when no hull survives. Keep scheduled
      // bodies owed instead of silently dropping them or refilling through the hold.
      // The flag is the RUNNING breath only: a hold whose clock is already out is owed
      // a spend, not more suppression — work goes through so the stream can reach it.
      if (this._swarm && holding && !entry.chaffSurge) {
        this._stallSuppressed = true;
        this._pending[write++] = item;
        continue;
      }
      // A swarm wave's opening burst is bounded by the SAME concurrency target the stream uses.
      // Without this, a wave inheriting a full room from the last one would stack its own burst on
      // top and hand the whole overflow to the spawn cap to sort out.
      //
      // A CHAMPION IS NEVER CLAMPED. And nothing the schedule owed is silently dropped, either:
      // the clamp used to `continue` without re-queueing, which was catastrophic for a boss —
      // the Dreadnought's batch once computed min(1, 18 - 20) = 0 and was thrown away,
      // `requireBoss` had nothing to require, and the boss wave cleared on chaff. Chaff is
      // owed too, just cheaply: a planned group the room cannot seat retries on the same
      // short delay a held batch already rides, keeping its own roster pick and gate instead
      // of dissolving into whatever the stream's remaining math might later approximate. The
      // spawn budget (raised to 38 for the run) is the real authority on whether there is
      // room, and it has plenty.
      // A surge seat is an opportunity, never debt: a full room drops this Wasp.
      if (entry.chaffSurge && (this.helpers?.spawnBudget?.current?.() ?? this._cohort.size) >= 30) continue;
      let count = entry.count;
      // A debut body is owed like a champion is owed (SF-064): the wave's staged introduction
      // must not be silently dropped because the room happened to be full when its tick came.
      // The same debt applies to a mass-gap wall's late heavies (SF-062) — they ARE the lesson.
      const spec = this._swarm && this._swarm.circuit;
      const oweObjective = !!spec && (
        (spec.kind === 'commander' && !spec.commanderMarked)
        || (spec.kind === 'nodes' && (spec.nodesMarked || 0) < (spec.nodeCount || 0))
      );
      if (this._swarm && !entry.chaffSurge && entry.champion !== true && entry.debut !== true && entry.wall !== true
        && !entry.characterScoreId && !oweObjective) {
        count = Math.min(count, Math.max(0, this._concurrent - this._cohort.size));
        if (count <= 0) {
          this._pending[write++] = { ...item, entry: { ...entry, atTick: this._cursor + SWARM_SPAWN_RETRY_TICKS } };
          continue;
        }
      }
      // The spawn ledger pays a wave out over a few ticks: only as many whole hulls as this
      // tick still has units for are minted now, and the tail stays owed in `_pending` (which the
      // census counts as alive, so the pack is never planned or spawned twice) for the next tick.
      const ledger = this.helpers && this.helpers.spawnLedger;
      const ledgerWanted = count;
      if (ledger) count = Math.min(count, ledger.hullsFit());
      const ledgerOwed = ledgerWanted - count;
      if (count <= 0) {
        // The ledger is spent for this tick: the whole row waits one tick, untouched.
        this._pending[write++] = { ...item, entry: { ...entry, atTick: this._cursor + 1 } };
        continue;
      }
      const swarmCapitalScore = this._swarm
        && entry.champion === true
        && typeof this._swarm.bossScoreId === 'string'
        && this._swarm.bossScoreId
        && entry.enemyId === this._swarm.bossEnemyId ? this._swarm.bossScoreId : null;
      // The one name: the arena table's label when the arena has an identity, else the rotation
      // row's label. A circuit commander names itself at its own stamp.
      const bossName = this._swarm && entry.champion === true && !this._swarm.circuit
        ? (arenaBossIdentityFor(run?.arenaId, this._wave)?.label || this._swarm.bossLabel || '')
        : '';
      const capitalScore = swarmCapitalScore;
      const characterScore = this._swarm && typeof entry.characterScoreId === 'string'
        && entry.characterScoreId;
      // The Umbrella, Again owes a paired screen only on its staged course package.
      // A deferred tail keeps the same package index, unlike the reinforcement stream.
      const wardenPair = this._swarm && !this._swarm.circuit && this._wave === 26
        && entry.staged === true && entry.enemyId === 'warden_escort'
        && Number.isInteger(entry.packageIndex) ? entry.packageIndex : null;
      const authored = pressCast?.packages[entry.packageIndex];
      const foundryPressRoute = authored && authored.enemyId === entry.enemyId
        ? pressCast.pressApproaches?.[entry.gateGroup] : null;
      const dartLead = this._swarm && !this._swarm.circuit && this._wave === 3
        && entry.debut === true && entry.enemyId === 'detonator_dart';
      const dartLesson = dartLead && !!activeFoundryHall(this.state);
      const dartFile = this._wave === 3 && this._swarm && !this._swarm.circuit
        && entry.enemyId === 'wasp_swarmer' && this._plan.schedule[0]?.debut === true
        && entry.gateGroup === this._plan.schedule[0].gateGroup;
      const receipt = materializeWaveBatch(this.ctx, {
        ownerId,
        enemyId: entry.enemyId,
        level,
        count,
        gateGroup: entry.gateGroup,
        positions: Array.isArray(entry.positions) ? entry.positions : undefined,
        seed,
        wave: this._wave,
        packageIndex: Number.isInteger(entry.packageIndex) ? entry.packageIndex : 0,
        batchIndex: item.index,
        role: entry.role,
        swarm: !!this._swarm,
        wardenPair,
        dartLesson,
        dartLead,
        dartFile,
        // Only the three already waiting for the door, or for you at Lagrange's star, get front-row seats.
        openingBay: !!this._openingBeat && this._wave === 1 && !entry.afterOpeningBeat
          && entry.enemyId === 'wasp_swarmer' && (!!activeFoundryHall(this.state) || this.state.run?.arenaId === LAGRANGE_ARENA_ID),
        foundryPressRoute,
        foundryFlank: (this._wave === 2 || this._wave === 3) && !this._stage && !this._swarm?.circuit
          && entry.gateGroup === 'rear' && this._cast?.packages[entry.packageIndex]?.gate === 'rear',
        requireClearMassline: !!maw && !maw.mawSupplyTell && !maw.bossKilled && !maw.terminal,
        champion: entry.champion === true,
        distance: Number.isFinite(entry.distance) ? entry.distance : this._spawnDistance,
        ...(Number.isFinite(entry.weaponDamageMult) ? { weaponDamageMult: entry.weaponDamageMult } : {}),
        wall: entry.wall === true,
        roomAnchor: entry.wall === true ? this._massGapAnchor : null,
        // PQ-133.08: law arenas stamp their wave-10 boss's dressing kind off this id.
        arenaId: run && run.arenaId,
        bossName,
        bossMode: this._swarm ? 'swarm' : 'adventure',
        bossFightId: characterScore && !swarmCapitalScore ? bossFightId('swarm', this._wave, 'kraken') : bossFightId('swarm', this._wave),
        // FB-024: the capital champion's single hull runs the authored score. FB-027: a
        // compositional champion's bodies carry the row's hunter trick.
        capitalBoss: !!(capitalScore || characterScore),
        capitalEncounterId: capitalScore || characterScore || null,
        trickId: this._swarm && entry.champion === true && this._swarm.bossTrickId
          ? this._swarm.bossTrickId
          : null,
        trickContractId: this._swarm && entry.champion === true && this._swarm.bossTrickId
          ? `swarm:champion:w${this._wave}`
          : null,
      });
      this._requestedTotal += receipt.requested;
      this._admittedTotal += receipt.admitted;
      if (ledger && receipt.admitted > 0) ledger.chargeHulls(receipt.admitted);
      for (const id of receipt.spawnedIds) {
        // Record the spawned OBJECT, not just the id: entity ids recycle through freeIds inside
        // a step, so the kill/destroy seams resolve membership by identity, never by id alone.
        const admitted = this.state && this.state.entities && typeof this.state.entities.get === 'function'
          ? this.state.entities.get(id) || null
          : null;
        const member = { role: entry.role, entity: admitted };
        this._markCircuitMember(member);
        this._cohort.set(id, member);
        // Numeric ids can recycle on either side of a call. Retain the
        // same wave member on the queued order and each admitted wingman.
        if (item.caller && admitted) {
          member.caller = item.caller;
          (admitted.data ||= {}).calledBy = entry.callerId;
          const data = item.caller.entity.data;
          (data.calledPack ||= []).push(id);
        }
        // The champion is the wave's WORK, not one more body in the count. Remembering which hulls
        // they are means a kill quota met on chaff cannot end a boss wave with the boss still
        // flying — and because the marker is a FLAG rather than an enemy id, a wave can owe a wing
        // of five raiders exactly as easily as it owes one Dreadnought.
        if (entry.champion === true || entry.enemyId === SWARM_BOSS_ENEMY_ID || characterScore) this._bossIds.add(id);
      }
      // FB-024 — the capital champion lands as an ordinary cohort body first (budget, gate,
      // cohort stamp, `requireBoss` debt all unchanged); only then is its hull handed to the
      // score system. Emitted once per wave — a refused/re-materialized boss rebinds the same
      // fight id instead of minting a second fight.
      if (capitalScore && receipt.spawnedIds.length > 0 && !this._capitalFightId) {
        this._capitalFightId = bossFightId('swarm', this._wave);
        this._emit('capitalBoss:start', {
          encounterId: capitalScore,
          fightId: this._capitalFightId,
          mode: 'swarm',
          wave: this._wave,
          bossId: receipt.spawnedIds[0],
          targetId: this.state && this.state.playerId != null ? this.state.playerId : null,
        });
      }
      if (characterScore && receipt.spawnedIds.length > 0 && !this._characterFightId) {
        this._characterFightId = bossFightId('swarm', this._wave, 'kraken');
        const bossId = receipt.spawnedIds[0];
        this._emit('capitalBoss:start', { encounterId: characterScore, fightId: this._characterFightId,
          mode: 'swarm', wave: this._wave, bossId, targetId: this.state?.playerId ?? null });
      }
      // A champion refused by the budget is still owed; ordinary reinforcements cannot replace it.
      // The same is true of a staged debut, a wall's heavies, or an act round's staged body: a
      // staged body must land, not vanish. And on a finite-quota round the clamp-shaved tail of
      // an ordinary batch is owed too — `entry.count - admitted` is what the schedule still has
      // coming, not what the room could seat this tick.
      const stillOwed = this._swarm?.circuit?.kind === 'commander' && !this._swarm.circuit.commanderMarked
        || this._swarm?.circuit?.kind === 'nodes' && (this._swarm.circuit.nodesMarked || 0) < (this._swarm.circuit.nodeCount || 0);
      const clampShaved = count + ledgerOwed < entry.count;
      // The ledger's tail is owed next tick and rides ahead of any later retry of the same row.
      const retryOwed = entry.count - receipt.admitted - ledgerOwed;
      if (ledgerOwed > 0) {
        this._pending[write++] = { ...item, entry: { ...entry, count: ledgerOwed, atTick: this._cursor + 1 } };
      }
      if ((this._swarm?.killTarget || stillOwed) && (receipt.deferred > 0 || clampShaved || entry.champion === true || entry.debut === true || entry.wall === true || entry.staged === true || stillOwed || this._stage)
        && retryOwed > 0) {
        this._pending[write++] = { ...item, entry: { ...entry, count: retryOwed,
          atTick: this._cursor + SWARM_SPAWN_RETRY_TICKS } };
      }
      // A refused swarm batch must never shrink the planned figure — the stream will bring
      // those bodies later, up to the finite quota.
      if (!this._swarm) {
        this._plannedBodies = Math.max(0, this._plannedBodies - receipt.rejected);
      }
      this._publishThreat();
      if (receipt.arrival && receipt.admitted > 0) this._lightArrivalGate(receipt);
      // The batch says whether its bodies are a boss: the arrival beat asks the record the hull carries.
      const bossBody = receipt.spawnedIds.length > 0 ? this.state.entities.get(receipt.spawnedIds[0]) : null;
      const reservedDart = maw && bossBody;
      const bossRec = bossBody && bossBody.data && bossBody.data.boss;
      this._emit('run:waveMaterialized', {
        wave: this._wave,
        role: entry.role,
        enemyId: entry.enemyId,
        ...(entry.chaffSurge ? { chaffSurge: true } : {}),
        ...(bossRec ? { boss: { kind: bossRec.kind, name: bossRec.name, scoreId: bossRec.scoreId } } : {}),
        gateGroup: receipt.gateGroup || entry.gateGroup,
        ...(receipt.sourceGateGroup ? { sourceGateGroup: receipt.sourceGateGroup } : {}),
        ...(receipt.ingressPose ? { ingressPose: receipt.ingressPose } : {}),
        ...(receipt.arrival ? { arrival: receipt.arrival } : {}),
        ...(reservedDart ? { mawSupply: { entityId: reservedDart.id, bossId: maw.bossId,
          occupantGeneration: reservedDart.occupantGeneration ?? null, runToken: run.retireToken ?? null } } : {}),
        atTick,
        requested: receipt.requested,
        admitted: receipt.admitted,
        rejected: receipt.rejected,
        tick: this._cursor,
      });
      if (entry.closerLine && receipt.admitted > 0) {
        this._emit('swarm:announce', { kind: 'closer', text: entry.closerLine, count: 1 });
      }
    }
    this._pending.length = write;
  },

  /** A round's closer waits until this many ships, itself included, are all the round still owes. */
  _closerHeld(entry) {
    return Number.isInteger(entry?.atOwedLeft) && this._plannedBodies - this._resolved > entry.atOwedLeft;
  },

  /**
   * C01-05 round 12 — the string is the seat map. Every queued rideFreight batch claims
   * containers off this departure in queue order and materializes ON them (pinned seats
   * carry the container's own velocity). Bodies the budget or the seats could not take
   * stay queued for the next string; if the lane never runs, the stale flush hands them
   * an ordinary gate arrival after 30 s so the round cannot starve.
   */
  _onFreightDeparted(payload) {
    const queue = this._freightQueue;
    if (!this._swarm || !this._active || !queue || queue.length === 0) return;
    const seats = Array.isArray(payload && payload.members) ? payload.members : null;
    if (!seats || seats.length === 0) return;
    const run = liveSurvivalRun(this.state);
    const seed = run && Number.isInteger(run.seed) ? run.seed : 1;
    const level = swarmLevel(this._wave);
    const ownerId = waveOwnerId(this._wave);
    // Cryo sends two unoccupied parcels across the thermal boundary ahead of the escort.
    let seat = Number.isInteger(payload.emptyLead) ? Math.max(0, Math.min(seats.length, payload.emptyLead)) : 0;
    const riders = [];
    const kept = [];
    for (const item of queue) {
      const entry = item && item.entry;
      const want = entry && Number.isInteger(entry.count) ? entry.count : 0;
      const roomLeft = Math.max(0, this._concurrent - this._cohort.size);
      const count = Math.min(want, seats.length - seat, roomLeft);
      let admitted = 0;
      if (count > 0) {
        const positions = seats.slice(seat, seat + count);
        const receipt = materializeWaveBatch(this.ctx, {
          ownerId,
          enemyId: entry.enemyId,
          level,
          count,
          gateGroup: entry.gateGroup,
          positions,
          seed,
          wave: this._wave,
          packageIndex: Number.isInteger(entry.packageIndex) ? entry.packageIndex : 0,
          batchIndex: item.index,
          role: entry.role,
          swarm: true,
          distance: Number.isFinite(entry.distance) ? entry.distance : this._spawnDistance,
          arenaId: run && run.arenaId,
        });
        this._requestedTotal += receipt.requested;
        this._admittedTotal += receipt.admitted;
        admitted = receipt.admitted;
        for (let i = 0; i < receipt.spawnedIds.length; i++) {
          const id = receipt.spawnedIds[i];
          const body = this.state && this.state.entities && typeof this.state.entities.get === 'function'
            ? this.state.entities.get(id) || null
            : null;
          this._cohort.set(id, { role: entry.role, entity: body });
          const member = positions[i];
          if (member && member.id != null) riders.push({ id, memberId: member.id });
        }
        seat += receipt.admitted;
      }
      const owed = want - admitted;
      if (owed > 0) kept.push({ ...item, entry: { ...entry, count: owed } });
    }
    this._freightQueue = kept;
    if (riders.length) {
      this._emit('swarm:freightRiders', {
        wave: this._wave,
        stringId: payload.stringId,
        lane: { x0: payload.x0, z0: payload.z0, x1: payload.x1, z1: payload.z1,
          dir: payload.dir === -1 ? -1 : 1 },
        riders,
        tick: this._cursor,
      });
    }
    if (riders.length || kept.length !== queue.length) this._publishThreat();
  },

  /** Queued riders starve on a lane that never runs — after 30 s they gate in ordinarily. */
  _flushStaleFreightQueue() {
    const queue = this._freightQueue;
    if (!queue || queue.length === 0) return;
    const kept = [];
    for (const item of queue) {
      if (this._cursor - (Number.isInteger(item.queuedAt) ? item.queuedAt : 0) >= SWARM_FREIGHT_RIDE_STALE_TICKS) {
        const { rideFreight, ...entry } = item.entry;
        this._pending.push({ ...item, entry: { ...entry, atTick: this._cursor } });
      } else {
        kept.push(item);
      }
    }
    this._freightQueue = kept;
  },

  /**
   * The opening lesson is one hull the pilot is meant to shoot. A foundry collision is not
   * that shot: idle seed 4242 loses the wasp to a wreck at sim 29.9, and the active run loses
   * it to an asteroid at sim 8.3, three seconds after the thrust probe. Either death empties
   * the cohort and releases the pack. This listener runs inside combat:damage, before the
   * lethal check, so restoring hull and armor cancels that death. Shields remain a normal
   * collision consequence because shieldDown is emitted before this listener runs.
   * flags.invuln would also refuse the pilot's gun. The hold clock does not set _lessonReleased,
   * so the guard has to read the clock itself; a player-attributed hit (gun or thrown rock) is the kill
   * the lesson is for and is left alone.
   */
  _holdLessonHull(payload) {
    if (!payload || !payload.origin || payload.origin.kind !== 'collision') return;
    const lesson = this._plan && this._plan.openingLesson;
    if (!lesson || this._lessonReleased) return;
    if (!Number.isFinite(lesson.holdTicks) || this._cursor >= lesson.holdTicks) return;
    const targetId = payload.targetId;
    if (targetId == null || !this._cohort || !this._cohort.has(targetId)) return;
    const playerId = this.state && this.state.playerId;
    if (playerId != null && payload.attackerId === playerId) return;
    const before = payload.before;
    if (!before) return;
    const target = this.state && this.state.entities && typeof this.state.entities.get === 'function'
      ? this.state.entities.get(targetId)
      : null;
    if (!target || target.alive === false) return;
    if (Number.isFinite(before.hull)) target.hull = before.hull;
    // snapshotVitals names this field `armor`; the entity stores it as armorHp.
    if (Number.isFinite(before.armor)) target.armorHp = before.armor;
    // A centerline hit zeros Power, and Power's loss drops drive and weapon together.
    // That is "not actionable" on the next tick, which releases the pack without a kill.
    // The destruction is still pending (it applies at tick+1), so cancelling it here
    // leaves the hull fightable. Only this payload's subsystem is touched, and only the
    // health this hit removed comes back — an earlier chip on that part stays gone.
    this._cancelLessonSubsystemLoss(target, payload);
  },

  _cancelLessonSubsystemLoss(target, payload) {
    const subsystemId = payload && payload.subsystemId;
    if (!subsystemId) return;
    // damageSubsystem has already subtracted `applied` from health. Zero means this hit
    // did not consume the part, so a destroy armed earlier this tick is not ours to clear.
    const applied = Number(payload.subsystemDamage);
    if (!(applied > 0)) return;
    const table = this.state && this.state.combat && this.state.combat.entities;
    const runtime = table && table[target.id];
    if (!runtime || !runtime.subsystems) return;
    const subsystem = runtime.subsystems[subsystemId];
    const tick = this.state.tick >>> 0;
    if (!subsystem || subsystem.lastDamageTick !== tick) return;
    const pending = subsystem.pendingTransition;
    // Armed by this hit: damageSubsystem schedules the destroy for the next tick.
    if (!pending || pending.destroyed !== true || pending.atTick !== tick + 1) return;
    const restored = subsystem.health + applied;
    const cap = Number(subsystem.maxHealth);
    subsystem.health = cap > 0 ? Math.min(cap, restored) : restored;
    subsystem.destroyed = false;
    subsystem.pendingTransition = null;
    if ((runtime.pendingSubsystemTransitionCount | 0) > 0) {
      runtime.pendingSubsystemTransitionCount -= 1;
    }
  },

  /**
   * The opening lesson's hold ends the tick the board runs out of fight — the lone hull dead or
   * disabled — rather than at the authored ceiling. Every held entry advances to one short beat
   * out and the wave clock shrinks by the same shift. A lesson hull the budget refused to admit
   * releases on the same rule: an empty lesson is already over.
   */
  _maybeReleaseOpeningLesson() {
    const lesson = this._plan && this._plan.openingLesson;
    if (!lesson || this._lessonReleased) return;
    if (!Number.isFinite(lesson.holdTicks) || this._cursor >= lesson.holdTicks) return;
    if (this._actionableCohortCount() > 0) return;
    this._lessonReleased = true;
    this._lessonOpenedAt = this._cursor;
    const shift = lesson.holdTicks - (this._cursor + OPENING_LESSON_RELEASE_TICKS);
    if (shift > 0) {
      for (const item of this._pending) {
        const entry = item && item.entry;
        if (entry && Number.isInteger(entry.atTick) && entry.atTick > this._cursor) {
          entry.atTick -= shift;
        }
      }
      if (Number.isInteger(this._durationTicks) && this._durationTicks > shift) {
        this._durationTicks -= shift;
      }
      if (this._swarm && Number.isInteger(this._swarm.durationTicks) && this._swarm.durationTicks > shift) {
        this._swarm.durationTicks -= shift;
      }
    }
    this._spaceOpeningArrivals();
    this._emit('run:openingLessonReleased', { wave: this._wave, tick: this._cursor });
  },

  /**
   * PRI-11a — the owner's read for the Brood's hold: true while this wave's opening
   * beat is still open. The beat's own ledger lives here; the Brood asks the wave
   * owner rather than keeping a second clock of its own.
   */
  openingBeatOpen(wave) {
    const beat = this._openingBeat;
    return !!beat && beat.wave === wave;
  },

  /** A kill also ends the beat in `_resolveCohort`. */
  _updateOpeningBeat() {
    if (!this._openingBeat) return;
    if (this._elapsedSeconds() >= SWARM_OPENING_BEAT_S) return this._endOpeningBeat('clock');
    if (this._openingBeat.courseChecked || this._cursor < SWARM_SPAWN_RETRY_TICKS) return;
    const player = this.state.entities?.get?.(this.state.playerId);
    if (player?.pos && (player.flags?.boosting || foundryUnderWay(player))) {
      const hall = activeFoundryHall(this.state);
      if (!hall) return;
      // He has left without his boost: the pack sets out now, while a door ahead of him can still cut him off.
      if (!player.flags?.boosting) return hall.walls ? undefined : this._endOpeningBeat('acted');
      if (!this._openingBeat.crossingChecked) {
        this._openingBeat.crossingChecked = true;
        if (foundryBoostCrossing(this.state, player, hall)) return this._endOpeningBeat('acted');
      }
      if (Math.hypot(player.pos.x - hall.start.x, player.pos.z - hall.start.z) <= FOUNDRY_START_POCKET_WU) return;
      this._openingBeat.courseChecked = true;
      if (foundryBoostObstructed(this.state, player, hall)) this._endOpeningBeat('acted');
    }
  },

  /** Ends the beat once: owed packages become ordinary due work on the next dispatch. */
  _endOpeningBeat(reason) {
    const beat = this._openingBeat;
    if (!beat) return;
    this._openingBeat = null;
    this._emit('swarm:openingBeatEnded', {
      wave: beat.wave,
      runToken: beat.runToken,
      reason,
      tick: this._cursor,
    });
  },

  _shapeSwarmFire() {
    if (!this._cohort?.size) return;
    const state = this.state;
    // The pilot's first act still opens damage admission elsewhere; it no longer gates fire.
    if (swarmPilotIsActing(state)) noteSwarmPilotAction(state);
    if (this._swarm) this._census(true);
  },

  /**
   * The held batches would otherwise all land inside the release beat: a new pilot who just won
   * the one-on-one meets the whole pack at once. Successive batches keep their order and their
   * shared tick, a breath apart.
   */
  _spaceOpeningArrivals() {
    const ticks = [];
    const cursor = Number.isInteger(this._cursor) ? this._cursor : 0;
    for (const item of this._pending) {
      const entry = item && item.entry;
      if (entry && !entry.chaffSurge && Number.isInteger(entry.atTick) && entry.atTick > cursor) ticks.push(entry.atTick);
    }
    if (ticks.length < 2) return;
    ticks.sort((x, y) => x - y);
    const moved = new Map();
    let prev = null;
    for (const t of ticks) {
      if (moved.has(t)) continue;
      const next = prev == null ? t : Math.max(t, prev + OPENING_ARRIVAL_GAP_TICKS);
      moved.set(t, next);
      prev = next;
    }
    for (const item of this._pending) {
      const entry = item && item.entry;
      if (entry && !entry.chaffSurge && moved.has(entry.atTick)) entry.atTick = moved.get(entry.atTick);
    }
  },

  _swarmReinforcementPick(run, index, forStock = false) {
    const seed = run && Number.isInteger(run.seed) ? run.seed : 1;
    const roster = this._swarm?.roster;
    const newcomer = this._swarm?.newcomer?.enemyId;
    // The stream cannot debut a specialist while its scheduled debut is still owed.
    const heldNewcomer = newcomer && Array.isArray(roster)
      && this._pending.some(it => it?.entry?.debut === true) ? newcomer : null;
    const cached = this._reinforcementPick;
    if (forStock && cached?.seed === seed && cached.wave === this._wave && cached.index === index
      && cached.roster === roster && cached.heldNewcomer === heldNewcomer) return cached;
    const remainingRoster = heldNewcomer ? roster.filter(entry => entry.enemyId !== heldNewcomer) : null;
    const rng = mulberry32(swarmStreamSeed(seed, this._wave, index));
    const archetype = pickSwarmArchetype(this._wave, rng(), remainingRoster?.length ? remainingRoster : roster);
    const pick = { seed, wave: this._wave, index, roster, heldNewcomer, archetype };
    if (forStock) this._reinforcementPick = pick;
    return pick;
  },

  readNextSwarmReinforcementStock(run) {
    if (!run || run.wave !== this._wave || !this._swarm || !this._plan || this._cleared
      || !Number.isSafeInteger(this._reinforceIndex)) return null;
    // When a breath begins the next grant can grow into a surge. Advertise the capacity
    // before spending it, without consulting (and thereby advancing) the pressure ledger.
    const finiteRemaining = this._swarm.killTarget
      ? this._plannedBodies - this._admittedTotal : this._concurrent;
    const batchLimit = Math.min(this._concurrent, finiteRemaining, this._clump()?.[1]
      ?? (swarmPressureIsHolding() ? SWARM_REINFORCE_SURGE_MAX : SWARM_REINFORCE_BATCH));
    if (!(batchLimit > 0)) return null;
    const pick = this._swarmReinforcementPick(run, this._reinforceIndex, true);
    if (pick.stock?.batchLimit !== batchLimit) {
      pick.stock = Object.freeze({ nextStreamIndex: pick.index, enemyId: pick.archetype.enemyId, batchLimit });
    }
    return pick.stock;
  },

  /**
   * The round's own [fewest, most] when its reinforcements come as packs, else null. A plan the
   * course did not author (heavies only, the Circuit) keeps the ordinary stream.
   */
  _clump() {
    return this._plan?.waveId != null && this._swarm?.killTarget > 0 ? this._cast?.clump ?? null : null;
  },

  /**
   * Hold the room at strength. Runs only for a swarm wave; a no-op everywhere else, including on
   * ticks where the room is already full — the common case, and the cheap one.
   */
  _reinforceSwarm(run, opts) {
    if (!this._swarm || !this._plan) return;
    const lesson = this._plan.openingLesson;
    if (lesson && !this._lessonReleased && Number.isFinite(lesson.holdTicks)
      && this._cursor < lesson.holdTicks) return;
    // PRI-11a — while the opening beat is open the three own the room; the stream does
    // not top up beside them. The beat's own clock ends it, never the stream's.
    if (this._openingBeat) return;
    const emergencyOnly = opts?.emergencyOnly === true;
    if (!emergencyOnly && (this._cleared || !this._active)) return;
    if (!emergencyOnly && this._cursor < 0) return;
    // A nonempty room cannot trigger an emergency refill. During a normal
    // gap it does not need to count either the schedule or the freight.
    if (emergencyOnly && this._cohort.size) return;
    let gap = this._reinforceGap;
    if (lesson && Number.isFinite(lesson.holdTicks)) {
      const openedAt = Number.isInteger(this._lessonOpenedAt) ? this._lessonOpenedAt : lesson.holdTicks;
      if (this._cursor - openedAt < OPENING_ARRIVAL_WINDOW_TICKS) gap = Math.max(gap, OPENING_ARRIVAL_GAP_TICKS);
    }
    const cooling = !emergencyOnly && this._cursor - this._lastReinforceTick < gap;
    if (cooling && this._cohort.size) {
      tickSwarmPressureHold();
      return;
    }
    // A held closer is still owed but cannot keep an otherwise empty room waiting.
    const ledger = this._pressureLedger ??= { held: 0 };
    const pendingBodies = this._pendingBodies(ledger);
    const heldClosers = ledger.held;
    const roomIsEmpty = this._cohort.size === 0 && pendingBodies === heldClosers;
    if (emergencyOnly && !roomIsEmpty) return;
    if (cooling && !roomIsEmpty) {
      tickSwarmPressureHold();
      return;
    }

    // Current rounds build pressure with resolved quota progress. Timed plans use elapsed
    // time only for compatibility with older saved/replay plans.
    const durationSeconds = this._durationSeconds();
    const progress = this._swarm.killTarget
      ? this._resolved / Math.max(1, this._plannedBodies)
      : (durationSeconds > 0 ? Math.max(0, Math.min(1, this._elapsedSeconds() / durationSeconds)) : 1);
    const target = Math.min(this._concurrent, Math.round(swarmPressureAt(this._wave, progress) * this._pressureScale));
    const alive = this._cohort.size + pendingBodies - heldClosers;
    const remaining = this._swarm.killTarget
      ? Math.max(0, this._plannedBodies - this._admittedTotal - pendingBodies)
      : target;
    const clump = this._clump();
    // A single queued ship can cover the remaining quota while the room is
    // well below its crowd target. Its four-second hold still has to expire.
    if (alive >= target || remaining <= 0
      || (clump && !roomIsEmpty && target - alive < Math.min(clump[0], remaining))) {
      tickSwarmPressureHold();
      return;
    }
    // A clump waits for a pack-wide hole unless the room is empty.
    const want = clump ? Math.min(clump[1], remaining)
      : Math.min(remaining, swarmReinforceCount(target - alive));
    if (want <= 0) {
      // A zero consult is the running breath refusing a top-up — the same predicate the
      // dispatch clamp reads. A hold whose clock is already out spends inside the consult
      // instead (and clears `holding` there), so it never stands here refusing anything.
      if (swarmPressureSuppressing()) this._stallSuppressed = true;
      return;
    }

    this._lastReinforceTick = this._cursor;
    const index = this._reinforceIndex++;
    const { seed, archetype } = this._swarmReinforcementPick(run, index);
    const gateGroup = swarmGateFor(this._wave, index + 4);
    const ownerId = waveOwnerId(this._wave);
    if (!this._owners.includes(ownerId)) this._owners.push(ownerId);

    const receipt = materializeWaveBatch(this.ctx, {
      ownerId,
      enemyId: archetype.enemyId,
      level: swarmLevel(this._wave),
      count: want,
      gateGroup,
      distance: this._spawnDistance,
      seed,
      wave: this._wave,
      // Reinforcements live above the opening burst's package indices so their placement stream
      // can never collide with a scheduled batch's.
      packageIndex: 64,
      batchIndex: index,
      role: archetype.role,
      swarm: true,
      champion: false,
      arenaId: run && run.arenaId,
    });
    this._requestedTotal += receipt.requested;
    this._admittedTotal += receipt.admitted;
    for (const id of receipt.spawnedIds) {
      this._cohort.set(id, {
        role: archetype.role,
        entity: this.state && this.state.entities && typeof this.state.entities.get === 'function'
          ? this.state.entities.get(id) || null
          : null,
      });
    }
    if (receipt.admitted > 0) {
      // The pack replaced the kills that made room for it, as an ordinary spend does.
      if (clump) resetSwarmPressureState();
      this._publishThreat();
      if (receipt.arrival) this._lightArrivalGate(receipt);
      this._emit('run:waveMaterialized', {
        wave: this._wave,
        role: archetype.role,
        enemyId: archetype.enemyId,
        gateGroup,
        ...(receipt.arrival ? { arrival: receipt.arrival } : {}),
        atTick: this._cursor,
        requested: receipt.requested,
        admitted: receipt.admitted,
        rejected: receipt.rejected,
        tick: this._cursor,
        reinforcement: true,
      });
    }
  },

  /**
   * E4 — the lit gate. A swarm batch never pops in unannounced: a one-second claim-kind
   * beacon flare stands at the exact point the group materialised, drawn by the ordinary
   * buoy/lamp machinery and retired by the wave's own sweep after its second. It is a
   * story-prop, not cover — no physics body, no collision.
   */
  _lightArrivalGate(receipt) {
    const spawn = this.helpers && this.helpers.spawnEntity;
    if (typeof spawn !== 'function' || !receipt || !receipt.arrival) return;
    const now = Number.isFinite(this.state && this.state.simTime) ? this.state.simTime : 0;
    const flare = spawn({
      type: 'beacon',
      pos: { x: receipt.arrival.x, z: receipt.arrival.z },
      vel: { x: 0, z: 0 },
      radius: 5,
      mass: 1e6,
      collides: false,
      physicsBody: false,
      hull: 1,
      hullMax: 1,
      data: {
        parentType: 'story_prop',
        storyPropKind: 'claim_beacon',
        scanLabel: 'Gate flare',
        swarmGateFlare: true,
        tetherable: false,
        masslineTetherable: false,
        gateGroup: receipt.gateGroup || null,
        wave: this._wave,
        expireAt: now + SWARM_GATE_FLARE_S,
        despawnAt: now + SWARM_GATE_FLARE_S,
      },
    });
    if (flare && flare.id != null) {
      if (!this._flares) this._flares = [];
      this._flares.push({ id: flare.id, despawnAt: now + SWARM_GATE_FLARE_S });
    }
  },

  /**
   * The flare is a wave-owned story-prop, not a beacons-system record — nothing else
   * sweeps it, so the wave retires its own lights on the second they were promised for.
   */
  _sweepFlares() {
    if (!this._flares || this._flares.length === 0) return;
    const remove = this.helpers && this.helpers.removeEntity;
    const now = Number.isFinite(this.state && this.state.simTime) ? this.state.simTime : 0;
    let write = 0;
    for (let i = 0; i < this._flares.length; i++) {
      const flare = this._flares[i];
      if (now >= flare.despawnAt) {
        if (typeof remove === 'function') remove(flare.id);
        continue;
      }
      this._flares[write++] = flare;
    }
    this._flares.length = write;
  },

  /** Schedule and freight debt. Only the pressure consult also needs the held share. */
  _pendingBodies(ledger) {
    let total = 0;
    let held = 0;
    const pending = this._pending;
    for (let i = 0, n = pending?.length ?? 0; i < n; i++) {
      const entry = pending[i]?.entry;
      if (!entry) continue;
      const closer = ledger && this._closerHeld(entry);
      const chaff = entry.chaffSurge;
      if (chaff && !closer) continue;
      const count = entry.count;
      if (closer) held += count;
      if (!chaff && Number.isInteger(count) && count > 0) total += count;
    }
    if (ledger) ledger.held = held;
    const freight = this._freightQueue;
    for (let i = 0, n = freight?.length ?? 0; i < n; i++) {
      const count = freight[i]?.entry?.count;
      if (Number.isInteger(count) && count > 0) total += count;
    }
    return total;
  },

  _resolveCohortEntity(id, member) {
    if (member && member.entity && member.entity.alive !== false) return member.entity;
    if (this.state && this.state.entities && typeof this.state.entities.get === 'function') {
      const live = this.state.entities.get(id);
      if (live) return live;
    }
    return member ? member.entity : null;
  },

  /**
   * A survival hull leaves the round's quota when it is dead, when the run itself sends it out
   * (the authored S7/boss-pack rout, `ai.swarmPanicked`, or the Highway Robbery thief running
   * with the purse), or when it surrendered: a surrendered hull is passive and drops out of the
   * hostile target seam, so counting it would strand the round on a ship the pilot cannot
   * select (a scored Gauntlet wave once sat open 246 s that way). Flight alone — a morale
   * scatter, a pacing pin-release, a pirate break-off — never resolves a hull: the round ends
   * on its ships, not on their fear. Boss phases keep their existing defeat authority.
   */
  _memberOutOfFight(id, entity, boss = this._bossIds?.has(id) || entity?.data?.boss != null) {
    const data = entity?.data;
    if (!data || boss) return false;
    const ai = data.ai;
    if (ai && ai.swarmPanicked === true) return true;
    if (data.pirateDisengage?.phase === 'surrender') return true;
    const thief = data.swarmThief;
    return !!(thief && thief.done === true && ai && ai.forceFlee === true);
  },

  _disabledCohortCount() {
    return this._census().disabled;
  },

  _combatRuntimes() {
    return this.state && this.state.combat && this.state.combat.entities || null;
  },

  /**
   * One census of the pack per tick, in cohort insertion order. Every pass that used to walk
   * the cohort (and re-resolve each hull, re-key its combat record and re-derive disabled /
   * out-of-fight) reads these rows instead. The rows are reused objects: nothing is allocated
   * per tick once the pack has reached its high-water size. A census built for this tick is
   * reused until the roster changes (admission, resolution), then rebuilt.
   *
   * Contract: a row caches member state — alive, disabled, data.ai.swarmPanicked, data.swarmThief,
   * data.pirateDisengage and the combat capabilities — as read at build time. That state must not change between
   * census reads inside update() unless the change bumps `_cohort.rev`; a bare entity mutation is
   * invisible until a roster change or the next cursor advance rebuilds the census. A writer that
   * takes a hull out of the fight mid-tick goes through the cohort (set/delete) or bumps the
   * revision, so every later read in the same tick sees the change.
   */
  _census(shapeFire = false) {
    const cohort = this._cohort;
    const c = this._censusState ??= {
      rows: [], callers: [], hunters: [], count: 0, actionable: 0, positioned: 0, disabled: 0,
      cohort: null, rev: -1, cursor: NaN, player: null,
    };
    const rows = c.rows;
    const sameRoster = c.cohort === cohort && typeof cohort?.rev === 'number' && c.rev === cohort.rev;
    if (sameRoster && c.cursor === this._cursor) {
      // A caller may have requested a census before this tick's fire pass.
      if (shapeFire) for (let i = 0; i < c.count; i++) shapeSwarmMemberFire(rows[i].entity);
      return c;
    }
    // Only a membership revision can change the ordered pairs. Plain Maps in standalone
    // hosts have no revision and are enumerated on every census as before.
    if (!sameRoster) {
      let count = 0;
      if (cohort) for (const [id, member] of cohort) {
        const row = rows[count++] ??= {};
        row.id = id;
        row.member = member;
      }
      c.count = count;
      c.cohort = cohort;
      c.rev = cohort?.rev ?? -1;
    }
    this._censusBuilds = (this._censusBuilds || 0) + 1;
    const state = this.state;
    const player = typeof state?.entities?.get === 'function' ? state.entities.get(state.playerId) : null;
    const position = player?.alive !== false && player?.pos;
    const px = position ? position.x : NaN;
    const pz = position ? position.z : NaN;
    const runtimes = this._combatRuntimes();
    const bossIds = this._bossIds;
    let actionable = 0;
    let disabledCount = 0;
    let positioned = 0;
    let callers = 0;
    for (let i = 0; i < c.count; i++) {
      const row = rows[i];
      const { id, member } = row;
      const entity = this._resolveCohortEntity(id, member);
      // The combat-runtime record rides the census row; the per-tick read is an index lookup
      // on the runtime table, never a minted String(id).
      const combat = runtimes ? runtimes[id] || null : null;
      row.entity = entity;
      row.combat = combat;
      row.bossId = !!(bossIds && bossIds.has(id));
      row.dataBoss = !!(entity && entity.data && entity.data.boss != null);
      row.outOfFight = this._memberOutOfFight(id, entity, row.bossId || row.dataBoss);
      row.disabled = entity ? memberDisabled(entity, combat) : false;
      row.actionable = !!entity && entity.alive !== false && !row.outOfFight && !row.disabled;
      const pos = entity?.pos;
      row.dist2 = pos && px === px ? (pos.x - px) ** 2 + (pos.z - pz) ** 2 : NaN;
      if (row.actionable) {
        actionable++;
        if (pos) positioned++;
      }
      if (row.disabled) disabledCount++;
      // Reinforcements are authored on spawn. Keep their live health and turret gates
      // at the original point of use, after stragglers, hunt and last stand.
      if (entity?.data?.reinforcements) c.callers[callers++] = row;
      if (shapeFire) shapeSwarmMemberFire(entity);
    }
    c.callers.length = callers;
    c.actionable = actionable;
    c.positioned = positioned;
    c.disabled = disabledCount;
    c.cursor = this._cursor;
    c.player = player;
    return c;
  },

  /**
   * S10 — the last three come to you. A kill-round down to SWARM_LAST_THREE_MAX or fewer
   * actionable hulls, with every one sitting off-frame, commits them to closing.
   * Brawlers charge and the rest press the ~130 WU ring with pack_pursuit.
   * The rule fires on count and position alone — not on the wave clock — so the tail can
   * never hold a won round open. `swarm:lastThree` names the committed hulls once per
   * wave for edge pointers. Hulls still on-screen leave the fight alone (the player is
   * already engaged); hulls the deeper machinery already committed keep their doctrine.
   */
  _commitLastThree() {
    if (!this._swarm || !this._swarm.killTarget || !this._cohort || this._cohort.size === 0) return;
    const state = this.state;
    if (!state || !state.entities) return;
    const player = state.entities.get(state.playerId);
    if (!player || player.alive === false || !player.pos) return;
    const census = this._census();
    if (!census.positioned || census.positioned > SWARM_LAST_THREE_MAX) return;
    const announce = !this._lastThreeAnnounced && !this._pending?.length;
    const off2 = SWARM_LAST_THREE_OFFSCREEN_WU * SWARM_LAST_THREE_OFFSCREEN_WU;
    let rows;
    for (let i = 0; i < census.count; i++) {
      const { actionable, bossId, id, member, entity } = census.rows[i];
      if (!actionable) continue;
      if (bossId) return;
      if (!entity.pos) continue;
      if (entity.data?.boss != null) return;
      const dx = entity.pos.x - player.pos.x;
      const dz = entity.pos.z - player.pos.z;
      if (dx * dx + dz * dz <= off2) return;
      // Snapshot before the announcement can change the roster. A committed tail
      // with nothing new to report needs no per-tick tuples.
      if (announce || entity.data?.ai?.swarmLastStand !== true) (rows ??= []).push([id, member, entity]);
    }
    if (!rows) return;
    if (announce) {
      this._lastThreeAnnounced = true;
      this._emit('swarm:lastThree', {
        wave: this._wave,
        ids: rows.map(([id]) => id),
        at: rows.map(([, , entity]) => ({ x: entity.pos.x, z: entity.pos.z })),
        tick: this._cursor,
      });
    }
    for (const [, member, entity] of rows) {
      const data = entity && entity.data;
      if (!data || !data.ai || data.ai.swarmLastStand === true) continue;
      // A Bruiser already flies the last-stand charge. Pack pursuit's press
      // would erase its tell, gun window and flank-exposing breakaway.
      if (data.ai.combatDoctrineId !== SWARM_LAST_STAND_DOCTRINE) {
        data.ai.combatDoctrineId = SWARM_LAST_THREE_DOCTRINE;
      }
      data.ai.swarmLastStand = true;
      if (member) member.strayTicks = 0;
    }
  },

  /**
   * A carried survivor keeps its hull and its damage, but not last round's hunt order. The
   * new round's own wave owner decides whether the tail hunts again; a stale aggressive stamp
   * on every carried body would read as a grudge the player never earned.
   */
  _releaseHuntOrders() {
    if (!this._cohort || this._cohort.size === 0) return;
    const playerId = this.state && this.state.playerId != null ? this.state.playerId : null;
    for (const [id, member] of this._cohort.entries()) {
      const entity = this._resolveCohortEntity(id, member);
      const data = entity && entity.data;
      const ai = data && data.ai;
      if (!ai || ai.swarmHunt !== true) continue;
      ai.swarmHunt = false;
      ai.swarmLastStand = false;
      // The hunt's scheduled wake belonged to the old round; the new wave's stream owns
      // arrivals and wakes from here.
      delete ai.nextEventAtT;
      if (data) delete data.nextEventAtT;
      setEntityDoctrine(entity, {
        activity: {
          kind: 'attack_run',
          reason: 'survival_pursuit',
          targetId: playerId,
          anchor: null,
        },
      });
    }
  },

  /**
   * S11 — the last few hostiles hunt the pilot. A round down to SWARM_HUNT_MAX or fewer
   * non-boss hulls, none of which has been inside SWARM_HUNT_RANGE_WU for the quiet window,
   * receives a real ATTACK_RUN order through the ordinary doctrine path and closes at boost
   * speed. The order names the pilot and is an authoritative assignment, so no squad vote,
   * morale fallback, egress beat or Enemy Mind waypoint can keep the hull parked across the
   * hall. Scored bosses are exempt: their pressure belongs to the Maw's stall clock (capitalBossEncounters._stepMawStall).
   */
  _commitHunt() {
    if (!this._swarm || !this._cohort || this._cohort.size === 0) return;
    const state = this.state;
    if (!state || !state.entities || typeof state.entities.get !== 'function') return;
    const player = state.entities.get(state.playerId);
    if (!player || player.alive === false || !player.pos) return;
    const hall = activeFoundryHall(state);
    const range2 = SWARM_HUNT_RANGE_WU * SWARM_HUNT_RANGE_WU;
    let eligibleCount = 0;
    const census = this._census();
    for (let i = 0; i < census.count; i++) {
      const row = census.rows[i];
      if (!row.actionable || swarmBossHoldsOff(census, row)) continue;
      const entity = row.entity;
      // A ship still riding the freight is on its way: the train brings it, no order does.
      if (!entity?.pos || entity.data?.swarmFreightRider) continue;
      if (eligibleCount < SWARM_HUNT_MAX) census.hunters[eligibleCount] = row;
      eligibleCount++;
      const dx = entity.pos.x - player.pos.x;
      const dz = entity.pos.z - player.pos.z;
      const distance2 = dx * dx + dz * dz;
      // Any reachable hull resets the whole pack's quiet clock.
      if (distance2 <= range2 && !swarmMemberWalledOff(hall, entity, player, false)) {
        this._huntQuietTicks = 0;
        return;
      }
    }
    // Even a larger pack accrues time at range. Killing the fourth ship can order
    // an immediate hunt if the rest have already spent six seconds out of reach.
    if (eligibleCount === 0) {
      this._huntQuietTicks = 0;
      return;
    }
    this._huntQuietTicks = (this._huntQuietTicks || 0) + 1;
    if (eligibleCount > SWARM_HUNT_MAX || this._huntQuietTicks < SWARM_HUNT_QUIET_TICKS) return;
    // The same ordered shortlist is valid through these doctrine writes. The only
    // event is the announcement after the last order, and it owns its own id array.
    const ids = this._huntAnnounced ? null : [];
    for (let i = 0; i < eligibleCount; i++) {
      const { id, entity } = census.hunters[i];
      const data = entity.data || (entity.data = {});
      const ai = data.ai || (data.ai = {});
      if (ai.swarmHunt !== true) {
        wakeSwarmHunter(state, entity, `${SWARM_HUNT_REASON_PREFIX}${this._wave}`, this._cursor);
      }
      if (ids) ids.push(id);
    }
    if (ids) {
      this._huntAnnounced = true;
      // One pulse for the off-screen arrows: the pilot learns the tail is coming before it
      // re-enters the frame. Presentation only; no order depends on this receipt.
      this._emit('swarm:hunt', { wave: this._wave, ids, tick: this._cursor });
    }
  },

  _isBossHull(id, member) {
    if (this._bossIds && this._bossIds.has(id)) return true;
    const entity = this._resolveCohortEntity(id, member);
    const data = entity && entity.data;
    return !!(data && data.boss != null);
  },

  _commitStragglers() {
    if (!this._swarm || !this._swarm.killTarget || !this._cohort || this._cohort.size === 0) return;
    // A live body never waits for the rest of the quota: outstanding inbound bodies are not
    // cohort members yet, and this hull's own stray clock is already the arrival grace. A
    // stalled ledger (a pending batch retrying a refused arrival, clamp-dropped chaff the
    // stream cannot refill while far stragglers hold the room) must not park a distant survivor
    // either.
    const state = this.state;
    if (!state || !state.entities) return;
    const player = state.entities.get(state.playerId);
    if (!player || player.alive === false || !player.pos) return;
    const hall = activeFoundryHall(state);
    const joined = pilotReach(state);
    const structuralLeash = hall ? SWARM_HALL_STRAGGLER_LEASH_WU : SWARM_STRAGGLER_LEASH_WU;
    const census = this._census();
    for (let i = 0; i < census.count; i++) {
      const row = census.rows[i];
      const id = row.id;
      const member = row.member;
      const entity = row.entity;
      if (!entity || !entity.pos) continue;
      const data = entity.data || {};
      // Lagrange's opening pair is not lost: it is waiting at the star for the pilot to come.
      // Nor is a ship on the freight: its train is bringing it, and gives it up on a clock.
      if (data.starOrbit === true || data.swarmFreightRider) continue;
      // Nor is a guard: it keeps the doorway it was given. Once no wall lets it reach the pilot, nobody can end the
      // round without it, and it comes back like any other.
      const cutOff = swarmMemberCutOff(hall, joined, entity);
      if (data.foundryGuard && !cutOff) { member.strayTicks = 0; continue; }
      const boss = swarmBossHoldsOff(census, row);
      // A lone screen with no reinforcements left has nothing to orbit. Wake
      // it immediately, even on camera. Its own guns and engines finish the pass.
      const escort = census.actionable === 1 && row.actionable && this._admittedTotal >= this._plannedBodies
        && (data.lootTableId === 'warden_escort' || data.lootTableId === 'pd_screen_escort')
        && this._pendingBodies() === 0;
      const leash = boss ? SWARM_STRAGGLER_LEASH_WU : swarmStragglerLeashFor(entity, structuralLeash);
      // Beyond the leash only a boss's pull deadline depends on the walls.
      const inside = !escort && row.dist2 < leash * leash;
      const walledOff = cutOff || (hall && (inside || boss) && swarmMemberWalledOff(hall, entity, player, boss));
      if (inside && !walledOff) { member.strayTicks = 0; continue; }
      if (!row.actionable) continue;
      member.strayTicks = escort ? 0 : (member.strayTicks || 0) + 1;
      if (!escort && !(member.strayTicks >= SWARM_STRAGGLER_GRACE_TICKS)) continue;
      // Compare real progress over the two seconds of the hunt. A velocity
      // pointing through a wall says nothing about whether the gap closed.
      if (!boss && member.strayTicks === SWARM_STRAGGLER_GRACE_TICKS) member.huntRange2 = row.dist2;
      const huntReason = `${SWARM_HUNT_REASON_PREFIX}${this._wave}`;
      const hasOrder = data.ai && data.ai.swarmHunt === true
        && data.ai.activity && data.ai.activity.kind === 'attack_run'
        && data.ai.activity.reason === huntReason && data.ai.activity.targetId === state.playerId;
      if (!boss && data.ai
          && (!hasOrder || (escort && data.ai.combatDoctrineId !== SWARM_LAST_STAND_DOCTRINE))) {
        if (escort) breakSwarmGuard(entity, state.tick);
        data.ai.combatDoctrineId = SWARM_LAST_STAND_DOCTRINE;
        data.ai.swarmLastStand = true;
        wakeSwarmHunter(state, entity, huntReason, this._cursor);
      }
      // A boss flies itself back to the pilot. One still far off after half a minute is caught on something.
      // A blocked recovery is a deferred spawn. Never repeat a full seat
      // search for every stranded hull on every physics step.
      const due = member.strayTicks - SWARM_STRAGGLER_GRACE_TICKS
        - (boss && !walledOff ? SWARM_BOSS_PULL_TICKS : SWARM_STRAGGLER_PULL_TICKS);
      if (due >= 0 && due % SWARM_SPAWN_RETRY_TICKS === 0
        && (boss || (data.ai && data.ai.swarmHunt === true))) {
        // Real contact restarts the quiet window. A ship outside the hall
        // or in a sealed room still needs its return through a valid door.
        if (!cutOff && (!hall || foundryHallEnclosed(hall, entity.pos.x, entity.pos.z))
            && inSwarmFight(state, entity)) {
          member.strayTicks = 0;
          continue;
        }
        // Let an approaching pilot or hunter finish the last stretch.
        // Each extension must close at least one more hull radius.
        if (!boss && !cutOff && row.dist2 <= SWARM_STRAGGLER_LEASH_WU ** 2
            && Math.sqrt(member.huntRange2) - Math.sqrt(row.dist2) >= (entity.radius || 10)
            && !swarmMemberWalledOff(hall, entity, player, false)) {
          member.huntRange2 = row.dist2;
          member.strayTicks = SWARM_STRAGGLER_GRACE_TICKS;
          continue;
        }
        const seat = cutOff ? findSwarmReturnDoor(state, hall, entity, player)
          : findSwarmStragglerPullSeat(state, entity, player, leash);
        if (seat) {
          const from = { x: entity.pos.x, z: entity.pos.z };
          relocateSwarmStraggler(entity, seat);
          const native = this.ctx && this.ctx.registry && typeof this.ctx.registry.get === 'function'
            ? this.ctx.registry.get('physics')?._sg02 : null;
          if (native && typeof native.resyncEntityPose === 'function') native.resyncEntityPose(entity);
          member.strayTicks = 0;
          this._emit('swarm:stragglerPulled', {
            wave: this._wave, id, tick: this._cursor,
            from: { x: from.x, z: from.z }, to: { x: seat.x, z: seat.z },
          });
        }
      }
    }
  },

  _commitLastStand() {
    if (!this._cohort || this._cohort.size === 0) return;
    const swarmKillRound = !!(this._swarm && this._swarm.killTarget);
    if (swarmKillRound) {
      // Same stalemate as the distant pursuit above: inside the finite duration the ledger
      // check is already implied by the clock; past it, owed quota is debt. A late tail
      // commits regardless of what the stream still owes — it still has to be killed, and
      // _checkCleared still waits for the full quota before clearing.
      if (this._elapsedSeconds() < this._durationSeconds()) return;
    } else {
      // An ordinary/scored wave owns the same tail the swarm clock was built for: once every
      // scheduled threat is in the field and the wave has outlived its round budget — the
      // plan's authored completionRules.durationTicks when it declares one, else the same
      // finite wave duration a swarm round uses — the last few live hulls stop orbiting at
      // range and commit to the pilot. A kited survivor that holds a won round open for
      // minutes (player-truth gauntlet-repaired: one wasp jousted 5–8 km out for 300+ s) is
      // a cleanup chore, not a fight. Nothing is resolved or removed here: the committed
      // body stays actionable and still has to be killed.
      if (this._swarm) return; // a legacy timed swarm still clears on its own clock
      if (this._pending && this._pending.length) return;
      if (!playerIsAlive(this.state)) return;
      const authored = this._plan && this._plan.completionRules
        && Number.isInteger(this._plan.completionRules.durationTicks)
        && this._plan.completionRules.durationTicks > 0
        ? this._plan.completionRules.durationTicks : 0;
      const budgetSeconds = authored > 0 ? authored / 60 : this._durationSeconds();
      if (this._elapsedSeconds() < budgetSeconds) return;
    }
    const census = this._census();
    if (census.actionable > SWARM_LAST_STAND_MAX) return;
    for (let i = 0; i < census.count; i++) {
      const row = census.rows[i];
      if (!row.actionable || this._bossIds?.has(row.id)) continue;
      const entity = this._resolveCohortEntity(row.id, row.member);
      const data = entity && entity.data;
      if (!data || !data.ai || data.ai.swarmLastStand === true) continue;
      // A boss hull is never the tail this commitment exists to close.
      if (data.boss != null) continue;
      data.ai.combatDoctrineId = SWARM_LAST_STAND_DOCTRINE;
      data.ai.swarmLastStand = true;
    }
  },

  /**
   * A wounded Reaver calls once. Kill it before the horn ends to stop the
   * launch. Kill it afterwards and the admitted Wasps scatter. The wave
   * owner admits the pack through the ordinary gate and spawn budget.
   */
  _swarmPackCalls() {
    if (!this._swarm || !this._cohort || this._cohort.size === 0) return;
    // R45-MAW-END — a routed pack does not call for more; the round is closing.
    if (this._bossRouted) return;
    if (!Array.isArray(this._pending)) return;
    const entities = this.state && this.state.entities;
    if (typeof entities?.get !== 'function') return;
    let seed;
    const { callers } = this._census();
    for (let i = 0; i < callers.length; i++) {
      const { id, member, entity, combat } = callers[i];
      if (!entity || entity.alive === false || entity !== member.entity || entities.get(id) !== entity) continue;
      const data = entity.data;
      const call = data && data.reinforcements;
      if (!call || data.swarmPackCalled === true) continue;
      if (Number.isFinite(call.turretsLostAtLeast)) {
        if (turretLossCount(combat) < call.turretsLostAtLeast) continue;
      }
      const threshold = Number.isFinite(call.hullThreshold) ? call.hullThreshold : 0.3;
      const hullMax = Number.isFinite(entity.hullMax) && entity.hullMax > 0 ? entity.hullMax : 1;
      if (!Number.isFinite(entity.hull) || entity.hull / hullMax > threshold) continue;
      if (seed === undefined) {
        const run = liveSurvivalRun(this.state);
        seed = run && Number.isInteger(run.seed) ? run.seed : 1;
      }
      data.swarmPackCalled = true;
      const index = (this._packCallIndex = (this._packCallIndex || 0) + 1);
      const rng = mulberry32(swarmStreamSeed(seed, this._wave, SWARM_PACK_CALL_SEED_OFFSET + index));
      const range = Array.isArray(call.count) && call.count.length >= 2 ? call.count : [1, 2];
      const lo = Number.isFinite(range[0]) ? Math.max(1, Math.floor(range[0])) : 1;
      const hi = Number.isFinite(range[1]) ? Math.max(lo, Math.floor(range[1])) : lo;
      const count = lo + Math.floor(rng() * (hi - lo + 1));
      const type = typeof call.type === 'string' ? call.type : 'wasp_swarmer';
      const rosterRow = this._swarm && Array.isArray(this._swarm.roster)
        ? this._swarm.roster.find((row) => row && row.enemyId === type) : null;
      // The caller's own coordinates ride the telegraph so the presentation layer can put the
      // signal flare and beacon ring on the calling hull, and packCallUntil lets the target
      // panel read CALLING PACK for exactly the reinforcement lead time.
      const callNowS = Number.isFinite(this.state && this.state.simTime) ? this.state.simTime : 0;
      if (entity.data) entity.data.packCallUntil = callNowS + (SWARM_PACK_CALL_LEAD_TICKS / 60);
      this._emit('ai:telegraph', { entityId: id, kind: 'pack_call', doctrineId: 'pack_call',
        x: entity.pos && entity.pos.x, z: entity.pos && entity.pos.z,
        durationTicks: SWARM_PACK_CALL_LEAD_TICKS, tick: this._cursor });
      this._pending.push({ caller: member, entry: {
        atTick: this._cursor + SWARM_PACK_CALL_LEAD_TICKS,
        count,
        enemyId: type,
        role: rosterRow && rosterRow.role,
        gateGroup: swarmGateFor(this._wave, SWARM_PACK_CALL_SEED_OFFSET + index),
        callerId: id,
      }, index: SWARM_PACK_CALL_SEED_OFFSET + index });
    }
  },

  _actionableCohortCount() {
    return this._census().actionable;
  },

  /**
   * The light swarm (settings.gameplay.lightSwarm): the round's light kinds leave the ship schedule and its
   * stream and arrive as rows instead, in far larger numbers. Champions, debuts, walls, named and freight
   * bodies stay ships. With the switch off this returns at once and the round is untouched.
   */
  _planLight(run, wave) {
    const swarm = this._swarm;
    if (!bigSwarmOn(this.state.settings) || !this.helpers?.pack) return;
    if (!swarm || swarm.circuit || !(swarm.killTarget > 0) || run.telemetry?.saucerFlight) return;
    // The staged Foundry deals its own ships, and the crowd's arcs do not know its walls.
    if (foundryStageAt(foundryLevelOf(run), wave)) return;
    const isLight = (id) => LIGHT_KIND_IDS.includes(id);
    const stays = (entry) => !isLight(entry.enemyId) || entry.champion === true || entry.debut === true
      || entry.wall === true || entry.rideFreight === true || !!entry.characterScoreId;
    const roster = Array.isArray(swarm.roster) && swarm.roster.length ? swarm.roster : swarmRosterFor(wave);
    const weigh = (list) => list.reduce((sum, e) => sum + (Number(e.weight) || 0), 0);
    const lightRoster = roster.filter((e) => isLight(e.enemyId));
    const shipRoster = roster.filter((e) => !isLight(e.enemyId));
    const recipe = lightEncounterFor(run.arenaId, wave);
    const taken = this._pending.filter((item) => !stays(item.entry));
    this._pending = this._pending.filter((item) => stays(item.entry));
    if (recipe) this._keepShips(recipe.ships);
    // Only a full ship can carry stolen Scrap or sing for the Choir.
    // Keep its first authored entrance and charge the crowd for the rest.
    const twist = swarmCourseFor(wave, run.arenaId)?.twistId;
    const actor = twist === 'highway_robbery' ? 'reaver_pirate' : twist === 'choir' ? 'choir_zealot' : null;
    if (actor && !this._pending.some(item => item.entry.enemyId === actor)) {
      const at = taken.findIndex(item => item.entry.enemyId === actor && item.entry.count > 0);
      if (at >= 0) {
        const { index, entry } = taken[at];
        this._pending.push({ index, entry: { ...entry, count: 1 } });
        taken[at] = { index, entry: { ...entry, count: entry.count - 1 } };
      }
    }
    // The opening beat waits for a first ship to fall. With none left to open it, the crowd opens the round.
    if (this._openingBeat && !this._pending.some((item) => item.entry.afterOpeningBeat !== true)) this._openingBeat = null;
    const scheduledShips = this._pending.reduce((n, item) => n + (item.entry.count || 0), 0);
    const all = weigh(roster);
    const lightShare = all > 0 ? weigh(lightRoster) / all : 1;
    const ships = recipe ? scheduledShips : shipRoster.length
      ? Math.max(scheduledShips, Math.round(swarm.killTarget * (1 - lightShare))) : scheduledShips;
    swarm.roster = shipRoster.length ? shipRoster : roster;
    this._plannedBodies = ships + this._carriedAdmitted;
    const kinds = lightRoster.length ? lightRoster
      : taken.map((item) => ({ enemyId: item.entry.enemyId, weight: item.entry.count || 1 }));
    if (recipe) this._concurrent = Math.max(1, ships);
    // sent: asked for and not taken back. refused: could never be born, so the round does not wait for them.
    // The battle core writes `cohort` as bodies are really born, or are lost with the table.
    this._light = { total: recipe?.total ?? waveLightCount(wave), sent: 0, dead: 0, arc: 0, nextAt: 0, recipe,
      shape: recipe?.arc ?? LIGHT_ARC, refused: 0, peak: 0, heldTicks: 0,
      cohort: { born: 0, cancelled: 0, withdrawn: 0 },
      roster: recipe?.roster ?? (kinds.length ? kinds : [{ enemyId: 'wasp_swarmer', weight: 1 }]) };
    // The pay ledger shares out what the replaced ships would have paid, so it must know how many and which.
    const takenCount = taken.reduce((n, item) => n + (item.entry.count || 0), 0);
    this.bus.emit('light:planned', { wave, total: this._light.total, level: swarmLevel(wave),
      replaced: Math.max(takenCount, swarm.killTarget - ships),
      mix: this._light.roster.map((e) => ({ role: e.role, weight: Number(e.weight) || 1 })) });
  },

  /** An authored crowd names its full ships: the schedule keeps that many of each, in its own order. */
  _keepShips(ships) {
    const left = { ...ships };
    this._pending = this._pending.flatMap((item) => {
      const count = Math.min(item.entry.count || 0, left[item.entry.enemyId] || 0);
      left[item.entry.enemyId] -= count;
      return count > 0 ? [{ ...item, entry: { ...item.entry, count } }] : [];
    });
  },

  /** Bodies the table took back, queued or alive, are owed again. */
  _reclaimLight(light) {
    const { cohort } = light;
    light.sent -= cohort.cancelled + cohort.withdrawn;
    cohort.cancelled = cohort.withdrawn = 0;
  },

  /** The most light ships really alive at once this round, and how long the crowd stood at its authored size. */
  _countLight() {
    const light = this._light, pack = this.helpers?.pack;
    if (!light || !pack) return;
    const living = pack.living?.() ?? pack.count();
    light.peak = Math.max(light.peak, living);
    if (light.recipe && living >= light.recipe.hold) light.heldTicks++;
  },

  /** Where one ship of an arc starts: turned round the pilot until it is inside the room and off its star and planet. */
  _lightSpot(at, angle, reach) {
    const level = activeSwarmSpaceLevel(this.state);
    const spot = (turn) => ({ x: at.x + Math.cos(angle + turn) * reach, z: at.z + Math.sin(angle + turn) * reach });
    if (!level) return spot(0);
    const cx = level.at?.x || 0, cz = level.at?.z || 0;
    const off = (p, body) => !body || Math.hypot(p.x - cx - body.x, p.z - cz - body.z) > body.radius + LIGHT_SPOT_MARGIN;
    for (const turn of LIGHT_SPOT_TURNS) {
      const p = spot(turn);
      if (Math.abs(p.x - cx) < level.halfX - LIGHT_SPOT_MARGIN && Math.abs(p.z - cz) < level.halfZ - LIGHT_SPOT_MARGIN
        && off(p, level.vortex) && off(p, level.planet)) return p;
    }
    return spot(Math.PI);
  },

  /** One arc: on a bearing the run's seed picks, or down the lane an authored crowd is using now. */
  _dispatchLight(run) {
    const light = this._light;
    if (light) this._reclaimLight(light);
    if (!light || light.sent >= light.total || this._cursor < light.nextAt || this._openingBeat) return;
    const player = this.state.entities?.get?.(this.state.playerId);
    if (!player?.pos) return;
    const rng = mulberry32(swarmStreamSeed(run.seed, this._wave, LIGHT_STREAM + light.arc));
    const { shape, recipe } = light;
    const now = recipe && lightBeatAt(recipe, light.dead / light.total);
    const bearing = now ? now.lanes[light.arc % now.lanes.length] * Math.PI / 180 : rng() * Math.PI * 2;
    const total = light.roster.reduce((sum, e) => sum + (Number(e.weight) || 1), 0);
    const size = Math.min(shape.size, light.total - light.sent, now ? now.live - this.helpers.pack.count() : Infinity);
    if (size <= 0) return;
    const hall = !recipe && activeFoundryHall(this.state);
    const seat = hall && foundryLightSeats(this.state, hall);
    let refused = 0, blocked = 0;
    for (let i = 0; i < size; i++) {
      let roll = rng() * total, pick = light.roster[0];
      for (const entry of light.roster) {
        roll -= Number(entry.weight) || 1;
        if (roll <= 0) { pick = entry; break; }
      }
      const angle = bearing + (rng() - 0.5) * shape.spreadRad;
      const reach = (recipe ? recipe.reach : this._spawnDistance) + rng() * shape.depthWu;
      const at = recipe ? this._lightSpot(player.pos, angle, reach)
        : seat ? seat(angle, reach, pick.enemyId)
        : { x: player.pos.x + Math.cos(angle) * reach, z: player.pos.z + Math.sin(angle) * reach };
      if (!at) { blocked++; continue; }
      if (this.helpers.pack.spawn({ enemyId: pick.enemyId, swarm: true, x: at.x, z: at.z, cohort: light.cohort }) === false) refused++;
    }
    light.sent += size - refused - blocked;
    light.total -= refused;
    light.refused += refused;
    light.arc += 1;
    light.nextAt = Math.max(0, this._cursor) + shape.gapTicks;
  },

  _lightOwed() {
    return !!this._light && (this._light.sent < this._light.total || this.helpers.pack.count() > 0);
  },

  _onLightKilled(payload) {
    if (this._light) this._light.dead = Math.min(this._light.total, this._light.dead + (payload?.removedCount || 0));
  },

  _checkCleared(run) {
    if (this._cleared || !this._active) return;
    if (!this._swarm) {
      if (this._pendingBodies() > 0) return;
      const census = this._census();
      for (let i = 0; i < census.count; i++) {
        const row = census.rows[i];
        if (row.actionable && (!this._blockingRoles.size || this._blockingRoles.has(row.member?.role))) return;
      }
      this._retireDisabledLeftovers();
      return this._finishWave(run);
    }
    // A death at the boundary is a death. Let the star release its last piece first.
    if (run.phase !== 'active' || !playerIsAlive(this.state) || lagrangeStarBusy(this.state)) return;
    const kind = this._swarm.circuit?.kind;
    if (kind === 'defend') {
      if (this._defendBeaconId == null) return;
      const dead = this._defendBeaconLost();
      const timeUp = this._elapsedTicks() >= this._durationTicks;
      if (!dead && !timeUp) return;
      if (dead) this._cutCircuitPurse('circuit_beacon_lost');
      return this._finishWave(run, kind, dead, !dead);
    }
    if (kind === 'escort') {
      if (this._escortId == null) return;
      const dead = this._escortLost();
      const arrived = this._escortArrived === true;
      if (!dead && !arrived) return;
      if (dead) this._cutCircuitPurse('circuit_escort_lost', CIRCUIT_ESCORT_PURSE_CUT);
      return this._finishWave(run, kind, dead, arrived);
    }
    if (kind === 'nodes' || kind === 'hold' || kind === 'collect' || kind === 'commander' || kind === 'reach') {
      if (this._circuitObjectiveMet()) this._finishWave(run, kind);
      return;
    }
    const ending = foundryEndingOf(this.state, this._stage);
    if (ending && !this._trainSent && foundryWallDown(this.state, ending)) {
      this._trainSent = true;
      sendFoundryTrain(this.bus, ending);
    }
    if (ending?.kind === 'fly_through' && foundryFlownThrough(this.state, ending)) {
      this._letTheRestGo();
      return this._finishWave(run, null, false, false, ending.kind);
    }
    // Corpses can linger after resolving. A timed round leaves survivors in the room.
    if (this._swarm.killTarget) {
      if (this._admittedTotal < this._plannedBodies || this._pendingBodies() > 0 || this._actionableCohortCount() > 0) return;
      if (this._lightOwed()) return;
      // Before the wall is asked about: the late ships come when the count is down to nobody.
      this._retireDisabledLeftovers();
      if (ending && (ending.kind === 'fly_through' || !foundryWallDown(this.state, ending))) return;
    } else if (kind === 'survive'
      ? this._elapsedTicks() < this._durationTicks
      : this._elapsedSeconds() < this._durationSeconds()) return;
    this._finishWave(run);
  },

  /** The pilot is through the door. Nobody else comes, and whoever is still flying is not his. */
  _letTheRestGo() {
    this._pending = [];
    this._freightQueue = [];
    this._plannedBodies = this._admittedTotal;
    for (const [id, { entity }] of this._cohort.entries()) {
      if (entity && entity.alive !== false) {
        letGo(entity, this.helpers);
        this._letGo.push({ entity, life: entity.occupantGeneration ?? null, seen: 0 });
        this._left += 1;
      }
      this._resolveCohort(id);
    }
  },

  _finishWave(run, circuitKind, lost, secured, endingKind) {
    const swarm = this._swarm;
    const spec = swarm?.circuit;
    // Brood hold no round open: pay for any that died this step before the round stops being live.
    this.helpers?.broodRows?.settle?.();
    this._cleared = true;
    this._active = false;
    // Final progress comes before the clear receipt. Listeners can read the closed wave.
    if (swarm) this._publishWaveProgress({ force: true });
    const receipt = { wave: this._wave };
    if (swarm) {
      receipt.completionKind = circuitKind || endingKind || (this._swarm.killTarget ? 'cohort' : 'duration');
      if (circuitKind === 'escort' || circuitKind === 'defend') {
        receipt.objectiveName = null;
        receipt.killWord = lost ? (circuitKind === 'escort' ? 'Freighter lost' : 'Beacon lost') : null;
        receipt.found = secured ? 1 : 0;
        receipt.total = circuitKind === 'escort' ? 1 : spec.need;
      } else if (circuitKind) {
        receipt.objectiveName = spec.commanderName || null;
        receipt.killWord = circuitKind === 'commander' ? `${spec.commanderName} down` : null;
        receipt.found = circuitKind === 'collect' ? this._coresFound
          : circuitKind === 'nodes' ? spec.nodesDown
            : circuitKind === 'commander' ? 1 : spec.fill;
        receipt.total = spec.need;
      } else if (this._swarm.killTarget > 0) {
        receipt.objectiveKind = this._plan?.objective?.kind || 'resolve_hostiles';
        receipt.objectivePopulation = this._plan?.objective?.population || 'ships';
        receipt.supplementalPopulation = this._plan?.objective?.supplementalPopulation || 'brood';
      }
      receipt.durationTicks = circuitKind === 'escort' ? this._cursor : this._durationTicks;
    }
    const light = this._light;
    if (light) receipt.light = { total: light.total, born: light.cohort.born, killed: light.dead, refused: light.refused,
      peak: light.peak, hold: light.recipe?.hold ?? 0, heldTicks: light.heldTicks };
    receipt.requested = this._requestedTotal;
    receipt.admitted = this._admittedTotal;
    // Ships that ran or gave up are nobody's kill: the clear Scrap is not cut for them.
    if (swarm) { receipt.killed = this._resolved; receipt.left = this._left; }
    receipt.survivors = this._cohort.size;
    receipt.disabledSurvivors = this._disabledCohortCount();
    receipt.starved = !circuitKind && this._requestedTotal > 0 && this._admittedTotal === 0;
    receipt.tick = this._cursor;
    receipt.runWave = Number.isInteger(run?.wave) ? run.wave : this._wave;
    this._emit(WAVE_CLEARED_SEAM, receipt);
  },

  /**
   * D195 — a pressure hold only unwinds while the stream keeps consulting it: every breath tick
   * is a `swarmReinforceCount` call. A hold that lands while the schedule still owes bodies can
   * freeze instead — held batches keep the room census at target, so the decision is never
   * reached again — and the round starves on a quota nothing can deliver. Count consecutive
   * sim-ticks that still owe kills, where the hold suppressed a dispatch or a top-up, and no
   * spawn or resolution landed; past a conservative window the owner lifts the hold with the
   * same reset teardown and a fresh run already use. Any spawn or kill resets the clock.
   */
  _watchSwarmStall() {
    const suppressed = this._stallSuppressed === true;
    this._stallSuppressed = false;
    const progressed = this._resolved !== this._stallSeenResolved
      || this._admittedTotal !== this._stallSeenAdmitted;
    this._stallSeenResolved = this._resolved;
    this._stallSeenAdmitted = this._admittedTotal;
    const quotaOwed = !!this._swarm && this._swarm.killTarget > 0
      && !this._cleared
      && this._resolved < this._plannedBodies;
    if (!suppressed || !quotaOwed || progressed) {
      this._stallTicks = 0;
      return;
    }
    this._stallTicks += 1;
    if (this._stallTicks < SWARM_STALL_RELEASE_TICKS) return;
    const heldTicks = this._stallTicks;
    this._stallTicks = 0;
    // The lightest lawful release: drop the hold. Held batches dispatch on the next tick and
    // the reservoir decision is consultable again — the stream's own law resumes the round.
    resetSwarmPressureState();
    this._emit('swarm:stallReleased', {
      wave: this._wave,
      heldTicks,
      cause: 'pressure_hold',
    });
  },

  // ---- lifecycle ------------------------------------------------------------

  _resetWave() {
    this._plan = null;
    this._cast = null;
    this._sourcePlan = null;
    this._wave = 0;
    this._pending = [];
    this._freightQueue = [];
    this._cohort = new CohortMap();
    this._blockingRoles = new Set();
    this._cursor = -1;
    // The census caches hull state keyed by roster revision; a new run must not keep the
    // previous run's rows or the entities they point at alive.
    this._censusState = null;
    this._active = false;
    this._started = false;
    this._cleared = false;
    this._admittedTotal = 0;
    this._requestedTotal = 0;
    this._plannedBodies = 0;
    this._light = null;
    this._resolved = 0;
    this._carriedAdmitted = 0;
    this._spawnDistance = SURVIVAL_SPAWN_DISTANCE;
    this._massGapAnchor = null;
    this._swarm = null;
    this._stage = null;
    this._nobodyTicks = 0;
    this._trainSent = false;
    this._rewardReferenceKills = 0;
    this._durationTicks = 0;
    this._waveStartedSimTime = null;
    this._lastProgressSecond = null;
    this._concurrent = 0;
    this._pressureScale = 1;
    this._reinforceGap = 24;
    this._reinforceBatch = 3;
    this._reinforceIndex = 0;
    this._reinforcementPick = null;
    this._lastReinforceTick = -9999;
    this._lessonReleased = false;
    this._lessonOpenedAt = null;
    this._openingBeat = null;
    this._stallSuppressed = false;
    this._stallTicks = 0;
    this._stallSeenResolved = 0;
    this._stallSeenAdmitted = 0;
    this._bossIds = new Set();
    this._bossRouted = false;
    this._clearCircuitMark();
    this._clearCircuitCores();
    this._defendBeaconId = null;
    this._escortId = null;
    this._escortArrived = false;
    this._coresFound = 0;
    // A capital champion's fight record never outlives its wave: terminal, surviving or
    // run-ended, the next wave (or teardown) starts from an empty fight ledger.
    if (this._capitalFightId) {
      this._emit('capitalBoss:detach', { fightId: this._capitalFightId });
      this._capitalFightId = null;
    }
    if (this._characterFightId) {
      this._emit('capitalBoss:detach', { fightId: this._characterFightId });
      this._characterFightId = null;
    }
  },

  _teardown() {
    this._resetWave();
    // The pack-call counter belongs to one run, not one wave: a same-seed retry must replay the
    // first run's calls. Resetting it in _resetWave would move wave 2+ pack seeds inside a run.
    this._packCallIndex = 0;
    this._letGo = [];
    const budget = this.ctx && this.ctx.helpers && this.ctx.helpers.spawnBudget;
    if (budget && typeof budget.release === 'function') {
      for (const ownerId of this._owners || []) budget.release(ownerId);
    }
    this._owners = [];
  },

  /**
   * Startup content audit — runs once per system init (the default route's boot). Reports are
   * loud but NEVER thrown: a typo'd catalog row must light up the log, not kill the route.
   * Channels: one console.error summary, one console.warn per issue (systems-style warn), and
   * a `survival:contentIssues` bus event for observers/diagnostics.
   */
  _reportContentIssues() {
    let issues = null;
    try {
      issues = collectContentCatalogIssues();
    } catch (err) {
      try {
        if (typeof console !== 'undefined' && console.error) {
          console.error('[survivalWave] content catalog audit failed to run', err);
        }
      } catch { /* reporting must never throw */ }
      return;
    }
    if (!issues || issues.length === 0) return;
    try {
      if (typeof console !== 'undefined' && console.error) {
        console.error(`[survivalWave] content catalog audit: ${issues.length} issue(s)`);
      }
      if (typeof console !== 'undefined' && console.warn) {
        for (const item of issues) {
          const where = item.path ? `${item.source}.${item.path}` : item.source;
          console.warn(`[survivalWave] content issue ${where}: ${item.message}`);
        }
      }
      this._emit('survival:contentIssues', { issues });
    } catch { /* reporting must never throw */ }
  },

  _emit(event, payload) {
    if (this.bus && typeof this.bus.emit === 'function') this.bus.emit(event, payload);
  },

  _elapsedSeconds() {
    const start = this._waveStartedSimTime;
    const now = this.state && Number.isFinite(this.state.simTime) ? this.state.simTime : 0;
    if (Number.isFinite(start)) {
      const fromSim = now - start;
      if (fromSim > 0) return fromSim;
    }
    // Focused harnesses that do not tick core still advance `_cursor` during active combat.
    return this._cursor > 0 ? this._cursor / 60 : 0;
  },

  _durationSeconds() {
    const ticks = Number.isInteger(this._durationTicks) && this._durationTicks > 0
      ? this._durationTicks
      : SWARM_WAVE_DURATION_TICKS;
    return ticks / 60;
  },

  _elapsedTicks() {
    // Circuit duration is an exact count of active 60 Hz updates. Subtracting accumulated
    // simTime seconds can leave tick 3,600 just below sixty seconds and delay the clear.
    // Use the same count for completion and the HUD; ordinary Swarm keeps its clock contract.
    const circuitKind = this._swarm?.circuit?.kind;
    if (circuitKind === 'survive' || circuitKind === 'defend') return Math.max(0, this._cursor);
    return Math.max(0, Math.floor(this._elapsedSeconds() * 60 + 1e-9));
  },

  _publishWaveProgress(options) {
    const force = options?.force;
    if (!this._swarm) return;
    // SWARM-08 B5 — the journey descriptor rides every progress receipt so a HUD can name the
    // stage and local round while paused on the armory (the plan itself is not replayed).
    const spec = this._swarm.circuit && typeof this._swarm.circuit === 'object' ? this._swarm.circuit : null;
    if (spec && (spec.kind === 'collect' || spec.kind === 'hold' || spec.kind === 'reach'
      || spec.kind === 'nodes' || spec.kind === 'commander')) {
      const found = spec.kind === 'collect' ? (this._coresFound || 0)
        : spec.kind === 'nodes' ? (spec.nodesDown || 0)
          : spec.kind === 'commander' ? (spec.commanderDown ? 1 : 0)
            : (spec.fill || 0);
      const total = spec.kind === 'collect' ? spec.coreCount
        : spec.kind === 'nodes' ? spec.nodeCount
          : (spec.need || 1);
      const stamp = `${spec.kind}:${found}`;
      if (!force && stamp === this._lastProgressSecond) return;
      this._lastProgressSecond = stamp;
      this._emit('run:waveProgress', {
        wave: this._wave,
        completionKind: spec.kind,
        found,
        total,
        remainingTicks: spec.kind === 'hold' || spec.kind === 'reach' ? Math.max(0, (spec.need || 0) - found) : null,
        durationTicks: spec.kind === 'hold' || spec.kind === 'reach' ? spec.need : null,
        killWord: spec.kind === 'commander' ? spec.commanderName : null,
        circuit: waveCircuitDescriptor(spec),
      });
      return;
    }
    if (this._plan?.swarm?.killTarget > 0) {
      const light = this._light;
      const total = this._plannedBodies + (light ? light.total : 0);
      const remaining = Math.max(0, total - this._resolved - (light ? light.dead : 0));
      if (!force && remaining === this._lastProgressSecond) return;
      this._lastProgressSecond = remaining;
      this._emit('run:waveProgress', {
        wave: this._wave,
        remaining,
        total,
        completionKind: 'cohort',
        objectiveKind: this._plan?.objective?.kind || 'resolve_hostiles',
        objectivePopulation: this._plan?.objective?.population || 'ships',
        supplementalPopulation: this._plan?.objective?.supplementalPopulation || 'brood',
        circuit: waveCircuitDescriptor(spec),
      });
      return;
    }
    const durationTicks = Number.isInteger(this._durationTicks) && this._durationTicks > 0
      ? this._durationTicks
      : SWARM_WAVE_DURATION_TICKS;
    const remainingTicks = Math.max(0, durationTicks - this._elapsedTicks());
    const displaySecond = Math.ceil(remainingTicks / 60);
    if (!force && displaySecond === this._lastProgressSecond) return;
    this._lastProgressSecond = displaySecond;
    this._emit('run:waveProgress', {
      wave: this._wave,
      remainingTicks,
      durationTicks,
      completionKind: 'duration',
      circuit: waveCircuitDescriptor(spec),
    });
  },
};
