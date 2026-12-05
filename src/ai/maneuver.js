import {
  deriveEnemyMotionScale,
  ENEMY_MOTION_IDENTITY_SCALE,
} from '../data/flightFeelEnvelopes.js';
import {
  ContactKind,
  ManeuverKind,
  TraceLayer,
  clamp,
  distance2,
  finite,
  hashUnit,
  makeThrusterRequest,
  saturate,
  unit2,
  wrapAngle,
} from './contracts.js';
import { createSquadFrameDirector } from './squadFrame.js';
import { temperamentFor } from './temperament.js';
import {
  MOVING_BODY_MIN_SPEED,
  REFLEX_KIND,
  emptyReflexState,
  evaluateReflexes,
  reflexAllowedForIntent,
} from './reflexes.js';

function bodyRadius(body) {
  const measured = Number(body && body.planarRadius);
  if (measured > 0) return measured;
  return Number(body && body.radius) || 0;
}

const GAP_QUEUE_PAD = 4;
// A persistent formation queue is only valid for stationary cover. Keep the tolerance below
// any meaningful movement so payloads and wrecks remain ordinary avoidance hazards instead.
const GAP_STATIONARY_SPEED = 0.001;

// SFQ-B043: a shove opens a real gap in a formation. A member displaced faster than its own
// thrust could have moved it (an external kick) or released from a tumble shakes it off first,
// then regroups at patrol pace so the gap stays open for a few seconds, and breaks formation if
// it still has not closed by the hard limit. Ticks only; nothing here writes a pose or velocity.
const DISRUPT_KICK_FLOOR_WU_S = 30;     // below this a velocity jump is never an external kick
const DISRUPT_KICK_MARGIN = 2.5;        // x the hull's own accel authority over the elapsed plan gap
const DISRUPT_RECOVER_TICKS = 40;       // ~0.67 s: kill the drift, turn toward the slot, no boost
const DISRUPT_HARD_LIMIT_TICKS = 480;   // 8 s from the shove: still out of the bound -> break formation
const DISRUPT_BROKEN_REJOIN_FRACTION = 0.8;
const DISRUPT_NONE = Object.freeze({ phase: 'none', active: false, broken: false });
const DISRUPT_RECOVER = Object.freeze({ phase: 'recover', active: true, broken: false });
const DISRUPT_REGROUP = Object.freeze({ phase: 'regroup', active: true, broken: false });
const DISRUPT_BROKEN = Object.freeze({ phase: 'broken', active: true, broken: true });
// Braking deceleration assumed by the choreography slot chase's arrival damping. Deliberately
// conservative (real hulls brake harder), so the cap opens early and never strafes a chase.
const COMMIT_ARRIVAL_BRAKE = 60;

/**
 * Waiting points behind a narrow gap. Centers are separated by each hull's own
 * clearance (body radius, not collisionRadius) in stable id order. Returns null
 * when fewer than two hulls are waiting or the gap is wide enough to pass abreast.
 * Does not write radius or collisionRadius.
 */
export function gapWaitingPositions(anchor, members, obstacles) {
  const roster = [];
  for (const member of members || []) {
    if (!member || !member.pos) continue;
    if (!Number.isFinite(member.pos.x) || !Number.isFinite(member.pos.z)) continue;
    roster.push(member);
  }
  if (roster.length < 2 || !anchor || !Number.isFinite(anchor.x) || !Number.isFinite(anchor.z)) return null;
  const gap = narrowWaitingGap(obstacles, roster);
  if (!gap) return null;
  const near = Math.hypot(anchor.x - gap.mouth.x, anchor.z - gap.mouth.z);
  let largest = 0;
  for (const member of roster) largest = Math.max(largest, bodyRadius(member));
  if (near > largest * 2 + gap.width + 40) return null;
  const ordered = roster.slice().sort((a, b) => {
    const as = String(a.id);
    const bs = String(b.id);
    if (as < bs) return -1;
    if (as > bs) return 1;
    return 0;
  });
  let cx = 0;
  let cz = 0;
  for (const member of ordered) {
    cx += member.pos.x;
    cz += member.pos.z;
  }
  cx /= ordered.length;
  cz /= ordered.length;
  let bx = cx - gap.mouth.x;
  let bz = cz - gap.mouth.z;
  const bl = Math.hypot(bx, bz);
  if (bl < 1e-4) {
    bx = -gap.axis.x;
    bz = -gap.axis.z;
  } else {
    bx /= bl;
    bz /= bl;
  }
  const points = new Map();
  let cursor = 0;
  for (const member of ordered) {
    const radius = bodyRadius(member);
    cursor += radius;
    points.set(member.id, {
      x: gap.mouth.x + bx * cursor,
      z: gap.mouth.z + bz * cursor,
    });
    cursor += radius + GAP_QUEUE_PAD;
  }
  return points;
}

function narrowWaitingGap(obstacles, members) {
  const solids = [];
  for (const contact of obstacles || []) {
    if (!contact || !contact.pos) continue;
    if (contact.kind === ContactKind.SHIP && contact.alive !== false) continue;
    const tags = contact.tags;
    const solid = contact.kind === ContactKind.HAZARD || (Array.isArray(tags) && tags.includes('solid'));
    if (!solid) continue;
    const speed = Math.hypot(
      finite(contact.vel && contact.vel.x),
      finite(contact.vel && contact.vel.z),
    );
    if (speed > GAP_STATIONARY_SPEED) continue;
    solids.push(contact);
  }
  if (solids.length < 2) return null;
  const radii = members.map((member) => bodyRadius(member)).sort((a, b) => b - a);
  const abreast = (radii[0] || 0) + (radii[1] || 0);
  let best = null;
  for (let i = 0; i < solids.length; i++) {
    for (let j = i + 1; j < solids.length; j++) {
      const a = solids[i];
      const b = solids[j];
      const dx = b.pos.x - a.pos.x;
      const dz = b.pos.z - a.pos.z;
      const dist = Math.hypot(dx, dz);
      if (!(dist > 1e-4)) continue;
      const width = dist - bodyRadius(a) - bodyRadius(b);
      if (!(width > 0) || width >= abreast) continue;
      const mouthT = (bodyRadius(a) + width * 0.5) / dist;
      const mouth = { x: a.pos.x + dx * mouthT, z: a.pos.z + dz * mouthT };
      const candidate = { width, mouth, axis: { x: dx / dist, z: dz / dist } };
      if (!best || width < best.width) best = candidate;
    }
  }
  return best;
}

function queuedGapSlot(self, anchor, ships, obstacles) {
  const members = [];
  if (self && self.pos) members.push(self);
  for (const contact of ships || []) {
    if (!contact || contact.kind !== ContactKind.SHIP || !contact.pos) continue;
    if (self && contact.id === self.id) continue;
    if (self && self.team != null && contact.team !== self.team) continue;
    if (contact.alive === false) continue;
    members.push(contact);
  }
  const points = gapWaitingPositions(anchor, members, obstacles);
  if (!points || !self) return null;
  return points.get(self.id) || null;
}

export const MANEUVER_SPEED_CAPS = Object.freeze({
  // Row 491 (build_map §33.2): everyday enemies must cruise ≥70% of the player's average
  // (~124 WU/s for a baseline Hitch, measured 2026-10-21 at ~50 vs the player's ~117). Light
  // hulls (motion scale 1.0) reach interceptSpeed × temperament (0.88+0.24·verve ≈ 0.97–1.12),
  // so 100 keeps the everyday pass at ~97–112 — a pass is possible while the player's own
  // cruise (124) and boost ceiling (172) still outrun it. Heavier hulls scale down through
  // deriveEnemyMotionScale (drifter/bastion ≈ 0.57 → ~57): proportionally lower, still closing.
  interceptSpeed: 100,
  approachSpeed: 84,
  orbitSpeed: 92,
  retreatSpeed: 120,
  escapeSpeed: 140,
});

const DEFAULTS = Object.freeze({
  interceptHorizonTicks: 45,
  trajectoryHorizonTicks: 90,
  obstacleLookahead: 110,
  obstacleClearance: 55,
  stationarySpeed: 0.75,
  stationaryLimitTicks: 180,
  deadlockClearTicks: 45,
  arrivalRadius: 18,
  orbitRadius: 240,
  maxBoostHeatFraction: 0.82,
  minBoostEnergyFraction: 0.22,
  formationRejoinFraction: 0.62,
  formationPredictionTicks: 45,
  includeTrajectory: true,

  // SG-06 intentional flight shaping. These are not raw speed nerfs:
  // they make physical requests behave like pilots with inertia and plans.
  inputSlewPerTick: 0.055,
  emergencyInputSlewPerTick: 0.12,
  torqueSlewPerTick: 0.065,
  emergencyTorqueSlewPerTick: 0.14,
  yawSoftAngle: 0.55,
  yawDeadband: 0.035,

  // Turns command a yaw RATE, not raw angle-proportional torque. A P-on-angle torque loop
  // whirlpools across the ±π wrap: once the hull overshoots the target heading past π the
  // short-way sign flips and every cycle re-pumps the spin (measured: the custody raider held
  // ±5 rad/s for 10+ s, burned only strafe, and never crossed its own escape leash). The rate
  // target bounds the slew; the rate error makes the torque channel pure damping near the goal.
  yawRateTarget: 2.4,
  yawRateGain: 0.7,
  turnBeforeBurnAngle: 0.82,
  speedBrakeSlack: 8,
  closingBrakeSlack: 10,
  holdSpeed: 12,
  patrolSpeed: 32,
  formationSpeed: 48,
  screenSpeed: 76,
  orbitSpeed: MANEUVER_SPEED_CAPS.orbitSpeed,
  approachSpeed: MANEUVER_SPEED_CAPS.approachSpeed,
  // Row 491: the intercept budget is the everyday cruise floor (see MANEUVER_SPEED_CAPS above).
  // The old 72 "calm intercept" read as ships that could never make a pass; readability is now
  // owned by the reversal governor + telegraphed doctrine cycle, not by slowness.
  interceptSpeed: MANEUVER_SPEED_CAPS.interceptSpeed,
  retreatSpeed: MANEUVER_SPEED_CAPS.retreatSpeed,
  escapeSpeed: MANEUVER_SPEED_CAPS.escapeSpeed,
  // S11: the last-few hunt is a boosted pursuit, not a faster cruise. The hull still flies
  // (no teleport); this is the closing budget the plan asks for while it is outside its own
  // engagement range. Physical propulsion still caps the request (the request sets boost, so a
  // Wasp's own boost ceiling is what it can actually reach).
  huntSpeed: 175,
  clearDeadlockSpeed: 104,
  maxOrbitClosingSpeed: 24,
  // SF-2b (#4): the 24 WU/s orbit closing cap is a ring-keeping brake. Applied to a hull far
  // outside its ring it parked strikers at ~290 WU for the whole strike window, so beyond
  // ring + orbitFarClosingMargin the orbit closes at intercept pace (x orbitFarClosingScale).
  orbitFarClosingMargin: 60,
  orbitFarClosingScale: 1.5,
  // SF-2b (#4): a lateral burst reflex (volley jink / hit weave) owns the strafe channel at this
  // authority. At the kind's own authority (0.24 intercept) and with the x0.35 closing-brake cut a
  // jink moved the hull ~3 WU, so a dodge never made a shot miss.
  reflexStrafeAuthority: 0.7,
  // A committed cohort dodge is emergency egress, not station-keeping: the desired-state
  // PD gains are tuned for gentle slot tracking, so on their own the normalized channel
  // demands sit near 0.4–0.6 and the hull only ever delivers a fraction of its
  // reverse/strafe envelope inside the ~0.5 s escape window (M11 s5↔s6 graze — the pick
  // was right but the burn never arrived). The gain drives the channels to saturation
  // while the error is large, and the slew commits the input in a few ticks.
  dodgeChannelGain: 2.6,
  dodgeInputSlewPerTick: 0.42,
  maxApproachClosingSpeed: 34,
  friendlySeparationRadius: 118,
  friendlySeparationWeight: 0.82,
  shipCollisionLookahead: 180,
  shipCollisionClearance: 34,
  shipCollisionWeight: 0.72,
  heavyTargetClearance: 24,
  // The one-second hostile telegraph floor still leaves an interceptor carrying closing momentum.
  // Preserve eight units of braking reserve beyond the 132-unit geometric envelope so ordinary
  // attack runs do not spend that player response window by skimming a capital hull.
  capitalTargetClearance: 60,
  heavyTargetClosingSpeed: 22,
  capitalTargetClosingSpeed: 16,
  massApproachRangeMult: 2.8,

  // Desired-state tracking (§21A.7). Gains are identity-hull seeds; hull scale then
  // makes a Wasp snap onto a slot and an Atlas commit without twitching.
  desiredKp: 0.085,
  desiredKv: 0.55,
  desiredMaxForwardAccel: 96,
  desiredMaxLateralAccel: 52,
});

const ZERO_VEL = Object.freeze({ x: 0, z: 0 });
const EMPTY_TRAJECTORY = Object.freeze([]);

// Row 491: at most one heading reversal per REVERSAL_WINDOW_TICKS of sim time (0.4/s at 60 Hz).
// A direction change sharper than REVERSAL_DOT (≈120°) counts as a reversal.
export const REVERSAL_WINDOW_TICKS = 150;
export const REVERSAL_DOT = -0.5;
// Row 491 wind-up tell: while a doctrine holds its telegraph cue the hull settles onto the
// attack line at this fraction of its yaw-rate authority, and its input slew calms by the
// inverse of WINDUP_SLEW_CALM. Reduced turn + brief straightening — the readable pre-attack
// posture that pairs with the engine_flare telegraph glow.
export const WINDUP_TURN_SCALE = 0.65;
export const WINDUP_SLEW_CALM = 1.5;

export class ManeuverPlanner {
  constructor({ seed = 1, trace = null, config = {} } = {}) {
    this.seed = seed >>> 0;
    this.trace = trace;
    this.config = Object.freeze({ ...DEFAULTS, ...config });
    this.freeze = config.freezeResults === false ? identity : Object.freeze;
    this.includeTrajectory = config.includeTrajectory !== false;
    this.byEntity = new Map();
    // A live perception snapshot is reused until that member's sensor batch refreshes. Keep one
    // stable, ordered contact index per snapshot so the maneuver pass does not rescan the same
    // contacts independently for target lookup, tether/retreat selection, and each avoidance lane.
    // The WeakMap keeps this cache bounded by the existing perception lifetime.
    this.contactIndexes = new WeakMap();
    this.contactIndexing = config.contactIndex !== false;
    this.routeScratch = { x: 0, z: 0 };
    this.workCounters = config.workCounters === true
      ? { contactIndexBuilds: 0, indexedContactVisits: 0, legacyContactVisits: 0 }
      : null;
    this.resolveHull = typeof config.resolveHull === 'function' ? config.resolveHull : null;
    this.squadFrames = config.squadFrames === false
      ? null
      : (config.squadFrames || createSquadFrameDirector({ seed: this.seed }));
    // LEAN-SIM A2 (SF_SIM_LEAN, default off): every plan carries a frozen steering goal and its
    // controls come from the one goal law (steerGoalControls), which the steering motor
    // (src/ai/steeringMotor.js) re-runs from the live pose on every step until the next plan.
    // Opt-in: the tactical stack turns it on under SF_SIM_LEAN (stack.js). Off: no goal, the
    // shipped tail, byte-identical.
    this.steeringGoals = config.steeringGoals === true;
    this.goalOut = this.steeringGoals ? emptyGoalControls() : null;
  }

