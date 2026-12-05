import { createEnemyMindPort } from '../ai/enemyMind/port.js';
import { enemyMindAllowsFire, SPECIALIST_DOCTRINES } from '../ai/enemyMind/adapter.js';
import { shapeNemesisManeuverRequest, nemesisFireAllowed } from '../ai/nemesisTactics.js';
import {
  guardCapitalBossActionPort,
  shapeCapitalBossManeuverRequest,
  applyCapitalBossFireGate,
  capitalScoreControls,
  capitalBossOrder,
} from '../ai/capitalBossOrders.js';
import { AIInspectionEndpoint } from '../ai/inspection.js';
import { captureTacticalRuntime, restoreTacticalRuntime } from '../ai/tacticalRuntimeSave.js';
import { createSG03ActionPort } from '../ai/sg03ActionPort.js';
import { TacticalAIStack } from '../ai/stack.js';
import { activeFoundryHall } from './foundryHallRuntime.js';
import { activeSwarmSpaceLevel } from './swarmSpaceLevelRuntime.js';
import { spaceLevelRoute } from '../data/swarmSpaceLevels.js';
import { foundryHallRoute } from '../data/foundryHall.js';
import { foundryCapitalSeat, foundryGateHold, foundryPressApproachPoint } from './foundryGate.js';
import { shapeLevelTransitRequest } from '../ai/levelTransit.js';
import { kilnbackDecision } from '../ai/kilnback.js';
import { palletJackDecision } from '../ai/palletJack.js';
import {
  ManeuverKind,
  NORMALIZED_THRUSTER_REQUEST_FLAG,
  hashUnit,
  wrapAngle,
} from '../ai/contracts.js';
import {
  SQUAD_RECIPE_INTERCEPTOR_SCISSORS,
  SQUAD_RECIPE_PINCER_SWEEP,
  SQUAD_RECIPE_STANDOFF_GUNLINE,
  SQUAD_SOCKET,
  getSquadRecipe,
} from '../data/squadChoreography.js';
import { applyAIFiringIntent, clearAIFiringIntent } from './aiFireIntent.js';
import {
  maintainFirstSessionAttackerOwnership,
  refreshFirstSessionAttackerOwnership,
  resetFirstSessionAttackerOwnership,
  authorizeAIEngagement,
  isDoctrineFirePhase,
  isHostileForAI,
} from '../ai/engagementAuthority.js';
import { hullIdFromEntity } from '../data/flightFeelEnvelopes.js';
import { SHIPS } from '../data/ships.js';
import { recipeIdFromEntity } from '../ai/squadFrame.js';
import {
  cohortRecipeFromEntity,
  createFodderCohortDirector,
} from '../ai/fodderCohort.js';
import { ensureActivityClassified, entityNeedsAiThink } from '../world/activityRuntime.js';
import { getSimStepProfiler, nowNs } from '../core/simStepProfiler.js';
import { simCoreFlag } from '../core/simCoreFlags.js';
import { indexedShipLikeScan, indexedShipLikeOrEntitiesScan, entityIndexVersion } from '../world/livingWorldViews.js';
import { applySpecialistCounterplay } from '../ai/specialistCounterplay.js';
import { specialistPlanForEntity, BODY_LAUNCH, bodyLaunchStep, bodyLauncherWeaponId,
  isBodyLauncherEnemy } from '../ai/specialistPlans.js';
import { applyMineLayerVerb } from '../ai/mineLayerVerb.js';
import { applyNpcBombMirror } from '../ai/npcBombMirror.js';
import {
  noteShoveTumble,
  shovePanicBreakActivity,
  shovePanicLive,
} from '../ai/shovePanic.js';
import { noteVentPress, stepVentPressRestores } from '../ai/ventPress.js';
import { isSwarmSpecialistRun, swarmSpecialistKind } from '../data/swarmSpecialists.js';
import {
  ENEMY_DOCTRINE_OVERRIDES,
  MISSION_TAG_BOSS_DOCTRINE,
} from '../data/combatDefs.js';
import { ENEMY_TYPES, isEliteCombatant } from '../data/enemies.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { CombatDoctrineId, normalizeCombatDoctrineId } from '../ai/combatDoctrine.js';
import { applyNpcFieldDeploy } from '../ai/npcFieldDeploy.js';
import { stepEgressExits } from '../ai/egressExit.js';
import { getCombatKernel } from '../combat/kernel.js';
import { setThrusterHealth, isDynamicPhysicsBodyEntity, queuePhysicsImpulse } from '../core/physicsAuthority.js';
import { recordImpulseProvenance } from '../combat/impulseKernel.js';
import { isTumbling } from '../combat/tumbleStatus.js';
import { INCOMING_MASS_CUE_KIND, INCOMING_MASS_CUE_TICKS } from '../render/incomingMassCue.js';
import { MOVING_BODY_MIN_SPEED, planarBodyRadius, rankIncomingBodyThreat } from '../ai/reflexes.js';
import { driveCounterplay, isCounterplayOwned, rebindCounterplayCast } from '../ai/counterplay/live.js';
import { PackBrain } from '../ai/pack/packBrain.js';
import { bindPlayerAwareness, updatePlayerAwareness } from '../ai/playerAwareness.js';
import { updateAdventureSenses, bindAdventureSensesHostility, adventureSenseSteeringOverride } from '../ai/adventureSenses.js';
bindAdventureSensesHostility(isHostileForAI);
import { placeCounterplayAdventure, clearCounterplayAdventure } from '../ai/counterplay/adventure.js';

// Set when this module body runs. The doctrine arena must stay false.
globalThis.__SF_TACTICAL_AI_EVALUATED__ = true;

const OWNERSHIP_REFRESH_TICKS = 3;
const INCOMING_MASS_MIN_SPEED_SQ = MOVING_BODY_MIN_SPEED * MOVING_BODY_MIN_SPEED;

/** Runs even while the NPC think stack is quiet: a thrown body can still reach the player. */
export function emitIncomingMassCue(state, bus) {
  const player = state.entities?.get(state.playerId);
  if (state.mode !== 'flight' || !player?.pos || player.alive === false || !bus?.emit) return;
  // F1(a) — the per-tick candidate walk rides the entity index's physics-owned body lane
  // instead of the whole universe: physicsBodies holds exactly the entities whose pose the
  // physics owns (shouldSyncPhysicsBodyEntity), and the per-body predicate below keeps the
  // speed/type/dynamic law identical on both paths. The one class a body lane cannot carry
  // is the schema's own opt-out (physicsBody === false / unauthored fx) — scripted
  // presentation movers whose pose the physics never owned, so they were never a thrown
  // body the warning owed the pilot. Unready index falls back to the same universe walk.
  const index = state.entityIndex;
  const rows = index && index.__spacefaceEntityIndexV1 === true && index.ready === true
    && Array.isArray(index.physicsBodies) ? index.physicsBodies : null;
  const playerR = planarBodyRadius(player, 16);
  let threat = null;
  for (const body of rows || state.entities.values()) {
    if (body === player || !body || !body.alive || body.collides === false || !body.pos || !body.vel
      || !(body.vel.x * body.vel.x + body.vel.z * body.vel.z >= INCOMING_MASS_MIN_SPEED_SQ)) continue;
    const type = body.type;
    if (type === 'projectile' || type === 'pickup' || type === 'fieldEmitter') continue;
    const ship = type === 'ship' || type === 'drone';
    const tumbling = ship && isTumbling(state, body);
    if (!tumbling && !isDynamicPhysicsBodyEntity(body)) continue;
    if (ship && !tumbling && state.combat?.entities?.[String(body.id)]?.capabilities?.drive !== false) continue;
    threat = rankIncomingBodyThreat(player, body, playerR, threat);
  }
  // No targetId: ActionVfx anchors the cue on the resolved id — the thrown body, not the
  // pilot it threatens (the HUD tell treats a targetless telegraph as aimed at the player).
  if (threat) bus.emit('ai:telegraph', { entityId: threat.bodyId,
    kind: INCOMING_MASS_CUE_KIND, phase: 'incoming_mass', durationTicks: INCOMING_MASS_CUE_TICKS,
    tick: state.tick });
}

/** Same execution seam on decision and cached-decision ticks; no direct physics writes. */
export function stepHostileBodyLaunches(state, bus, runtime, doctrineRuntime) {
  const player = state.entities?.get(state.playerId);
  if (state.mode !== 'flight' || !player || player.alive === false || !bus?.emit) {
    runtime.clear();
    return;
  }
  for (const [id, rt] of runtime) {
    const enemy = state.entities.get(id);
    if (enemy !== rt.actor || !isBodyLauncherEnemy(enemy) || !isHostileForAI(state, enemy, player)) runtime.delete(id);
  }
  // F1(a) — a body launcher is a ship (isBodyLauncherEnemy is ship-only), so the enemy walk
  // rides the shipLike lane the index already maintains; the fallback keeps the map walk and
  // the same predicate, so both paths admit exactly the same hulls.
  for (const enemy of indexedShipLikeOrEntitiesScan(state)) {
    if (!enemy || enemy.alive === false || enemy.id === player.id || !isBodyLauncherEnemy(enemy)
      || !isHostileForAI(state, enemy, player) || isCounterplayOwned(enemy, state)) continue;
    let rt = runtime.get(enemy.id);
    if (!rt) {
      rt = { phase: 'idle', nextEligibleTick: 0, actor: enemy };
      runtime.set(enemy.id, rt);
    }
    // Start a windup inside the doctrine's committed window, rather than spending the
    // entire cooldown on a charge begun during ingress that could never legally fire.
    const live = doctrineRuntime?.byEntity?.get(enemy.id);
    const doctrineId = enemy.data.ai.combatDoctrineId;
    if (rt.phase !== 'windup' && (!live || live.doctrineId !== doctrineId
      || live.targetId !== player.id || !isDoctrineFirePhase(doctrineId, live.phase))) continue;
    const tick = state.tick;
    const result = bodyLaunchStep(rt, { state, enemy, player, tick });
    // No targetId here either — the weapon_charge tributaries draw on the charging hull.
    if (result?.telegraph) bus.emit('ai:telegraph', { entityId: enemy.id,
      kind: 'weapon_charge', phase: 'body_launch', durationTicks: BODY_LAUNCH.WINDUP_TICKS, tick });
    if (!result?.launch) continue;
    // combatDoctrine owns phase in its byEntity runtime, not entity.data.ai.
    if (!live || live.doctrineId !== doctrineId || live.targetId !== player.id
      || !isDoctrineFirePhase(doctrineId, live.phase)
      || capitalBossOrder(state, enemy.id)?.suppressStockFire || !nemesisFireAllowed(enemy, state)) continue;
    const authority = authorizeAIEngagement({ state, self: enemy, target: player, tick,
      objectiveReason: `combat_doctrine:${doctrineId}:${live.phase}` });
    if (!authority.ok) continue;
    const body = state.entities.get(result.launch.bodyId);
    const impulse = result.launch.impulse;
    if (queuePhysicsImpulse(body, impulse)) recordImpulseProvenance(body, {
      actorId: enemy.id, weaponId: bodyLauncherWeaponId(enemy), tag: 'npc_body_launch',
      appliedTick: tick, magnitude: Math.hypot(impulse.x, impulse.z),
    });
  }
}
function counterplayFreeRoster(base, stateProvider) {
  if (!base) return base;
  const filter = (rows) => {
    const state = stateProvider();
    if (!rows?.some((squad) => squad.members?.some((member) => isCounterplayOwned(state?.entities?.get(member.id), state)))) return rows;
    return rows.map((squad) => ({ ...squad,
      members: (squad.members || []).filter((member) => !isCounterplayOwned(state?.entities?.get(member.id), state)),
    })).filter((squad) => squad.members.length);
  };
  return { ...base, listSquads: (tick) => filter(base.listSquads(tick)),
    ...(base.liveListSquads ? { liveListSquads: (tick) => filter(base.liveListSquads(tick)) } : {}) };
}
const HEAVY_MASS_THRESHOLD = 150;
// Stock doctrine id stamped by the enemy def (makeEnemySpawnSpec) for each roster id. The
// identity stamp only upgrades a hull still carrying its stock id, so an encounter script,
// ACE loadout, or any other author who assigns a doctrine always outranks the identity table.
const ENEMY_BASE_DOCTRINE_BY_ID = new Map(ENEMY_TYPES.map((row) => [row.id, normalizeCombatDoctrineId(row.combatDoctrineId)]));
const HEAVY_TURN_MANEUVERS = new Set([
  ManeuverKind.INTERCEPT,
  ManeuverKind.ORBIT,
  ManeuverKind.APPROACH_SOCKET,
  ManeuverKind.CUT_TETHER,
]);
const DEFAULT_HEAVY_MOTION = Object.freeze({
  minTurnSpeed: 18,
  turnStartAngle: 0.68,
  turnCarryForward: 0.12,
});
const SHIP_BY_ID = new Map(SHIPS.map((ship) => [ship.id, ship]));

