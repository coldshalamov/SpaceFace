import {
  AUTOPILOT_ARRIVAL_RADIUS,
  applyAutoTargetHelmProfile,
  resolveAutopilotTarget,
} from '../core/flight/flightPresentationReads.js';
export {
  DOCK_ORBIT_RADIUS_MULT, DOCK_ORBIT_STEP_DEG, dockOrbitWaypoint,
  applyAutoTargetHelmProfile, resolveAutopilotTarget,
} from '../core/flight/flightPresentationReads.js';
import { consumeCeresBreakerControl, publishCeresWorkfleetActuation, ceresWorkfleetCarrierResuming } from './ceresWorkfleet.js';
import { isPlayerSaucer } from '../data/saucer.js';
import { SOLSTICE } from '../data/solstice.js';
import { saucerVelocity } from '../core/flight/saucerControl.js';
import { queueSaucerVelocity } from '../core/physicsAuthority.js';
import { entityIndexMarked } from '../core/entityIndexRead.js';
// SpaceFace Flight V3 — production flight owner, declared in src/sim/schedule.js as
// `flightSlot` (registry name `flight`, alias `flightV3`). This adapter never writes
// entity position, velocity, rotation or angular velocity. It writes force/torque/
// impulse commands through the SG-02 physics authority membrane.
//
// The player boost/dash subsystem (resource energy, tap-vs-hold, hysteresis arming, dash impulse,
// ship:boostStart/Stop + ship:dash events) is ported from the retired legacy flight controller so the V3 swap does
// not drop the dash mechanic, HUD boost bar, VFX/audio, or save parity. NPCs use only the boolean
// intent.boost (no resource model), exactly as in the legacy controller — AI never used e.boost.

import { queuePhysicsImpulse, writePhysicsControl } from '../core/physicsAuthority.js';
import { chaseBounds, isChaseFlight, levelChaseFlight, stepChaseFlight } from '../core/flight/chaseFlight.js';
import { passiveTransferHull, transferClearance } from '../core/flight/courseClearance.js';
import { cancelPhaseBlink, stepPhaseBlink } from './phaseBlink.js';
// FB-095: _diag.tickMs is diagnostics-only — it reads the classified instrumentation clock
// (perfNow in perfRuntime) so this simulation owner never touches wall time itself.
import { perfNow } from '../core/perfRuntime.js';
import { composeEntityDriveAuthority, DAMAGED_DRIVE_AUTHORITY_FLOOR } from '../core/flight/driveAuthority.js';
import { playerGripsFighter } from '../ai/engagementAuthority.js';
import { physicalObstacleBody, queryNearbyPhysicalObstacles } from '../core/physicalObstacleQuery.js';
import {
  cryoLockStickLive,
  helmControlScaleFromCombat,
  scaleHelmCommandForCryoLock,
} from '../combat/cryoLock.js';
import { COLLISION_CONSEQUENCE_LIMITS, readRecentImpulseProvenance } from '../combat/impulseKernel.js';
import { heftOf } from '../combat/hullTricks.js';
import { DRIVE_FAMILIES, resolvePropulsionProfile } from '../core/flight/propulsionCatalog.js';
import { applyFeelEnvelope, hullIdFromEntity } from '../data/flightFeelEnvelopes.js';
import { hullFeelOf } from '../data/hullFeel.js';
import { createPropulsionRuntime, rendezvousCommand, stepCraftDrive } from '../core/flight/propulsionKernel.js';
import { computeFlightTelemetry, computeSweptHullAdvisory, SWEPT_HULL_DEFAULTS } from '../core/flight/flightTelemetry.js';
import { lineDriveForce, orbitDriveHeadroom, orbitSwingThrottleScale, stepAnchorRelativeOrbitAssist } from '../core/flight/orbitAssist.js';
import { clearSwing, stepSwingCommand, swingOf } from '../core/flight/swingCommand.js';
import { clearPush, startPush, stepPush } from '../core/flight/shapedPush.js';
import { clearLentSpeed, lendSpeed, stepLentSpeed } from '../core/flight/lentSpeed.js';
import {
  KICK, askKick, clearKick, dropKick, dueKick, forgetKickKeys, kickGoesBack, kickHolds, kickJet, kickLoan, liveKick,
  readKickKeys, startKick, stepKick,
} from '../core/flight/kick.js';
import { clearHullLean, stepHullLean } from '../core/flight/hullLean.js';
export { stepAnchorRelativeOrbitAssist } from '../core/flight/orbitAssist.js';
import { pilotHas } from '../data/pilotTree.js';
import { raceGridHolding } from './racingSteer.js';
import { consumePrecisionBoostIntent } from './racingPrecision.js';
import { passageFinalApproach, takePassageCredit } from '../world/flightPassageRun.js';
import { entityNeedsFlightStep } from '../world/activityAdmission.js';
import { PLANET_SITE } from '../data/planets.js';
import { breakHomingLocks } from './countermeasures.js';
import { enemyTellJobFor } from '../data/enemyJobs.js';
import { clampNumber, finite, positive } from '../core/math.js';

// Banking for every ship but the pilot's own, which leans by src/core/flight/hullLean.js.
// Roll follows the ACTUAL turn state (yaw rate × forward speed), not the stick. A ship carving at
// speed rolls into the turn like an aircraft; the same ship pivoting at a standstill is an RCS
// rotation and barely rolls. Roll-in is slower than roll-out so the
// hull reads as a mass being levered over, not a sprite flipping.
// Overnight B1: standstill RCS pivots barely roll (was reading as pin-spin). Carve bank is
// smoother and caps lower so top-down reads as lean, not secondary spin axis.
const BANK_RESPONSE = 5.2;       // rad/s ease-in while rolling into a turn
const BANK_RETURN = 10.5;        // rad/s ease-out back to wings-level
const DEFAULT_BANK_MAX = 0.42;
const BANK_SPEED_REF = 100;      // forward wu/s at which the carve gets full roll authority
const BANK_RATE_GAIN = 0.22;     // rad of roll per rad/s of yaw at full authority
const BANK_STANDSTILL = 0.06;    // fraction of roll authority left for standstill RCS pivots
export const FLIGHT_BANK_TUNING = Object.freeze({
  BANK_RESPONSE, BANK_RETURN, DEFAULT_BANK_MAX, BANK_SPEED_REF, BANK_RATE_GAIN, BANK_STANDSTILL,
});

// NPC actuator lag: AI intents are desires, but throttle plates and fuel pumps take real time to
// swing. Slewing the commanded translation inputs (~0.4 s for a full flip) is what turns the old
// stop-zip-stop twitch into inertial, machine-like motion — without touching any AI logic.
// Turn stays sharp: NPC yaw already goes through the torque-limited yaw controller.
const NPC_INPUT_SLEW = 2.6;      // per second, throttle and strafe
const AUTOPILOT_TURN_SOFT_ANGLE = 0.62;
const AUTOPILOT_MAX_LOOKAHEAD = 760;
const AUTOPILOT_MIN_LOOKAHEAD = 180;
const AUTOPILOT_CAPTURE_SPEED_FRACTION = 0.72;
const AUTOPILOT_CAPTURE_ALIGNMENT = 0.58;
// Limit on the local and station approach steering bend. The dodge
// is a sidestep around something in the road, never a new course: an unbounded sum of obstacle
// terms could rotate the desired heading far enough that the hull flew away from the berth it
// had been sent to (DEMO-BERTH-1: the station's own traffic bent the run 80 degrees off the
// corridor mouth and the ship made a lap). Capped at a quarter turn it always still closes on the
// aim, while a body dead ahead keeps the full sidestep it needs.
const AUTOPILOT_MAX_DEFLECT = Math.PI / 4;
// The band a passing body must be cleared by when the course would genuinely touch it. The wider
// steering band is a comfort hint that fades with distance off the line; this one is the contact
// question, and it is what sizes the sidestep angle.
const AUTOPILOT_PASS_MARGIN = 12;
// Stall escape: commanded motion with essentially none produced, for this long, means the hull is
// leaning on something solid. The backout is long enough to clear a hull radius or two at
// reverse thrust and short enough that a wrong guess costs a second, not the run.
const AUTOPILOT_STALL_SPEED = 2;
const AUTOPILOT_STALL_TICKS = 45;
const AUTOPILOT_BACKOUT_TICKS = 45;
// A hull that has closed this many wu since it last made progress is not stalled, whatever its
// speed reads — the check must never fire on a slow creep that is actually arriving.
const AUTOPILOT_STALL_PROGRESS = 12;
// Progress stall: the resolve-side escape above only fires under AUTOPILOT_STALL_SPEED, so a hull
// grinding along a big body at creep speed (the berth servo paces it at ~18 WU/s into the rock)
// never trips it and pushes for seconds. Guidance therefore also watches closing progress itself:
// no progress for this many calls while not closing and not already bending round something means
// the straight course is being eaten by contact, so bend the course round it (steer round) instead
// of shoving. The bend holds for AUTOPILOT_STEER_ROUND_TICKS calls, ends early on resumed progress,
// and a re-trigger with still no progress flips to the other side.
const AUTOPILOT_PROGRESS_STALL_TICKS = 90;
const AUTOPILOT_STEER_ROUND_TICKS = 180;
const AUTOPILOT_STEER_ROUND_ANGLE = Math.PI / 4;
const AUTOPILOT_PROGRESS_CLOSING_MAX = 10;
// The last stretch of a station run is flown as a velocity servo (stationApproachVelocity): brisk to
// the corridor mouth, then a speed that shrinks with the distance left, reaching the berth's dock
// gate just under its authored speed limit.
const AUTOPILOT_STATION_RANGE = 500;
const AUTOPILOT_STATION_MAX_SPEED = 160;
const AUTOPILOT_STATION_DODGE_SPEED = 70; // while the course is bent as far as it ever bends
const AUTOPILOT_LANE_MAX_SPEED = 60;
const AUTOPILOT_LANE_TRAFFIC_SPEED = 18;
const AUTOPILOT_BERTH_GATE_FRACTION = 0.9;
// Arrive INSIDE a berth's dock gate, not on it. See resolveAutopilotArrivalRadius. The old 0.85
// kept the hull off the deck; the hold below still parks it, gate up, so the same gate margin is
// the right place to stop — deeper terminal aims made the approach lap the station.
const AUTOPILOT_BERTH_ARRIVAL_FRACTION = 0.85;
// A berth hand-back means a PARKED hull: the computer counter-burns inside the gate until the
// residual drift is this small, then lets go. Releasing at the old 11 wu/s arrival threshold left
// the tug coasting out of the 20 wu prompt before the pilot could press E (FRAME-QA-4: "Autopilot
// arrived", then 79 m short with the ring wall against the hull). The dock gate stays live.
const AUTOPILOT_BERTH_SETTLE_SPEED = 1.2;
const AUTOPILOT_DRIFT_TRIM_SPEED = 200; // sideways WU/s that asks for full strafe against it

// MASSLINE flight-lane handoff. A sling tag does not grant speed: it only tells the assisted
// governor that the current overspeed came from an external physics verb, so the governor may
// spend it slowly instead of treating it as ordinary thruster overspeed. Cloaking similarly
// weakens neutral counter-thrust only while the pilot is genuinely coasting; explicit brake and
// any translation input keep full authority.
// A self-sling and an external launch earn the same one-second window. Boost does not: what it adds is lent.
const MASSLINE_SLING_TAG_S = 1.0;
const MASSLINE_SLING_DECAY_TAU_S = 6.0;
const MASSLINE_EARNED_ASSIST_SCALE = 0.24;
// Launches whose speed is already baked into velocity before this adapter runs. The kernel
// cannot tell them from ordinary overspeed, so they reuse the sling window. A concussion is
// recorded on the hull (the player is never handed hitstun). A well pull records field_well.
// The other two arrive as the events that already announce them. Hard contact uses the
// collision law's slam line — below that, a scrape stays ordinary flight.
const LAUNCH_PROVENANCE_TAGS = new Set([
  'concussion_slug',
  'concussion_slug_s',
  'field_well',
  'gravity_well_pull',
]);
const CLOAK_COAST_ASSIST_SCALE = 0.28;
// Travel Burn deliberately reuses the fitted boost drain rate. The pool is authored on the ship's
// boost block, so this keeps engine/booster upgrades and the DRIVE gauge on one source of truth
// without inventing a second resource or changing the generic propulsion resource ledger.
const TRAVEL_BURN_DRAIN_MULT = 1;
export const MASSLINE_FLIGHT_TUNING = Object.freeze({
  MASSLINE_SLING_TAG_S,
  MASSLINE_SLING_DECAY_TAU_S,
  MASSLINE_EARNED_ASSIST_SCALE,
  CLOAK_COAST_ASSIST_SCALE,
});
export const FLIGHT_V3_TRAVEL_TUNING = Object.freeze({ TRAVEL_BURN_DRAIN_MULT });

// The player save already carries this optional simulation deadline. Older
// saves have no window. A restore never replays a gesture or a launch.
function earnedMomentumUntil(state) {
  const until = state.player?.earnedMomentumUntil;
  if (until === undefined) return 0;
  const now = finite(state.simTime, 0);
  if (Number.isFinite(until) && until > now && until <= now + MASSLINE_SLING_TAG_S) return until;
  delete state.player.earnedMomentumUntil;
  return 0;
}

function clearEarnedMomentum(state) {
  if (state.player) delete state.player.earnedMomentumUntil;
}

// THE ROLL (FND-PLAY-BREAK-ROLL): flight's one dodge, from minute one. One press (Space, RB), or on a
// pad or touch the move stick flicked past 0.9 twice the same way, snaps the ship a full roll one
// hull-width sideways: over 0.45 s a lateral velocity profile carries it 1.2 hull widths (never less
// than 14, never more than 30 world units) at right angles to the heading, forward speed untouched.
// Through the middle 0.25 s every homing lock on the hull breaks (countermeasures.breakHomingLocks
// owns lock loss; flight only asks) and nothing hurts the pilot (combat.js owns that window and reads
// the same two times below). Cooldown 1.2 s, no gauge, no cost; a press too early sputters
// (ship:breakDenied). A roped ship may roll: the impulse never touches the Rope.
// input.js names the side of a press and raises breakLeft or breakRight for one tick. The flick reads
// breakStickX, the pad's or thumb's raw sideways travel, never the blended turnIntent that assists and
// bots also write, and never hull-frame moveX, which shrinks a 45-degree flick below threshold.
export const BREAK_ROLL_TUNING = Object.freeze({
  doubleTapWindowS: 0.25,
  // A second press sooner than a finger can manage is key chatter or a bang-bang controller,
  // never a deliberate double-tap: it restarts the tap instead of completing it.
  minTapGapS: 0.07,
  durationS: 0.45,
  lockWindowStartS: 0.10,   // the middle 0.25 s of the 0.45 s roll: locks break and the pilot is safe
  lockWindowEndS: 0.35,
  cooldownS: 1.2,
  distanceHullWidths: 1.2,
  distanceMinWu: 14,
  distanceMaxWu: 30,
  flickThreshold: 0.9,
  rearmThreshold: 0.5,
  velocityGain: 0.6,
});
// Runtime bag on the craft (like _flightFrame): derived gesture/roll state, never serialized.
function ensureBreakRoll(entity) {
  let bag = entity._breakRoll;
  if (!bag) {
    bag = {
      active: false, t0: 0, dir: 0, distance: 0, cooldownUntil: -Infinity,
      tapSign: 0, tapAt: -Infinity, armed: false,
      prevBreakLeft: false, prevBreakRight: false, rushUsed: false,
    };
    entity._breakRoll = bag;
  }
  return bag;
}

export function breakRollDistance(entity) {
  const width = finite(entity && entity.radius, 0) * 2;
  const wanted = width > 0 ? width * BREAK_ROLL_TUNING.distanceHullWidths : BREAK_ROLL_TUNING.distanceMinWu;
  return clampNumber(wanted, BREAK_ROLL_TUNING.distanceMinWu, BREAK_ROLL_TUNING.distanceMaxWu);
}

/**
 * One tick of the break-roll verb for a craft. Returns {started, denied, active, dir,
 * impulse (delta-V vector, world units/s — the caller scales by mass and queues it through
 * physics authority), lockBreakDue}. opts: {bus, gesture (default true), triggerDir}.
 */
export function stepBreakRoll(entity, rawInput, dt, state, opts = {}) {
  const out = { started: false, denied: false, active: false, dir: 0, impulse: null, lockBreakDue: false };
  if (!entity || entity.alive === false) return out;
  const bag = ensureBreakRoll(entity);
  const now = finite(state && state.simTime, 0);
  const bus = opts.bus && typeof opts.bus.emit === 'function' ? opts.bus : null;
  let triggerDir = 0;
  if (opts.triggerDir) {
    triggerDir = Math.sign(finite(opts.triggerDir, 0));
  } else if (rawInput && opts.gesture !== false) {
    if (rawInput.breakLeft === true && bag.prevBreakLeft !== true) triggerDir = -1;
    else if (rawInput.breakRight === true && bag.prevBreakRight !== true) triggerDir = 1;
    bag.prevBreakLeft = rawInput.breakLeft === true;
    bag.prevBreakRight = rawInput.breakRight === true;
    // The pilot's own device only: breakStickX is the sideways travel input.js publishes for
    // the helm's owning device (the move stick's raw sideways travel or the touch thumb), so a full sideways flick crosses 0.9 whatever the hull angle. Never the
    // blended turnIntent: aim-steering, autopilots, assists and bots write that, and a
    // controller flickering across the threshold would roll the ship by accident.
    const side = clampNumber(finite(rawInput.breakStickX, 0), -1, 1);
    if (Math.abs(side) < BREAK_ROLL_TUNING.rearmThreshold) bag.armed = false;
    if (!bag.armed && Math.abs(side) >= BREAK_ROLL_TUNING.flickThreshold) {
      bag.armed = true;
      const sign = Math.sign(side);
      const gap = now - bag.tapAt;
      // A button press made mid-flick is one roll: the flick under it neither rolls nor sputters.
      if (triggerDir !== 0) {
        bag.tapSign = 0;
      } else if (bag.tapSign === sign && gap >= BREAK_ROLL_TUNING.minTapGapS
        && gap <= BREAK_ROLL_TUNING.doubleTapWindowS) {
        triggerDir = sign;
        bag.tapSign = 0;
      } else {
        bag.tapSign = sign;
        bag.tapAt = now;
      }
    }
  }
  if (triggerDir !== 0) {
    if (now < bag.cooldownUntil) {
      out.denied = true;
      if (bus) {
        bus.emit('ship:breakDenied', {
          shipId: entity.id, dir: triggerDir,
          readyIn: Math.max(0, bag.cooldownUntil - now),
          pos: { x: finite(entity.pos && entity.pos.x, 0), z: finite(entity.pos && entity.pos.z, 0) },
        });
      }
    } else {
      bag.active = true;
      bag.tapSign = 0;
      bag.t0 = now;
      bag.dir = triggerDir;
      bag.distance = breakRollDistance(entity);
      bag.cooldownUntil = now + BREAK_ROLL_TUNING.cooldownS;
      out.started = true;
      if (bus) {
        bus.emit('ship:breakRoll', {
          shipId: entity.id, dir: triggerDir, at: now, distance: bag.distance,
          pos: { x: finite(entity.pos && entity.pos.x, 0), z: finite(entity.pos && entity.pos.z, 0) },
        });
      }
    }
  }
  if (bag.active) {
    const u = (now - bag.t0) / BREAK_ROLL_TUNING.durationS;
    if (u >= 1) {
      bag.active = false;
    } else {
      out.active = true;
      out.dir = bag.dir;
      const rot = finite(entity.rot, 0);
      // Starboard unit at right angles to the heading (local +Z): (-sin rot, cos rot).
      const rx = -Math.sin(rot);
      const rz = Math.cos(rot);
      const latVel = finite(entity.vel && entity.vel.x, 0) * rx + finite(entity.vel && entity.vel.z, 0) * rz;
      // Sine velocity profile: its integral over the roll is exactly the authored distance.
      const vPeak = bag.distance * Math.PI / (2 * BREAK_ROLL_TUNING.durationS);
      const vDesired = bag.dir * vPeak * Math.sin(Math.PI * Math.max(0, u));
      const dv = (vDesired - latVel) * BREAK_ROLL_TUNING.velocityGain;
      out.impulse = { x: rx * dv, z: rz * dv };
      out.lockBreakDue = now >= bag.t0 + BREAK_ROLL_TUNING.lockWindowStartS
        && now <= bag.t0 + BREAK_ROLL_TUNING.lockWindowEndS;
    }
  }
  return out;
}

/**
 * Rush-job fighters (wasp swarmers, choir zealots) break ONCE when one of the pilot's own
 * missiles locks them — sideways away from the incoming round. Returns the break direction,
 * or 0 when no break is owed. Marks the one use on return.
 */