  plan({ tick, entityId, perception, behavior, directive }) {
    const self = perception && perception.self;
    if (!self) throw new Error(`maneuver planner lacks self sensor frame for ${entityId}`);
    let runtime = this.byEntity.get(entityId);
    if (!runtime) {
      runtime = {
        stationaryTicks: 0,
        clearUntilTick: -1,
        lastKind: ManeuverKind.HOLD,
        lastRequest: null,
        lastTick: tick,
        smoothedForward: 0,
        smoothedRight: 0,
        smoothedTorqueYaw: 0,
        collisionPasses: new Map(),
        reflex: emptyReflexState(),
        lastReflex: null,
        retreatDeadlockTicks: 0,
        invalidRetreatUntil: -1,
        blockedRetreatX: 0,
        blockedRetreatZ: 0,
        lastRetreatSampleTick: null,
      };
      this.byEntity.set(entityId, runtime);
    }
    // INF-021: a decontrolled ship relents — no drive, no torque, no boost, no brake.
    // The hull keeps whatever velocity the yank gave it, so the tumble reads as drift;
    // when the status clears, ordinary planning resumes off current truth and the ship
    // re-engages cleanly. Deterministic: status plus tick only, never wall time.
    if (self.tumbling === true) {
      runtime.wasTumbling = true;
      runtime.lastVelX = self.vel ? self.vel.x : 0;
      runtime.lastVelZ = self.vel ? self.vel.z : 0;
      runtime.lastVelTick = tick;
      runtime.stationaryTicks = 0;
      runtime.lastRot = self.rot;
      runtime.lastRotTick = tick;
      const held = makeThrusterRequest(entityId, tick, {
        kind: ManeuverKind.HOLD,
        forceLocal: { forward: 0, right: 0 },
        torqueYaw: 0,
        boost: false,
        brake: false,
        targetHeading: self.rot,
        horizonTicks: 1,
        trajectory: EMPTY_TRAJECTORY,
        reason: 'decontrolled_tumble',
      }, { freeze: this.freeze });
      runtime.lastKind = ManeuverKind.HOLD;
      runtime.lastRequest = held;
      return held;
    }

    // Tactical Enemy Mind waypoints take locomotion ownership explicitly. Authored formations
    // remain in charge for unmodified pilots and ordinary hull-doctrine PRESS behavior.
    const mindOwned = behavior && behavior.maneuver && behavior.maneuver.enemyMindOwned === true;
    let choreo = !mindOwned && this.squadFrames ? this.squadFrames.planFor(entityId) : null;
    let selfPose = choreo && choreo.live ? overlaySelf(self, choreo.live) : self;
    const baseIntent = behavior && behavior.maneuver ? behavior.maneuver : {
      kind: ManeuverKind.HOLD,
      targetId: null,
      formationSlot: directive.formation.slot,
      formationVelocity: directive.formation.velocity,
      formationBound: directive.formation.bound,
      breakFormation: directive.formation.breakFormation,
      reason: 'no_behavior_intent',
    };
    let intent = choreo ? applyChoreographyIntent(baseIntent, choreo, selfPose) : baseIntent;
    const contacts = Array.isArray(perception.contacts) ? perception.contacts : [];
    const contactIndex = this.contactIndexing ? this._contactIndexFor(perception, intent.targetId) : null;
    const target = intent.targetId == null
      ? null
      : contactIndex
        ? contactIndex.target
        : findContactById(contacts, intent.targetId, this.workCounters);
    // S11: a hunt order closes at boost speed until the hull is inside its own engagement range.
    // The order does not change what the doctrine does once it arrives — only the approach leg.
    const huntRange = Number.isFinite(intent.huntRange) && intent.huntRange >= 0
      ? intent.huntRange
      : (Number.isFinite(intent.preferredRange) ? intent.preferredRange : 140);
    const huntClosing = !!(intent.hunt === true && target && target.pos
      && distance2(selfPose.pos, target.pos) > huntRange + 120);
    const contactSource = contactIndex || { ships: contacts, tethers: contacts, obstacles: contacts };
    // Two unequal hulls holding one slot behind a narrow gap queue by hull clearance.
    // A wide gap or a solo hull keeps the shared slot. collisionRadius is never written.
    if (!choreo && intent.breakFormation !== true
      && (intent.kind === ManeuverKind.HOLD || intent.kind === ManeuverKind.FORMATION)) {
      const queued = queuedGapSlot(
        selfPose,
        intent.formationSlot || selfPose.pos,
        contactSource.ships,
        contactSource.obstacles,
      );
      if (queued) intent = { ...intent, formationSlot: { x: queued.x, z: queued.z } };
    }
    // The sensor frame carries no angular-velocity channel, so differentiate the wrapped
    // heading between plan calls; the yaw request below closes on this measured rate
    // (see yawRateTorqueFor).
    let measuredWy;
    if (this.steeringGoals) {
      // LEAN-SIM A2: the steering motor shares this differentiator (see measureYawRate).
      measuredWy = measureYawRate(runtime, selfPose.rot, tick);
    } else {
      const rotGapTicks = Number.isInteger(runtime.lastRotTick) ? Math.max(1, tick - runtime.lastRotTick) : 1;
      measuredWy = Number.isFinite(runtime.lastRot)
        ? wrapAngle(selfPose.rot - runtime.lastRot) / (rotGapTicks / 60)
        : 0;
      runtime.lastRot = selfPose.rot;
      runtime.lastRotTick = tick;
    }
    const formationDistance = distance2(selfPose.pos, intent.formationSlot || selfPose.pos);
    const formationBound = Math.max(1, intent.formationBound || 0);
    const rejoinDistance = formationBound * this.config.formationRejoinFraction;
    const hullScale = hullScaleFor(selfPose, entityId, this.resolveHull);
    const disruption = this._stepDisruption(runtime, {
      tick,
      directive,
      selfPose,
      hullScale,
      formationMember: !!choreo || (intent.breakFormation !== true && !!intent.formationSlot),
      formationDistance,
      rejoinDistance,
    });
    if (disruption.broken) {
      // The member that could not close the gap flies its own intent until its squad re-forms.
      if (choreo) {
        choreo = null;
        selfPose = self;
        intent = { ...baseIntent, breakFormation: true };
      } else {
        intent = { ...intent, breakFormation: true };
      }
    }
    const dartLessonPoint = !choreo && !huntClosing && !disruption.active && !selfPose.tethered
      ? behavior?.dartLessonPoint : null;
    const mustRejoin = !dartLessonPoint && !intent.breakFormation && !choreo && formationDistance > rejoinDistance;
    // Per-pilot flight character (§21A variety): verve/poise/weave/dash/aim, deterministic
    // per entity + doctrine. Every hull feels like its own pilot instead of the same
    // steering gain cloned N times.
    const temperament = temperamentFor(entityId, {
      seed: this.seed,
      doctrineId: selfPose.combatDoctrineId,
      massBand: selfPose.operationalMassBand,
    });
    let desired;
    if (huntClosing) {
      // A hunt order is a real boost pursuit: solve the intercept at the hunt budget and let
      // the envelope/boost below carry it. The normal doctrine resumes inside engagement range.
      const scale = hullScale && hullScale.speed > 0 ? hullScale.speed : 1;
      desired = intercept(selfPose, target, this.config.interceptHorizonTicks, 0,
        this.config.huntSpeed * scale, this.config, intent);
    } else if (choreo && choreo.coast) {
      desired = coastHold(selfPose);
    } else if (choreo) {
      let cap = this.config.interceptSpeed * (Number.isFinite(choreo.speedFraction) ? choreo.speedFraction : 0.8);
      if (disruption.phase === 'regroup') cap = Math.min(cap, this.config.patrolSpeed * (hullScale && hullScale.speed > 0 ? hullScale.speed : 1));
      desired = commitPoint(selfPose, intent.formationSlot, cap, intent.formationVelocity);
      desired = separateDesiredFromFriends(desired, selfPose, contactSource.ships, 72);
    } else if (dartLessonPoint) {
      const speed = intent.committedRun === true ? this.config.escapeSpeed : this.config.interceptSpeed;
      desired = commitPoint(selfPose, dartLessonPoint, speed * hullScale.speed * 0.5, ZERO_VEL, true);
    } else if (mustRejoin) {
      desired = trackPoint(selfPose, predictFormationSlot(intent, this.config.formationPredictionTicks), intent.formationVelocity, 1);
    } else {
      desired = desiredForIntent(intent, selfPose, target, contactSource, this.seed, entityId, this.config, this.workCounters, hullScale);
    }
    // LEAN-SIM A2: the goal's track point rides the live target only when this branch aimed it at
    // the target (a hunt or intercept lead, the dart's lesson point on the pilot) and no later
    // stage (level route, recover beat, reflex, rock dodge, crossing) replaced that point.
    const goalBranchPos = this.steeringGoals ? desired.desiredPos : null;
    const goalFollowsTarget = this.steeringGoals && target != null && (huntClosing
      || (!choreo && !!dartLessonPoint)
      || (!choreo && !dartLessonPoint && !mustRejoin && intentSeeksTarget(intent, target)));
    // A closed level (the Foundry): a hull whose straight line to its goal runs into a partition
    // flies through the gap that makes the shortest path. `levelRoute` is only set by a run that
    // has such a level; everywhere else this is one typeof check.
    if (typeof this.config.levelRoute === 'function' && !(choreo && choreo.coast)) {
      const goal = dartLessonPoint || (target && target.pos ? target.pos : (desired.desiredPos || intent.flightPoint || intent.formationSlot || null));
      if (goal && Number.isFinite(goal.x) && Number.isFinite(goal.z)
        && this.config.levelRoute(selfPose.pos.x, selfPose.pos.z, goal.x, goal.z, this.routeScratch)) {
        const scale = hullScale && hullScale.speed > 0 ? hullScale.speed : 1;
        const routeSpeed = huntClosing ? this.config.huntSpeed : this.config.interceptSpeed;
        desired = {
          ...commitPoint(selfPose, { x: this.routeScratch.x, z: this.routeScratch.z }, routeSpeed * scale * (dartLessonPoint ? 0.5 : 1), ZERO_VEL, true),
          levelRoute: true,
        };
      }
    }

    if (disruption.phase === 'recover') {
      // Shaking it off: kill the drift where the shove left the hull and swing the nose toward
      // the slot. No boost, no slot chase until the beat is over.
      const slot = intent.formationSlot || selfPose.pos;
      desired = {
        x: 0, z: 0, arrivalDistance: 0, desiredPos: selfPose.pos, desiredVel: ZERO_VEL, control: 'track',
      };
      intent = { ...intent, faceAngle: Math.atan2(slot.z - selfPose.pos.z, slot.x - selfPose.pos.x) };
    }

    // Pilot reflexes (bounded trigger→impulse reactions: volley jink, hit weave, marked
    // weave, brake-check, pounce, scatter, heat management). Choreographed and
    // enemy-mind-owned hulls are already speaking with intent; emergency kinds already
    // ARE the reaction. Reflexes shape the desired point, never write the thruster
    // request directly, and never bypass ROE or fire authority.
    let reflex = null;
    if (!choreo && reflexAllowedForIntent(intent.kind)) {
      reflex = evaluateReflexes(this.seed, {
        bodyDodgeOnly: mindOwned,
        entityId,
        tick,
        self: selfPose,
        contacts,
        events: perception && perception.events,
        target,
        intent,
        temperament,
        reflexState: runtime.reflex || (runtime.reflex = emptyReflexState()),
      });
      if (reflex && (reflex.lateral || reflex.dodge)) desired = applyReflexToDesired(desired, selfPose, reflex);
      runtime.lastReflex = reflex ? reflex.kind : null;
    } else if (!choreo && runtime.reflex && runtime.reflex.burst) {
      runtime.reflex.burst = null;
    }

    if (!(choreo && choreo.coast)) {
      desired = applyFriendlySeparation(desired, selfPose, contactSource.ships, this.config, this.workCounters, contactIndex ? 'indexed' : 'legacy');
      if (!choreo) {
        desired = applyShipCollisionAvoidance(desired, selfPose, contactSource.ships, intent, this.seed, entityId, tick, runtime, this.config, this.workCounters, contactIndex ? 'indexed' : 'legacy', target);
      }
    }
    desired = applyObstacleAvoidance(desired, selfPose, contactSource.obstacles, intent, this.config, this.workCounters, contactIndex ? 'indexed' : 'legacy');
    if (desired.obstacleAvoidance === true && reflex) {
      reflex = null; // a rock in the dodge cone owns the hull
      runtime.lastReflex = null;
    }
    const speed = Math.hypot(selfPose.vel.x, selfPose.vel.z);
    const commanded = Math.hypot(desired.x, desired.z);
    const intentionalHold = intent.kind === ManeuverKind.HOLD && formationDistance <= this.config.arrivalRadius;
    if (!intentionalHold && !choreo && commanded > 0.2 && speed < this.config.stationarySpeed) runtime.stationaryTicks++;
    else runtime.stationaryTicks = 0;

    // NXI-050: a retreat pinned on one blocked corridor must pick a different legal heading
    // inside the deadlock horizon. Retreat speed is not raised to tunnel the obstacle.
    const retreatPinned = !choreo
      && intent.kind === ManeuverKind.RETREAT
      && desired.obstacleAvoidance === true
      && commanded > 0.2
      && speed < this.config.stationarySpeed;
    const retreatGap = Number.isInteger(runtime.lastRetreatSampleTick)
      ? Math.max(1, tick - runtime.lastRetreatSampleTick)
      : 1;
    runtime.lastRetreatSampleTick = tick;
    if (runtime.invalidRetreatUntil >= tick) {
      // The alternate choice is already committed; do not re-arm the same corridor.
    } else if (retreatPinned) {
      runtime.retreatDeadlockTicks = (runtime.retreatDeadlockTicks || 0) + retreatGap;
    } else {
      runtime.retreatDeadlockTicks = 0;
    }
    const retreatHorizon = !choreo
      && intent.kind === ManeuverKind.RETREAT
      && ((runtime.retreatDeadlockTicks || 0) >= this.config.deadlockClearTicks
        || runtime.invalidRetreatUntil >= tick);
    if (retreatHorizon && !(runtime.invalidRetreatUntil >= tick)) {
      runtime.blockedRetreatX = desired.x;
      runtime.blockedRetreatZ = desired.z;
      runtime.invalidRetreatUntil = tick + this.config.deadlockClearTicks;
      runtime.retreatDeadlockTicks = 0;
    }
    if (retreatHorizon) {
      const bx = runtime.blockedRetreatX || desired.x || 1;
      const bz = runtime.blockedRetreatZ || desired.z || 0;
      const mag = Math.hypot(bx, bz) || 1;
      desired = unit2(-bz / mag, bx / mag);
      desired.obstacleAvoidance = false;
    }

    let kind = huntClosing ? ManeuverKind.INTERCEPT : (mustRejoin ? ManeuverKind.FORMATION : intent.kind);
    let reason = mustRejoin ? 'formation_bound_exceeded' : intent.reason || 'action_intent';
    if (disruption.phase === 'recover') {
      kind = ManeuverKind.HOLD;
      reason = 'formation_recover';
    } else if (disruption.phase === 'regroup') {
      reason = 'formation_regroup';
    } else if (disruption.phase === 'broken') {
      reason = 'formation_broken';
    }
    if (!choreo && (retreatHorizon || runtime.stationaryTicks >= this.config.stationaryLimitTicks || runtime.clearUntilTick >= tick)) {
      if (!retreatHorizon && runtime.clearUntilTick < tick) runtime.clearUntilTick = tick + this.config.deadlockClearTicks;
      if (!retreatHorizon) {
        const side = hashUnit(this.seed, entityId, 'deadlock') < 0.5 ? -1 : 1;
        desired = unit2(Math.cos(selfPose.rot) - Math.sin(selfPose.rot) * side * 0.8, Math.sin(selfPose.rot) + Math.cos(selfPose.rot) * side * 0.8);
        reason = 'stationary_watchdog';
      } else {
        reason = 'retreat_corridor_invalid';
      }
      kind = ManeuverKind.CLEAR_DEADLOCK;
      runtime.stationaryTicks = 0;
    }

    const rawDesiredUnit = unit2(desired.x, desired.z, Math.cos(selfPose.rot), Math.sin(selfPose.rot));
    // Row 491 (FIGHT-READ): a reversal is the ship committing to a new arc. More than 0.4 of them
    // per second reads as thrashing, not piloting — no attack cycle stays visible. Outside an
    // emergency lane (obstacle dodge, retreat, tether escape, deadlock clear) or a live reflex
    // dodge (the rare telegraphed dodge), a second reversal inside the window is denied: the
    // pilot finishes the committed arc instead of snap-reversing on the spot.
    let desiredUnit = rawDesiredUnit;
    {
      const reversing = Number.isFinite(runtime.lastDesiredUnitX)
        && (runtime.lastDesiredUnitX * rawDesiredUnit.x + runtime.lastDesiredUnitZ * rawDesiredUnit.z) < REVERSAL_DOT;
      if (reversing) {
        const exempt = desired.obstacleAvoidance === true
          || reflex != null
          || huntClosing
          || kind === ManeuverKind.RETREAT
          || kind === ManeuverKind.ESCAPE_TETHER
          || kind === ManeuverKind.CLEAR_DEADLOCK;
        if (!exempt) {
          if (tick < (runtime.reversalHoldUntilTick || -1)) {
            desiredUnit = { x: runtime.lastDesiredUnitX, z: runtime.lastDesiredUnitZ };
          } else {
            runtime.reversalHoldUntilTick = tick + REVERSAL_WINDOW_TICKS;
          }
        }
      }
      runtime.lastDesiredUnitX = desiredUnit.x;
      runtime.lastDesiredUnitZ = desiredUnit.z;
    }
    if (this.steeringGoals) {
      return this._planSteeringGoal(entityId, tick, runtime, {
        self, choreo, selfPose, intent, target, huntClosing, dartLessonPoint, disruption, desired, reflex,
        kind, reason, desiredUnit, rawDesiredUnit, measuredWy, formationDistance, formationBound, hullScale,
        temperament, speed, intentionalHold, mustRejoin, rejoinDistance, directive,
        goalBranchPos, goalFollowsTarget,
      });
    }
    // Some combat phases hold or return to a formation point while charging a fixed gun. Keep the
    // translational request pointed at that slot, but let the authored intent explicitly aim the
    // ship's nose at its target so HOLD does not turn a firing window into deterministic misses.
    // An obstacle dodge is translational — the tracked route drives the forward/strafe channels
    // whatever the nose points at, so a rock in the dodge cone must not steal the firing face.
    // Vetoing it made every ring pass through arena cover a firing blackout: the nose chased the
    // whipping dodge route and fixed mounts sprayed past a stationary target (D38).
    // A dodging pilot sacrifices the firing face during the jink; a gunner keeps the nose
    // on target through everything short of an obstacle dodge.
    // A doctrine that commits a firing corridor or a mass-committed charge publishes an absolute
    // faceAngle: the nose rides that bearing through the window, so a dodged target cannot pull
    // the line back onto itself. A reflex dodge still drops the override — hull integrity beats
    // commitment.
    const facingUnit = !dartLessonPoint && !(reflex && reflex.dropAim) && Number.isFinite(intent.faceAngle)
      ? { x: Math.cos(intent.faceAngle), z: Math.sin(intent.faceAngle) }
      : !dartLessonPoint && intent.faceTarget === true && target && !(reflex && reflex.dropAim)
        ? unit2(target.pos.x - selfPose.pos.x, target.pos.z - selfPose.pos.z, desiredUnit.x, desiredUnit.z)
        : desiredUnit;
    const heading = Math.atan2(facingUnit.z, facingUnit.x);
    const angleError = wrapAngle(heading - selfPose.rot);
    // The commanded heading itself moves (a target bearing rotates as both ships fly). A
    // rate-only loop can only match that motion by holding a constant lag — measured: a wasp
    // on a strike run parked ~28 deg off the player through the whole fire window and missed.
    // Differentiate the commanded heading between plan calls and feed it forward so the rate
    // channel tracks the bearing instead of lagging it.
    const headingGapTicks = Number.isInteger(runtime.lastHeadingTick) ? Math.max(1, tick - runtime.lastHeadingTick) : 1;
    const headingRate = Number.isFinite(runtime.lastHeading)
      ? wrapAngle(heading - runtime.lastHeading) / (headingGapTicks / 60)
      : 0;
    runtime.lastHeading = heading;
    runtime.lastHeadingTick = tick;
    const forwardDot = Math.cos(selfPose.rot) * desiredUnit.x + Math.sin(selfPose.rot) * desiredUnit.z;
    const rightDot = -Math.sin(selfPose.rot) * desiredUnit.x + Math.cos(selfPose.rot) * desiredUnit.z;
    const arrival = desired.arrivalDistance == null ? Infinity : desired.arrivalDistance;
    const slowRadius = choreo && !choreo.coast && !huntClosing
      ? this.config.arrivalRadius
      : approachSlowRadius(kind, formationBound, this.config, intent);
    const envelope = motionEnvelope(kind, intent, arrival, formationDistance, formationBound, this.config, hullScale);
    if (choreo && !choreo.coast && !huntClosing) {
      const frac = Number.isFinite(choreo.speedFraction) ? choreo.speedFraction : 0.8;
      envelope.maxSpeed = this.config.interceptSpeed * (hullScale && hullScale.speed > 0 ? hullScale.speed : 1) * frac;
    }
    if (huntClosing) {
      // The hunt order owns the closing budget: boost speed, still inside the hull's own
      // physical limit. The temperament scaling below keeps each pilot's appetite intact.
      const scale = hullScale && hullScale.speed > 0 ? hullScale.speed : 1;
      envelope.maxSpeed = this.config.huntSpeed * scale;
      envelope.maxClosingSpeed = envelope.maxSpeed * 1.5;
    }
    if (!choreo) {
      // Verve is the pilot's speed appetite; reflex bursts and hot plates gate it further.
      envelope.maxSpeed *= 0.88 + 0.24 * temperament.verve;
      if (reflex) {
        envelope.maxSpeed = Math.max(6, envelope.maxSpeed * reflex.speedScale);
        if (Number.isFinite(envelope.maxClosingSpeed)) {
          envelope.maxClosingSpeed *= Math.min(1, reflex.speedScale);
        }
      }
    }
    // Authored civilian waypoints can themselves travel faster than the stationary
    // intercept budget (e.g. a 160-WU ring at 0.55 rad/s). Close in that moving frame
    // using the existing approach allowance; physical propulsion still caps the hull.
    // An obstacle dodge owns its slower emergency route and never inherits this budget.
    if (intent.reason?.startsWith('vignette_motion:') && intent.targetId == null
      && intent.formationVelocity && !desired.obstacleAvoidance && !reflex) {
      const pointSpeed = Math.hypot(intent.formationVelocity.x, intent.formationVelocity.z);
      if (pointSpeed > 0) envelope.maxSpeed = Math.max(envelope.maxSpeed,
        pointSpeed + this.config.maxApproachClosingSpeed * hullScale.closing);
    }
    if (disruption.phase === 'recover' || disruption.phase === 'regroup') {
      const scale = hullScale && hullScale.speed > 0 ? hullScale.speed : 1;
      envelope.maxSpeed = Math.min(envelope.maxSpeed,
        (disruption.phase === 'recover' ? this.config.holdSpeed : this.config.patrolSpeed) * scale);
    }
    if (kind === ManeuverKind.ORBIT && target) {
      const ringRadius = Number.isFinite(intent.preferredRange) ? intent.preferredRange : this.config.orbitRadius;
      if (distance2(selfPose.pos, target.pos) > ringRadius + this.config.orbitFarClosingMargin) {
        envelope.maxClosingSpeed = this.config.interceptSpeed * this.config.orbitFarClosingScale *
          (hullScale && hullScale.closing > 0 ? hullScale.closing : 1);
      }
    }
    const slowDartApproach = dartLessonPoint && kind === ManeuverKind.INTERCEPT;
    if (slowDartApproach) {
      envelope.maxSpeed *= 0.5;
      envelope.maxClosingSpeed *= 0.5;
    }
    const closing = target ? closingSpeed(selfPose, target) : 0;
    const localClosingLimit = target
      ? closeApproachLimit(kind, intent, selfPose, target, this.config, envelope.maxClosingSpeed)
      : envelope.maxClosingSpeed;
    const velocityAlongDesired = selfPose.vel.x * desiredUnit.x + selfPose.vel.z * desiredUnit.z;
    const speedLimited = speed > envelope.maxSpeed + this.config.speedBrakeSlack;
    const closingLimited = target && closing > localClosingLimit + this.config.closingBrakeSlack;
    let throttle = arrival < slowRadius ? saturate(arrival / slowRadius) : 1;

    if (envelope.maxSpeed > 0 && speed > envelope.maxSpeed) {
      const over = speed - envelope.maxSpeed;
      throttle *= clamp(1 - over / Math.max(envelope.maxSpeed, 1), 0, 1);
    }
    const turnGate = this.config.turnBeforeBurnAngle * hullScale.turnBeforeBurn;
    if (Math.abs(angleError) > turnGate) throttle *= 0.35;
    if (velocityAlongDesired > envelope.maxSpeed) throttle *= 0.25;

    const allowReverse = kind === ManeuverKind.HOLD || kind === ManeuverKind.FORMATION || speedLimited;
    const tracked = desired.control === 'track' && desired.desiredPos && kind !== ManeuverKind.CLEAR_DEADLOCK;
    let rawForward;
    let rawRight;
    // A cohort ballistic dodge is the same class of emergency as a reflex jink: the
    // thrown body is ballistic and cannot yield, so formation strafe authority and the
    // gentle input slew would deliver the escape line too late (M11 5↔6 graze).
    const choreoDodge = !!(choreo && choreo.dodge);
    const lateralBurst = isLateralBurst(reflex) || choreoDodge;
    const strafeAuthority = lateralBurst
      ? Math.max(strafeAuthorityForKind(kind), this.config.reflexStrafeAuthority)
      : strafeAuthorityForKind(kind);
    if (tracked) {
      const axes = desiredAxes(selfPose, desired, desiredUnit, hullScale, this.config);
      rawForward = allowReverse ? axes.forward : Math.max(0, axes.forward);
      rawRight = axes.right * strafeAuthority;
      if (choreoDodge) {
        // The dodge line typically sits well off the nose — the escape needs the hull's
        // reverse and strafe thrusters at full deflection, so the turn-before-burn cut
        // and the gentle PD demand must not starve the channels mid-escape (M11 5↔6).
        rawForward = clamp(rawForward * this.config.dodgeChannelGain, -1, 1);
        rawRight = clamp(rawRight * this.config.dodgeChannelGain, -1, 1);
      } else if (Math.abs(angleError) > turnGate) {
        rawForward *= 0.35;
      }
      if (envelope.maxSpeed > 0 && speed > envelope.maxSpeed) rawForward *= throttle;
    } else {
      rawForward = (allowReverse ? forwardDot : Math.max(0, forwardDot)) * throttle;
      rawRight = rightDot * (lateralBurst ? Math.max(throttle, this.config.reflexStrafeAuthority) : throttle) * strafeAuthority;
    }
    if (speedLimited || (!intent.crossingLane && closingLimited)) {
      rawForward = Math.min(rawForward, speedLimited ? 0.04 : 0.18);
      if (!intent.crossingLane && !lateralBurst) {
        rawRight *= 0.35;
      }
    }
    if (intentionalHold) {
      rawForward = 0;
      rawRight = 0;
    }
    if (choreo && choreo.coast && !huntClosing && !desired.obstacleAvoidance) {
      rawForward = 0;
      rawRight = 0;
    }

    const emergencyManeuver = desired.obstacleAvoidance || desired.obstacleBrake
      || kind === ManeuverKind.RETREAT || kind === ManeuverKind.ESCAPE_TETHER;
    // Row 491 wind-up tell: during the doctrine's telegraph cue the hull settles onto the
    // attack line — reduced turn authority and calmer inputs (straightening), never an
    // emergency lane (choreographed hulls fly authored beats, not the tell).
    const windupTell = !choreo && intent.windup === true;
    const rawTorqueYaw = choreo && choreo.coast && !desired.obstacleAvoidance
      ? 0
      : yawRateTorqueFor(angleError, measuredWy, headingRate, kind, this.config, hullScale,
        windupTell ? WINDUP_TURN_SCALE : 1);
    // Poise scales control slew: a calm pilot leans into inputs, a twitchy one snaps. A wind-up
    // leans further — the tell is a steadying, not a twitch.
    const poiseSlew = (1.18 - 0.7 * temperament.poise) / (windupTell ? WINDUP_SLEW_CALM : 1);
    const smooth = smoothControls(runtime, tick, {
      forward: rawForward,
      right: rawRight,
      torqueYaw: rawTorqueYaw,
    }, this.config, { emergency: emergencyManeuver || lateralBurst, dodge: choreoDodge, slew: hullScale.slew * poiseSlew });

    const boostWanted = ((kind === ManeuverKind.RETREAT || kind === ManeuverKind.ESCAPE_TETHER || kind === ManeuverKind.CLEAR_DEADLOCK) &&
      speed < envelope.maxSpeed * 0.85 && Math.abs(angleError) < 0.78)
      || (huntClosing && speed < envelope.maxSpeed * 0.95 && Math.abs(angleError) < 0.62)
      || (reflex != null && reflex.boost === true && Math.abs(angleError) < 0.9);
    const boost = boostWanted && !slowDartApproach && !desired.obstacleAvoidance && !desired.obstacleBrake
      && !(reflex && reflex.simmer) && !disruption.active
      && selfPose.energyFraction >= this.config.minBoostEnergyFraction && selfPose.heatFraction <= this.config.maxBoostHeatFraction;
    const slotSpeed = choreo && choreo.slotVel
      ? Math.hypot(choreo.slotVel.x || 0, choreo.slotVel.z || 0)
      : 0;
    // crossingLane strips the arrival brake (a committed charge/flyby pass must not slow into
    // its own run point), but defensive reflexes still beat commitment: reflex.brake fires only
    // on an imminent closing contact, the same exception dropAim takes against faceAngle.
    const brake = desired.obstacleBrake || (choreo && choreo.coast
      ? false
      : (intent.crossingLane ? speedLimited : (speedLimited || closingLimited)) || (reflex != null && reflex.brake === true) || (!desired.contactSeek && !(choreo && slotSpeed > 12) && (kind === ManeuverKind.HOLD || kind === ManeuverKind.FORMATION) &&
        arrival < slowRadius && speed > Math.max(4, arrival / 2)));
    const trajectory = this.includeTrajectory
      ? buildTrajectory(selfPose, desiredUnit, speed, tick, this.config.trajectoryHorizonTicks, envelope.maxSpeed)
      : EMPTY_TRAJECTORY;
    const request = makeThrusterRequest(entityId, tick, {
      kind,
      forceLocal: { forward: smooth.forward, right: smooth.right },
      torqueYaw: smooth.torqueYaw,
      boost,
      brake,
      targetHeading: heading,
      horizonTicks: this.includeTrajectory ? this.config.trajectoryHorizonTicks : 1,
      trajectory,
      reason,
    }, { freeze: this.freeze });
    runtime.lastKind = kind;
    runtime.lastRequest = request;

    if (this.trace) {
      this.trace.emit({
        tick,
        layer: TraceLayer.MANEUVER,
        entityId,
        squadId: directive && directive.squadId,
        decision: 'plan_trajectory_and_thrusters',
        selected: request,
        candidates: [
          { kind: intent.kind, reason: intent.reason, formationDistance },
          { kind: ManeuverKind.FORMATION, eligible: mustRejoin, bound: formationBound, rejoinDistance },
          { kind: ManeuverKind.CLEAR_DEADLOCK, stationaryTicks: runtime.stationaryTicks },
        ],
        context: {
          targetId: target && target.id,
          speed,
          speedBudget: envelope.maxSpeed,
          closingSpeed: closing,
          closingLimit: localClosingLimit,
          speedLimited,
          closingLimited,
          angleError,
          rawForward,
          rawRight,
          rawTorqueYaw,
          energyFraction: selfPose.energyFraction,
          heatFraction: selfPose.heatFraction,
          breakFormation: intent.breakFormation,
          faceTarget: intent.faceTarget === true && !!target,
          obstacleAvoidance: desired.obstacleAvoidance === true,
          heading,
          reflex: reflex ? reflex.kind : null,
          temperament: temperament.id,
        },
      });
    }
    return request;
  }