/**
 * Production Enemy Mind configuration (packet 05 overlay). Applied at both production construction
 * sites (browser registry selectAISystem and the Node production-fidelity factory table) so every
 * client runs the same pilot mind. The doctrine→profile mapping is the packet's example: motives
 * are authored independently of combat strength, unmapped doctrines fall back to 'crew', and the
 * specialist doctrines (tether/anchor/capital/screen/mine/shield-breaker) are reserved by the
 * adapter regardless of this table. Passing `{ enabled: false }` at a construction site is the
 * exact no-new-RNG-draw rollback switch.
 */
export const PRODUCTION_ENEMY_MIND_CONFIG = Object.freeze({
  enabled: true,
  profile: 'crew',
  profilesByDoctrine: Object.freeze({
    interceptor_flyby: 'raider',
    brawler_commit: 'rookie',
    ranged_disengager: 'veteran',
    swarm_pack: 'raider',
    pack_pursuit: 'crew',
  }),
  tuning: Object.freeze({ maxThinksPerUpdate: 8, telegraph: 0.45 }),
});

/**
 * Keep a moving heavy's momentum while it slews onto a new line. The maneuver planner already
 * derives hull-relative yaw/acceleration envelopes; this small policy prevents the planner's
 * turn-before-burn gate from making a heavy hull stop dead and rotate like a turret. It only
 * shapes a normalized request, never an entity transform or physics state.
 */
export function shapeHeavyManeuverRequest(request, state) {
  if (!request || !HEAVY_TURN_MANEUVERS.has(request.kind) || request.brake) return request;
  const entity = entityForManeuver(state, request.entityId);
  const motion = heavyMotionForEntity(entity);
  if (!motion || !request.forceLocal) return request;
  const speed = Math.hypot(
    finite(entity && entity.vel && entity.vel.x),
    finite(entity && entity.vel && entity.vel.z),
  );
  if (speed < motion.minTurnSpeed) return request;
  const heading = finite(request.targetHeading, finite(entity && entity.rot));
  const turnError = Math.abs(wrapAngle(heading - finite(entity && entity.rot)));
  if (turnError < motion.turnStartAngle) return request;
  if (finite(request.forceLocal.forward) >= motion.turnCarryForward) return request;

  const nextForward = motion.turnCarryForward;
  if (!Object.isFrozen(request) && !Object.isFrozen(request.forceLocal)) {
    request.forceLocal.forward = nextForward;
    return request;
  }

  const nextForce = { ...request.forceLocal, forward: nextForward };
  if (Object.isFrozen(request.forceLocal) || Object.isFrozen(request)) Object.freeze(nextForce);
  const next = { ...request, forceLocal: nextForce };
  if (request[NORMALIZED_THRUSTER_REQUEST_FLAG] === true) {
    Object.defineProperty(next, NORMALIZED_THRUSTER_REQUEST_FLAG, { value: true });
  }
  if (Object.isFrozen(request)) Object.freeze(next);
  return next;
}

/**
 * LEAN-SIM A2 (SF_SIM_LEAN): the post-steer shaper the maneuver port runs on the steering motor's
 * live controls between plans (aiPorts setSteeringShaper). The other shapers judge world state
 * the port wrapper re-reads every tick, so when they act the request no longer matches its plan
 * and the motor already stands down; the heavy turn-carry rule judges the controls themselves,
 * so it must see the live turn or a heavy would stop dead and rotate like a turret mid-slot.
 * A capital boss whose score owns its attacks is never steered by the motor (returns null).
 * `steered` is the motor's mutable view; flag off it is never called.
 */
export function shapeSteeredManeuver(steered, state) {
  if (!steered) return steered;
  if (state && state.capitalBossEncounters && capitalScoreControls(state, steered.entityId)) return null;
  if (!HEAVY_TURN_MANEUVERS.has(steered.kind) || steered.brake) return steered;
  return shapeHeavyManeuverRequest(steered, state);
}

/**
 * W2: Adventure senses steer the ship. A suspicious hostile turns onto the disturbance bearing
 * and closes at 0.45x forward with cold guns; a returning one slews back to its post at 0.75x.
 * Same contract as shapeHeavyManeuverRequest: shapes a normalized request clone, never mutates
 * a frozen request, never touches entity transforms. Engaged/unaware ships pass through.
 */
export function shapeAdventureSenseManeuverRequest(request, state) {
  if (!request || request.brake) return request;
  const entity = entityForManeuver(state, request.entityId);
  if (!entity || !entity.pos) return request;
  const player = state && state.entities && typeof state.entities.get === 'function'
    ? state.entities.get(state.playerId) : null;
  if (!player) return request;
  const override = adventureSenseSteeringOverride(state, entity, player);
  if (!override) return request;
  const desiredHeading = Math.atan2(override.goalZ - entity.pos.z, override.goalX - entity.pos.x);
  const forward = Math.max(0, Math.min(1, Number.isFinite(override.speedScale) ? override.speedScale : 1));
  const baseForce = request.forceLocal && typeof request.forceLocal === 'object' ? request.forceLocal : {};
  const nextForce = { ...baseForce, forward };
  if (Object.isFrozen(request.forceLocal) || Object.isFrozen(request)) Object.freeze(nextForce);
  const next = { ...request, targetHeading: desiredHeading, forceLocal: nextForce };
  if (request[NORMALIZED_THRUSTER_REQUEST_FLAG] === true) {
    Object.defineProperty(next, NORMALIZED_THRUSTER_REQUEST_FLAG, { value: true });
  }
  if (Object.isFrozen(request)) Object.freeze(next);
  return next;
}

function entityForManeuver(state, entityId) {
  const entities = state && state.entities;
  return entities && typeof entities.get === 'function' ? entities.get(entityId) : null;
}

function shapeIntroDartApproach(behavior, state, entityId) {
  const intent = behavior?.maneuver;
  const run = state?.run;
  if (intent?.contactRun === true && intent.kind === ManeuverKind.INTERCEPT
    && intent.targetId != null && intent.targetId === state?.playerId && !intent.flightPoint
    && run?.kind === 'survival' && run.ruleset === SWARM_RULESET && run.wave === 3 && run.phase === 'active') {
    const dart = entityForManeuver(state, entityId);
    const untilTick = dart?.data?.dartLessonUntilTick;
    if (dart?.alive !== false && dart?.data?.lootTableId === 'detonator_dart'
      && Number.isInteger(untilTick) && state.tick < untilTick) {
      const pilot = entityForManeuver(state, intent.targetId);
      if (pilot?.alive !== false && Number.isFinite(pilot?.pos?.x) && Number.isFinite(pilot.pos.z)) {
        return { ...behavior, dartLessonPoint: { x: pilot.pos.x, z: pilot.pos.z } };
      }
    }
  }
  // Returning a changed action also retires the approach on an off-slot steering tick.
  return behavior?.dartLessonPoint ? { ...behavior, dartLessonPoint: null } : behavior;
}

function heavyMotionForEntity(entity) {
  if (!entity || typeof entity !== 'object') return null;
  const hull = SHIP_BY_ID.get(hullIdFromEntity(entity));
  const authored = hull && hull.heavyMotion;
  const derived = entity.data && entity.data.derived;
  const mass = finite(
    entity.physicsBody && entity.physicsBody.mass,
    finite(entity.mass, finite(derived && (derived.operationalMass ?? derived.mass), hull && hull.mass)),
  );
  if (mass < HEAVY_MASS_THRESHOLD) return null;
  return authored || DEFAULT_HEAVY_MOTION;
}

function finite(value, fallback = 0) {
  return Number.isFinite(value) ? value : fallback;
}

/**
 * SG-06 simulation-system factory.
 *
 * Default SG-06 tactical AI system. Ports are lazy-bound on first update so registry init order can
 * install helpers.aiManeuver/helpers.aiSensors after this system's init. SG-03 is adapted directly
 * and remains the sole action executor. Missing ports throw before gameplay updates; no intent.fire
 * or velocity fallback exists.
 */
/** Bench A/B: production default ON. Skip tacticalAI.update when no non-player needs AI think. */
let TACTICAL_AI_QUIET_LATCH = true;
export function setTacticalAiQuietLatchForBench(enabled) {
  TACTICAL_AI_QUIET_LATCH = enabled !== false;
}
export function getTacticalAiQuietLatchForBench() {
  return TACTICAL_AI_QUIET_LATCH !== false;
}

/** Bench A/B: production default ON. Ordinary Swarm ships fly the shared pack brain. */
let PACK_BRAIN_ENABLED = true;
export function setPackBrainEnabledForBench(enabled) {
  PACK_BRAIN_ENABLED = enabled !== false;
}

function anyNonPlayerNeedsAiThink(state, shipLikeList) {
  const list = shipLikeList || indexedShipLikeScan(state);
  if (!list || !list.length) return false;
  const pid = state && state.playerId;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false || entity.id === pid) continue;
    if (entityNeedsAiThink(entity, state)) return true;
  }
  return false;
}

function publishTacticalAiQuiet(state, latched) {
  const rt = state.tacticalAiRuntime || (state.tacticalAiRuntime = {});
  rt.quietLatched = !!latched;
}

// CW-AI item 9 — the doctrine already computes one `pressure_break` outcome when a hurt or
// heat-soaked hull decides to disengage. Announce that decision through the existing ai:flee
// surface (VFX vent, bark, presentation withdraw); one event per break, never one per tick.
function announcePressureBreak(ctxRef, entity, doctrine, announced, tick) {
  if (!entity || !doctrine || doctrine.outcome !== 'pressure_break') return false;
  const key = `${doctrine.doctrineId}:${doctrine.cycle}:${doctrine.phaseStartedTick}`;
  if (announced.get(entity) === key) return false;
  announced.set(entity, key);
  const bus = ctxRef && ctxRef.bus;
  if (!bus || typeof bus.emit !== 'function') return false;
  bus.emit('ai:flee', {
    entityId: entity.id,
    reason: 'pressure_break',
    doctrineId: doctrine.doctrineId,
    phase: doctrine.phase,
    targetId: doctrine.targetId == null ? null : doctrine.targetId,
    tick,
  });
  return true;
}