export function tryRushBreakDir(state, entity, playerId, pass = null) {
  if (!state || !entity || entity.alive === false || playerId == null) return 0;
  // Job first: most fighters are not Rushers and must not gain a break-roll bag (or a
  // projectile scan) for the check.
  if (enemyTellJobFor(entity.data) !== 'rush') return 0;
  const bag = ensureBreakRoll(entity);
  if (bag.rushUsed) return 0;
  const projectiles = state.entityIndex?.projectiles || state.entityList || [];
  // Every rusher asks about the same pilot. Narrow the projectile roster once
  // per uninterrupted flight pass, preserving the first valid lock in order.
  const missiles = pass ? pass.missiles : [];
  if (!pass || pass.source !== projectiles || pass.count !== projectiles.length || pass.owner !== playerId) {
    missiles.length = 0;
    for (const p of projectiles) {
      if (p?.type === 'projectile' && p.alive && p.data?.kind === 'missile'
        && (p.data.ownerId ?? p.ownerId) === playerId) missiles.push(p);
    }
    if (pass) {
      pass.source = projectiles;
      pass.count = projectiles.length;
      pass.owner = playerId;
    }
  }
  let threat = null;
  for (const p of missiles) {
    const d = p.data;
    if (d.targetId !== entity.id) continue;
    // A stale round still naming a dead occupant's id is not a lock on this hull.
    if (d.targetGeneration != null && entity.occupantGeneration != null
      && d.targetGeneration !== entity.occupantGeneration) continue;
    threat = p;
    break;
  }
  if (!threat) return 0;
  bag.rushUsed = true;
  const rot = finite(entity.rot, 0);
  const rx = -Math.sin(rot);
  const rz = Math.cos(rot);
  const latToMissile = (finite(threat.pos && threat.pos.x, 0) - finite(entity.pos && entity.pos.x, 0)) * rx
    + (finite(threat.pos && threat.pos.z, 0) - finite(entity.pos && entity.pos.z, 0)) * rz;
  return latToMissile >= 0 ? -1 : 1;
}

// SWING DRIVE: a tangent-redirected dash carries this uprate over the straight dash — the line
// constrains the direction, so the pendulum press is worth more than an ordinary burst.
const SWING_DRIVE_GAIN = 1.35;
// After that dash the nose is often still radial. For this long, a held forward command (and
// not a brake or a reversal) is steered with the dash's tangent sign, so the thrust the pilot
// is already holding continues around the anchor. The window adds no impulse of its own.
const SWING_DRIVE_COMMIT_S = 1.35;
const DEFAULT_BOOST_RESOURCE = Object.freeze({
  energy: 0,
  max: 0,
  drainRate: 40,
  regenRate: 18,
  dashImpulse: 0,
  dashCost: 28,
  dashCd: 3,
  dashCdT: 0,
  // FB-054 afterburner envelope, derived in ships from mods.boostTopSpeedPct/boostDurS/boostCdS.
  // burnDurS > 0 means a burner is fitted: one boost run lasts at most burnDurS, then burnCdS
  // must elapse before the next; topSpeedPct scales the boost speed cap while the burn runs.
  topSpeedPct: 0,
  burnDurS: 0,
  burnCdS: 0,
});
const LET_GO_FULL_REFUND_DV = 40;   // WU/s of launch that earns the whole let-go refund
// A locked burn dies on a body the hull cannot shove aside; anything lighter it goes through.
const BURN_WALL_MASS_RATIO = 4;
const BURN_WALL_CLOSING_WU_S = 60;
const NEUTRAL_INPUT = Object.freeze({ moveX: 0, moveZ: 0, turnIntent: 0, boost: false, brake: false });
const SG02_INPUT_DT = 1 / 60;
const BANK_IN_STEP = 1 - Math.exp(-BANK_RESPONSE * SG02_INPUT_DT);
const BANK_OUT_STEP = 1 - Math.exp(-BANK_RETURN * SG02_INPUT_DT);

// SF-012 swept-hull advisory (PB-HAND-A): publication policy for the hand-flown slide telemetry.
// The geometry lives in flightTelemetry (computeSweptHullAdvisory, pure); this adapter only
// decides when it reaches the bus. Face changes — activation, a different obstruction, the slide
// flag flipping — emit immediately; a held face re-emits on a simTime cooldown so a subscriber
// that missed the edge still sees the state. It is edge+latch driven, never a per-tick spam, and
// it never reads the nav target or feeds an avoidance force: warn, never steer.
const SWEPT_HULL_REEMIT_S = 0.75;