  /**
   * LEAN-SIM A2: the plan tail under SF_SIM_LEAN. Every plan-level decision (kind, track point or
   * world direction, heading mode, envelope, slow radius, strafe authority, turn scale, slew,
   * emergency/dodge, angle gate, boost/brake eligibility) is frozen into a goal; the controls come
   * from steerGoalControls on the plan pose, so on the plan tick they are exactly what the shipped
   * tail computes. Between plans the steering motor re-runs the same law from the live pose.
   */
  _planSteeringGoal(entityId, tick, runtime, c) {
    const config = this.config;
    const { choreo, selfPose, intent, target, huntClosing, dartLessonPoint, disruption, desired, reflex,
      kind, reason, desiredUnit, hullScale, temperament } = c;
    const dropAim = !!(reflex && reflex.dropAim);
    const faceAngle = !dartLessonPoint && !dropAim && Number.isFinite(intent.faceAngle);
    const faceTarget = !faceAngle && !dartLessonPoint && intent.faceTarget === true && !!target && !dropAim;
    const facingUnit = faceAngle
      ? { x: Math.cos(intent.faceAngle), z: Math.sin(intent.faceAngle) }
      : faceTarget
        ? unit2(target.pos.x - selfPose.pos.x, target.pos.z - selfPose.pos.z, desiredUnit.x, desiredUnit.z)
        : desiredUnit;
    const heading = Math.atan2(facingUnit.z, facingUnit.x);
    const arrival = desired.arrivalDistance == null ? Infinity : desired.arrivalDistance;
    const slowRadius = choreo && !choreo.coast && !huntClosing
      ? config.arrivalRadius
      : approachSlowRadius(kind, c.formationBound, config, intent);
    const envelope = motionEnvelope(kind, intent, arrival, c.formationDistance, c.formationBound, config, hullScale);
    if (choreo && !choreo.coast && !huntClosing) {
      const frac = Number.isFinite(choreo.speedFraction) ? choreo.speedFraction : 0.8;
      envelope.maxSpeed = config.interceptSpeed * (hullScale && hullScale.speed > 0 ? hullScale.speed : 1) * frac;
    }
    if (huntClosing) {
      const scale = hullScale && hullScale.speed > 0 ? hullScale.speed : 1;
      envelope.maxSpeed = config.huntSpeed * scale;
      envelope.maxClosingSpeed = envelope.maxSpeed * 1.5;
    }
    if (!choreo) {
      envelope.maxSpeed *= 0.88 + 0.24 * temperament.verve;
      if (reflex) {
        envelope.maxSpeed = Math.max(6, envelope.maxSpeed * reflex.speedScale);
        if (Number.isFinite(envelope.maxClosingSpeed)) {
          envelope.maxClosingSpeed *= Math.min(1, reflex.speedScale);
        }
      }
    }
    if (intent.reason?.startsWith('vignette_motion:') && intent.targetId == null
      && intent.formationVelocity && !desired.obstacleAvoidance && !reflex) {
      const pointSpeed = Math.hypot(intent.formationVelocity.x, intent.formationVelocity.z);
      if (pointSpeed > 0) envelope.maxSpeed = Math.max(envelope.maxSpeed,
        pointSpeed + config.maxApproachClosingSpeed * hullScale.closing);
    }
    if (disruption.phase === 'recover' || disruption.phase === 'regroup') {
      const scale = hullScale && hullScale.speed > 0 ? hullScale.speed : 1;
      envelope.maxSpeed = Math.min(envelope.maxSpeed,
        (disruption.phase === 'recover' ? config.holdSpeed : config.patrolSpeed) * scale);
    }
    if (kind === ManeuverKind.ORBIT && target) {
      const ringRadius = Number.isFinite(intent.preferredRange) ? intent.preferredRange : config.orbitRadius;
      if (distance2(selfPose.pos, target.pos) > ringRadius + config.orbitFarClosingMargin) {
        envelope.maxClosingSpeed = config.interceptSpeed * config.orbitFarClosingScale *
          (hullScale && hullScale.closing > 0 ? hullScale.closing : 1);
      }
    }
    const slowDartApproach = dartLessonPoint && kind === ManeuverKind.INTERCEPT;
    if (slowDartApproach) {
      envelope.maxSpeed *= 0.5;
      envelope.maxClosingSpeed *= 0.5;
    }
    const localClosingLimit = target
      ? closeApproachLimit(kind, intent, selfPose, target, config, envelope.maxClosingSpeed)
      : envelope.maxClosingSpeed;
    const turnGate = config.turnBeforeBurnAngle * hullScale.turnBeforeBurn;
    const tracked = !!(desired.control === 'track' && desired.desiredPos && kind !== ManeuverKind.CLEAR_DEADLOCK);
    const choreoDodge = !!(choreo && choreo.dodge);
    const lateralBurst = isLateralBurst(reflex) || choreoDodge;
    const strafeAuthority = lateralBurst
      ? Math.max(strafeAuthorityForKind(kind), config.reflexStrafeAuthority)
      : strafeAuthorityForKind(kind);
    const emergencyManeuver = desired.obstacleAvoidance || desired.obstacleBrake
      || kind === ManeuverKind.RETREAT || kind === ManeuverKind.ESCAPE_TETHER;
    const windupTell = !choreo && intent.windup === true;
    const poiseSlew = (1.18 - 0.7 * temperament.poise) / (windupTell ? WINDUP_SLEW_CALM : 1);
    const coast = !!(choreo && choreo.coast);
    const slotSpeed = choreo && choreo.slotVel
      ? Math.hypot(choreo.slotVel.x || 0, choreo.slotVel.z || 0)
      : 0;
    const boostAllowed = !slowDartApproach && !desired.obstacleAvoidance && !desired.obstacleBrake
      && !(reflex && reflex.simmer) && !disruption.active
      && selfPose.energyFraction >= config.minBoostEnergyFraction && selfPose.heatFraction <= config.maxBoostHeatFraction;

    const point = tracked ? desired.desiredPos : null;
    const pointX = point ? point.x : selfPose.pos.x;
    const pointZ = point ? point.z : selfPose.pos.z;
    // The live direction follows the track point only when the plan itself steered straight at
    // it (not a blended separation/pass-around line, not a reversal the governor held).
    let pointUnit = false;
    if (tracked && desiredUnit === c.rawDesiredUnit) {
      const pdx = pointX - selfPose.pos.x;
      const pdz = pointZ - selfPose.pos.z;
      const plen = Math.hypot(pdx, pdz);
      pointUnit = plen > 1e-9 && Math.abs(pdx / plen - desiredUnit.x) < 1e-6 && Math.abs(pdz / plen - desiredUnit.z) < 1e-6;
    }
    const arrivalLive = tracked
      && Math.hypot(pointX - selfPose.pos.x, pointZ - selfPose.pos.z) === arrival;
    const targetLive = !!target && target.visible !== false;
    const followTarget = c.goalFollowsTarget && targetLive && tracked && desired.desiredPos === c.goalBranchPos;
    const exemptReversal = desired.obstacleAvoidance === true || reflex != null || huntClosing
      || kind === ManeuverKind.RETREAT || kind === ManeuverKind.ESCAPE_TETHER || kind === ManeuverKind.CLEAR_DEADLOCK;

    let flags = 0;
    if (tracked) flags |= GOAL.TRACKED;
    if (pointUnit) flags |= GOAL.POINT_UNIT;
    if (faceAngle) flags |= GOAL.FACE_ANGLE;
    if (faceTarget) flags |= GOAL.FACE_TARGET;
    if (followTarget) flags |= GOAL.FOLLOW_TARGET;
    if (targetLive) flags |= GOAL.TARGET_LIVE;
    if (target) flags |= GOAL.HAS_TARGET;
    if (kind === ManeuverKind.HOLD || kind === ManeuverKind.FORMATION) flags |= GOAL.ALLOW_REVERSE;
    if (choreoDodge) flags |= GOAL.CHOREO_DODGE;
    if (lateralBurst) flags |= GOAL.LATERAL_BURST;
    if (intent.crossingLane) flags |= GOAL.CROSSING;
    if (c.intentionalHold) flags |= GOAL.INTENTIONAL_HOLD;
    if (coast && !huntClosing && !desired.obstacleAvoidance) flags |= GOAL.COAST_NO_DRIVE;
    if (coast && !desired.obstacleAvoidance) flags |= GOAL.COAST_NO_TORQUE;
    if (coast) flags |= GOAL.COAST;
    if (emergencyManeuver || lateralBurst) flags |= GOAL.EMERGENCY;
    if (kind === ManeuverKind.RETREAT || kind === ManeuverKind.ESCAPE_TETHER || kind === ManeuverKind.CLEAR_DEADLOCK) flags |= GOAL.BOOST_ESCAPE;
    if (huntClosing) flags |= GOAL.BOOST_HUNT;
    if (reflex != null && reflex.boost === true) flags |= GOAL.BOOST_REFLEX;
    if (boostAllowed) flags |= GOAL.BOOST_ALLOWED;
    if (desired.obstacleBrake) flags |= GOAL.OBSTACLE_BRAKE;
    if (reflex != null && reflex.brake === true) flags |= GOAL.REFLEX_BRAKE;
    if (!desired.contactSeek && !(choreo && slotSpeed > 12)
      && (kind === ManeuverKind.HOLD || kind === ManeuverKind.FORMATION)) flags |= GOAL.ARRIVAL_BRAKE;
    if (exemptReversal) flags |= GOAL.EXEMPT_REVERSAL;
    if (arrivalLive) flags |= GOAL.ARRIVAL_LIVE;

    const desiredVel = tracked ? (desired.desiredVel || ZERO_VEL) : ZERO_VEL;
    // Flat scalars only: the goal rides the saved tactical runtime (decisions, last requests), so
    // it stays small and its ids use the names the save's rebinding rewrites. It carries no
    // occupant generation: a warm run and its cold Continue must hold the same decision record,
    // and a recycled id is already covered (entity:spawned / entity:destroyed forget the hull's
    // planner runtime and cached decision, so an old goal can never reach the motor).
    const goal = {
      planTick: tick,
      entityId,
      kind,
      flags,
      pointX,
      pointZ,
      velX: desiredVel.x || 0,
      velZ: desiredVel.z || 0,
      unitX: desiredUnit.x,
      unitZ: desiredUnit.z,
      selfX: selfPose.pos.x,
      selfZ: selfPose.pos.z,
      targetId: target ? target.id : null,
      targetX: target ? target.pos.x : 0,
      targetZ: target ? target.pos.z : 0,
      targetVX: target && target.vel ? finite(target.vel.x) : 0,
      targetVZ: target && target.vel ? finite(target.vel.z) : 0,
      heading,
      arrival,
      maxSpeed: envelope.maxSpeed,
      closingLimit: localClosingLimit,
      slowRadius,
      strafe: strafeAuthority,
      turnGate,
      slew: hullScale.slew * poiseSlew,
      turnScale: windupTell ? WINDUP_TURN_SCALE : 1,
      hullTrack: finite(hullScale.track),
      hullDamp: finite(hullScale.damp),
      hullAccel: finite(hullScale.accel),
      hullStrafe: finite(hullScale.strafe),
      hullYaw: finite(hullScale.yaw),
      forward: 0,
      right: 0,
      torqueYaw: 0,
    };
    const out = steerGoalControls(goal, kind, runtime, config, selfPose, target, tick, c.measuredWy, this.goalOut);
    // What the request will carry, normalized exactly as makeThrusterRequest does: the motor
    // stands down when a downstream shaper changed any of it.
    goal.forward = clamp(finite(out.forward, 0), -1, 1);
    goal.right = clamp(finite(out.right, 0), -1, 1);
    goal.torqueYaw = clamp(finite(out.torqueYaw, 0), -1, 1);
    if (out.boost) goal.flags |= GOAL.PLANNED_BOOST;
    if (out.brake) goal.flags |= GOAL.PLANNED_BRAKE;
    Object.freeze(goal);

    const trajectory = this.includeTrajectory
      ? buildTrajectory(selfPose, desiredUnit, c.speed, tick, config.trajectoryHorizonTicks, envelope.maxSpeed)
      : EMPTY_TRAJECTORY;
    const request = makeThrusterRequest(entityId, tick, {
      kind,
      forceLocal: { forward: out.forward, right: out.right },
      torqueYaw: out.torqueYaw,
      boost: out.boost,
      brake: out.brake,
      targetHeading: out.heading,
      horizonTicks: this.includeTrajectory ? config.trajectoryHorizonTicks : 1,
      trajectory,
      reason,
      goal,
    }, { freeze: this.freeze });
    STEERING_GOAL_PLANNER.set(goal, this);
    runtime.lastKind = kind;
    runtime.lastRequest = request;

    if (this.trace) {
      this.trace.emit({
        tick,
        layer: TraceLayer.MANEUVER,
        entityId,
        squadId: c.directive && c.directive.squadId,
        decision: 'plan_trajectory_and_thrusters',
        selected: request,
        candidates: [
          { kind: intent.kind, reason: intent.reason, formationDistance: c.formationDistance },
          { kind: ManeuverKind.FORMATION, eligible: c.mustRejoin, bound: c.formationBound, rejoinDistance: c.rejoinDistance },
          { kind: ManeuverKind.CLEAR_DEADLOCK, stationaryTicks: runtime.stationaryTicks },
        ],
        context: {
          targetId: target && target.id,
          speed: c.speed,
          speedBudget: envelope.maxSpeed,
          closingSpeed: out.closing,
          closingLimit: localClosingLimit,
          speedLimited: out.speedLimited,
          closingLimited: out.closingLimited,
          angleError: out.angleError,
          rawForward: out.rawForward,
          rawRight: out.rawRight,
          rawTorqueYaw: out.rawTorqueYaw,
          energyFraction: selfPose.energyFraction,
          heatFraction: selfPose.heatFraction,
          breakFormation: intent.breakFormation,
          faceTarget: intent.faceTarget === true && !!target,
          obstacleAvoidance: desired.obstacleAvoidance === true,
          heading: out.heading,
          reflex: reflex ? reflex.kind : null,
          temperament: temperament.id,
          steeringGoal: true,
        },
      });
    }
    return request;
  }