export function createTacticalAISystem({
  seed = null,
  config = {},
  authoredEncounter = null,
  sensors = null,
  roster = null,
  maneuver = null,
  encounter = null,
  actionPortFactory = createSG03ActionPort,
} = {}) {
  const runtime = config.runtime && typeof config.runtime === 'object' ? config.runtime : {};
  // The production stack replays its last physical maneuver on skipped decision ticks, while its
  // per-member perception batches already spread work over three ticks. Running the full squad /
  // doctrine / selector stack at 30 Hz therefore preserves 60 Hz thruster authority and halves the
  // heaviest fixed-step decision cost. Injected-port fixtures retain their historical every-tick
  // cadence unless they explicitly opt into another interval.
  const productionPortDefaults = sensors == null && roster == null && maneuver == null;
  const leanSchedule = simCoreFlag('simLean');
  const defaultRuntime = ('memberBatchSize' in runtime || 'memberBatchTargetTicks' in runtime || 'memberBatchSpreadTicks' in runtime)
    ? {}
    : { memberBatchSize: 3, memberBatchSpreadTicks: 3 };
  const runtimeConfig = {
    ...config,
    runtime: {
      ...defaultRuntime,
      // ENGINE job 6: 20 Hz decisions on a fixed tick cadence (never load-dependent); the last
      // maneuver is replayed on every other tick so thrust stays continuous. LEAN-SIM
      // (SF_SIM_LEAN, default off): 10 Hz decisions per hull, steering still every step.
      decisionIntervalTicks: productionPortDefaults ? (leanSchedule ? 6 : 3) : 1,
      ...runtime,
    },
    trace: config.trace === undefined ? defaultTraceConfig() : config.trace,
    freezeResults: config.freezeResults === undefined ? false : config.freezeResults,
    // FOUNDRY-HALL-1: production hulls route through a closed level's partition gaps.
    ...(productionPortDefaults ? { maneuver: { ...(config.maneuver || {}), levelRoute, levelBox } } : {}),
  };
  // The live run's closed level, if it has one: a pursuer whose straight line to its goal runs
  // into a partition steers for the gap that makes the shortest path (pure geometry, no RNG).
  function levelRoute(fromX, fromZ, toX, toZ, out, actor, searching) {
    const live = ctxRef && ctxRef.state;
    if (!live) return false;
    // The Round 1 Foundry owes one gatehouse river through the start-press throat after its
    // three-Wasp opening beat. Only materialized actors with an attached approach are routed.
    if (actor && (live.run?.wave === 4 || live.run?.wave === 1)
      && foundryPressApproachPoint(live, actor, out)) return true;
    if (searching) return false;
    const space = activeSwarmSpaceLevel(live);
    if (space) return spaceLevelRoute(space, fromX, fromZ, toX, toZ, out);
    const hall = activeFoundryHall(live);
    return hall ? foundryHallRoute(hall, fromX, fromZ, toX, toZ, out) : false;
  }
  // A closed level's fixed piece by id: its axis-aligned footprint (shared scratch, read at once).
  const levelBoxScratch = { x: 0, z: 0, hx: 0, hz: 0 };
  function levelBox(id) {
    const live = ctxRef && ctxRef.state;
    const entity = live && live.entities && id != null ? live.entities.get(id) : null;
    // A zero-g level's authored hull writes the same axis-aligned footprint contract under
    // `levelSolidBox`; the steering path does not care which room produced it.
    const box = entity && entity.data && (entity.data.foundryHallBox || entity.data.levelSolidBox);
    if (!box || !entity.pos) return null;
    levelBoxScratch.x = entity.pos.x;
    levelBoxScratch.z = entity.pos.z;
    levelBoxScratch.hx = box.hx;
    levelBoxScratch.hz = box.hz;
    return levelBoxScratch;
  }
  // Round one's gatehouse hold in a closed level (src/systems/foundryGate.js).
  function levelHold(entity, out) {
    const live = ctxRef && ctxRef.state;
    return live ? foundryGateHold(live, entity, out, ctxRef.bus) : false;
  }
  let stack = null;
  // The run this system last served: that run's state.meta object. resetRunState (newGameBoot.js)
  // gives every replacement run a fresh meta, so identity — not tick order, and not whether the
  // game:new / game:started resets have arrived yet — says whether a tick belongs to the run whose
  // runtime and memory this system holds. A reset keeps it; only serving a run (or restoring one)
  // moves it.
  let servedRunMeta = null;
  let inspection = null;
  let ctxRef = null;
  let lastDecisionTick = -Infinity;
  let lastOwnershipRefreshTick = -Infinity;
  let lastManeuverRequests = [];
  const lastDecisionEntityRefs = new Map();
  // Presentation-only: a sent lane cue needs one cancellation if its doctrine disappears
  // without a phaseChanged receipt (notably when the target leaves sensor coverage).
  let committedLaneCues = new WeakMap();
  // CW-AI item 9 — a pressure break is one decision, announced once. Keyed by entity (WeakMap)
  // with the doctrine cycle/phase so a cached decision cannot re-emit on a skipped think tick.
  const pressureBreakAnnounced = new WeakMap();
  // Committed-corridor telegraphs suppressed by a live fire hold. entity -> the frozen
  // doctrine.telegraph object whose emit is still owed; identity expires with the phase.
  let heldLaneTelegraphs = new WeakMap();
  const bodyLaunchRt = new Map();
  // Vent press call cooldown (src/ai/ventPress.js): transient, reset with the runtime, never saved.
  const ventPressRt = { lastCallAt: -Infinity };
  const lifecycleUnsubscribes = [];
  const decisionIntervalTicks = runtimeDecisionInterval(runtimeConfig);
  let quietLatch = null;
  let counterplayBindingVersion = -1;
  // Reused filtered-lane buffer for update()'s counterplay strip — never exposed while
  // hasCounterplay is false (shipLikeList stays the live index lane, same as before).
  const shipLikeScratch = [];
  // The pack brain (src/ai/pack/packBrain.js): one shared pass for every ordinary Swarm ship.
  // Production only — injected-port fixtures keep their historical stack-only behavior.
  let pack = null;
  const packCtx = { bus: null, maneuverPort: null, levelRoute, levelHold };

  function ensureStack(state) {
    if (stack) return stack;
    if (!ctxRef) throw new Error('tacticalAI used before init');
    const helpers = ctxRef.helpers || (ctxRef.helpers = {});
    const baseManeuver = maneuver || helpers.aiManeuver;
    const ports = {
      sensors: sensors || helpers.aiSensors,
      roster: counterplayFreeRoster(roster || helpers.aiRoster, () => ctxRef.state),
      maneuver: heavyAwareManeuverPort(baseManeuver, () => ctxRef && ctxRef.state),
      encounter: encounter || helpers.aiEncounter || null,
      actions: guardCapitalBossActionPort(actionPortFactory(ctxRef), () => ctxRef.state),
    };
    // Injected-port fixtures keep their legacy behavior unless explicitly enabled. Production
    // opts in; config.enemyMind.enabled=false is an exact no-RNG-draw rollback switch.
    // LEAN-SIM: the stack's far rule (hulls beyond 1200 WU of the pilot decide at 5 Hz) reads
    // the pilot's position through this port. Flag off it is not installed and the rule stays
    // exactly as shipped.
    if (leanSchedule) ports.farOrigin = () => {
      const live = ctxRef && ctxRef.state;
      const player = live && live.entities && live.playerId != null ? live.entities.get(live.playerId) : null;
      return player && player.alive !== false ? player.pos : null;
    };
    const mindConfig = { enabled: productionPortDefaults, ...(config.enemyMind || {}) };
    if (mindConfig.enabled) ports.enemyMind = createEnemyMindPort({
      stateProvider: () => ctxRef && ctxRef.state,
      emit: (event, payload) => ctxRef && ctxRef.bus && ctxRef.bus.emit(event, payload),
      config: mindConfig,
    });
    stack = new TacticalAIStack({
      seed: seed == null ? (state && state.meta && state.meta.seed) || 1 : seed,
      ports,
      config: runtimeConfig,
      shapeBehavior: (behavior, entityId) => shapeIntroDartApproach(
        palletJackDecision(behavior, state, entityId), state, entityId,
      ),
    });
    bindHullResolver(stack);
    inspection = new AIInspectionEndpoint(stack);
    return stack;
  }

  const capitalLegPoint = { x: 0, z: 0, speed: Infinity };
  function heavyAwareManeuverPort(basePort, stateProvider) {
    if (!basePort || typeof basePort.request !== 'function') return basePort;
    // LEAN-SIM A2: the steering motor's live controls pass the same heavy rule (flag off: unused).
    if (typeof basePort.setSteeringShaper === 'function') basePort.setSteeringShaper(shapeSteeredManeuver);
    return {
      request(request) {
        const state = typeof stateProvider === 'function' ? stateProvider() : null;
        // Nemesis counter maneuver: a pure, denial-free shaping stage over the tagged active
        // rival wing only. It runs BEFORE heavy-ship shaping, never touches other hulls, keeps
        // forces/torques in [-1, 1], and always yields to brake / tether-escape / deadlock kinds.
        const actor = entityForManeuver(state, request && request.entityId);
        const actorIsNemesis = actor && actor.data && actor.data.nemesis;
        const sensorPort = sensors || (ctxRef && ctxRef.helpers && ctxRef.helpers.aiSensors);
        const frame = actorIsNemesis && sensorPort && typeof sensorPort.frameFor === 'function'
          ? sensorPort.frameFor(request.entityId, state.tick) : null;
        const shaped = shapeCapitalBossManeuverRequest(shapeHeavyManeuverRequest(
          shapeAdventureSenseManeuverRequest(
            actorIsNemesis ? shapeNemesisManeuverRequest(request, state, frame) : request, state,
          ), state,
        ), state);
        // FOUNDRY-HALL-1: a capital boss in a closed level flies its arrival / re-seat leg.
        if (actor && actor.data && actor.data.missionTag === 'capital_boss' && state
          && foundryCapitalSeat(state, actor, capitalLegPoint)) {
          return basePort.request(shapeLevelTransitRequest(shaped, state, actor, capitalLegPoint));
        }
        return basePort.request(shaped);
      },
    };
  }

  const hullHint = { hullId: null, flightClass: null };
  function bindHullResolver(liveStack) {
    if (!liveStack || !liveStack.maneuver) return;
    if (!liveStack.fodderCohorts) {
      liveStack.fodderCohorts = createFodderCohortDirector({ seed: liveStack.seed || 1 });
    }
    const frames = liveStack.maneuver.squadFrames;
    if (frames && typeof frames.attachCohorts === 'function') {
      frames.attachCohorts(liveStack.fodderCohorts);
    }
    liveStack.maneuver.resolveHull = (entityId) => {
      const state = ctxRef && ctxRef.state;
      const entities = state && state.entities;
      const entity = entities && typeof entities.get === 'function' ? entities.get(entityId) : null;
      hullHint.hullId = hullIdFromEntity(entity);
      hullHint.flightClass = (entity && entity.flightClass)
        || (entity && entity.data && entity.data.shipClass)
        || null;
      return hullHint;
    };
  }

  function handleInspection(request = {}) {
    const liveStack = ensureStack(ctxRef && ctxRef.state);
    if (!inspection || !liveStack) return Object.freeze({ version: 1, ok: false, error: { code: 'AI_NOT_INITIALIZED' } });
    return inspection.handle(request);
  }

  function resetRuntime() {
    bodyLaunchRt.clear();
    ventPressRt.lastCallAt = -Infinity;
    committedLaneCues = new WeakMap();
    heldLaneTelegraphs = new WeakMap();
    stack = null;
    inspection = null;
    lastDecisionTick = -Infinity;
    lastOwnershipRefreshTick = -Infinity;
    lastManeuverRequests = [];
    lastDecisionEntityRefs.clear();
    quietLatch = null;
    counterplayBindingVersion = -1;
    shipLikeScratch.length = 0;
    if (pack) pack.reset();
    resetFirstSessionAttackerOwnership(ctxRef && ctxRef.state);
  }

  function restoreRuntime(payload) {
    resetRuntime();
    // The restored world is the run this system now serves, whatever its runtime payload holds.
    if (ctxRef?.state) servedRunMeta = ctxRef.state.meta || null;
    if (!payload?.tacticalAI || !ctxRef?.state) return;
    const state = ctxRef.state;
    const liveStack = ensureStack(state);
    const saved = restoreTacticalRuntime(liveStack, state, payload.tacticalAI, payload.tacticalAIEntityBindings);
    if (!saved) { resetRuntime(); return; }
    lastDecisionTick = saved.lastDecisionTick;
    lastOwnershipRefreshTick = saved.lastOwnershipRefreshTick;
    lastManeuverRequests = saved.lastManeuverRequests;
    for (const decision of liveStack.lastResult?.decisions || []) {
      const entity = state.entities.get(decision.entityId);
      if (entity) lastDecisionEntityRefs.set(entity.id, entity);
      // The DTO preserves cognition but cold presentation has no prior warning.
      // Re-owe only a still-live committed announce on the canonically rebound
      // bodies. Saved decisions are value copies: latch the doctrine owner's
      // actual telegraph object so the next decision can recognize its debt.
      const record = liveStack.combatDoctrine?.byEntity.get(decision.entityId);
      const doctrine = decision.combatDoctrine;
      const cue = record?.telegraph;
      const target = state.entities.get(record?.targetId);
      if (entity?.alive !== false && Number.isSafeInteger(entity?.occupantGeneration)
          && target?.alive !== false && Number.isSafeInteger(target?.occupantGeneration)
          && record?.entityId === entity.id && record.targetId === doctrine?.targetId
          && record.doctrineId === doctrine?.doctrineId && record.phase === doctrine?.phase
          && doctrine?.aimCommit && doctrine.attackLine
          && Number.isFinite(record.aimCommitBearing)
          && record.aimCommitBearing === doctrine.aimCommit.bearing
          && record.aimCommitUntilTick === doctrine.aimCommit.untilTick
          && record.aimCommitUntilTick > state.tick
          && Number.isInteger(cue?.startedTick) && cue.startedTick <= state.tick
          && Number.isFinite(cue.durationTicks) && state.tick < cue.startedTick + cue.durationTicks) {
        heldLaneTelegraphs.set(entity, cue);
      }
    }
    for (const [id, row] of saved.bodyLaunches) {
      const actor = state.entities.get(id);
      if (actor) bodyLaunchRt.set(id, { ...row, actor });
    }
    refreshFirstSessionAttackerOwnership(state, liveStack.lastResult?.decisions || []);
  }

  function detachLifecycleListeners() {
    for (const unsubscribe of lifecycleUnsubscribes.splice(0)) {
      try { unsubscribe(); } catch (_) { /* teardown is best effort */ }
    }
  }

  function listenLifecycle(bus, event, handler) {
    if (!bus || typeof bus.on !== 'function') return;
    const unsubscribe = bus.on(event, handler);
    if (typeof unsubscribe === 'function') lifecycleUnsubscribes.push(unsubscribe);
    else if (typeof bus.off === 'function') lifecycleUnsubscribes.push(() => bus.off(event, handler));
  }

  function invalidateEntity(entityId) {
    if (entityId == null) return;
    if (stack && typeof stack.forgetEntity === 'function') stack.forgetEntity(entityId);
    lastManeuverRequests = lastManeuverRequests.filter((request) => request && request.entityId !== entityId);
  }

  function lifecycleEntityId(payload) {
    return payload && typeof payload === 'object'
      ? (payload.id ?? payload.entityId)
      : payload;
  }

  function invalidateLifecycleEntity(payload) {
    invalidateEntity(lifecycleEntityId(payload));
  }

  function invalidateDestroyedLifecycleEntity(payload) {
    const entityId = lifecycleEntityId(payload);
    if (entityId == null) return;
    const state = ctxRef && ctxRef.state;
    const live = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(entityId)
      : null;
    if (live && live.alive !== false) return;
    invalidateEntity(entityId);
  }

  /**
   * Shove panic (src/ai/shovePanic.js): a hull the PILOT tossed loses its helm to the tumble
   * and then keeps flying its authored attack_run like nothing happened — the shove bought no
   * tempo. The combat:tumbled announcement is the one physical receipt; the stamp + break are
   * data on the victim; the fire gate and the aiEncounter mayday call read the same stamp.
   */
  function handleShoveTumble(payload) {
    const state = ctxRef && ctxRef.state;
    if (!state || !payload || payload.victimId == null) return;
    const victim = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(payload.victimId)
      : null;
    if (!victim || isCounterplayOwned(victim, state)) return;
    if (!noteShoveTumble(state, payload, { bus: ctxRef.bus, helpers: ctxRef.helpers })) return;
    const ai = victim.data && victim.data.ai;
    if (!ai) return;
    const next = shovePanicBreakActivity(victim);
    if (!next) return;
    ai.shovePanicBase = ai.activity || null;
    ai.activity = next;
  }

  /** Expired panics hand the authored activity record back exactly once (stash/handback). */
  function restoreShovePanics(state, shipLikeList) {
    stepShovePanicRestores(state, shipLikeList);
  }

  /**
   * Vent press (src/ai/ventPress.js): the pilot's forced heat vent is the one receipt; the nearest
   * engaged crews tighten their band for the window and the nearest calls it. One walk per vent.
   */
  function handleVentPress(payload) {
    const state = ctxRef && ctxRef.state;
    if (!state || !payload || payload.phase !== 'start' || payload.ownerId !== state.playerId) return;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (!player) return;
    noteVentPress(state, payload, {
      candidates: indexedShipLikeOrEntitiesScan(state),
      isHostile: (e) => isHostileForAI(state, e, player),
      skip: (e) => isCounterplayOwned(e, state),
      bus: ctxRef.bus,
      helpers: ctxRef.helpers,
      runtime: ventPressRt,
    });
  }

  function replayLastManeuvers(liveStack, tick, state) {
    const maneuverPort = liveStack && liveStack.ports && liveStack.ports.maneuver;
    if (!maneuverPort || typeof maneuverPort.request !== 'function') return;
    const entities = state && state.entities;
    const frames = liveStack && liveStack.maneuver && liveStack.maneuver.squadFrames;
    for (const request of lastManeuverRequests) {
      const id = request && request.entityId;
      if (frames && frames.has(id)) continue;
      const entity = entities && id != null && typeof entities.get === 'function'
        ? entities.get(id)
        : null;
      if (entity && entityNeedsAiThink(entity, state) === false) continue;
      if (isCounterplayOwned(entity, state)) continue;
      const sourceCurrent = entity?.data?.kilnback
        ? kilnbackDecision({ entityId: id, maneuver: request }, state).maneuver : request;
      maneuverPort.request(retickManeuverRequest(sourceCurrent, tick));
    }
  }

  return {
    name: 'tacticalAI',

    init(ctx) {
      detachLifecycleListeners();
      resetRuntime();
      ctxRef = ctx;
      const helpers = ctx.helpers || (ctx.helpers = {});
      helpers.inspectAI = (request = {}) => handleInspection({ method: 'ai.inspect', params: request });
      helpers.traceAI = (request = {}) => handleInspection({ method: 'ai.trace', params: request });
      helpers.inspectAIContract = () => handleInspection({ method: 'ai.contract' });
      if (ctx.bus && typeof ctx.bus.on === 'function') {
        listenLifecycle(ctx.bus, 'game:started', () => {
          if (ctxRef && ctxRef.state) { delete ctxRef.state.enemyMind; delete ctxRef.state.aiAwareness; }
          resetRuntime();
          if (ctxRef && ctxRef.state) servedRunMeta = ctxRef.state.meta || null;
        });
        listenLifecycle(ctx.bus, 'save:loaded', restoreRuntime);
        listenLifecycle(ctx.bus, 'game:new', () => {
          resetRuntime();
          clearCounterplayAdventure(ctxRef);
        });
        listenLifecycle(ctx.bus, 'entity:spawned', invalidateLifecycleEntity);
        listenLifecycle(ctx.bus, 'entity:destroyed', invalidateDestroyedLifecycleEntity);
        listenLifecycle(ctx.bus, 'combat:tumbled', handleShoveTumble);
        listenLifecycle(ctx.bus, 'weapons:vent', handleVentPress);
        // A cloaked player's shot or a collision on its hull reveals it (src/ai/playerAwareness.js).
        for (const off of bindPlayerAwareness(ctx.bus, () => ctxRef && ctxRef.state)) lifecycleUnsubscribes.push(off);
      }
    },

    destroy() {
      detachLifecycleListeners();
      resetRuntime();
      ctxRef = null;
    },

    serialize() {
      if (!stack || !ctxRef?.state) return null;
      return captureTacticalRuntime(stack, ctxRef.state, {
        lastDecisionTick, lastOwnershipRefreshTick, lastManeuverRequests,
        bodyLaunches: new Map([...bodyLaunchRt].map(([id, { actor, ...row }]) => [id, row])),
      });
    },

    update(_dt, state) {
      // HITCH-HUNT-2: a tick from a different run never reaches the last run's runtime or memory.
      // On a loaded host the replacement run's opening step can run before its game:new /
      // game:started resets arrive; the old stack then met tick 1 after tick 1885 ("AI tick must
      // advance monotonically") and the old Enemy Mind memory its clock ("Enemy Mind clock moved
      // backwards"), and the new run failed to start, dropping the player to the menu on Again.
      // Keyed to run identity, so a backwards tick inside the SAME run still throws.
      const runMeta = (state && state.meta) || null;
      if (servedRunMeta !== null && runMeta !== servedRunMeta) {
        resetRuntime();
        // The same memory game:started clears, but only what belongs to the old run: awareness is
        // never saved; an Enemy Mind memory whose clock is ahead of this run's belongs to the old
        // one (a restored snapshot sits at or behind the world it was saved with).
        delete state.aiAwareness;
        const mind = state.enemyMind;
        const tick = Number.isInteger(state.tick) ? state.tick : 0;
        const simTime = Number.isFinite(state.simTime) ? state.simTime : 0;
        if (mind && ((Number.isInteger(mind.lastTick) && mind.lastTick > tick)
          || (Number.isFinite(mind.lastTime) && mind.lastTime > simTime))) delete state.enemyMind;
      }
      servedRunMeta = runMeta;
      // Sub-phase attribution for the step profiler: one boolean read per tick when it is off.
      const ph = getSimStepProfiler();
      const phOn = ph.active;
      let phT = phOn ? nowNs() : 0;
      // The shared "where is the player" fix every brain reads this tick (cloak, reveals, timeout).
      updatePlayerAwareness(state);
      updateAdventureSenses(state, ctxRef && ctxRef.bus);
      emitIncomingMassCue(state, ctxRef && ctxRef.bus);
      if (productionPortDefaults) placeCounterplayAdventure(ctxRef);
      const bindingVersion = entityIndexVersion(state);
      if (bindingVersion !== counterplayBindingVersion) {
        rebindCounterplayCast(state, state.entityList);
        counterplayBindingVersion = bindingVersion;
      }
      if (phOn) { ph.record('tacticalAI.pre', nowNs() - phT); phT = nowNs(); }
      ensureActivityClassified(state);
      if (phOn) { ph.record('tacticalAI.classify', nowNs() - phT); phT = nowNs(); }
      // Quiet latch: no non-player needs AI think → skip cohort stamp, squad/fodder steps, stack
      // update, and maneuver replay. Probe think interest every tick (nextEventAtT / pins can flip
      // without membership). Injected-port fixtures keep every-tick cadence; production quiet
      // Ceres is the latch target. Different angle from held preStep-all-sleeping.
      // One classified scan per tick: every helper below walks the same shipLike view, so the list
      // is fetched once here and threaded through instead of re-scanning (and re-classifying each
      // entity) four to six times per fixed step.
      const allShipLike = indexedShipLikeScan(state);
      // One classified pass replaces `.some` + `.filter`: counterplay ownership is stamped
      // entirely on entity.data (counterplayDoctrineId on the actor, counterplayControllerId
      // on cast mates), so an unstamped entity can never be owned and the map-lookup predicate
      // only runs on stamped candidates. The first owned hull flips the pass into fill mode —
      // a no-counterplay tick (the common case) does zero pushes, allocates nothing, and keeps
      // the live index lane exactly as before; a counterplay tick fills the scratch with the
      // same order `.filter` produced.
      let hasCounterplay = false;
      let shipLikeList = allShipLike;
      for (let i = 0; i < allShipLike.length; i++) {
        const entity = allShipLike[i];
        const data = entity && entity.data;
        if (!data || (data.counterplayControllerId == null
          && (!data.ai || data.ai.counterplayDoctrineId == null))
          || !isCounterplayOwned(entity, state)) {
          if (hasCounterplay) shipLikeScratch.push(entity);
          continue;
        }
        if (!hasCounterplay) {
          hasCounterplay = true;
          shipLikeScratch.length = 0;
          for (let j = 0; j < i; j++) shipLikeScratch.push(allShipLike[j]);
          shipLikeList = shipLikeScratch;
        }
      }
      if (hasCounterplay) driveCounterplay({ ctx: ctxRef, entities: allShipLike,
        sensorPort: sensors || ctxRef.helpers.aiSensors,
        maneuverPort: heavyAwareManeuverPort(maneuver || ctxRef.helpers.aiManeuver, () => state) });
      // Egress exit bound runs ahead of the quiet latch: a latched-quiet world still owes its
      // fleeing hulls the 960 WU exit, and the pass is cadence-gated and cheap.
      stepEgressExits(state, shipLikeList, ctxRef && ctxRef.bus);
      if (TACTICAL_AI_QUIET_LATCH !== false && productionPortDefaults) {
        if (!anyNonPlayerNeedsAiThink(state, shipLikeList)) {
          bodyLaunchRt.clear();
          quietLatch = {
            armed: true,
            armedTick: Number.isInteger(state && state.tick) ? state.tick : 0,
            membership: entityIndexVersion(state),
          };
          lastManeuverRequests.length = 0;
          lastDecisionEntityRefs.clear();
          publishTacticalAiQuiet(state, !hasCounterplay);
          return;
        }
        quietLatch = null;
        publishTacticalAiQuiet(state, false);
      } else if (state && state.tacticalAiRuntime) {
        state.tacticalAiRuntime.quietLatched = false;
      }
      if (productionPortDefaults && PACK_BRAIN_ENABLED) {
        if (!pack) pack = new PackBrain({ seed: (state && state.meta && state.meta.seed) || 1 });
        packCtx.bus = ctxRef && ctxRef.bus;
        packCtx.maneuverPort = maneuver || (ctxRef && ctxRef.helpers && ctxRef.helpers.aiManeuver) || null;
        pack.step(state, packCtx, shipLikeList, Number.isInteger(state && state.tick) ? state.tick : 0);
      } else if (pack) {
        pack.releaseAll();
      }
      if (phOn) { ph.record('tacticalAI.pack', nowNs() - phT); phT = nowNs(); }
      markCheapCohortMembers(state, shipLikeList);
      stampManeuverIdentities(state, shipLikeList);
      restoreShovePanics(state, shipLikeList);
      stepVentPressRestores(state, shipLikeList);
      const liveStack = ensureStack(state);
      bindHullResolver(liveStack);
      const tick = Number.isInteger(state && state.tick) ? state.tick : liveStack.lastTick + 1;
      const dt = Number.isFinite(_dt) && _dt > 0 ? _dt : 1 / 60;
      assignAutoSquadRecipes(state, shipLikeList, liveStack.seed);
      stepSquadFrames(liveStack, state, tick, dt, shipLikeList);
      stepFodderCohorts(liveStack, state, tick, dt, shipLikeList);
      if (phOn) { ph.record('tacticalAI.squads', nowNs() - phT); phT = nowNs(); }
      // aiPhasedThink (default on): the stack runs every fixed tick and each hull's full think
      // lands on its own stagger slot, so the ~10 ms all-hulls think spreads across the interval.
      // The inter-think lane below still serves the legacy schedule (flag off) verbatim; a
      // one-tick interval never skips either way.
      const phasedThink = decisionIntervalTicks > 1 && simCoreFlag('aiPhasedThink');
      if (!phasedThink && tick - lastDecisionTick < decisionIntervalTicks) {
        maintainFirstSessionAttackerOwnership(state);
        if (lastManeuverRequests.length) replayLastManeuvers(liveStack, tick, state);
        driveChoreographyMembers(liveStack, state, tick, null, shipLikeList);
        driveCohortMembers(liveStack, state, tick, shipLikeList);
        revalidateCachedAIFiringIntents(liveStack, state, lastDecisionEntityRefs, ctxRef && ctxRef.bus);
        applySquadTokenFireGate(liveStack, state, shipLikeList);
        applyCapitalBossFireGate(state, shipLikeList, clearAIFiringIntent);
        stepHostileBodyLaunches(state, ctxRef.bus, bodyLaunchRt, liveStack.combatDoctrine);
        if (phOn) ph.record('tacticalAI.between', nowNs() - phT);
        return;
      }
      const authored = typeof authoredEncounter === 'function'
        ? authoredEncounter(tick, state, ctxRef)
        : (authoredEncounter || {});
      // SF-054: a reinforcement squad that was announced but has not landed is still a committed
      // threat — the director's safety window must see it, so the breather cannot fire while help
      // is inbound on the lane.
      const pendingReinforcements = state && state.aiEncounter && state.aiEncounter.owner
        && Array.isArray(state.aiEncounter.owner.pendingReinforcements)
        ? state.aiEncounter.owner.pendingReinforcements.length : 0;
      const authoredForStack = pendingReinforcements > 0
        ? { ...authored, pendingReinforcements }
        : authored;
      const result = liveStack.update(tick, authoredForStack);
      if (phOn) { ph.record('tacticalAI.think', nowNs() - phT); phT = nowNs(); }
      lastDecisionEntityRefs.clear();
      // Under the phased schedule only the members in the stack's due set actually thought this
      // tick — the rest replay their last decision — so the one-shot think verbs below (counter-
      // play, mines, field deploys, fresh choreography plans) run for the due set only, keeping
      // the same per-hull cadence the single think tick gave them.
      const dueMembers = phasedThink ? liveStack.lastDueMembers : null;
      if (tick - lastOwnershipRefreshTick >= OWNERSHIP_REFRESH_TICKS) {
        refreshFirstSessionAttackerOwnership(state, result.decisions || []);
        lastOwnershipRefreshTick = tick;
      } else {
        maintainFirstSessionAttackerOwnership(state);
      }
      lastDecisionTick = tick;
      lastManeuverRequests.length = 0;
      for (const sourceDecision of result.decisions || []) {
        const decision = kilnbackDecision(sourceDecision, state);
        const due = dueMembers == null || dueMembers.has(decision.entityId);
        if (decision !== sourceDecision && decision.maneuver) liveStack.ports.maneuver.request(decision.maneuver);
        const entity = state && state.entities && decision && decision.entityId != null
          && typeof state.entities.get === 'function'
          ? state.entities.get(decision.entityId)
          : null;
        if (entity) lastDecisionEntityRefs.set(decision.entityId, entity);
        if (decision && decision.maneuver) lastManeuverRequests.push(decision.maneuver);
        if (!due) {
          // Off-slot members take the same light lane the inter-think ticks ran through
          // revalidateCachedAIFiringIntents: the firing intent is revalidated against the live
          // entity — a dead target's volley still revokes at 60 Hz — and nothing else runs,
          // because everything below is a think-tick effect for this member.
          if (entity && entityNeedsAiThink(entity, state) === false) continue;
          if (isCounterplayOwned(entity, state)) continue;
          const intentDecision = palletJackDecision(decision, state);
          if (intentDecision !== decision && intentDecision.maneuver) {
            liveStack.ports.maneuver.request(intentDecision.maneuver);
          }
          applyMindAwareFiringIntent(intentDecision, state);
          applyNemesisFireGate(entity, state);
          applyShovePanicFireGate(entity, state);
          applyEliteChargeTell(entity, intentDecision, state, tick, ctxRef && ctxRef.bus);
          continue;
        }
        const doctrine = decision && decision.combatDoctrine;
        announcePressureBreak(ctxRef, entity, doctrine, pressureBreakAnnounced, tick);
        const priorLane = entity && committedLaneCues.get(entity);
        const aim = doctrine?.aimCommit;
        const targetGeneration = state.entities?.get?.(doctrine?.targetId)?.occupantGeneration;
        const sameLane = priorLane && aim && priorLane.sourceGeneration === entity.occupantGeneration
          && priorLane.doctrineId === doctrine.doctrineId && priorLane.targetId === doctrine.targetId
          && priorLane.targetGeneration === targetGeneration
          && priorLane.untilTick === aim.untilTick && priorLane.bearing === aim.bearing;
        if (priorLane && !sameLane) {
          // Only this lane's own changed phase carries its generation below. A forgotten
          // or replaced doctrine needs one cancellation through the existing receipt.
          const phaseWillCancel = doctrine?.phaseChanged && doctrine.doctrineId === priorLane.doctrineId
            && entity.occupantGeneration === priorLane.sourceGeneration;
          if (!phaseWillCancel && ctxRef.bus && typeof ctxRef.bus.emit === 'function') {
            ctxRef.bus.emit('ai:doctrinePhase', { entityId: decision.entityId, targetId: null,
              doctrineId: priorLane.doctrineId, phase: 'cancelled', aimCommit: null,
              sourceGeneration: priorLane.sourceGeneration, targetGeneration: priorLane.targetGeneration, tick });
          }
          committedLaneCues.delete(entity);
        }
        // Authored capital scores own their presentation; stock boss telegraphs would double-report.
        // A committed-corridor telegraph is the painted promise of a firing lane, so it may
        // only announce while the same admissions that gate this tick's volley would let a
        // shot through. A hull whose gun is held (swarm/arrival hold, squad token, mind veto,
        // nemesis or panic denial, suppressed stock fire) paints nothing rather than lying
        // about a volley it cannot release; if the hold lifts while that cue is still live,
        // the deferred emit below lands inside the same announce window instead of stranding
        // the warning. The ledger keys on the record's own frozen telegraph, so it expires
        // for free the moment the doctrine leaves the cue phase.
        const pendingCue = entity && doctrine && doctrine.telegraph
          && heldLaneTelegraphs.get(entity) === doctrine.telegraph ? doctrine.telegraph : null;
        if (entity && !pendingCue && heldLaneTelegraphs.has(entity)) heldLaneTelegraphs.delete(entity);
        const committedCue = !!(doctrine && doctrine.telegraph && doctrine.aimCommit && doctrine.attackLine);
        const laneHeld = committedCue && (doctrine.telegraphStarted || pendingCue)
          ? committedLaneFireHeld(entity, decision, state, liveStack)
          : null;
        if (laneHeld != null && entity) heldLaneTelegraphs.set(entity, doctrine.telegraph);
        else if (entity && pendingCue) heldLaneTelegraphs.delete(entity);
        if (!capitalScoreControls(state, decision.entityId) && doctrine
            && (doctrine.telegraphStarted || pendingCue) && laneHeld == null
            && ctxRef.bus && typeof ctxRef.bus.emit === 'function') {
          ctxRef.bus.emit('ai:telegraph', {
            entityId: decision.entityId,
            targetId: doctrine.targetId,
            doctrineId: doctrine.doctrineId,
            phase: doctrine.phase,
            kind: doctrine.telegraph.kind,
            durationTicks: doctrine.telegraph.durationTicks,
            attackLine: doctrine.attackLine || null,
            ...((doctrine.doctrineId === 'interceptor_flyby' || doctrine.doctrineId === 'brawler_commit')
              && doctrine.aimCommit ? { aimCommit: doctrine.aimCommit, sourceGeneration: entity?.occupantGeneration, targetGeneration } : {}),
            // FB-020: stage/edge so the listener can tell a mount-loss beat from a generic cue.
            bossStage: doctrine.bossStage || 0,
            turretEdge: doctrine.turretEdge || 0,
            tick,
          });
          if (entity && aim && Number.isSafeInteger(entity.occupantGeneration)
              && (doctrine.doctrineId === 'interceptor_flyby' || doctrine.doctrineId === 'brawler_commit')) {
            committedLaneCues.set(entity, { sourceGeneration: entity.occupantGeneration,
              doctrineId: doctrine.doctrineId, targetId: doctrine.targetId, targetGeneration,
              untilTick: aim.untilTick, bearing: aim.bearing });
          }
        }
        if (!capitalScoreControls(state, decision.entityId) && doctrine && doctrine.phaseChanged && ctxRef.bus && typeof ctxRef.bus.emit === 'function') {
          ctxRef.bus.emit('ai:doctrinePhase', {
            entityId: decision.entityId,
            targetId: doctrine.targetId,
            doctrineId: doctrine.doctrineId,
            flightProfile: doctrine.flightProfile,
            phase: doctrine.phase,
            fireWindow: doctrine.fireWindow,
            maneuverKind: doctrine.maneuverKind,
            attackLine: doctrine.attackLine || null,
            ...((doctrine.doctrineId === 'interceptor_flyby' || doctrine.doctrineId === 'brawler_commit')
              ? { aimCommit: doctrine.aimCommit || null, sourceGeneration: entity?.occupantGeneration, targetGeneration } : {}),
            bossStage: doctrine.bossStage || 0,
            turretEdge: doctrine.turretEdge || 0,
            tick,
          });
        }
        applyChoreographyFireWindow(liveStack, decision);
        applyEngagementPosture(entity, decision.combatDoctrine || null, state);
        applyTurretEdgeEffects(entity, doctrine, state);
        applyMindAwareFiringIntent(decision, state);
        applyNemesisFireGate(entity, state);
        applyShovePanicFireGate(entity, state);
        applyEliteChargeTell(entity, decision, state, tick, ctxRef && ctxRef.bus);
        const enemyId = entity && entity.data && (entity.data.lootTableId || entity.data.enemyTypeId);
        const fieldsSys = ctxRef && ctxRef.registry && typeof ctxRef.registry.get === 'function'
          ? ctxRef.registry.get('fields')
          : null;
        if (entity && !capitalBossOrder(state, entity.id)?.suppressStockFire && nemesisFireAllowed(entity, state) && specialistPlanForEntity(entity, enemyId) && ctxRef) {
          const kernel = getCombatKernel(ctxRef);
          applySpecialistCounterplay({
            state,
            specialist: entity,
            enemyId,
            doctrinePhase: doctrine && doctrine.phase,
            doctrine,
            tick,
            attachments: kernel && kernel.attachments,
            fields: fieldsSys,
          });
        }
        // The mine-layer's area-denial verb: the doctrine telegraphed `wake_mines` and is flying
        // its drop line; this port releases real mines behind the hull through the mines system.
        // PQ-205.02: the same telegraphed pass also calls bombs.drop / commandDetonate so the
        // pirate in front of the player lays a shootable drift bomb.
        if (entity && !capitalBossOrder(state, entity.id)?.suppressStockFire && nemesisFireAllowed(entity, state) && doctrine && doctrine.doctrineId === CombatDoctrineId.MINE_LAYER_WAKE) {
          applyMineLayerVerb({
            state,
            entity,
            doctrinePhase: doctrine.phase,
            doctrineStartedTick: doctrine.phaseStartedTick,
            tick,
            placeMine: ctxRef.helpers && ctxRef.helpers.placeMine,
          });
          const bombsSys = ctxRef.registry && typeof ctxRef.registry.get === 'function'
            ? ctxRef.registry.get('bombs')
            : null;
          if (!(isSwarmSpecialistRun(state) && entity.data?.runCohort === 'survival'
            && swarmSpecialistKind(enemyId) === 'jackal')) {
            applyNpcBombMirror({ state, entity, doctrinePhase: doctrine.phase, bombs: bombsSys });
          }
        }
        if (entity && fieldsSys && !capitalBossOrder(state, entity.id)?.suppressStockFire && nemesisFireAllowed(entity, state)) applyNpcFieldDeploy(entity, state, fieldsSys);
      }
      driveChoreographyMembers(liveStack, state, tick, result.decisions || [], shipLikeList, dueMembers);
      driveCohortMembers(liveStack, state, tick, shipLikeList);
      applySquadTokenFireGate(liveStack, state, shipLikeList);
      // Runs after the mind veto and the Nemesis denial gate: those vetoes still close fire, and a
      // score-owned capital/wing must not double-fire its authored attacks through stock intent.
      applyCapitalBossFireGate(state, shipLikeList, clearAIFiringIntent);
      stepHostileBodyLaunches(state, ctxRef.bus, bodyLaunchRt, liveStack.combatDoctrine);
      if (phOn) ph.record('tacticalAI.apply', nowNs() - phT);
    },

    inspect(query = {}) {
      if (!stack) return null;
      return stack.inspect(query);
    },

    handleAgentRequest(request = {}) {
      if (!ctxRef) return Object.freeze({ version: 1, ok: false, error: { code: 'AI_NOT_INITIALIZED' } });
      return handleInspection(request);
    },

    get stack() { return stack; },
    get pack() { return pack; },
    get decisionIntervalTicks() { return decisionIntervalTicks; },
  };
}

