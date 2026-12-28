import { ObjectiveKind, ContactKind, clamp, wrapAngle } from '../ai/contracts.js';
import { CORSAIR_WING_SLOT_TOLERANCE } from '../data/swarmBossTricks.js';
import { targetIdentityGeneration } from '../ai/perception.js';
import { canFireByDoctrine } from '../ai/doctrine.js';
import { authorizeAIEngagement, isHostileForAI } from '../ai/engagementAuthority.js';
import {
  assessFriendlyFireLane,
  assessOpticAttack,
  mountFollowsAimAngle,
  opticPrismableMountTracking,
} from '../ai/fireDiscipline.js';
import { GIMBAL_ARC_DEFAULT } from './ships.js';
import {
  isPdScreenActor,
  resolvePdCharge,
  selectPdInterceptTarget,
  ensurePdSaturation,
  beginPdIntercept,
  PD_SCREEN_DEFAULT_RADIUS,
} from '../ai/pdScreen.js';
import { isPlayerWanted } from './heat.js';
import { collidesFlipEpoch } from '../world/livingWorldViews.js';
import { entityIndexLane, entityIndexMarked } from '../core/entityIndexRead.js';
import { queryEntities } from '../core/coreQuery.js';
import { solveLeadAngle } from '../combat/leadAngle.js';
import { pitchedVolleyLineOfSight, witnessLineOfSight } from '../combat/lineOfSight.js';
import { flightSocket, isAirborne, solveMountLead } from '../combat/aimAssist.js';
import { effectiveProjectileSpeed } from '../combat/tetherFireControl.js';
import { PROJECTILE_FLIGHT_SECONDS } from '../combat/projectileFlight.js';
import { modelTruthBoltRadius, modelTruthShotOrigin } from '../data/modelTruth.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { recentlyDamagedBy } from '../combat/trace.js';

// Three autocannon cycles at 60 Hz. Both flak turrets run alongside it.
const SWARM_PD_BURST_TICKS = 45;
const FIRE_WINDOW_ADMISSION = new WeakMap();
// The last authorised firing decision per shooter, rechecked at the port flush on live state.
const STAGED_FIRE = new WeakMap();
// A committed approach belongs to the target life it warned, even while a separate
// arrival hold prevents the gun from entering its firing window.
const RUN_CORRIDOR_TARGETS = new WeakMap();
const PD_CONTACT_ID_SCRATCH = [];
const PD_TABLE_RADIUS_PAD_WU = 80;