  /**
   * SFQ-B043 displacement state for one formation member. Detects a tumble that just ended or an
   * external velocity kick (a jump larger than the hull's own accel authority over the plan gap,
   * x DISRUPT_KICK_MARGIN, never below DISRUPT_KICK_FLOOR_WU_S), then walks RECOVER -> REGROUP ->
   * (rejoined | broken). Returns one of the frozen DISRUPT_* views.
   */
  _stepDisruption(runtime, ctx) {
    const { tick, directive, selfPose, hullScale, formationMember, formationDistance, rejoinDistance } = ctx;
    const vel = selfPose.vel || ZERO_VEL;
    let triggered = runtime.wasTumbling === true;
    if (!triggered && formationMember && Number.isFinite(runtime.lastVelX)) {
      const gap = Number.isInteger(runtime.lastVelTick) ? clamp(tick - runtime.lastVelTick, 1, 30) : 1;
      const authority = this.config.desiredMaxForwardAccel * (hullScale && hullScale.accel > 0 ? hullScale.accel : 1);
      const threshold = Math.max(DISRUPT_KICK_FLOOR_WU_S, DISRUPT_KICK_MARGIN * authority * gap / 60);
      triggered = Math.hypot(vel.x - runtime.lastVelX, vel.z - runtime.lastVelZ) > threshold;
    }
    runtime.wasTumbling = false;
    runtime.lastVelX = vel.x;
    runtime.lastVelZ = vel.z;
    runtime.lastVelTick = tick;

    let d = runtime.disrupt || null;
    const key = `${directive && directive.squadId}|${directive && directive.tactic}|${directive && directive.formation && directive.formation.kind}`;
    if (d && (!formationMember || d.key !== key)) {
      runtime.disrupt = d = null;
    }
    if (!formationMember) return DISRUPT_NONE;
    if (!d) {
      if (!triggered) return DISRUPT_NONE;
      runtime.disrupt = d = {
        phase: 'recover',
        recoverUntil: tick + DISRUPT_RECOVER_TICKS,
        limitTick: tick + DISRUPT_HARD_LIMIT_TICKS,
        key,
      };
    }
    if (d.phase === 'broken') {
      if (formationDistance <= rejoinDistance * DISRUPT_BROKEN_REJOIN_FRACTION) {
        runtime.disrupt = null;
        return DISRUPT_NONE;
      }
      return DISRUPT_BROKEN;
    }
    if (tick >= d.limitTick) {
      if (formationDistance > rejoinDistance) {
        d.phase = 'broken';
        return DISRUPT_BROKEN;
      }
      runtime.disrupt = null;
      return DISRUPT_NONE;
    }
    if (d.phase === 'recover') {
      if (tick < d.recoverUntil) return DISRUPT_RECOVER;
      if (formationDistance <= rejoinDistance) {
        runtime.disrupt = null;
        return DISRUPT_NONE;
      }
      d.phase = 'regroup';
    }
    if (formationDistance <= rejoinDistance) {
      runtime.disrupt = null;
      return DISRUPT_NONE;
    }
    return DISRUPT_REGROUP;
  }

  forget(entityId) {
    this.byEntity.delete(entityId);
    if (this.squadFrames && typeof this.squadFrames.forget === 'function') this.squadFrames.forget(entityId);
  }

  getWorkCounters() {
    return this.workCounters ? { ...this.workCounters } : null;
  }

  _contactIndexFor(perception, targetId) {
    const contacts = perception && Array.isArray(perception.contacts) ? perception.contacts : [];
    // PerceptionMemory owns this monotonic revision. It is the only reliable way to notice a
    // same-array, same-tick update (including contact replacement/reclassification) without
    // rescanning every contact just to fingerprint the snapshot. Unversioned/ad-hoc perceptions
    // fail closed to a per-call index, so callers never receive a stale cached classification.
    const revision = perception && Number.isInteger(perception.revision) ? perception.revision : null;
    const cacheable = revision !== null && perception && typeof perception === 'object';
    let index = cacheable ? this.contactIndexes.get(perception) : null;
    if (index && index.contacts === contacts && index.tick === perception.tick && index.self === perception.self && index.revision === revision) {
      if (!sameContactId(index.targetId, targetId)) {
        index.targetId = targetId;
        index.target = null;
        if (targetId != null) {
          for (const contact of contacts) {
            if (this.workCounters) this.workCounters.indexedContactVisits++;
            if (!sameContactId(contact.id, targetId)) continue;
            index.target = contact;
            break;
          }
        }
      }
      return index;
    }
    if (!index) {
      index = {
        contacts: null,
        tick: null,
        self: null,
        revision: null,
        targetId: null,
        target: null,
        ships: [],
        tethers: [],
        obstacles: [],
      };
      if (cacheable) this.contactIndexes.set(perception, index);
    }
    index.contacts = contacts;
    index.tick = perception && perception.tick;
    index.self = perception && perception.self;
    index.revision = revision;
    index.targetId = targetId;
    index.target = null;
    index.ships.length = 0;
    index.tethers.length = 0;
    index.obstacles.length = 0;
    if (this.workCounters) this.workCounters.contactIndexBuilds++;
    // A plan looks up one target. Resolve its first matching row in the existing lane scan.
    let seekTarget = targetId != null;
    for (const contact of contacts) {
      if (this.workCounters) {
        this.workCounters.indexedContactVisits++;
      }
      if (seekTarget && sameContactId(contact.id, targetId)) {
        index.target = contact;
        seekTarget = false;
      }
      if (contact.kind === ContactKind.SHIP) index.ships.push(contact);
      if (contact.kind === ContactKind.TETHER) index.tethers.push(contact);
      if (contact.kind === ContactKind.HAZARD || contact.tags.includes('solid')) index.obstacles.push(contact);
    }
    return index;
  }

  inspect(entityId = null) {
    if (entityId != null) return freezeRuntime(this.byEntity.get(entityId));
    const out = {};
    for (const [id, state] of this.byEntity) out[String(id)] = freezeRuntime(state);
    return Object.freeze(out);
  }
}

// ---------------------------------------------------------------------------------------------
// LEAN-SIM A2 steering goal: the plan's decisions as flat scalars, and the one control law that
// turns a goal plus a pose into thruster controls. plan() runs it on the plan pose (so the plan
// tick's controls are exactly the shipped tail's); the steering motor runs it on the live pose on
// every step after, until the next plan replaces the goal.
// ---------------------------------------------------------------------------------------------