export const flightV3 = {
  name: 'flight',

  init(ctx) {
    this.state = ctx.state;
    this.bus = ctx.bus;
    this.helpers = ctx.helpers || null;
    this._clearAngularIntent();
    this._warnedBackend = false;
    // Boost gesture tracking (player only). `_prevBoost`/`_suppressBoostUntilRelease` mirror
    // the retired legacy controller so a held key does not re-boost immediately after a menu dismiss.
    this._prevBoost = false;
    this._suppressBoostUntilRelease = false;
    this._launchProvenanceKey = null;
    this._swingCommit = null;
    // Swept-hull advisory face latch (SF-012): which advisory state the bus last saw. Derived
    // publication state only — never saved, never sim-authoritative.
    this._sweptHull = { active: false, contactId: null, sliding: false, emittedAt: -Infinity };
    // Pilot authority is used by both the boost impulse and the instruments.
    this._driveAuthority = null;
    this._diag = {
      version: 3,
      shipId: null,
      driveId: null,
      family: null,
      mode: 'assisted',
      assistMode: 'assisted',
      assistStrength: 0,
      speed: 0,
      forwardSpeed: 0,
      lateralSpeed: 0,
      driftAngle: 0,
      stopDistance: 0,
      stopTimeS: 0,
      tickMs: 0,
      physicsBackend: null,
    };

    if (this.bus && typeof this.bus.on === 'function') {
      this.bus.on('flight:passage', event => {
        const fraction = takePassageCredit(this.state, event, 'boost');
        if (!fraction) return;
        const boost = normalizeBoostResource(this.state.entities.get(this.state.playerId));
        boost.energy = Math.min(boost.max, boost.energy + fraction * boost.max);
      });
      this.bus.on('flight:racePrecision', (intent) => {
        const credit = consumePrecisionBoostIntent(this.state, intent);
        if (!(credit > 0)) return;
        const player = this.state.entities.get(this.state.playerId);
        const boost = normalizeBoostResource(player);
        boost.energy = Math.min(boost.max, boost.energy + credit);
      });
      const resetFlight = reason => {
        this._clearAngularIntent();
        if (reason === 'load') earnedMomentumUntil(this.state);
        else clearEarnedMomentum(this.state);
        this._launchProvenanceKey = null;
        this._endSwing();
        this._resetSweptHullLatch();
        this._sanitizeAllRuntime();
        this._cancelPlayerBoostOnRestore();
        this._setFlightMode('manual', reason);
      };
      this.bus.on('save:loaded', () => resetFlight('load'));
      this.bus.on('game:started', () => resetFlight('new-game'));
      // A berthed hold is a live command that must end with the berth: E opens the station, and
      // the next undock is the pilot's own flight, never a lingering park servo.
      this.bus.on('dock:docked', () => {
        this._endSwing(); // the world stands still in a berth, so half a push would go off at the undock
        const st = this.state;
        if (!st || !st.nav || !st.nav.autopilot) return;
        stopAutopilot(this, st, 'docked');
        // The hold's last counter-thrust packet must not survive the station screen: on undock
        // the pilot would leave with a stick already pressed.
        if (st.input) {
          st.input.moveX = 0;
          st.input.moveZ = 0;
          st.input.turnIntent = 0;
          delete st.input.pitchIntent;
          st.input.boost = false;
          st.input.brake = false;
          st.input.backing = 0;
          if (st.input.actions) st.input.actions.brake = false;
        }
      });
      this.bus.on('well:fling', (payload) => {
        const id = this.state && this.state.playerId;
        if (id == null || !payload) return;
        if (payload.targetId !== id && payload.victimId !== id) return;
        this._armLaunchEarned(this.state);
      });
      // The blast that shoves the owner — an aft drop, or the same deliberate self-launch.
      this.bus.on('charge:detonated', (payload) => {
        const id = this.state && this.state.playerId;
        if (id == null || !payload || payload.ownerId !== id) return;
        const hits = payload.hits;
        if (!hits || typeof hits.includes !== 'function' || !hits.includes(id)) return;
        this._armLaunchEarned(this.state);
      });
      this.bus.on('physics:impact', (payload) => {
        if (!payload || payload.playerInvolved !== true) return;
        const id = this.state.playerId;
        if ((payload.aId != null || payload.bId != null) && payload.aId !== id && payload.bId !== id) return;
        const life = payload.aId === id ? payload.aGeneration : payload.bGeneration;
        if (life != null && life !== this.state.entities.get(id)?.occupantGeneration) return;
        this._breakBurnOnWall(payload);
        if (!(payload.preSolveClosingSpeed >= COLLISION_CONSEQUENCE_LIMITS.tumbleDeltaV)) return;
        this._armLaunchEarned(this.state);
      });
      this.bus.on('player:death', () => {
        clearEarnedMomentum(this.state);
        this._clearAngularIntent();
        this._endSwing();
        this._endBurn(this.state.entities.get(this.state.playerId), 0);
      });
      // A hull whose signature pays for the let-go (the Hornet): a loaded swing puts boost back in
      // the tank. A full launch pays in full, a lazy one its share, a slack drop nothing.
      this.bus.on('tether:cut', (p) => {
        const player = this.state.entities.get(this.state.playerId);
        const refund = finite(player?.data?.derived?.signature?.letGoBoost);
        if (!(refund > 0) || !(p?.launchDv > 0)) return;
        const boost = normalizeBoostResource(player);
        boost.energy = Math.min(boost.max, boost.energy + refund * Math.min(1, p.launchDv / LET_GO_FULL_REFUND_DV));
      });
      this.bus.on('player:respawn', () => { this._clearAngularIntent(); this._endSwing(); clearEarnedMomentum(this.state); });
      this.bus.on('ship:controlChanging', () => { this._clearAngularIntent(); this._endSwing(); clearEarnedMomentum(this.state); });
      this.bus.on('tether:latched', () => this._setFlightMode('manual', 'tether'));
      this.bus.on('massline:selfSling', () => this._armLaunchEarned(this.state));
    }
  },

  getReport() {
    return { ...this._diag };
  },

  update(dt, state) {
    const t0 = perfNow();
    // One-tick publication: a parked/dead ship or a backend change cannot retain steering authority.
    this._clearAngularIntent(state);
    const backend = state.settings && state.settings.gameplay && state.settings.gameplay.physicsBackend;
    this._diag.physicsBackend = backend || 'custom';

    if (backend !== 'rapier-dynamic') {
      // Do not silently fall back to velocity edits: that would destroy the single-
      // authority contract this system exists to establish.
      if (!this._warnedBackend) {
        this._warnedBackend = true;
        console.warn('[flight-v3] waiting for rapier-dynamic physics authority; no craft motion commands emitted');
      }
      this._settleAllBanks(dt, state);
      this._diag.tickMs = Math.max(0, perfNow() - t0);
      return;
    }
    this._warnedBackend = false;

    const player = state.entities && state.entities.get(state.playerId);
    if (player && playerFlightSimActive(state, player)) {
      this._notePlayerLaunchProvenance(player, state);
      const active = playerFlightControlsActive(state, player);
      if (!active) {
        this._cancelPlayerBoost(player);
        cancelPhaseBlink(player);
      }
      const raw = active ? state.input : NEUTRAL_INPUT;
      this._stepCraft(player, raw, dt, state, true);
      // Emit boost start/stop on the TRUE transition. _stepCraft set flags.boosting to the
      // resource-gated value; re-deriving it from raw input would desync audio/VFX when energy
      // cuts boost mid-hold (same fix as the retired legacy controller).
      const wasBoosting = player._wasBoosting || false;
      if (player.flags.boosting && !wasBoosting) emitBoostToggle(this.bus, 'ship:boostStart', player.id, player.boost?._burnDir, liveKick(player)?.heading);
      else if (!player.flags.boosting && wasBoosting) emitBoostToggle(this.bus, 'ship:boostStop', player.id);
      player._wasBoosting = player.flags.boosting;
    } else if (player) {
      settleBank(player, dt);
      levelChaseFlight(player, dt, state);
      this._cancelPlayerBoost(player);
      cancelPhaseBlink(player);
      this._endSwing();
    }

    const pass = this._npcFlightPass ??= { missiles: [] };
    pass.slew = npcInputSlew(dt);
    pass.source = pass.environment = pass.assist = null;
    for (const entity of flightCraftCandidates(state)) {
      if (!entity || entity.id === state.playerId || entity.alive === false) continue;
      if (entity.type !== 'ship' && entity.type !== 'drone') continue;
      // A wake-handoff hauler keeps an authored cruise. Flight drag would change the
      // speed the pilot has to match, so this hull is not a flight craft.
      // Riding stowaways shadow their container and have no independent drive.
      if (entity.data && (entity.data.wakeHaulerOf || entity.data.ridingContainerId != null)) continue;
      // Abstract/dormant/aggregate stay under catch-up unless a wake carries intent.
      if (!entityNeedsFlightStep(entity)) continue;
      const ceresControl = consumeCeresBreakerControl(entity, state);
      if (ceresControl) {
        writePhysicsControl(entity, ceresControl);
        publishCeresWorkfleetActuation(entity, ceresControl, state.tick, state);
        pass.source = pass.environment = pass.assist = null;
        continue;
      }
      if (ceresWorkfleetCarrierResuming(entity, state)) continue;
      const intent = entity.data?.intent;
      if (!npcDriveRequested(entity, intent)) continue;
      const helm = npcFlightHelmOwner(entity, state, this.helpers);
      // A gripped or dead hull keeps its momentum: no authorised drive computes or writes.
      if (helm === 'none') continue;
      stepNpcDrive(this, entity, intent || NEUTRAL_INPUT, dt, state, helm === 'intent', pass);
    }
    pass.source = null;
    pass.missiles.length = 0;

    this._diag.tickMs = Math.max(0, perfNow() - t0);
    if (player) this._publishPlayerDiagnostics(player, state);
  },

  _stepCraft(entity, rawInput, dt, state, isPlayer, writeControl = true) {
    if (!isPlayer) return stepNpcDrive(this, entity, rawInput, dt, state, writeControl);
    const saucer = isPlayerSaucer(entity);
    if (saucer && rawInput?.blocked) rawInput = NEUTRAL_INPUT;
    const baseProfile = applyFeelEnvelope(resolvePropulsionProfile(entity, state), hullIdFromEntity(entity), entity.flightClass);
    const runtime = propulsionRuntime(entity, baseProfile);
    const gridHeld = raceGridHolding(state);
    let input = playerDriveInput(entity, rawInput, runtime, state, gridHeld);
    const tether = state.player?.tether;
    let profile = state.input?.autoFire ? applyAutoTargetHelmProfile(baseProfile) : baseProfile;
    let autopilot = null;
    if (gridHeld) stopAutopilot(this, state, 'race-grid');
    else autopilot = resolveAutopilotInput(this, entity, rawInput, input, dt, state, profile);
    if (autopilot?.input) input = autopilot.input;
    this._syncPlayerFlightMode(state, autopilot);

    // Hero maneuvers publish bounded V3 inputs only. The choreography owner cannot write a
    // pose or velocity; its life- and tick-bound packet is consumed here before propulsion.
    const maneuvers = !saucer && state.heroManeuverRuntime;
    const maneuverIntent = maneuvers?.heroManeuverIntent;
    const heroManeuverActive = currentManeuver(maneuverIntent, entity, state);
    const cryoScale = helmControlScaleFromCombat(state, entity.id);
    if (entity._resumeFlightHeight) {
      entity._resumeFlightHeight = false;
      // A site restores its own vertical motion. Outside one, even a save
      // resumed in overhead needs a gentle return from the last climb.
      const { x, z } = entity.pos;
      if (!state.depthBoxes?.some(b => b?.at && Math.abs(x - b.at.x) <= b.halfX && Math.abs(z - b.at.z) <= b.halfZ)) {
        const bounds = chaseBounds(state, entity);
        entity._chaseFlight = true;
        entity._chaseFloorY = bounds.floorY;
        entity._chaseCeilingY = bounds.ceilingY;
      }
    }
    const chase = !saucer && !gridHeld && !heroManeuverActive && !autopilot?.active
      && !rawInput?.blocked && !rawInput?.autopark && Number.isFinite(rawInput?.pitchIntent)
      && playerFlightControlsActive(state, entity) && isChaseFlight(state);
    if (chase) {
      stepChaseFlight(entity, state, input, rawInput?.pitchIntent, dt, cryoScale);
    } else {
      levelChaseFlight(entity, dt, state);
    }
    const pinballBoostRequest = maneuvers?.heroManeuverBoost;
    const pinballBoostActive = currentManeuver(pinballBoostRequest, entity, state)
      && pinballBoostRequest.suppressBoost === true;
    if (heroManeuverActive) {
      input.throttle = clampNumber(finite(maneuverIntent.throttle), -1, 1);
      input.strafe = clampNumber(finite(maneuverIntent.strafe), -1, 1);
      // HARMONY-FIX 7 (R23): the maneuver owns throttle, strafe and boost; the nose stays the
      // pilot's (input.turn is left exactly as the pilot's own stick made it).
      input.boost = maneuverIntent.boost === true;
      input.brake = false;
      input.travelDrive = undefined;
      input.velocityVectoring = false;
      input.unvectoredCruiseSteering = false;
    }
    if (pinballBoostActive) {
      // A fitted Pinball Rush owns the Boost hold/release gesture for this exact hull life and
      // tick. Ordinary steering remains live; only the competing boost/dash path is suppressed.
      input.boost = false;
    }

    const resultSlot = driveSlot(entity, state, true, runtime);
    const driveAuthority = this._driveAuthority = resultSlot.drive;
    const body = bodySnapshotInto(entity, profile, _stepBody);
    const orbitAnchor = tether && tether.targetId != null && state.entities
      && typeof state.entities.get === 'function'
      ? state.entities.get(tether.targetId)
      : null;
    // A hull whose signature locks its thrust burns along the line it was lit on. The pilot's own
    // stick picks that line (dead stick means the nose); brake, autopilot and heroics never do.
    const thrustHeading = entity.data?.derived?.signature?.lockThrust === true
      && !saucer && !input.brake && !heroManeuverActive && !autopilot?.active
      ? commandedHeading(entity, input) : null;
    const helmTurn = input.turn; // before a swing takes the helm
    const handFlown = !gridHeld && !saucer && !heroManeuverActive && !autopilot?.active
      && playerFlightControlsActive(state, entity);
    const orbitAssist = stepAnchorRelativeOrbitAssist({
      host: body, anchor: orbitAnchor, tether, input, profile,
      swinging: stepSwingCommand(entity, orbitAnchor, tether, input, handFlown, dt),
      strength: state.settings?.gameplay?.orbitAssistStrength,
      controlsBlocked: !handFlown || rawInput?.actions?.directionalStick === true
        || (thrustHeading != null && input.boost && !(entity.boost?._burnCdT > 0)),
    });
    if (orbitAssist.active) input = orbitAssist.input;

    const autoBoost = !!(autopilot && autopilot.active);
    // Veil Step (mod_veil_step → derived.phaseBlink) replaces the thruster boost.
    // Shift throws a shadow ahead and the release puts the hull there. The
    // capacitor still refills through the boost machine, with the key forced
    // off so a dash impulse and the afterburner cannot also fire.
    const veil = !saucer && !autoBoost && !pinballBoostActive
      && !!(entity.data && entity.data.derived && entity.data.derived.phaseBlink);
    let veilBusy = false;
    if (veil) {
      const phase = stepPhaseBlink({
        entity,
        held: !!(rawInput && rawInput.boost),
        dt,
        state,
        bus: this.bus,
        now: finite(state && state.simTime, 0),
      });
      veilBusy = !!(phase && phase.busy);
      input.boost = false;
    }
    // Input owns the latch. Read its published state before stepping boost so an engaged burn
    // does not also regenerate the same capacitor in this tick; the burn debit below is the
    // only new consumer and remains player-only.
    const requestedTravelBurn = travelBurnEngaged(state);
    const swing = orbitAssist.active && !saucer ? swingPush(orbitAssist.telemetry, profile) : null;
    const boosting = this._stepPlayerBoost(entity, input.boost, dt, state, {
      swing,
      suppressDash: autoBoost || veil || saucer || pinballBoostActive,
      suppressRegen: requestedTravelBurn || veilBusy,
      thrustHeading,
      braking: input.brake,
      reversing: input.throttle < 0,
      raw: rawInput,
      way: ropeWay(entity, orbitAnchor, tether, swing, helmTurn),
    });
    if (kickGoesBack(entity)) {
      // S is the brake until the ship is going backwards. The kick has already done that part.
      input.brake = false;
      input.throttle = -1;
      input.aimSteered = true;
    } else if (input.brake) dropKick(entity);
    else if (kickHolds(entity)) input.aimSteered = true;
    if (pinballBoostActive && typeof pinballBoostRequest.dashRequestId === 'string') {
      const accepted = this._triggerDash(entity, normalizeBoostResource(entity), state,
        pinballBoostRequest.dashScale);
      const runtime = state.flightRuntime || (state.flightRuntime = {});
      runtime.heroManeuverDashReceipt = {
        requestId: pinballBoostRequest.dashRequestId,
        tick: state.tick,
        playerId: entity.id,
        occupantGeneration: entity.occupantGeneration,
        accepted,
        reason: accepted ? null : 'dash_drive_or_energy_unavailable',
      };
    }
    input.boost = boosting;
    if (input.brake) input.boostReleased = false; // the brake keeps a plate drive's charge for its own stop
    if (Number.isFinite(entity.boost._burnDir)) {
      input.thrustHeading = entity.boost._burnDir;
      input.throttle = 1;
      input.strafe = 0;
      input.aimSteered = true;   // the nose owes the path nothing while the burn owns it
    }
    // Only the live manual helm owns back-thrust and can light the main engine on a centred
    // stick. Leave a deliberate reverse or strafe alone. A swing, travel and locked burns
    // each own their own line of thrust, even on a tick with no stick deflection.
    const manualHelm = !saucer && !gridHeld && !heroManeuverActive
      && !autoBoost && playerFlightControlsActive(state, entity);
    input.manualReverse = manualHelm;
    const freeBoost = boosting && manualHelm && !input.brake && !requestedTravelBurn
      && !orbitAssist.active && !Number.isFinite(entity.boost._burnDir);
    if (freeBoost && chase && input.strafe === 0 && input.throttle >= 0) {
      // Only a paid boost may launch from rest. A dry Shift hold cannot light cruise.
      entity._chaseThrottle = 0.68;
      input.throttle = 1;
    } else if (freeBoost && input.throttle === 0 && input.strafe === 0) input.throttle = 1;
    const boostTop = boostTopMult(profile, entity, state, dt, boosting);
    if (boosting) profile = boostProfile(profile, boostTop);
    applyMasslineFlightModifiers(input, state, earnedMomentumUntil(state));
    // Velocity-vectoring assist (design/FEEL_CONTRACT.md §C; docs/TUNING_JOBS.md job 1). A
    // player-only shaping seam like the feel envelope: NPC intents never carry the key, so their
    // kernel results are unchanged. Off during a swing (the orbit assist rewrites `turn`; a rope
    // on its own changes nothing) and under autopilot, so the experiment touches hand-flown
    // flight only. `settings.gameplay.velocityVectoring`: absent/true = the band defaults,
    // false = off, object = rate overrides for the lab.
    const vectoringSetting = state && state.settings && state.settings.gameplay
      ? state.settings.gameplay.velocityVectoring
      : undefined;
    // Keep the ordinary cruise governor out of a counterturn. The swing
    // yields the nose to the pilot so it can turn across the old tangent.
    const cruiseSteering = !autopilot?.active && !orbitAssist.active && !orbitAssist.countersteering;
    input.velocityVectoring = vectoringSetting !== false && cruiseSteering
      ? (vectoringSetting == null ? true : vectoringSetting)
      : false;
    // The manual unvectored cruise governor still has to steer a held thrusting turn.
    // Keep this player-only: a swing and the flight computer own their own turn contracts.
    input.unvectoredCruiseSteering = vectoringSetting === false && cruiseSteering;
    if (!gridHeld) debitTravelBurn(this, entity, input, dt, state);
    let orbitSwingScale = 1;
    this._liveSwingCommit(entity, state, rawInput, input);
    if (orbitAssist.active) {
      orbitSwingScale = orbitSwingThrottleScale(
        orbitAssist.telemetry, commandedTranslationSpeed(input, profile),
      );
      // The orbit governor works in the anchor's frame. Scaling the stick
      // here also scaled the speed limit, starving short swings twice.
      if (!saucer) input.orbitDrive = orbitAssist.telemetry;
      else input.throttle *= orbitSwingScale;
    }
    if (!saucer && !gridHeld) applyRoll(entity, body, state, stepBreakRoll(entity, rawInput, dt, state, { bus: this.bus }));
    if (gridHeld) {
      input.throttle = input.strafe = input.turn = 0;
      input.boost = false;
      input.brake = true;
      input.travelDrive = undefined;
    }
    // OVH-07 Orbit-Fire: on a tight rope to a fixed or overwhelmingly heavier anchor, the orbit frees the
    // nose from the tangent (assistedTurnBound stands down) so fixed mounts can bear inside ±110°.
    if (tether && tether.active === true && tether.phase !== 'slack' && orbitAnchor) {
      const anchorFixed = orbitAnchor.physicsBody && orbitAnchor.physicsBody.dynamic === false;
      const playerMass = Number.isFinite(body && body.mass) ? body.mass : (Number.isFinite(entity.mass) ? entity.mass : 0);
      const anchorMass = Number.isFinite(orbitAnchor.mass) ? orbitAnchor.mass
        : (orbitAnchor.physicsBody && Number.isFinite(orbitAnchor.physicsBody.mass) ? orbitAnchor.physicsBody.mass : 0);
      if (anchorFixed || (playerMass > 0 && anchorMass >= playerMass * 3)) {
        // Direct write: the packet is rebuilt/reset per solve (see playerDriveInput),
        // and an orbit-assist input here is a fresh per-solve object. No spread copy.
        input.anchoredOrbit = true;
      }
    }
    const travelling = input.travelDrive?.state === 'engaged';
    const pushed = stepBoostLoan(entity, input, profile, boostTop, boosting, body.mass, dt);
    // A field drive turns the velocity it will have after this tick's push or
    // repayment. Turning the old, longer vector left a little speed on every
    // corner. Only the drive's borrowed snapshot changes. Physics owns the impulse.
    if (profile.family === DRIVE_FAMILIES.GRAVIMETRIC && cruiseSteering && !saucer) body.vel = pushed;
    if (boosting && !gridHeld && !heroManeuverActive && !autopilot?.active && input.throttle > 0 && !travelling) {
      input.boostFrom = pushed.earned;
    }
    input.driveShare = stepDriveBuildUp(resultSlot, input, hullFeelOf(hullIdFromEntity(entity)), entity.vel);
    const result = stepCraftDrive(resultSlot, dt, body, body, input, profile, flightEnvironment(state, profile), writeControl);
    if (saucer) {
      const automatic = !!(autopilot?.active);
      const controls = playerFlightControlsActive(state, entity) && !gridHeld;
      // Automatic pilots still navigate by their local intent; manual axes are world axes.
      const cf = Math.cos(body.rot), sf = Math.sin(body.rot);
      const intent = !controls ? { brake: true } : automatic ? {
        moveX: input.throttle * cf - input.strafe * sf,
        moveZ: input.throttle * sf + input.strafe * cf, brake: input.brake,
      } : rawInput;
      const velocity = saucerVelocity(intent, boosting,
        cryoScale * (driveAuthority.thrustInputScale ?? 1));
      queueSaucerVelocity(entity, velocity, { tick: state.tick, haltYaw: !automatic });
      result.force = { x: 0, y: 0, z: 0 };
      if (!automatic) result.torque = { x: 0, y: 0, z: 0 };
      result.impulse = null;
      result.maxSpeed = Infinity;
      // The field is intrinsic. Boost still pays the existing meter, not acceleration-energy
      // designed for thrusters (a 90-degree turn must not drain a fictitious engine impulse).
      result.resourceDelta.energy = result.resourceDelta.fuel = -0;
      result.resourceDelta.heat = 0;
    }
    const helmCommand = helmFor(result, input, driveAuthority, cryoScale,
      saucer ? 'player-saucer-inertialess' : 'player-flight-v3');
    // The kick has the course until it lets go. Thrust along the nose would drag the ship off the line he chose.
    if (helmCommand.force && (kickHolds(entity) || pushed.kicked)) helmCommand.force.x = helmCommand.force.z = 0;
    if (writeControl) writePhysicsControl(entity, helmCommand);
    if (!saucer && !gridHeld && orbitAssist?.active === true
      && Number.isFinite(result.telemetry?.targetYawRate)
      && Number.isFinite(helmCommand.torque?.y)) {
      // This describes the final command already queued above, never a tether-derived guess.
      // The runtime leaf is transient; no entity/save record gains a steering exemption.
      state.flightRuntime.angularIntent = {
        version: 1, source: helmCommand.source, active: true,
        kind: 'orbit-assist',
        reason: orbitAssist.telemetry.reason,
        playerId: entity.id,
        occupantGeneration: Number.isSafeInteger(entity.occupantGeneration) ? entity.occupantGeneration : null,
        tick: state.tick, sim: state.simTime, dt,
        targetYawRate: result.telemetry.targetYawRate,
        angularAcceleration: helmCommand.torque.y / body.inertia,
      };
    }
    if (writeControl && helmCommand.impulse) {
      const { x, z } = helmCommand.impulse, dv = Math.hypot(x, z) / body.mass;
      // The pulse a plate drive fires as Shift comes up is boost too: capped, lent and spread from the next step,
      // and on a swing it goes round with it, like the press.
      if (input.boostReleased && dv > 0) {
        const steps = hullFeelOf(hullIdFromEntity(entity))?.boostPushSteps ?? 1;
        startPush(entity, 'boost', swing ? { dv: Math.min(dv, swing.room), x: swing.x, z: swing.z, steps }
          : { dv, x: x / dv / body.mass, z: z / dv / body.mass, steps });
      } else queuePhysicsImpulse(entity, helmCommand.impulse);
    }
    if (boosting && !travelling) {
      // The whole change in speed, on top of this step's push: thrust across the path, as in a corner, adds some too.
      const { x, z } = pushed, { force } = helmCommand, k = dt / body.mass;
      lendSpeed(entity, Math.max(0, Math.hypot(x + force.x * k, z + force.z * k) - Math.hypot(x, z)));
    }
    if (writeControl && input.orbitDrive && orbitAnchor && tether.phase !== 'slack'
      && orbitAnchor.physicsBody?.dynamic !== false && lineDriveForce(input.orbitDrive, profile, {
      hostMass: body.mass, loadMass: finite(orbitAnchor.physicsBody?.mass, finite(orbitAnchor.mass)),
      throttle: input.throttle, boost: boosting,
    }, _lineDrive)) {
      queuePhysicsImpulse(orbitAnchor, { x: _lineDrive.x * dt, y: 0, z: _lineDrive.z * dt });
    }
    finishDrive(entity, input, result, boosting);
    // The disc stays level, and third person flies by its own wings (stepChaseFlight).
    const lean = saucer ? null : hullFeelOf(hullIdFromEntity(entity))?.lean;
    if (!lean) entity.bank = 0;
    else if (chase) clearHullLean(entity);
    else entity.bank = stepHullLean(entity, lean, helmTurn * cryoScale, dt);
    const frame = entity._flightFrame || (entity._flightFrame = {});
    // The jets fire from the side the kick comes from, the bow ones when it goes back (nozzleCommand.js).
    const kick = liveKick(entity), jet = kick ? kickJet(entity, dt) : 0;
    frame.kickX = jet ? Math.cos(kick.heading) * jet : 0;
    frame.kickZ = jet ? Math.sin(kick.heading) * jet : 0;
    // Chase steering lights cruise independently of the raw forward axis.
    // Publish the resolved helm with this pose so the worker's exhaust and
    // engine bed get the actual burn, including a paid launch from rest.
    frame.commandedThrottle = input.brake ? 0 : input.throttle;
    frame.autopursuit = null;
    frame.autopilot = autopilot && autopilot.active ? autopilot.telemetry : null;
    frame.orbitAssist = orbitAssist
      ? { active: orbitAssist.active, ...orbitAssist.telemetry, swingThrottleScale: orbitSwingScale }
      : { active: false, reason: 'unavailable' };
    frame.swingCommit = publishSwingCommit(this._swingCommit, state);
    // Break-roll telemetry (published state only): the roll the renderer is drawing and
    // the cooldown the gesture read is gating on, for the instrument and tests.
    const breakBag = entity._breakRoll;
    frame.breakRoll = breakBag
      ? {
        active: !!breakBag.active, dir: breakBag.dir || 0,
        progress: breakBag.active
          ? clampNumber((finite(state.simTime, 0) - breakBag.t0) / BREAK_ROLL_TUNING.durationS, 0, 1) : 0,
        cooldownReadyIn: Math.max(0, breakBag.cooldownUntil - finite(state.simTime, 0)),
      }
      : { active: false, reason: 'unavailable' };
    // SF-012: untargeted swept-hull advisory for the hand-flown slide. Published state only —
    // the profile may carry boost shaping from earlier in this step, but nothing here writes
    // back into input, profile, or the physics command.
    frame.sweptHull = this._publishSweptHullAdvisory(entity, state, profile, {
      handFlown: !(autopilot && autopilot.active),
      controlsActive: playerFlightControlsActive(state, entity),
    });
    emitThrustCue(this.bus, state, entity, input, result.telemetry);
    emitPropulsionEvents(this.bus, entity, result.events);
  },

  _armLaunchEarned(state) {
    const hull = state?.entities?.get?.(state.playerId);
    if (!state?.player || !hull || hull.alive === false || hull.flags?.defeated) return;
    state.player.earnedMomentumUntil = finite(state.simTime, 0) + MASSLINE_SLING_TAG_S;
  },

  // Flight steps before weapons and fields, so a hit recorded this tick is visible next step.
  // One record arms the window once; a well that keeps pulling (a new applied tick) renews it.
  _notePlayerLaunchProvenance(player, state) {
    const rec = readRecentImpulseProvenance(player, state && state.tick);
    if (!rec || !(rec.magnitude > 0) || !LAUNCH_PROVENANCE_TAGS.has(rec.tag)) return;
    const key = `${rec.tag}:${rec.appliedTick}`;
    if (key === this._launchProvenanceKey) return;
    this._launchProvenanceKey = key;
    this._armLaunchEarned(state);
  },

  // Player boost/dash state machine. Returns the resource-gated boosting flag to feed back into
  // propulsion. The dash IS the press: the impulse fires on the keydown edge and holding the key
  // cancels any further dash from that gesture (the hold itself is boost). X refuses both.
  // A pilot's press is a kick (kick.js): the held keys say which way, unless it goes with the swing he is in.
  // Also owns energy drain+regen and hysteresis arming.
  _stepPlayerBoost(e, rawBoostHeld, dt, state, opts = {}) {
    const boost = normalizeBoostResource(e);
    if (boost.dashCdT > 0) boost.dashCdT = Math.max(0, boost.dashCdT - dt);
    // FB-054 afterburner window (mods.boostDurS/boostCdS → derived.boost → e.boost): once a burn
    // is lit it ticks down whether or not the key stays held — you lit it, it burns — and only
    // after it dies does burnCdS start gating the next light. The energy capacitor below still
    // applies inside the window.
    if (boost._burnCdT > 0) boost._burnCdT = Math.max(0, boost._burnCdT - dt);
    let burnerJustSpent = false;
    if (boost._burnT > 0) {
      const live = boost._burnActive === true;
      boost._burnT = Math.max(0, boost._burnT - dt);
      if (boost._burnT <= 0) {
        boost._burnCdT = boost.burnCdS;
        burnerJustSpent = live;
      }
    }

    const controlsBlocked = !!(state.ui && state.ui.screenStack && state.ui.screenStack.length);
    const suppressBoost = !!this._suppressBoostUntilRelease;
    const shiftHeld = !!rawBoostHeld && !suppressBoost;
    const boostWasHeld = !!this._prevBoost;
    const keyed = !!opts.raw && !opts.suppressDash && !!hullFeelOf(hullIdFromEntity(e));
    let onRope = false;
    if (keyed) {
      const now = finite(state.simTime);
      readKickKeys(e, opts.raw, now);
      if (shiftHeld && !boostWasHeld && (!opts.braking || opts.raw.backing > 0)) askKick(e, now);
      const due = dueKick(e, now, opts.way);
      if (due?.line) onRope = true;
      else if (due) this._kick(e, boost, state, now, due);
      const live = liveKick(e);
      if (live && opts.thrustHeading != null) {
        opts.thrustHeading = live.heading; // a locked burn follows the line the keys chose
        if (live.done === 0 && boost._burnDir != null) boost._burnDir = null;
      }
    } else forgetKickKeys(e);
    const boostHeld = shiftHeld && !opts.braking && !opts.reversing && !(keyed && kickGoesBack(e));
    // The escapement on the glass runs a locked burn down and winds it back up; no words needed.
    const burnShown = e.data?.derived?.signature?.lockThrust === true;
    let dashSpoken = false;
    if (keyed ? onRope : boostHeld && !boostWasHeld && !opts.suppressDash) {
      // Press edge: start the push now. Holding past this point is just boost. The pre-kick event
      // tells presentation (FOV/plume/audio) how long the push lasts, and only when the press can
      // actually produce thrust: an empty capacitor stays silent rather than mimicking success.
      const dashed = this._triggerDash(e, boost, state, 1, opts.swing, opts.thrustHeading);
      if (!dashed && boost.dashImpulse > 0) dashSpoken = true;
      else if (dashed && boost.energy <= 1) {
        // The dash already spent the tank under the sustain floor. Disarm now, or regen
        // on this same hold climbs back through `energy > 1` and the burn relights.
        boost._boostArmed = false;
        if (boost.burnDurS > 0 && !(boost._burnT > 0) && boost._burnCdT > 0) this._burnerCoolTold = true;
        if (!travelBurnEngaged(state) && this.bus && typeof this.bus.emit === 'function') {
          this.bus.emit('toast', { text: 'Boost spent', kind: 'warn', ttl: 1.6 });
        }
      }
    }
    if (!rawBoostHeld && suppressBoost && !controlsBlocked) this._suppressBoostUntilRelease = false;
    this._prevBoost = shiftHeld; // a press the brake refused is spent: letting go of the brake is not a new one
    if (!boostHeld) {
      this._burnerCoolTold = false;
      this._dashSpokeThisHold = false;
      this._dashEmptyThisHold = false;
    }
    if (dashSpoken) {
      this._dashSpokeThisHold = true;
      // An empty tank never starts dashCdT, so the excuse has to last the whole hold.
      // Otherwise the cooling line arrives on the next frame beside "Boost empty".
      if (!(boost.dashCdT > 0)) this._dashEmptyThisHold = true;
    }
    if (burnerJustSpent && boostHeld) {
      this._burnerCoolTold = true;
      // A tank already under the sustain floor has said "Boost spent". The window
      // ending on that same hold must not add a second sentence.
      if (!burnShown && boost.energy > 1 && this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('toast', { text: 'Afterburner spent', kind: 'warn', ttl: 1.6 });
      }
    }

    // Sustained boost with hysteresis gating (cut-out at the energy>1 floor, re-arm at 35%).
    if (!('_boostArmed' in boost)) boost._boostArmed = true;
    // Travel burn debits this same tank after the boost step. A hold can arrive already
    // under the floor while still armed; regen would otherwise relight it for one frame.
    if (boostHeld && boost.max > 0 && boost._boostArmed && boost.energy <= 1) {
      boost._boostArmed = false;
      // Travel burn debits this tank after the boost step and already said so.
      if (!dashSpoken && !this._travelSpentTold && !travelBurnEngaged(state) && this.bus && typeof this.bus.emit === 'function') {
        this.bus.emit('toast', { text: 'Boost spent', kind: 'warn', ttl: 1.6 });
      }
    }
    const burnerFitted = boost.burnDurS > 0;
    let boosting = false;
    if (boostHeld && boost.max > 0) {
      if (boost._boostArmed && boost.energy > 1) {
        // With a burner fitted, boost only exists inside a lit window; light it when the
        // cooldown has elapsed. Without one the capacitor governs alone, exactly as before.
        if (burnerFitted && boost._burnT <= 0 && boost._burnCdT <= 0) boost._burnT = boost.burnDurS;
        if (!burnerFitted || boost._burnT > 0) {
          boosting = true;
          boost.energy = Math.max(0, boost.energy - boost.drainRate * dt);
          // The sustain gate is `energy > 1`. A 60 Hz drain is smaller than that gap, so the
          // tank stops inside (0, 1] and used to stay armed — the hold relit as soon as regen
          // crossed 1. Cut out on the same floor. A dash refusal already spoke this tick.
          if (boost.energy <= 1) {
            boost._boostArmed = false;
            if (!dashSpoken && !travelBurnEngaged(state) && this.bus && typeof this.bus.emit === 'function') {
              this.bus.emit('toast', { text: 'Boost spent', kind: 'warn', ttl: 1.6 });
            }
          }
        }
      }
    } else if (boost.energy > boost.max * 0.35) {
      boost._boostArmed = true;
    }
    // A locked burn is one commitment: letting go or braking ends it, and it cools for the share it
    // spent. A tap costs a tap, a full burn the full wait, and no second press re-aims a live one.
    if (burnShown && boost._burnT > 0 && !boosting) {
      this._endBurn(e, boost.burnCdS * (1 - boost._burnT / boost.burnDurS));
    }
    boost._burnActive = boosting && burnerFitted && boost._burnT > 0;
    // Taken once, on the ignition tick, and held until the thrust stops for any reason.
    if (!boost._burnActive || !Number.isFinite(opts.thrustHeading)) {
      if (boost._burnDir != null) boost._burnDir = null;
    } else if (!Number.isFinite(boost._burnDir)) boost._burnDir = opts.thrustHeading;
    const burnerCooling = burnerFitted && boost._burnT <= 0 && boost._burnCdT > 0;
    const dashExcuseOver = !this._dashSpokeThisHold
      || (!(boost.dashCdT > 0) && !this._dashEmptyThisHold);
    if (!burnShown && burnerCooling && boostHeld && boost.energy > 1 && !this._burnerCoolTold && !dashSpoken && dashExcuseOver) {
      this._burnerCoolTold = true;
      if (this.bus && typeof this.bus.emit === 'function') {
        const left = Math.max(1, Math.ceil(boost._burnCdT));
        this.bus.emit('toast', { text: `Afterburner cooling — ${left}s`, kind: 'warn', ttl: 1.6 });
      }
    }
    if (!boosting && !opts.suppressRegen) {
      boost.energy = Math.min(boost.max, boost.energy + boost.regenRate * boostCapRegenScale(state, e) * dt);
    }
    return boosting;
  },

  /** Put the burner out now and start its wait. */
  _endBurn(e, cooldownS) {
    const boost = e && e.boost;
    if (!boost || !(boost.burnDurS > 0)) return;
    boost._burnT = 0;
    boost._burnCdT = cooldownS;
    boost._burnActive = false;
    if (boost._burnDir != null) boost._burnDir = null;
  },

  _breakBurnOnWall(payload) {
    const entities = this.state.entities;
    const player = entities.get(this.state.playerId);
    if (!Number.isFinite(player?.boost?._burnDir)
      || !(payload.preSolveClosingSpeed >= BURN_WALL_CLOSING_WU_S)) return;
    const other = entities.get(payload.aId === player.id ? payload.bId : payload.aId);
    const massOf = (body) => positive(body.physicsBody?.mass, positive(body.mass, 1));
    if (other && other.physicsBody?.dynamic !== false
      && massOf(other) < massOf(player) * BURN_WALL_MASS_RATIO) return;
    this._endBurn(player, player.boost.burnCdS);
  },

  /** One press: as hard as the tank can pay for, and never a refusal. */
  _kick(e, boost, state, now, due) {
    const drive = finite(this._driveAuthority?.forward, 1) * helmControlScaleFromCombat(state, e.id);
    if (!(boost.dashImpulse > 0 && boost.max > 0 && drive > 0)) return;
    const card = hullFeelOf(hullIdFromEntity(e));
    const cost = boost.max / card.kicks * (due.back ? KICK.backCost : 1);
    const kick = startKick(e, now, due, {
      power: Math.min(1, boost.energy / cost), drive, push: boost.dashImpulse, grip: card.grip, steps: card.boostPushSteps,
    });
    if (boost.energy > 1) emitBoostPreKick(this.bus, e.id, card.boostPushSteps * SG02_INPUT_DT);
    boost.energy = Math.max(0, boost.energy - cost);
    if (boost.energy <= 1) boost._boostArmed = false;
    this._sayDriveOut(e, state);
    // `angle` is off the nose, so a listener can tell a kick ahead from one to the side.
    this.bus?.emit?.('ship:dash', { shipId: e.id, impulse: boost.dashImpulse * kick.power, swung: false,
      kind: due.back ? 'back' : 'free', heading: kick.heading, angle: kick.angle, power: kick.power });
  },

  /** A pilot whose drive is shot out hears why the ship hardly moved. */
  _sayDriveOut(e, state) {
    if (e.id !== state.playerId || !(finite(this._driveAuthority?.forward, 1) <= DAMAGED_DRIVE_AUTHORITY_FLOOR + 1e-4)) return;
    if (state.combat?.entities?.[String(e.id)]?.subsystems?.subsystem_drive?.effectiveDisabled !== true) return;
    this.bus?.emit?.('toast', { text: 'Drive out — thrust is down to a crawl', kind: 'warn', ttl: 1.6 });
  },

  _triggerDash(e, boost, state, impulseScale = 1, swing = null, heading = null) {
    if (!(boost.dashImpulse > 0)) return false;
    if (boost.dashCdT > 0 || boost.energy < boost.dashCost) {
      // The press already happened. Don't play the success kick; say which gate held.
      if (e && state && e.id === state.playerId && this.bus && typeof this.bus.emit === 'function') {
        const text = boost.dashCdT > 0
          ? `Boost recharging — ${Math.max(1, Math.ceil(boost.dashCdT))}s`
          : 'Boost empty';
        this.bus.emit('toast', { text, kind: 'warn', ttl: 1.6 });
      }
      return false;
    }
    const cf = Math.cos(heading ?? finite(e.rot)), sf = Math.sin(heading ?? finite(e.rot));
    let imp = boost.dashImpulse * clampNumber(finite(impulseScale, 1), 1, 1.5);
    let dirX = cf, dirZ = sf;
    let swung = false;
    let swingSign = 1;
    // SWING DRIVE (mod_swing_drive_m → derived.swingDrive): with a live tether latched, the dash
    // becomes a pendulum input — the whole impulse is redirected onto the line's tangent (the
    // swing direction the hull is already carrying, else the side the nose points), and uprated,
    // so the press swings you AROUND the anchor instead of off it. Same energy cost, same
    // cooldown: the verb changes where the dash goes, not whether it fires.
    const derived = e.data && e.data.derived;
    const tether = state && state.player && state.player.tether;
    if (derived && derived.swingDrive && tether && tether.active && tether.targetId != null) {
      const anchor = state.entities && typeof state.entities.get === 'function'
        ? state.entities.get(tether.targetId) : null;
      const rx = anchor && anchor.pos ? e.pos.x - anchor.pos.x : 0;
      const rz = anchor && anchor.pos ? e.pos.z - anchor.pos.z : 0;
      const rLen = Math.hypot(rx, rz);
      if (rLen > 1) {
        const tx = -rz / rLen, tz = rx / rLen;           // unit tangent around the anchor
        const vel = e.vel || {};
        const tangential = (finite(vel.x) * tx + finite(vel.z) * tz);
        const facing = cf * tx + sf * tz;
        const sign = Math.abs(tangential) > 1 ? Math.sign(tangential)
          : (Math.abs(facing) > 0.05 ? Math.sign(facing) : 1);
        dirX = tx * sign;
        dirZ = tz * sign;
        imp *= SWING_DRIVE_GAIN;
        swung = true;
        swingSign = sign;
      }
    }
    // Keep a dash on a powered arc within the nose's tracking speed.
    // Spend no dash charge if the line is already turning that fast.
    if (swing) {
      dirX = swing.x;
      dirZ = swing.z;
      imp = Math.min(imp, swing.room);
      if (swung) swingSign = swing.direction;
    }
    // A hurt drive scales the shove. Cryo lock scales it again. Neither rewrites velocity.
    const cryoScale = helmControlScaleFromCombat(state, e.id);
    const driveScale = this._driveAuthority && Number.isFinite(this._driveAuthority.forward)
      ? this._driveAuthority.forward
      : 1;
    const scaled = imp * driveScale * cryoScale;
    // A live rope can already carry more speed than a dash may add. A zero shove is
    // not a dash: keep the capacitor/cooldown and all success cues for a useful press.
    if (!(scaled > 1e-6)) return false;
    const steps = hullFeelOf(hullIdFromEntity(e))?.boostPushSteps ?? 1;
    if (boost.energy > 1 && this.bus && typeof this.bus.emit === 'function') {
      emitBoostPreKick(this.bus, e.id, steps * SG02_INPUT_DT);
    }
    startPush(e, 'boost', { dv: scaled, x: dirX, z: dirZ, steps });
    if (e && state && e.id === state.playerId) {
      if (swung) this._armSwingCommit(state, tether, swingSign);
      else this._clearSwingCommit();
    }
    boost.energy = Math.max(0, boost.energy - boost.dashCost);
    boost.dashCdT = boost.dashCd;
    if (e && state) this._sayDriveOut(e, state);
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('ship:dash', { shipId: e.id, impulse: imp, swung });
      if (swung) this.bus.emit('ship:swingDash', { shipId: e.id, impulse: imp });
    }
    return true;
  },

  // The dash already started its one push. This only remembers which way that push
  // went, so a later forward command can yaw onto it. Cleared by time, a cut line, a
  // brake, a reversal, death, or a straight dash.
  _armSwingCommit(state, tether, direction) {
    if (!tether || tether.targetId == null) return;
    this._swingCommit = {
      until: finite(state && state.simTime, 0) + SWING_DRIVE_COMMIT_S,
      targetId: tether.targetId,
      direction: Math.sign(direction) || 1,
    };
  },

  _clearSwingCommit() {
    this._swingCommit = null;
  },

  // A new life, ship, berth or game never inherits the last one's swing, push, borrowed speed or lean.
  _endSwing() {
    const player = this.state?.entities?.get?.(this.state.playerId);
    this._clearSwingCommit();
    clearSwing(player);
    clearPush(player);
    clearKick(player);
    clearLentSpeed(player);
    clearHullLean(player);
  },

  _liveSwingCommit(entity, state, rawInput, input) {
    const commit = this._swingCommit;
    if (!commit) return null;
    const now = finite(state && state.simTime, 0);
    const tether = state && state.player && state.player.tether;
    const lateral = finite(rawInput && (rawInput.turnIntent ?? rawInput.turn));
    const reversed = lateral !== 0 && Math.sign(lateral) !== commit.direction;
    const lostLine = !tether || tether.active !== true || tether.targetId !== commit.targetId;
    if (!entity || entity.alive === false || lostLine || !!(input && input.brake)
        || reversed || !(now < commit.until)) {
      this._swingCommit = null;
      return null;
    }
    return commit;
  },

  // Called when controls go inactive (menu/docked) or on save:loaded/game:started. Suppresses an
  // immediate re-boost from a held key and emits the stop event if boost was active.
  _cancelPlayerBoost(e) {
    if (!e || !e.boost) { this._prevBoost = false; return; }
    const boost = e.boost;
    const hadGesture = !!(this._prevBoost || (e.flags && e.flags.boosting));
    if (hadGesture) this._suppressBoostUntilRelease = true;
    this._prevBoost = false;
    boost._boostHoldT = 0;
    boost._dashCandidate = false;
    boost._burnActive = false;
    if (boost._burnDir != null) boost._burnDir = null;
    if (!e.flags) e.flags = {};
    const wasBoosting = !!(e.flags.boosting || e._wasBoosting);
    e.flags.boosting = false;
    e._wasBoosting = false;
    if (wasBoosting && this.bus && typeof this.bus.emit === 'function') {
      emitBoostToggle(this.bus, 'ship:boostStop', e.id);
    }
  },

  // Save/load fidelity: the serialized boost state is the truth. A burn saved mid-window
  // continues rather than dying silently on continue, a still-held key is not a new press edge
  // (which would re-fire the dash impulse), and a fresh hold after load presses cleanly. Only
  // the double-tap dash gesture resets — a tap pair may not span a save. The menu/docked
  // cancel path (_cancelPlayerBoost) is unchanged; its stale-key suppression still applies
  // where input was interrupted rather than re-seated.
  _cancelPlayerBoostOnRestore() {
    const state = this.state;
    const player = state && state.entities && state.playerId
      ? state.entities.get(state.playerId) : null;
    this._restorePlayerBoost(player);
  },

  _restorePlayerBoost(e) {
    if (!e || !e.boost) { this._prevBoost = false; return; }
    const boost = e.boost;
    boost._boostHoldT = 0;
    boost._dashCandidate = false;
    const boosting = !!(e.flags && e.flags.boosting);
    e._wasBoosting = boosting;
    this._prevBoost = boosting;
    this._suppressBoostUntilRelease = false;
  },

  _resetSweptHullLatch() {
    // Lazily rebuilt by _publishSweptHullAdvisory when the system instance skipped init()
    // (probe harnesses build bare Object.create(flightV3) hosts).
    this._sweptHull = { active: false, contactId: null, sliding: false, emittedAt: -Infinity };
  },

  /**
   * SF-012 swept-hull advisory for hand-flown slides — publish untargeted telemetry.
   *
   * Returns the bounded advisory object the player's `_flightFrame.sweptHull` carries each tick,
   * and emits `flight:sweptHull` on the existing event bus when the advisory face changes (or on
   * the re-emit cooldown while held). The sweep only runs for the live player with active
   * controls and no flight computer: autopilot has its own targeted avoidance telemetry, and a
   * pilot behind a menu cannot act on a warning, so neither gets one. NPCs never publish —
   * this is hand-flight instrumentation.
   */
  _publishSweptHullAdvisory(entity, state, profile, gate) {
    const contacts = gate.handFlown && gate.controlsActive
      ? sweptHullContacts(state, entity)
      : null;
    const advisory = computeSweptHullAdvisory(entity, profile, contacts);
    const contact = advisory.active ? contacts?.find(e => e.id === advisory.contactId) : null;
    advisory.contactGeneration = contact?.occupantGeneration ?? null;
    const latch = this._sweptHull
      || (this._sweptHull = { active: false, contactId: null, sliding: false, emittedAt: -Infinity });
    if (advisory.active && this.bus && typeof this.bus.emit === 'function') {
      const now = finite(state && state.simTime, 0);
      const faceChanged = !latch.active
        || latch.contactId !== advisory.contactId
        || latch.contactGeneration !== advisory.contactGeneration
        || latch.sliding !== advisory.sliding;
      if (faceChanged || now - latch.emittedAt >= SWEPT_HULL_REEMIT_S) {
        this.bus.emit('flight:sweptHull', sweptHullEventPayload(entity.id, advisory));
        latch.emittedAt = now;
      }
    }
    latch.active = advisory.active;
    latch.contactId = advisory.contactId;
    latch.contactGeneration = advisory.contactGeneration;
    latch.sliding = advisory.sliding;
    return advisory;
  },

  _clearAngularIntent(state = this.state) {
    if (!state) return;
    const runtime = state.flightRuntime || (state.flightRuntime = {});
    runtime.angularIntent = null;
  },

  _publishPlayerDiagnostics(player, state) {
    const profile = resolvePropulsionProfile(player, state);
    const frame = player._flightFrame || {};
    _diagArgs.body = bodySnapshotInto(player, profile, _diagBody);
    _diagArgs.profile = profile;
    _diagControl.telemetry = player._flightFrame;
    _diagControl.authority = this._driveAuthority || null;
    const telemetry = computeFlightTelemetry(_diagArgs);
    const stop = telemetry.braking;
    const mode = frame.mode || 'assisted';
    const d = this._diag;
    d.shipId = player.id;
    d.driveId = profile.id;
    d.family = profile.family;
    d.mode = mode;
    d.assistMode = mode;
    d.assistStrength = flightAssistStrength(frame, mode);
    d.speed = telemetry.speed;
    d.forwardSpeed = telemetry.forwardSpeed;
    d.lateralSpeed = telemetry.lateralSpeed;
    d.driftAngle = telemetry.driftAngle;
    d.stopDistance = Math.min(stop.directDistance, stop.flipBurnDistance);
    d.stopTimeS = Math.min(stop.directTimeS, stop.flipBurnTimeS);
    state.flightRuntime = state.flightRuntime || {};
    state.flightRuntime.diagnostics = this._diag;
    state.flightRuntime.telemetry = telemetry;
  },

  _sanitizeAllRuntime() {
    const state = this.state;
    if (!state || !state.entityList) return;
    for (const entity of flightCraftCandidates(state)) {
      if (!entity || (entity.type !== 'ship' && entity.type !== 'drone')) continue;
      const profile = resolvePropulsionProfile(entity, state);
      entity.data = entity.data || {};
      entity.data.propulsionRuntime = {
        ...createPropulsionRuntime(profile),
        ...(entity.data.propulsionRuntime || {}),
        // previousBoost rides the serialized packet on purpose: a craft saved mid-boost keeps
        // its edge state through save:loaded instead of re-firing a phantom press (and the dash
        // impulse that rides it) on the first tick after restore.
        previousBoost: !!(entity.data.propulsionRuntime && entity.data.propulsionRuntime.previousBoost),
      };
    }
  },

  _settleAllBanks(dt, state) {
    for (const entity of flightCraftCandidates(state)) {
      if (!entity || (entity.type !== 'ship' && entity.type !== 'drone')) continue;
      if (!(Math.abs(entity.bank) > 0.0005)) continue;
      settleBank(entity, dt);
    }
  },

  _syncPlayerFlightMode(state, autopilot) {
    const cruise = state && state.player && state.player.cruise;
    if (cruise && (cruise.phase === 'charging' || cruise.phase === 'cruising')) {
      this._setFlightMode('cruise', cruise.phase);
      return;
    }
    if (autopilot && autopilot.active) {
      this._setFlightMode('lane', autopilot.telemetry && autopilot.telemetry.status || 'autopilot');
      return;
    }
    const current = state && state.flight && state.flight.mode;
    this._setFlightMode('manual', current === 'lane' ? 'released' : 'manual');
  },

  _setFlightMode(mode, reason = 'manual') {
    const state = this.state;
    if (!state) return;
    const flight = state.flight || (state.flight = { mode: 'manual', previousMode: 'manual', modeReason: 'boot', modeChangedTick: 0 });
    const next = normalizeFlightComputerMode(mode);
    const prev = normalizeFlightComputerMode(flight.mode);
    if (prev === next) {
      flight.mode = next;
      flight.modeReason = reason;
      return;
    }
    flight.previousMode = prev;
    flight.mode = next;
    flight.modeReason = reason;
    flight.modeChangedTick = Number.isFinite(state.tick) ? state.tick : 0;
    if (this.bus && typeof this.bus.emit === 'function') {
      this.bus.emit('flight:modeChanged', { from: prev, to: next, reason });
    }
  },
};

