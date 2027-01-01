import { finite } from '../core/math.js';
import { bondedGuardPost } from '../combat/bondedClaim.js';
import { createEnemyMindPort } from '../ai/enemyMind/port.js';
import { enemyMindAllowsFire, SPECIALIST_DOCTRINES } from '../ai/enemyMind/adapter.js';
import { nemesisFireAllowed } from '../ai/nemesisTactics.js';
import {
  guardCapitalBossActionPort,
  shapeCapitalBossManeuverRequest,
  applyCapitalBossFireGate,
  capitalScoreControls,
  capitalBossOrder,
} from '../ai/capitalBossOrders.js';
import { AIInspectionEndpoint } from '../ai/inspection.js';
import { captureTacticalRuntime, restoreTacticalRuntime } from '../ai/tacticalRuntimeSave.js';
import { adventureManeuverFor, coreActionPort } from '../ai/core/actions.js';
import { letGoRoute } from './foundryEndings.js';
import { activeFoundryHall } from './foundryHallRuntime.js';
import { entityIndexLane } from '../core/entityIndexRead.js';
import { queryStepCraft } from '../core/spatialQuery.js';
import { dressingBlocksManeuver } from '../core/physicalObstacleQuery.js';
import { activeSwarmSpaceLevel, spaceCapitalLeg } from './swarmSpaceLevelRuntime.js';
import { spaceLevelRoute } from '../data/swarmSpaceLevels.js';
import { foundryBoxApproach, foundryBoxBlocks, foundryGateApproach, foundryGatehouseBay, foundryHallRoute } from '../data/foundryHall.js';
import { lagrangeOpeningOrbit, lagrangeStarFlee } from './lagrangeCrucible.js';
import { foundryCapitalSeat, foundryGateHold, foundryParkingLine, foundryPressApproachPoint } from './foundryGate.js';
import { shapeLevelTransitRequest } from '../ai/levelTransit.js';
import { kilnbackDecision } from '../ai/kilnback.js';
import { palletJackDecision } from '../ai/palletJack.js';
import { raiderRoundsSteel, raiderSteelApproach } from '../ai/raiderApproach.js';
import { crossingRecipe } from '../ai/core/geometry.js';
import {
  ManeuverKind,
  NORMALIZED_THRUSTER_REQUEST_FLAG,
  wrapAngle,
} from '../ai/contracts.js';
import {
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
  notePilotAttachment,
  isDoctrineFirePhase,
  isHostileForAI,
  openingRaidRaider,
} from '../ai/engagementAuthority.js';
import { hullIdFromEntity } from '../data/flightFeelEnvelopes.js';
import { SHIP_BY_ID } from '../data/ships.js';
import { recipeIdFromEntity } from '../ai/squadFrame.js';
import { cohortRecipeFromEntity } from '../ai/fodderCohort.js';
import { activityClassificationCurrent, ensureActivityClassified, entityNeedsAiThink } from '../world/activityRuntime.js';
import { getSimStepProfiler, nowNs } from '../core/simStepProfiler.js';
import { indexedShipLikeScan, entityIndexVersion } from '../world/livingWorldViews.js';
import { createCombatEffects, applySpecialistTools, applyHeldSpecialistVerb } from '../ai/core/effects.js';
import { BODY_LAUNCH, bodyLaunchStep, bodyLauncherWeaponId,
  isBodyLauncherEnemy, specialistPlanForEntity } from '../ai/specialistPlans.js';
import {
  noteShoveTumble,
  shovePanicBreakActivity,
  shovePanicLive,
} from '../ai/shovePanic.js';
import { noteVentPress, stepVentPressRestores, VENT_PRESS_RADIUS_WU } from '../ai/ventPress.js';
import { swarmSpecialistKind } from '../data/swarmSpecialists.js';
import {
  ENEMY_DOCTRINE_OVERRIDES,
  MISSION_TAG_BOSS_DOCTRINE,
} from '../data/combatDefs.js';
import { ENEMY_TYPES, isEliteCombatant } from '../data/enemies.js';
import { SWARM_RULESET } from '../data/swarmMode.js';
import { CombatDoctrineId, normalizeCombatDoctrineId } from '../data/aiPhaseTable.js';
import { stepEgressExits } from '../ai/egressExit.js';
import { setThrusterHealth, isDynamicPhysicsBodyEntity, queuePhysicsImpulse, shouldSyncPhysicsBodyEntity } from '../core/physicsAuthority.js';
import { recordImpulseProvenance } from '../combat/impulseKernel.js';
import { readRuntimeTumbleStatus } from '../combat/tumbleStatus.js';
import { MOVING_BODY_MIN_SPEED, planarBodyRadius, rankIncomingBodyThreat } from '../ai/reflexes.js';
import { isCounterplayOwned, rebindCounterplayCast } from '../ai/counterplay/live.js';
import { AICoreBrain, FighterCast, autoSquadKeyFor } from '../ai/core/brain.js';
import { bindPlayerAwareness, updatePlayerAwareness } from '../ai/playerAwareness.js';
import { updateAdventureSenses } from '../ai/adventureSenses.js';
import { foundryUnderWay } from './swarmSafety.js';
import { LOOSE_TAG, queryLane, queryTagged, queryTagMembers, queryVersion, tagVersionKey } from '../core/entityQuery.js';
import { COUNTERPLAY_CAST, placeCounterplayAdventure, clearCounterplayAdventure } from '../ai/counterplay/adventure.js';

// Set when this module body runs. The doctrine arena must stay false.
globalThis.__SF_TACTICAL_AI_EVALUATED__ = true;

const OWNERSHIP_REFRESH_TICKS = 3;
const INCOMING_MASS_CUE_TICKS = 24;
const massWarnings = new WeakMap();
const _incomingMassScratch = [];
const _launcherShipScratch = [];
const _sameOccupant = (state, e) => { const cur = state?.entities?.get?.(e?.id); return !cur || cur === e; };
const INCOMING_MASS_MIN_SPEED_SQ = MOVING_BODY_MIN_SPEED * MOVING_BODY_MIN_SPEED;

/** Runs even while the NPC think brain is quiet: a thrown body can still reach the player. */
export function emitIncomingMassCue(state, bus) {
  const player = state.entities?.get(state.playerId);
  if (state.mode !== 'flight' || !player?.pos || player.alive === false || !bus?.emit) {
    massWarnings.delete(state);
    return;
  }
  const playerR = planarBodyRadius(player, 16);
  let threat = null;
  // The nearest threat wins and ids break a tie, so the order of the bodies does not matter.
  for (const body of queryTagMembers(state, LOOSE_TAG, _incomingMassScratch)) {
    // Exclude whole projectile volleys before sampling motion.
    const type = body?.type;
    if (!body || body === player || type === 'projectile' || type === 'pickup' || type === 'fieldEmitter') continue;
    const v = body.vel;
    if (!v) continue;
    const x = v.x, z = v.z;
    if (!(x * x + z * z >= INCOMING_MASS_MIN_SPEED_SQ)
        || !body.alive || body.collides === false || !body.pos) continue;
    // Most fast bodies are piloted. Only a genuine contender for the
    // warning needs its dynamic-body spec and recycled-id check.
    let tumbling = false;
    if (type === 'ship' || type === 'drone') {
      const runtime = state.combat?.entities?.[body.id];
      tumbling = body.id != null && readRuntimeTumbleStatus(runtime) !== null;
      if (!tumbling && runtime?.capabilities?.drive !== false) continue;
    }
    const candidate = rankIncomingBodyThreat(player, body, playerR, threat);
    if (candidate !== threat && (tumbling || isDynamicPhysicsBodyEntity(body)) && shouldSyncPhysicsBodyEntity(body)
        && _sameOccupant(state, body)) threat = candidate;
  }
  if (!threat) {
    massWarnings.delete(state);
    return;
  }
  // Re-evaluate every step, but refresh a continuous warning with six ticks
  // of overlap. HUD and effects follow the live body, even between events.
  const body = state.entities.get(threat.bodyId);
  const active = massWarnings.get(state);
  const tick = state.tick;
  if (active && active.body === body && active.generation === body?.occupantGeneration
      && active.player === player && active.last <= tick && tick <= active.last + 1
      && tick < active.refresh) {
    active.last = tick;
    return;
  }
  massWarnings.set(state, { player, body, generation: body?.occupantGeneration,
    last: tick, refresh: tick + INCOMING_MASS_CUE_TICKS - 6 });
  // Targetless anchors the effect to the mass while warning the pilot.
  bus.emit('ai:telegraph', { entityId: threat.bodyId, kind: 'engine_flare',
    phase: 'incoming_mass', durationTicks: INCOMING_MASS_CUE_TICKS, tick });
}