/**
 * Full tactical decisions may run below the 60 Hz fixed step, but weapon authorization may not.
 * Re-apply only the final firing adapter on skipped decision ticks so live target, hostility, ROE,
 * engagement, and friendly-fire state can revoke a cached fire request before weapons consumes it.
 */
/** A veto only: the ordinary intent writer still owns action admission, ROE and friendly lanes. */
export function applyMindAwareFiringIntent(decision, state) {
  if (!enemyMindAllowsFire(decision, state && state.simTime)) {
    const entity = state && state.entities && state.entities.get(decision && decision.entityId);
    if (!entity || entity.id === state.playerId || !entity.data) return;
    let intent = entity.data.intent;
    if (intent && Object.isFrozen(intent)) intent = entity.data.intent = { ...intent };
    if (intent) clearAIFiringIntent(intent, 'enemy_mind_hold');
    return;
  }
  applyAIFiringIntent(decision, state);
}

export function revalidateCachedAIFiringIntents(liveStack, state, entityRefs = null, bus = null) {
  const decisions = liveStack && liveStack.lastResult && liveStack.lastResult.decisions;
  if (!Array.isArray(decisions)) return 0;
  for (const decision of decisions) {
    const id = decision && decision.entityId;
    const entity = state && state.entities && id != null && typeof state.entities.get === 'function'
      ? state.entities.get(id)
      : null;
    const expectedEntity = entityRefs && typeof entityRefs.get === 'function' ? entityRefs.get(id) : null;
    if (expectedEntity && entity !== expectedEntity) continue;
    if (entity && entityNeedsAiThink(entity, state) === false) continue;
    if (isCounterplayOwned(entity, state)) continue;
    const effective = palletJackDecision(kilnbackDecision(decision, state), state);
    applyMindAwareFiringIntent(effective, state);
    applyNemesisFireGate(entity, state);
    applyShovePanicFireGate(entity, state);
    applyEliteChargeTell(entity, effective, state, state && state.tick, bus);
  }
  return decisions.length;
}