// Alias permits existing `import { flight } ...` call sites after the file switch.
export const flight = flightV3;

/** Annotate the already-allocated player input packet with optional MASSLINE flight modifiers.
 * The kernel stays state-agnostic; player-only reachability stays at this adapter.
 * Mutating the packet avoids adding a new allocation to the 60 Hz craft update. */
export function applyMasslineFlightModifiers(input, state, eventSlingUntil = 0) {
  if (!input || typeof input !== 'object') return input;
  const now = finite(state && state.simTime, 0);
  const tether = state && state.player && state.player.tether;
  const tetherTagged = !!(tether && (tether.slingshot || finite(tether.slingshotT, 0) > 0));
  input.physicsEarnedMomentum = tetherTagged || finite(eventSlingUntil, 0) > now;
  input.earnedMomentumDecayTauS = MASSLINE_SLING_DECAY_TAU_S;
  input.earnedMomentumAssistScale = input.physicsEarnedMomentum ? MASSLINE_EARNED_ASSIST_SCALE : 1;

  const cloak = state && state.massline2 && state.massline2.cloak;
  const coasting = Math.abs(finite(input.throttle, 0)) <= 0.025
    && Math.abs(finite(input.strafe, 0)) <= 0.025
    && !input.boost
    && !input.brake;
  input.coastAssistScale = cloak && cloak.active && coasting
    ? CLOAK_COAST_ASSIST_SCALE
    : 1;

  // The player latch owns the burn. Its last cap goes to the governor, and
  // the latch reads the new cap back from _flightFrame on the next tick.
  const drive = state && state.input && state.input.travelDrive;
  if (drive && typeof drive === 'object') input.travelDrive = drive;
  return input;
}

// Idempotent boost-resource normalizer (port of the retired legacy controller). Guarantees the
// player's `e.boost` block is well-formed every tick and after save load. Saves are validated
// defensively by saveSystem, so this only repairs in-memory drift — it never rejects a save.
/** Same cap-regen multiplier the gun capacitor uses. A dead reactor is 0.2, not a full dash tank. */
function boostCapRegenScale(state, entity) {
  const book = state && state.combat && state.combat.entities;
  if (!book || !entity || entity.id == null) return 1;
  const runtime = book[String(entity.id)];
  const value = runtime && runtime.multipliers && runtime.multipliers.capRegen;
  return Number.isFinite(value) ? Math.max(0, value) : 1;
}