export const STEERING_GOAL_FLAG = Object.freeze({
  TRACKED: 1,               // tracked desired: PD on the track point + desired velocity
  POINT_UNIT: 1 << 1,       // the desired direction is the live bearing to the track point
  FACE_ANGLE: 1 << 2,       // nose held on the frozen heading
  FACE_TARGET: 1 << 3,      // nose on the target's bearing
  FOLLOW_TARGET: 1 << 4,    // track point = live target + the plan's offset from it
  TARGET_LIVE: 1 << 5,      // the target was a live sighting at plan time: the motor may read it
  HAS_TARGET: 1 << 6,       // closing-speed limit applies
  ALLOW_REVERSE: 1 << 7,    // HOLD/FORMATION may reverse (speedLimited adds it live)
  CHOREO_DODGE: 1 << 8,
  LATERAL_BURST: 1 << 9,
  CROSSING: 1 << 10,
  INTENTIONAL_HOLD: 1 << 11,
  COAST_NO_DRIVE: 1 << 12,
  COAST_NO_TORQUE: 1 << 13,
  COAST: 1 << 14,
  EMERGENCY: 1 << 15,
  BOOST_ESCAPE: 1 << 16,
  BOOST_HUNT: 1 << 17,
  BOOST_REFLEX: 1 << 18,
  BOOST_ALLOWED: 1 << 19,
  OBSTACLE_BRAKE: 1 << 20,
  REFLEX_BRAKE: 1 << 21,
  ARRIVAL_BRAKE: 1 << 22,
  EXEMPT_REVERSAL: 1 << 23,
  ARRIVAL_LIVE: 1 << 24,    // arrival distance is the live distance to the track point
  PLANNED_BOOST: 1 << 25,   // what the plan's request carried (shaper detection)
  PLANNED_BRAKE: 1 << 26,
});
const GOAL = STEERING_GOAL_FLAG;

// goal -> the planner whose runtime and config fly it. Set by plan(); a goal restored from a save
// is re-bound by the stack's off-slot lane (bindSteeringGoal), so the save never carries it.
const STEERING_GOAL_PLANNER = new WeakMap();

/** Bind a request's goal to the planner that owns its runtime (no-op when already bound). */
export function bindSteeringGoal(request, planner) {
  const goal = request && request.goal;
  if (goal && typeof goal === 'object' && planner && !STEERING_GOAL_PLANNER.has(goal)) {
    STEERING_GOAL_PLANNER.set(goal, planner);
  }
}

/** The planner a goal belongs to, or null. */
export function steeringPlannerFor(goal) {
  return goal && typeof goal === 'object' ? STEERING_GOAL_PLANNER.get(goal) || null : null;
}

/**
 * The planner's yaw-rate differentiator, exactly as plan() runs it: the measured rate from the
 * last seen heading, then the runtime remembers this one. The maneuver port (where the steering
 * motor runs) updates after the tactical slot and before physics, so the motor samples the same
 * pose the think saw on its tick and both share one tick clock.
 */
export function measureYawRate(runtime, rot, tick) {
  const rotGapTicks = Number.isInteger(runtime.lastRotTick) ? Math.max(1, tick - runtime.lastRotTick) : 1;
  const measuredWy = Number.isFinite(runtime.lastRot)
    ? wrapAngle(rot - runtime.lastRot) / (rotGapTicks / 60)
    : 0;
  runtime.lastRot = rot;
  runtime.lastRotTick = tick;
  return measuredWy;
}

export function emptyGoalControls() {
  return {
    forward: 0, right: 0, torqueYaw: 0, boost: false, brake: false, heading: 0,
    angleError: 0, closing: 0, speedLimited: false, closingLimited: false,
    rawForward: 0, rawRight: 0, rawTorqueYaw: 0, unitX: 1, unitZ: 0,
  };
}

const GOAL_HULL = { track: 1, damp: 1, accel: 1, strafe: 1, yaw: 1 };
const GOAL_DESIRED = { desiredPos: { x: 0, z: 0 }, desiredVel: { x: 0, z: 0 } };
const GOAL_UNIT = { x: 1, z: 0 };
const GOAL_TARGET = { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };
const GOAL_RAW = { forward: 0, right: 0, torqueYaw: 0 };
const GOAL_SMOOTH_OPTIONS = { emergency: false, dodge: false, slew: 1 };

/**
 * The goal law. `self` is { pos, vel, rot }; `target` is the live target ({ pos, vel }) or null;
 * `measuredWy` is the measured yaw rate (measureYawRate). Mutates the planner runtime exactly as
 * the plan tail does (heading differentiator, reversal memory, control smoothing) and writes the
 * controls into `out`. On the plan pose (and an unmoved target) every input equals the plan's
 * own, so the output is bit-for-bit the shipped tail's.
 */
export function steerGoalControls(goal, kind, runtime, config, self, target, tick, measuredWy, out = emptyGoalControls()) {
  const f = goal.flags;
  const x = self.pos.x;
  const z = self.pos.z;
  const liveTarget = (f & GOAL.TARGET_LIVE) && target && target.pos ? target : null;
  const targetMoved = !!liveTarget && (liveTarget.pos.x !== goal.targetX || liveTarget.pos.z !== goal.targetZ);
  const same = x === goal.selfX && z === goal.selfZ && !targetMoved;
  let px = goal.pointX;
  let pz = goal.pointZ;
  if ((f & GOAL.FOLLOW_TARGET) && targetMoved) {
    px = liveTarget.pos.x + (goal.pointX - goal.targetX);
    pz = liveTarget.pos.z + (goal.pointZ - goal.targetZ);
  }
  let ux = goal.unitX;
  let uz = goal.unitZ;
  let arrival = goal.arrival;
  let heading = goal.heading;
  if (!same) {
    if (f & GOAL.ARRIVAL_LIVE) arrival = Math.hypot(px - x, pz - z);
    if (f & GOAL.POINT_UNIT) {
      const dx = px - x;
      const dz = pz - z;
      const len = Math.hypot(dx, dz);
      if (len > 1e-9) {
        const lx = dx / len;
        const lz = dz / len;
        // Passing through the point flips the bearing: like the plan's reversal governor, the
        // pilot finishes the committed line instead of snap-reversing between plans.
        if ((f & GOAL.EXEMPT_REVERSAL) || lx * goal.unitX + lz * goal.unitZ >= REVERSAL_DOT) {
          ux = lx;
          uz = lz;
        }
      }
    }
    if (f & GOAL.FACE_TARGET) {
      const tx = liveTarget ? liveTarget.pos.x : goal.targetX;
      const tz = liveTarget ? liveTarget.pos.z : goal.targetZ;
      // unit2's arithmetic inline (no per-step allocation): same length test, same fallback.
      const fdx = tx - x;
      const fdz = tz - z;
      const flen = Math.hypot(fdx, fdz);
      heading = flen > 1e-9 ? Math.atan2(fdz / flen, fdx / flen) : Math.atan2(uz, ux);
    } else if (!(f & GOAL.FACE_ANGLE) && (ux !== goal.unitX || uz !== goal.unitZ)) {
      heading = Math.atan2(uz, ux);
    }
  }
  runtime.lastDesiredUnitX = ux;
  runtime.lastDesiredUnitZ = uz;
  const rot = self.rot;
  const angleError = wrapAngle(heading - rot);
  const headingGapTicks = Number.isInteger(runtime.lastHeadingTick) ? Math.max(1, tick - runtime.lastHeadingTick) : 1;
  const headingRate = Number.isFinite(runtime.lastHeading)
    ? wrapAngle(heading - runtime.lastHeading) / (headingGapTicks / 60)
    : 0;
  runtime.lastHeading = heading;
  runtime.lastHeadingTick = tick;
  const forwardDot = Math.cos(rot) * ux + Math.sin(rot) * uz;
  const rightDot = -Math.sin(rot) * ux + Math.cos(rot) * uz;
  const vel = self.vel;
  const speed = Math.hypot(vel.x, vel.z);
  const maxSpeed = goal.maxSpeed;
  let closingTarget = null;
  if (f & GOAL.HAS_TARGET) {
    if (liveTarget) {
      closingTarget = liveTarget;
    } else {
      GOAL_TARGET.pos.x = goal.targetX;
      GOAL_TARGET.pos.z = goal.targetZ;
      GOAL_TARGET.vel.x = goal.targetVX;
      GOAL_TARGET.vel.z = goal.targetVZ;
      closingTarget = GOAL_TARGET;
    }
  }
  const closing = closingTarget ? closingSpeed(self, closingTarget) : 0;
  const velocityAlongDesired = vel.x * ux + vel.z * uz;
  const speedLimited = speed > maxSpeed + config.speedBrakeSlack;
  const closingLimited = !!closingTarget && closing > goal.closingLimit + config.closingBrakeSlack;
  let throttle = arrival < goal.slowRadius ? saturate(arrival / goal.slowRadius) : 1;
  if (maxSpeed > 0 && speed > maxSpeed) {
    const over = speed - maxSpeed;
    throttle *= clamp(1 - over / Math.max(maxSpeed, 1), 0, 1);
  }
  const turnGate = goal.turnGate;
  if (Math.abs(angleError) > turnGate) throttle *= 0.35;
  if (velocityAlongDesired > maxSpeed) throttle *= 0.25;

  const allowReverse = (f & GOAL.ALLOW_REVERSE) !== 0 || speedLimited;
  const lateralBurst = (f & GOAL.LATERAL_BURST) !== 0;
  const crossing = (f & GOAL.CROSSING) !== 0;
  const strafeAuthority = goal.strafe;
  GOAL_HULL.track = goal.hullTrack;
  GOAL_HULL.damp = goal.hullDamp;
  GOAL_HULL.accel = goal.hullAccel;
  GOAL_HULL.strafe = goal.hullStrafe;
  GOAL_HULL.yaw = goal.hullYaw;
  let rawForward;
  let rawRight;
  if (f & GOAL.TRACKED) {
    GOAL_DESIRED.desiredPos.x = px;
    GOAL_DESIRED.desiredPos.z = pz;
    GOAL_DESIRED.desiredVel.x = goal.velX;
    GOAL_DESIRED.desiredVel.z = goal.velZ;
    GOAL_UNIT.x = ux;
    GOAL_UNIT.z = uz;
    const axes = desiredAxes(self, GOAL_DESIRED, GOAL_UNIT, GOAL_HULL, config);
    rawForward = allowReverse ? axes.forward : Math.max(0, axes.forward);
    rawRight = axes.right * strafeAuthority;
    if (f & GOAL.CHOREO_DODGE) {
      rawForward = clamp(rawForward * config.dodgeChannelGain, -1, 1);
      rawRight = clamp(rawRight * config.dodgeChannelGain, -1, 1);
    } else if (Math.abs(angleError) > turnGate) {
      rawForward *= 0.35;
    }
    if (maxSpeed > 0 && speed > maxSpeed) rawForward *= throttle;
  } else {
    rawForward = (allowReverse ? forwardDot : Math.max(0, forwardDot)) * throttle;
    rawRight = rightDot * (lateralBurst ? Math.max(throttle, config.reflexStrafeAuthority) : throttle) * strafeAuthority;
  }
  if (speedLimited || (!crossing && closingLimited)) {
    rawForward = Math.min(rawForward, speedLimited ? 0.04 : 0.18);
    if (!crossing && !lateralBurst) {
      rawRight *= 0.35;
    }
  }
  if (f & GOAL.INTENTIONAL_HOLD) {
    rawForward = 0;
    rawRight = 0;
  }
  if (f & GOAL.COAST_NO_DRIVE) {
    rawForward = 0;
    rawRight = 0;
  }
  const rawTorqueYaw = (f & GOAL.COAST_NO_TORQUE)
    ? 0
    : yawRateTorqueFor(angleError, measuredWy, headingRate, kind, config, GOAL_HULL, goal.turnScale);
  GOAL_RAW.forward = rawForward;
  GOAL_RAW.right = rawRight;
  GOAL_RAW.torqueYaw = rawTorqueYaw;
  GOAL_SMOOTH_OPTIONS.emergency = (f & GOAL.EMERGENCY) !== 0;
  GOAL_SMOOTH_OPTIONS.dodge = (f & GOAL.CHOREO_DODGE) !== 0;
  GOAL_SMOOTH_OPTIONS.slew = goal.slew;
  const smooth = smoothControls(runtime, tick, GOAL_RAW, config, GOAL_SMOOTH_OPTIONS);

  const absError = Math.abs(angleError);
  const boostWanted = ((f & GOAL.BOOST_ESCAPE) !== 0 && speed < maxSpeed * 0.85 && absError < 0.78)
    || ((f & GOAL.BOOST_HUNT) !== 0 && speed < maxSpeed * 0.95 && absError < 0.62)
    || ((f & GOAL.BOOST_REFLEX) !== 0 && absError < 0.9);
  const boost = boostWanted && (f & GOAL.BOOST_ALLOWED) !== 0;
  const brake = (f & GOAL.OBSTACLE_BRAKE) !== 0 || ((f & GOAL.COAST)
    ? false
    : (crossing ? speedLimited : (speedLimited || closingLimited)) || (f & GOAL.REFLEX_BRAKE) !== 0
      || ((f & GOAL.ARRIVAL_BRAKE) !== 0 && arrival < goal.slowRadius && speed > Math.max(4, arrival / 2)));

  out.forward = smooth.forward;
  out.right = smooth.right;
  out.torqueYaw = smooth.torqueYaw;
  out.boost = boost;
  out.brake = brake;
  out.heading = heading;
  out.angleError = angleError;
  out.closing = closing;
  out.speedLimited = speedLimited;
  out.closingLimited = closingLimited;
  out.rawForward = rawForward;
  out.rawRight = rawRight;
  out.rawTorqueYaw = rawTorqueYaw;
  out.unitX = ux;
  out.unitZ = uz;
  return out;
}

// The intercept branch of desiredForIntent (the only intent branch whose track point is a lead on
// the target): no flight-point override, an INTERCEPT kind, a target in hand.
function intentSeeksTarget(intent, target) {
  if (!target || !intent || intent.kind !== ManeuverKind.INTERCEPT) return false;
  const fp = intent.flightPoint;
  const hasFlightPoint = !!fp && Number.isFinite(fp.x) && Number.isFinite(fp.z);
  if (intent.matchFormationVelocity === true && hasFlightPoint) return false;
  if (hasFlightPoint && intent.seekContactWhenAvailable !== true) return false;
  return true;
}

function approachSlowRadius(kind, formationBound, config, intent = null) {
  if (kind === ManeuverKind.INTERCEPT && intent && intent.crossingLane === true) {
    // Attack intercepts commit speed through the crossing pass and must not throttle to a halt.
    return 0;
  }
  if (kind === ManeuverKind.FORMATION) return Math.max(config.arrivalRadius * 2, formationBound * 0.85);
  if (kind === ManeuverKind.HOLD) return Math.max(config.arrivalRadius * 1.5, formationBound * 0.35);
  if (kind === ManeuverKind.ORBIT) return Math.max(config.arrivalRadius * 3, config.orbitRadius * 0.35);
  if (kind === ManeuverKind.APPROACH_SOCKET || kind === ManeuverKind.CUT_TETHER) {
    return Math.max(config.arrivalRadius * 3, formationBound * 0.55);
  }
  return config.arrivalRadius;
}

function predictFormationSlot(intent, predictionTicks) {
  const slot = intent.formationSlot || { x: 0, z: 0 };
  const velocity = intent.formationVelocity || { x: 0, z: 0 };
  const seconds = Math.max(0, predictionTicks) / 60;
  return {
    x: slot.x + velocity.x * seconds,
    z: slot.z + velocity.z * seconds,
  };
}