/**
 * Row 463 elite intent: an elite with no combat doctrine used to open fire with no warning at
 * all — doctrine-driven combatants telegraph through combatDoctrine.telegraphStarted and capital
 * scores own their own telegraphs, but a boss/ace/nemesis/rare-specialist hull whose intent flips
 * to firing published nothing. This gate emits the same ai:telegraph shape (weapon_charge) and
 * holds the firing intent for its 24-tick lead — pure scheduling; no weapon number, cooldown, or
 * damage value changes. A tell satisfies one firing edge; a fresh edge after a consumed or stale
 * tell telegraphs again. Sustained fire is never re-held.
 */
const ELITE_CHARGE_TELL_TICKS = 24;
// A lull this long (no firing intent at all) ends a burst: the next firing edge is a fresh
// engagement and telegraphs again. Short aim-cone flicker inside a burst stays unheld.
const ELITE_CHARGE_REARM_TICKS = 60;
// entity object -> { tellAt (-1 = no running tell), lastWantTick, released }
const eliteChargeTellLedger = new WeakMap();

export function applyEliteChargeTell(entity, decision, state, tick, bus) {
  const intent = entity && entity.data && entity.data.intent;
  if (!entity || !intent || intent.fire !== true) {
    return;
  }
  if (!isEliteCombatant(entity)) return;
  // Authored capital scores telegraph through capitalBoss:telegraph; a doctrine presence
  // (either the live decision's or the entity's authored id) means the doctrine path owns tells.
  if (capitalScoreControls(state, entity.id)) return;
  const ai = entity.data && entity.data.ai;
  if ((ai && ai.combatDoctrineId) || (decision && decision.combatDoctrine)) return;
  const now = Number.isInteger(tick) ? tick : (Number.isInteger(state && state.tick) ? state.tick : 0);
  let entry = eliteChargeTellLedger.get(entity);
  if (!entry) {
    entry = { tellAt: -1, lastWantTick: -Infinity, released: false };
    eliteChargeTellLedger.set(entity, entry);
  }
  const gap = now - entry.lastWantTick;
  // A burst that went quiet re-arms; a tell whose hold was abandoned for longer than its own
  // lead is stale and must not release a later edge with no fresh warning.
  if (entry.released && gap > ELITE_CHARGE_REARM_TICKS) entry.released = false;
  if (!entry.released && entry.tellAt >= 0 && gap > ELITE_CHARGE_TELL_TICKS) entry.tellAt = -1;
  entry.lastWantTick = now;
  if (entry.released) return; // sustained fire is never re-held
  if (entry.tellAt >= 0 && now - entry.tellAt >= ELITE_CHARGE_TELL_TICKS) {
    // The running tell finished its lead — this firing edge releases.
    entry.released = true;
    entry.tellAt = -1;
    return;
  }
  if (entry.tellAt < 0) {
    entry.tellAt = now;
    if (bus && typeof bus.emit === 'function') {
      bus.emit('ai:telegraph', {
        entityId: entity.id,
        targetId: decision && decision.directive && decision.directive.objective
          ? decision.directive.objective.targetId : null,
        doctrineId: null,
        phase: null,
        kind: 'weapon_charge',
        durationTicks: ELITE_CHARGE_TELL_TICKS,
        attackLine: null,
        bossStage: 0,
        turretEdge: 0,
        tick: now,
      });
    }
  }
  clearAIFiringIntent(intent, 'elite_charge_tell');
}