export function applyAIFiringIntent(decision, state) {
  if (!decision || !state || !state.entities || typeof state.entities.get !== 'function') return;
  const entityId = decision.entityId;
  if (entityId == null || entityId === state.playerId) return;
  const e = state.entities.get(entityId);
  if (!e || e.type !== 'ship' || !e.alive) return;

  const data = e.data || (e.data = {});
  const intent = mutableIntent(data);
  const objective = decision.directive && decision.directive.objective;
  const combatDoctrine = decision.combatDoctrine || null;
  const combat = data.combat || (data.combat = {});
  const pass = data.swarmWingPass;
  const wing = pass && state.tick < pass.expiresAt ? pass : null;
  if (wing && (state.tick < wing.opensAt
    || Math.abs((e.pos.x - wing.x) * wing.rightX + (e.pos.z - wing.z) * wing.rightZ) > CORSAIR_WING_SLOT_TOLERANCE)) {
    // Never shoot across the open slot while joining the line.
    clearFire(intent, 'corsair_lineup');
    intent.aimAngle = wing.angle;
    return;
  }
  // A doctrine may commit to a firing corridor (ranged disengager cue/window): the corridor's
  // anchor is the true firing lead the first tick the corridor is observed, so a steady target
  // keeps taking honest leads while a dodge can only pull the line ±capRad off it.
  const aimCommit = combatDoctrine && combatDoctrine.aimCommit
    && Number.isFinite(combatDoctrine.aimCommit.bearing) ? combatDoctrine.aimCommit : null;
  const runCorridor = !!aimCommit && (combatDoctrine.doctrineId === 'interceptor_flyby'
    || combatDoctrine.doctrineId === 'brawler_commit');
  if (runCorridor) {
    if (!validateRunCorridorTarget(e, state, objective, combatDoctrine, aimCommit)) {
      FIRE_WINDOW_ADMISSION.delete(e);
      combat.aimCommit = null;
      clearFire(intent, 'committed_target_changed');
      return;
    }
  } else {
    RUN_CORRIDOR_TARGETS.delete(e);
  }
  const pdActor = isPdScreenActor(e);
  const holdUntil = Number(data.ai && data.ai.arrivalHoldUntil);
  if (Number.isFinite(holdUntil) && Number.isFinite(state.simTime) && state.simTime < holdUntil) {
    clearFire(intent, 'arrival_hold');
    return;
  }

  // W04: pd_screen_escort policy owns target selection, but never fire authorization.
  // A null selection is an explicit saturated/unavailable result, not permission to fall back
  // to the squad directive's target.
  let targetId = objective && objective.targetId;
  if (pdActor) {
    targetId = applyPdScreenTargetPolicy(e, state, decision);
    if (targetId == null) {
      clearFire(intent, 'pd_screen_unavailable');
      return;
    }
  }

  const attack = objective && (
    objective.kind === ObjectiveKind.FOCUS
    || objective.kind === ObjectiveKind.ENGAGE
    || objective.kind === ObjectiveKind.SCREEN
  );
  const fireWindowOk = !combatDoctrine || combatDoctrine.fireWindow;
  if (!attack || targetId == null || !fireWindowOk) {
    if (!combatDoctrine || !fireWindowOk) FIRE_WINDOW_ADMISSION.delete(e);
    // The corridor anchors at the telegraph, not the shot: keep the anchor state alive through
    // the cue and pin the aim line on it, so the fire window flies the forecast the pilot saw.
    if (aimCommit && attack && targetId != null) {
      const commitTarget = state.entities.get(targetId);
      if (commitTarget && commitTarget.alive !== false) {
        committedCorridorAim(e, combat, aimCommit, commitTarget, data.weapons, runCorridor);
        intent.aimAngle = wing ? wing.angle : aimCommit.bearing;
      } else {
        combat.aimCommit = null;
      }
    } else {
      combat.aimCommit = null;
    }
    clearFire(intent);
    return;
  }
  // SF-057 bounded-search residual: the squad's merged focus can be pure memory — every member's
  // contact stale — yet targetId resolves to the LIVE entity below, so firing would aim at a
  // position nobody currently holds. The member still flies the search leg toward the last fix
  // (the objective survives; the squad vote is advisory); the gun channel alone closes until a
  // fresh sighting. A dispatched mark sustains the maneuver objective but is not a sighting —
  // fire waits for a member to actually see the target. PD screen actors resolve their own
  // track targets and are exempt.
  if (!pdActor && objective.targetObserved === false) {
    combat.aimCommit = null;
    clearFire(intent, 'target_unobserved');
    return;
  }
  // A doctrine fire window authorizes action selection; the SG-03 executor remains the canonical
  // proof that the action was actually accepted. Keep visible weapon intent closed while the
  // predictive gate is blocked so it cannot lead the corresponding action.requested event.
  if (!admittedFireWindow(e, combatDoctrine, decision.action)) {
    clearFire(intent, 'action_request_pending');
    return;
  }

  const target = state.entities.get(targetId);
  if (!target || !target.alive) {
    clearFire(intent);
    return;
  }
  // Only the opening burst of a screen hold or a last-stand charge attacks
  // a ship. A defensive lunge doesn't buy a second volley. Projectiles
  // remain eligible for interception throughout the ordinary fire window.
  if (pdActor && data.ai?.swarmTellFloor && target.type !== 'projectile'
      && (combatDoctrine?.doctrineId === 'escort_screen' || combatDoctrine?.doctrineId === 'brawler_commit')
      && !((combatDoctrine.phase === 'screen_hold' || combatDoctrine.phase === 'commit')
        && state.tick - combatDoctrine.phaseStartedTick < SWARM_PD_BURST_TICKS)) {
    clearFire(intent, 'screen_cover');
    return;
  }
  const engagementTarget = pdActor ? pdEngagementTarget(state, target) : target;
  if (!engagementTarget) {
    clearFire(intent, 'pd_target_not_authorized');
    return;
  }
  const ai = data.ai || {};
  const recentlyDamaged = recentlyDamagedBy(state, e.id, engagementTarget.id);
  // Pure read this tick; both doctrine and engagement gates consume the same value.
  const playerWanted = isPlayerWanted(state);
  // SCREEN activity.targetId names the defended charge, so it is not an offensive target lock.
  // Map the selected intercept into the ordinary ENGAGE doctrine gate while preserving SCREEN
  // activity/ROE semantics and the final engagement authority below.
  const objectiveKind = pdActor ? ObjectiveKind.ENGAGE : objective && objective.kind;
  const activity = pdActor && ai.activity
    ? { ...ai.activity, targetId: null }
    : ai.activity;
  const permitted = canFireByDoctrine({
    activity,
    roe: ai.roe,
    objectiveKind,
    target: engagementTarget,
    self: e,
    wanted: playerWanted,
    recentlyDamaged,
  });
  const authorization = permitted ? authorizeAIEngagement({
    state,
    self: e,
    target: engagementTarget,
    tick: state.tick,
    objectiveReason: objective && objective.reason,
    wanted: playerWanted,
    recentlyDamaged,
  }) : null;
  if (!permitted || !authorization || !authorization.ok) {
    clearFire(intent);
    return;
  }

  let aimAngle;
  combat.targetId = targetId;
  combat.pdScreen = pdActor;
  if (wing || aimCommit) {
    aimAngle = wing ? wing.angle : committedCorridorAim(e, combat, aimCommit, target, data.weapons, runCorridor);
    // A corridor only counts if a mount that follows the aim can bear it: fixed guns and beams
    // release along `rot + facing ± gimbalArc`, so a bearing outside every cone would fly the
    // clamped edge — a line the commitment never vetted. Hold and keep aiming the corridor; the
    // doctrine's faceAngle is already slewing the hull onto it. Turret/homing-only batteries
    // solve their own direction and cannot fly a corridor, so they fire their own solution.
    const corridorMount = aimConeStatus(e, data.weapons, aimAngle);
    if (corridorMount.status === 'slew') {
      clearFire(intent, 'committed_aim_off_bore');
      // Steer the mount's bore onto the corridor, not the raw bearing — for an off-axis fixed
      // mount (facingAngle ≠ 0) the hull must converge to corridor − facing or the hold never
      // closes. Same rule the optic-bank slew uses.
      intent.aimAngle = wrapAngle(aimAngle - corridorMount.facing);
      combat.opticBankId = null;
      return;
    }
  } else {
    combat.aimCommit = null;
    aimAngle = leadAngleFor(e, target, data.weapons);
  }
  // Intercepts do not consume an allied lane verdict.
  const lane = target.type === 'projectile' ? null : assessFriendlyFireLane({
    shooter: e,
    target,
    aimAngle,
    entities: friendlyFireLaneEntities(state),
    // Same seed the damage admission gates on (combat/damage.js npcCrossfireAdmits): the hold-fire
    // lane and the damage router must judge recklessness identically or one permits what the other
    // refuses.
    seed: (state.meta && Number(state.meta.seed)) || 1,
  });
  if (lane && !lane.clear) {
    clearFire(intent, lane.reason, lane.blockerId);
    intent.aimAngle = aimAngle;
    combat.opticBankId = null;
    return;
  }

  // Optic fire discipline: an energy volley that would prism a diamond and throw the splinter
  // ring back through the shooter or a same-team hull is refused — the lattice is terrain, not
  // scenery. Kinetic-only hulls skip the scan entirely; an empty collidable bucket keeps CLEAR.
  const { lane: splinterLane, bank } = assessOpticAttack({
    shooter: e,
    target,
    aimAngle,
    state, readBodies: opticLaneBodiesWithShelved,
    weapons: data.weapons,
  });
  if (!splinterLane.clear && target.type !== 'projectile') {
    clearFire(intent, splinterLane.reason, splinterLane.blockerId);
    intent.aimAngle = aimAngle;
    combat.opticBankId = null;
    return;
  }

  // Offensive half of the optic grammar: when the aimed lane dies on a body that is not the
  // target and not a prism, a reachable diamond whose replayed ring lands on the target turns
  // the wasted bolt into a fuse shot. The planner rejects any cascade that lands on the shooter
  // or a same-team hull, so a bank can never route around the refusal above — it only replaces
  // a geometrically dead lane.
  let bankAim = null;
  if (bank && !wing) {
    // A bank bearing only counts if a mount that follows the aim can actually bear it: fixed
    // guns and continuous beams release along `rot + facing ± gimbalArc`, so a bearing outside
    // the cone would fly the clamped edge — a corridor the cascade replay never vetted. Turrets
    // and homing mounts lead the target themselves and cannot fly a bank at all. While the nose
    // is still slewing onto the corridor the trigger holds; intent.aimAngle keeps turning the
    // ship so the mount's bore lands on the corridor (bank bearing minus the mount's facing —
    // for front mounts that is the bearing itself).
    const mount = opticBankMountStatus(e, data.weapons, bank.aimAngle);
    if (mount.status === 'slew') {
      combat.opticBankId = bank.opticId;
      clearFire(intent, 'optic_bank_slew', bank.opticId);
      intent.aimAngle = wrapAngle(bank.aimAngle - mount.facing);
      return;
    }
    if (mount.status === 'ready') {
      combat.opticBankId = bank.opticId;
      bankAim = bank.aimAngle;
    } else {
      combat.opticBankId = null;
    }
  } else {
    combat.opticBankId = null;
  }

  // CW-AI item 10 — a committed volley cannot fly through a rock. The ray is paid for only when
  // every cheaper gate has already authorised a shot inside a fire window; the optic bank lane
  // (bankAim) is its own vetted route around cover. A held shot keeps the doctrine flying, so the
  // next pass can regain the lane rather than spend the salvo on the obstacle.
  if (bankAim == null && !pdActor && combatDoctrine && combatDoctrine.fireWindow === true) {
    const travel = Math.max(1, Math.hypot(target.pos.x - e.pos.x, target.pos.z - e.pos.z));
    const aimPoint = {
      x: e.pos.x + Math.cos(aimAngle) * travel,
      z: e.pos.z + Math.sin(aimAngle) * travel,
    };
    const volley = (isAirborne(e) || isAirborne(target)) && pitchedVolley(state, e, target);
    const clear = volley ? pitchedVolleyLineOfSight(state, e, aimPoint, [target.id], volley)
      : witnessLineOfSight(state, e, aimPoint, [target.id]);
    if (!clear) {
      clearFire(intent, 'line_of_sight_blocked');
      intent.aimAngle = aimAngle;
      combat.opticBankId = null;
      return;
    }
  }

  intent.fire = true;
  intent.fireBlockReason = null;
  intent.fireBlockerId = null;
  intent.aimAngle = bankAim != null ? bankAim : aimAngle;
  ai.lastAggressionTrace = aggressionTrace(decision, state, targetId, ai);
  STAGED_FIRE.set(e, {
    decision,
    tick: state.tick,
    entityGeneration: e.occupantGeneration,
    targetId,
    targetRef: target,
    targetGeneration: targetIdentityGeneration(target),
  });
}