function desiredForIntent(intent, self, target, contactIndex, seed, entityId, config, counters, hullScale) {
  if (intent.matchFormationVelocity === true && intent.flightPoint
      && Number.isFinite(intent.flightPoint.x) && Number.isFinite(intent.flightPoint.z)) {
    // A committed moving socket holds its frame, not the universe's origin. The tracker
    // handles relative braking; the stationary-slot brake must not erase that drift.
    return { ...trackPoint(self, intent.flightPoint, intent.formationVelocity, 0.8), contactSeek: true };
  }
  if (intent.flightPoint && Number.isFinite(intent.flightPoint.x) && Number.isFinite(intent.flightPoint.z)
      && !(intent.seekContactWhenAvailable === true && target)) {
    const speed = intent.enemyMindOwned && intent.kind === ManeuverKind.RETREAT
      ? config.retreatSpeed : config.interceptSpeed;
    return commitPoint(self, intent.flightPoint, speed * (hullScale && hullScale.speed || 1));
  }
  switch (intent.kind) {
    case ManeuverKind.INTERCEPT:
      return target
        ? intercept(self, target, config.interceptHorizonTicks, intent.lateralSign,
          (intent.contactRun === true && intent.committedRun === true ? config.escapeSpeed : config.interceptSpeed)
          * (hullScale && hullScale.speed || 1), config, intent)
        : trackPoint(self, intent.formationSlot, intent.formationVelocity, 0.7);
    case ManeuverKind.ORBIT: {
      const orbitRadius = Math.max(1, Number.isFinite(intent.preferredRange) ? intent.preferredRange : config.orbitRadius);
      if (target) return orbit(self, target, orbitRadius, seed, entityId, intent.lateralSign,
        contactIndex.obstacles, config, counters,
        contactIndex.ships === contactIndex.obstacles ? 'legacy' : 'indexed');
      // An orbit that names a world point (the witness holder's live-tracked body anchor, when
      // the body itself is not a perception contact) holds that point instead of the squad slot.
      const orbitCenter = intent.orbitCenter && Number.isFinite(intent.orbitCenter.x) && Number.isFinite(intent.orbitCenter.z)
        ? intent.orbitCenter
        : intent.formationSlot;
      return trackPoint(self, orbitCenter, intent.formationVelocity, 0.7);
    }
    case ManeuverKind.SCREEN:
      return screen(self, target, intent.formationSlot, intent.formationVelocity, intent.formationBound);
    case ManeuverKind.APPROACH_SOCKET:
    case ManeuverKind.CUT_TETHER:
      return target ? seekPoint(self, target.pos, 1) : trackPoint(self, intent.formationSlot, intent.formationVelocity, 0.8);
    case ManeuverKind.ESCAPE_TETHER:
      return escapeTether(self, target || nearestTether(contactIndex.tethers, self, counters, contactIndex.tethers === contactIndex.ships ? 'legacy' : 'indexed'), seed, entityId);
    case ManeuverKind.RETREAT:
      return retreat(self, contactIndex.ships, intent.formationSlot, counters, contactIndex.ships === contactIndex.tethers ? 'legacy' : 'indexed');
    case ManeuverKind.FORMATION: {
      // A broken-off formation seek (transit to a named body: freight pod recovery, rendezvous)
      // exists to TOUCH the drifting contact, not to hold its frame. A pure velocity match paces
      // the pickup at standoff (~45 s of orbiting measured on the custody raider), while a raw
      // commit overshoots into buzzing loops. Feed the tracker the contact velocity plus a
      // distance-scaled closing term: fast closure far out, zero relative velocity at contact.
      if (intent.breakFormation === true && target) {
        const slot = intent.formationSlot || target.pos;
        const dx = slot.x - self.pos.x, dz = slot.z - self.pos.z;
        const dist = Math.hypot(dx, dz);
        const inv = dist > 1e-6 ? 1 / dist : 0;
        const closing = Math.min(config.approachSpeed, Math.max(8, dist * 0.8)) * (hullScale && hullScale.speed > 0 ? hullScale.speed : 1);
        const tvx = target.vel && Number.isFinite(target.vel.x) ? target.vel.x : 0;
        const tvz = target.vel && Number.isFinite(target.vel.z) ? target.vel.z : 0;
        return {
          x: dx * 0.8,
          z: dz * 0.8,
          arrivalDistance: dist,
          desiredPos: { x: slot.x, z: slot.z },
          desiredVel: { x: tvx + dx * inv * closing, z: tvz + dz * inv * closing },
          control: 'track',
          contactSeek: true,
        };
      }
      return trackPoint(self, intent.formationSlot, intent.formationVelocity, 0.8);
    }
    case ManeuverKind.HOLD:
    default:
      return trackPoint(self, intent.formationSlot || self.pos, intent.formationVelocity, 0.4);
  }
}

function findContactById(contacts, targetId, counters) {
  for (const contact of contacts) {
    if (counters) counters.legacyContactVisits++;
    if (contact.id === targetId) return contact;
  }
  return null;
}

function sameContactId(a, b) {
  return a === b || (Number.isNaN(a) && Number.isNaN(b));
}

function intercept(self, target, horizonTicks, lateralSign = 0, commitSpeed = 72, config = null, intent = null) {
  const distance = distance2(self.pos, target.pos);
  const horizon = clamp(distance / 12, 6, horizonTicks);
  const tvx = target.vel && Number.isFinite(target.vel.x) ? target.vel.x : 0;
  const tvz = target.vel && Number.isFinite(target.vel.z) ? target.vel.z : 0;
  const point = { x: target.pos.x + tvx * horizon / 60, z: target.pos.z + tvz * horizon / 60 };
  const contactRun = seeksHullContact(intent, self);
  if (contactRun) {
    // A committed contact run flies the collision course, not a pursuit lag: solve
    // the time-of-arrival against the target's track and aim at where the hull will
    // meet it, so a fast receding prey is intercepted head-on instead of trailed.
    let t = Math.max(0.05, distance / Math.max(30, commitSpeed));
    for (let i = 0; i < 3; i++) {
      const px = target.pos.x + tvx * t;
      const pz = target.pos.z + tvz * t;
      t = Math.hypot(px - self.pos.x, pz - self.pos.z) / Math.max(30, commitSpeed);
    }
    point.x = target.pos.x + tvx * t;
    point.z = target.pos.z + tvz * t;
  }
  // An authorized ram pass is head-on: the crossing-lane offset below exists to avoid contact.
  if (lateralSign && !contactRun) {
    const dx = target.pos.x - self.pos.x, dz = target.pos.z - self.pos.z;
    const length = Math.hypot(dx, dz);
    let nx, nz;
    if (length > 1e-6) {
      nx = dx / length;
      nz = dz / length;
    } else {
      nx = Math.cos(self.rot || 0);
      nz = Math.sin(self.rot || 0);
    }
    // Authored crossing lane: preserves a readable passing corridor tangent to the target.
    // The corridor offset maintains clearance so the interceptor cuts cleanly past
    // the target at gun-envelope range rather than steering nose-in to ram or stall.
    // Ensure corridor offset also clears the target's physical and mass clearance envelope (e.g. capitals).
    const targetClearance = (target.radius || 14) + (config ? massClearanceFor(target, intent, self, config) : 0);
    const minCorridor = target.operationalMassBand === 'capital'
      ? Math.max(200, targetClearance + 105)
      : Math.max(55, targetClearance + 20);
    const maxCorridor = Math.max(120, minCorridor + 40);
    const corridorOffset = clamp(distance * 0.28, minCorridor, maxCorridor) * (lateralSign < 0 ? -1 : 1);
    point.x += -nz * corridorOffset;
    point.z += nx * corridorOffset;

    // Project through-velocity along the crossing lane vector so commit momentum carries
    // through and past the intercept point without decaying into a hover.
    const laneDirX = point.x - self.pos.x;
    const laneDirZ = point.z - self.pos.z;
    const laneLen = Math.hypot(laneDirX, laneDirZ) || 1;
    const throughSpeed = Math.max(commitSpeed, 72);
    const feedVel = {
      x: tvx * 0.35 + (laneDirX / laneLen) * throughSpeed * 0.65,
      z: tvz * 0.35 + (laneDirZ / laneLen) * throughSpeed * 0.65,
    };
    return commitPoint(self, point, commitSpeed, feedVel);
  }
  return commitPoint(self, point, commitSpeed, target.vel || ZERO_VEL, contactRun);
}

// SF-059: when the ring's tangent carries the hull into solid terrain the reactive dodge cone
// alone pinballs — orbit pulls back in, dodge kicks out, repeat. Sample a small fixed fan of
// rotations off the desired direction instead: each ray is corridor-swept against the perceived
// obstacle set and the pick prefers the widest contiguous clear arc, then alignment with the
// hull's present velocity (a sliding hull keeps sliding rather than re-selecting the blocked
// ring tangent each tick), then the smallest rotation. Rotation stays under half a turn, so the
// authored orbit side never flips, and the pick re-computes every plan so the moment the ring
// ahead is clear the raw tangent wins again — no mode to forget to exit.
const ORBIT_TERRAIN_FAN = Object.freeze([-1.35, -0.95, -0.62, -0.34, 0, 0.34, 0.62, 0.95, 1.35]);

function orbitObstacleFreeRun(self, dir, obstacles, lookahead, margin, skipId, counters, counterMode = 'legacy') {
  let free = lookahead;
  for (const contact of obstacles) {
    countContactVisit(counters, counterMode);
    if (contact.kind !== ContactKind.HAZARD && !contact.tags.includes('solid')) continue;
    // Mirrors applyObstacleAvoidance: live ships are moving contacts handled by the ship
    // pass-around; dead hulks and terrain are cover the ring must respect.
    if (contact.kind === ContactKind.SHIP && contact.alive !== false) continue;
    if (contact.id === skipId) continue;
    const dx = contact.pos.x - self.pos.x, dz = contact.pos.z - self.pos.z;
    const ahead = dx * dir.x + dz * dir.z;
    const across = -dx * dir.z + dz * dir.x;
    const clearance = margin + bodyRadius(contact);
    if (ahead < 0 || ahead > lookahead + clearance || Math.abs(across) >= clearance) continue;
    const entry = ahead - Math.sqrt(Math.max(0, clearance * clearance - across * across));
    if (entry < free) free = Math.max(0, entry);
  }
  return free;
}

function orbit(self, target, radius, seed, entityId, lateralSign = 0, obstacles = null, config = null, counters = null, counterMode = 'legacy') {
  const dx = target.pos.x - self.pos.x, dz = target.pos.z - self.pos.z;
  const dist = Math.hypot(dx, dz) || 1;
  const radial = (dist - radius) / Math.max(40, radius);
  const side = lateralSign ? (lateralSign < 0 ? -1 : 1) : (hashUnit(seed, entityId, 'orbit') < 0.5 ? -1 : 1);
  const tangentX = -dz / dist * side, tangentZ = dx / dist * side;
  const radialX = dx / dist * clamp(radial, -1, 1), radialZ = dz / dist * clamp(radial, -1, 1);
  const base = { x: tangentX + radialX * 1.15, z: tangentZ + radialZ * 1.15, arrivalDistance: Math.abs(dist - radius) };
  if (!obstacles || obstacles.length === 0) return base;
  const vx = self.vel && Number.isFinite(self.vel.x) ? self.vel.x : 0;
  const vz = self.vel && Number.isFinite(self.vel.z) ? self.vel.z : 0;
  const speed = Math.hypot(vx, vz);
  const lookahead = Math.max(config && config.obstacleLookahead || 110, speed * 1.25);
  const selfRadius = bodyRadius(self);
  const margin = Math.min(config && config.obstacleClearance || 55, Math.max(6, selfRadius * 0.6)) + selfRadius;
  const dir = unit2(base.x, base.z, tangentX, tangentZ);
  if (orbitObstacleFreeRun(self, dir, obstacles, lookahead, margin, target.id, counters, counterMode) >= lookahead) return base;

  const fans = ORBIT_TERRAIN_FAN.map((offset) => {
    const c = Math.cos(offset), s = Math.sin(offset);
    const cand = { x: dir.x * c - dir.z * s, z: dir.x * s + dir.z * c };
    return { offset, dir: cand, free: orbitObstacleFreeRun(self, cand, obstacles, lookahead, margin, target.id, counters, counterMode) };
  });
  let best = fans[0], bestScore = -Infinity;
  for (let i = 0; i < fans.length; i++) {
    const entry = fans[i];
    const feasible = entry.free >= lookahead;
    // A wider safe arc means the pick sits inside a contiguous run of feasible directions —
    // a single threading ray between two bodies is not a lane to hold an orbit on.
    let arc = 0;
    if (feasible) {
      arc = 1;
      for (let j = i - 1; j >= 0 && fans[j].free >= lookahead; j--) arc++;
      for (let j = i + 1; j < fans.length && fans[j].free >= lookahead; j++) arc++;
    }
    const continuity = speed > 1 ? (entry.dir.x * vx + entry.dir.z * vz) / speed : 0;
    const score = (feasible ? 10000 : 0) + arc * 300 + continuity * 60
      - Math.abs(entry.offset) * 25 + Math.min(entry.free, lookahead) * 0.5;
    if (score > bestScore) { bestScore = score; best = entry; }
  }
  if (!best || best.offset === 0) return base;
  const mag = Math.hypot(base.x, base.z) || 1;
  return { x: best.dir.x * mag, z: best.dir.z * mag, arrivalDistance: base.arrivalDistance };
}

// INF-024: a screen holds station — it leans toward the threat but never farther than it
// can go without tripping its own formation-rejoin (bound × rejoin fraction). The old
// 35%-of-the-way point put a distant threat hundreds of wu off the slot, so the ship
// lunged out, got yanked home by rejoin, and lunged again: a heroic-chase yo-yo with no
// readable station. The leash keeps the excursion inside the rejoin radius with margin,
// so the screen reads as a held line between protectee and threat.
export const SCREEN_THREAT_LEASH_FRACTION = 0.55;
export const SCREEN_THREAT_LEASH_MAX = 120;
export function screenPoint(slot, targetPos, bound) {
  const sx = finite(slot && slot.x, 0), sz = finite(slot && slot.z, 0);
  const tx = finite(targetPos && targetPos.x, NaN), tz = finite(targetPos && targetPos.z, NaN);
  if (!Number.isFinite(tx) || !Number.isFinite(tz)) return { x: sx, z: sz };
  const dx = tx - sx, dz = tz - sz;
  const dist = Math.hypot(dx, dz);
  if (!(dist > 1)) return { x: sx, z: sz };
  const saneBound = Number.isFinite(bound) && bound > 0 ? bound : 170;
  const leash = Math.min(SCREEN_THREAT_LEASH_MAX, SCREEN_THREAT_LEASH_FRACTION * saneBound);
  const reach = Math.min(dist * 0.35, leash);
  return { x: sx + (dx / dist) * reach, z: sz + (dz / dist) * reach };
}

function screen(self, target, formationSlot, formationVelocity, formationBound) {
  if (!target) return trackPoint(self, formationSlot, formationVelocity, 0.8);
  const point = screenPoint(formationSlot, target.pos, formationBound);
  const vel = formationVelocity || ZERO_VEL;
  const blended = {
    x: (vel.x || 0) * 0.65 + (target.vel && target.vel.x || 0) * 0.35,
    z: (vel.z || 0) * 0.65 + (target.vel && target.vel.z || 0) * 0.35,
  };
  return trackPoint(self, point, blended, 0.85);
}

function escapeTether(self, tether, _seed, _entityId) {
  if (!tether) return { x: Math.cos(self.rot), z: Math.sin(self.rot), arrivalDistance: Infinity };
  const away = unit2(self.pos.x - tether.pos.x, self.pos.z - tether.pos.z, Math.cos(self.rot), Math.sin(self.rot));
  return { x: away.x, z: away.z, arrivalDistance: distance2(self.pos, tether.pos) };
}

function retreat(self, contacts, fallback, counters, counterMode = 'legacy') {
  let x = 0, z = 0, weight = 0;
  for (const contact of contacts) {
    countContactVisit(counters, counterMode);
    if (contact.kind !== ContactKind.SHIP || contact.hostile !== true) continue;
    const dx = self.pos.x - contact.pos.x, dz = self.pos.z - contact.pos.z;
    const dist = Math.hypot(dx, dz) || 1;
    const w = (0.2 + contact.threat * contact.confidence) / Math.max(1, dist / 100);
    x += dx / dist * w;
    z += dz / dist * w;
    weight += w;
  }
  if (weight <= 0 && fallback) return seekPoint(self, fallback, 1);
  return { x, z, arrivalDistance: Infinity };
}

function seekPoint(self, point, throttle) {
  const target = point || self.pos;
  const dx = target.x - self.pos.x, dz = target.z - self.pos.z;
  const distance = Math.hypot(dx, dz);
  return { x: dx * throttle, z: dz * throttle, arrivalDistance: distance };
}

function trackPoint(self, point, velocity, throttle) {
  const target = point || self.pos;
  const dx = target.x - self.pos.x, dz = target.z - self.pos.z;
  const distance = Math.hypot(dx, dz);
  const vel = velocity || ZERO_VEL;
  return {
    x: dx * throttle,
    z: dz * throttle,
    arrivalDistance: distance,
    desiredPos: target,
    desiredVel: vel,
    control: 'track',
  };
}

function commitPoint(self, point, commitSpeed, feedVel = ZERO_VEL, runThrough = false) {
  const target = point || self.pos;
  const dx = target.x - self.pos.x, dz = target.z - self.pos.z;
  const distance = Math.hypot(dx, dz);
  const inv = distance > 1e-9 ? 1 / distance : 0;
  const speed = Math.max(8, commitSpeed || 0);
  // Arrival damping: a formation slot is a place, not a direction. The raised pursuit caps
  // made full-speed slot chases overshoot and oscillate around the slot — formation mates
  // crossed centers and ground hull-to-hull during settle and reform (M6 left↔right at
  // spawn, lead↔left in the reform turn). Cap the SELF-driven approach by the braking
  // distance to the slot, on top of the slot's own recede rate along the bearing — a
  // receding slot is pursued at full cap, a settled slot glides in.
  const feed = feedVel || ZERO_VEL;
  const recede = distance > 1e-9 ? ((feed.x || 0) * dx + (feed.z || 0) * dz) * inv : 0;
  const arriveSpeed = recede + Math.sqrt(2 * COMMIT_ARRIVAL_BRAKE * Math.max(0, distance - 6));
  // A run-through commit point is a place the hull arrives AT speed — the detonator's fuse
  // ring, a ram bow — never a slot it must settle on. Arrival damping would glide the dive
  // in at braking distance and hand a receding prey the last ~30 WU it needs to live.
  const chase = runThrough ? speed : Math.min(speed, Math.max(speed * 0.35, arriveSpeed));
  return {
    x: dx,
    z: dz,
    arrivalDistance: distance,
    desiredPos: target,
    desiredVel: {
      x: (feed.x || 0) * 0.35 + dx * inv * chase,
      z: (feed.z || 0) * 0.35 + dz * inv * chase,
    },
    control: 'track',
  };
}