/**
 * Expired panics hand the authored activity record back exactly once (stash/handback, the
 * applyEngagementPosture shape). Module-level so inspection and focused checks read the same
 * pass the update loop runs.
 */
export function stepShovePanicRestores(state, shipLikeList) {
  if (!state || !shipLikeList || !shipLikeList.length) return;
  const now = Number.isFinite(state.simTime) ? state.simTime
    : (Number.isFinite(state.tick) ? state.tick / 60 : 0);
  for (let i = 0; i < shipLikeList.length; i++) {
    const entity = shipLikeList[i];
    const ai = entity && entity.data && entity.data.ai;
    if (!ai || (!ai.shovePanic && !ai.shovePanicBase)) continue;
    if (shovePanicLive(ai, now)) continue;
    const base = ai.shovePanicBase;
    delete ai.shovePanicBase;
    const current = ai.activity;
    // Another writer already replaced the break with its own record: leave theirs.
    if (current && String(current.reason || '') === 'shove_panic') {
      if (base) ai.activity = base;
      else delete ai.activity; // no prior activity existed; do not leave the temporary break behind
    }
  }
}

/**
 * Shove panic fire veto — the same denial-only shape as the Nemesis gate: while a hull's panic
 * window is live it may not open fire (the crew is still gathering its wits), and it can never
 * open a gate the ROE, mind veto or engagement authority has closed. Runs on fresh decisions
 * and on cached ones so a skipped decision frame cannot shoot through the rattle.
 */
export function applyShovePanicFireGate(entity, state) {
  const data = entity && entity.data;
  const ai = data && data.ai;
  if (!ai || !ai.shovePanic) return;
  const now = Number.isFinite(state && state.simTime) ? state.simTime
    : (Number.isFinite(state && state.tick) ? state.tick / 60 : 0);
  if (!shovePanicLive(ai, now)) return;
  let intent = data.intent;
  if (intent && Object.isFrozen(intent)) intent = data.intent = { ...intent };
  if (intent) clearAIFiringIntent(intent, 'shove_panic');
}

/**
 * Lying-paint guard for committed attack lanes. A lane painted at the telegraph promises a
 * firing corridor, so the emit consults exactly the fields the volley's own gates read:
 * the wave shaper's holds inside applyAIFiringIntent, the squad director's token that
 * applySquadTokenFireGate/applyChoreographyFireWindow deny on, the enemy-mind veto inside
 * applyMindAwareFiringIntent, and the nemesis, shove-panic and capital-score denial gates
 * applied just after the emit. Denial only — it can never open a door the volley keeps shut;
 * per-tick aim/geometry admission (engagement authority, friendly and optic lanes, mount
 * cones) is deliberately not duplicated here because it can release or deny either way.
 * Returns the holding gate's reason, or null when the painted lane is honestly armed.
 */
export function committedLaneFireHeld(entity, decision, state, liveStack) {
  const data = entity && entity.data;
  if (!data) return null;
  const ai = data.ai;
  const now = Number.isFinite(state && state.simTime) ? state.simTime
    : (Number.isFinite(state && state.tick) ? state.tick / 60 : 0);
  const arrivalHoldUntil = Number(ai && ai.arrivalHoldUntil);
  if (Number.isFinite(arrivalHoldUntil) && now < arrivalHoldUntil) return 'arrival_hold';
  const director = liveStack && liveStack.maneuver && liveStack.maneuver.squadFrames;
  if (director && recipeIdFromEntity(entity) && typeof director.planFor === 'function') {
    const plan = director.planFor(entity.id);
    if (plan && plan.fireAuthorized === false) return 'squad_token';
  }
  if (!enemyMindAllowsFire(decision, state && state.simTime)) return 'enemy_mind_hold';
  if (!nemesisFireAllowed(entity, state)) return 'nemesis_telegraph_or_retreat';
  if (shovePanicLive(ai, now)) return 'shove_panic';
  if (capitalBossOrder(state, entity.id)?.suppressStockFire === true) return 'capital_score';
  return null;
}

/**
 * Doctrine egress/lull phases during which a weapons-free combatant's live activity reads as
 * REPOSITION instead of the authored ATTACK_RUN. This is what consumes the reposition cell of the
 * activity/ROE vocabulary mid-fight: the enemy is factually breaking off, so the behavior gate
 * layer (fire doctrine, movement classification, telemetry) sees the break, not a stale attack run.
 * Egress ends through the ordinary reform→recommit cycle, which restores the authored activity.
 */
const POSTURE_EGRESS_PHASES = new Set([
  'extend', 'breakaway', 'escape', 'recover', 'retreat', 'regroup', 'reform', 'reset', 'broadside_shift',
  'disengage', 'peel',
]);
const POSTURE_REASON_PREFIX = 'combat_doctrine:';

/**
 * Nemesis fire gate (packet: Counterexample). Denial only — it can never open the enemy-mind
 * veto, ROE, hostility, action admission, friendly-fire or token gates. Runs AFTER the fresh
 * firing decision AND on cached decisions (revalidateCachedAIFiringIntents) so a skipped
 * decision frame cannot keep firing through a cease-fire/telegraph window. Previously launched
 * ordnance is not erased.
 */
function applyNemesisFireGate(entity, state) {
  const intent = entity && entity.data && entity.data.intent;
  if (intent && !nemesisFireAllowed(entity, state)) {
    clearAIFiringIntent(intent, 'nemesis_telegraph_or_retreat');
  }
}

/**
 * FB-020: a turret-loss edge is a physical wound, not a presentation flag — apply it once per
 * crossing regardless of who owns the boss's presentation. Edge 2 tears the prow plate (the
 * authored prowSurface stops banking shots and the PROW RIB weak point opens) and kills the RCS
 * pods: turn authority drops through thruster health on the physics body — mass, not a gyro.
 */
export function applyTurretEdgeEffects(entity, doctrine, state) {
  if (!entity || !entity.data || !doctrine || !Number.isFinite(doctrine.turretEdge)) return;
  const data = entity.data;
  const edge = Math.max(0, Math.floor(doctrine.turretEdge));
  const previous = Math.max(0, Math.floor(Number(data._turretEdge) || 0));
  if (edge <= previous) {
    if (data._turretEdge !== edge) data._turretEdge = edge;
    return;
  }
  data._turretEdge = edge;
  if (edge >= 2 && data._prowWindowOpen !== true) {
    data._prowWindowOpen = true;
    setThrusterHealth(entity, 'rcs-port', 0.4);
    setThrusterHealth(entity, 'rcs-starboard', 0.4);
    const bus = state && state.bus;
    if (bus && typeof bus.emit === 'function') {
      bus.emit('toast', { text: 'Iron Maw\'s bow plate is torn — cross the prow.', kind: 'warn', ttl: 3 });
      bus.emit('audio:cue', { id: 'combat.subsystem.disabled' });
    }
  }
}

export function applyEngagementPosture(entity, doctrine, state) {
  if (!entity || !entity.data) return;
  const ai = entity.data.ai;
  if (!ai || ai.passive === true || ai.roe !== 'weapons_free') return;
  const tick = Number.isInteger(state && state.tick) ? state.tick : 0;
  // A live shove panic owns the hull's posture while it lasts (its own break-off record is
  // already written and the restore pass hands the authored activity back on expiry).
  if (shovePanicLive(ai, Number.isFinite(state && state.simTime) ? state.simTime : tick / 60)) return;
  const current = ai.activity && typeof ai.activity === 'object' ? ai.activity : null;
  if (!doctrine || !POSTURE_EGRESS_PHASES.has(doctrine.phase)) {
    // Re-commit (or doctrine dropped): hand the authored activity back exactly once.
    const base = ai.postureBaseActivity;
    if (base && current && String(current.reason || '').startsWith(POSTURE_REASON_PREFIX)) {
      ai.activity = base;
    }
    ai.postureBaseActivity = null;
    return;
  }
  // Survival orders (morale flee / fsm flee) and already-postured activity outrank the break.
  if (!current || current.kind === 'flee' || current.kind === 'disengage') return;
  // A CONTROL-dispatched enforcement run or Swarm tail hunt does not break off on doctrine
  // cadence: its owner's assignment ends the pursuit, so the egress/lull rewrite must not park a
  // pursuer in a stand-off orbit while its target is still live (measured on the witness route:
  // reserves held 645-724 WU under reform/reposition for the whole capture window instead of
  // closing to hail range; round-six Bruisers likewise stayed kilometres out after the rewrite).
  if (current.kind === 'attack_run' && current.targetId != null
    && (String(current.reason || '').startsWith('security_response:')
      || String(current.reason || '').startsWith('wanted_warrant:')
      || String(current.reason || '').startsWith('swarm_hunt:')
      || entity.data?.ai?.swarmLastStand === true)) return;
  if (String(current.reason || '').startsWith(POSTURE_REASON_PREFIX)) return;
  // A break is already in flight but another writer replaced the activity with a non-posture
  // reason: do not stash the interloper — re-commit must hand back the ORIGINAL authored
  // activity, so leave the stash and the live activity alone this tick.
  if (ai.postureBaseActivity) return;
  const preferred = Number.isFinite(doctrine.preferredRange) && doctrine.preferredRange > 0
    ? doctrine.preferredRange
    : (Number.isFinite(current.preferredRange) && current.preferredRange > 0 ? current.preferredRange : 620);
  ai.postureBaseActivity = current;
  ai.activity = {
    ...current,
    kind: 'reposition',
    reason: `${POSTURE_REASON_PREFIX}${doctrine.doctrineId}:${doctrine.phase}`,
    preferredRange: preferred,
    startedTick: tick,
  };
}