// The trigger releases the entire battery. Only replace the planar cover test
// when every mount fires a predictable straight bolt. Spread belongs to discharge.
function pitchedVolley(state, shooter, target) {
  const mounts = shooter.data.weapons;
  if (!mounts?.length) return null;
  const volley = [];
  const radius = modelTruthBoltRadius(shooter);
  for (const w of mounts) {
    const def = WEAPON_BY_ID.get(w?.defId);
    if (!def || !mountFollowsAimAngle(w) || w.intrinsic || (w.continuous ?? def.continuous)
      || (w.tracking || def.tracking) !== 'fixed' || def.coneHalfAngleDeg > 0
      || def.emergentPrimitive || def.mortarShell || def.returnArc) return null;
    const from = flightSocket(shooter, modelTruthShotOrigin(shooter, w));
    const speed = effectiveProjectileSpeed(state, shooter, w, def);
    // The spatial solution supplies both _arcadeMountAngle and launchPitch.
    // Stay on the existing lane when the barrel cannot bear or the lead is unreachable.
    const lead = solveMountLead(from, shooter.vel, target, speed, true, true);
    const bore = (shooter.rot || 0) + (w.facingAngle || 0);
    if (!lead.valid || lead.timeS > PROJECTILE_FLIGHT_SECONDS
      || Math.abs(wrapAngle(lead.angle - bore)) > (w.gimbalArc || 0) + 1e-9
      || (from.y || 0) === lead.aimPoint.y) return null;
    volley.push({ from, to: lead.aimPoint, radius });
  }
  return volley;
}