function normalizeBoostResource(e) {
  let boost = e.boost;
  if (!boost || typeof boost !== 'object' || Array.isArray(boost)) {
    boost = Object.assign({}, DEFAULT_BOOST_RESOURCE);
    e.boost = boost;
    return boost;
  }
  const energyHint = Number.isFinite(boost.energy) ? Math.max(0, boost.energy) : null;
  const maxHint = Number.isFinite(boost.max) ? Math.max(0, boost.max) : null;
  const max = maxHint != null ? maxHint : (energyHint != null ? energyHint : DEFAULT_BOOST_RESOURCE.max);
  boost.max = max;
  boost.energy = Math.min(max, energyHint != null ? energyHint : max);
  boost.drainRate = finiteNonNeg(boost.drainRate, DEFAULT_BOOST_RESOURCE.drainRate);
  boost.regenRate = finiteNonNeg(boost.regenRate, DEFAULT_BOOST_RESOURCE.regenRate);
  boost.dashImpulse = finiteNonNeg(boost.dashImpulse, DEFAULT_BOOST_RESOURCE.dashImpulse);
  boost.dashCost = finiteNonNeg(boost.dashCost, DEFAULT_BOOST_RESOURCE.dashCost);
  boost.dashCd = finiteNonNeg(boost.dashCd, DEFAULT_BOOST_RESOURCE.dashCd);
  boost.dashCdT = Math.min(boost.dashCd, finiteNonNeg(boost.dashCdT, DEFAULT_BOOST_RESOURCE.dashCdT));
  boost.topSpeedPct = finiteNonNeg(boost.topSpeedPct, DEFAULT_BOOST_RESOURCE.topSpeedPct);
  boost.burnDurS = finiteNonNeg(boost.burnDurS, DEFAULT_BOOST_RESOURCE.burnDurS);
  boost.burnCdS = finiteNonNeg(boost.burnCdS, DEFAULT_BOOST_RESOURCE.burnCdS);
  boost._burnT = Math.min(boost.burnDurS, finiteNonNeg(boost._burnT, 0));
  boost._burnCdT = Math.min(boost.burnCdS > 0 ? boost.burnCdS : Infinity,
    finiteNonNeg(boost._burnCdT, 0));
  if ('_boostHoldT' in boost && !Number.isFinite(boost._boostHoldT)) boost._boostHoldT = 0;
  if ('_dashCandidate' in boost && typeof boost._dashCandidate !== 'boolean') boost._dashCandidate = false;
  if ('_boostArmed' in boost && typeof boost._boostArmed !== 'boolean') boost._boostArmed = true;
  return boost;
}

function finiteNonNeg(value, fallback) {
  return Number.isFinite(value) ? Math.max(0, value) : fallback;
}

/** Boost's ceiling over cruise: the hull's own, then the burner, the lantern and the pilot's run-up, in that order. */
function boostTopMult(profile, entity, state, dt, boosting) {
  const runUp = pilotHas(state, 'juggernaut_run_up');
  if (runUp) entity._pilotRunUpS = boosting ? finite(entity._pilotRunUpS) + dt : 0;
  let top = profile.boostSpeedMult;
  const burner = finite(entity.boost.topSpeedPct);
  if (burner > 0) top = positive(top, 1) * (1 + burner);
  if (entity.flags?.lumenCharged && finite(state.simTime) < finite(entity.flags.lumenChargeUntil)) {
    top = positive(top, 1) * SOLSTICE.chargeSpeedMult;
  }
  if (runUp && entity._pilotRunUpS > 0) top = positive(top, 1) * Math.min(2, 1 + 0.2 * Math.min(5, entity._pilotRunUpS));
  return top;
}

// Only a changing boost multiplier needs a new profile.
const BOOST_PROFILES = new WeakMap();
function boostProfile(profile, top) {
  if (top === profile.boostSpeedMult) return profile;
  const last = BOOST_PROFILES.get(profile);
  if (last && last.top === top) return last.shaped;
  const shaped = { ...profile, boostSpeedMult: top };
  if (Object.isFrozen(profile)) {
    Object.freeze(shaped);
    BOOST_PROFILES.set(profile, { top, shaped });
  }
  return shaped;
}

/** Which way a boost push goes on a swing the assist is steering, and how much more the swing and the nose can take. */
function swingPush(orbit, profile) {
  const { tangent, direction, radius } = orbit;
  const tracked = (.95 * orbit.yawCeiling - direction * orbit.orbitalYawRate) * radius;
  return { x: Math.cos(tangent), z: Math.sin(tangent), direction,
    room: Math.max(0, Math.min(tracked, orbitDriveHeadroom(orbit, profile, true))) };
}

/** Which way round a tight rope the ship is going: 1 right, -1 left, 0 when it is only towing. A swing the pilot
 *  holds the turn for counts from the bite, and a fitted Swing Drive makes every press on a rope its own. */
function ropeWay(e, anchor, tether, swing, turn) {
  if (!tether?.active || !anchor?.pos || !anchor.vel) return 0;
  const driven = e.data?.derived?.swingDrive === true;
  if (!swing && !driven && tether.phase === 'slack') return 0;
  const x = e.pos.x - anchor.pos.x, z = e.pos.z - anchor.pos.z;
  const round = (x * (e.vel.z - anchor.vel.z) - z * (e.vel.x - anchor.vel.x)) / (Math.hypot(x, z) || 1);
  const way = Math.sign(round), side = Math.abs(turn) > 0.2 ? Math.sign(turn) : 0;
  if (swing || (Math.abs(round) > 20 && side === way)) return way;
  return driven ? side || way || 1 : 0;
}

const _pushed = { earned: 0, x: 0, z: 0, kicked: false };
const _kickLimits = { allowance: 0, cruise: 0, reverse: 0, earned: 0 };
/**
 * Boost's kick, its other pushes and the speed they lend (kick.js, shapedPush.js, lentSpeed.js). Runs before the
 * drive, so the governor builds on this step's answer. Returns `earned`, the speed the pilot has without the
 * loan, the velocity the push leaves (x, z), and whether a kick landed this step. The saucer owes nothing.
 */
function stepBoostLoan(entity, input, profile, top, boosting, mass, dt) {
  const vx = _pushed.x = finite(entity.vel.x), vz = _pushed.z = finite(entity.vel.z);
  _pushed.earned = 0;
  _pushed.kicked = false;
  const card = hullFeelOf(hullIdFromEntity(entity));
  if (!card) return _pushed;
  if (input.brake) clearPush(entity, 'boost');
  const push = stepPush(entity, 'boost');
  const cruise = positive(profile.combatSpeed, positive(profile.maxSpeed, 0));
  const allowance = cruise * Math.max(0, positive(top, 1) - 1);
  const swinging = swingOf(entity).swinging;
  const reverse = positive(profile.reverseMaxSpeed, cruise * 0.35), { own, floor } = kickLoan(entity, cruise, reverse);
  const { earned, fade } = stepLentSpeed(entity, {
    cruise: floor, allowance, own, fadeS: card.boostFadeS, boosting: boosting || !!push || kickHolds(entity),
    wasBoosting: entity.flags?.boosting === true, swinging, dt,
  });
  _pushed.earned = earned;
  let speed = Math.hypot(vx, vz);
  if (fade > 0) {
    const j = -fade * mass / speed;
    queuePhysicsImpulse(entity, { x: vx * j, y: 0, z: vz * j });
    _pushed.x += vx * j / mass;
    _pushed.z += vz * j / mass;
  }
  _kickLimits.allowance = allowance;
  _kickLimits.cruise = cruise;
  _kickLimits.reverse = reverse;
  _kickLimits.earned = earned;
  const kicked = stepKick(entity, dt, _kickLimits);
  if (kicked) {
    queuePhysicsImpulse(entity, { x: kicked.x * mass, y: 0, z: kicked.z * mass });
    _pushed.x += kicked.x;
    _pushed.z += kicked.z;
    _pushed.kicked = true;
  }
  if (!push) return _pushed;
  if (kicked) speed = Math.hypot(_pushed.x, _pushed.z);
  // The push stops at the boost ceiling, whichever way it points. In a swing swingPush and the Rope limit it instead.
  const along = push.x * (kicked ? _pushed.x : vx) + push.z * (kicked ? _pushed.z : vz);
  const ceiling = Math.max(speed, Math.max(cruise, earned) + allowance);
  const room = Math.sqrt(along * along + ceiling * ceiling - speed * speed) - along;
  const dv = swinging ? push.dv : Math.min(push.dv, room);
  if (!(dv > 0)) return _pushed;
  queuePhysicsImpulse(entity, { x: push.x * dv * mass, y: 0, z: push.z * dv * mass });
  _pushed.x += push.x * dv;
  _pushed.z += push.z * dv;
  lendSpeed(entity, Math.hypot(_pushed.x, _pushed.z) - speed);
  return _pushed;
}

/** A held throttle builds up over the hull's first steps. Letting go or braking starts it again.
 * A ship first seen under way with its throttle open came out of a save with the engine up. */
function stepDriveBuildUp(slot, input, card, vel) {
  if (!card) return 1;
  const first = card.driveFirstShare;
  if (!(input.throttle > 0) || input.brake) slot.driveShare = 0;
  else if (!slot.driveShare) slot.driveShare = slot.driveShare === undefined && Math.hypot(vel.x, vel.z) > 1 ? 1 : first;
  else slot.driveShare = Math.min(1, slot.driveShare + (1 - first) / card.driveSteps);
  return slot.driveShare || 1;
}

function travelBurnEngaged(state) {
  const drive = state && state.input && state.input.travelDrive;
  return !!(drive && drive.state === 'engaged');
}

/** Cost for one engaged Travel Burn tick. The fitted boost drain is the sole authored rate. */
export function travelBurnCost(boost, dt) {
  const rate = finiteNonNeg(boost && boost.drainRate, 0);
  return rate * TRAVEL_BURN_DRAIN_MULT * Math.max(0, finite(dt, 0));
}

/** Travel burn spends the boost tank after the boost step. An empty tank drops the latch. */
export function debitTravelBurn(host, entity, input, dt, state) {
  const drive = input && input.travelDrive;
  const engaged = drive && drive.state === 'engaged';
  if (!engaged) {
    host._travelSpentTold = false;
    return;
  }
  const energyBefore = finiteNonNeg(entity.boost && entity.boost.energy, 0);
  let empty = !(energyBefore > 0);
  if (!empty) {
    const spent = Math.min(energyBefore, travelBurnCost(entity.boost, dt));
    entity.boost.energy = Math.max(0, energyBefore - spent);
    empty = !(entity.boost.energy > 0);
  }
  if (!empty) return;
  // The input system consumes this one-shot request next tick and owns the actual
  // Engaged -> Cooldown transition. Suppress the local kernel input now so depletion
  // cannot buy one free burn tick while the latch catches up. A partial final payment
  // is still honored above; the exhausted tick must not contribute an engaged kernel cap.
  requestTravelBurnDepletion(state);
  input.travelDrive = travelDriveCooldownInput(input.travelDrive);
  if (host._travelSpentTold) return;
  host._travelSpentTold = true;
  // The boost hold reads this latch next tick and does not add "Boost spent" for the
  // same empty tank.
  if (host.bus && typeof host.bus.emit === 'function') {
    host.bus.emit('toast', { text: 'Travel burn spent', kind: 'warn', ttl: 1.6 });
  }
}

function requestTravelBurnDepletion(state) {
  const player = state && state.player;
  if (!player) return;
  const drive = player.travelDrive || (player.travelDrive = {});
  drive.disruptRequest = true;
  drive.disruptReason = 'energy';
}

function travelDriveCooldownInput(drive) {
  if (!drive || typeof drive !== 'object') return drive;
  return { ...drive, state: 'cooldown', breakReason: 'energy' };
}

// One result per occupant. Separate synchronous input packets keep pilot
// modifiers out of the NPC solver. Only velocity is borrowed from the live hull.
const _npcBody = { vel: null, rot: 0, angVel: 0, mass: 1, inertia: 1 };
const _craftResults = new WeakMap();
const _lineDrive = { x: 0, z: 0 };
const _stepBody = { pos: null, vel: null, rot: 0, angVel: 0, mass: 1, inertia: 1, radius: 0 };
const _envFieldDefault = { x: 1, z: 0 };
const _stepEnvDir = { x: 1, z: 0 };
const _stepEnv = { particulateDensity: 0, dragCoefficient: 0.00002, fieldDirection: _stepEnvDir, fieldStrength: 0 };
const _stepInputPlayer = {
  throttle: 0, strafe: 0, turn: 0, boost: false, boostReleased: false,
  brake: false, assistMode: 'assisted',
};
const _stepInputNpc = {
  throttle: 0, strafe: 0, turn: 0, boost: false, boostReleased: false,
  brake: false, assistMode: 'assisted', manualReverse: false, boostFrom: 0, driveShare: 1, rendezvous: undefined,
};
const _diagBody = { pos: null, vel: null, rot: 0, angVel: 0, mass: 1, inertia: 1, radius: 0 };
const _diagControl = { telemetry: null };
const _diagArgs = { body: null, profile: null, control: _diagControl };

function publishSwingCommit(commit, state) {
  if (!commit) return { active: false, direction: 0, targetId: null, remainingS: 0 };
  const remainingS = commit.until - finite(state && state.simTime, 0);
  if (!(remainingS > 0)) return { active: false, direction: 0, targetId: null, remainingS: 0 };
  return {
    active: true,
    direction: commit.direction,
    targetId: commit.targetId,
    remainingS,
  };
}

/**
 * Translation speed the current input packet drives toward: the assisted governor's
 * commandFraction × combatSpeed (× boost), mirrored from the propulsion kernel so the orbit
 * swing coordinator caps demand against the same ceiling the kernel will actually hold.
 */
function commandedTranslationSpeed(input, profile) {
  const fraction = clampNumber(
    Math.hypot(Math.max(0, finite(input && input.throttle)), finite(input && input.strafe)), 0, 1,
  );
  const governed = positive(profile && profile.combatSpeed, 0);
  if (!(fraction > 0) || !(governed > 0)) return 0;
  const boostMult = input && input.boost ? positive(profile && profile.boostSpeedMult, 1.55) : 1;
  return fraction * governed * boostMult;
}

/** World heading the stick is asking the hull to move along; the nose when it asks for nothing. */
function commandedHeading(entity, input) {
  const offset = Math.hypot(input.throttle, input.strafe) > 0.025 ? Math.atan2(input.strafe, input.throttle) : 0;
  return wrapAngle(finite(entity.rot) + offset);
}

function driveSlot(entity, state, isPlayer, runtime) {
  let resultSlot = _craftResults.get(entity);
  if (!resultSlot || resultSlot.generation !== entity.occupantGeneration || resultSlot.player !== isPlayer) {
    // A pilot change must not carry over the previous helm's presentation fields.
    resultSlot = { generation: entity.occupantGeneration, player: isPlayer, drive: {} };
    _craftResults.set(entity, resultSlot);
  }
  composeEntityDriveAuthority(entity, state, state.tick, resultSlot.drive);
  resultSlot.runtime = runtime;
  return resultSlot;
}

function helmFor(result, input, driveAuthority, cryoScale, source) {
  const helmCommand = cryoScale < 1
    ? scaleHelmCommandForCryoLock(result, cryoScale, cryoLockStickLive(input))
    : result;
  helmCommand.source = source;
  helmCommand.mode = input.assistMode;
  if (helmCommand !== result) helmCommand.maxSpeed = result.maxSpeed;
  helmCommand.authority = driveAuthority;
  return helmCommand;
}

function applyRoll(entity, body, state, roll) {
  if (roll.impulse) {
    const mass = positive(body.mass, positive(entity.mass, 1));
    queuePhysicsImpulse(entity, { x: roll.impulse.x * mass, y: 0, z: roll.impulse.z * mass });
  }
  if (roll.lockBreakDue) breakHomingLocks(state, entity, state.simTime);
}

function finishDrive(entity, input, result, boosting) {
  result.runtime.previousBoost = !!input.boost;
  (entity.flags ||= {}).boosting = boosting;
  result.telemetry.mode = input.assistMode;
  entity._flightFrame = result.telemetry;
  // The kernel has already sanitized and signed these deltas. The ship's
  // ledger counts gross consumption, while runtime heat also includes cooling.
  const data = entity.data ||= {};
  const ledger = data.propulsionResources ||= { energySpent: 0, heat: 0, fuelSpent: 0 };
  const { energy, heat, fuel } = result.resourceDelta;
  ledger.energySpent += -energy;
  ledger.heat = Math.max(0, ledger.heat + heat);
  ledger.fuelSpent += -fuel;
  if (Number.isFinite(entity.energy)) entity.energy = Math.max(0, entity.energy + energy);
  if (Number.isFinite(entity.heat)) entity.heat = Math.max(0, entity.heat + heat);
  if (Number.isFinite(entity.fuel)) entity.fuel = Math.max(0, entity.fuel + fuel);
}

function stepNpcDrive(host, entity, raw, dt, state, writeControl, pass = null) {
  const profile = resolvePropulsionProfile(entity, state);
  const runtime = propulsionRuntime(entity, profile);
  // Aim, drive and bank read the same angular columns unless a roll
  // publishes events. Keep the full (unwrapped) heading for the bank.
  const body = _npcBody;
  body.rot = entity.rot;
  const input = npcDriveInput(entity, raw, runtime, state, pass, dt, body.rot);
  const slot = driveSlot(entity, state, false, runtime);
  // A committed diver aims at the well until the field takes over.
  const run = state.run;
  const dive = entity.data?.swarmDive;
  if (dive && dive.life === (entity.occupantGeneration ?? null)
    && state.entities?.get(entity.id) === entity && state.tick < dive.until
    && (entity.data.swarmAffix === 'diver' || entity.data.swarmAffix2 === 'diver')
    && run?.kind === 'survival' && run.ruleset === 'swarm'
    && (run.phase === 'active' || run.phase === 'cleanup')
    && entity.pos && Number.isFinite(dive.cx) && Number.isFinite(dive.cz)) {
    const wellDx = dive.cx - entity.pos.x;
    const wellDz = dive.cz - entity.pos.z;
    if (Math.hypot(wellDx, wellDz) > dive.radius * SWARM_DIVE_GRIP_FRAC) {
      const diveBearing = Math.atan2(wellDz, wellDx);
      const diveErr = wrapAngle(diveBearing - body.rot);
      input.turn = clampNumber(diveErr * SWARM_DIVE_TURN_GAIN, -1, 1);
      if (input.throttle < SWARM_DIVE_THROTTLE_FLOOR) input.throttle = SWARM_DIVE_THROTTLE_FLOOR;
      input.brake = false;
    }
  }
  craftLoadInto(entity, profile, body);
  body.vel = entity.vel;
  body.angVel = entity.angVel;
  // All ships in the pass see the same sector and hazard. Include the
  // sail field in the shared packet even if the first hull is a tug.
  const environment = pass ? (pass.environment ??= flightEnvironment(state)) : flightEnvironment(state, profile);
  const result = stepCraftDrive(slot, dt, body, body, input, profile, environment, writeControl);
  body.vel = null;
  if (writeControl) {
    const command = helmFor(result, input, slot.drive, helmControlScaleFromCombat(state, entity.id), 'npc-flight-v3');
    writePhysicsControl(entity, command);
    if (command.impulse) queuePhysicsImpulse(entity, command.impulse);
  }
  // Rush rolls use the additive impulse queue even under a maneuver helm.
  const triggerDir = tryRushBreakDir(state, entity, state.playerId, pass);
  const rolling = triggerDir || entity._breakRoll?.active;
  if (rolling) {
    const roll = stepBreakRoll(entity, null, dt, state, { bus: host.bus, gesture: false, triggerDir });
    applyRoll(entity, body, state, roll);
  }
  // Rolls can break locks, and synchronous listeners can change the roster.
  if (pass && (rolling || result.events.length)) pass.source = pass.environment = pass.assist = null;
  finishDrive(entity, input, result, !!input.boost);
  // A roll can notify listeners and change the pose before banking.
  updateBank(entity, dt, profile, rolling ? entity : body, rolling ? undefined : result.telemetry.forwardSpeed);
  emitPropulsionEvents(host.bus, entity, result.events);
}

function npcInputSlew(dt) {
  return NPC_INPUT_SLEW * Math.max(0, finite(dt, SG02_INPUT_DT));
}

// Bound the saved actuator only while it is catching up. A settled axis
// returns the commanded value (including signed zero) just as the servo does.
function npcAxis(current, command, maxDelta) {
  const target = clampNumber(finite(command), -1, 1);
  if (current === target) return target;
  const start = clampNumber(finite(current), -1, 1);
  const delta = target - start;
  return Math.abs(delta) <= maxDelta ? target : start + Math.sign(delta) * maxDelta;
}

function npcDriveInput(entity, raw = NEUTRAL_INPUT, runtime, state, pass, dt, heading) {
  const o = _stepInputNpc;
  const slew = pass ? pass.slew : npcInputSlew(dt);
  o.throttle = runtime.cmdThrottle = npcAxis(runtime.cmdThrottle, raw.moveZ ?? raw.throttle, slew);
  o.strafe = runtime.cmdStrafe = npcAxis(runtime.cmdStrafe, raw.moveX ?? raw.strafe, slew);
  const turn = Number.isFinite(raw.aimAngle)
    ? wrapAngle(raw.aimAngle - finite(heading)) / 0.62 : finite(raw.turnIntent ?? raw.turn);
  o.turn = clampNumber(turn, -1, 1);
  o.boost = !!raw.boost;
  o.boostReleased = !o.boost && !!runtime.previousBoost;
  o.brake = !!(raw.brake || raw.fullStop || raw.flipBurn);
  o.assistMode = resolveAssistMode(entity, state, raw, pass);
  o.rendezvous = raw.rendezvous || undefined;
  return o;
}