/** Same execution seam on decision and cached-decision ticks; no direct physics writes. */
export function stepHostileBodyLaunches(state, bus, runtime, doctrineRuntime, cast = null) {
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
  // rides the shipLike lane the index already maintains; the fallback queries the same
  // ship-like domain (map order, as the old entities walk) with the same predicate.
  const launcherRows = entityIndexLane(state, 'shipLike')
    || queryLane(state, 'shipLike', _launcherShipScratch,
      state.entities && typeof state.entities.values === 'function' ? 'map' : 'list');
  for (const enemy of launcherRows) {
    if (!isBodyLauncherEnemy(enemy) || enemy.id === player.id || !_sameOccupant(state, enemy)
      || !isHostileForAI(state, enemy, player)
      || (cast ? cast.excluded.has(enemy) : isCounterplayOwned(enemy, state))) continue;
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
export function shapeHeavyManeuverRequest(request, state, actor = null) {
  if (!request?.forceLocal || request.brake || !HEAVY_TURN_MANEUVERS.has(request.kind)) return request;
  const entity = actor && actor.id === request.entityId ? actor : entityForManeuver(state, request.entityId);
  const motion = heavyMotionForEntity(entity);
  if (!motion || finite(request.forceLocal.forward) >= motion.turnCarryForward) return request;
  const rot = finite(entity.rot);
  if (Math.abs(wrapAngle(finite(request.targetHeading, rot) - rot)) < motion.turnStartAngle
      || Math.hypot(finite(entity.vel?.x), finite(entity.vel?.z)) < motion.minTurnSpeed) return request;
  if (!Object.isFrozen(request) && !Object.isFrozen(request.forceLocal)) {
    request.forceLocal.forward = motion.turnCarryForward;
    return request;
  }

  const nextForce = Object.freeze({ ...request.forceLocal, forward: motion.turnCarryForward });
  const next = { ...request, forceLocal: nextForce };
  if (request[NORMALIZED_THRUSTER_REQUEST_FLAG] === true) {
    Object.defineProperty(next, NORMALIZED_THRUSTER_REQUEST_FLAG, { value: true });
  }
  if (Object.isFrozen(request)) Object.freeze(next);
  return next;
}

/**
 * The post-steer shaper the maneuver port runs on the steering motor's live controls between
 * plans (aiPorts setSteeringShaper). The other shapers judge world state the port wrapper
 * re-reads every tick, so when they act the request no longer matches its plan and the motor
 * already stands down; the heavy turn-carry rule judges the controls themselves, so it must see
 * the live turn or a heavy would stop dead and rotate like a turret mid-slot.
 * A capital boss whose score owns its attacks is never steered by the motor (returns null).
 * `steered` is the motor's mutable view.
 */
export function shapeSteeredManeuver(steered, state, actor) {
  if (steered && capitalScoreControls(state, steered.entityId)) return null;
  return shapeHeavyManeuverRequest(steered, state, actor);
}

export { shapeAdventureSenseManeuverRequest } from '../ai/core/actions.js';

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
  const derived = entity.data?.derived;
  const mass = finite(entity.physicsBody?.mass, finite(entity.mass, finite(derived?.operationalMass ?? derived?.mass, NaN)));
  if (mass < HEAVY_MASS_THRESHOLD) return null;
  const hull = SHIP_BY_ID.get(hullIdFromEntity(entity));
  if (!Number.isFinite(mass) && finite(hull?.mass) < HEAVY_MASS_THRESHOLD) return null;
  return hull?.heavyMotion || DEFAULT_HEAVY_MOTION;
}

/**
 * SG-06 simulation-system factory.
 *
 * Default SG-06 tactical AI system. Ports are lazy-bound on first update so registry init order can
 * install helpers.aiManeuver/helpers.aiSensors after this system's init. SG-03 is adapted directly
 * and remains the sole action executor. Missing ports throw before gameplay updates; no intent.fire
 * or velocity fallback exists.
 */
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

export function createTacticalAISystem({
  seed = null,
  config = {},
  authoredEncounter = null,
  sensors = null,
  roster = null,
  maneuver = null,
  encounter = null,
  actionPortFactory = coreActionPort,
} = {}) {
  const runtime = config.runtime && typeof config.runtime === 'object' ? config.runtime : {};
  // The live helm runs every step. Decisions are staggered by hull.
  const productionPortDefaults = sensors == null && roster == null && maneuver == null;
  const defaultRuntime = ('memberBatchSize' in runtime || 'memberBatchTargetTicks' in runtime || 'memberBatchSpreadTicks' in runtime)
    ? {}
    : { memberBatchSize: 3, memberBatchSpreadTicks: 3 };
  const runtimeConfig = {
    ...config,
    runtime: {
      ...defaultRuntime,
      // ENGINE job 6: 10 Hz decisions per hull on a fixed tick cadence (never load-dependent);
      // the plan's steering goal is flown by the steering motor every other tick so thrust stays
      // continuous.
      decisionIntervalTicks: productionPortDefaults ? 6 : 1,
      ...runtime,
    },
    trace: config.trace === undefined ? defaultTraceConfig() : config.trace,
    freezeResults: false,
    // FOUNDRY-HALL-1: production hulls route through a closed level's partition gaps.
    maneuver: {
      resolveFormationSelf: entityId => ctxRef?.state?.entities?.get(entityId),
      ...config.maneuver,
      ...(productionPortDefaults ? { levelRoute, levelBox, levelApproach, levelBypass } : {}),
    },
  };
  // A last-stand order can move the same ship from the pack to squad steering.
  // Both planners need the door before committing a pass. Use only the contact
  // the ship already sees, never a hidden pilot's live position.
  const approachScratch = { x: 0, z: 0 };
  // `rope` asks whether a Raider should hold its rope warning, which only round nine's do.
  function levelApproach(self, target, out = approachScratch, rope = false) {
    const live = ctxRef?.state;
    if (!live || !(live.run?.wave > 1) || target.id !== live.playerId || !target.visible) return false;
    const hall = activeFoundryHall(live);
    const raider = raiderRoundsSteel(live, self);
    if (rope && !raider) return false;
    return foundryGateApproach(hall, self.pos.x, self.pos.z,
      target.pos.x, target.pos.z, out, self.radius, true)
      || (!!raider && raiderSteelApproach(hall, raider, self, target, live.tick, out));
  }
  // The live run's closed level, if it has one: a pursuer whose straight line to its goal runs
  // into a partition steers for the gap that makes the shortest path (pure geometry, no RNG).
  function levelRoute(fromX, fromZ, toX, toZ, out, actor, searching) {
    const live = ctxRef && ctxRef.state;
    if (!live) return false;
    // It has been let go at the end of a staged Foundry round: away from the pilot, and never round a wall to him.
    if (actor?.data?.letGo) return letGoRoute(live, actor, out);
    // Round four's two rivers cross the start press on their way in, while the pilot is near it.
    if (actor && live.run?.wave === 4 && foundryPressApproachPoint(live, actor, out)) return true;
    const space = activeSwarmSpaceLevel(live);
    // Lagrange opens with two of them riding round its star. Later, everyone who can read the room gets clear
    // of it while it swells. A dart never could.
    if (space?.vortex && actor && (lagrangeOpeningOrbit(live, space, actor, out)
      || (actor.data?.lootTableId !== 'detonator_dart' && lagrangeStarFlee(live, space, fromX, fromZ, out)))) return true;
    const hall = activeFoundryHall(live);
    // A ship in the gatehouse leaves by its door before it looks for anyone: the shed hides the pilot
    // from it, and one that circles a lost fix in there never comes out.
    if (searching && !(hall && foundryGatehouseBay(hall, fromX, fromZ))) return false;
    if (space) return spaceLevelRoute(space, fromX, fromZ, toX, toZ, out);
    const crossing = actor?.data?.openingCrossing;
    // The inbound pack can take the short route to its assigned passage.
    // Yield to ordinary approach and tell logic on contact or a changed course.
    if (hall && crossing && live.run?.wave === 1 && live.simTime < crossing.until) {
      const player = live.entities.get(live.playerId);
      if (foundryUnderWay(player) && player.pos.x === toX && player.pos.z === toZ
        // Start the turn back toward the pilot one second before the
        // waypoint. Flying through the bend at full speed overshoots
        // the north passage while the pilot is still rounding it.
        && Math.hypot(crossing.x - fromX, crossing.z - fromZ) > (actor.maxSpeed || 0)
        && Math.hypot(toX - fromX, toZ - fromZ) > 225
        && (crossing.x - toX) * player.vel.x + (crossing.z - toZ) * player.vel.z > 0) {
        out.x = crossing.x;
        out.z = crossing.z;
        return true;
      }
    }
    if (!hall) return false;
    if (actor && !searching && foundryGateApproach(hall, fromX, fromZ, toX, toZ, out,
      actor.radius, false, live.run?.wave > 1)) return true;
    return foundryHallRoute(hall, fromX, fromZ, toX, toZ, out);
  }
  // A closed level's fixed piece by id: its axis-aligned footprint (shared scratch, read at once).
  const levelBoxScratch = { x: 0, z: 0, hx: 0, hz: 0 };
  function levelBox(id, self, recovering, matching) {
    const live = ctxRef && ctxRef.state;
    const entity = live && live.entities && id != null ? live.entities.get(id) : null;
    // A zero-g level's authored hull writes the same axis-aligned footprint contract under
    // `levelSolidBox`; the steering path does not care which room produced it.
    const box = entity && entity.data && (entity.data.foundryHallBox || entity.data.levelSolidBox);
    // False invalidates a stale contact. Null means the shape is a normal disc.
    // Solid dressing can own a live collider outside the entity roster.
    if (live?.entities && id != null && !entity) {
      return dressingBlocksManeuver(live, id, self, recovering, matching) ? null : false;
    }
    if (entity && (entity.alive === false || entity.collides === false)) return false;
    if (!box || !entity.pos) return null;
    levelBoxScratch.x = entity.pos.x;
    levelBoxScratch.z = entity.pos.z;
    levelBoxScratch.hx = box.hx;
    levelBoxScratch.hz = box.hz;
    return levelBoxScratch;
  }
  // A hunter may be avoiding a wreck, yet its proposed sidestep can land
  // inside the machine behind that wreck. Fly the corner of the steel
  // that blocks both the sidestep and the approach to the visible pilot.
  function levelBypass(self, target, obstacle, contacts, out) {
    const live = ctxRef?.state;
    if (!live || !(live.run?.wave > 1) || target.id !== live.playerId || !activeFoundryHall(live)) return false;
    const { x, z } = self.pos;
    const pad = self.radius + 3;
    let piece = live.entities.get(obstacle.id);
    if (piece?.data?.foundryHallPiece !== 'obstacle' || piece.data.roomDynamic) {
      const blocked = blockingBox(x, z, pad, contacts, out);
      if (!blocked) return false;
      piece = live.entities.get(blocked.id);
      if (piece?.data?.foundryHallPiece !== 'obstacle' || piece.data.roomDynamic) return false;
    }
    const box = levelBox(piece.id);
    if (!box || !foundryBoxApproach(box, box.x, box.z, x - box.x, z - box.z,
      target.pos.x - box.x, target.pos.z - box.z, approachScratch, pad)) return false;
    // If a neighbour seals that corner, try the other end of the same
    // face. Use only the fixed pieces in the existing contact list.
    const cx = box.x, cz = box.z;
    const alongZ = Math.abs(x - cx) - box.hx > Math.abs(z - cz) - box.hz;
    if (blockingBox(x, z, pad, contacts, approachScratch)) {
      if (alongZ) approachScratch.z = 2 * cz - approachScratch.z;
      else approachScratch.x = 2 * cx - approachScratch.x;
      if (blockingBox(x, z, pad, contacts, approachScratch)) return false;
    }
    out.x = approachScratch.x;
    out.z = approachScratch.z;
    return true;
  }
  function blockingBox(x, z, pad, contacts, point) {
    for (let i = 0; i < contacts.length; i++) {
      const b = levelBox(contacts[i].id);
      if (!b) continue;
      const dx = x - b.x, dz = z - b.z;
      // Even at contact, a hull may skim a face or steer away from it.
      const margin = Math.min(pad, Math.max(0, Math.abs(dx) - b.hx, Math.abs(dz) - b.hz));
      if (foundryBoxBlocks(dx, dz, point.x - b.x, point.z - b.z,
        b.hx + margin, b.hz + margin)) return contacts[i];
    }
    return null;
  }
  // The gatehouse hold in a closed level (src/systems/foundryGate.js).
  function levelHold(entity, out) {
    const live = ctxRef && ctxRef.state;
    return live ? bondedGuardPost(live, entity, out) || foundryGateHold(live, entity, out, ctxRef.bus) : false;
  }
  // A pack ship that works a tool instead of a gun (the Tug's load).
  function workTool(entity, state, tick) { applySpecialistTools(entity, state, null, tick, ctxRef); }
  function levelLine(entity, pilot, ready, out) {
    const live = ctxRef && ctxRef.state;
    if (!live) return false;
    // A pilot tight against the back wall can have no valid parking stands.
    // Keep the dive in approach until the same route used by steering opens up.
    return foundryGateApproach(activeFoundryHall(live), entity.pos.x, entity.pos.z,
      pilot.pos.x, pilot.pos.z, out, entity.radius, false, live.run?.wave > 1)
      || foundryParkingLine(live, entity, pilot, ready, out);
  }
  let brain = null;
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
  const restoredDecisionLives = new Map();
  const effects = createCombatEffects({
    committedLaneFireHeld, applyChoreographyFireWindow, applyEngagementPosture, applyTurretEdgeEffects,
    applyMindAwareFiringIntent, applyNemesisFireGate, applyShovePanicFireGate, applyEliteChargeTell,
  });
  const bodyLaunchRt = new Map();
  // Vent press call cooldown (src/ai/ventPress.js): transient, reset with the runtime, never saved.
  const ventPressRt = { lastCallAt: -Infinity };
  const lifecycleUnsubscribes = [];
  const decisionIntervalTicks = runtimeDecisionInterval(runtimeConfig);
  let quietLatch = null;
  const castKey = tagVersionKey(COUNTERPLAY_CAST);
  const caseMembers = [];
  let counterplayBindingVersion = -1;
  const cast = new FighterCast();
  const flights = { squads: formationIndex(false), cohorts: formationIndex(true), roster: [] };
  function transferFighter(entity, firstRole = null) {
    // A v1 save can have this same pilot in a squad that has since moved onto pack rows.
    // Drop its old squad bindings before the row advances, retaining only a verified phase.
    if (firstRole) {
      if (!brain?.entitySquad.has(entity.id)) return;
      const same = restoredDecisionLives.get(entity.id) === entity
        && brain.combatDoctrine.byEntity.get(entity.id)?.doctrineId === firstRole.doctrineId;
      brain.forgetEntity(entity.id, same);
      restoredDecisionLives.delete(entity.id);
      return;
    }
    brain?.release(entity, ctxRef.state);
    invalidateEntity(entity.id);
    bodyLaunchRt.delete(entity.id);
    restoredDecisionLives.delete(entity.id);
  }
  const packCtx = {
    bus: null, roomClosed: () => !!activeFoundryHall(ctxRef?.state), roomWalled: () => !!activeFoundryHall(ctxRef?.state)?.walls, levelRoute, levelHold, levelLine, workTool, publishDoctrine, shapeCapitalMotion, refreshFire: effects.fire, sensors: null, doctrines: null, restoredFighters: null,
    isLineDart: e => ctxRef?.registry?.get?.('impulseCharges')?.isLineDart?.(e),
  };

  const turn = {
    ctx: null, dt: 0, ships: null, pilot: productionPortDefaults ? packCtx : null,
    shapeOrder(decision, due) {
      const order = kilnbackDecision(decision, this.ctx.state);
      return due || decisionIntervalTicks === 1 ? order : palletJackDecision(order, this.ctx.state);
    },
    prepare(state, tick, owner) {
      if (cast.hasCohorts) markCheapCohortMembers(state, cast.formationShips);
      stampManeuverIdentities(state, cast.squadShips, cast.rows);
      if (cast.temporaryOrders.length) {
        stepShovePanicRestores(state, cast.temporaryOrders);
        stepVentPressRestores(state, cast.temporaryOrders);
      }
      assignAutoSquadRecipes(state, cast.formationShips, owner.seed, flights);
    },
  };

  // One cue ledger and fire gate for pack and squad decisions.
  function publishDoctrine(decision, entity, state, tick, brainOwner) {
    const doctrine = effects.publish(decision, entity, state, tick, brainOwner ?? brain, ctxRef);
    // Scripted squads carry arbitrary tools. On a motor row the Jackal, Ghost, Anchor and Warden carry one each.
    if (brainOwner || doctrine?.doctrineId === CombatDoctrineId.MINE_LAYER_WAKE || specialistPlanForEntity(entity)) {
      applySpecialistTools(entity, state, doctrine, tick, ctxRef);
    }
  }

  function ensureBrain(state) {
    if (brain) return brain;
    if (!ctxRef) throw new Error('tacticalAI used before init');
    const helpers = ctxRef.helpers || (ctxRef.helpers = {});
    const baseManeuver = maneuver || helpers.aiManeuver;
    const ports = {
      sensors: sensors || helpers.aiSensors,
      roster: productionPortDefaults ? helpers.aiRoster
        : counterplayFreeRoster(roster || helpers.aiRoster, () => ctxRef.state),
      maneuver: heavyAwareManeuverPort(baseManeuver, () => ctxRef && ctxRef.state),
      encounter: encounter || helpers.aiEncounter || null,
      actions: guardCapitalBossActionPort(actionPortFactory(ctxRef), () => ctxRef.state),
    };
    // Injected-port fixtures keep their legacy behavior unless explicitly enabled. Production
    // opts in; config.enemyMind.enabled=false is an exact no-RNG-draw rollback switch.
    // The brain's far rule (hulls beyond 1200 WU of the pilot decide at 5 Hz) reads the pilot's
    // position through this port.
    ports.farOrigin = () => {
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
    brain = new AICoreBrain({
      cast, flights,
      seed: seed ?? state?.meta?.seed ?? 1,
      ports,
      config: runtimeConfig,
      shapeBehavior: (behavior, entityId) => shapeIntroDartApproach(
        palletJackDecision(behavior, state, entityId), state, entityId,
      ),
    });
    bindHullResolver(brain);
    if (productionPortDefaults) helpers.aiCore = brain;
    packCtx.doctrines = brain.combatDoctrine;
    inspection = new AIInspectionEndpoint(brain);
    return brain;
  }

  const capitalLegPoint = { x: 0, z: 0, speed: Infinity };
  function shapeCapitalMotion(request, state, actor) {
    const shaped = shapeCapitalBossManeuverRequest(shapeHeavyManeuverRequest(request, state, actor), state);
    if (actor?.data?.missionTag === 'capital_boss' && state
      && (foundryCapitalSeat(state, actor, capitalLegPoint) || spaceCapitalLeg(state, actor, capitalLegPoint))) {
      return shapeLevelTransitRequest(shaped, state, actor, capitalLegPoint);
    }
    return shaped;
  }
  function heavyAwareManeuverPort(basePort, stateProvider) {
    if (!basePort || typeof basePort.request !== 'function') return basePort;
    // LEAN-SIM A2: the steering motor's live controls pass the same heavy rule (flag off: unused).
    if (typeof basePort.setSteeringShaper === 'function') basePort.setSteeringShaper(shapeSteeredManeuver);
    return {
      request(request, frame, producer = 'ai') {
        const state = typeof stateProvider === 'function' ? stateProvider() : null;
        const actor = entityForManeuver(state, request && request.entityId);
        const sensorPort = sensors || ctxRef?.helpers?.aiSensors;
        const view = frame ?? (actor?.data?.nemesis && brain?.lastTick === state.tick
          ? brain.turnFrames?.get(actor.id) : null);
        const informed = adventureManeuverFor(request, state, actor, sensorPort, view);
        return basePort.request(shapeCapitalMotion(informed, state, actor), producer);
      },
    };
  }

  const hullHint = { hullId: null, flightClass: null };
  function bindHullResolver(brainOwner) {
    if (!brainOwner || !brainOwner.maneuver) return;
    brainOwner.maneuver.resolveHull = (entityId) => {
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
    const brainOwner = ensureBrain(ctxRef && ctxRef.state);
    if (!inspection || !brainOwner) return Object.freeze({ version: 1, ok: false, error: { code: 'AI_NOT_INITIALIZED' } });
    return inspection.handle(request);
  }

  function resetRuntime() {
    if (ctxRef?.state) massWarnings.delete(ctxRef.state);
    bodyLaunchRt.clear();
    ventPressRt.lastCallAt = -Infinity;
    effects.reset();
    if (brain && ctxRef?.helpers?.aiCore === brain) delete ctxRef.helpers.aiCore;
    brain = null;
    inspection = null;
    lastDecisionTick = -Infinity;
    lastOwnershipRefreshTick = -Infinity;
    restoredDecisionLives.clear();
    quietLatch = null;
    counterplayBindingVersion = -1;
    caseMembers.length = 0;
    cast.reset();
    resetFlights(flights);
    packCtx.doctrines = null;
    packCtx.restoredFighters = null;
    resetFirstSessionAttackerOwnership(ctxRef && ctxRef.state);
  }

  function restoreRuntime(payload) {
    resetRuntime();
    // The restored world is the run this system now serves, whatever its runtime payload holds.
    if (ctxRef?.state) servedRunMeta = ctxRef.state.meta || null;
    if (!payload?.tacticalAI || !ctxRef?.state) return;
    const state = ctxRef.state;
    const brainOwner = ensureBrain(state);
    const saved = restoreTacticalRuntime(brainOwner, state, payload.tacticalAI, payload.tacticalAIEntityBindings);
    if (!saved) { resetRuntime(); return; }
    lastDecisionTick = saved.lastDecisionTick;
    lastOwnershipRefreshTick = saved.lastOwnershipRefreshTick;
    packCtx.restoredFighters = saved.fighters;
    for (const [id, pilot] of saved.fighters) {
      const order = brainOwner.combatDoctrine.byEntity.get(id);
      const cue = order?.telegraph;
      if (cue && order.targetId === pilot.targetId && Number.isFinite(order.aimCommitBearing)
        && order.aimCommitUntilTick > state.tick && cue.startedTick <= state.tick
        && cue.startedTick + cue.durationTicks > state.tick) {
        effects.restoreCue(state.entities.get(id), cue);
      }
    }
    for (const decision of brainOwner.lastResult?.decisions || []) {
      const entity = state.entities.get(decision.entityId);
      if (entity) restoredDecisionLives.set(entity.id, entity);
      // The DTO preserves cognition but cold presentation has no prior warning.
      // Re-owe only a still-live committed announce on the canonically rebound
      // bodies. Saved decisions are value copies: latch the doctrine owner's
      // actual telegraph object so the next decision can recognize its debt.
      const record = brainOwner.combatDoctrine?.byEntity.get(decision.entityId);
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
        effects.restoreCue(entity, cue);
      }
    }
    for (const [id, row] of saved.bodyLaunches) {
      const actor = state.entities.get(id);
      if (actor) bodyLaunchRt.set(id, { ...row, actor });
    }
    refreshFirstSessionAttackerOwnership(state, brainOwner.lastResult?.decisions, false);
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
    if (brain && typeof brain.forgetEntity === 'function') brain.forgetEntity(entityId);
  }

  function lifecycleEntityId(payload) {
    return payload && typeof payload === 'object'
      ? (payload.id ?? payload.entityId)
      : payload;
  }

  function invalidateLifecycleEntity(payload) {
    const id = lifecycleEntityId(payload);
    cast.invalidate(payload?.entity ?? ctxRef.state.entities?.get(id));
    invalidateEntity(id);
  }

  function invalidateDestroyedLifecycleEntity(payload) {
    const entityId = lifecycleEntityId(payload);
    if (entityId == null) return;
    const state = ctxRef && ctxRef.state;
    const live = state && state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(entityId)
      : null;
    if (live && live.alive !== false) return;
    cast.invalidate(live);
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

  /**
   * Vent press (src/ai/ventPress.js): the pilot's forced heat vent is the one receipt; the nearest
   * engaged crews tighten their band for the window and the nearest calls it. One gather per vent.
   */
  function handleVentPress(payload) {
    const state = ctxRef && ctxRef.state;
    if (!state || !payload || payload.phase !== 'start' || payload.ownerId !== state.playerId) return;
    const player = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(state.playerId) : null;
    if (!player) return;
    noteVentPress(state, payload, {
      candidates: queryStepCraft(state, player.pos, VENT_PRESS_RADIUS_WU, []),
      isHostile: (e) => isHostileForAI(state, e, player),
      skip: (e) => isCounterplayOwned(e, state),
      bus: ctxRef.bus,
      helpers: ctxRef.helpers,
      runtime: ventPressRt,
    });
  }


  return {
    name: 'tacticalAI',
    // captureTacticalRuntime already owns the complete, bounded data tree.
    saveSnapshotOwned: true,

    init(ctx) {
      detachLifecycleListeners();
      resetRuntime();
      ctxRef = ctx;
      const helpers = ctx.helpers || (ctx.helpers = {});
      if (productionPortDefaults) helpers.aiFighterCast = cast;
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
        listenLifecycle(ctx.bus, 'tether:attached', receipt => {
          notePilotAttachment(ctx.state, receipt);
          if (receipt?.actorId === ctx.state.playerId) cast.invalidate(ctx.state.entities.get(receipt.targetId));
        });
        listenLifecycle(ctx.bus, 'tether:broken', receipt => cast.invalidate(ctx.state.entities.get(receipt?.targetId)));
        listenLifecycle(ctx.bus, 'npcjobs:crewResponse', () => { cast.crew = undefined; });
        for (const event of ['ai:senseTransition', 'counterplay:encountered']) {
          listenLifecycle(ctx.bus, event, receipt => cast.invalidate(ctx.state.entities.get(receipt?.entityId)));
        }
        listenLifecycle(ctx.bus, 'entity:spawned', invalidateLifecycleEntity);
        listenLifecycle(ctx.bus, 'entity:destroyed', invalidateDestroyedLifecycleEntity);
        listenLifecycle(ctx.bus, 'combat:tumbled', handleShoveTumble);
        // A hit wakes the victim before its next scheduled decision.
        listenLifecycle(ctx.bus, 'projectile:hit', (payload) => {
          const targetId = payload && typeof payload === 'object' ? payload.targetId : null;
          if (targetId != null && brain && typeof brain.requestThink === 'function') brain.requestThink(targetId);
        });
        // A crew sent to disable a ship has finished its pass whoever knocked the drive out.
        // Re-read the live target next tick, before a distant crew can replay its attack order.
        listenLifecycle(ctx.bus, 'combat:subsystemDisabled', (hit) => {
          if (hit?.subsystemId !== 'subsystem_drive' || hit.targetId == null || !brain?.lastResult) return;
          for (const order of brain.lastResult.decisions) {
            if (order.combatDoctrine?.targetId !== hit.targetId) continue;
            const crew = ctx.state.entities.get(order.entityId);
            if (crew?.data?.ai?.factionPresenceDoctrine?.destroyTarget === false) brain.requestThink(order.entityId);
          }
        });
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
      if (!brain?.lastResult || !ctxRef?.state) return null;
      const bodyLaunches = new Map();
      for (const [id, { actor, ...row }] of bodyLaunchRt) bodyLaunches.set(id, row);
      return captureTacticalRuntime(brain, ctxRef.state, {
        lastDecisionTick, lastOwnershipRefreshTick, lastManeuverRequests: [], bodyLaunches,
      }, packCtx.restoredFighters);
    },

    update(_dt, state) {
      // HITCH-HUNT-2: a tick from a different run never reaches the last run's runtime or memory.
      // On a loaded host the replacement run's opening step can run before its game:new /
      // game:started resets arrive; the old brain then met tick 1 after tick 1885 ("AI tick must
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
      updateAdventureSenses(state, ctxRef && ctxRef.bus, isHostileForAI);
      emitIncomingMassCue(state, ctxRef && ctxRef.bus);
      if (productionPortDefaults) placeCounterplayAdventure(ctxRef);
      const bindingVersion = queryVersion(state, castKey);
      if (bindingVersion < 0 || bindingVersion !== counterplayBindingVersion) {
        queryTagged(state, COUNTERPLAY_CAST, caseMembers);
        if (caseMembers.length) rebindCounterplayCast(state, caseMembers);
        counterplayBindingVersion = bindingVersion;
      }
      if (phOn) { ph.record('tacticalAI.pre', nowNs() - phT); phT = nowNs(); }
      // Version compare first: when this tick's frame is already classified at the current
      // membership versions with nothing queued, ensure is a pure cache hit — skip even its
      // prune/tally refresh. A stale version still pays the full ensure below.
      if (!activityClassificationCurrent(state)) ensureActivityClassified(state);
      if (phOn) { ph.record('tacticalAI.classify', nowNs() - phT); phT = nowNs(); }
      // Quiet latch: no non-player needs AI think → skip cohort stamp, squad/fodder steps, brain
      // update, and maneuver replay. Probe think interest every tick (nextEventAtT / pins can flip
      // without membership). Injected-port fixtures keep every-tick cadence; production quiet
      // Ceres is the latch target. Different angle from held preStep-all-sleeping.
      // Reconcile changed pilots before any consumer borrows this turn's views.
      const allShipLike = indexedShipLikeScan(state);
      const shipLikeList = cast.update(state, allShipLike, productionPortDefaults,
        !!ctxRef.helpers.aiSensors?.liveFramesFor, transferFighter, ctxRef.helpers.npcJobs);
      if (phOn) { ph.record('tacticalAI.cast', nowNs() - phT); phT = nowNs(); }
      const hasCounterplay = cast.counterplay.length > 0;
      // Egress exit bound runs ahead of the quiet latch: a latched-quiet world still owes its
      // fleeing hulls the 960 WU exit, and the pass is cadence-gated and cheap.
      stepEgressExits(state, shipLikeList, ctxRef && ctxRef.bus);
      if (productionPortDefaults) {
        // Staggered sensor turns can leave a tick with no new decisions.
        // A live pack still owes steering and its announced attack or breakaway.
        if (!hasCounterplay && !cast.pack.length && !anyNonPlayerNeedsAiThink(state, shipLikeList)) {
          brain?.releaseAll(state);
          if (!quietLatch) resetFlights(flights);
          bodyLaunchRt.clear();
          quietLatch = {
            armed: true,
            armedTick: Number.isInteger(state && state.tick) ? state.tick : 0,
            membership: entityIndexVersion(state),
          };
          restoredDecisionLives.clear();
          publishTacticalAiQuiet(state, !hasCounterplay);
          return;
        }
        quietLatch = null;
        publishTacticalAiQuiet(state, false);
      } else if (state && state.tacticalAiRuntime) {
        state.tacticalAiRuntime.quietLatched = false;
      }
      const brainOwner = ensureBrain(state);
      const tick = Number.isInteger(state.tick) ? state.tick : brainOwner.lastTick + 1;
      turn.ctx = ctxRef;
      turn.dt = Number.isFinite(_dt) && _dt > 0 ? _dt : 1 / 60;
      turn.ships = shipLikeList;
      packCtx.bus = ctxRef.bus;
      packCtx.sensors = ctxRef.helpers.aiSensors;
      const phasedThink = decisionIntervalTicks > 1;
      const authored = typeof authoredEncounter === 'function'
        ? authoredEncounter(tick, state, ctxRef)
        : (authoredEncounter || {});
      // SF-054: a reinforcement squad that was announced but has not landed is still a committed
      // threat — the director's safety window must see it, so the breather cannot fire while help
      // is inbound on the lane.
      const pendingReinforcements = state && state.aiEncounter && state.aiEncounter.owner
        && Array.isArray(state.aiEncounter.owner.pendingReinforcements)
        ? state.aiEncounter.owner.pendingReinforcements.length : 0;
      const directive = pendingReinforcements > 0
        ? { ...authored, pendingReinforcements }
        : authored;
      const result = brainOwner.update(tick, directive, turn);
      if (phOn) { ph.record('tacticalAI.think', nowNs() - phT); phT = nowNs(); }
      restoredDecisionLives.clear();
      // Under the phased schedule only the members in the brain's due set actually thought this
      // tick — the rest replay their last decision — so the one-shot think verbs below (counter-
      // play, mines, field deploys, fresh choreography plans) run for the due set only, keeping
      // the same per-hull cadence the single think tick gave them.
      const dueMembers = phasedThink ? brainOwner.lastDueMembers : null;
      if (tick - lastOwnershipRefreshTick >= OWNERSHIP_REFRESH_TICKS) {
        refreshFirstSessionAttackerOwnership(state, result.decisions, false);
        lastOwnershipRefreshTick = tick;
      } else {
        maintainFirstSessionAttackerOwnership(state);
      }
      lastDecisionTick = tick;
      for (const decision of result.decisions) {
        const due = dueMembers == null || dueMembers.has(decision.entityId);
        const entity = state.entities.get(decision.entityId);
        if (!due) {
          // Off-slot members take the same light lane the inter-think ticks ran through
          // effects.fire: the firing intent is revalidated against the live
          // entity — a dead target's volley still revokes at 60 Hz — and nothing else runs,
          // because everything below is a think-tick effect for this member.
          if (entity && entityNeedsAiThink(entity, state) === false) continue;
          if (cast.excluded.has(entity)) continue;
          effects.fire(decision, entity, state, tick, ctxRef?.bus);
          continue;
        }
        publishDoctrine(decision, entity, state, tick, brainOwner);
      }
      applyHeldSpecialistVerb(cast, state, tick, ctxRef);
      driveFormationMembers(brainOwner, state, tick, flights.squads, result.decisions, dueMembers);
      driveFormationMembers(brainOwner, state, tick, flights.cohorts);
      applySquadTokenFireGate(brainOwner, flights.squads.members);
      // Runs after the mind veto and the Nemesis denial gate: those vetoes still close fire, and a
      // score-owned capital/wing must not double-fire its authored attacks through stock intent.
      applyCapitalBossFireGate(state, shipLikeList, clearAIFiringIntent);
      stepHostileBodyLaunches(state, ctxRef.bus, bodyLaunchRt, brainOwner.combatDoctrine, cast);
      if (phOn) ph.record('tacticalAI.apply', nowNs() - phT);
    },

    inspect(query = {}) {
      if (!brain) return null;
      return brain.inspect(query);
    },

    handleAgentRequest(request = {}) {
      if (!ctxRef) return Object.freeze({ version: 1, ok: false, error: { code: 'AI_NOT_INITIALIZED' } });
      return handleInspection(request);
    },

    requestThink(id) { brain?.requestThink(id); },
    nextDecisionTick(id, earliest) { return ensureBrain(ctxRef.state).nextDecisionTick(id, earliest); },
    get brain() { return brain; },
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
export function committedLaneFireHeld(entity, decision, state, brainOwner) {
  const data = entity && entity.data;
  if (!data) return null;
  const ai = data.ai;
  const now = Number.isFinite(state && state.simTime) ? state.simTime
    : (Number.isFinite(state && state.tick) ? state.tick / 60 : 0);
  const arrivalHoldUntil = Number(ai && ai.arrivalHoldUntil);
  if (Number.isFinite(arrivalHoldUntil) && now < arrivalHoldUntil) return 'arrival_hold';
  const director = brainOwner && brainOwner.maneuver && brainOwner.maneuver.squadFrames;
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
 * firing decision AND on cached decisions (effects.fire) so a skipped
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


function defaultTraceConfig() {
  const isNode = typeof process !== 'undefined' && !!(process.versions && process.versions.node);
  return isNode
    ? { enabled: true, layers: ['behavior'], capacity: 512 }
    : { enabled: false };
}

export function markCheapCohortMembers(state, shipLikeList = indexedShipLikeScan(state)) {
  const list = shipLikeList;
  if (!list || !list.length) return;
  for (let i = 0; i < list.length; i++) {
    const entity = list[i];
    const ai = entity.data && entity.data.ai;
    if (!ai) continue;
    // Only a Swarm pack takes a stamped hull back and flies it. Elsewhere the stamp took called
    // reinforcements and authored fodder off the roster, and they drifted beside the pilot unflown.
    if (entity.data.runCohort !== 'survival') continue;
    // A role-problem hull (support screen, anchor, disruptor, elite ace) and a specialist's
    // verb (warden guard link, anchor snare, jackal wake) run on the tactical brain. The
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
 * — the one channel the tactical brain reads. Authority rules:
 *   - a hull whose doctrine was set by anyone OTHER than the stock enemy def (encounter script,
 *     ACE loadout, spawn option) keeps its assignment; only a stock stamp is upgraded;
 *   - `ai.identityStock === true` opts the hull out entirely (spawn-level authoring control;
 *     the duel audit's A/B arm uses it to reproduce the pre-identity baseline);
 *   - a CAPITAL_BOSSES mission tag (data.missionTag) outranks the archetype override, so the
 *     bruiser-brawler hulk of `capital_boss` still choreographs as a capital.
 * Idempotent per tick and deterministic: the same entity data always resolves the same doctrine.
 */
export function stampManeuverIdentities(state, shipLikeList = indexedShipLikeScan(state), rows = null) {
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
    // The stock upgrade belongs to this admission. A later external
    // doctrine change still needs to revoke the held order.
    const row = rows?.get(entity);
    if (row) {
      row.doctrine = wanted;
      row.dirty = true;
    }
    stamped += 1;
  }
  return stamped;
}

// Group order follows first admission. The steering view keeps the original interleaved
// ship order, so two flights sharing a lane still issue their requests in the same order.
function formationIndex(cohort) {
  return { cohort, byId: new Map(), groups: [], members: [] };
}

function resetFlights({ squads, cohorts, roster }, keepRoster = false) {
  if (!keepRoster) roster.length = 0;
  squads.byId.clear();
  cohorts.byId.clear();
  squads.members.length = cohorts.members.length = 0;
  squads.groups.length = cohorts.groups.length = 0;
}

function addFormationMember(index, state, entity) {
  const recipeId = index.cohort ? cohortRecipeFromEntity(entity) : recipeIdFromEntity(entity);
  if (!recipeId) return;
  const ai = entity.data.ai;
  const id = String(index.cohort ? ai.squadId || ai.cohortId || recipeId
    : ai.squadFrameId || ai.squadId || ai.wingId || recipeId);
  let group = index.byId.get(id);
  if (!group) {
    group = { id, recipeId, members: [], targetId: ai.forcePlayerTarget ? state.playerId ?? null : null };
    index.byId.set(id, group);
    index.groups.push(group);
  }
  group.members.push(entity);
  index.members.push(entity);
  group.targetId ??= entity.data.combat?.targetId ?? null;
}

// ── Auto squad choreography (§21A) ───────────────────────────────────────────
// A weapons-free, engaged squad — one encounter squadId, wingId, or reinforcement
// encounterId — flies a frame recipe even when no author wrote one. The recipe reads the
// squad's doctrine mix: a marksman anchor produces a standoff gunline, all-fast wings
// alternate scissors/pincer by squad seed, anything else sweeps a pincer. Authored
// squadRecipe wins; specialist/capital doctrines and fodder cohorts keep their own orders,
// fewer than AUTO_SQUAD_MIN_SIZE survivors releases the stamp so the frame dissolves.
const AUTO_SQUAD_MIN_SIZE = 2;
const AUTO_SQUAD_FAST_DOCTRINES = new Set([
  CombatDoctrineId.INTERCEPTOR_FLYBY,
  CombatDoctrineId.SWARM_PACK,
  CombatDoctrineId.PACK_PURSUIT,
]);

function autoSquadEligible(entity, state) {
  if (!entity || entity.alive === false || entity.id === (state && state.playerId)) return false;
  const ai = entity.data && entity.data.ai;
  if (!ai || ai.passive === true || ai.coreOwned === true) return false;
  if (ai.squadRecipe && ai.autoSquadRecipe !== true) return false;
  if (ai.cohortRecipe) return false;
  if (ai.roe !== 'weapons_free') return false;
  // The opening raid robs a barge that cannot dodge. Waiting for a sweep's turn to fire and its own
  // gun run to line up, the crew circled it for a minute without a shot.
  if (openingRaidRaider(state, entity)) return false;
  const activity = ai.activity;
  if (!activity || (activity.kind !== 'attack_run' && activity.kind !== 'engage')) return false;
  const combat = entity.data.combat;
  if (!combat || combat.targetId == null) return false;
  const doctrineId = normalizeCombatDoctrineId(ai.combatDoctrineId);
  if (doctrineId && SPECIALIST_DOCTRINES.has(doctrineId)) return false;
  return autoSquadKeyFor(ai) != null;
}

// The first marksman trades seats with the rear pilot. The other
// three keep their lead, left and right order, even in a short flight.
const FLIGHT_SOCKETS = [SQUAD_SOCKET.LEAD, SQUAD_SOCKET.LEFT, SQUAD_SOCKET.RIGHT, SQUAD_SOCKET.REAR];
const AUTO_SQUAD_FLIGHT_SIZE = FLIGHT_SOCKETS.length;

function autoRecipeForSquad(members, squadKey, seed) {
  const prefix = squadKey + '#';
  let best = null, votes = 0, counts, ranged = false, fast = true;
  for (const member of members) {
    const ai = member.entity.data.ai;
    const doctrine = normalizeCombatDoctrineId(ai.combatDoctrineId);
    member.marksman = doctrine === CombatDoctrineId.RANGED_DISENGAGER || doctrine === CombatDoctrineId.RANGED_STALKER;
    ranged ||= member.marksman;
    fast &&= AUTO_SQUAD_FAST_DOCTRINES.has(doctrine);
    // Existing auto flights keep their recipe through a doctrine reassignment.
    // Majority wins with a stable lexical tie-break.
    const recipe = ai.squadRecipe;
    if (ai.autoSquadRecipe !== true || typeof recipe !== 'string' || !getSquadRecipe(recipe)
        || typeof ai.squadFrameId !== 'string' || !ai.squadFrameId.startsWith(prefix)) continue;
    counts ??= new Map();
    const n = (counts.get(recipe) || 0) + 1;
    counts.set(recipe, n);
    if (n > votes || (n === votes && recipe < best)) { votes = n; best = recipe; }
  }
  return best || (ranged ? SQUAD_RECIPE_STANDOFF_GUNLINE : crossingRecipe(seed, squadKey, fast).id);
}

// Keep one ordered admission record for each hull that can affect a formation.
// Socket, damage, position and velocity remain live inputs to stepAll every tick.
// A doctrine change only affects admission: an incumbent flight keeps its recipe.
function readFlightMember(row, entity, key, state) {
  const { ai, combat, counterVerb } = entity.data;
  const squad = ai.coreOwned === true ? null : ai.squadRecipe || ai.choreographyRecipe;
  const cohort = ai.coreOwned === true || counterVerb ? null : ai.cohortRecipe || ai.fodderRecipe;
  const wing = ai.squadId || ai.wingId;
  const cohortId = ai.squadId || ai.cohortId;
  const target = combat?.targetId;
  const player = ai.forcePlayerTarget ? state?.playerId : null;
  if (row.entity === entity && row.id === entity.id && row.generation === entity.occupantGeneration
      && row.key === key && row.squad === squad && row.cohort === cohort
      && row.wing === wing && row.cohortId === cohortId && row.frame === ai.squadFrameId
      && row.auto === ai.autoSquadRecipe && row.target === target && row.player === player) return false;
  row.entity = entity;
  row.id = entity.id;
  row.generation = entity.occupantGeneration;
  row.key = key;
  row.squad = squad;
  row.cohort = cohort;
  row.wing = wing;
  row.cohortId = cohortId;
  row.frame = ai.squadFrameId;
  row.auto = ai.autoSquadRecipe;
  row.target = target;
  row.player = player;
  return true;
}

export function assignAutoSquadRecipes(state, shipLikeList = indexedShipLikeScan(state), seed = 1, flights = null) {
  const roster = flights ? flights.roster : [];
  let count = 0;
  let changed = false;
  for (const entity of shipLikeList || []) {
    const ai = entity?.data?.ai;
    if (!ai) continue;
    const key = autoSquadEligible(entity, state) ? autoSquadKeyFor(ai) : null;
    if (key == null && !ai.autoSquadRecipe && !ai.squadRecipe && !ai.choreographyRecipe
        && !ai.cohortRecipe && !ai.fodderRecipe) continue;
    const member = roster[count++] ||= {};
    if (readFlightMember(member, entity, key, state)) changed = true;
  }
  if (!changed && count === roster.length) return 0;
  roster.length = count;
  if (flights) resetFlights(flights, true);
  const byKey = new Map();
  for (const member of roster) {
    member.assigned = false;
    const key = member.key;
    if (key == null) continue;
    let group = byKey.get(key);
    if (!group) {
      group = [];
      byKey.set(key, group);
    }
    group.push(member);
  }
  let stamped = 0;
  for (const [key, members] of byKey) {
    if (members.length < AUTO_SQUAD_MIN_SIZE) continue;
    const recipeId = autoRecipeForSquad(members, String(key), seed);
    members.sort((a, b) => {
      const ai = String(a.id);
      const bi = String(b.id);
      return ai < bi ? -1 : ai > bi ? 1 : 0;
    });
    // Large spawns split into flights so each frame stays a readable formation instead
    // of eight hulls fighting over four sockets.
    for (let start = 0; start < members.length; start += AUTO_SQUAD_FLIGHT_SIZE) {
      const end = Math.min(start + AUTO_SQUAD_FLIGHT_SIZE, members.length);
      if (end - start < AUTO_SQUAD_MIN_SIZE) continue;
      const flightId = `${key}#${Math.floor(start / AUTO_SQUAD_FLIGHT_SIZE)}`;
      let rear = AUTO_SQUAD_FLIGHT_SIZE - 1;
      for (let i = start; i < end; i++) {
        if (members[i].marksman) { rear = i - start; break; }
      }
      for (let i = start; i < end; i++) {
        const member = members[i];
        member.assigned = true;
        const ai = member.entity.data.ai;
        // A live recipe re-stamps nothing; a recipe change (squad attrition shifting the
        // mix across the line) moves the whole flight at once.
        if (ai.squadRecipe === recipeId && ai.squadFrameId === flightId) continue;
        ai.squadRecipe = recipeId;
        ai.autoSquadRecipe = true;
        ai.squadFrameId = flightId;
        if (!ai.squadSocket) {
          const seat = i - start;
          ai.squadSocket = seat === rear ? SQUAD_SOCKET.REAR
            : FLIGHT_SOCKETS[seat === AUTO_SQUAD_FLIGHT_SIZE - 1 ? rear : seat];
          ai.autoSquadSocket = true;
        }
        stamped += 1;
      }
    }
  }
  // Release: a member that disengaged, went passive, or watched its flight fall under
  // the size floor drops back to solo doctrine flying.
  for (const member of roster) {
    const entity = member.entity;
    const ai = entity.data.ai;
    if (ai.autoSquadRecipe === true && !member.assigned) {
      delete ai.squadRecipe;
      delete ai.autoSquadRecipe;
      delete ai.squadFrameId;
      if (ai.autoSquadSocket === true) {
        delete ai.squadSocket;
        delete ai.autoSquadSocket;
      }
    }
    if (flights) {
      // Compare the next admission with the stamps we actually applied.
      readFlightMember(member, entity, member.key, state);
      if (ai.squadRecipe || ai.choreographyRecipe) addFormationMember(flights.squads, state, entity);
      if (ai.cohortRecipe || ai.fodderRecipe) addFormationMember(flights.cohorts, state, entity);
    }
  }
  return stamped;
}

export function gatherCohorts(state, shipLikeList = indexedShipLikeScan(state)) {
  const index = formationIndex(true);
  for (const entity of shipLikeList || []) addFormationMember(index, state, entity);
  return index.groups;
}

const choreographyPlannedScratch = new Set();

// Every cohort needs a fresh motor command. A squad needs one only when
// its pilot hasn't already planned a maneuver from this tick's formation.
function driveFormationMembers(brain, state, tick, index, decisions, dueMembers) {
  const { cohort, members } = index;
  const director = cohort ? brain.fodderCohorts : brain.maneuver.squadFrames;
  if (!director || !members.length) return;
  let planned = dueMembers;
  if (!cohort && !planned) {
    planned = choreographyPlannedScratch;
    planned.clear();
    for (const decision of decisions) planned.add(decision.entityId);
  }
  const port = brain.ports.maneuver;
  for (const entity of members) {
    if (entity.alive === false) continue;
    const plan = director.planFor(entity.id);
    if (cohort) stampFodder(entity, plan, plan && director.cohorts.get(plan.squadId));
    else {
      stampChoreography(entity, plan, director);
      if (planned.has(entity.id)) continue;
    }
    if (brain.cast) {
      const helm = brain.cast.resolveHelm(entity, state, 'squad');
      if (!helm.ok || helm.phase === 'tumbling') continue;
    }
    if (!cohort && entityNeedsAiThink(entity, state) === false) continue;
    const request = planChoreographyManeuver(brain, state, entity, tick);
    if (request && typeof port?.request === 'function') port.request(request);
  }
}

function stampFodder(entity, plan, cohort) {
  if (!entity || !entity.data) return;
  const ai = entity.data.ai || (entity.data.ai = {});
  const stamp = ai.fodderCohort || (ai.fodderCohort = {});
  stamp.phase = plan ? plan.phase : null;
  stamp.shape = cohort ? cohort.shape : null;
  stamp.integrity = plan ? plan.integrity : null;
  stamp.slotError = plan ? plan.slotError : null;
  stamp.shapeError = plan && Number.isFinite(plan.shapeError) ? plan.shapeError : stamp.slotError;
  stamp.disrupted = !!(plan && plan.disrupted);
  stamp.coast = !!(plan && plan.coast);
  stamp.neighborCount = plan && Number.isFinite(plan.neighborCount) ? plan.neighborCount : 0;
  // Motion Lab reads both fields, including on a hull that just left a cohort.
  stamp.usedSpatialHash = false;
  stamp.queryMode = plan?.queryMode ?? 'none';
  stamp.laneId = plan ? plan.laneId : null;
}

function planChoreographyManeuver(brainOwner, state, entity, tick) {
  const planner = brainOwner.maneuver;
  if (!planner || typeof planner.plan !== 'function') return null;
  const prior = brainOwner.lastDecisionByEntity && brainOwner.lastDecisionByEntity.get(entity.id);
  const perception = prior && prior.perception
    || (brainOwner.perceptionCache && brainOwner.perceptionCache.get(entity.id))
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
  const frame = plan && director.frames.get(plan.squadId);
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
  stamp.committedPeak = frame ? frame.committedPeak : 0;
  stamp.rejoinTick = plan && plan.rejoinTick != null ? plan.rejoinTick : null;
  stamp.cycle = frame ? frame.cycle : 0;
}

function applyChoreographyFireWindow(brainOwner, decision) {
  const director = brainOwner && brainOwner.maneuver && brainOwner.maneuver.squadFrames;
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

function applySquadTokenFireGate(brainOwner, members) {
  const director = brainOwner.maneuver.squadFrames;
  if (!director) return;
  for (const entity of members) {
    const intent = entity.data?.intent;
    if (intent?.fire && director.planFor(entity.id)?.fireAuthorized === false) {
      clearAIFiringIntent(intent, 'squad_token');
    }
  }
}