/** Clear one entity's firing bit (mutating a frozen intent through one copy). */
export function clearEntityAIFiringIntent(entity, reason = null) {
  const data = entity && entity.data;
  if (!data) return false;
  let intent = data.intent;
  if (!intent) return false;
  if (Object.isFrozen(intent)) intent = data.intent = { ...intent };
  clearFire(intent, reason);
  return true;
}

/**
 * Flush recheck for a staged firing decision: the shooter's owner/phase was already checked
 * by the caller; here target identity/generation and the full target, engagement and fire
 * permission gates are re-run on the live state to catch a disappearance between phases.
 */
export function recheckStagedAIFiringIntent(entity, state, blockedReason = null) {
  if (!entity || !entity.data) return false;
  if (blockedReason) {
    const cleared = clearEntityAIFiringIntent(entity, blockedReason);
    STAGED_FIRE.delete(entity);
    return cleared;
  }
  const staged = STAGED_FIRE.get(entity);
  if (!staged) return false;
  if (staged.entityGeneration !== entity.occupantGeneration) {
    STAGED_FIRE.delete(entity);
    return false;
  }
  if (staged.targetId != null) {
    const target = state.entities && typeof state.entities.get === 'function'
      ? state.entities.get(staged.targetId) : null;
    if (!target || target !== staged.targetRef || target.alive === false
      || targetIdentityGeneration(target) !== staged.targetGeneration) {
      clearEntityAIFiringIntent(entity, 'target_lost');
      STAGED_FIRE.delete(entity);
      return false;
    }
  }
  if (staged.tick !== state.tick) {
    STAGED_FIRE.delete(entity);
    return false;
  }
  applyAIFiringIntent(staged.decision, state);
  return true;
}