function playerDriveInput(entity, raw = NEUTRAL_INPUT, runtime, state, gridHeld) {
  const o = _stepInputPlayer;
  o.throttle = gridHeld ? 0 : clampNumber(finite(raw.moveZ ?? raw.throttle), -1, 1);
  o.strafe = gridHeld ? 0 : clampNumber(finite(raw.moveX ?? raw.strafe), -1, 1);
  o.turn = gridHeld ? 0 : clampNumber(finite(raw.turnIntent ?? raw.turn), -1, 1);
  o.boost = !gridHeld && !!raw.boost;
  o.boostReleased = !o.boost && !!runtime.previousBoost;
  o.brake = !gridHeld && !!(raw.brake || raw.fullStop || raw.flipBurn);
  o.assistMode = resolveAssistMode(entity, state, raw);
  // Reset every key downstream code may have written last tick: autopilot/orbit-assist
  // substitution and the massline/travelDrive/vectoring blocks above write optional keys onto
  // the packet, so a reused scratch must drop them before they can leak into the next craft.
  o.travelDrive = undefined;
  o.velocityVectoring = undefined;
  o.unvectoredCruiseSteering = undefined;
  o.anchoredOrbit = undefined;
  // Aim-steered turns (pad twin-stick) come round as fast with thrust held as without. The
  // input owner marks an aim-steered turn; the kernel then skips the
  // nose-follows-path bound and the coast-helm bonus (mass and size alone set the turn rate).
  o.aimSteered = raw.turnIntentFromAim === true;
  o.orbitYawRate = undefined;
  o.thrustHeading = undefined;
  o.orbitDrive = null;
  o.boostFrom = 0;
  o.driveShare = 1;
  o.rendezvous = undefined;
  o.manualReverse = false;
  o.physicsEarnedMomentum = undefined;
  o.earnedMomentumDecayTauS = undefined;
  o.earnedMomentumAssistScale = undefined;
  o.coastAssistScale = undefined;
  return o;
}

/** The velocity a hull near a station should be carrying. The servo kills sideways drift too, which is
 *  what used to throw the hull wide of the corridor and then round the berth. */
function stationApproachVelocity(target, guidance, straight, dist, brakeAccel) {
  let speed;
  if (target.dockingStage === 'berth') {
    const gate = positive(target.dockSpeedGate, 12) * AUTOPILOT_BERTH_GATE_FRACTION;
    speed = Math.min(AUTOPILOT_LANE_MAX_SPEED, gate * dist / positive(target.arrivalRadius, 20));
    // Pace ~30 wu behind a hull squarely ahead in the lane; never park for good behind a still one.
    if (Number.isFinite(guidance.trafficHold)) speed = Math.min(speed, Math.max(AUTOPILOT_LANE_TRAFFIC_SPEED, guidance.trafficHold - 30));
  } else {
    // The harder the course bends round a body, the slower it is flown: full pace on a clear line.
    const clear = clampNumber((straight - Math.SQRT1_2) / (1 - Math.SQRT1_2), 0, 1);
    speed = Math.min(30 + dist * 0.6, AUTOPILOT_STATION_DODGE_SPEED
      + (AUTOPILOT_STATION_MAX_SPEED - AUTOPILOT_STATION_DODGE_SPEED) * clear);
  }
  speed = Math.min(speed, Math.sqrt(brakeAccel * (dist + 20)));
  return { x: guidance.x * speed, z: guidance.z * speed };
}

function resolveAutopilotInput(host, entity, rawInput, input, dt, state, profile) {
  const nav = state && state.nav;
  const autopilot = nav && nav.autopilot;
  if (!autopilot) return null;
  if (autopilot.active !== true) {
    clearAutopilotAvoidance(autopilot, true);
    return null;
  }
  if (releaseAutopilotIfDriveOut(host, state, entity)) return null;
  if (!playerFlightControlsActive(state, entity)) return null;
  if (hasManualFlightInput(rawInput)) {
    stopAutopilot(host, state, 'manual');
    return null;
  }

  let target = resolveAutopilotTarget(state, autopilot);
  if (!target) {
    stopAutopilot(host, state, 'lost-target');
    return null;
  }

  if (autopilot.rendezvous === true) return resolveMovingRendezvous(host, entity, input, state, profile, target, autopilot);

  // The chart's Orchard approach is on the frame side. Round the hazardous disc in
  // short outer legs instead of drawing a chord through the planet from the far side.
  const center = state?.planet?.center;
  let perimeterLeg = false;
  if (autopilot.planetaryApproach === PLANET_SITE.id && state?.planet?.active && center
      && state?.world?.currentSectorId === PLANET_SITE.sectorId) {
    const rx = entity.pos.x - center.x, rz = entity.pos.z - center.z;
    const radius = Math.hypot(rx, rz), angle = Math.atan2(rz, rx);
    const desired = Math.atan2(target.z - center.z, target.x - center.x);
    const delta = wrapAngle(desired - angle);
    const orbit = PLANET_SITE.bands.sling + PLANET_SITE.hysteresis + 380;
    if (radius < orbit * 0.92 || Math.abs(delta) > Math.PI / 6) {
      const next = radius < orbit * 0.92 ? angle : angle + Math.sign(delta) * Math.PI / 6;
      target = { ...target, x: center.x + Math.cos(next) * orbit, z: center.z + Math.sin(next) * orbit };
      perimeterLeg = true;
    }
  }

  const pos = entity.pos || { x: 0, z: 0 };
  const vel = entity.vel || { x: 0, z: 0 };
  const dx = finite(target.x) - finite(pos.x);
  const dz = finite(target.z) - finite(pos.z);
  const dist = Math.hypot(dx, dz);
  const arrivalRadius = resolveAutopilotArrivalRadius(entity, autopilot, target);
  const speed = Math.hypot(finite(vel.x), finite(vel.z));
  const underPlanetPull = !perimeterLeg && state?.planet?.active && center
    && state?.world?.currentSectorId === PLANET_SITE.sectorId
    && Math.hypot(target.x - center.x, target.z - center.z) < PLANET_SITE.bands.influence;
  if (!perimeterLeg && dist < 72 && speed < 48) {
    const rendezvous = passageFinalApproach(state, entity, target, speed);
    if (rendezvous) {
      const aligned = { ...input, throttle: 0, strafe: 0, turn: 0, boost: false, brake: false, rendezvous };
      autopilot.status = 'braking';
      autopilot.distance = dist;
      const telemetry = { dist, arrivalRadius, braking: true, avoiding: false, target, status: 'braking' };
      syncAutopilotInput(state, aligned, telemetry);
      return { active: true, input: aligned, telemetry };
    }
  }
  if (dist <= arrivalRadius && speed < 11 && underPlanetPull) {
    if (!autopilot.arrivalHolding) {
      autopilot.arrivalHolding = true;
      autopilot.status = 'arrived';
      host?.bus?.emit('nav:autopilot', autopilot);
      host?.bus?.emit('toast', { text: 'Autopilot arrived', kind: 'info', ttl: 2 });
    }
    const counter = counterVelocityInput(entity);
    const held = { ...input, ...counter, turn: 0, boost: false, brake: true };
    syncAutopilotInput(state, held, { dist, arrivalRadius, braking: true, avoiding: false, target, status: 'arrived' });
    return { active: true, input: held, telemetry: { dist, arrivalRadius, status: 'arrived', target } };
  }
  if (!perimeterLeg && dist <= arrivalRadius && speed < 11) {
    // A manifest berth is not a fly-past: the gate is a 20 wu disc with a 12 wu/s entry gate, and
    // handing the hull back while it still carries way means it coasts straight through the disc
    // before the pilot's E lands. The flight computer therefore KEEPS the conn at the berth and
    // counter-burns to a parked hover — the prompt is up and the hull is still. The hold ends on
    // E (dock:docked), a steering input, or the brake; it never silently releases the ship into the
    // capture tug's hands. FRAME-QA-4: the old release at the gate edge left the tug at 79 m with
    // the ring wall against its flank and no prompt.
    if (target && target.dockingStage === 'berth') {
      const settled = speed <= AUTOPILOT_BERTH_SETTLE_SPEED;
      const status = settled ? 'arrived' : 'braking';
      if (status !== autopilot.status) {
        autopilot.status = status;
        host?.bus?.emit('nav:autopilot', autopilot);
      }
      if (settled && !autopilot.berthHolding) {
        autopilot.berthHolding = true;
        host?.bus?.emit('toast', { text: 'Autopilot arrived', kind: 'good', ttl: 2 });
      }
      const counter = counterVelocityInput(entity);
      const held = { ...input, ...counter, turn: 0, boost: false, brake: true };
      syncAutopilotInput(state, held, { dist, arrivalRadius, braking: true, avoiding: false, target, status });
      return { active: true, input: held, telemetry: { dist, arrivalRadius, status, target } };
    }
    stopAutopilot(host, state, 'arrived');
    const arrivedInput = { ...input, throttle: 0, strafe: 0, turn: 0, boost: false, brake: false };
    syncAutopilotInput(state, arrivedInput, { dist, arrivalRadius, braking: false, avoiding: false, target, status: 'arrived' });
    return { active: true, input: arrivedInput, telemetry: { dist, arrivalRadius, status: 'arrived', target } };
  }

  if (!Number.isFinite(autopilot.initialDistance) || autopilot.initialDistance < dist) {
    autopilot.initialDistance = Math.max(dist, arrivalRadius);
  }

  syncAutopilotAvoidanceContext(autopilot, target);
  const guidance = computeAutopilotGuidance(state, entity, target, dist, arrivalRadius, autopilot, profile);
  const desiredAngle = Math.atan2(guidance.z, guidance.x);
  const turnError = wrapAngle(desiredAngle - finite(entity.rot));
  const turn = clampNumber(turnError / AUTOPILOT_TURN_SOFT_ANGLE, -1, 1);
  const targetX = dist > 0.0001 ? dx / dist : Math.cos(finite(entity.rot));
  const targetZ = dist > 0.0001 ? dz / dist : Math.sin(finite(entity.rot));
  const closingSpeed = finite(vel.x) * targetX + finite(vel.z) * targetZ;
  const lateralSpeed = Math.abs(finite(vel.x) * -targetZ + finite(vel.z) * targetX);
  // Reaction drives publish directional thrusters; gravimetric drives publish a coupled
  // velocity-servo envelope instead. Planning a gravimetric arrival from the reaction-only
  // fields falls through to 1 WU/s² even though the kernel can brake at maxBrakeAccel, making
  // the flight computer crawl through most of an otherwise clear route. Mirror the family
  // authority the propulsion kernel will actually apply when `brake` is asserted.
  const gravimetricBrakeAccel = profile.family === DRIVE_FAMILIES.GRAVIMETRIC
    ? positive(profile.maxBrakeAccel, positive(profile.maxAccel, 80))
    : 0;
  const brakeAccel = Math.max(
    gravimetricBrakeAccel,
    positive(profile.reverseAccel, 0),
    positive(profile.mainAccel, 0) * 0.72,
    1,
  );
  let desiredSpeed = Math.sqrt(Math.max(0, 2 * brakeAccel * Math.max(0, dist - arrivalRadius)));
  // Plan the stop against TOTAL speed, not only the radial component. Earned momentum on a
  // tangential, outbound, or avoidance-aligned vector needs the same room to shed as inbound
  // speed — a closing-only estimate reads ~0 on those vectors, so a hull expelled or slung at
  // burn speed could orbit the destination at full momentum without ever tripping the brake
  // (the release-soak 3857 WU/s dock miss).
  const stoppingDistance = (speed * speed) / (2 * brakeAccel);
  const stationRun = !!(target.dockingProxyId && (target.dockingStage === 'berth' || guidance.avoiding || dist < AUTOPILOT_STATION_RANGE));
  const halfway = Number.isFinite(autopilot.initialDistance) && dist <= autopilot.initialDistance * 0.52;
  // The speed gate is on TOTAL speed: a hull with nothing to shed (parked or settle-slow inside
  // the arrival margin) must release the brake and creep to the arrival radius, while any fast
  // vector — inbound, tangential, outbound, or avoidance-aligned — counts down the same room.
  const approachMargin = arrivalRadius + 45 + lateralSpeed * 1.4;
  // Settle latch: once a braked approach has shed to creep speed inside the margin, damped
  // throttle alone carries the hull to the arrival radius. Without it the speed>4 edge pulses
  // brake on/off at ~20 Hz — counter-thrust slams under the floor in a tick, forward thrust
  // rebuilds past it in two — flickering status and inputs for the last ~60 WU. The re-engage
  // floor must track the plan, not exceed it: desiredSpeed*1.4 can rise above the hull's own
  // speed (91 desired at 143 WU out -> a 127 floor), which would license an unbraked cruise
  // inside the margin forever — the soak's 82 WU/s orbit. The floor stays bounded by the
  // plan and by 30, so a genuinely fast vector always re-opens the stop.
  // Arm on the brake's own release edge (speed at/under the unlatched floor of 4): the tick
  // after a brake burst dips under 4 still carries status 'braking' from last tick, so the
  // latch catches every settle — a ≤2.5 threshold sat below the release edge and could only
  // arm when an outside force (capture assist, contact) drove speed deeper, which left most
  // approaches unlatched and flapping at the floor-4 release edge forever.
  if (autopilot.status === 'braking' && speed <= 4 && dist <= approachMargin) {
    autopilot.brakeSettled = true;
  }
  if (autopilot.brakeSettled && dist > approachMargin * 1.6) autopilot.brakeSettled = false;
  const brakeFloor = autopilot.brakeSettled ? Math.min(30, Math.max(6, desiredSpeed)) : 4;
  // While latched the engage edge carries a 3 wu/s deadband: desiredSpeed itself jitters at
  // stage boundaries (the resolved aim can hop between corridor points), so a hull parked at
  // plan speed would otherwise flick the brake flag on a 0.2 wu/s overshoot. The governed
  // settle creep (~0.8 * floor) always parks inside the (floor-3, floor+3) band.
  const engageEdge = autopilot.brakeSettled ? brakeFloor + 3 : brakeFloor;
  const terminalBrake = speed > engageEdge && (
    dist <= stoppingDistance + approachMargin ||
    (halfway && closingSpeed > desiredSpeed * 0.92)
  );
  // Obstacle avoidance can ask a fast Newtonian hull to make a large heading change. Once the
  // craft has committed momentum across or away from the new guidance vector, adding forward
  // thrust produces a kilometer-wide orbit instead of capturing the course. Brake through the
  // ordinary propulsion/physics authority until velocity is aligned again. This is deliberately
  // inside active autopilot only. Entity-target resolution remains upstream, and obstacle guidance
  // still owns the desired heading; capture braking only replaces forward thrust while momentum
  // is misaligned with that resolved guidance.
  const guidanceClosingSpeed = finite(vel.x) * guidance.x + finite(vel.z) * guidance.z;
  const captureSpeed = Math.max(42, positive(profile.precisionSpeed, 72) * AUTOPILOT_CAPTURE_SPEED_FRACTION);
  const guidanceMisaligned = guidanceClosingSpeed < speed * AUTOPILOT_CAPTURE_ALIGNMENT;
  const headingCapture = speed > captureSpeed && guidanceMisaligned;
  let shouldBrake = !stationRun && (terminalBrake || headingCapture);
  // Settled hysteresis: once any clause opens the brake on a latched hull, hold it until
  // speed falls under floor-3, then release into the governed-under-floor creep band.
  if (!shouldBrake && !stationRun && autopilot.brakeSettled && autopilot.brakeHold === true
    && speed > brakeFloor - 3) {
    shouldBrake = true;
  }
  // Stall escape: a hull pressing a solid body at full thrust reads a healthy cruise command
  // (it is aimed at the aim, guidance is clear, the plan wants speed) and never moves. The
  // autopilot then held throttle against a wreck for the whole run — the Forge stall in
  // DEMO-BERTH-1's own fixture, and the same shape at Helios. Detect "commanded motion, none
  // produced" and hand the hull a few seconds of reverse with a fresh sidestep, so it backs off
  // the body and comes round it rather than grinding. The counters are latch-only and re-derived
  // every tick, never persisted course state.
  if (!Number.isFinite(autopilot._stallDist0) || autopilot._stallDist0 < dist) autopilot._stallDist0 = dist;
  const stalled = speed < AUTOPILOT_STALL_SPEED
    && dist > arrivalRadius * 2
    && !shouldBrake
    && dist > autopilot._stallDist0 - AUTOPILOT_STALL_PROGRESS;
  autopilot._stallTicks = stalled ? (autopilot._stallTicks | 0) + 1 : 0;
  if (!stalled) autopilot._stallDist0 = dist;
  if (autopilot._stallTicks > AUTOPILOT_STALL_TICKS && !(autopilot._backoutTicks > 0)) {
    autopilot._backoutTicks = AUTOPILOT_BACKOUT_TICKS;
    // Flip after the clear, not before: clearAutopilotAvoidance zeroes _avoidanceSide, so the
    // old order wrote the opposite side and then erased it — the "come round the other way"
    // half of the escape was dead code (review of DEMO-BERTH-1).
    const previousSide = finite(autopilot._avoidanceSide, 0) || 1;
    clearAutopilotAvoidance(autopilot, true);
    autopilot._avoidanceSide = previousSide === 1 ? -1 : 1;
  }
  if (autopilot._backoutTicks > 0) {
    autopilot._backoutTicks -= 1;
    autopilot._stallTicks = 0;
    autopilot._stallDist0 = dist;
  }
  autopilot.brakeHold = autopilot.brakeSettled === true && shouldBrake;

  let throttle = 0;
  let strafe = 0;
  let brake = false;
  let boost = false;
  let servo;
  if (autopilot._backoutTicks > 0) {
    // Back straight off the body that is holding the hull, then let the fresh sidestep and the
    // ordinary plan take over. Reverse is the one command a pressed-against-hull ship can act on.
    throttle = -1;
    strafe = 0;
    brake = false;
  } else if (stationRun) {
    servo = { velocity: stationApproachVelocity(target, guidance, guidance.x * targetX + guidance.z * targetZ, dist, brakeAccel), heading: desiredAngle };
  } else if (guidance.courseSpeed && !terminalBrake) {
    servo = { velocity: { x: guidance.x * guidance.courseSpeed, z: guidance.z * guidance.courseSpeed }, heading: desiredAngle };
  } else if (shouldBrake) {
    const counter = counterVelocityInput(entity);
    throttle = counter.throttle;
    strafe = counter.strafe;
    brake = true;
  } else {
    const rot = finite(entity.rot);
    const rightX = -Math.sin(rot);
    const rightZ = Math.cos(rot);
    const facingDot = Math.cos(turnError);
    throttle = facingDot > -0.25 ? clampNumber(0.35 + facingDot * 0.78, -1, 1) : 0;
    // Trim the sideways drift too: a turn started at speed otherwise slides wide of the course it asks for.
    const drift = finite(vel.z) * guidance.x - finite(vel.x) * guidance.z;
    strafe = clampNumber((guidance.x * rightX + guidance.z * rightZ) * 0.72 - drift / AUTOPILOT_DRIFT_TRIM_SPEED, -1, 1);
    // A settled hull creeps on a governed speed *under* its re-engage floor so the brake
    // never duty-cycles: the kernel caps assisted speed at commandFraction * combatSpeed,
    // so the command vector is scaled to ~0.8 * brakeFloor / combatSpeed. A flat damp
    // leaves creep governed above the floor (0.3 * 195 ~ 59 > 30) and the latch's own
    // edge would flicker brake on/off for the whole margin transit.
    if (autopilot.brakeSettled) {
      const combatSpeed = positive(profile.combatSpeed, 150);
      const settleFraction = Math.min(0.3, (brakeFloor * 0.8) / combatSpeed);
      const commanded = Math.hypot(Math.max(0, throttle), strafe);
      if (commanded > settleFraction) {
        const k = settleFraction / commanded;
        throttle = clampNumber(throttle * k, -1, 1);
        strafe = clampNumber(strafe * k, -1, 1);
      }
    }
    const cruiseClear = !guidance.avoiding && Math.abs(turnError) < 0.34;
    // A hull whose catalog profile carries no authored maxSpeed (the reaction family) read this
    // gate as speed < 120*1.85 — a hair under its own governed cruise equilibrium — so the boost
    // latch could never engage and an exiled hull limped home at ~223 WU/s. Gate on the speed
    // the profile can actually hold under boost, still bounded by the approach plan so the burn
    // cannot outrun the remaining stopping distance. The fallbacks mirror the kernel's governed
    // caps: reaction boost is combatSpeed*(boostSpeedMult||1.55); a profile that resolves down
    // to bare maxSpeed boosts to the gravimetric boostMaxSpeed||maxSpeed envelope, not a
    // multiplied ceiling the kernel never honors.
    const boostSpeedCeiling = positive(profile.boostMaxSpeed, 0)
      || positive(profile.combatSpeed, 0) * positive(profile.boostSpeedMult, 1.55)
      || positive(profile.maxSpeed, 150);
    // A spent tank only re-arms once Shift is up, so the computer lets go and waits for it.
    boost = cruiseClear && entity.boost?._boostArmed !== false &&
      dist > Math.max(arrivalRadius * 5, stoppingDistance * 1.25 + 220) &&
      speed < Math.min(desiredSpeed, boostSpeedCeiling);
  }

  const nextInput = {
    ...input,
    throttle,
    strafe,
    turn,
    boost,
    brake,
    rendezvous: servo,
  };
  const status = brake ? 'braking' : guidance.avoiding ? 'avoiding' : boost ? 'boosting' : 'cruising';
  autopilot.status = status;
  autopilot.distance = dist;
  const telemetry = {
    dist,
    arrivalRadius,
    braking: brake,
    captureBraking: headingCapture,
    avoiding: guidance.avoiding,
    settled: autopilot.brakeSettled === true,
    target,
    status,
    turnError,
  };
  syncAutopilotInput(state, nextInput, telemetry);
  return { active: true, input: nextInput, telemetry };
}