function runtimeDecisionInterval(config = {}) {
  const runtime = config.runtime && typeof config.runtime === 'object' ? config.runtime : {};
  const value = runtime.decisionIntervalTicks ?? config.decisionIntervalTicks ?? 1;
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(12, Math.floor(value)));
}

function retickManeuverRequest(request, tick) {
  if (!request || request.tick === tick) return request;
  if (!Object.isFrozen(request)) {
    request.tick = tick;
    return request;
  }
  const next = { ...request, tick };
  if (request[NORMALIZED_THRUSTER_REQUEST_FLAG] === true) {
    Object.defineProperty(next, NORMALIZED_THRUSTER_REQUEST_FLAG, { value: true });
  }
  return next;
}

function defaultTraceConfig() {
  const isNode = typeof process !== 'undefined' && !!(process.versions && process.versions.node);
  return isNode
    ? { enabled: true, layers: ['behavior'], capacity: 512 }
    : { enabled: false };
}

function stepSquadFrames(liveStack, state, tick, dt, shipLikeList = indexedShipLikeScan(state)) {
  const director = liveStack && liveStack.maneuver && liveStack.maneuver.squadFrames;
  if (!director || typeof director.stepAll !== 'function') return;
  const squads = gatherRecipeSquads(state, shipLikeList);
  if (!squads.length) return;
  const entities = state && state.entities;
  director.stepAll(tick, dt, squads, (id) => (
    entities && typeof entities.get === 'function' ? entities.get(id) : null
  ), (entity) => isTumbling(state, entity));
}

export function markCheapCohortMembers(state, shipLikeList = indexedShipLikeScan(state)) {
  const list = shipLikeList;
  if (!list || !list.length) return;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    const ai = entity.data && entity.data.ai;
    if (!ai) continue;
    // A role-problem hull (support screen, anchor, disruptor, elite ace) and a specialist's
    // verb (warden guard link, anchor snare, jackal wake) run on the tactical stack. The
    // cheap-cohort stamp is the passive lane and would take the hull out of it, so a role
    // cluster stamp can never demote one of these to a passive drone.
    if (entity.data.counterVerb || swarmSpecialistKind(entity.data.lootTableId || entity.data.enemyTypeId)) continue;
    // Idempotent stamp: entities already marked cheap re-write the same two fields, so the
    // recipe lookup is only paid for members that still need marking.
    if (ai.passive === true && ai.allowPassiveManeuver === false) continue;
    if (!cohortRecipeFromEntity(entity)) continue;
    ai.passive = true;
    ai.allowPassiveManeuver = false;
  }
}

/**
 * Per-archetype fight identity (combat-variety vertical). Resolves the ENEMY_DOCTRINE_OVERRIDES
 * / boss-choreography doctrine for each armed hull and stamps it onto data.ai.combatDoctrineId
 * — the one channel the tactical stack reads. Authority rules:
 *   - a hull whose doctrine was set by anyone OTHER than the stock enemy def (encounter script,
 *     ACE loadout, spawn option) keeps its assignment; only a stock stamp is upgraded;
 *   - `ai.identityStock === true` opts the hull out entirely (spawn-level authoring control;
 *     the duel audit's A/B arm uses it to reproduce the pre-identity baseline);
 *   - a CAPITAL_BOSSES mission tag (data.missionTag) outranks the archetype override, so the
 *     bruiser-brawler hulk of `capital_boss` still choreographs as a capital.
 * Idempotent per tick and deterministic: the same entity data always resolves the same doctrine.
 */
export function stampManeuverIdentities(state, shipLikeList = indexedShipLikeScan(state)) {
  const list = shipLikeList;
  if (!list || !list.length) return 0;
  let stamped = 0;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false) continue;
    const data = entity.data;
    const ai = data && data.ai;
    if (!ai || ai.passive === true || ai.identityStock === true) continue;
    const enemyId = data.lootTableId || data.enemyTypeId || null;
    if (enemyId == null && data.missionTag == null) continue;
    let wanted = null;
    if (data.missionTag && MISSION_TAG_BOSS_DOCTRINE[data.missionTag]) {
      wanted = MISSION_TAG_BOSS_DOCTRINE[data.missionTag];
    } else if (enemyId && ENEMY_DOCTRINE_OVERRIDES[enemyId]) {
      wanted = ENEMY_DOCTRINE_OVERRIDES[enemyId];
    }
    if (!wanted) continue;
    const baseId = enemyId ? ENEMY_BASE_DOCTRINE_BY_ID.get(enemyId) : null;
    if (baseId && ai.combatDoctrineId && ai.combatDoctrineId !== baseId) continue;
    if (ai.combatDoctrineId === wanted) continue;
    ai.combatDoctrineId = wanted;
    stamped += 1;
  }
  return stamped;
}

function stepFodderCohorts(liveStack, state, tick, dt, shipLikeList = indexedShipLikeScan(state)) {
  const director = liveStack && liveStack.fodderCohorts;
  if (!director || typeof director.stepAll !== 'function') return;
  const groups = gatherCohorts(state, shipLikeList);
  if (!groups.length) return;
  const entities = state && state.entities;
  director.stepAll(
    tick,
    dt,
    groups,
    (id) => (entities && typeof entities.get === 'function' ? entities.get(id) : null),
    state,
  );
}

const EMPTY_GROUPS = Object.freeze([]);
const cohortGatherById = new Map();
const cohortGatherOut = [];
const squadGatherById = new Map();
const squadGatherOut = [];

// ── Auto squad choreography (§21A) ───────────────────────────────────────────
// A weapons-free, engaged squad — one encounter squadId, wingId, or reinforcement
// encounterId — flies a frame recipe even when no author wrote one. The recipe reads the
// squad's doctrine mix: a marksman anchor produces a standoff gunline, all-fast wings
// alternate scissors/pincer by squad seed, anything else sweeps a pincer. Authored
// squadRecipe wins; specialist/capital doctrines and fodder cohorts keep their own stacks;
// fewer than AUTO_SQUAD_MIN_SIZE survivors releases the stamp so the frame dissolves.
const AUTO_SQUAD_MIN_SIZE = 2;
const AUTO_SQUAD_FLIGHT_SIZE = 4;
const AUTO_SQUAD_FAST_DOCTRINES = new Set([
  CombatDoctrineId.INTERCEPTOR_FLYBY,
  CombatDoctrineId.SWARM_PACK,
  CombatDoctrineId.PACK_PURSUIT,
]);

function autoSquadKeyFor(ai) {
  return ai.squadId || ai.wingId || ai.encounterId || null;
}

function autoSquadEligible(entity, state) {
  if (!entity || entity.alive === false || entity.id === (state && state.playerId)) return false;
  const ai = entity.data && entity.data.ai;
  if (!ai || ai.passive === true || ai.packBrain === true) return false;
  if (ai.squadRecipe && ai.autoSquadRecipe !== true) return false;
  if (ai.cohortRecipe) return false;
  if (ai.roe !== 'weapons_free') return false;
  const activity = ai.activity;
  if (!activity || (activity.kind !== 'attack_run' && activity.kind !== 'engage')) return false;
  const combat = entity.data.combat;
  if (!combat || combat.targetId == null) return false;
  const doctrineId = normalizeCombatDoctrineId(ai.combatDoctrineId);
  if (doctrineId && SPECIALIST_DOCTRINES.has(doctrineId)) return false;
  return autoSquadKeyFor(ai) != null;
}

function autoRecipeForSquad(members, squadKey, seed) {
  let ranged = 0;
  let fast = 0;
  for (const member of members) {
    const d = normalizeCombatDoctrineId(member.data && member.data.ai && member.data.ai.combatDoctrineId);
    if (d === CombatDoctrineId.RANGED_DISENGAGER || d === CombatDoctrineId.RANGED_STALKER) ranged += 1;
    else if (AUTO_SQUAD_FAST_DOCTRINES.has(d)) fast += 1;
  }
  // A marksman on the squad anchors everyone behind the firing line.
  if (ranged > 0) return SQUAD_RECIPE_STANDOFF_GUNLINE;
  if (fast === members.length) {
    return hashUnit(seed, squadKey, 'squad_recipe') < 0.5
      ? SQUAD_RECIPE_INTERCEPTOR_SCISSORS
      : SQUAD_RECIPE_PINCER_SWEEP;
  }
  return hashUnit(seed, squadKey, 'squad_recipe') < 0.35
    ? SQUAD_RECIPE_INTERCEPTOR_SCISSORS
    : SQUAD_RECIPE_PINCER_SWEEP;
}

function incumbentAutoRecipe(members, squadKey) {
  // Hysteresis: a flight that already carries an auto stamp keeps it while members
  // stay engaged, so one member's doctrine reassignment (e.g. enemy mind promoting a
  // striker to shield_breaker) can't re-derive the recipe and reset everyone's frame
  // mid-fight. Majority wins; lowest recipe id breaks ties deterministically.
  const counts = new Map();
  for (const member of members) {
    const ai = member.data && member.data.ai;
    if (!ai || ai.autoSquadRecipe !== true) continue;
    if (typeof ai.squadRecipe !== 'string' || !getSquadRecipe(ai.squadRecipe)) continue;
    if (typeof ai.squadFrameId !== 'string' || !ai.squadFrameId.startsWith(`${squadKey}#`)) continue;
    counts.set(ai.squadRecipe, (counts.get(ai.squadRecipe) || 0) + 1);
  }
  let best = null;
  let bestCount = 0;
  for (const [recipeId, count] of counts) {
    if (count > bestCount || (count === bestCount && best != null && recipeId < best)) {
      best = recipeId;
      bestCount = count;
    }
  }
  return best;
}

function autoSocketsFor(members) {
  const free = new Set([SQUAD_SOCKET.LEAD, SQUAD_SOCKET.LEFT, SQUAD_SOCKET.RIGHT, SQUAD_SOCKET.REAR]);
  const out = new Map();
  const take = (entity, want) => {
    if (out.has(entity.id)) return;
    if (want && free.has(want)) {
      free.delete(want);
      out.set(entity.id, want);
    }
  };
  // Marksman doctrines ride the rear socket so the firing line keeps its support wing.
  for (const m of members) {
    const d = normalizeCombatDoctrineId(m.data && m.data.ai && m.data.ai.combatDoctrineId);
    if (d === CombatDoctrineId.RANGED_DISENGAGER || d === CombatDoctrineId.RANGED_STALKER) take(m, SQUAD_SOCKET.REAR);
  }
  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    if (out.has(m.id)) continue;
    const want = i === 0 ? SQUAD_SOCKET.LEAD
      : (i % 2 === 1 ? SQUAD_SOCKET.LEFT : SQUAD_SOCKET.RIGHT);
    take(m, want);
    if (!out.has(m.id)) {
      const first = free.values().next();
      if (!first.done) {
        free.delete(first.value);
        out.set(m.id, first.value);
      }
    }
  }
  return out;
}

const autoSquadGroupsScratch = new Map();
const autoSquadAssignedScratch = new Set();