/**
 * The lane gate only considers ships and drones. The live entity index is refreshed before
 * tactical AI, so use its exact ship-like view instead of rescanning asteroids, stations, FX, and
 * payloads for every armed actor. Headless/minimal states retain the complete fallback.
 */
export function friendlyFireLaneEntities(state) {
  const shipLike = entityIndexLane(state, 'shipLike');
  if (shipLike) {
    return shipLike;
  }
  return state?.entityList || state?.entities;
}

const EMPTY_OPTIC_LANE_BODIES = Object.freeze([]);

/**
 * Every body a bolt or splinter could meet: the live collidable index when it is ready, else the
 * entity list in minimal states. Splinters die in any solid hull — ships included — so this is
 * deliberately broader than the ship-like friendly-lane view. A ready index without a
 * `collidables` bucket reports empty rather than touching the dense list (the firing-authority
 * tests proxy it to prove the scan stays off it).
 */
export function opticLaneBodies(state) {
  const index = state && state.entityIndex;
  if (entityIndexMarked(index)) {
    return index.ready === true && Array.isArray(index.collidables)
      ? index.collidables
      : EMPTY_OPTIC_LANE_BODIES;
  }
  return (state && state.entityList) || (state && state.entities) || EMPTY_OPTIC_LANE_BODIES;
}

/**
 * Optic lattice cells still shelved in the compact field — a lattice prisms a real bolt whether
 * or not the player's decode disc promoted it, so the splinter refusal and the bank planner
 * must reason over field-resident cells too. Cached against `asteroidField.version` (every
 * membership mutation bumps it) so the filter is O(field rocks) once per mutation, not once
 * per armed actor per tick. Record order is insertion order — deterministic for a fixed
 * spawn/promote sequence.
 */
function shelvedOpticLaneRecords(state) {
  const field = state && state.world && state.world.asteroidField;
  if (!field || !Array.isArray(field.rocks)) return EMPTY_OPTIC_LANE_BODIES;
  const cache = field._opticLaneCache;
  if (cache && cache.version === field.version) return cache.records;
  const records = field.rocks.filter((rec) => !!rec
    && rec.alive !== false
    && rec.data
    && typeof rec.data.opticMaterial === 'string');
  field._opticLaneCache = { version: field.version, records };
  return records;
}

/**
 * The optic callsites' lane view: promoted collidables (index order) followed by shelved optic
 * records (record order), replayable and allocation-free — shelved records already carry the
 * {id, pos, radius, collides, data} shape the lane scans consume. The wrapper is pooled per
 * state so armed shooters can share the flat-corpus scratch keyed on the iterable's identity.
 */