function resolveMovingRendezvous(host, entity, input, state, profile, target, autopilot) {
  const vessel = target.entity;
  if (!vessel || vessel.type !== 'ship' || vessel.alive === false || !(vessel.hull > 0)) {
    stopAutopilot(host, state, 'lost-target');
    return null;
  }
  const tx = finite(vessel.vel?.x), tz = finite(vessel.vel?.z);
  const targetSpeed = Math.hypot(tx, tz);
  const ceiling = positive(profile.combatSpeed, positive(profile.maxSpeed, 150));
  if (targetSpeed > ceiling * .9) {
    stopAutopilot(host, state, 'target-too-fast');
    return null;
  }
  const dx = finite(entity.pos.x) - target.x, dz = finite(entity.pos.z) - target.z;
  const distance = Math.hypot(dx, dz);
  if (!autopilot.rendezvousOffset) {
    const length = distance || 1;
    autopilot.rendezvousOffset = { x: distance > 1 ? dx / length : -Math.cos(vessel.rot), z: distance > 1 ? dz / length : -Math.sin(vessel.rot) };
  }
  const direction = targetSpeed > 2 ? { x: -tx / targetSpeed, z: -tz / targetSpeed } : autopilot.rendezvousOffset;
  const standoff = Math.max(80, Math.min(100, (entity.radius || 14) + (vessel.radius || 14) + 12));
  const aim = { ...target, x: target.x + direction.x * standoff, z: target.z + direction.z * standoff, radius: 0 };
  syncAutopilotAvoidanceContext(autopilot, aim);
  const errorDistance = Math.hypot(aim.x - entity.pos.x, aim.z - entity.pos.z);
  const guidance = errorDistance > .5
    ? computeAutopilotGuidance(state, entity, aim, errorDistance, 8, autopilot)
    : { x: 0, z: 0, avoiding: false };
  const length = Math.hypot(guidance.x, guidance.z) || 1;
  const closing = Math.min(guidance.avoiding ? 45 : 110, errorDistance * .9);
  let vx = tx + guidance.x / length * closing, vz = tz + guidance.z / length * closing;
  const speed = Math.hypot(vx, vz);
  if (speed > ceiling) { vx *= ceiling / speed; vz *= ceiling / speed; }
  const relativeSpeed = Math.hypot(entity.vel.x - tx, entity.vel.z - tz);
  const status = guidance.avoiding ? 'rendezvous-avoiding' : errorDistance < 12 && relativeSpeed < 10 ? 'rendezvous-holding' : 'rendezvous-approach';
  const heading = Math.hypot(vx, vz) > 2 ? Math.atan2(vz, vx) : Math.atan2(target.z - entity.pos.z, target.x - entity.pos.x);
  const nextInput = { ...input, throttle: 0, strafe: 0, turn: 0, boost: false, brake: false,
    rendezvous: { velocity: { x: vx, z: vz }, heading } };
  autopilot.status = status;
  autopilot.distance = distance;
  autopilot.relativeSpeed = relativeSpeed;
  const telemetry = { dist: distance, arrivalRadius: standoff, status, relativeSpeed, avoiding: !!guidance.avoiding, target };
  syncAutopilotInput(state, nextInput, telemetry);
  return { active: true, input: nextInput, telemetry };
}

function hasManualFlightInput(input) {
  if (!input) return false;
  // A turn the input system derived from where the cursor (or aim stick) sits is not a hand on the
  // helm: under the nose-follows-cursor scheme it is non-zero whenever the autopilot turns the ship
  // away from a parked mouse, and counting it made every route and berth approach cancel itself
  // ("interrupted: manual") a moment after it began. Keys, strafe, thrust, boost and brake cancel.
  const turnIsHand = input.turnIntentFromAim !== true;
  return Math.abs(finite(input.moveX ?? input.strafe, 0)) > 0.08 ||
    Math.abs(finite(input.pitchIntent)) > 0.08 ||
    Math.abs(finite(input.moveZ ?? input.throttle, 0)) > 0.08 ||
    (turnIsHand && Math.abs(finite(input.turnIntent ?? input.turn, 0)) > 0.08) ||
    !!input.boost ||
    !!input.brake;
}

function syncAutopilotInput(state, input, telemetry) {
  const stateInput = state && state.input;
  if (!stateInput || !input) return;
  stateInput.moveX = finite(input.strafe, 0);
  stateInput.moveZ = finite(input.throttle, 0);
  stateInput.turnIntent = finite(input.turn, 0);
  stateInput.boost = !!input.boost;
  stateInput.brake = !!input.brake;
  stateInput.autopilot = telemetry || true;
  const actions = stateInput.actions || (stateInput.actions = {});
  actions.brake = !!input.brake;
}

function autopilotDriveOut(state, entity) {
  const book = state && state.combat && state.combat.entities;
  if (!book || !entity || entity.id == null) return false;
  const runtime = book[String(entity.id)];
  const drive = runtime && runtime.subsystems && runtime.subsystems.subsystem_drive;
  return !!(drive && drive.effectiveDisabled === true);
}

/** Stop a local autopilot when the drive is dead. An engaged route owns its own drop. */
export function releaseAutopilotIfDriveOut(host, state, entity) {
  const nav = state && state.nav;
  const autopilot = nav && nav.autopilot;
  if (!autopilot || autopilot.active !== true) return false;
  if (!autopilotDriveOut(state, entity)) return false;
  const routeOwnsIt = !!(nav.executor && nav.executor.engaged === true);
  if (!routeOwnsIt) stopAutopilot(host, state, 'drive-out');
  return true;
}

function stopAutopilot(host, state, reason) {
  const nav = state && state.nav;
  const autopilot = nav && nav.autopilot;
  if (!autopilot) return;
  // Clear the latch even on externally-killed objects (active already false) — a stale
  // latch is latent-only today but never meaningful once autopilot is off.
  autopilot.brakeSettled = false;
  autopilot.brakeHold = false;
  autopilot.arrivalHolding = false;
  autopilot.berthHolding = false;
  autopilot._stallTicks = 0;
  autopilot._backoutTicks = 0;
  autopilot._stallDist0 = null;
  autopilot._progressDist0 = null;
  autopilot._progressTicks = 0;
  autopilot._steerRoundTicks = 0;
  autopilot._steerRoundSide = 0;
  if (autopilot.active !== true) return;
  clearAutopilotAvoidance(autopilot, true);
  autopilot.active = false;
  autopilot.status = reason || 'idle';
  // Retire the stamped bind with the burn: it is inert only while readers gate on active, and
  // a stale stamp on the object is a trap for any future in-place re-arm (review).
  autopilot.targetEntityId = null;
  autopilot.stable = null;
  if (state && state.input) {
    state.input.autopilot = false;
    if (state.input.actions) state.input.actions.brake = false;
  }
  const bus = host && host.bus;
  if (bus && typeof bus.emit === 'function') {
    bus.emit('nav:autopilot', autopilot);
    bus.emit('toast', {
      text: reason === 'arrived' ? 'Autopilot arrived'
        : reason === 'target-too-fast' ? 'Target outruns rendezvous thrust — close manually or disable its drive'
        : reason === 'drive-out' ? 'Drive out — autopilot can\'t hold'
        : 'Autopilot disengaged',
      kind: reason === 'arrived' ? 'good' : 'info',
      ttl: 2,
    });
  }
}

export function resolveAutopilotArrivalRadius(entity, autopilot, target) {
  // A resolved owner target may deliberately narrow a generic map radius. This is used only for
  // manifest-backed station berths; ordinary entities retain the existing payload radius exactly.
  const requested = Number.isFinite(target && target.arrivalRadius)
    ? target.arrivalRadius
    : finite(autopilot && autopilot.arrivalRadius, 0);
  if (target && target.dockingProxyId && requested > 0) {
    // A berth's arrival radius IS its public dock gate; parking the hull exactly on that radius
    // leaves it 20.2 wu from a 20 wu prompt, so the computer let go with the prompt down and the
    // pilot had to nudge in by hand (DEMO-BERTH-1). Come inside the gate before declaring the
    // berth reached — the prompt is up first, then the hand-back.
    return requested * (target.dockingStage === 'berth' ? AUTOPILOT_BERTH_ARRIVAL_FRACTION : 1);
  }
  return Math.max(
    AUTOPILOT_ARRIVAL_RADIUS,
    requested,
    positive(entity && entity.radius, 0) + positive(target && target.radius, 0) + 18,
  );
}

function autopilotObstacleStrength(projection, lateral, maxProjection, contactReach, clearance) {
  const courseProjection = clampNumber(projection, 0, maxProjection);
  const endGap = projection - courseProjection;
  // A center outside the course contributes only when its physical reach overlaps an end.
  // The additional steering clearance applies within the course, where there is room to pass.
  const absLateral = Math.abs(lateral);
  if (absLateral >= clearance || (endGap !== 0 && endGap * endGap + lateral * lateral >= contactReach * contactReach)) return 0;
  // Contact risk, not mere presence: the term is 1 on the course line and falls to 0 at the
  // clearance edge, then squared so a body 60-100 wu off the line bends the course a little
  // instead of as hard as a body dead ahead. The old linear ramp plus a 1.65 gain let one hull
  // parked 3-7 wu off the line add ~0.7 to the steer vector, which is more than the aim itself:
  // from the after-throw seat the berth run curved 80 degrees off the mouth aim for a whole lap
  // of the station, and a 1480 wu start was flung to 2.5 km before it ever turned back
  // (DEMO-BERTH-1). A real obstacle still saturates the term at full strength.
  const room = 1 - absLateral / Math.max(1, clearance);
  const depth = 1 - courseProjection / Math.max(1, maxProjection);
  return room * room * (0.7 + depth * 0.8);
}

export function computeAutopilotGuidance(state, player, target, distance, arrivalRadius, autopilot, profile) {
  const px = finite(player.pos && player.pos.x);
  const pz = finite(player.pos && player.pos.z);
  const baseX = distance > 0.0001 ? (target.x - px) / distance : Math.cos(finite(player.rot));
  const baseZ = distance > 0.0001 ? (target.z - pz) / distance : Math.sin(finite(player.rot));
  const perpX = -baseZ;
  const perpZ = baseX;
  const vx = finite(player.vel?.x), vz = finite(player.vel?.z);
  const speed = Math.hypot(vx, vz);
  const lookAhead = Math.max(AUTOPILOT_MIN_LOOKAHEAD, Math.min(AUTOPILOT_MAX_LOOKAHEAD, speed * 3.2 + distance * 0.24));
  let steerX = baseX;
  let steerZ = baseZ;
  let avoiding = false;
  let nearestBlockerLateral = null;
  let nearestBlockerProjection = Infinity;
  // Progress-stall watch (AUTOPILOT_PROGRESS_STALL_TICKS): anchor on the closest distance seen
  // since progress last resumed. Closing past the anchor by AUTOPILOT_STALL_PROGRESS re-anchors
  // and clears any steer-round bend; while a bend is held the anchor stays put even if distance
  // grows (the turn round a body starts wide), so only resumed closing ends the bend early.
  let steerRoundSide = 0;
  if (autopilot) {
    if (!Number.isFinite(autopilot._progressDist0)) autopilot._progressDist0 = distance;
    if (distance <= autopilot._progressDist0 - AUTOPILOT_STALL_PROGRESS) {
      autopilot._progressDist0 = distance;
      autopilot._progressTicks = 0;
      autopilot._steerRoundTicks = 0;
      autopilot._steerRoundSide = 0;
    } else if (!(autopilot._steerRoundTicks > 0)
      && distance > autopilot._progressDist0 + AUTOPILOT_STALL_PROGRESS) {
      autopilot._progressDist0 = distance;
      autopilot._progressTicks = 0;
    } else {
      autopilot._progressTicks = (autopilot._progressTicks | 0) + 1;
    }
    steerRoundSide = autopilot._steerRoundSide === -1 || autopilot._steerRoundSide === 1
      ? autopilot._steerRoundSide : 0;
  }
  // A committed terminal berth stage holds the authored lane: the manifest corridor is the
  // collision-free path, and lateral dodging inside it is what steers the hull across a spar or
  // ring primitive and gets it expelled from the dock envelope. The stage only arms when the hull
  // is in the corridor/capture lane or aligned on the berth line, so the lock cannot arm on bare
  // proximity; a hull near the mouth but off-axis still gets traffic avoidance until then. The old
  // `corridorInLane` gate released the lock as the hull crossed the berth — exactly where the park
  // now happens — which is how a terminal run could lap the station instead of stopping.
  const berthLaneLocked = !!(target && target.dockingProxyId && target.dockingStage === 'berth');
  const maxProjection = berthLaneLocked ? Math.min(lookAhead, Math.max(70, speed * 2.2))
    : Math.max(0, Math.min(distance - arrivalRadius, lookAhead));
  let trafficHold = null;
  if (maxProjection > 0) {
    // The target station still blocks a course to its corridor mouth.
    const ignore = target.dockingProxyId && target.dockingStage === 'corridor-mouth' ? null : target.entity;
    const hullRadius = positive(player.radius, 0);
    const half = maxProjection * 0.5;
    // Local discoveries can replace the displayed waypoint mid-burn. Only
    // the executor's armed leg and the actual helm target identify this trip.
    const executor = state?.nav?.executor;
    const leg = executor?.engaged === true && executor.armedLegIndex === executor.legIndex
      ? executor.legs?.[executor.legIndex] : null;
    // Preserve the existing final settle and progress-stall escape.
    const transfer = profile && autopilot && !target.entity && maxProjection > 60 && !autopilot.brakeSettled
      && autopilot._progressTicks < AUTOPILOT_PROGRESS_STALL_TICKS && !(autopilot._steerRoundTicks > 0)
      && leg?.target && leg.target.x === target.x && leg.target.z === target.z;
    const obstacles = courseObstacles(state, player, px, pz, baseX, baseZ,
      half, half + (hullRadius + 58 + 70), ignore, transfer);
    if (transfer) {
      return transferClearance(state, player, obstacles, baseX, baseZ, half, profile, autopilot);
    }
    const clearanceSlack = 58 + Math.min(70, speed * 0.22);
    let weightedLateral = 0, totalStrength = 0;
    let positiveDeflect = 0, negativeDeflect = 0;
    for (const obstacle of obstacles) {
      const ox = finite(obstacle.pos && obstacle.pos.x) - px;
      const oz = finite(obstacle.pos && obstacle.pos.z) - pz;
      const projection = ox * baseX + oz * baseZ;
      const lateral = ox * perpX + oz * perpZ;
      const contactReach = hullRadius + positive(obstacle.radius, 0);
      if (berthLaneLocked) {
        // Pace the nearest blocker instead of steering out of the berth lane.
        if (projection > 0 && projection <= maxProjection && Math.abs(lateral) <= contactReach + 20
            && projection < nearestBlockerProjection) {
          trafficHold = nearestBlockerProjection = projection;
          nearestBlockerLateral = lateral;
        }
        continue;
      }
      const strength = autopilotObstacleStrength(projection, lateral, maxProjection, contactReach, contactReach + clearanceSlack);
      weightedLateral += lateral * strength;
      totalStrength += strength;

      // The weighted centre selects the passing side only after the scan. Keep
      // the largest required sine on either side while the projection is live.
      // A tip reaching in from astern or a hull dead ahead constrains both.
      const passReach = contactReach + AUTOPILOT_PASS_MARGIN;
      const ahead = projection > 0;
      const gap = ahead ? Math.abs(lateral) : Math.hypot(projection, lateral);
      const needed = passReach - gap;
      if (!(needed > 0)) continue;
      const distanceToBody = ahead ? Math.hypot(projection, lateral) : gap;
      const sine = needed / Math.max(distanceToBody, passReach, 1);
      if ((!ahead || lateral <= AUTOPILOT_PASS_MARGIN) && sine > positiveDeflect) positiveDeflect = sine;
      if ((!ahead || -lateral <= AUTOPILOT_PASS_MARGIN) && sine > negativeDeflect) negativeDeflect = sine;
    }

    if (totalStrength > 0) {
      let side = finite(autopilot && autopilot._avoidanceSide, 0);
      if (side !== -1 && side !== 1) {
        const lateralCenter = weightedLateral / totalStrength;
        side = Math.abs(lateralCenter) > 0.01
          ? -Math.sign(lateralCenter)
          : deterministicAvoidanceSide(baseX, baseZ);
        if (autopilot) autopilot._avoidanceSide = side;
      }
      const sine = side > 0 ? positiveDeflect : negativeDeflect;
      const deflect = Math.min(Math.asin(clampNumber(sine, 0, 1)), AUTOPILOT_MAX_DEFLECT);
      if (deflect > 1e-4) {
        const push = Math.tan(deflect);
        steerX += perpX * side * push;
        steerZ += perpZ * side * push;
        avoiding = true;
      }
    }
  }
  if (!avoiding) clearAutopilotAvoidance(autopilot, false);
  if (autopilot) {
    // Steer round a progress stall: straight course, no closing, no progress for
    // AUTOPILOT_PROGRESS_STALL_TICKS calls. Bend the course by the same quarter-turn bound the
    // obstacle sidestep uses, to the side away from the nearest lane blocker (or the other side
    // when a previous bend round the same body made no progress). The resolve-side speed stall
    // escape stays as the backstop for a hull fully pressed to a stop.
    const closingSpeed = vx * baseX + vz * baseZ;
    if (!(autopilot._steerRoundTicks > 0) && !avoiding && distance > arrivalRadius * 2
      && (autopilot._progressTicks | 0) >= AUTOPILOT_PROGRESS_STALL_TICKS
      && closingSpeed < AUTOPILOT_PROGRESS_CLOSING_MAX) {
      let side = steerRoundSide ? -steerRoundSide : 0;
      if (!side) {
        side = nearestBlockerLateral != null && Math.abs(nearestBlockerLateral) > 1
          ? -Math.sign(nearestBlockerLateral)
          : deterministicAvoidanceSide(baseX, baseZ);
      }
      autopilot._steerRoundSide = side;
      autopilot._steerRoundTicks = AUTOPILOT_STEER_ROUND_TICKS;
      steerRoundSide = side;
    }
    if (autopilot._steerRoundTicks > 0 && steerRoundSide) {
      const turn = steerRoundSide * AUTOPILOT_STEER_ROUND_ANGLE;
      const cos = Math.cos(turn), sin = Math.sin(turn);
      const bentX = steerX * cos - steerZ * sin;
      const bentZ = steerX * sin + steerZ * cos;
      steerX = bentX;
      steerZ = bentZ;
      avoiding = true;
      autopilot._steerRoundTicks -= 1;
      if (autopilot._steerRoundTicks <= 0) {
        autopilot._steerRoundTicks = 0;
        autopilot._progressDist0 = distance;
        autopilot._progressTicks = 0;
      }
    }
  }
  const len = Math.hypot(steerX, steerZ) || 1;
  return { x: steerX / len, z: steerZ / len, avoiding, trafficHold };
}

function syncAutopilotAvoidanceContext(autopilot, target) {
  if (!autopilot || !target) return;
  // Pass commitment lives only on the active nav object. Its JSON-safe private primitives are
  // deliberately omitted by saveSystem's nav sanitizer, so a load always makes a fresh choice.
  const entityId = target.entity && target.entity.id != null ? String(target.entity.id) : '';
  const pointX = entityId ? null : finite(target.x);
  const pointZ = entityId ? null : finite(target.z);
  const changed = autopilot._avoidanceTargetEntityId !== entityId ||
    (!entityId && (autopilot._avoidanceTargetX !== pointX || autopilot._avoidanceTargetZ !== pointZ));
  if (changed) {
    clearAutopilotAvoidance(autopilot, false);
    autopilot._progressDist0 = null;
    autopilot._progressTicks = 0;
    autopilot._steerRoundTicks = 0;
    autopilot._steerRoundSide = 0;
  }
  autopilot._avoidanceTargetEntityId = entityId;
  autopilot._avoidanceTargetX = pointX;
  autopilot._avoidanceTargetZ = pointZ;
}