function nearestTether(contacts, self, counters, counterMode = 'legacy') {
  let best = null, bestDistance = Infinity;
  for (const contact of contacts) {
    countContactVisit(counters, counterMode);
    if (contact.kind !== ContactKind.TETHER) continue;
    const distance = distance2(self.pos, contact.pos);
    if (distance < bestDistance) { best = contact; bestDistance = distance; }
  }
  return best;
}

function applyFriendlySeparation(desired, self, contacts, config, counters, counterMode = 'legacy') {
  let x = desired.x, z = desired.z;
  const selfX = self.pos.x, selfZ = self.pos.z;
  const selfTeam = self.team, selfId = self.id;
  const baseClearance = config.friendlySeparationRadius + bodyRadius(self);
  const weight = config.friendlySeparationWeight;
  for (let i = 0; i < contacts.length; i++) {
    const contact = contacts[i];
    if (counters) countContactVisit(counters, counterMode);
    if (contact.kind !== ContactKind.SHIP || contact.team !== selfTeam || contact.id === selfId) continue;
    const dx = selfX - contact.pos.x;
    const dz = selfZ - contact.pos.z;
    const clearance = baseClearance + bodyRadius(contact);
    const distSq = dx * dx + dz * dz;
    if (distSq >= clearance * clearance) continue;
    const dist = Math.sqrt(distSq) || 1;
    const strength = saturate(1 - dist / clearance) * weight;
    x += dx / dist * strength;
    z += dz / dist * strength;
  }
  return stampDesired(desired, { x, z, arrivalDistance: desired.arrivalDistance });
}

function applyShipCollisionAvoidance(desired, self, contacts, intent, seed, entityId, tick, runtime, config, counters, counterMode = 'legacy', target = null) {
  // A kamikaze's committed run is authored as ONE STRAIGHT final approach: a pass-around point
  // re-aims the line ~1.85x clearance off a bystander hull and the dart sweeps wide of its own
  // 56 WU fuse ring — a miss that only re-arms the cycle, not a dodge it survives by. Lit-run
  // scrapes against bystanders resolve physically; rocks still own the obstacle cone.
  if (intent && intent.contactRun === true && intent.committedRun === true) return desired;
  const dir = unit2(desired.x, desired.z, Math.cos(self.rot), Math.sin(self.rot));
  const dirX = dir.x, dirZ = dir.z;
  let x = dirX, z = dirZ;
  const rightX = -dirZ;
  const rightZ = dirX;
  const selfX = self.pos.x, selfZ = self.pos.z;
  const selfId = self.id;
  const selfRadius = bodyRadius(self);
  const lookahead = config.shipCollisionLookahead;
  const tracked = desired.control === 'track';
  let crossingTime = Infinity;
  let crossingOffset = 0;
  const passes = runtime.collisionPasses || (runtime.collisionPasses = new Map());
  // A broken-off contact seek cannot honor a blocker's halo when the destination itself sits
  // inside it (the freight pod spilled 33 WU off the dead carrier, inside its ~72 WU keep-out —
  // the raider slalomed the shoulder for 40 s and never touched the cargo). The seek wins;
  // the solver resolves the scrape physically.
  const seekDest = target && intent && intent.breakFormation === true && maneuverSeeksContact(intent.kind)
    ? target.pos : null;
  const seeksContact = seeksHullContact(intent, self);
  for (let i = 0; i < contacts.length; i++) {
    const contact = contacts[i];
    if (counters) countContactVisit(counters, counterMode);
    if (!contact || contact.kind !== ContactKind.SHIP || contact.id === selfId || contact.alive === false) continue;
    if (contact.id === intent.targetId && seeksContact) continue;
    // Fodder (bodyDodge false) takes the thrown hull it exists for: no pass-around for a tumbling ship.
    if (self.bodyDodge === false && contact.tumbling === true) continue;
    const dx = contact.pos.x - selfX;
    const dz = contact.pos.z - selfZ;
    const ahead = dx * dirX + dz * dirZ;
    let pass = passes.size > 0 ? (passes.get(contact.id) || null) : null;
    if (!pass && (ahead <= 0 || ahead > lookahead)) continue;
    const lateral = dx * rightX + dz * rightZ;
    const hullClearance = selfRadius + bodyRadius(contact);
    const clearance = config.shipCollisionClearance + hullClearance
      + massClearanceFor(contact, intent, self, config);
    if (!pass && Math.abs(lateral) >= clearance) continue;
    if (seekDest && contact.id !== target.id
      && distance2(contact.pos, seekDest) < clearance) continue;
    const distance = Math.hypot(dx, dz);
    const passed = pass && ((selfX - contact.pos.x) * pass.forwardX +
      (selfZ - contact.pos.z) * pass.forwardZ > clearance * 1.5);
    if (pass && (passed || tick > pass.untilTick || distance > lookahead * 2.4)) {
      passes.delete(contact.id);
      pass = null;
    }
    if (!pass && ahead > 0 && ahead <= lookahead && Math.abs(lateral) < clearance) {
      // Symmetric head-on: both hulls must mint the same local side (each keeps its own right —
      // port-to-port). Hashing (observer, contact) gives each a private coin flip, and a split
      // decision puts both on the same shoulder. The unordered pair key is shared by both.
      const lo = Math.min(entityId, contact.id), hi = Math.max(entityId, contact.id);
      const deterministicSide = hashUnit(seed, lo, hi, 'ship_collision_pass') < 0.5 ? -1 : 1;
      const side = Math.abs(lateral) <= clearance * 0.15 ? deterministicSide : (lateral < 0 ? 1 : -1);
      pass = {
        forwardX: dirX,
        forwardZ: dirZ,
        side,
        pointX: contact.pos.x + dirX * clearance * 3 + rightX * side * clearance * 1.85,
        pointZ: contact.pos.z + dirZ * clearance * 3 + rightZ * side * clearance * 1.85,
        untilTick: tick + 240,
      };
      passes.set(contact.id, pass);
      // Contacts that leave the sensor frame never reach the delete checks, so dead ids
      // accumulate for the planner's whole life. Insertion order makes the oldest entry
      // also the stalest — bound the register the way trackAllies does in reflexes.js.
      if (passes.size > 24) {
        for (const key of passes.keys()) { passes.delete(key); if (passes.size <= 24) break; }
      }
    }
    if (!pass) continue;
    // A moving blocker leaves its minted pass point behind: once the hull is astern of the
    // desired line the frozen point is a ghost the helm would circle back to. Release it so
    // the tracked leg resumes instead of stranding on a stale shoulder.
    if (tracked && contact.vel && ahead <= 0) {
      passes.delete(contact.id);
      continue;
    }
    // An established steering pass alone only changes the nose on a tracked leg.
    // Use the relative velocity to brake and move the tracked setpoint for a real crossing.
    if (tracked && ahead > 0 && contact.vel) {
      const vx = contact.vel.x - self.vel.x;
      const vz = contact.vel.z - self.vel.z;
      const closing = -(dx * vx + dz * vz);
      const speed2 = vx * vx + vz * vz;
      if (closing > 0 && speed2 > 0) {
        const t = Math.min(1.5, closing / speed2);
        const nearX = dx + vx * t;
        const nearZ = dz + vz * t;
        if (t < crossingTime && nearX * nearX + nearZ * nearZ < hullClearance * hullClearance) {
          crossingTime = t;
          // The established pass owns the side — its deterministic shoulder choice and this
          // crossing must steer the same way on every tick, or the helm pinballs between them.
          const passSide = Number.isFinite(pass.side) ? pass.side
            : (Math.sign((pass.pointX - contact.pos.x) * rightX
              + (pass.pointZ - contact.pos.z) * rightZ) || 1);
          crossingOffset = passSide * clearance;
        }
      }
    }
    const passDirection = unit2(pass.pointX - selfX, pass.pointZ - selfZ, dirX, dirZ);
    const proximity = saturate(1 - distance / (lookahead * 1.5));
    const blend = clamp(0.65 + proximity * config.shipCollisionWeight, 0, 1);
    x = x * (1 - blend) + passDirection.x * blend;
    z = z * (1 - blend) + passDirection.z * blend;
  }
  if (crossingOffset !== 0) {
    const side = Math.sign(crossingOffset);
    const lateralSpeed = side * config.interceptSpeed;
    return {
      ...desired, x: dir.x + rightX * side, z: dir.z + rightZ * side,
      desiredPos: { x: self.pos.x + rightX * crossingOffset, z: self.pos.z + rightZ * crossingOffset },
      desiredVel: { x: rightX * lateralSpeed, z: rightZ * lateralSpeed },
      obstacleBrake: Math.hypot(self.vel.x, self.vel.z) > 20,
    };
  }
  return stampDesired(desired, { x, z, arrivalDistance: desired.arrivalDistance });
}

function closeApproachLimit(kind, intent, self, target, config, fallback) {
  if (seeksHullContact(intent, self) || tetherApproach(kind)) return fallback;
  const clearance = config.shipCollisionClearance + bodyRadius(self) + bodyRadius(target)
    + massClearanceFor(target, intent, self, config);
  const distance = distance2(self.pos, target.pos);
  if (distance > clearance * config.massApproachRangeMult) return fallback;
  if (target.operationalMassBand === 'capital') return Math.min(fallback, config.capitalTargetClosingSpeed);
  if (target.operationalMassBand === 'heavy') return Math.min(fallback, config.heavyTargetClosingSpeed);
  return fallback;
}

function massClearanceFor(contact, intent, self, config) {
  if (intent && contact.id === intent.targetId && (seeksHullContact(intent, self) || tetherApproach(intent.kind))) return 0;
  if (contact.operationalMassBand === 'capital') return config.capitalTargetClearance;
  if (contact.operationalMassBand === 'heavy') return config.heavyTargetClearance;
  return 0;
}

// Approaches whose intent is to reach the named target's hull: an authorized ram pass, or the
// detonator dart's contact run (its body is the weapon — every anti-contact layer would steer
// it out of its own fuse ring). Scoped to intent.targetId like the ram path, never a blanket
// collision bypass.
function seeksHullContact(intent, self) {
  return explicitRamApproach(intent, self) || (intent != null && intent.contactRun === true);
}

function explicitRamApproach(intent, self) {
  if (!intent || intent.ramAuthorized !== true || !self) return false;
  // `self.ramAuthorized` was minted by aiPorts: heavy/capital by explicitRamAuthorization, or a
  // named ace's single telegraphed ram pass (T8) at any band — the band gate lives at the source.
  if (self.operationalMassBand !== 'heavy' && self.operationalMassBand !== 'capital'
    && self.ramAuthorized !== true) return false;
  const activity = self.activity;
  if (!activity || activity.kind !== 'attack_run') return false;
  return !String(activity.reason || '').includes('station_jurisdiction');
}

function tetherApproach(kind) {
  return kind === ManeuverKind.APPROACH_SOCKET || kind === ManeuverKind.CUT_TETHER;
}

// Kinds whose named targetId is a destination to reach or touch (pod recovery transit, tether
// work, an intercept run's commit point) rather than a body to orbit or hold range against.
function maneuverSeeksContact(kind) {
  return kind === ManeuverKind.FORMATION || kind === ManeuverKind.INTERCEPT || tetherApproach(kind);
}

function applyObstacleAvoidance(desired, self, contacts, intent, config, counters, counterMode = 'legacy') {
  const dir = unit2(desired.x, desired.z, Math.cos(self.rot), Math.sin(self.rot));
  const dirX = dir.x, dirZ = dir.z;
  const selfX = self.pos.x, selfZ = self.pos.z;
  const speed = Math.hypot(self.vel.x, self.vel.z);
  const lookahead = Math.max(config.obstacleLookahead, speed * 1.25);
  // Self hull radius is loop-invariant; it was re-derived twice per contact inside the margin.
  const selfRadius = bodyRadius(self);
  const selfMarginBase = Math.min(config.obstacleClearance, Math.max(6, selfRadius * 0.6)) + selfRadius;
  const movingMinSpeedSq = MOVING_BODY_MIN_SPEED * MOVING_BODY_MIN_SPEED;
  const seekTargetId = maneuverSeeksContact(intent.kind) ? intent.targetId : null;
  // A closed level's fixed pieces are boxes (config.levelBox answers their footprint): avoid the
  // surface point nearest the hull's next stretch of path, not a disc round the box's corners
  // (a 250-WU conveyor as a disc sealed every lane of its bay).
  const levelBox = typeof config.levelBox === 'function' ? config.levelBox : null;
  const probe = Math.min(lookahead, 120);
  const probeX = selfX + dirX * probe;
  const probeZ = selfZ + dirZ * probe;
  let obstacle = null, nearest = Infinity, clearance = 0, lateral = 0, along = 0;
  let obstacleX = 0, obstacleZ = 0;
  for (let i = 0; i < contacts.length; i++) {
    const contact = contacts[i];
    if (counters) countContactVisit(counters, counterMode);
    const kind = contact.kind;
    if (kind !== ContactKind.HAZARD && !contact.tags.includes('solid')) continue;
    // A live ship is a moving contact, not cover: applyShipCollisionAvoidance already plans the
    // pass-around with memory, and it never vetoes faceTarget. Letting the obstacle sweep claim
    // ships too made a packed orbit ring read as an obstacle every tick — the firing face was
    // stolen ~9 out of 10 plans, the nose chased a whipping dodge route, and fixed mounts sprayed
    // past the target (D38). Dead hulks still count as cover.
    if (kind === ContactKind.SHIP && contact.alive !== false) continue;
    // Reject contacts behind the ship before checking velocity/radius (~50% culled in 4 flops).
    let cx = contact.pos.x, cz = contact.pos.z, boxRadius = -1;
    if (levelBox) {
      const box = levelBox(contact.id);
      if (box) {
        cx = Math.max(box.x - box.hx, Math.min(box.x + box.hx, probeX));
        cz = Math.max(box.z - box.hz, Math.min(box.z + box.hz, probeZ));
        boxRadius = 4;
      }
    }
    const dx = cx - selfX, dz = cz - selfZ;
    const ahead = dx * dirX + dz * dirZ;
    if (ahead < 0) continue;
    // A thrown body is not cover: a hazard moving at the thrown-body floor is dodged, not steered around.
    // Deliberate: a pilot who did not notice it (reflex gate) gets hit rather than detouring for it.
    if (kind === ContactKind.HAZARD && contact.vel) {
      const vx = contact.vel.x, vz = contact.vel.z;
      if (vx * vx + vz * vz >= movingMinSpeedSq) continue;
    }
    // The maneuver's own objective is never its obstacle: a contact-seeking intent (transit to a
    // pod, tether approach) exists to reach that body, so steering to its shoulder would hold the
    // ship ~1.25 clearances off the target forever (measured: the custody raider parked 49 WU out
    // and never touched the drifting freight pod).
    if (seekTargetId != null && contact.id === seekTargetId) continue;
    const across = -dx * dirZ + dz * dirX;
    // Leave real hull clearance without sealing every authored choke with a 55-WU halo.
    const margin = selfMarginBase + (boxRadius >= 0 ? boxRadius : bodyRadius(contact));
    if (ahead > lookahead + margin || Math.abs(across) >= margin) continue;
    const entry = ahead - Math.sqrt(Math.max(0, margin * margin - across * across));
    if (entry >= nearest) continue;
    obstacle = contact; nearest = entry; clearance = margin; lateral = across; along = ahead;
    obstacleX = cx; obstacleZ = cz;
  }
  if (!obstacle) return desired;
  // A two-unit nudge cannot alter a 600-unit seek vector. More importantly, tracked
  // maneuvers use desiredPos/desiredVel, so changing only x/z never changed their thrust.
  // Route the physical controller toward the near shoulder of the blocking collider.
  const side = Math.abs(lateral) > 1 ? -Math.sign(lateral)
    : (hashUnit(0, self.id, obstacle.id, 'rock_pass') < 0.5 ? -1 : 1);
  const point = {
    x: obstacleX - dir.x * clearance * 0.4 - dir.z * side * clearance * 1.25,
    z: obstacleZ - dir.z * clearance * 0.4 + dir.x * side * clearance * 1.25,
  };
  const route = unit2(point.x - self.pos.x, point.z - self.pos.z);
  const committedContact = intent && intent.contactRun === true && intent.committedRun === true;
  // The lit run burns full pace through the dodge leg too — an anchor on current speed
  // (0.75x) pins it to whatever it entered the corner at, which is how the Ceres dart sat
  // at ~47-63 WU/s through its own windup and reached the fuse ring 21 WU after commit
  // expired. The route direction still bends around the rock; only the anchor lifts.
  const routeSpeed = committedContact
    ? config.escapeSpeed
    : Math.min(config.interceptSpeed, Math.max(25, speed * 0.75));
  // A committed contact run still routes around terrain, but never brakes for it: braking a
  // kamikaze's final approach wall-slides it along the shoulder arc at crawl speed while the
  // prey recedes (measured: the Ceres dart sat at 15-26 WU/s against a rock 20 WU off its line
  // and never reached the 56-WU fuse ring). The route stays authoritative — the run clears the
  // shoulder at route speed, then re-acquires the line.
  const brake = !committedContact && speed > 20 && along < clearance + speed * 0.75;
  return {
    ...desired, x: route.x, z: route.z, control: 'track', desiredPos: point,
    desiredVel: { x: route.x * routeSpeed, z: route.z * routeSpeed },
    obstacleAvoidance: true,
    obstacleBrake: brake,
  };
}