const OPTIC_SHELVED_WRAPPER = new WeakMap();

export function opticLaneBodiesWithShelved(state) {
  const live = opticLaneBodies(state);
  const shelved = shelvedOpticLaneRecords(state);
  const keyable = state && typeof state === 'object';
  if (!shelved.length && !keyable) return live;
  let cached = keyable ? OPTIC_SHELVED_WRAPPER.get(state) : null;
  if (!cached || cached.live !== live || cached.shelved !== shelved) {
    cached = {
      live,
      shelved,
      // Corpus-validity signature consumed by fireDiscipline's per-tick flat-corpus memo:
      // identical while the tick and both membership versions hold — i.e., across the whole
      // tactical pass. Reads the live handles rather than captured ones so a swapped index
      // object still reports its own version.
      sig: () => {
        const index = state && state.entityIndex;
        const field = state && state.world && state.world.asteroidField;
        // collidesFlipEpoch folds in post-spawn collides flips — the corpus member predicate
        // reads e.collides, and a flip bumps only the epoch, not index/field versions.
        return `${(state && state.tick) | 0}:${(index && Number(index.version)) || 0}:${(field && Number(field.version)) || 0}:${collidesFlipEpoch()}`;
      },
      values() {
        return (function* () {
          if (Array.isArray(live)) yield* live;
          else if (live && typeof live.values === 'function') yield* live.values();
          yield* shelved;
        })();
      },
    };
    if (keyable) OPTIC_SHELVED_WRAPPER.set(state, cached);
  }
  return cached;
}

/**
 * Can a planned bank bearing be realized by a mount that follows the ship's aim angle?
 * Fixed guns and beams release along `rot + facing ± gimbalArc` (weapons.js `_hardpointDir`),
 * so 'ready' requires the bearing inside some optic-capable mount's cone. Turret and homing
 * mounts resolve their own direction from the locked target — they cannot fly a corridor at
 * all — so a ship without an aim-following energy mount answers 'none'. When an aim-following
 * mount exists but the nose has not slewed onto the bearing, the answer is 'slew' and the
 * caller holds fire: flightV3 turns the ship toward intent.aimAngle whether or not it fires.
 */
function opticBankMountStatus(shooter, weapons, aimAngle) {
  return mountConeStatus(shooter, weapons, aimAngle, (w) => {
    const tracking = opticPrismableMountTracking(w);
    return tracking != null && w.facing !== 'turret'
      && tracking !== 'auto_turret' && tracking !== 'homing';
  });
}

/**
 * Can any aim-following mount (fixed gun or beam — see mountFollowsAimAngle) bear this angle?
 * 'ready' means a cone covers it, 'slew' means the nose has not come around yet, 'none' means the
 * battery solves its own directions and aimAngle never reaches a barrel.
 */
function aimConeStatus(shooter, weapons, aimAngle) {
  return mountConeStatus(shooter, weapons, aimAngle, mountFollowsAimAngle);
}

/**
 * The corridor anchor is the true firing lead the first tick the corridor is observed — a steady
 * target keeps taking real leads inside ±capRad, while a dodge reads as a divergent fresh
 * solution and the aim stays pinned on the stale corridor instead of re-tracking.
 */
function committedCorridorAim(e, combat, commit, target, weapons, runCorridor = false) {
  const fresh = leadAngleFor(e, target, weapons);
  const prior = combat.aimCommit;
  const anchor = runCorridor ? commit.bearing
    : prior && prior.runCorridor !== true && prior.bearing === commit.bearing && Number.isFinite(prior.anchor)
      ? prior.anchor : fresh;
  combat.aimCommit = { bearing: commit.bearing, anchor, ...(runCorridor ? { runCorridor: true } : {}) };
  const cap = Number.isFinite(commit.capRad) ? Math.abs(commit.capRad) : 0;
  return wrapAngle(anchor + clamp(wrapAngle(fresh - anchor), -cap, cap));
}