function clearAutopilotAvoidance(autopilot, resetContext) {
  if (!autopilot) return;
  autopilot._avoidanceSide = 0;
  if (!resetContext) return;
  autopilot._avoidanceTargetEntityId = '';
  autopilot._avoidanceTargetX = null;
  autopilot._avoidanceTargetZ = null;
}

function deterministicAvoidanceSide(baseX, baseZ) {
  return Math.abs(baseX) >= Math.abs(baseZ)
    ? (baseX >= 0 ? 1 : -1)
    : (baseZ >= 0 ? 1 : -1);
}

// Swept hull and autopilot consume their contacts synchronously. A circle
// around the course covers the segment plus its clearance. The query adds
// physical reach and always returns our scratch, so compact it in place.
const COURSE_CONTACTS = [];
const COURSE_MIDPOINT = { x: 0, z: 0 };
const COURSE_DRESSING_BOUNDS = [];

function courseObstacles(state, player, px, pz, dx, dz, half, radius, ignore, transfer = false) {
  COURSE_MIDPOINT.x = px + dx * half;
  COURSE_MIDPOINT.z = pz + dz * half;
  const list = queryNearbyPhysicalObstacles(state, COURSE_MIDPOINT, radius, COURSE_CONTACTS);
  let count = 0;
  for (const e of list) {
    if (e === player || e === ignore) continue;
    const obstacle = physicalObstacleBody(e, COURSE_DRESSING_BOUNDS, count, player);
    if (obstacle) list[count++] = obstacle;
    else if (transfer && passiveTransferHull(e)) list[count++] = e;
  }
  list.length = count;
  return list;
}

function sweptHullContacts(state, entity) {
  const vx = finite(entity.vel?.x), vz = finite(entity.vel?.z);
  const speed = Math.hypot(vx, vz);
  if (!(speed > 0.001)) {
    COURSE_CONTACTS.length = 0;
    return COURSE_CONTACTS;
  }
  const half = (SWEPT_HULL_DEFAULTS.horizonS * speed) * 0.5;
  return courseObstacles(state, entity, finite(entity.pos?.x), finite(entity.pos?.z),
    vx / speed, vz / speed, half, half + positive(entity.radius, 0) + SWEPT_HULL_DEFAULTS.grazeGapWU);
}

// Retained emit payload — `flight:sweptHull` subscribers read synchronously during emit, mirroring
// the ship:thrust contract. No field aliases a per-tick advisory object.
const _sweptHullPayload = {
  shipId: null, active: true, sliding: false, speed: 0, forwardSpeed: 0, lateralSpeed: 0,
  driftAngle: 0, contactId: null, contactGeneration: null, contactType: null, contactRadius: 0, timeToContactS: null,
  contactDistance: 0, closestGapWU: 0, closestTimeS: 0, contactPoint: null,
  canStopBeforeContact: false, stopDistanceWU: 0,
};
const _sweptHullPoint = { x: 0, z: 0 };

function sweptHullEventPayload(shipId, advisory) {
  const P = _sweptHullPayload;
  P.shipId = shipId;
  P.active = advisory.active;
  P.sliding = advisory.sliding;
  P.speed = advisory.speed;
  P.forwardSpeed = advisory.forwardSpeed;
  P.lateralSpeed = advisory.lateralSpeed;
  P.driftAngle = advisory.driftAngle;
  P.contactId = advisory.contactId;
  P.contactGeneration = advisory.contactGeneration;
  P.contactType = advisory.contactType;
  P.contactRadius = advisory.contactRadius;
  P.timeToContactS = advisory.timeToContactS;
  P.contactDistance = advisory.contactDistance;
  P.closestGapWU = advisory.closestGapWU;
  P.closestTimeS = advisory.closestTimeS;
  if (advisory.contactPoint) {
    _sweptHullPoint.x = advisory.contactPoint.x;
    _sweptHullPoint.z = advisory.contactPoint.z;
    P.contactPoint = _sweptHullPoint;
  } else {
    P.contactPoint = null;
  }
  P.canStopBeforeContact = advisory.canStopBeforeContact;
  P.stopDistanceWU = advisory.stopDistanceWU;
  return P;
}

function counterVelocityInput(entity) {
  const vx = finite(entity.vel && entity.vel.x);
  const vz = finite(entity.vel && entity.vel.z);
  const speed = Math.hypot(vx, vz);
  if (!(speed > 0.001)) return { throttle: 0, strafe: 0 };
  const nx = -vx / speed;
  const nz = -vz / speed;
  const rot = finite(entity.rot);
  const cf = Math.cos(rot);
  const sf = Math.sin(rot);
  return {
    throttle: clampNumber(nx * cf + nz * sf, -1, 1),
    strafe: clampNumber(nx * -sf + nz * cf, -1, 1),
  };
}

// OPENING-1b: for the first seconds of a New Game (or until the pilot's first input) the ship
// keeps the drift it spawned with, so "already drifting toward the rock" carries instead of
// being braked to rest by the assist. Set by newGameBoot (live route only); never saved.
function openingDriftGraceLive(entity, state, raw) {
  const g = state && state.openingDriftGrace;
  if (!g || !entity || entity.id !== state.playerId) return false;
  const pressed = raw && (Math.abs(raw.moveX || 0) > 0.01 || Math.abs(raw.moveZ || 0) > 0.01
    || raw.brake || raw.boost
    || Math.abs(raw.throttle || 0) > 0.01 || Math.abs(raw.strafe || 0) > 0.01);
  if (pressed || !(Number(state.simTime) < g.untilSimTime)) { state.openingDriftGrace = null; return false; }
  return true;
}

function resolveAssistMode(entity, state, raw, pass = null) {
  if (!pass && openingDriftGraceLive(entity, state, raw)) return 'drift';
  const explicit = raw.assistMode || raw.flightMode || entity.flightAssistMode;
  if (explicit === 'assisted' || explicit === 'drift' || explicit === 'newtonian') return explicit;
  if (pass?.assist) return pass.assist;
  const mode = state.settings?.controls?.flightMode;
  const fallback = mode === 'drift' || mode === 'newtonian' ? mode : 'assisted';
  if (pass) pass.assist = fallback;
  return fallback;
}

function propulsionRuntime(entity, profile) {
  const data = entity.data ||= {};
  return data.propulsionRuntime ||= createPropulsionRuntime(profile);
}

function bodySnapshotInto(entity, profile, o) {
  o.pos = entity.pos;
  o.vel = entity.vel;
  o.rot = entity.rot;
  o.angVel = entity.angVel;
  o.radius = positive(entity.radius, positive(entity.physicsBody?.radius, 0));
  return craftLoadInto(entity, profile, o);
}

function craftLoadInto(entity, profile, o) {
  const physicsBody = entity.physicsBody;
  // A hull digging in or towing (src/combat/hullTricks.js) pushes as hard as it weighs.
  o.mass = (positive(physicsBody?.mass, 0) || positive(entity.mass, 0) || positive(profile.mass, 1)) * heftOf(entity);
  o.inertia = positive(physicsBody?.inertiaY, 0) || positive(entity.flightModel?.inertia, 0)
    || positive(entity.data?.derived?.flightModel?.inertia, 1);
  return o;
}

function flightEnvironment(state, profile) {
  const o = _stepEnv;
  const sector = state.world?.currentSector;
  const hazard = state.flightEnvironment;
  o.particulateDensity = Math.max(0, finite(hazard?.particulateDensity, sector && sector.particulateDensity || 0));
  o.dragCoefficient = Math.max(0, finite(hazard?.dragCoefficient, 0.00002));
  if (profile && profile.family !== DRIVE_FAMILIES.SAIL) return o;
  // Copy x/z rather than hand the shared hazard/sector object through — the scratch packet must
  // not let a live state object be mutated-or-retained through an alias. The kernel re-normalizes.
  const dir = hazard?.fieldDirection || (sector && sector.fieldDirection) || _envFieldDefault;
  o.fieldDirection.x = dir.x;
  o.fieldDirection.z = dir.z;
  o.fieldStrength = Math.max(0, finite(hazard?.fieldStrength, sector?.fieldStrength || 0));
  return o;
}

function emitPropulsionEvents(bus, entity, events) {
  if (!events.length || typeof bus?.emit !== 'function') return;
  for (const event of events) bus.emit(event.type, { ...event, shipId: entity.id });
}

function updateBank(entity, dt, profile, motion, forwardSpeed) {
  const wy = finite(motion.angVel);
  if (!wy) return settleBank(entity, dt);
  const bankMax = positive(profile.bankMax, DEFAULT_BANK_MAX);
  const rot = finite(motion.rot);
  // The kernel wraps yaw into (-pi, pi]. Preserve raw-angle trig outside that range.
  if (forwardSpeed === undefined || rot <= -Math.PI || rot > Math.PI) {
    forwardSpeed = finite(entity.vel?.x) * Math.cos(rot) + finite(entity.vel?.z) * Math.sin(rot);
  }
  const authority = BANK_STANDSTILL
    + (1 - BANK_STANDSTILL) * clampNumber(Math.abs(forwardSpeed) / BANK_SPEED_REF, 0, 1);
  const style = finite(entity.bankFactor, 0.6) / 0.6;   // authored bankFactor keeps its meaning
  const target = clampNumber(wy * BANK_RATE_GAIN * authority * style, -bankMax, bankMax);
  const bank = finite(entity.bank);
  const rollingIn = Math.abs(target) > Math.abs(bank);
  const next = damp(bank, target, rollingIn ? BANK_RESPONSE : BANK_RETURN, dt);
  entity.bank = Math.abs(next) < 0.0005 && Math.abs(target) < 0.0005 ? 0 : next;
}

function settleBank(entity, dt) {
  const next = damp(finite(entity.bank), 0, BANK_RETURN, dt);
  entity.bank = Math.abs(next) < 0.0005 ? 0 : next;
}
function currentManeuver(request, entity, state) {
  return request?.version === 1 && request.tick === state.tick
    && request.playerId === entity.id && request.occupantGeneration === entity.occupantGeneration;
}
function playerFlightSimActive(state, player) {
  if (!player || player.alive === false) return false;
  if (player.flags && player.flags.defeated) return false;
  return state.mode === 'flight' && !(player.flags && player.flags.docked);
}
function playerFlightControlsActive(state, player) { return playerFlightSimActive(state, player) && !(state.ui && state.ui.screenStack && state.ui.screenStack.length); }
function flightCraftCandidates(state) {
  const index = state && state.entityIndex;
  if (entityIndexMarked(index) && index.shipLike) return index.shipLike;
  return (state && state.entityList) || [];
}

/**
 * Resolve which helm owns an NPC for this phase before flight computes a drive:
 * live owner overrides (grip, crew/tender lease) win over FighterCast ownership; pack,
 * squad and counterplay helms are written once by the maneuver port after this phase;
 * traffic, jobs and legacy scripts still fly through flight intent.
 */
function npcFlightHelmOwner(entity, state, helpers) {
  const cast = helpers && helpers.aiFighterCast;
  const row = cast && cast.world === state && cast.tick === state.tick
    ? cast.rowFor(entity) : null;
  if (row) {
    if (row.owner === 'grip' || row.owner === 'dead') return 'none';
    if (row.owner === 'pack' || row.owner === 'squad' || row.owner === 'counterplay') return 'maneuver';
    return 'intent';
  }
  const jobId = entity.data && entity.data.jobId;
  const jobs = helpers && helpers.npcJobs;
  if (jobId && jobs && (jobs.crewResponseOwnsFlight?.(entity) || jobs.ceresTenderOwnsFlight?.(entity))) {
    return 'intent';
  }
  if (entity.data?.ai?.coreOwned === true) return 'maneuver';
  if (playerGripsFighter(state, entity)) return 'none';
  return 'intent';
}

/** Still NPCs must not emit a zero-force command that would wake a sleeping Rapier island. */
export function npcFlightNeedsCommand(entity) {
  return !!entity && entity.alive !== false && npcDriveRequested(entity, entity.data?.intent);
}

// A live stick, weapon or boost already requires a drive solve. Leave column
// reads to the solver in that case. Sleeping hulls wake only on live intent.
function npcDriveRequested(entity, intent) {
  if (typeof intent !== 'object') intent = null;
  if (intent && (intent.boost || intent.fire || Number(intent.moveZ) || Number(intent.moveX)
    || Number(intent.turnIntent))) return true;
  const rendezvous = intent && rendezvousCommand(intent.rendezvous);
  const sleeping = entity.physicsSleeping === true;
  if (!sleeping || rendezvous) {
    const vel = entity.vel, vx = vel?.x, vz = vel?.z;
    if (!sleeping) {
      const x = Number(vx) || 0, z = Number(vz) || 0;
      if (x * x + z * z > 1e-8) return true;
      const wy = Number(entity.angVel) || 0;
      if (wy * wy > 1e-8) return true;
    }
    if (rendezvous) {
      const dx = rendezvous.velocity.x - finite(vx);
      const dz = rendezvous.velocity.z - finite(vz);
      if (dx * dx + dz * dz > 1e-8
        || Math.abs(wrapAngle(rendezvous.heading - finite(entity.rot))) > 0.01) return true;
    }
  }
  return Number.isFinite(intent?.aimAngle)
    && Math.abs(intent.aimAngle - (Number(entity.rot) || 0)) > 0.01;
}

function normalizeFlightComputerMode(mode) {
  return mode === 'cruise' || mode === 'lane' ? mode : 'manual';
}
// The committed diver's steering shape (inf-well-dive): the grip fraction where the pull's own
// acceleration takes the approach over, the heading gain onto the dive bearing, and the
// throttle floor that makes the commit read as thrust through, not a drift.
const SWARM_DIVE_GRIP_FRAC = 0.55;
const SWARM_DIVE_TURN_GAIN = 2.2;
const SWARM_DIVE_THROTTLE_FLOOR = 0.6;
function damp(cur, target, lambda, dt) {
  const weight = dt === SG02_INPUT_DT
    ? (lambda === BANK_RESPONSE ? BANK_IN_STEP : BANK_OUT_STEP)
    : 1 - Math.exp(-lambda * dt);
  return cur + (target - cur) * weight;
}
function wrapAngle(v) {
  if (Number.isFinite(v) && v > -Math.PI && v <= Math.PI) return v;
  let x = finite(v) % (Math.PI * 2);
  if (x <= -Math.PI) x += Math.PI * 2;
  if (x > Math.PI) x -= Math.PI * 2;
  return x;
}

function emitThrustCue(bus, state, entity, input, frame) {
  if (!bus || typeof bus.emit !== 'function' || !state || !entity || entity.id !== state.playerId) return;
  const throttle = clampNumber(finite(input && input.throttle, 0), -1, 1);
  const strafe = clampNumber(finite(input && input.strafe, 0), -1, 1);
  const manual = Math.abs(throttle) > 0.025 || Math.abs(strafe) > 0.025;
  const speed = frame && Number.isFinite(frame.speed)
    ? frame.speed
    : Math.hypot(finite(entity.vel && entity.vel.x), finite(entity.vel && entity.vel.z));
  const neutralAssistBrake = frame &&
    frame.assistReason === 'neutral-counterthrust' &&
    frame.assistMode === 'assisted' &&
    !manual &&
    speed > 1.2;
  const brake = !!(input && input.brake) || throttle < -0.025 || neutralAssistBrake;
  if (!manual && !brake && !(entity.flags && entity.flags.boosting)) return;
  const P = _thrustPayload;
  P.id = entity.id;
  P.shipId = entity.id;
  P.throttle = Math.max(0, throttle);
  P.reverse = brake ? Math.max(0.25, Math.min(1, speed / Math.max(30, positive(entity.maxSpeed, 120) * 0.5))) : 0;
  P.strafe = strafe;
  P.boost = !!(entity.flags && entity.flags.boosting);
  thrustNozzles(throttle, strafe, brake, P.nozzles, _thrustNozzlePool);
  // Re-arm per emit like physics:impact's: a bus.clear() wipes payloadSnapshots where this
  // module cannot observe it, and the bus's own contract is that pool owners re-arm cheaply.
  if (bus.setPayloadSnapshot) bus.setPayloadSnapshot('ship:thrust', snapshotThrustPayload);
  bus.emit('ship:thrust', P);
}

// Retained emit payload — all ship:thrust subscribers read synchronously during emit.
const _thrustPayload = { id: null, shipId: null, throttle: 0, reverse: 0, strafe: 0, boost: false, nozzles: [] };
const _thrustNozzlePool = Array.from({ length: 4 }, () => ({ role: '', strength: 0, angle: 0 }));

// A deferred presentation tail queues past the emit — clone the record AND each pooled
// nozzle entry so the tail reads this emit's values, not the next refill's.
function snapshotThrustPayload(p) {
  const nozzles = Array.isArray(p.nozzles) ? p.nozzles.map((n) => (n ? { ...n } : n)) : p.nozzles;
  return { ...p, nozzles };
}

// ship:boostStart/ship:boostStop pooled toggle receipts — every subscriber reads shipId
// synchronously inside the emit (vfx _onBoost, telemetry verbs, cruise cancel, eventTrace
// sanitize, the worker bridge's emit-time flatten); nothing retains the record. One record
// per dispatch depth, the combat:damage precedent: a boost listener that drives a boost
// transition mid-dispatch takes the next slot rather than rewriting the outer receipt.
// Deferred presentation tails get the scalar clone below; re-armed per emit because a
// bus.clear() wipes the snapshot map where this module cannot observe it.
function snapshotBoostTogglePayload(p) { return { ...p }; }
function createBoostTogglePayload() { return { shipId: null, burnDir: null, heading: null }; }
const _boostToggleEmitPool = [createBoostTogglePayload()];
let _boostToggleEmitDepth = 0;
function acquireBoostTogglePayload() {
  if (_boostToggleEmitDepth >= _boostToggleEmitPool.length) _boostToggleEmitPool.push(createBoostTogglePayload());
  const p = _boostToggleEmitPool[_boostToggleEmitDepth];
  _boostToggleEmitDepth += 1;
  return p;
}
function emitBoostToggle(bus, event, shipId, burnDir = null, heading = null) {
  if (!bus || typeof bus.emit !== 'function') return;
  if (bus.setPayloadSnapshot) bus.setPayloadSnapshot(event, snapshotBoostTogglePayload);
  const p = acquireBoostTogglePayload();
  p.shipId = shipId;
  p.burnDir = burnDir ?? null;   // world heading of a locked burn; null for an ordinary boost
  p.heading = heading ?? null;   // world heading of the kick that came with it
  try {
    bus.emit(event, p);
  } finally {
    _boostToggleEmitDepth -= 1;
  }
}

// ship:boostPreKick carries windowS on top of shipId, so it gets its own depth pool
// rather than a ghost field on the start/stop record (physics:impact's optional-field
// rule: no stale keys on the receipt).
function createBoostPreKickPayload() { return { shipId: null, windowS: 0 }; }
const _boostPreKickEmitPool = [createBoostPreKickPayload()];
let _boostPreKickEmitDepth = 0;
function emitBoostPreKick(bus, shipId, windowS) {
  if (!bus || typeof bus.emit !== 'function') return;
  if (bus.setPayloadSnapshot) bus.setPayloadSnapshot('ship:boostPreKick', snapshotBoostTogglePayload);
  if (_boostPreKickEmitDepth >= _boostPreKickEmitPool.length) _boostPreKickEmitPool.push(createBoostPreKickPayload());
  const p = _boostPreKickEmitPool[_boostPreKickEmitDepth];
  _boostPreKickEmitDepth += 1;
  p.shipId = shipId;
  p.windowS = windowS;
  try {
    bus.emit('ship:boostPreKick', p);
  } finally {
    _boostPreKickEmitDepth -= 1;
  }
}

function thrustNozzles(throttle, strafe, brake, out, pool) {
  let n = 0;
  if (throttle > 0.025) {
    const o = pool[n++]; o.role = 'main'; o.strength = Math.min(1, throttle); o.angle = 0;
  }
  if (brake) {
    let o = pool[n++]; o.role = 'reverse-left'; o.strength = 1; o.angle = Math.PI * 0.75;
    o = pool[n++]; o.role = 'reverse-right'; o.strength = 1; o.angle = -Math.PI * 0.75;
  }
  if (strafe > 0.025) {
    const o = pool[n++]; o.role = 'strafe-right'; o.strength = Math.min(1, strafe); o.angle = -Math.PI / 2;
  } else if (strafe < -0.025) {
    const o = pool[n++]; o.role = 'strafe-left'; o.strength = Math.min(1, -strafe); o.angle = Math.PI / 2;
  }
  // The pool owns the objects; `out` is the published view — slots must be mirrored in or
  // the emit carries [undefined × n] (regressed in 5d0729001's payload-retention refactor).
  for (let i = 0; i < n; i++) out[i] = pool[i];
  out.length = n;
  return out;
}

function flightAssistStrength(frame, mode) {
  if (mode === 'newtonian') return 0;
  const local = frame && frame.assistLocal;
  if (local && Number.isFinite(local.forward) && Number.isFinite(local.lateral)) {
    return Math.hypot(local.forward, local.lateral);
  }
  return mode === 'drift' ? 0.2 : 1;
}