function motionEnvelope(kind, intent, arrival, formationDistance, formationBound, config, hullScale = ENEMY_MOTION_IDENTITY_SCALE) {
  const speed = hullScale && hullScale.speed > 0 ? hullScale.speed : 1;
  const closing = hullScale && hullScale.closing > 0 ? hullScale.closing : 1;
  let maxSpeed;
  let maxClosingSpeed;
  switch (kind) {
    case ManeuverKind.HOLD:
      maxSpeed = arrival <= config.arrivalRadius ? 0 : config.holdSpeed;
      maxClosingSpeed = config.maxApproachClosingSpeed;
      break;
    case ManeuverKind.FORMATION:
      // Tactical waypoints are combat maneuvers, not slow formation rejoin. Reuse the existing
      // intercept envelope; never invent extra speed or alter the hull-relative physics scale.
      maxSpeed = intent.enemyMindOwned === true && intent.flightPoint
        ? config.interceptSpeed
        : clamp(Math.max(config.patrolSpeed, formationDistance * 0.42), config.patrolSpeed, config.formationSpeed);
      maxClosingSpeed = config.maxApproachClosingSpeed;
      break;
    case ManeuverKind.SCREEN:
      maxSpeed = config.screenSpeed;
      maxClosingSpeed = config.maxApproachClosingSpeed;
      break;
    case ManeuverKind.ORBIT:
      maxSpeed = config.orbitSpeed;
      maxClosingSpeed = config.maxOrbitClosingSpeed;
      break;
    case ManeuverKind.APPROACH_SOCKET:
    case ManeuverKind.CUT_TETHER:
      maxSpeed = Math.min(config.approachSpeed, Math.max(config.patrolSpeed, arrival * 0.45));
      maxClosingSpeed = config.maxApproachClosingSpeed;
      break;
    case ManeuverKind.INTERCEPT:
      // A committed contact run is the kamikaze's burn-everything dive: everyday intercept
      // pace (100) merely tails a fleeing prey running its own escape envelope — the Ceres
      // dart plateaued ~86–100 WU/s behind a hauler receding at ~100+ and its commit window
      // expired 88 WU short of the fuse ring. The lit run borrows the escape pace instead:
      // faster than a laden freighter's flee, still inside the hull's own governor.
      maxSpeed = intent && intent.contactRun === true && intent.committedRun === true
        ? config.escapeSpeed
        : config.interceptSpeed;
      maxClosingSpeed = maxSpeed * 1.5;
      break;
    case ManeuverKind.RETREAT:
      maxSpeed = config.retreatSpeed;
      maxClosingSpeed = Infinity;
      break;
    case ManeuverKind.ESCAPE_TETHER:
      maxSpeed = config.escapeSpeed;
      maxClosingSpeed = Infinity;
      break;
    case ManeuverKind.CLEAR_DEADLOCK:
      maxSpeed = config.clearDeadlockSpeed;
      maxClosingSpeed = Infinity;
      break;
    default:
      maxSpeed = config.patrolSpeed;
      maxClosingSpeed = config.maxApproachClosingSpeed;
  }
  return {
    maxSpeed: maxSpeed * speed,
    maxClosingSpeed: Number.isFinite(maxClosingSpeed) ? maxClosingSpeed * closing : maxClosingSpeed,
  };
}

function isLateralBurst(reflex) {
  if (!reflex) return false;
  if (reflex.kind === REFLEX_KIND.BODY_DODGE) return !!reflex.dodge && (reflex.dodgeAmp || 0) >= 0.5;
  return (reflex.kind === REFLEX_KIND.VOLLEY_JINK || reflex.kind === REFLEX_KIND.HIT_WEAVE) &&
    Math.abs(reflex.lateral || 0) >= 0.5;
}

function strafeAuthorityForKind(kind) {
  switch (kind) {
    case ManeuverKind.ORBIT: return 0.48;
    case ManeuverKind.FORMATION: return 0.42;
    case ManeuverKind.HOLD: return 0.32;
    case ManeuverKind.SCREEN: return 0.36;
    case ManeuverKind.APPROACH_SOCKET:
    case ManeuverKind.CUT_TETHER: return 0.3;
    case ManeuverKind.INTERCEPT: return 0.24;
    case ManeuverKind.RETREAT:
    case ManeuverKind.ESCAPE_TETHER:
    case ManeuverKind.CLEAR_DEADLOCK: return 0.22;
    default: return 0.3;
  }
}

export function yawRateTorqueFor(angleError, measuredWy, headingRate, kind, config, hullScale = ENEMY_MOTION_IDENTITY_SCALE, turnScale = 1) {
  if (Math.abs(angleError) < config.yawDeadband && Math.abs(measuredWy) < 0.08) return 0;
  const yaw = hullScale && hullScale.yaw > 0 ? hullScale.yaw : 1;
  const limit = yawLimitForKind(kind) * yaw;
  // turnScale < 1 is the row-491 wind-up tell: the whole rate budget settles by that fraction,
  // so the nose eases onto the attack bearing instead of snapping onto it.
  const rateTarget = config.yawRateTarget * (turnScale > 0 ? turnScale : 1);
  // Feedforward is capped at the same slew bound as the proportional channel: tracking a racing
  // bearing may spend the full rate budget, but it cannot re-pump a whirlpool — the commanded
  // rate still collapses to the proportional term the moment the heading stops moving.
  const track = clamp(Number.isFinite(headingRate) ? headingRate : 0, -rateTarget, rateTarget);
  const desiredWy = track + clamp(angleError / config.yawSoftAngle, -1, 1) * rateTarget;
  return clamp((desiredWy - measuredWy) * config.yawRateGain, -limit, limit);
}

function yawLimitForKind(kind) {
  switch (kind) {
    case ManeuverKind.HOLD: return 0.32;
    case ManeuverKind.FORMATION: return 0.42;
    case ManeuverKind.ORBIT: return 0.52;
    case ManeuverKind.SCREEN: return 0.46;
    case ManeuverKind.APPROACH_SOCKET:
    case ManeuverKind.CUT_TETHER: return 0.5;
    case ManeuverKind.INTERCEPT: return 0.56;
    case ManeuverKind.RETREAT:
    case ManeuverKind.ESCAPE_TETHER:
    case ManeuverKind.CLEAR_DEADLOCK: return 0.82;
    default: return 0.5;
  }
}

export function smoothControls(runtime, tick, raw, config, options = {}) {
  const ticks = Math.max(1, Number.isInteger(runtime.lastTick) ? tick - runtime.lastTick : 1);
  const slew = options.slew > 0 ? options.slew : 1;
  const inputStep = (options.dodge ? config.dodgeInputSlewPerTick
    : options.emergency ? config.emergencyInputSlewPerTick
      : config.inputSlewPerTick) * ticks * slew;
  const torqueStep = (options.emergency ? config.emergencyTorqueSlewPerTick : config.torqueSlewPerTick) * ticks * slew;
  const forward = approach(runtime.smoothedForward || 0, raw.forward, inputStep);
  const right = approach(runtime.smoothedRight || 0, raw.right, inputStep);
  const torqueYaw = approach(runtime.smoothedTorqueYaw || 0, raw.torqueYaw, torqueStep);
  runtime.lastTick = tick;
  runtime.smoothedForward = forward;
  runtime.smoothedRight = right;
  runtime.smoothedTorqueYaw = torqueYaw;
  return { forward, right, torqueYaw };
}

function closingSpeed(self, target) {
  if (!target || !target.pos || !self || !self.pos) return 0;
  const dx = target.pos.x - self.pos.x;
  const dz = target.pos.z - self.pos.z;
  const dist = Math.hypot(dx, dz) || 1;
  const svx = self.vel && Number.isFinite(self.vel.x) ? self.vel.x : 0;
  const svz = self.vel && Number.isFinite(self.vel.z) ? self.vel.z : 0;
  const tvx = target.vel && Number.isFinite(target.vel.x) ? target.vel.x : 0;
  const tvz = target.vel && Number.isFinite(target.vel.z) ? target.vel.z : 0;
  return ((svx - tvx) * dx + (svz - tvz) * dz) / dist;
}

function buildTrajectory(self, direction, speed, tick, horizonTicks, speedBudget = Infinity) {
  const out = [];
  const projectedSpeed = Math.max(8, Math.min(speed + 14, Number.isFinite(speedBudget) ? Math.max(8, speedBudget) : speed + 14));
  for (const fraction of [0.25, 0.5, 1]) {
    const ticks = Math.round(horizonTicks * fraction);
    const seconds = ticks / 60;
    out.push({
      x: self.pos.x + direction.x * projectedSpeed * seconds,
      z: self.pos.z + direction.z * projectedSpeed * seconds,
      tick: tick + ticks,
    });
  }
  return out;
}

function approach(current, target, maxDelta) {
  const delta = target - current;
  if (Math.abs(delta) <= maxDelta) return target;
  return current + Math.sign(delta) * maxDelta;
}

function freezeRuntime(runtime) {
  return runtime ? Object.freeze({ ...runtime }) : null;
}

function countContactVisit(counters, mode) {
  if (!counters) return;
  if (mode === 'indexed') counters.indexedContactVisits++;
  else counters.legacyContactVisits++;
}

function identity(value) {
  return value;
}

function hullScaleFor(self, entityId, resolveHull) {
  const hint = typeof resolveHull === 'function' ? resolveHull(entityId) : null;
  const hullId = (self && (self.hullId || self.defId))
    || (hint && hint.hullId)
    || null;
  const flightClass = (self && self.flightClass)
    || (hint && hint.flightClass)
    || null;
  return deriveEnemyMotionScale(hullId, flightClass);
}

export function desiredAxes(self, desired, desiredUnit, hullScale, config) {
  const pos = desired.desiredPos;
  const vel = desired.desiredVel || ZERO_VEL;
  const kp = config.desiredKp * (hullScale && hullScale.track > 0 ? hullScale.track : 1);
  const kv = config.desiredKv * (hullScale && hullScale.damp > 0 ? hullScale.damp : 1);
  const rightX = -desiredUnit.z;
  const rightZ = desiredUnit.x;
  const epx = pos.x - self.pos.x;
  const epz = pos.z - self.pos.z;
  const evx = (vel.x || 0) - (self.vel.x || 0);
  const evz = (vel.z || 0) - (self.vel.z || 0);
  const alongA = kp * (epx * desiredUnit.x + epz * desiredUnit.z) + kv * (evx * desiredUnit.x + evz * desiredUnit.z);
  const latA = kp * (epx * rightX + epz * rightZ) + kv * (evx * rightX + evz * rightZ);
  const wx = desiredUnit.x * alongA + rightX * latA;
  const wz = desiredUnit.z * alongA + rightZ * latA;
  const c = Math.cos(self.rot || 0);
  const s = Math.sin(self.rot || 0);
  const maxFwd = Math.max(1, config.desiredMaxForwardAccel * (hullScale && hullScale.accel > 0 ? hullScale.accel : 1));
  const maxLat = Math.max(1, config.desiredMaxLateralAccel * (hullScale && hullScale.strafe > 0 ? hullScale.strafe : 1));
  return {
    forward: clamp((wx * c + wz * s) / maxFwd, -1, 1),
    right: clamp((-wx * s + wz * c) / maxLat, -1, 1),
  };
}

function stampDesired(source, next) {
  if (!source || source.control !== 'track') return next;
  next.control = 'track';
  next.desiredPos = source.desiredPos;
  next.desiredVel = source.desiredVel;
  next.contactSeek = source.contactSeek;
  return next;
}

/**
 * Displace the desired state sideways by the reflex's signed lateral offset (world units).
 * Tracked desireds shift the setpoint and feed a lateral velocity term so the PD solver
 * actually flies the weave instead of just bending the heading; direction-only desireds
 * rotate by the offset angle.
 */
function applyReflexToDesired(desired, self, reflex) {
  if (!desired || !reflex) return desired;
  const world = reflex.dodge && Number.isFinite(reflex.dodgeAmp) ? reflex.dodge : null;
  const lat = world ? reflex.dodgeAmp : reflex.lateral;
  if (!Number.isFinite(lat) || Math.abs(lat) < 0.5) return desired;
  let perpX;
  let perpZ;
  if (world) {
    perpX = world.x;
    perpZ = world.z;
  } else {
    const dir = unit2(desired.x, desired.z, Math.cos(self.rot), Math.sin(self.rot));
    perpX = -dir.z;
    perpZ = dir.x;
  }
  // desired.x/z is a distance-scaled vector (the solver re-normalizes it), so adding the
  // full lateral term rotates the commanded direction by ~atan(lat / dist) — the jink.
  const out = { ...desired, x: desired.x + perpX * lat, z: desired.z + perpZ * lat };
  if (desired.desiredPos) {
    out.control = 'track';
    out.desiredPos = {
      x: desired.desiredPos.x + perpX * lat,
      z: desired.desiredPos.z + perpZ * lat,
    };
    const vel = desired.desiredVel || ZERO_VEL;
    out.desiredVel = {
      x: vel.x + perpX * lat * 1.1,
      z: vel.z + perpZ * lat * 1.1,
    };
    out.contactSeek = desired.contactSeek;
  }
  return out;
}

function overlaySelf(self, live) {
  const pos = live.pos || self.pos;
  const vel = live.vel || self.vel;
  return {
    ...self,
    pos: { x: Number.isFinite(pos.x) ? pos.x : 0, z: Number.isFinite(pos.z) ? pos.z : 0 },
    vel: { x: Number.isFinite(vel.x) ? vel.x : 0, z: Number.isFinite(vel.z) ? vel.z : 0 },
    rot: Number.isFinite(live.rot) ? live.rot : self.rot,
    radius: Number.isFinite(live.radius) ? live.radius : self.radius,
    hullFraction: Number.isFinite(live.hullFraction) ? live.hullFraction : self.hullFraction,
  };
}

function applyChoreographyIntent(intent, choreo, self) {
  const slot = choreo.slot || self.pos;
  const vel = choreo.slotVel || ZERO_VEL;
  const faceTarget = choreo.faceTarget === true || intent.faceTarget === true;
  if (choreo.coast) {
    return {
      ...intent,
      kind: ManeuverKind.HOLD,
      targetId: faceTarget ? (intent.targetId || choreo.targetId) : null,
      formationSlot: { x: self.pos.x, z: self.pos.z },
      formationVelocity: { x: self.vel.x, z: self.vel.z },
      formationBound: choreo.bound || intent.formationBound,
      breakFormation: true,
      flightPoint: null,
      faceTarget,
      reason: choreo.reason || intent.reason,
    };
  }
  return {
    ...intent,
    kind: ManeuverKind.FORMATION,
    targetId: faceTarget ? (intent.targetId || choreo.targetId) : intent.targetId,
    formationSlot: { x: slot.x, z: slot.z },
    formationVelocity: { x: vel.x || 0, z: vel.z || 0 },
    formationBound: choreo.bound || intent.formationBound || 120,
    breakFormation: false,
    flightPoint: null,
    faceTarget,
    reason: choreo.reason || intent.reason,
  };
}

function coastHold(self) {
  return {
    x: 0,
    z: 0,
    arrivalDistance: 0,
    desiredPos: self.pos,
    desiredVel: self.vel || ZERO_VEL,
    control: 'track',
  };
}

function separateDesiredFromFriends(desired, self, ships, minDist) {
  if (!desired || !desired.desiredPos || !self) return desired;
  let x = desired.desiredPos.x;
  let z = desired.desiredPos.z;
  for (const contact of ships || []) {
    if (!contact || contact.kind !== ContactKind.SHIP) continue;
    if (contact.id === self.id || contact.team !== self.team) continue;
    const dx = x - (contact.pos.x || 0);
    const dz = z - (contact.pos.z || 0);
    const dist = Math.hypot(dx, dz) || 1e-6;
    const clearance = minDist + bodyRadius(self) + bodyRadius(contact) * 0.25;
    if (dist >= clearance) continue;
    const push = (clearance - dist) * 0.65;
    x += dx / dist * push;
    z += dz / dist * push;
  }
  desired.desiredPos = { x, z };
  desired.arrivalDistance = Math.hypot(x - self.pos.x, z - self.pos.z);
  return desired;
}