function validateRunCorridorTarget(shooter, state, objective, doctrine, commit) {
  const tick = state.tick;
  if (Number.isInteger(commit.untilTick) && Number.isInteger(tick) && tick > commit.untilTick) return false;
  const targetId = objective && objective.targetId;
  const target = targetId == null ? null : state.entities.get(targetId);
  const prior = RUN_CORRIDOR_TARGETS.get(shooter);
  const newRun = !prior || prior.doctrineId !== doctrine.doctrineId || prior.cycle !== doctrine.cycle
    || prior.untilTick !== commit.untilTick || prior.bearing !== commit.bearing;
  if (newRun) {
    if (!target || target.alive === false) return false;
    RUN_CORRIDOR_TARGETS.set(shooter, { doctrineId: doctrine.doctrineId, cycle: doctrine.cycle,
      untilTick: commit.untilTick, bearing: commit.bearing, targetId, target,
      generation: targetIdentityGeneration(target), shooterGeneration: targetIdentityGeneration(shooter) });
    return true;
  }
  return !!target && target.alive !== false && prior.targetId === targetId && prior.target === target
    && prior.generation === targetIdentityGeneration(target)
    && prior.shooterGeneration === targetIdentityGeneration(shooter);
}

function mountConeStatus(shooter, weapons, aimAngle, canFollow) {
  const rot = Number(shooter.rot) || 0;
  let followable = false;
  let bestFacing = 0;
  let bestErr = Infinity;
  for (const w of weapons || []) {
    if (!canFollow(w)) continue;
    followable = true;
    const facing = Number(w.facingAngle) || 0;
    const arc = Number.isFinite(w.gimbalArc) ? w.gimbalArc : GIMBAL_ARC_DEFAULT;
    const err = Math.abs(wrapAngle(aimAngle - (rot + facing)));
    if (err <= arc) return { status: 'ready', facing };
    if (err < bestErr) { bestErr = err; bestFacing = facing; }
  }
  // On 'slew' the caller steers `aim − facing` so the mount's bore — not the raw bearing —
  // ends up on the corridor; front mounts keep facing 0, so that is the bearing itself.
  return { status: followable ? 'slew' : 'none', facing: bestFacing };
}

/**
 * Apply PD screen target policy. Returns targetId or null.
 * Records selection on entity.data.pdScreenRuntime for inspection / saturation.
 */
export function applyPdScreenTargetPolicy(entity, state, decision = null) {
  if (!entity || !isPdScreenActor(entity)) return null;
  const tick = Number.isInteger(state && state.tick) ? state.tick : 0;
  const sat = ensurePdSaturation(entity);
  const charge = resolvePdCharge(entity, state, decision && decision.perception);
  const contacts = collectPdContacts(entity, state, charge);
  const selected = selectPdInterceptTarget({
    self: entity,
    charge,
    contacts,
    screenRadius: (entity.data && entity.data.pdScreenRadius) || PD_SCREEN_DEFAULT_RADIUS,
    saturation: sat,
    tick,
  });
  const runtime = entity.data.pdScreenRuntime;
  if (!selected) {
    runtime.lastTargetId = null;
    runtime.lastScore = null;
    return null;
  }
  if (runtime.lastTargetId !== selected.targetId) {
    beginPdIntercept(sat, tick);
  }
  runtime.lastTargetId = selected.targetId;
  runtime.lastScore = selected.score;
  runtime.lastKind = selected.kind;
  runtime.inside = selected.inside;
  runtime.chargeId = charge && charge.id;
  return selected.targetId;
}

function collectPdContacts(self, state, charge) {
  const out = [];
  const origin = (charge && charge.pos) || self.pos;
  const radius = ((self.data && self.data.pdScreenRadius) || PD_SCREEN_DEFAULT_RADIUS)
    + PD_TABLE_RADIUS_PAD_WU;
  const contacts = queryEntities(state, origin.x, origin.z, radius, PD_CONTACT_ID_SCRATCH);
  for (let i = 0; i < contacts.length; i++) {
    considerPdContact(self, state, charge, contacts[i], out);
  }
  return out;
}