export function assignAutoSquadRecipes(state, shipLikeList = indexedShipLikeScan(state), seed = 1) {
  const list = shipLikeList;
  const byKey = autoSquadGroupsScratch;
  const assigned = autoSquadAssignedScratch;
  byKey.clear();
  assigned.clear();
  if (!list || !list.length) return 0;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!autoSquadEligible(entity, state)) continue;
    const ai = entity.data.ai;
    const key = autoSquadKeyFor(ai);
    let group = byKey.get(key);
    if (!group) {
      group = [];
      byKey.set(key, group);
    }
    group.push(entity);
  }
  let stamped = 0;
  for (const [key, members] of byKey) {
    if (members.length < AUTO_SQUAD_MIN_SIZE) continue;
    const recipeId = incumbentAutoRecipe(members, String(key))
      || autoRecipeForSquad(members, String(key), seed);
    members.sort((a, b) => {
      const ai = String(a.id);
      const bi = String(b.id);
      return ai < bi ? -1 : ai > bi ? 1 : 0;
    });
    // Large spawns split into flights so each frame stays a readable formation instead
    // of eight hulls fighting over four sockets.
    for (let start = 0; start < members.length; start += AUTO_SQUAD_FLIGHT_SIZE) {
      const flight = members.slice(start, start + AUTO_SQUAD_FLIGHT_SIZE);
      if (flight.length < AUTO_SQUAD_MIN_SIZE) continue;
      const flightId = `${key}#${Math.floor(start / AUTO_SQUAD_FLIGHT_SIZE)}`;
      let sockets;
      for (const entity of flight) {
        assigned.add(entity);
        const ai = entity.data.ai;
        // A live recipe re-stamps nothing; a recipe change (squad attrition shifting the
        // mix across the line) moves the whole flight at once.
        if (ai.squadRecipe === recipeId && ai.squadFrameId === flightId) continue;
        ai.squadRecipe = recipeId;
        ai.autoSquadRecipe = true;
        ai.squadFrameId = flightId;
        if (!ai.squadSocket) {
          sockets ||= autoSocketsFor(flight);
          const socket = sockets.get(entity.id);
          if (socket) {
            ai.squadSocket = socket;
            ai.autoSquadSocket = true;
          }
        }
        stamped += 1;
      }
    }
  }
  // Release: a member that disengaged, went passive, or watched its flight fall under
  // the size floor drops back to solo doctrine flying.
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    const ai = entity && entity.data && entity.data.ai;
    if (!ai || ai.autoSquadRecipe !== true || assigned.has(entity)) continue;
    delete ai.squadRecipe;
    delete ai.autoSquadRecipe;
    delete ai.squadFrameId;
    if (ai.autoSquadSocket === true) {
      delete ai.squadSocket;
      delete ai.autoSquadSocket;
    }
  }
  return stamped;
}

export function gatherCohorts(state, shipLikeList = indexedShipLikeScan(state)) {
  const list = shipLikeList;
  if (!list || !list.length) return EMPTY_GROUPS;
  const byId = cohortGatherById;
  byId.clear();
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    const recipeId = cohortRecipeFromEntity(entity);
    if (!recipeId) continue;
    const ai = entity.data && entity.data.ai;
    const cohortId = String(ai.squadId || ai.cohortId || recipeId);
    let group = byId.get(cohortId);
    if (!group) {
      group = {
        id: cohortId,
        recipeId,
        members: [],
        targetId: ai.forcePlayerTarget && state.playerId != null ? state.playerId : null,
      };
      byId.set(cohortId, group);
    }
    group.members.push(entity);
    if (group.targetId == null) {
      const combat = entity.data && entity.data.combat;
      if (combat && combat.targetId != null) group.targetId = combat.targetId;
    }
  }
  if (byId.size === 0) return EMPTY_GROUPS;
  cohortGatherOut.length = 0;
  for (const group of byId.values()) cohortGatherOut.push(group);
  return cohortGatherOut;
}

function driveCohortMembers(liveStack, state, tick, shipLikeList = indexedShipLikeScan(state)) {
  const director = liveStack && liveStack.fodderCohorts;
  if (!director || director.activeCohortCount() === 0) return;
  const maneuverPort = liveStack.ports && liveStack.ports.maneuver;
  const list = shipLikeList;
  if (!list || !list.length) return;
  // Cohort stepAll has already published immutable-for-this-tick plans. Reuse the read-only
  // inspection snapshot for every member, while each member keeps its original maneuver lookup
  // and submission on every fixed tick.
  const inspectionByCohortId = cohortInspectionCache(liveStack, tick);
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false) continue;
    if (!cohortRecipeFromEntity(entity)) continue;
    const choreographyPlan = director.planFor(entity.id);
    const cohortId = choreographyPlan && choreographyPlan.squadId;
    let inspection = null;
    if (cohortId != null) {
      if (!inspectionByCohortId.has(cohortId)) inspectionByCohortId.set(cohortId, director.inspect(cohortId));
      inspection = inspectionByCohortId.get(cohortId);
    }
    stampFodder(entity, choreographyPlan, inspection);
    // Cohort plans are published fresh every tick and the desired-state chain assumes a
    // per-tick submission: a quiet-latched member reusing its last maneuver would fly its
    // old slot while the plan redirects it — a thrown body's clearance nudge, a dodge —
    // and grind through exactly the contact the plan is avoiding (M11 5↔6/6↔10). Active
    // cohorts only exist inside a live encounter, so this stays off the quiet-host path.
    const request = planChoreographyManeuver(liveStack, state, entity, tick);
    if (request && maneuverPort && typeof maneuverPort.request === 'function') {
      maneuverPort.request(request);
    }
  }
}

function cohortInspectionCache(liveStack, tick) {
  let cache = liveStack.cohortInspectionCache;
  if (!cache) {
    cache = { tick: null, byCohortId: new Map() };
    liveStack.cohortInspectionCache = cache;
  }
  if (cache.tick !== tick) {
    cache.tick = tick;
    cache.byCohortId.clear();
  }
  return cache.byCohortId;
}

function stampFodder(entity, plan, inspection = null) {
  if (!entity || !entity.data) return;
  const ai = entity.data.ai || (entity.data.ai = {});
  const stamp = ai.fodderCohort || (ai.fodderCohort = {});
  stamp.phase = plan ? plan.phase : null;
  stamp.shape = inspection ? inspection.shape : null;
  stamp.integrity = plan ? plan.integrity : null;
  stamp.slotError = plan ? plan.slotError : null;
  stamp.shapeError = plan && Number.isFinite(plan.shapeError) ? plan.shapeError : stamp.slotError;
  stamp.disrupted = !!(plan && plan.disrupted);
  stamp.coast = !!(plan && plan.coast);
  stamp.neighborCount = plan && Number.isFinite(plan.neighborCount) ? plan.neighborCount : 0;
  stamp.usedSpatialHash = !!(plan && plan.usedSpatialHash);
  stamp.queryMode = plan && plan.queryMode ? plan.queryMode : (stamp.usedSpatialHash ? 'spatial_hash' : 'cohort_radius');
  stamp.laneId = plan ? plan.laneId : null;
}

export function gatherRecipeSquads(state, shipLikeList = indexedShipLikeScan(state)) {
  const list = shipLikeList;
  if (!list || !list.length) return EMPTY_GROUPS;
  const byId = squadGatherById;
  byId.clear();
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    const recipeId = recipeIdFromEntity(entity);
    if (!recipeId) continue;
    const ai = entity.data && entity.data.ai;
    const squadId = String(ai.squadFrameId || ai.squadId || ai.wingId || recipeId);
    let squad = byId.get(squadId);
    if (!squad) {
      squad = {
        id: squadId,
        recipeId,
        members: [],
        targetId: ai.forcePlayerTarget && state.playerId != null ? state.playerId : null,
      };
      byId.set(squadId, squad);
    }
    squad.members.push(entity);
    if (squad.targetId == null) {
      const combat = entity.data && entity.data.combat;
      if (combat && combat.targetId != null) squad.targetId = combat.targetId;
    }
  }
  if (byId.size === 0) return EMPTY_GROUPS;
  squadGatherOut.length = 0;
  for (const squad of byId.values()) squadGatherOut.push(squad);
  return squadGatherOut;
}

const choreographyPlannedScratch = new Set();

function driveChoreographyMembers(liveStack, state, tick, decisions, shipLikeList = indexedShipLikeScan(state), dueMembers = null) {
  const director = liveStack && liveStack.maneuver && liveStack.maneuver.squadFrames;
  if (!director || director.activeSquadCount() === 0) return;
  const planned = choreographyPlannedScratch;
  planned.clear();
  if (dueMembers) {
    // Phased think: only the members that actually thought this tick count as stack-planned —
    // everyone else gets the fresh choreography plan, the same authority split the old
    // inter-think ticks had.
    for (const id of dueMembers) planned.add(id);
  } else if (Array.isArray(decisions)) {
    for (const decision of decisions) {
      if (decision && decision.entityId != null) planned.add(decision.entityId);
    }
  }
  const maneuverPort = liveStack.ports && liveStack.ports.maneuver;
  const list = shipLikeList;
  if (!list || !list.length) return;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!entity || entity.alive === false) continue;
    if (!recipeIdFromEntity(entity)) continue;
    stampChoreography(entity, director.planFor(entity.id), director);
    if (planned.has(entity.id)) continue;
    if (entityNeedsAiThink(entity, state) === false) continue;
    const request = planChoreographyManeuver(liveStack, state, entity, tick);
    if (request && maneuverPort && typeof maneuverPort.request === 'function') {
      maneuverPort.request(request);
    }
  }
}

function planChoreographyManeuver(liveStack, state, entity, tick) {
  const planner = liveStack.maneuver;
  if (!planner || typeof planner.plan !== 'function') return null;
  const prior = liveStack.lastDecisionByEntity && liveStack.lastDecisionByEntity.get(entity.id);
  const perception = prior && prior.perception
    || (liveStack.perceptionCache && liveStack.perceptionCache.get(entity.id))
    || livePerceptionFromEntity(entity, tick);
  const directive = prior && prior.directive || fallbackDirective(entity);
  const behavior = prior && prior.action || { maneuver: directive && {
    kind: ManeuverKind.FORMATION,
    targetId: entity.data && entity.data.combat && entity.data.combat.targetId || null,
    formationSlot: directive.formation.slot,
    formationVelocity: directive.formation.velocity,
    formationBound: directive.formation.bound,
    breakFormation: false,
    reason: 'squad_frame',
  } };
  return planner.plan({
    tick,
    entityId: entity.id,
    perception,
    behavior,
    directive,
  });
}

function livePerceptionFromEntity(entity, tick) {
  const pos = entity.pos || { x: 0, z: 0 };
  const vel = entity.vel || { x: 0, z: 0 };
  return {
    tick,
    revision: tick,
    self: {
      id: entity.id,
      team: entity.team,
      pos: { x: pos.x || 0, z: pos.z || 0 },
      vel: { x: vel.x || 0, z: vel.z || 0 },
      rot: entity.rot || 0,
      radius: entity.radius || 8,
      hullFraction: 1,
      energyFraction: 1,
      heatFraction: 0,
    },
    contacts: [],
    events: [],
  };
}

function fallbackDirective(entity) {
  const pos = entity.pos || { x: 0, z: 0 };
  const slot = { x: pos.x || 0, z: pos.z || 0 };
  const vel = { x: 0, z: 0 };
  return {
    squadId: entity.data && entity.data.ai && entity.data.ai.squadId,
    formation: {
      slot,
      velocity: vel,
      bound: 140,
      breakFormation: false,
    },
    objective: { kind: 'focus', targetId: entity.data && entity.data.combat && entity.data.combat.targetId, reason: 'squad_frame' },
  };
}

function stampChoreography(entity, plan, director) {
  if (!entity || !entity.data) return;
  const ai = entity.data.ai || (entity.data.ai = {});
  const stamp = ai.squadFrame || (ai.squadFrame = {});
  const inspect = plan && plan.squadId && director && typeof director.inspect === 'function'
    ? director.inspect(plan.squadId)
    : null;
  stamp.phase = plan ? plan.phase : null;
  stamp.integrity = plan ? plan.integrity : null;
  stamp.token = plan ? plan.token : null;
  stamp.role = plan ? plan.role : null;
  stamp.socket = plan ? plan.socket : null;
  stamp.laneId = plan ? plan.laneId : null;
  stamp.slotError = plan ? plan.slotError : null;
  stamp.disrupted = !!(plan && plan.disrupted);
  stamp.coast = !!(plan && plan.coast);
  stamp.fireAuthorized = !!(plan && plan.fireAuthorized);
  stamp.morphAborted = !!(plan && plan.morphAborted);
  stamp.committedPeak = inspect ? inspect.committedPeak : 0;
  stamp.rejoinTick = plan && plan.rejoinTick != null ? plan.rejoinTick : null;
  stamp.cycle = inspect ? inspect.cycle : 0;
}

function applyChoreographyFireWindow(liveStack, decision) {
  const director = liveStack && liveStack.maneuver && liveStack.maneuver.squadFrames;
  if (!director || !decision) return;
  const plan = director.planFor(decision.entityId);
  if (!plan || !decision.combatDoctrine) return;
  const doctrine = decision.combatDoctrine;
  if (!Object.isFrozen(doctrine)) {
    doctrine.fireWindow = decision.enemyMind
      ? doctrine.fireWindow && !!plan.fireAuthorized : !!plan.fireAuthorized;
    return;
  }
  decision.combatDoctrine = { ...doctrine, fireWindow: decision.enemyMind
    ? doctrine.fireWindow && !!plan.fireAuthorized : !!plan.fireAuthorized };
}

function applySquadTokenFireGate(liveStack, state, shipLikeList = indexedShipLikeScan(state)) {
  const director = liveStack && liveStack.maneuver && liveStack.maneuver.squadFrames;
  if (!director || director.activeSquadCount() === 0) return;
  const list = shipLikeList;
  if (!list || !list.length) return;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    if (!recipeIdFromEntity(entity)) continue;
    const plan = director.planFor(entity.id);
    const intent = entity.data && entity.data.intent;
    if (!intent) continue;
    stampChoreography(entity, plan, director);
    if (plan && plan.fireAuthorized === false && intent.fire) {
      clearAIFiringIntent(intent, 'squad_token');
    }
  }
}