function considerPdContact(self, state, charge, e, out) {
  if (!e || !e.alive || e.id === self.id) return;
  if (charge && e.id === charge.id) return;
  if (e.type === 'projectile') {
    // A projectile is hostile only through its live owner's authored hostility. Team mismatch
    // and ownerless ordnance cannot broaden the final engagement authority.
    const owner = e.ownerId != null && state.entities ? state.entities.get(e.ownerId) : null;
    if (!owner || !owner.alive || !isHostileForAI(state, self, owner)) return;
    out.push({
      id: e.id,
      kind: ContactKind.PROJECTILE,
      pos: e.pos,
      vel: e.vel,
      alive: true,
      valid: true,
      visible: true,
      hostile: true,
      threat: 0.9,
    });
    return;
  }
  if (e.type !== 'ship' && e.type !== 'drone') return;
  if (e.team != null && self.team != null && e.team === self.team) return;
  if (!isHostileForAI(state, self, e)) return;
  out.push({
    id: e.id,
    kind: ContactKind.SHIP,
    pos: e.pos,
    vel: e.vel,
    alive: true,
    valid: true,
    visible: true,
    hostile: true,
    threat: 0.6,
  });
}

function pdEngagementTarget(state, fireTarget) {
  if (!fireTarget || fireTarget.alive === false) return null;
  if (fireTarget.type !== 'projectile') return fireTarget;
  if (fireTarget.ownerId == null || !state || !state.entities) return null;
  const owner = state.entities.get(fireTarget.ownerId);
  return owner && owner.alive ? owner : null;
}

function aggressionTrace(decision, state, targetId, ai) {
  const objective = decision && decision.directive && decision.directive.objective || {};
  const combatDoctrine = decision && decision.combatDoctrine || {};
  const doctrineId = String(combatDoctrine.doctrineId || ai.combatDoctrineId || '');
  const reason = String(objective.reason || '');
  const prefix = doctrineId ? `combat_doctrine:${doctrineId}:` : '';
  const doctrinePhase = String(combatDoctrine.phase || (prefix && reason.startsWith(prefix) ? reason.slice(prefix.length) : ''));
  return Object.freeze({
    tick: Number.isInteger(state && state.tick) ? state.tick : 0,
    targetId,
    motive: String(ai.motive),
    engagementTrigger: String(ai.engagementTrigger),
    zoneId: String(ai.zoneId),
    approachTelegraph: String(ai.approachTelegraph),
    noFireResponseWindowS: Number(ai.noFireResponseWindowS),
    tactic: String(decision && decision.directive && decision.directive.tactic || ''),
    doctrineId,
    doctrinePhase,
  });
}

export function clearAIFiringIntent(intent, reason = null, blockerId = null) {
  clearFire(intent, reason, blockerId);
}

// A route handoff releases the trigger without changing the last combat verdict.
export function clearAITrigger(intent) {
  intent.fire = false;
  intent.fireGroup = null;
}

function clearFire(intent, reason = null, blockerId = null) {
  clearAITrigger(intent);
  intent.fireBlockReason = reason;
  intent.fireBlockerId = blockerId;
}

function admittedFireWindow(entity, doctrine, action) {
  if (!doctrine) return true;
  let runtime = FIRE_WINDOW_ADMISSION.get(entity);
  // The identity key is compared field-by-field instead of being rebuilt as a template string
  // every call; the four stringified fields are exactly the segments the old key joined.
  const doctrineId = String(doctrine.doctrineId || '');
  const cycle = String(doctrine.cycle || 0);
  const phase = String(doctrine.phase || '');
  const phaseStartedTick = String(doctrine.phaseStartedTick ?? '');
  if (!runtime
    || runtime.doctrineId !== doctrineId
    || runtime.cycle !== cycle
    || runtime.phase !== phase
    || runtime.phaseStartedTick !== phaseStartedTick) {
    runtime = { doctrineId, cycle, phase, phaseStartedTick, admitted: false };
    FIRE_WINDOW_ADMISSION.set(entity, runtime);
  }
  if (action && action.actionId) runtime.admitted = true;
  return runtime.admitted;
}

function mutableIntent(data) {
  const current = data.intent;
  if (!current || Object.isFrozen(current)) {
    data.intent = current && typeof current === 'object' ? { ...current } : {};
  }
  return data.intent;
}

function leadAngleFor(shooter, tgt, weapons) {
  // Mounted NPC guns launch the same aim-true projectiles as the player's guns; the one solver
  // aims along the world-space intercept.
  return solveLeadAngle(shooter, tgt, bestProjSpeed(weapons));
}

function bestProjSpeed(weapons) {
  if (!weapons || !weapons.length) return 300;
  let best = 0;
  for (const w of weapons) {
    const s = w && w.projSpeed;
    if (Number.isFinite(s) && s > best) best = s;
  }
  return best > 0 ? best : 300;
}
