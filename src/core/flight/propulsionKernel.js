// SpaceFace Flight V3 — deterministic force/torque propulsion kernel.
//
// The kernel is deliberately pure: it does not mutate entities, does not know
// Rapier, and never edits position or velocity. It converts pilot/AI intent into
// physical force, torque and optional impulse commands. The physics owner remains
// the only writer of body motion.
//
// Design invariants:
//   1. Reaction / torch / sail drives have no hidden vacuum drag or arcade terminal speed.
//      In ASSISTED mode the flight computer additionally governs the planar speed the ship's
//      own translation may produce toward commandFraction × combatSpeed (a speed COMMAND, not
//      drag). The axial forward servo and a finite result.maxSpeed — consumed by the physics
//      owner's thrust-only clamp — share that cap. Yawing must not launder governed speed into
//      ungoverned lateral speed. Physics-earned overspeed is never spent. Drift and newtonian
//      modes keep the raw ungoverned model — slingshots, massline tricks and expert flying
//      accumulate speed without interference.
//   2. Assisted flight brakes by spending real counter-thruster authority.
//   3. Turning the nose alone does not rotate velocity. Explicit draw-flight steering
//      uses finite-rate vectoring forces; all NPC flight remains inertial. The opt-in
//      velocity-vectoring assist (player packet only, assisted mode, below the cap, while the
//      main drive is commanded) rotates velocity toward the commanded direction with a finite-rate
//      lateral force that never changes speed — see VELOCITY_VECTORING_DEFAULTS.
//   4. Gravimetric drives are explicitly non-Newtonian and trade cumulative speed for control.
//   5. Pulse-plate boost is a charged discrete momentum impulse.
//   6. Every result is deterministic for the same input stream.
//   7. Coast helm: when main throttle and boost are idle, yaw rate/accel rise so pilots can
//      let off the thrusters and flip more nimbly (strategic, not free while thrusting).
//   8. Travel drive (atlas D5) is a THIRD orthogonal axis, not a fourth assist regime: it enters
//      as `input.travelDrive` and only ever SHAPES the governor's cap. The kernel stays pure —
//      the latch, its timers and its bindings live with the input owner.

import { ORBIT_LINE_YAW_LOCK, ORBIT_ON_LINE_ACCEL_MULT, orbitDriveHeadroom } from './orbitAssist.js';
import { channelAuthorityIsFull } from './driveAuthority.js';
import { DRIVE_FAMILIES, normalizeProfile } from './propulsionCatalog.js';
import { clampNumber, finite, positive } from '../math.js';

export const PROPULSION_RUNTIME_SCHEMA_VERSION = 1;
export const FLIGHT_ASSIST_MODES = Object.freeze(['assisted', 'drift', 'newtonian']);
/** Yaw authority multiplier while main thrusters are idle (let-off-and-flip primitive). */
export const COAST_HELM_YAW_MULT = 1.2;

/**
 * Travel-drive axis (atlas D5). Orthogonal to the assist regime (assisted/drift/newtonian) and to
 * the control owner (manual / local autopilot / route follower): *route-follower + assisted +
 * engaged* is autopilot cruise, *manual + engaged* is hand-flown cruise, and a disruption is a
 * forced state transition regardless of who is commanding.
 */
export const TRAVEL_DRIVE_STATES = Object.freeze(['off', 'spooling', 'engaged', 'cooldown']);

/**
 * Per-family travel-speed ceiling, expressed as a multiple of the drive's own governed combat
 * speed so it reads as ship identity rather than a global constant. TORCH is the long-haul drive
 * and gets the most headroom; REACTION is modest; GRAVIMETRIC is an envelope drive whose whole
 * bargain is a hard maxSpeed, so it gains the least; SAIL is slow but patient.
 */
export const TRAVEL_CEILING_FAMILY_MULT = Object.freeze({
  [DRIVE_FAMILIES.TORCH]: 3.5,
  [DRIVE_FAMILIES.PULSE_PLATE]: 2.75,
  [DRIVE_FAMILIES.REACTION]: 2.25,
  [DRIVE_FAMILIES.SAIL]: 2.0,
  [DRIVE_FAMILIES.GRAVIMETRIC]: 1.5,
});

/**
 * Hard ceiling on any travel ceiling, in WU/s. This is an engineering bound, not a feel knob: at
 * 1200 WU/s a 1/60 s tick displaces 20 WU, which stays well under collision-geometry scale (hull
 * radii are single-digit-to-tens of WU) and keeps frame rebasing sane — `FRAME_REBASE_THRESHOLD_WU`
 * is 8192 in src/core/coordinates.js, i.e. ~410 ticks of travel between rebases at the absolute
 * ceiling. Raising this without re-checking both of those is how you get tunnelling.
 */
export const TRAVEL_CEILING_ABSOLUTE_WU_S = 1200;

/** Seconds of ramp to cover the full ceiling span at nominal rate (before the asymptotic taper). */
const TRAVEL_RAMP_FULL_S = 9;
/**
 * Floor on the tapered ramp rate as a fraction of nominal. The taper is what makes the ceiling
 * read as asymptotic rather than as a wall (D5: "approached asymptotically ... so it never reads
 * as a wall"); the floor is what keeps it reachable in finite time instead of asymptotic forever.
 */
const TRAVEL_RAMP_TAPER_FLOOR = 0.12;
/** Exponential decay constant for the disengaged cap record, not the ship's velocity. */
const TRAVEL_DISENGAGE_DECAY_TAU_S = 5;
/**
 * D8 disrupted-beacon spend: the share of reverse authority the governor may spend against
 * travel overspeed while the lane disruption holds. Bounded well below full brake authority so
 * the slowdown reads as a field dragging on the drive, never as a slam (D8: "confiscation-free").
 */
const DISRUPTION_SPEND_AUTHORITY_FRACTION = 0.35;

/**
 * Earned-speed rule (design/VISION.md: "thrusters have a cap, physics-earned speed does not get
 * eaten by the brakes"). Above the governed cap the assisted regime's hands-off counter-thrust,
 * lateral kill and commanded-axis damper blend to ZERO across this window, so speed the pilot
 * earned by a sling, a shove, a well fling or a bounce is kept until the pilot spends it with the
 * brake. A blend rather than a cliff, so crossing the cap never snaps the feel. Below the cap the
 * nimble regime (crisp hands-off settle) is untouched.
 */
export const OVERCAP_ASSIST_BLEND_WU_S = 15;

/**
 * Velocity-vectoring assist (design/FEEL_CONTRACT.md §C "Velocity-vectoring assist";
 * docs/TUNING_JOBS.md job 1). While the pilot commands the main drive, the assisted flight
 * computer applies a lateral (perpendicular-to-velocity) force that ROTATES the velocity vector
 * toward the commanded direction — the nose, offset by any strafe — so the path bends the moment
 * the pilot twitches instead of the ship sliding on its old line. The path turn rate is authored
 * as fractions of the hull's own max yaw (SF-2b #3, see the keys below) and follows speed from
 * rest through the combat cap to the boost cap. The force is a pure rotation: speed is preserved
 * to floating-point precision, which is what lets "turn NOW when I twitch" and "keep earned
 * speed" coexist.
 *
 * Unlike the counter-thrust, lateral kill and commanded-axis damper, this assist CANNOT spend
 * earned speed — a rotation has no along-track component — so it does not release across
 * OVERCAP_ASSIST_BLEND_WU_S the way the speed-spending assists do. Releasing it above the cap
 * was the boost hard-switch: a dash/boost crossing its own raised ceiling dropped path steering
 * and the lead bound in the same tick, the nose ran free to maxYaw, and once the nose spun past
 * the velocity vector the governor's backward-motion branch spent the whole impulse as a
 * retro-burn. Hands-off earned coasts never reach this code — the throttle gate is upstream.
 *
 * Opt-in per input packet (`input.velocityVectoring`: `true` for the band defaults, or an object
 * overriding these keys). The player's flight computer sets it (src/systems/flightV3.js); NPC
 * intents and the frozen kernel fixture never do, so with the flag absent every result is
 * byte-identical to the previous kernel. A nose ~180° from the velocity is a flip, not a turn:
 * the assist is full within `fadeStartRad` of the command and fades smoothly to zero at
 * `fadeEndRad`, which leaves the flip-and-burn reversal exactly as it was.
 *
 * TURN FEEL DIALS (SF-2b #3). W+turn path rate as a fraction of the hull's max yaw
 * (profile.maxYawRate after the feel envelope), so every hull scales with its own yaw identity:
 *   restYawFrac   at low speed (lerps to cruise by speed / combat cap)
 *   cruiseYawFrac at the combat cap.  Kestrel: 0.57 x 2.646 = 1.51 rad/s, radius ~130 wu at 195 wu/s
 *   boostYawFrac  at the boost cap, held for as long as boost is held.
 *                 Kestrel: 0.55 x 2.646 = 1.46 rad/s, radius ~270 wu at 390 wu/s. A kick (kick.js) has to be
 *                 able to come round again, so boost turns the path about as fast as cruise.
 * Between the anchors the rate follows speed, so pressing or releasing boost mid-turn never steps
 * the arc. Above the boost cap (a sling, a travel burn) the lateral acceleration is held at its
 * boost-cap value, so the radius widens with speed instead of pulling unbounded g. A drive below
 * its nominal authority (a spooling torch, a scaled forward channel) vectors proportionally less.
 * Coast (no main drive) is untouched: the throttle gate below is upstream of all of this.
 * GRIP (gripMult): the path may bend no harder than this many times the drive's own forward push.
 * Nose agility and path agility are different things: a hull that swings its nose fast still has to
 * haul its tonnes round the corner, so it is nimble slow, runs wide and slides at cruise, and boost
 * buys grip because it buys thrust. Under boost it does not thin with speed. Hitch: 1.55 rad/s, radius ~125 wu at 195 wu/s.
 * FLOOR (legacyFloor, default true): no hull turns slower than it did before #3. The rate is never
 * below the pre-#3 schedule (1.6 -> 0.9 rad/s by speed / governed cap, bounded by the drive's forward
 * authority). Only slow-yaw hulls hit it (the torch hulls Hawser / Colossus / Leviathan, max yaw
 * 0.48-0.76, were already turning the path at ~their full max yaw); set legacyFloor false to apply
 * the fractions strictly to every hull.
 * A packet may still pass absolute `rateLowRadS` / `rateCapRadS`: that selects the pre-#3 schedule
 * (rate lerped by speed / governed cap, bounded by the drive's forward authority) for A/B variants.
 */
export const VELOCITY_VECTORING_DEFAULTS = Object.freeze({
  restYawFrac: 0.60,
  cruiseYawFrac: 0.57,
  boostYawFrac: 0.55,
  gripMult: 1.7,
  legacyFloor: true,
  rateLowRadS: null,
  rateCapRadS: null,
  fadeStartRad: Math.PI / 2,
  fadeEndRad: Math.PI,
});

/**
 * Coordinated-turn lead bound, rad (~7 deg). While the vectoring assist is live the nose may lead
 * the velocity vector by at most this much; as the lead is approached, yaw eases onto the rate the
 * drive is actually bending the path — see assistedTurnBound. Without Q/E the angle is the hull
 * against the trail (a 16 deg park left the straight nozzle jet kinked against the arc). With Q/E
 * held the bound measures the strafe-offset command against the trail instead (SF-2b #3): the
 * pilot asked for that crab, and measuring the bare hull read the requested 45 deg crab as excess
 * lead on the far side, so W+E+A had the excess-lead correction drive the nose the opposite way to
 * the A key at ~1.3 rad/s. Telemetry still reports the hull-vs-trail slip. Twitch at zero slip
 * stays full yaw, turning back toward the path is never clamped, a zero turn is left alone, and
 * the bound releases inside the flip band.
 */
export const VECTORING_SLIP_LEAD_RAD = 0.12;
// Fast hulls lead the corner further, so the stern visibly swings wide while the weight follows.
export const VECTORING_SLIP_LEAD_FAST_RAD = 0.24;

const VECTORING_EXCESS_SLIP_GAIN = 4;
const COMMAND_SLIP_BOUND = true;
// Pre-#3 absolute vectoring schedule (rad/s at rest / at the governed cap); kept as the legacyFloor.
const LEGACY_VECTORING_RATE_LOW_RAD_S = 1.6;
const LEGACY_VECTORING_RATE_CAP_RAD_S = 0.9;

const EPS = 1e-9;
const TAU = Math.PI * 2;

/**
 * @typedef {Object} PropulsionStepInput
 * @property {number} dt fixed simulation step, seconds
 * @property {Object} body {pos,vel,rot,angVel,mass,inertia}
 * @property {Object} input {throttle,strafe,turn,boost,brake,assistMode,boostReleased}
 * @property {Object} profile propulsion profile
 * @property {Object} runtime serialized propulsion runtime from the previous tick
 * @property {Object} environment optional {particulateDensity,dragCoefficient,fieldDirection,fieldStrength}
 */

// Active channel scale for the step in progress. Null means full authority,
// so every limit builder multiplies by 1 and stays byte-identical. A zero
// channel stays zero: writing 0 into mainAccel would not, because positive()
// treats 0 as "missing" and substitutes the catalog fallback.
let stepAuthority = null;
let stepResult = null;
// Maneuver-owned hulls still price thrust and publish nozzle telemetry, but
// only the helm owner may submit force, torque or a pulse to physics.
let stepManeuverOwned = false;
const SAMPLE_LAYOUT = Symbol('propulsion telemetry layout');

function channelScale(channel) {
  const authority = stepAuthority;
  if (!authority) return 1;
  return clampNumber(finite(authority[channel], 1), 0, 1);
}

function scaleTranslationLimits(limits) {
  if (!stepAuthority) return limits;
  limits.forward *= channelScale('forward');
  limits.reverse *= channelScale('reverse');
  limits.strafe *= channelScale('strafe');
  return limits;
}

export function stepPropulsion(args = {}) {
  const input = normalizeInput(args.input, _packetInput, _packetInputSubs);
  return runDrive(args.dt, normalizeBody(args.body, _packetBody), input, args.profile || {},
    args.runtime, args.environment || EMPTY_SETTINGS, args.authority, args.out || {}, args.maneuverOwned === true);
}

// Live craft own a retained result and runtime. The motion source is the live
// NPC or the pilot's captured pose. Load includes tow and hull mass modifiers.
export function stepCraftDrive(slot, dt, motion, load, input, profile, environment, writeControl) {
  // NPC axes and the boost edge are already normalized by flight. A valid
  // rendezvous reads only its velocity, heading and bounded helm controls.
  if (slot.player || (input.rendezvous && (slot.player !== false || !rendezvousCommand(input.rendezvous)))) {
    input = normalizeInput(input, _packetInput, _packetInputSubs);
  }
  const body = normalizeBody(motion, _packetBody, motion.rot, load);
  return runDrive(dt, body, input, profile, slot.runtime, environment, slot.drive, slot, !writeControl,
    reactionPreset(profile));
}

// Stock and fitted drives both publish immutable profiles. Shared limits
// belong to the actual descriptor, never to its id or a mutable refit.
const REACTION_PRESETS = new WeakMap();
function reactionPreset(profile) {
  const previous = REACTION_PRESETS.get(profile);
  if (previous) return previous;
  if (profile?.family !== DRIVE_FAMILIES.REACTION || !Object.isFrozen(profile)
    || !Object.isFrozen(profile.assist) || normalizeProfile(profile) !== profile) return null;
  const boost = positive(profile.boostAccelMult, 1);
  const preset = {
    boost, ceiling: travelCeiling(profile),
    cruise: reactionLimitsUnscaled(profile, 1),
    boosted: reactionLimitsUnscaled(profile, boost),
    brake: unscaledBrakeLimits(profile, {}),
  };
  REACTION_PRESETS.set(profile, preset);
  return preset;
}

function runDrive(dt, body, input, profile, source, environment, authority, out, maneuverOwned, preset) {
  dt = clampNumber(finite(dt, 0), 0, 0.25);
  if (!preset) profile = normalizeProfile(profile);
  stepAuthority = channelAuthorityIsFull(authority) ? null : authority;
  stepResult = out;
  stepManeuverOwned = maneuverOwned;
  try {
    // Input edges were captured before entry. Normalize directly into the
    // retained runtime (or fresh output for a standalone solve) once. Each
    // drive then only changes its own clocks and the shared resource ledger.
    const runtime = normalizeRuntime(source, profile, stepResult.runtime);
    stepResult.runtime = runtime;
    const layout = !(dt > 0) ? 'idle-step' : input.rendezvous ? 'rendezvous' : profile.family;
    if (stepResult.telemetry?.[SAMPLE_LAYOUT] !== layout) {
      const t = { family: '', driveId: '', assistMode: '', acceleration: {}, angularAcceleration: 0,
        force: null, torque: null, speed: 0, forwardSpeed: 0, lateralSpeed: 0 };
      Object.defineProperty(t, SAMPLE_LAYOUT, { value: layout });
      stepResult.telemetry = t;
    }
    if (!(dt > 0)) return idleResult(body, profile, input);

    if (input.rendezvous) return stepRendezvous(body, input, profile, environment, dt, preset);

    switch (profile.family) {
      case DRIVE_FAMILIES.GRAVIMETRIC:
        return stepGravimetric(body, input, profile, environment, dt);
      case DRIVE_FAMILIES.PULSE_PLATE:
        return stepPulsePlate(body, input, profile, runtime, environment, dt);
      case DRIVE_FAMILIES.TORCH:
        return stepTorch(body, input, profile, runtime, environment, dt);
      case DRIVE_FAMILIES.SAIL:
        return stepFieldSail(body, input, profile, runtime, environment, dt);
      case DRIVE_FAMILIES.REACTION:
      default:
        return stepReaction(body, input, profile, environment, dt, preset);
    }
  } finally {
    stepAuthority = null;
    stepResult = null;
    stepManeuverOwned = false;
  }
}

/** Pure helper for tools, AI and HUD previews. */
export function previewCounterThrust(bodyLike, profileLike, assistMode = 'assisted', scale = 1) {
  const body = normalizeBody(bodyLike);
  const profile = normalizeProfile(profileLike || {});
  const mode = normalizeAssistMode(assistMode);
  const axes = body.axes;
  const assist = reactionAssistAcceleration(body, {
    throttle: 0,
    strafe: 0,
    brake: true,
    assistMode: mode,
  }, profile, true);
  const world = localToWorld(assist.local, axes);
  return scale2(world, clampNumber(finite(scale, 1), 0, 1), world);
}

/**
 * Where a held pilot brake leaves the ship, for HUD previews — previewCounterThrust carried to
 * the brake's own floor. The brake law is proportional (−v_local / τ, τ = assist.pilotBrakeHorizonS)
 * clamped to brake authority per local axis, so each axis decays in two phases: saturated
 * constant decel while |v| > a·τ, then the exponential tail — which ends at assist.deadSpeed,
 * because below that floor the kernel stops commanding and the ship creeps on at a crawl.
 * Closed form per axis: the same law the tick integrates, not a second braking model. The brake
 * is exempt from the newtonian early-out (reactionAssistAcceleration), so assistMode is carried
 * for the accel preview but the stop answer is mode-insensitive. Advisory only: the HUD reports
 * the read, it never brakes.
 */
export function previewBrakeStop(bodyLike, profileLike, assistMode = 'assisted') {
  const body = normalizeBody(bodyLike);
  const profile = normalizeProfile(profileLike || {});
  const axes = body.axes;
  const vLocal = body.localVelocity;
  const settings = profile.assist || {};
  const horizon = positive(settings.pilotBrakeHorizonS, 0.72);
  const dead = positive(settings.deadSpeed, 0.18);
  const limits = reactionBrakeLimits(profile);
  const finish = positive(profile.brakeFinish, 0) * limits.reverse / Math.max(body.speed, EPS);
  const axisStop = (v, limit) => {
    const speed = Math.abs(v);
    if (!(speed > dead) || !(limit > EPS) || !(horizon > EPS)) return 0;
    const saturateAt = limit * horizon;
    const saturated = speed > saturateAt
      ? (speed * speed - saturateAt * saturateAt) / (2 * limit)
      : 0;
    // A hull that keeps part of its brake to the end (brakeFinish) swaps the tail for a steady stop.
    const floor = Math.min(limit, finish * speed);
    const from = Math.min(speed, saturateAt);
    const tailEnd = floor > 0 ? Math.min(from, floor * horizon) : dead;
    const last = floor > 0 ? tailEnd * tailEnd / (2 * floor) : 0;
    return Math.sign(v) * (saturated + Math.max(0, from - tailEnd) * horizon + last);
  };
  // Forward motion spends reverse authority; a backward drift spends forward authority. The
  // strafe limit is symmetric.
  const stopLocal = {
    forward: axisStop(vLocal.forward, vLocal.forward >= 0 ? limits.reverse : limits.forward),
    lateral: axisStop(vLocal.lateral, limits.strafe),
  };
  const stopOffset = localToWorld(stopLocal, axes);
  const stopDistance = Math.hypot(stopOffset.x, stopOffset.z);
  return {
    accel: previewCounterThrust(body, profile, assistMode),
    speed: body.speed,
    horizonS: horizon,
    deadSpeed: dead,
    stopDistance,
    projectedStop: { x: finite(bodyLike?.pos?.x) + stopOffset.x, z: finite(bodyLike?.pos?.z) + stopOffset.z },
  };
}

/**
 * Resolve a drive's travel-speed ceiling in WU/s. Pure, side-effect free and exported so the HUD
 * can draw the V-MAX line on the velocity tape without re-deriving the rule (D5).
 *
 * Precedence: an authored `profile.travelCeiling` wins (drive-tier upgrades hang off this), else
 * the family multiplier applied to the drive's own governed speed. The result is clamped by the
 * drive's `solverSpeedLimit` — an envelope drive must not be handed a travel ceiling its own
 * solver refuses to integrate — and by the absolute engineering bound.
 */
export function resolveTravelCeiling(profileLike) {
  return travelCeiling(normalizeProfile(profileLike || {}));
}

function travelCeiling(profile) {
  const base = positive(profile.combatSpeed, positive(profile.maxSpeed, 150));
  const mult = positive(TRAVEL_CEILING_FAMILY_MULT[profile.family], TRAVEL_CEILING_FAMILY_MULT[DRIVE_FAMILIES.REACTION]);
  const authored = positive(profile.travelCeiling, 0);
  const raw = authored > 0 ? authored : base * mult;
  return Math.min(raw, finiteOrInfinity(profile.solverSpeedLimit), TRAVEL_CEILING_ABSOLUTE_WU_S);
}

/**
 * Normalize the drive block the input owner hands in. `cap` is the ramp's carried state: the
 * kernel advances it and republishes it on the result, and the owner feeds it back next tick —
 * exactly how `spool` works for the torch drive, except through the input packet rather than the
 * serialized runtime, so the drive axis adds nothing to the saved propulsion runtime.
 */
function normalizeTravelDrive(raw, out = null) {
  const d = raw && typeof raw === 'object' ? raw : {};
  let state = TRAVEL_DRIVE_STATES.includes(d.state) ? d.state : 'off';
  // A disruption is a forced drop off the burn. The latch usually publishes cooldown already;
  // if a caller forwards the level flag on this block, do not keep ramping an engaged burn.
  if (d.disrupted === true && (state === 'engaged' || state === 'spooling')) {
    state = 'cooldown';
  }
  const o = out || {};
  o.state = state;
  // Carried ramp state. 0 means "no travel cap in flight"; the first engaged tick seeds it.
  o.cap = Math.max(0, finite(d.cap, 0));
  // Optional per-call overrides so a lane volume (D8) can multiply the drive's own numbers
  // without the kernel knowing anything about lanes.
  o.ceiling = positive(d.ceiling, 0);
  o.rampRate = positive(d.rampRate, 0);
  o.rampMult = positive(d.rampMult, 1);
  // A dead beacon's disruption field is an authored environmental force (D8): the kernel
  // needs to know the drive came down for a world reason — the live level flag, or a break
  // reason that was not the pilot's own hand — so the falling ceiling can spend velocity for
  // as long as the cap record stays elevated (see the governor). Pilot-caused breaks
  // ('pilot'/'brake'/'cancelled') keep the settle-to-rest coast.
  o.disrupted = d.disrupted === true
    || (d.breakReason != null
      && d.breakReason !== 'pilot'
      && d.breakReason !== 'brake'
      && d.breakReason !== 'cancelled');
  return o;
}

/**
 * Advance the travel-drive ramp for one tick and report what the governor should do with it.
 * Pure: consumes the carried `drive.cap`, returns the next one.
 *
 * While Engaged the cap is a moving target climbing toward the ceiling, tapering as it closes so
 * the ceiling is approached rather than hit. In every other state the cap does not snap back to
 * the ordinary governed cap — it DECAYS exponentially and reports `physicsEarnedMomentum`.
 * Only the remembered thrust ceiling decays; earned velocity coasts until the pilot brakes or
 * an actual environmental force acts on it.
 */
function advanceTravelDrive(drive, profile, baseCap, forwardSpeed, dt, out = null) {
  const ceiling = drive.ceiling > 0
    ? Math.min(drive.ceiling, TRAVEL_CEILING_ABSOLUTE_WU_S)
    : travelCeiling(profile);
  const engaged = drive.state === 'engaged';
  const step = Math.max(0, finite(dt, 0));

  if (engaged) {
    // Seed from whatever the ship already has: engaging at speed must never yank the pilot down.
    const seed = drive.cap > 0 ? drive.cap : Math.max(baseCap, finite(forwardSpeed, 0));
    const from = Math.min(Math.max(seed, baseCap), ceiling);
    const span = Math.max(EPS, ceiling - Math.min(baseCap, ceiling));
    const remaining = clampNumber((ceiling - from) / span, 0, 1);
    const nominal = drive.rampRate > 0 ? drive.rampRate : ceiling / TRAVEL_RAMP_FULL_S;
    const rate = nominal * drive.rampMult * (TRAVEL_RAMP_TAPER_FLOOR + (1 - TRAVEL_RAMP_TAPER_FLOOR) * remaining);
    const cap = Math.min(ceiling, from + rate * step);
    const o = out || {};
    o.state = drive.state; o.cap = cap; o.ceiling = ceiling;
    o.ramping = cap < ceiling - EPS; o.physicsEarnedMomentum = false;
    o.disrupted = drive.disrupted === true;
    return o;
  }

  // Off / Spooling / Cooldown: no cap contribution is being added. The old cap record fades,
  // while the ship retains its velocity. Spooling behaves like Off for the cap — it is the pre-engage
  // window the latch owner times, not a partial burn.
  const decayed = drive.cap > 0 ? drive.cap * Math.exp(-step / TRAVEL_DISENGAGE_DECAY_TAU_S) : 0;
  const cap = decayed > baseCap ? decayed : 0;
  const o = out || {};
  o.state = drive.state; o.cap = cap; o.ceiling = ceiling;
  o.ramping = false; o.physicsEarnedMomentum = cap > 0;
  o.disrupted = drive.disrupted === true;
  return o;
}

// Derived profiles are retained per catalog profile; the tick only updates torch spool.
const _rcsProfiles = new WeakMap();
const _torchProfiles = new WeakMap();
const _rendezvousProfiles = new WeakMap();
const _torchAssist = Object.freeze({ settleTimeConstantS: 15, settleFloorAccel: 1.0,
  lateralKillFraction: 0.12, commandedAxisDamping: 0.02, stopHorizonS: 6.5,
  driftStopHorizonS: 12, deadSpeed: 0.25, deadInput: 0.025 });
function derivedProfile(cache, profile, overrides) {
  let derived = cache.get(profile);
  if (!derived) { derived = Object.assign({}, profile, overrides); cache.set(profile, derived); }
  return derived;
}

// An explicitly engaged flight computer may command a moving frame. This is a bounded
// thruster servo, not a velocity write; collisions, missing drives and inertia still matter.
function stepRendezvous(body, input, profile, environment, dt, preset) {
  const axes = body.axes;
  const errorX = finite(input.rendezvous.velocity.x) - finite(body.vel.x);
  const errorZ = finite(input.rendezvous.velocity.z) - finite(body.vel.z);
  const forwardError = errorX * axes.fx + errorZ * axes.fz;
  const lateralError = errorX * axes.rx + errorZ * axes.rz;
  let limits;
  if (profile.family === DRIVE_FAMILIES.GRAVIMETRIC) {
    const accel = positive(profile.maxAccel, 80), brake = positive(profile.maxBrakeAccel, accel);
    limits = _rendezvousLimits;
    limits.forward = accel * channelScale('forward');
    limits.reverse = brake * channelScale('reverse');
    limits.strafe = accel * channelScale('strafe');
  } else if (preset && !stepAuthority) {
    limits = preset.cruise;
  } else {
    const reaction = profile.family === DRIVE_FAMILIES.PULSE_PLATE
      ? (_rendezvousProfiles.get(profile) || derivedProfile(_rendezvousProfiles, profile, { mainAccel: profile.rcsForwardAccel, reverseAccel: profile.rcsReverseAccel, strafeAccel: profile.rcsStrafeAccel }))
      : profile.family === DRIVE_FAMILIES.SAIL
        ? (_rendezvousProfiles.get(profile) || derivedProfile(_rendezvousProfiles, profile, { mainAccel: profile.trimAccel, reverseAccel: profile.trimAccel, strafeAccel: profile.trimAccel })) : profile;
    limits = reactionLimits(reaction, 1);
  }
  const local = _localClampScratch;
  local.forward = clampNumber(forwardError * 1.8, -limits.reverse, limits.forward);
  local.lateral = clampNumber(lateralError * 1.8, -limits.strafe, limits.strafe);
  const environmental = environmentalDragAcceleration(body, environment, stepResult.telemetry.environmentalAcceleration);
  localToWorld(local, axes, _worldVecScratch);
  add2(_worldVecScratch, environmental, _accelVecScratch);
  const accel = _accelVecScratch;
  const yaw = computeHeadingControl(body, input.rendezvous.heading, profile, dt, input);
  settleDrive(profile, input, accel, dt, false);
  const telemetry = stepResult.telemetry;
  telemetry.driveState = 'rendezvous';
  telemetry.targetYawRate = yaw.targetYawRate;
  telemetry.environmentalAcceleration = environmental;
  return makeResult(body, profile, input, accel, yaw.angularAcceleration, null, Infinity, preset);
}

const _reactionCombined = { forward: 0, lateral: 0 };
const _reactionAcceleration = { x: 0, z: 0 };
// Internal temporaries for the other drive families' solves (P08). Every field is
// rewritten on each use and the objects are consumed synchronously inside the same
// solve (makeResult copies scalars out); none is ever stored on telemetry or the
// result, so reuse cannot alias a caller-held vector. The environmental-drag result
// for reaction/rendezvous still goes to the telemetry-owned object as before.
const _localClampScratch = { forward: 0, lateral: 0 };
const _worldVecScratch = { x: 0, z: 0 };
const _envVecScratch = { x: 0, z: 0 };
const _accelVecScratch = { x: 0, z: 0 };
const _tmpVecScratch = { x: 0, z: 0 };
const _gravRawScratch = { x: 0, z: 0 };
const _gravClampScratch = { x: 0, z: 0 };
const _sailWorldScratch = { x: 0, z: 0 };
const _sailLimits = { forward: 0, reverse: 0, strafe: 0 };
const _torchThrust = {};
const _trimLocalScratch = { forward: 0, lateral: 0 };
const _rendezvousLimits = { forward: 0, reverse: 0, strafe: 0 };
const _idleAccel = { x: 0, z: 0 };
const _pulseManualInput = { throttle: 0, strafe: 0, turn: 0 };
const _pulseThrust = {};
const _thrustFrame = {};

// Both reaction and torch price the original thrust, then steer it. Torch
// uses its spooled limits here but its rated profile for yaw and authority.
function thrustYaw(body, input, profile, dt, effective, limits, governor, accel, boostMult, locked) {
  const telemetry = stepResult.telemetry;
  if (!input.velocityVectoring && telemetry.vectoring) delete telemetry.vectoring;
  if (!input.velocityVectoring && (locked || !input.unvectoredCruiseSteering)) {
    return computeYawControl(body, input, profile, dt);
  }
  const vectoring = input.velocityVectoring
    ? velocityVectoringAcceleration(body, input, effective, limits, governor, dt,
      positive(profile.mainAccel, 40) * positive(boostMult, 1)) : null;
  if (vectoring?.active) {
    accel.x += vectoring.ax;
    accel.z += vectoring.az;
  }
  const bound = locked ? null : assistedTurnBound(body, input, effective, accel, dt);
  const yaw = computeYawControl(body, input, profile, dt, bound);
  if (vectoring) {
    vectoring.slipRad = bound ? bound.slip : null;
    vectoring.leadBounded = yaw.leadBounded === true;
    vectoring.pathFollowRateRadS = bound ? bound.pathFollowRate : null;
    telemetry.vectoring = vectoring;
  }
  return yaw;
}

function stepReaction(hull, input, profile, environment, dt, preset) {
  // A locked thrust line (input.thrustHeading): governor, assists and vectoring all work in the
  // line's frame, so the ship commits to it while yaw stays the pilot's.
  const locked = input.thrustHeading != null;
  const body = locked ? normalizeBody(hull, _thrustFrame, input.thrustHeading) : hull;
  const axes = body.axes;
  // Damage and status scaling write to scratch, never the shared preset.
  const full = stepAuthority ? null : preset;
  const boostMult = input.boost ? preset?.boost ?? positive(profile.boostAccelMult, 1) : 1;
  const limits = full ? (input.boost ? full.boosted : full.cruise) : reactionLimits(profile, boostMult);
  const controlLimits = input.brake ? (full ? full.brake : reactionBrakeLimits(profile)) : limits;
  const localVelocity = body.localVelocity;

  const manualLocal = manualThrustLocal(input, limits, profile, stepResult.telemetry.manualLocal);
  // A heavy hull's engine builds: its first step answers, and full push comes a few steps later.
  if (input.driveShare < 1 && manualLocal.forward > 0) manualLocal.forward *= input.driveShare;
  const orbit = input.orbitDrive;
  const governor = orbit ? null : applySpeedGovernor(manualLocal, input, limits, localVelocity, profile, dt, preset);

  const assist = reactionAssistAcceleration(body, input, profile, false,
    input.brake || boostMult === 1 ? controlLimits : full?.cruise, dt);
  const combined = _reactionCombined;
  combined.forward = clampNumber(finite(manualLocal.forward + assist.local.forward, 0), -controlLimits.reverse, controlLimits.forward);
  combined.lateral = clampNumber(finite(manualLocal.lateral + assist.local.lateral, 0), -controlLimits.strafe, controlLimits.strafe);

  const accel = localToWorld(combined, axes, _reactionAcceleration);
  if (orbit) swingAcceleration(accel, orbit, profile, input.boost, manualLocal.forward, manualLocal.lateral, limits.strafe);
  const environmental = environmentalDragAcceleration(body, environment, stepResult.telemetry.environmentalAcceleration);
  accel.x = finite(accel.x) + finite(environmental.x);
  accel.z = finite(accel.z) + finite(environmental.z);

  // Resource demand is taken from the thrust the pilot and the ordinary assist commanded; the
  // vectoring assist below redirects that thrust rather than burning more, so it adds no cost.
  settleDrive(profile, input, accel, dt);
  const yaw = thrustYaw(body, input, profile, dt, profile, limits, governor, accel, boostMult, locked);
  const telemetry = stepResult.telemetry;
  telemetry.driveState = 'thrust';
  telemetry.manualLocal = manualLocal;
  writeAssist(telemetry, assist.local);
  telemetry.assistReason = assist.reason;
  telemetry.environmentalAcceleration = environmental;
  telemetry.targetYawRate = yaw.targetYawRate;
  telemetry.coastHelm = !!yaw.coastHelm;
  telemetry.desiredHeading = null;
  telemetry.boostFraction = input.boost ? 1 : 0;
  telemetry.governor = governor;
  if (locked) telemetry.thrustHeading = body.rot;
  else if (telemetry.thrustHeading !== undefined) delete telemetry.thrustHeading;

  return makeResult(hull, profile, input, accel, yaw.angularAcceleration, null, controlMadeSpeedLimit(governor, profile), preset);
}

/** What the drive does on a loaded line: it pushes along the swing and winds it up, whatever kind of drive it is. */
function swingAcceleration(accel, orbit, profile, boost, forward, side, strafeLimit) {
  // Drive the relative tangent, leaving centripetal force to the actual
  // joint. An anchor in translation must not steal the pilot's thrust.
  // Ease off as the line's rotation approaches the hull's tracking rate.
  const headroom = orbitDriveHeadroom(orbit, profile, boost);
  // PLAY-SWING: on a loaded line the forward drive runs ~15% above free
  // flight; the headroom/ceiling cap below is unchanged, so the bonus only
  // spends room the ceiling already allowed.
  const drive = Math.min(forward * ORBIT_ON_LINE_ACCEL_MULT, headroom / .38);
  const alignment = Math.max(0, Math.cos(orbit.headingError));
  const thrust = drive * alignment;
  const tangent = orbit.tangent;
  const outward = clampNumber(-orbit.radialSpeed * .8, -strafeLimit, strafeLimit);
  const lateral = clampNumber(side - orbit.direction * outward, -strafeLimit, strafeLimit);
  accel.x = Math.cos(tangent) * thrust - Math.sin(tangent) * lateral;
  accel.z = Math.sin(tangent) * thrust + Math.cos(tangent) * lateral;
}

// Assisted-mode speed governor: any positive translation command is a speed command toward
// commandFraction × combatSpeed (boost raises the cap by boostSpeedMult). commandFraction is
// hypot(max(0, throttle), strafe) clamped to 1, so a diagonal W+A/D requests ONE full-cap
// vector rather than two independent caps, and pure lateral still has a cap. Reverse uses
// the retro jets and a smaller envelope. The cap applies to total planar speed:
// yawing must not launder governed speed into ungoverned lateral speed
// (PQ-137.03b). Below the cap the existing axial forward servo saturates at full thruster
// authority until the last ~governorResponseS of closing speed. The physics owner's thrust-only
// maxSpeed bound (result.maxSpeed) is the final vector clamp on control-made speed; this
// function leaves commanded strafe alone and never spends physics-earned overspeed — above
// the cap the forward command floors at coast (0), never reverse. Drift/newtonian: untouched.
// Mutates manualLocal.forward in place and returns telemetry (null when the governor has no
// opinion this tick).
function applySpeedGovernor(manualLocal, input, limits, localVelocity, profile, dt, preset) {
  const reverseCap = manualReverseCap(input, profile);
  if (reverseCap > 0) {
    const speed = Math.hypot(localVelocity.forward, localVelocity.lateral);
    const { forward, lateral } = localVelocity;
    // After a broadside hit or a coast-turn the ship can slide faster than
    // the reverse cap with no rearward motion at all. Let the pilot steer
    // that drift up to the rearward limit, keeping the total speed bound.
    const steer = input.assistMode === 'assisted' && !input.strafe && Math.abs(lateral) > EPS;
    const err = forward > EPS ? Math.max(reverseCap, forward)
      : steer ? reverseCap + forward : reverseCap - speed;
    const requested = Math.max(0, -manualLocal.forward);
    const governed = clampNumber(err / positive(profile.assist?.governorResponseS, 0.9), 0, requested);
    manualLocal.forward = -governed;
    if (steer && governed > 0) {
      // Project this step's requested velocity onto the allowed speed circle.
      // The difference is a thrust command. If the side jets cannot make
      // the whole correction, take only the part both sets of jets can fly.
      const next = forward - governed * dt;
      const wanted = Math.hypot(next, lateral);
      const allowed = Math.max(reverseCap, speed);
      if (wanted > allowed) {
        const scale = allowed / wanted;
        const side = lateral * (scale - 1) / dt;
        const share = Math.abs(side) > limits.strafe ? limits.strafe / Math.abs(side) : 1;
        manualLocal.forward = (next * scale - forward) / dt * share;
        manualLocal.lateral = side * share;
      }
    }
    return { cap: reverseCap, baseCap: reverseCap, engaged: -manualLocal.forward < requested - EPS,
      overspeed: forward <= EPS && speed > reverseCap, physicsEarned: !!input.physicsEarnedMomentum };
  }
  if (input.assistMode !== 'assisted' || (input.throttle <= 0 && input.strafe === 0)) return null;
  const settings = profile.assist || EMPTY_SETTINGS;
  const deadInput = positive(settings.deadInput, 0.025);
  const forward = Math.max(0, input.throttle);
  const commandFraction = Math.min(1, input.strafe === 0 ? forward : Math.hypot(forward, input.strafe));
  if (!(commandFraction > deadInput)) return null;
  const governedSpeed = positive(profile.combatSpeed, 0);
  if (!(governedSpeed > 0)) return null;

  const boostMult = input.boost ? positive(profile.boostSpeedMult, 1.55) : 1;
  const rated = commandFraction * governedSpeed * boostMult;
  const speed = Math.hypot(localVelocity.forward, localVelocity.lateral);
  // A pilot's boost builds on the speed already earned, never on what boost itself lent
  // (lentSpeed.js), so a fast ship still gets the whole allowance and no more.
  const baseCap = input.boost && input.boostFrom > governedSpeed
    ? rated + input.boostFrom - governedSpeed : rated;
  // A burn raises the speed cap. After it drops, carry the leftover speed
  // as a decaying ceiling, just as for momentum earned from a sling.
  const drive = input.travelDrive;
  const burn = drive && (drive.state !== 'off' || drive.cap || drive.disrupted || drive.ceiling)
    ? advanceTravelDrive(drive, profile, baseCap, speed, dt, _travelBurn)
    : null;
  const travelEarned = burn?.physicsEarnedMomentum ?? false;
  const physicsEarned = (!!input.physicsEarnedMomentum || travelEarned) && speed > baseCap;
  let cap = baseCap;
  if (physicsEarned || burn) {
    const tau = travelEarned ? TRAVEL_DISENGAGE_DECAY_TAU_S : positive(input.earnedMomentumDecayTauS, 6);
    const earnedCap = physicsEarned ? speed * Math.exp(-dt / tau) : baseCap;
    cap = travelEarned
      ? Math.max(baseCap, Math.min(earnedCap, burn.cap > 0 ? burn.cap : earnedCap))
      : Math.max(baseCap, earnedCap, burn?.cap ?? 0);
  }
  // At cruise, unvectored steering can replace missing forward velocity.
  // Above the cap use scalar speed, except to cancel backwards motion.
  const forwardDeficit = input.unvectoredCruiseSteering && !input.velocityVectoring && speed <= cap + EPS
    ? cap - localVelocity.forward
    : cap - speed;
  const err = localVelocity.forward < -EPS
    ? Math.max(cap, -localVelocity.forward)
    : forwardDeficit;
  const responseS = positive(settings.governorResponseS, 0.9);
  // Throttle alone never brakes earned speed. A disrupted travel lane is
  // the one environmental exception, with bounded reverse authority.
  const disruptedBurn = burn?.disrupted ?? false;
  const brakeFloor = disruptedBurn
    ? -positive(limits && limits.reverse, 0) * DISRUPTION_SPEND_AUTHORITY_FRACTION
    : 0;
  const spendResponseS = disruptedBurn ? TRAVEL_DISENGAGE_DECAY_TAU_S : responseS;
  // The axial servo only ever reduces POSITIVE forward. Reverse/brake stays the reverse path even
  // if strafe caused the governor to engage.
  let engaged = false;
  if (manualLocal.forward > EPS) {
    const governed = clampNumber(err / spendResponseS, brakeFloor, manualLocal.forward);
    engaged = governed < manualLocal.forward - EPS;
    manualLocal.forward = governed;
  }
  // The result belongs to this craft. A reverse governor has no travel fields.
  const previous = stepResult.telemetry.governor;
  const telemetry = previous?.travel ? previous : { travel: {} };
  telemetry.cap = cap;
  telemetry.baseCap = baseCap;
  telemetry.engaged = engaged;
  telemetry.overspeed = err < 0;
  telemetry.physicsEarned = physicsEarned || travelEarned;
  const travel = telemetry.travel;
  travel.state = burn?.state ?? 'off';
  travel.cap = burn?.cap ?? 0;
  travel.ceiling = burn?.ceiling ?? preset?.ceiling ?? travelCeiling(profile);
  travel.ramping = burn?.ramping ?? false;
  travel.earned = travelEarned;
  travel.disrupted = disruptedBurn;
  return telemetry;
}

function manualReverseCap(input, profile) {
  if (!input.manualReverse || input.brake || !(input.throttle < -positive(profile.assist?.deadInput, 0.025))) return 0;
  const forward = positive(profile.combatSpeed, positive(profile.maxSpeed, positive(profile.precisionSpeed, 150)));
  const reverse = positive(profile.reverseMaxSpeed, forward * 0.35);
  return reverse * clampNumber(Math.hypot(input.throttle, input.strafe), 0, 1);
}

/**
 * Finite bound on planar speed this tick's continuous translation may produce. Null governor
 * (Drift, Newtonian, hands-off) preserves the drive's solver limit — Infinity for reaction —
 * so the physics owner does not clamp. A live assisted cap is min'd with a finite solver
 * envelope and forwarded as result.maxSpeed; `_clampSpeed` then bounds only thrust-added speed.
 */
function controlMadeSpeedLimit(governor, profile) {
  const solver = finiteOrInfinity(profile.solverSpeedLimit);
  if (!governor) return solver;
  const cap = finite(governor.cap, 0);
  if (!(cap > 0)) return solver;
  return Number.isFinite(solver) ? Math.min(cap, solver) : cap;
}

// Preview only the part of a powered turn the helm can actually reach this
// tick. Rotate the drive's request so both the trail and the nose describe
// the bend. The drive still owns force, energy, speed and damage limits.
function poweredTurnLead(body, input, profile, dt) {
  if (!profile.turnLeadS || !input.turn || input.throttle <= 0.025 || input.strafe
    || input.aimSteered || input.physicsEarnedMomentum || input.anchoredOrbit
    || input.orbitYawRate != null) return 0;
  const demand = input.turn * profile.maxYawRate;
  const step = profile.yawAccel * channelScale('yaw') * dt;
  const rate = body.angVel + clampNumber(demand - body.angVel, -step, step);
  // Never lead the old turn through a reversal or amplify a collision spin.
  if (rate * demand <= 0) return 0;
  return clampNumber(Math.sign(rate) * Math.min(Math.abs(rate), Math.abs(demand)) * profile.turnLeadS, -0.2, 0.2);
}

// Share of a gravimetric drive that may push across a swing, about what other hulls have in side jets.
const SWING_TRIM_SHARE = 0.4;
function stepGravimetric(body, input, profile, environment, dt) {
  const axes = body.axes;
  const reverseCap = manualReverseCap(input, profile);
  const helm = input.velocityVectoring || input.unvectoredCruiseSteering;
  const cruise = positive(profile.maxSpeed, 150);
  // The pilot's boost allowance belongs to the hull and its fittings. The old
  // absolute boost rating is still the one the NPC and navigation computer fly.
  let maxSpeed = reverseCap > 0 ? reverseCap : cruise;
  if (input.boost && !reverseCap) {
    maxSpeed = helm && profile.boostSpeedMult > 0
      ? cruise * profile.boostSpeedMult + Math.max(0, input.boostFrom - cruise)
      : positive(profile.boostMaxSpeed, cruise);
  }
  // clampMagnitude({throttle, strafe}, 1) as scalars: same hypot, same
  // copy-or-scale branch, same 1/len factor — no ephemeral vector pair.
  let desiredX = finite(input.throttle), desiredZ = finite(input.strafe);
  const desiredLen = Math.hypot(desiredX, desiredZ);
  if (desiredLen > 1) {
    const s = 1 / desiredLen;
    desiredX *= s;
    desiredZ *= s;
  }
  const manual = profile.turnLeadS && input.velocityVectoring && input.assistMode === 'assisted'
    && !input.brake && !input.anchoredOrbit && input.orbitYawRate == null;
  const coast = manual && profile.coastTimeS && !desiredX && !desiredZ;
  const telemetry = stepResult.telemetry;
  const targetVelocity = telemetry.targetVelocity ||= {};

  // A gravimetric drive's defining bargain is coupled control. In newtonian mode,
  // neutral input preserves momentum, but non-zero input still selects a velocity
  // target; this gives advanced pilots a decoupled option without pretending the
  // drive is a reaction engine.
  if (desiredLen <= 0.001 && input.assistMode === 'newtonian' && !input.brake) {
    targetVelocity.x = body.vel.x;
    targetVelocity.z = body.vel.z;
  } else if (input.brake) {
    targetVelocity.x = targetVelocity.z = 0;
  } else {
    targetVelocity.x = (axes.fx * desiredX + axes.rx * desiredZ) * maxSpeed;
    targetVelocity.z = (axes.fz * desiredX + axes.rz * desiredZ) * maxSpeed;
  }

  const lead = manual ? poweredTurnLead(body, input, profile, dt) : 0;
  if (lead) {
    const c = Math.cos(lead), s = Math.sin(lead);
    const { x, z } = targetVelocity;
    targetVelocity.x = c * x - s * z;
    targetVelocity.z = s * x + c * z;
  }
  const error = telemetry.velocityError ||= {};
  error.x = finite(targetVelocity.x) - body.vel.x;
  error.z = finite(targetVelocity.z) - body.vel.z;
  const response = coast ? 1 / profile.coastTimeS : positive(profile.responseHz, 4.5);
  const raw = scale2(error, response, _gravRawScratch);
  const speed = body.speed;
  // A lowered boost cap must not turn a gravimetric velocity servo into an automatic brake.
  // Keep lateral steering authority, but let existing overspeed coast unless the pilot commands
  // a turn past 90 degrees or presses the brake.
  // A returned boost can leave the Float32 body a fraction of a centimetre/s above
  // cruise. Let the normal coast catch it. A real sling still owns the speed it earned.
  const slack = helm && !input.physicsEarnedMomentum ? 0.01 : 0;
  const keepSpeed = !input.brake && speed > maxSpeed + slack && speed > EPS
    && dot2(targetVelocity, body.vel) >= -EPS;
  if (keepSpeed) {
    const along = dot2(raw, body.vel) / speed;
    if (along < 0) {
      raw.x -= (body.vel.x / speed) * along;
      raw.z -= (body.vel.z / speed) * along;
    }
  }
  const braking = dot2(raw, body.vel) < -EPS;
  const accelLimit = braking
    ? positive(profile.maxBrakeAccel, positive(profile.maxAccel, 80)) * channelScale('reverse')
    : positive(profile.maxAccel, 80) * channelScale('forward') * input.driveShare;
  clampMagnitude(raw, accelLimit, _gravClampScratch);
  if (keepSpeed && helm && desiredLen > 0 && !input.orbitDrive) {
    // One sideways impulse per tick draws the tangent outside the circle. Turn
    // through the same angle on the circle instead. Shortening the chord keeps
    // it inside thrust authority. Drag, the boost loan and contacts still add separately.
    const x = body.vel.x + _gravClampScratch.x * dt;
    const z = body.vel.z + _gravClampScratch.z * dt;
    const scale = speed / Math.hypot(x, z);
    _gravClampScratch.x = (x * scale - body.vel.x) / dt;
    _gravClampScratch.z = (z * scale - body.vel.z) / dt;
  }
  // The velocity servo would hold a swing at cruise. On a loaded line the drive winds it up instead.
  const orbit = input.orbitDrive;
  if (orbit) swingAcceleration(_gravClampScratch, orbit, profile, input.boost,
    Math.max(0, desiredX) * accelLimit, desiredZ * accelLimit * SWING_TRIM_SHARE, accelLimit * SWING_TRIM_SHARE);
  environmentalDragAcceleration(body, environment, _envVecScratch);
  add2(_gravClampScratch, _envVecScratch, _accelVecScratch);
  const accel = _accelVecScratch;

  const bound = helm && input.turn && !input.strafe && input.orbitYawRate == null && !input.physicsEarnedMomentum
    ? assistedTurnBound(body, input, profile, accel, dt) : null;
  // The heavy field drives have no predictive helm. Let the nose lead a wide
  // arc, but keep a forward component through the turn. With vectoring off
  // the ordinary right-angle limit stands. Countersteering is always free.
  if (bound && !manual && input.velocityVectoring) bound.leadRad = Math.PI / 3;
  const yaw = computeYawControl(body, input, profile, dt, bound);
  settleDrive(profile, input, accel, dt, input.boost, positive(profile.resources?.idleEnergyPerS, 0));

  telemetry.driveState = 'velocity-servo';
  telemetry.targetYawRate = yaw.targetYawRate;
  telemetry.coastHelm = !!yaw.coastHelm;
  telemetry.desiredHeading = null;
  telemetry.boostFraction = input.boost ? 1 : 0;
  return makeResult(body, profile, input, accel, yaw.angularAcceleration, null, orbit ? Infinity : Math.min(reverseCap > 0 ? reverseCap : maxSpeed * 1.04, finiteOrInfinity(profile.solverSpeedLimit)));
}

function stepPulsePlate(body, input, profile, runtime, environment, dt) {
  const axes = body.axes;
  const cooldown = Math.max(0, runtime.pulseCooldownS - dt);
  let chargeS = Math.min(runtime.chargeS, positive(profile.maxChargeS, 2));
  let autoFlipBurn = runtime.autoFlipBurn;
  let pulseEvent = null;

  const speed = body.speed;
  if (input.brake && speed > 0.5) autoFlipBurn = true;
  // The anchor or a collision can stop the ship before it finishes turning.
  // At rest there is no counter-heading. A stored automatic pulse would
  // launch the pilot sideways while the brake was still down.
  if (autoFlipBurn && speed <= 0.5) {
    autoFlipBurn = false;
    if (!input.boost && !input.boostReleased) chargeS = 0;
  }
  if (!input.brake && input.turn !== 0) autoFlipBurn = false;

  const desiredHeading = autoFlipBurn && speed > 0.5
    ? wrapAngle(Math.atan2(body.vel.z, body.vel.x) + Math.PI)
    : null;

  // A flip points the hull automatically. No stick or governor command
  // remains, but braking and passive assist still see their original scales.
  const manualInput = autoFlipBurn ? _pulseManualInput : input;
  if (autoFlipBurn) {
    manualInput.boost = input.boost;
    manualInput.brake = input.brake;
    manualInput.assistMode = input.assistMode;
    manualInput.physicsEarnedMomentum = input.physicsEarnedMomentum;
    manualInput.earnedMomentumAssistScale = input.earnedMomentumAssistScale;
    manualInput.coastAssistScale = input.coastAssistScale;
  }

  let rcsProfile = _rcsProfiles.get(profile);
  if (!rcsProfile) rcsProfile = derivedProfile(_rcsProfiles, profile, {
    mainAccel: positive(profile.rcsForwardAccel, 10),
    reverseAccel: positive(profile.rcsReverseAccel, 8),
    strafeAccel: positive(profile.rcsStrafeAccel, 6), boostAccelMult: 1,
    assist: { settleTimeConstantS: 8, settleFloorAccel: 0, lateralKillFraction: 0,
      commandedAxisDamping: 0, stopHorizonS: 7, driftStopHorizonS: 12,
      deadSpeed: 0.2, deadInput: 0.025 },
  });
  rcsProfile.assist.settleFloorAccel = input.assistMode === 'assisted' ? 1.0 : 0;
  rcsProfile.assist.lateralKillFraction = input.assistMode === 'assisted' ? 0.12 : 0;
  const limits = reactionLimits(rcsProfile, 1);
  const localVelocity = body.localVelocity;
  const manualLocal = manualThrustLocal(manualInput, limits, rcsProfile, _pulseThrust);
  if (manualLocal.forward > 0) manualLocal.forward *= input.driveShare;
  // Its jets answer to the same cruise cap as every other drive. Without one, holding the throttle made
  // the heaviest barge the fastest ship there is; the plate's own pulses are still free of it.
  const orbit = input.orbitDrive;
  const governor = !orbit && (manualReverseCap(manualInput, rcsProfile) > 0 || (manualLocal.forward > 0 && !manualInput.brake))
    ? applySpeedGovernor(manualLocal, manualInput, limits, localVelocity, rcsProfile, dt) : null;
  const assist = reactionAssistAcceleration(body, manualInput, rcsProfile, false, manualInput.brake ? null : limits);
  clampLocalInto(manualLocal.forward + assist.local.forward, manualLocal.lateral + assist.local.lateral, limits, _localClampScratch);
  localToWorld(_localClampScratch, axes, _worldVecScratch);
  if (orbit) swingAcceleration(_worldVecScratch, orbit, profile, input.boost, manualLocal.forward, manualLocal.lateral, limits.strafe);
  environmentalDragAcceleration(body, environment, _envVecScratch);
  add2(_worldVecScratch, _envVecScratch, _accelVecScratch);
  const accel = _accelVecScratch;

  const charging = (input.boost || autoFlipBurn) && cooldown <= 0;
  if (charging) chargeS = Math.min(positive(profile.maxChargeS, 2), chargeS + dt);

  let impulse = null;
  let firedDv = 0;
  const manualRelease = input.boostReleased && chargeS >= positive(profile.minChargeS, 0.1);
  const alignmentError = desiredHeading == null ? 0 : Math.abs(wrapAngle(desiredHeading - body.rot));
  const autoRelease = autoFlipBurn && chargeS >= Math.max(positive(profile.minChargeS, 0.1), 0.28)
    && alignmentError <= positive(profile.fireAlignmentRad, 0.1)
    && cooldown <= 0;

  if ((manualRelease || autoRelease) && cooldown <= 0) {
    const fraction = clampNumber(chargeS / positive(profile.maxChargeS, 2), 0, 1);
    const curve = positive(profile.chargeCurve, 1.7);
    firedDv = lerp(
      positive(profile.baseImpulseDv, 25),
      positive(profile.maxImpulseDv, 200),
      Math.pow(fraction, curve)
    ) * channelScale('forward');
    // Brake only the remaining closing speed. A manual boost keeps its
    // full impulse, including intentionally reversing through zero.
    if (autoRelease && !manualRelease) firedDv = Math.min(firedDv, speed * Math.cos(alignmentError));
    // SIM-34: a maneuver-owned hull never queues this impulse. firedDv above still
    // prices pulse heat into demand and publishes telemetry/cooldown below; only the
    // discarded vector itself is not built.
    impulse = stepManeuverOwned ? null : {
      x: axes.fx * firedDv * body.mass,
      y: 0,
      z: axes.fz * firedDv * body.mass,
    };
    chargeS = 0;
    autoFlipBurn = false;
    pulseEvent = { type: 'propulsion:pulse', driveId: profile.id, deltaV: firedDv, chargeFraction: fraction };
  }

  const yaw = desiredHeading == null
    ? computeYawControl(body, input, profile, dt)
    : computeHeadingControl(body, desiredHeading, profile, dt, input);

  settleDrive(profile, input, accel, dt, false, 0, charging, pulseEvent);
  runtime.chargeS = Math.max(0, finite(chargeS));
  runtime.pulseCooldownS = firedDv > 0 ? positive(profile.pulseCooldownS, 0.3) : cooldown;
  runtime.autoFlipBurn = !!autoFlipBurn;
  const telemetry = stepResult.telemetry;
  telemetry.driveState = firedDv > 0 ? 'pulse' : charging ? 'charging' : autoFlipBurn ? 'flip-burn' : 'rcs';
  telemetry.chargeS = chargeS;
  telemetry.chargeFraction = clampNumber(chargeS / positive(profile.maxChargeS, 2), 0, 1);
  telemetry.pulseCooldownS = runtime.pulseCooldownS;
  telemetry.firedDeltaV = firedDv;
  telemetry.desiredHeading = desiredHeading;
  telemetry.headingError = desiredHeading == null ? 0 : wrapAngle(desiredHeading - body.rot);
  telemetry.targetYawRate = yaw.targetYawRate;
  telemetry.coastHelm = !!yaw.coastHelm;
  return makeResult(body, profile, input, accel, yaw.angularAcceleration, impulse, controlMadeSpeedLimit(governor, profile));
}

function stepTorch(body, input, profile, runtime, environment, dt) {
  const desiredSpool = clampNumber(Math.max(Math.abs(input.throttle), input.boost ? 1 : 0), 0, 1);
  const spool = approach(
    runtime.spool,
    desiredSpool,
    dt / (desiredSpool > runtime.spool
      ? positive(profile.spoolUpS, 2.5)
      : positive(profile.spoolDownS, 1.4))
  );

  let effective = _torchProfiles.get(profile);
  if (!effective) effective = derivedProfile(_torchProfiles, profile, {
    reverseAccel: positive(profile.reverseAccel, 10),
    strafeAccel: positive(profile.strafeAccel, 5),
    assist: profile.assist || _torchAssist,
  });
  effective.mainAccel = positive(profile.mainAccel, 60) * Math.max(spool, desiredSpool > 0 ? positive(profile.ignitionFloor, 0.15) : 0);
  effective.boostAccelMult = input.boost ? positive(profile.boostAccelMult, 1.5) : 1;

  const axes = body.axes;
  const limits = reactionLimits(effective, effective.boostAccelMult);
  const controlLimits = input.brake ? reactionBrakeLimits(effective) : limits;
  const localVelocity = body.localVelocity;
  const assist = reactionAssistAcceleration(body, input, effective, false,
    input.brake || effective.boostAccelMult === 1 ? controlLimits : null);
  const manualLocal = manualThrustLocal(input, limits, effective, _torchThrust);
  const orbit = input.orbitDrive;
  const governor = orbit ? null : applySpeedGovernor(manualLocal, input, limits, localVelocity, effective, dt);
  clampLocalInto(manualLocal.forward + assist.local.forward, manualLocal.lateral + assist.local.lateral, controlLimits, _localClampScratch);
  localToWorld(_localClampScratch, axes, _worldVecScratch);
  if (orbit) swingAcceleration(_worldVecScratch, orbit, profile, input.boost, manualLocal.forward, manualLocal.lateral, limits.strafe);
  environmentalDragAcceleration(body, environment, _envVecScratch);
  add2(_worldVecScratch, _envVecScratch, _accelVecScratch);
  const accel = _accelVecScratch;
  settleDrive(profile, input, accel, dt, input.boost, spool > 0 ? positive(profile.resources?.idleFuelPerS, 0) : 0);
  runtime.spool = clampNumber(finite(spool), 0, 1);
  const yaw = thrustYaw(body, input, profile, dt, effective, limits, governor, accel, effective.boostAccelMult, false);

  const telemetry = stepResult.telemetry;
  telemetry.driveState = spool > 0.01 ? 'spooling' : 'idle';
  telemetry.spool = spool;
  writeAssist(telemetry, assist.local);
  telemetry.targetYawRate = yaw.targetYawRate;
  telemetry.coastHelm = !!yaw.coastHelm;
  telemetry.desiredHeading = null;
  telemetry.governor = governor;

  return makeResult(body, profile, input, accel, yaw.angularAcceleration, null, controlMadeSpeedLimit(governor, effective));
}

function stepFieldSail(body, input, profile, runtime, environment, dt) {
  const deployTarget = input.boost || input.throttle > 0.05 ? 1 : 0;
  const deployed = approach(
    runtime.deployed,
    deployTarget,
    dt / (deployTarget > runtime.deployed
      ? positive(profile.deploymentS, 2.5)
      : positive(profile.collapseS, 0.9))
  );
  const axes = body.axes;
  // Only sails read the field direction. Preserve the two normalization
  // stages used by the original packet and sail trim for replay parity.
  const fieldDir = normalize2Into(environment.fieldDirection, FIELD_DIRECTION_DEFAULT, {});
  normalize2Into(fieldDir, FIELD_DIRECTION_DEFAULT, fieldDir);
  const fieldStrength = Math.max(0, finite(environment.fieldStrength, 0));
  const alignment = Math.max(0, finite(axes.fx) * finite(fieldDir.x) + finite(axes.fz) * finite(fieldDir.z));
  const sailAccel = input.brake ? 0
    : positive(profile.fieldAccel, 8) * fieldStrength * deployed * alignment * Math.max(0, input.throttle) * channelScale('forward');
  const sailWorld = scale2(fieldDir, sailAccel, _sailWorldScratch);

  const trimAccel = positive(profile.trimAccel, 2);
  const limits = _sailLimits;
  limits.forward = trimAccel * channelScale('forward');
  limits.reverse = trimAccel * channelScale('reverse');
  limits.strafe = trimAccel * channelScale('strafe');
  // In open space or against the field, the same trim jets that back the
  // ship out of a berth must also take it forward. Yield to a fair wind.
  const forwardTrim = Math.max(0, input.throttle) * limits.forward * input.driveShare
    * (1 - Math.min(1, alignment * fieldStrength));
  const trimLocal = _trimLocalScratch;
  trimLocal.forward = input.brake ? 0 : forwardTrim + Math.min(0, input.throttle) * limits.reverse;
  trimLocal.lateral = input.brake ? 0 : input.strafe * limits.strafe;
  const localVelocity = body.localVelocity;
  const orbit = input.orbitDrive;
  const governor = !orbit && (manualReverseCap(input, profile) > 0 || (forwardTrim > 0 && !input.brake))
    ? applySpeedGovernor(trimLocal, input, limits, localVelocity, profile, dt) : null;
  if (input.brake) {
    const horizon = positive(profile.assist?.pilotBrakeHorizonS, 0.72);
    trimLocal.forward = clampNumber(-localVelocity.forward / horizon, -limits.reverse, limits.forward);
    trimLocal.lateral = clampNumber(-localVelocity.lateral / horizon, -limits.strafe, limits.strafe);
  }
  localToWorld(trimLocal, axes, _worldVecScratch);
  if (orbit) swingAcceleration(_worldVecScratch, orbit, profile, input.boost, forwardTrim, trimLocal.lateral, limits.strafe);
  environmentalDragAcceleration(body, environment, _envVecScratch);
  add2(sailWorld, _worldVecScratch, _tmpVecScratch);
  add2(_tmpVecScratch, _envVecScratch, _accelVecScratch);
  const accel = _accelVecScratch;

  const yaw = computeYawControl(body, input, profile, dt);
  settleDrive(profile, input, accel, dt, false, deployed > 0 ? positive(profile.resources?.idleEnergyPerS, 0) : 0);
  runtime.deployed = clampNumber(finite(deployed), 0, 1);

  const telemetry = stepResult.telemetry;
  telemetry.driveState = deployed > 0.01 ? 'deployed' : 'stowed';
  telemetry.deployed = deployed;
  telemetry.fieldStrength = fieldStrength;
  telemetry.fieldDirection = fieldDir;
  telemetry.alignment = alignment;
  telemetry.targetYawRate = yaw.targetYawRate;
  telemetry.coastHelm = !!yaw.coastHelm;
  telemetry.desiredHeading = null;
  return makeResult(body, profile, input, accel, yaw.angularAcceleration, null, controlMadeSpeedLimit(governor, profile));
}

function settleAxis(v, tau, floor, scale) {
  return -Math.sign(v) * Math.max(Math.abs(v) / tau, floor) * scale;
}

const _assistScratch = { local: { forward: 0, lateral: 0 }, reason: '' };
const _assistLimits = { forward: 0, reverse: 0, strafe: 0 };
function reactionAssistAcceleration(body, input, profile, forceBrake, available = null, dt = 1 / 60) {
  const mode = input.assistMode;
  const braking = forceBrake || input.brake;
  if (mode === 'newtonian' && !braking) {
    _assistScratch.local.forward = _assistScratch.local.lateral = 0;
    _assistScratch.reason = 'none';
    return _assistScratch;
  }
  const settings = profile.assist || EMPTY_SETTINGS;
  const deadInput = positive(settings.deadInput, 0.025);
  // Steering counts as flying: holding a turn with the throttle released takes the slip-assist
  // branch, not neutral counterthrust, so carving a line never reads as braking (Gap Report F1).
  const hasManual = Math.abs(input.throttle) > deadInput
    || Math.abs(input.strafe) > deadInput
    || Math.abs(finite(input.turn, 0)) > deadInput;
  const localVelocity = body.localVelocity;
  const limits = available || (braking ? reactionBrakeLimits(profile) : reactionLimits(profile, 1, _assistLimits));
  const earnedAssistScale = input.physicsEarnedMomentum && !braking
    ? clampNumber(finite(input.earnedMomentumAssistScale, 1), 0, 1)
    : 1;
  // Above the governed cap the assist lets go (OVERCAP_ASSIST_BLEND_WU_S). The pilot brake is
  // exempt: braking is always the pilot spending speed on purpose.
  const capSpeed = positive(profile.combatSpeed, 0)
    * (input.boost ? positive(profile.boostSpeedMult, 1.55) : 1);
  const overCapScale = (braking || !(capSpeed > 0) || body.speed <= capSpeed)
    ? 1
    : 1 - smoothstep(capSpeed, capSpeed + OVERCAP_ASSIST_BLEND_WU_S, body.speed);
  let forward = 0;
  let lateral = 0;
  let reason;
  if (braking) {
    let horizon = positive(settings.pilotBrakeHorizonS, 0.72);
    // Easing off all the way down never quite stops. Keep part of the brake on until the ship is still.
    if (profile.brakeFinish > 0) {
      horizon = Math.max(dt, Math.min(horizon, body.speed / (profile.brakeFinish * limits.reverse)));
    }
    forward = -localVelocity.forward / horizon;
    lateral = -localVelocity.lateral / horizon;
    reason = 'pilot-brake';
  } else if (!hasManual) {
    // A settle is a proportional coast with a floor: the assist eases the ship down at
    // max(|v| / settleTimeConstantS, settleFloorAccel) WU/s^2. From cruise that is a long,
    // readable coast (starter: 95 -> ~41 WU/s at 10 s), and the floor means a released ship
    // eventually rests instead of drifting forever. Drift mode coasts 2.5x longer with half
    // the floor. Stopping fast on purpose is the pilot brake's job above.
    const baseTau = positive(settings.settleTimeConstantS, 12);
    const tau = mode === 'drift' ? positive(settings.driftSettleTimeConstantS, baseTau * 2.5) : baseTau;
    const floor = (mode === 'drift' ? 0.5 : 1) * positive(settings.settleFloorAccel, 1.5);
    const scale = Math.min(clampNumber(finite(input.coastAssistScale, 1), 0, 1), earnedAssistScale) * overCapScale;
    forward = settleAxis(localVelocity.forward, tau, floor, scale);
    lateral = settleAxis(localVelocity.lateral, tau, floor, scale);
    reason = 'neutral-counterthrust';
  } else {
    const lateralFraction = (mode === 'drift'
      ? positive(settings.lateralKillFraction, 0.3) * 0.35
      : positive(settings.lateralKillFraction, 0.3)) * earnedAssistScale * overCapScale;
    lateral = -localVelocity.lateral / Math.max(0.25, positive(settings.stopHorizonS, 2.8)) * lateralFraction;

    // A tiny commanded-axis damper suppresses numerical chatter while preserving
    // the core maneuver: rotate the nose while momentum keeps carrying the ship.
    const axisDamping = positive(settings.commandedAxisDamping, 0.06) * earnedAssistScale * overCapScale;
    if (Math.abs(input.throttle) <= deadInput) forward = -localVelocity.forward * axisDamping;
    reason = 'slip-assist';
  }

  const deadSpeed = positive(settings.deadSpeed, 0.18);
  if (Math.abs(localVelocity.forward) < deadSpeed && Math.abs(input.throttle) <= deadInput) forward = 0;
  if (Math.abs(localVelocity.lateral) < deadSpeed && Math.abs(input.strafe) <= deadInput) lateral = 0;

  const local = _assistScratch.local;
  local.forward = clampNumber(finite(forward, 0), -limits.reverse, limits.forward);
  local.lateral = clampNumber(finite(lateral, 0), -limits.strafe, limits.strafe);
  _assistScratch.reason = reason;
  return _assistScratch;
}

/**
 * Velocity-vectoring assist — see VELOCITY_VECTORING_DEFAULTS. Returns null when the packet did
 * not opt in (no telemetry key, byte-identical results), otherwise a record that is `active` when
 * the assist holds authority this tick. The force is the exact acceleration that rotates the
 * current velocity by `deltaRad` over `dt`: a pure rotation, so speed is untouched and the physics
 * owner's thrust-only cap never has to trim it. The rate is the hull's max yaw times the speed-
 * scheduled fraction (VELOCITY_VECTORING_DEFAULTS), scaled by how much of its nominal forward
 * authority the drive has this tick (`limits.forward / nominalForward`), so hull identity comes
 * from the hull's yaw and a cold or degraded drive still vectors as little as it pushes. The
 * legacy absolute-rate variant keeps the old bound, |R(δ)v − v| / dt <= limits.forward.
 */
function velocityVectoringAcceleration(body, input, profile, limits, governor, dt, nominalForward = 0) {
  const tuning = input.velocityVectoring;
  if (!tuning) return null;
  const settings = profile.assist || {};
  const deadInput = positive(settings.deadInput, 0.025);
  if (input.assistMode !== 'assisted') return vectoringIdle('mode');
  if (input.brake) return vectoringIdle('brake');
  // Vectored MAIN thrust: no main-drive command, no vectoring. Coast-and-yaw (the flip), pure
  // strafe and the pilot brake keep their existing meaning.
  if (!(input.throttle > deadInput)) return vectoringIdle('no-throttle');
  const speed = body.speed;
  if (!(speed > positive(settings.deadSpeed, 0.18))) return vectoringIdle('dead-speed');
  // The governed cap is only the rate schedule's reference: boost raises it, and an engaged
  // travel burn raises it further (the burn cap IS the reference while it is on). Overspeed —
  // from the ship's own boost/dash or an external sling — is NOT a release: a pure rotation can
  // never spend the speed that made it. Earned momentum is likewise not muted here — muting a
  // speed-preserving steer only reintroduces the switch-on/switch-off boundary the pilot feels.
  let cap = positive(profile.combatSpeed, 0) * (input.boost ? positive(profile.boostSpeedMult, 1.55) : 1);
  if (governor && governor.travel && governor.travel.state === 'engaged') {
    cap = Math.max(cap, finite(governor.cap, 0));
  }
  if (!(cap > 0)) return vectoringIdle('no-cap');
  // The command is the nose offset by the strafe, so W+D bends the path toward the strafe side
  // instead of the assist fighting the slide the pilot asked for.
  const commandHeading = body.rot + Math.atan2(input.strafe, input.throttle)
    + poweredTurnLead(body, input, profile, dt);
  const error = wrapAngle(commandHeading - Math.atan2(body.vel.z, body.vel.x));
  const absError = Math.abs(error);
  const alignScale = 1 - smoothstep(tuning.fadeStartRad, tuning.fadeEndRad, absError);
  const legacy = tuning.rateLowRadS != null || tuning.rateCapRadS != null;
  const rate = (legacy
    ? lerp(nonNegative(tuning.rateLowRadS, 0), nonNegative(tuning.rateCapRadS, 0), clampNumber(speed / cap, 0, 1))
    : vectoringYawFracRate(speed, profile, tuning, limits, nominalForward, cap, dt)) * alignScale;
  if (!(rate > 0)) return vectoringIdle('faded');
  const requested = Math.min(absError, rate * dt);
  const authority = positive(limits && limits.forward, 0);
  const maxDelta = legacy ? 2 * Math.asin(clampNumber(authority * dt / (2 * speed), 0, 1)) : requested;
  const delta = Math.min(requested, maxDelta);
  const signed = error < 0 ? -delta : delta;
  const c = Math.cos(signed);
  const s = Math.sin(signed);
  const vx = body.vel.x;
  const vz = body.vel.z;
  const ax = (c * vx - s * vz - vx) / dt;
  const az = (s * vx + c * vz - vz) / dt;
  return {
    active: true,
    reason: 'vectoring',
    rateRadS: rate,
    errorRad: error,
    deltaRad: signed,
    saturated: delta < requested - EPS,
    accel: Math.hypot(ax, az),
    ax,
    az,
  };
}

/**
 * SF-2b (#3) path turn rate, rad/s: hull max yaw x the speed-scheduled fraction (rest -> cruise at
 * the combat cap -> boost at the boost cap), constant lateral acceleration above the boost cap,
 * scaled by the drive's share of its nominal forward authority.
 */
function vectoringYawFracRate(speed, profile, tuning, limits, nominalForward, cap, dt) {
  const maxYaw = positive(profile.maxYawRate, 2.5);
  const combat = positive(profile.combatSpeed, 0);
  const boostCap = combat * Math.max(1, positive(profile.boostSpeedMult, 1.55));
  const rest = nonNegative(tuning.restYawFrac, VELOCITY_VECTORING_DEFAULTS.restYawFrac);
  const cruise = nonNegative(tuning.cruiseYawFrac, VELOCITY_VECTORING_DEFAULTS.cruiseYawFrac);
  const boost = nonNegative(tuning.boostYawFrac, VELOCITY_VECTORING_DEFAULTS.boostYawFrac);
  let frac;
  if (speed <= combat) frac = lerp(rest, cruise, clampNumber(speed / combat, 0, 1));
  else if (speed <= boostCap) frac = lerp(cruise, boost, clampNumber((speed - combat) / (boostCap - combat), 0, 1));
  else frac = boost * boostCap / speed;
  const drive = nominalForward > 0 ? clampNumber(positive(limits && limits.forward, 0) / nominalForward, 0, 1) : 1;
  const authority = positive(limits && limits.forward, 0);
  const grip = nonNegative(tuning.gripMult, VELOCITY_VECTORING_DEFAULTS.gripMult) * authority;
  const free = maxYaw * frac * drive;
  // Under boost the grip does not thin with speed, so the path comes round about as fast as it does at cruise.
  const rate = grip > 0 ? Math.min(free, grip / Math.max(cap > combat ? Math.min(speed, combat) : speed, 1)) : free;
  if (tuning.legacyFloor === false) return rate;
  // The pre-#3 rate this hull had, so the fractions only ever raise a turn (see legacyFloor).
  const legacy = Math.min(
    lerp(LEGACY_VECTORING_RATE_LOW_RAD_S, LEGACY_VECTORING_RATE_CAP_RAD_S, clampNumber(speed / cap, 0, 1)),
    2 * Math.asin(clampNumber(authority * dt / (2 * speed), 0, 1)) / dt);
  return Math.max(rate, legacy);
}

function vectoringIdle(reason) {
  return { active: false, reason, rateRadS: 0, errorRad: 0, deltaRad: 0, saturated: false, accel: 0, ax: 0, az: 0 };
}

/**
 * Coordinated-turn lead bound — how fast the nose may rotate once it already leads the path.
 *
 * The vectoring assist rotates the velocity vector at a bounded rate, but nothing stopped the yaw
 * controller from spinning the nose far faster, so a held turn parked the hull dozens of degrees
 * off its own trail. With the packet opted into vectoring (identical gates to
 * velocityVectoringAcceleration), this returns the signed nose-vs-path slip — the hull against
 * the trail the player sees, not the strafe-offset command — and pathFollowRate, the signed
 * rate the full applied acceleration (thrust, assists, drag, vectoring) bends the velocity this
 * tick. The assist still steers its force toward nose + atan2(strafe, throttle), so a deliberate
 * Q/E or helm slide still bends the path. computeYawControl eases same-sign yaw onto
 * pathFollowRate as the nose approaches VECTORING_SLIP_LEAD_RAD, then holds it there; excess
 * lead is pulled back. Turning back toward the path is always free, and a zero turn is not
 * given yaw the pilot did not ask for. The vectoring weld releases at |slip| >= 90 deg so a
 * deliberate flip still swings the nose; the wider unvectored cruise governor holds its
 * 90-degree lead allowance instead, so held thrust cannot point backwards and retro-burn the
 * ship to a stop. Overspeed does not release it either: the bound only limits a yaw command and
 * spends no speed, and pathFollowRate is measured from the real applied accel — so a boost or
 * dash that crosses its own cap keeps the same welded arc instead of snapping the nose free.
 * Without vectoring, the cruise governor uses the same physical path-follow rate with a wider
 * 90-degree lead allowance: no extra force, just a held turn that cannot repeatedly retro-burn.
 */
function assistedTurnBound(body, input, profile, accel, dt) {
  // Aim-steered turns (pad twin-stick right stick): thrust never slows the turn.
  if (input.aimSteered === true) return null;
  // OVH-07 Orbit-Fire: a pilot orbiting latched to an ANCHOR must keep their nose off the tangent —
  // the cruise governor would otherwise force them back onto it and the gimbal could never bear.
  if (input.anchoredOrbit === true) return null;
  const tuning = input.velocityVectoring;
  if (!tuning && !input.unvectoredCruiseSteering) return null;
  const settings = profile.assist || {};
  const deadInput = positive(settings.deadInput, 0.025);
  if (input.assistMode !== 'assisted') return null;
  if (input.brake) return null;
  if (!(input.throttle > deadInput)) return null;
  const speed = body.speed;
  if (!(speed > positive(settings.deadSpeed, 0.18))) return null;
  // The unvectored assisted cruise governor applies at every speed above the dead band. It used
  // to wait for the closing-speed window near combat cruise, but a held W+A from rest crossed
  // 90 degrees of slip before that window and thrust pointed backwards — the ship could never
  // reach the window it was waiting for. The bound adds no vectoring force; it only keeps the
  // nose from leading past the physical path-follow rate.
  if (!tuning) {
    const cap = positive(profile.combatSpeed, profile.family === DRIVE_FAMILIES.GRAVIMETRIC ? positive(profile.maxSpeed, 0) : 0);
    if (!(cap > 0)) return null;
  }
  const pathHeading = Math.atan2(body.vel.z, body.vel.x);
  const slip = wrapAngle(body.rot - pathHeading);
  // SF-2b (#3): with the vectoring assist on, the bound measures the command the assist steers
  // toward (nose + the Q/E strafe offset) against the trail. Without Q/E that is the hull itself.
  const boundSlip = tuning && COMMAND_SLIP_BOUND && input.strafe
    ? wrapAngle(body.rot + Math.atan2(input.strafe, input.throttle) - pathHeading)
    : slip;
  // A deliberate flip still has to swing the nose: the vectoring weld releases at 90 degrees.
  // The unvectored cruise governor does NOT release there — that release let a held W+A cross 90
  // degrees and turn full thrust backwards, producing the repeated retro-burn stop. It keeps the
  // bound at the 90-degree lead allowance instead; same-sign yaw is pulled back, turning toward
  // the path stays free, and raw/assist-off modes are unchanged.
  if (tuning && Math.abs(boundSlip) >= Math.PI / 2) return null;
  // pathFollowRate = this tick's achievable velocity rotation: the signed rate the combined
  // applied acceleration (thrust, assists, drag, vectoring) already bends the velocity vector.
  // Measuring the real applied accel — not an authority estimate — keeps the bound honest at
  // the cap, where the servo holds thrust near zero and a fixed estimate would still let the
  // nose outrun the path.
  const pathFollowRate = dt > EPS
    ? wrapAngle(Math.atan2(body.vel.z + finite(accel && accel.z, 0) * dt, body.vel.x + finite(accel && accel.x, 0) * dt)
      - pathHeading) / dt
    : 0;
  // Scratch return: the only caller (computeYawControl, same solve) reads these
  // fields synchronously; the bound is never stored on telemetry or the result.
  const bound = _turnBoundScratch;
  bound.slip = slip;
  bound.boundSlip = boundSlip;
  bound.pathFollowRate = pathFollowRate;
  bound.leadRad = tuning
    ? lerp(VECTORING_SLIP_LEAD_RAD, positive(profile.slipLeadRad, VECTORING_SLIP_LEAD_FAST_RAD),
      clampNumber(speed / positive(profile.combatSpeed, 200), 0, 1))
    : Math.PI / 2;
  return bound;
}
const _turnBoundScratch = { slip: 0, boundSlip: 0, pathFollowRate: 0, leadRad: 0 };

/** `true` selects the band defaults without allocating; an object overrides individual keys. */
function normalizeVelocityVectoring(raw, out = null) {
  if (!raw) return null;
  if (raw === true || typeof raw !== 'object') return VELOCITY_VECTORING_DEFAULTS;
  const d = VELOCITY_VECTORING_DEFAULTS;
  const o = out || {};
  o.restYawFrac = nonNegative(raw.restYawFrac, d.restYawFrac);
  o.cruiseYawFrac = nonNegative(raw.cruiseYawFrac, d.cruiseYawFrac);
  o.boostYawFrac = nonNegative(raw.boostYawFrac, d.boostYawFrac);
  o.gripMult = nonNegative(raw.gripMult, d.gripMult);
  o.legacyFloor = raw.legacyFloor === undefined ? d.legacyFloor : raw.legacyFloor !== false;
  o.rateLowRadS = nonNegative(raw.rateLowRadS, d.rateLowRadS);
  o.rateCapRadS = nonNegative(raw.rateCapRadS, d.rateCapRadS);
  o.fadeStartRad = clampNumber(finite(raw.fadeStartRad, d.fadeStartRad), 0, Math.PI);
  o.fadeEndRad = clampNumber(finite(raw.fadeEndRad, d.fadeEndRad), 0, Math.PI);
  return o;
}

/**
 * Coast helm: idle main drive frees RCS for a ~20% yaw authority bump.
 * Gated on throttle only — strafe is RCS and must not cancel the flip bonus, and boost must not
 * either: boost is a translational modifier, so the same coast-turn holds the same yaw authority
 * whether the burn is lit or the tank is dry.
 */
function coastHelmYawMultiplier(input, profile) {
  // Aim-steered turns get the coast-helm authority whether or not the drive is lit, so holding W
  // never makes the nose slower (ruling 2026-11-20).
  if (input.aimSteered === true) return COAST_HELM_YAW_MULT;
  const dead = positive(profile.assist && profile.assist.deadInput, 0.025);
  if (Math.abs(finite(input.throttle, 0)) > dead) return 1;
  return COAST_HELM_YAW_MULT;
}

const _yaw = { targetYawRate: 0, angularAcceleration: 0, coastHelm: false, leadBounded: false };
function yawResponse(rate, acceleration, coast, bounded = false) {
  _yaw.targetYawRate = rate;
  _yaw.angularAcceleration = acceleration;
  _yaw.coastHelm = coast;
  _yaw.leadBounded = bounded;
  return _yaw;
}

function computeYawControl(body, input, profile, dt, turnBound = null) {
  const mode = input.assistMode;
  const turn = clampNumber(finite(input.turn, 0), -1, 1);
  const orbitYawRate = input.orbitYawRate;
  if (mode === 'newtonian' && orbitYawRate == null && Math.abs(turn) < 0.001) {
    return yawResponse(body.angVel, 0, false);
  }
  const helm = coastHelmYawMultiplier(input, profile);
  const baseYaw = positive(profile.maxYawRate, 2.5);
  const maxYaw = baseYaw * helm;
  // The Line already specifies a physical yaw rate. The helm multiplier still applies to
  // torque authority, while the target rate stays matched to the swing.
  let targetYawRate = orbitYawRate == null ? turn * maxYaw
    : clampNumber(orbitYawRate, -ORBIT_LINE_YAW_LOCK.absoluteYawCap, ORBIT_LINE_YAW_LOCK.absoluteYawCap);
  let leadBounded = false;
  // Nose-vs-path lead. Same-sign yaw eases from full rate at zero slip onto the rate the path
  // is actually turning, and caps there. Excess lead is pulled back. Opposite-sign yaw (turning
  // back onto the trail) is never clamped, and a zero turn adds nothing — helm aim stays put.
  const boundSlip = turnBound ? (turnBound.boundSlip != null ? turnBound.boundSlip : turnBound.slip) : 0;
  if (turnBound && targetYawRate !== 0 && Math.sign(targetYawRate) === Math.sign(boundSlip)) {
    const absSlip = Math.abs(boundSlip);
    const leadRad = turnBound.leadRad;
    let bound = targetYawRate;
    if (absSlip >= leadRad) {
      const correction = VECTORING_EXCESS_SLIP_GAIN * (absSlip - leadRad);
      bound = boundSlip > 0
        ? Math.min(targetYawRate, turnBound.pathFollowRate - correction)
        : Math.max(targetYawRate, turnBound.pathFollowRate + correction);
    } else {
      const blend = smoothstep(0, leadRad, absSlip);
      const eased = targetYawRate + (turnBound.pathFollowRate - targetYawRate) * blend;
      bound = boundSlip > 0 ? Math.min(targetYawRate, eased) : Math.max(targetYawRate, eased);
    }
    if (bound !== targetYawRate) {
      targetYawRate = clampNumber(bound, -Math.abs(maxYaw), Math.abs(maxYaw));
      leadBounded = true;
    }
  }
  const error = targetYawRate - body.angVel;
  const accelerating = Math.abs(targetYawRate) > Math.abs(body.angVel) && Math.sign(targetYawRate) === Math.sign(error);
  const maxAlpha = (accelerating
    ? positive(profile.yawAccel, 8) * helm
    : positive(profile.yawBrake, positive(profile.yawAccel, 8) * 1.4) * helm) * channelScale('yaw');
  const angularAcceleration = clampNumber(error / Math.max(dt, 1 / 120), -maxAlpha, maxAlpha);
  return yawResponse(targetYawRate, angularAcceleration, helm > 1, leadBounded);
}

function computeHeadingControl(body, desiredHeading, profile, dt, input = null) {
  const helm = input ? coastHelmYawMultiplier(input, profile) : COAST_HELM_YAW_MULT;
  const error = wrapAngle(desiredHeading - body.rot);
  const maxRate = positive(profile.maxYawRate, 2) * helm;
  const targetYawRate = clampNumber(error * 3.8, -maxRate, maxRate);
  const rateError = targetYawRate - body.angVel;
  const yawScale = channelScale('yaw');
  const angularAcceleration = clampNumber(
    rateError / Math.max(dt, 1 / 120),
    -positive(profile.yawBrake, 9) * helm * yawScale,
    positive(profile.yawAccel, 7) * helm * yawScale
  );
  return yawResponse(targetYawRate, angularAcceleration, helm > 1);
}

// These records are private to the synchronous step. The brake limits
// can be active alongside boosted thrust, so the two must stay independent.
const _driveLimits = { forward: 0, reverse: 0, strafe: 0 };
const _brakeLimits = { forward: 0, reverse: 0, strafe: 0 };
function reactionLimitsUnscaled(profile, boostMult, out = {}) {
  const main = positive(profile.mainAccel, 40);
  out.forward = main * positive(boostMult, 1);
  out.reverse = positive(profile.reverseAccel, main * 0.5);
  out.strafe = positive(profile.strafeAccel, main * 0.45);
  return out;
}

function reactionLimits(profile, boostMult, out = _driveLimits) {
  return scaleTranslationLimits(reactionLimitsUnscaled(profile, boostMult, out));
}

function manualThrustLocal(input, limits, profile, out = {}) {
  let throttle = input.throttle;
  let strafe = input.strafe;

  if (input.brake) {
    // The brake servo owns both axes. Suppress commands outside the stick
    // dead zone so reverse and counterthrust cannot fight at low speed.
    const deadInput = positive(profile.assist?.deadInput, 0.025);
    if (Math.abs(throttle) > deadInput) throttle = 0;
    if (Math.abs(strafe) > deadInput) strafe = 0;
  }

  out.forward = throttle >= 0 ? throttle * limits.forward : throttle * limits.reverse;
  out.lateral = strafe * limits.strafe;
  return out;
}

function reactionBrakeLimits(profile) {
  return scaleTranslationLimits(unscaledBrakeLimits(profile, _brakeLimits));
}

function unscaledBrakeLimits(profile, out) {
  const base = reactionLimitsUnscaled(profile, 1, out);
  const assist = profile.assist || {};
  // base.forward is exactly positive(mainAccel, 40) * 1 just written above.
  const main = base.forward;
  const brake = positive(profile.brakeAccel, Math.max(base.reverse, main * positive(assist.pilotBrakeAccelMult, 1.35)));
  const lateral = positive(profile.brakeStrafeAccel, Math.max(base.strafe, brake * positive(assist.pilotBrakeLateralFraction, 0.85)));
  base.forward = Math.max(base.forward, brake);
  base.reverse = brake;
  base.strafe = lateral;
  return base;
}

function clampLocalInto(forward, lateral, limits, out) {
  out.forward = clampNumber(finite(forward, 0), -limits.reverse, limits.forward);
  out.lateral = clampNumber(finite(lateral, 0), -limits.strafe, limits.strafe);
  return out;
}

function environmentalDragAcceleration(body, environment, out = {}) {
  const density = Math.max(0, finite(environment.particulateDensity, 0));
  const speed = density > 0 ? body.speed : 0;
  if (!(speed > EPS)) {
    out.x = 0; out.z = 0;
    return out;
  }
  const coeff = Math.max(0, finite(environment.dragCoefficient, 0.00002));
  // This is an environmental hazard term, not universal "space resistance".
  // It is intentionally capped so an authored nebula cannot create a one-tick NaN.
  const magnitude = Math.min(120, coeff * density * speed * speed / Math.max(1, body.mass));
  const scale = -magnitude / speed;
  out.x = finite(body.vel.x) * scale;
  out.z = finite(body.vel.z) * scale;
  return out;
}

// Price the actual thrust before any free vectoring. Charge the saved drive
// and publish signed ship deltas from those same values, once per live step.
function settleDrive(profile, input, acceleration, dt, boosting = input.boost, idle = 0, charging = false, pulseEvent = null) {
  const resources = profile.resources || EMPTY_SETTINGS;
  const a = length2(acceleration);
  const boostHeat = boosting ? positive(resources.boostHeatMult, 1) : 1;
  const idleCost = idle * dt;
  let energy = Math.max(0, idleCost + a * positive(resources.energyPerAccel, 0) * dt);
  let heat = Math.max(0, a * positive(resources.heatPerAccel, 0) * boostHeat * dt);
  const fuel = Math.max(0, idleCost + a * positive(resources.fuelPerAccel, 0) * dt);
  if (charging) {
    energy += positive(resources.energyPerChargeS, 0) * dt;
    heat += positive(resources.heatPerChargeS, 0) * dt;
  }
  if (pulseEvent?.deltaV > 0) heat += positive(resources.heatPerPulse, 0);

  const runtime = stepResult.runtime;
  runtime.heat = Math.max(0, runtime.heat + heat - positive(resources.coolingPerS, 0) * dt);
  runtime.energySpent += energy;
  runtime.fuelSpent += fuel;
  const delta = stepResult.resourceDelta ||= {};
  delta.energy = -finite(energy);
  delta.heat = finite(heat);
  delta.fuel = -finite(fuel);

  const events = stepResult.events ||= [];
  events.length = 0;
  if (!!input.boost !== runtime.boosting) {
    runtime.boosting = !!input.boost;
    events.push({ type: input.boost ? 'propulsion:boostStart' : 'propulsion:boostStop', driveId: profile.id });
  }
  if (pulseEvent) events.push(pulseEvent);
}

function writeAssist(telemetry, local) {
  const saved = telemetry.assistLocal || (telemetry.assistLocal = {});
  saved.forward = local.forward;
  saved.lateral = local.lateral;
}

function makeResult(body, profile, input, acceleration, angularAcceleration, impulse, maxSpeed, preset) {
  const result = stepResult;
  const force = result.force || (result.force = {});
  const torque = result.torque || (result.torque = {});
  const t = result.telemetry;
  const accelerationOut = t.acceleration;
  accelerationOut.x = finite(acceleration.x, 0);
  accelerationOut.z = finite(acceleration.z, 0);
  t.angularAcceleration = finite(angularAcceleration, 0);
  // AI-owned helms still publish nozzle telemetry and pay the drive costs.
  force.x = stepManeuverOwned ? 0 : accelerationOut.x * body.mass;
  force.y = 0;
  force.z = stepManeuverOwned ? 0 : accelerationOut.z * body.mass;
  torque.x = 0;
  torque.y = stepManeuverOwned ? 0 : t.angularAcceleration * body.inertia;
  torque.z = 0;
  result.schemaVersion = PROPULSION_RUNTIME_SCHEMA_VERSION;
  result.driveId = profile.id; result.family = profile.family; result.impulse = impulse;
  result.maxSpeed = finiteOrInfinity(maxSpeed);
  t.family = profile.family; t.driveId = profile.id; t.assistMode = input.assistMode;
  t.force = force; t.torque = torque;
  t.speed = body.speed;
  t.forwardSpeed = body.localVelocity.forward;
  t.lateralSpeed = body.localVelocity.lateral;
  // Travel telemetry follows the governor, including an interrupted burn.
  const advanced = t.governor && t.governor.travel;
  const drive = input.travelDrive;
  // Prefer the governor's advanced values when it ran this tick; otherwise report the carried
  // input state and the drive's static ceiling, so the readout stays truthful rather than absent.
  t.travelDrive = advanced ? advanced.state : drive ? drive.state : 'off';
  t.travelCap = advanced ? advanced.cap : Math.max(0, finite(drive?.cap, 0));
  t.travelCeiling = advanced ? advanced.ceiling : preset?.ceiling ?? travelCeiling(profile);
  return result;
}

function idleResult(body, profile, input) {
  // A zero-dt sample clears prior outputs without advancing clocks or boost edges.
  stepResult.telemetry.driveState = 'idle';
  (stepResult.events ||= []).length = 0;
  stepResult.force ||= {};
  stepResult.torque ||= {};
  const delta = stepResult.resourceDelta ||= {};
  delta.energy = -0;
  delta.heat = 0;
  delta.fuel = -0;
  return makeResult(body, profile, input, _idleAccel, 0, null, finiteOrInfinity(profile.solverSpeedLimit));
}

export function createPropulsionRuntime(profileLike = {}) {
  const profile = normalizeProfile(profileLike);
  return normalizeRuntime(null, profile);
}

// Retained scratch packet for stepPropulsion's per-call normalization. The kernel is synchronous
// and non-reentrant, and no step retains the normalized body/input/environment — every
// step copies values into its retained result before the next call — so the
// packet is rewritten in place instead of allocating ~10 objects per craft tick.
// `createPropulsionRuntime` deliberately keeps the allocating (out=null) path: callers retain
// and mutate its return across ticks.
const _packetBodyVel = { x: 0, z: 0 };
const _packetBody = { vel: _packetBodyVel, rot: 0, angVel: 0, mass: 1, inertia: 1 };
const _packetTravelDrive = { state: 'off', cap: 0, ceiling: 0, rampRate: 0, rampMult: 1, disrupted: false };
const _packetVelocityVectoring = {
  restYawFrac: 0, cruiseYawFrac: 0, boostYawFrac: 0, legacyFloor: true, rateLowRadS: null, rateCapRadS: null, fadeStartRad: 0, fadeEndRad: 0,
};
const _packetInputSubs = { travelDrive: _packetTravelDrive, velocityVectoring: _packetVelocityVectoring };
const _packetInput = {
  throttle: 0, strafe: 0, turn: 0, boost: false, brake: false,
  boostReleased: false, physicsEarnedMomentum: false,
  earnedMomentumDecayTauS: 6, earnedMomentumAssistScale: 1, coastAssistScale: 1,
  assistMode: 'assisted', travelDrive: _packetTravelDrive, velocityVectoring: null,
};
const EMPTY_SETTINGS = Object.freeze({});
const _travelBurn = { state: 'off', cap: 0, ceiling: 0, ramping: false, physicsEarnedMomentum: false, disrupted: false };
// Shared fallback for the env field direction — normalize paths read it, never mutate it.
const FIELD_DIRECTION_DEFAULT = Object.freeze({ x: 1, z: 0 });

function normalizeRuntime(runtime, profile, out = null) {
  const r = runtime && typeof runtime === 'object' ? runtime : EMPTY_SETTINGS;
  const o = out || {};
  o.schemaVersion = PROPULSION_RUNTIME_SCHEMA_VERSION;
  o.family = profile.family;
  o.heat = Math.max(0, finite(r.heat, 0));
  o.energySpent = Math.max(0, finite(r.energySpent, 0));
  o.fuelSpent = Math.max(0, finite(r.fuelSpent, 0));
  o.boosting = !!r.boosting;
  o.chargeS = Math.max(0, finite(r.chargeS, 0));
  o.pulseCooldownS = Math.max(0, finite(r.pulseCooldownS, 0));
  o.autoFlipBurn = !!r.autoFlipBurn;
  o.spool = clampNumber(finite(r.spool, 0), 0, 1);
  o.deployed = clampNumber(finite(r.deployed, 0), 0, 1);
  return o;
}

function normalizeBody(body = {}, out = null, heading = body.rot, load = body) {
  const mass = positive(load.mass, 1);
  const o = out || {};
  const vel = o.vel || (o.vel = {});
  vel.x = finite(body.vel?.x);
  vel.z = finite(body.vel?.z);
  // All drive families, assist, braking and telemetry share the same
  // normalized pose. Only scalar values escape the borrowed step packet.
  o.rot = wrapAngle(heading);
  const axes = o.axes || (o.axes = {});
  axes.fx = axes.rz = Math.cos(o.rot);
  axes.fz = Math.sin(o.rot);
  axes.rx = -axes.fz;
  o.localVelocity = worldToLocal(vel, axes, o.localVelocity);
  o.speed = Math.hypot(vel.x, vel.z);
  o.angVel = finite(body.angVel, 0);
  o.mass = mass;
  o.inertia = positive(load.inertia, Math.max(1, mass));
  return o;
}

export function rendezvousCommand(value) {
  return value && Number.isFinite(value.velocity?.x) && Number.isFinite(value.velocity?.z)
    && Number.isFinite(value.heading) ? value : null;
}

function normalizeInput(input = {}, out = null, subs = null) {
  const o = out || {};
  o.rendezvous = rendezvousCommand(input.rendezvous);
  o.throttle = clampNumber(finite(input.throttle ?? input.moveZ, 0), -1, 1);
  o.strafe = clampNumber(finite(input.strafe ?? input.moveX, 0), -1, 1);
  o.turn = clampNumber(finite(input.turn ?? input.turnIntent, 0), -1, 1);
  o.boost = !!input.boost;
  o.brake = !!input.brake;
  o.manualReverse = input.manualReverse === true;
  o.boostReleased = !!input.boostReleased;
  o.physicsEarnedMomentum = !!input.physicsEarnedMomentum;
  o.earnedMomentumDecayTauS = positive(input.earnedMomentumDecayTauS, 6);
  o.earnedMomentumAssistScale = clampNumber(finite(input.earnedMomentumAssistScale, 1), 0, 1);
  o.coastAssistScale = clampNumber(finite(input.coastAssistScale, 1), 0, 1);
  o.assistMode = normalizeAssistMode(input.assistMode || input.flightMode);
  // Travel lives on the input and telemetry, outside the saved runtime.
  o.travelDrive = normalizeTravelDrive(input.travelDrive, subs && subs.travelDrive);
  o.velocityVectoring = normalizeVelocityVectoring(input.velocityVectoring, subs && subs.velocityVectoring);
  o.unvectoredCruiseSteering = input.unvectoredCruiseSteering === true;
  o.anchoredOrbit = input.anchoredOrbit === true;
  // Aim-steered (pad twin-stick): thrust never slows the turn (listed here so the rebuilt
  // packet keeps it).
  o.aimSteered = input.aimSteered === true;
  o.orbitDrive = input.orbitDrive || null;
  // Pilot only (flightV3.stepBoostLoan): speed a boost builds on, and how far the engine has built up.
  o.boostFrom = finite(input.boostFrom, 0);
  o.driveShare = clampNumber(finite(input.driveShare, 1), 0, 1);
  o.orbitYawRate = Number.isFinite(input.orbitYawRate) ? input.orbitYawRate : null;
  // World heading the reaction drive pushes along when it is not the nose.
  o.thrustHeading = Number.isFinite(input.thrustHeading) ? input.thrustHeading : null;
  return o;
}

function nonNegative(value, fallback) { return Number.isFinite(value) && value >= 0 ? value : fallback; }

function normalizeAssistMode(mode) {
  return FLIGHT_ASSIST_MODES.includes(mode) ? mode : 'assisted';
}

function worldToLocal(v, axes, out = {}) {
  out.forward = v.x * axes.fx + v.z * axes.fz;
  out.lateral = v.x * axes.rx + v.z * axes.rz;
  return out;
}

function localToWorld(local, axes, out = {}) {
  out.x = axes.fx * finite(local.forward, 0) + axes.rx * finite(local.lateral, 0);
  out.z = axes.fz * finite(local.forward, 0) + axes.rz * finite(local.lateral, 0);
  return out;
}

function add2(a, b, out = {}) {
  out.x = finite(a && a.x) + finite(b && b.x);
  out.z = finite(a && a.z) + finite(b && b.z);
  return out;
}
function scale2(v, s, out = {}) {
  out.x = finite(v && v.x) * s;
  out.z = finite(v && v.z) * s;
  return out;
}
function dot2(a, b) { return finite(a && a.x) * finite(b && b.x) + finite(a && a.z) * finite(b && b.z); }
function length2(v) { return Math.hypot(finite(v && v.x), finite(v && v.z)); }

function normalize2Into(v, fallback, out) {
  const x = finite(v && v.x, fallback.x);
  const z = finite(v && v.z, fallback.z);
  const len = Math.hypot(x, z);
  if (len > EPS) { out.x = x / len; out.z = z / len; }
  else { out.x = fallback.x; out.z = fallback.z; }
  return out;
}

function clampMagnitude(v, max, out = {}) {
  const length = length2(v);
  if (!(length > max) || !(length > EPS)) {
    out.x = finite(v.x);
    out.z = finite(v.z);
    return out;
  }
  return scale2(v, max / length, out);
}

function wrapAngle(value) {
  if (Number.isFinite(value) && value > -Math.PI && value <= Math.PI) return value;
  let v = finite(value, 0) % TAU;
  if (v <= -Math.PI) v += TAU;
  if (v > Math.PI) v -= TAU;
  return v;
}

function approach(current, target, maxDelta) {
  const delta = target - current;
  if (Math.abs(delta) <= Math.abs(maxDelta)) return target;
  return current + Math.sign(delta) * Math.abs(maxDelta);
}

function lerp(a, b, t) { return a + (b - a) * clampNumber(t, 0, 1); }
function smoothstep(edge0, edge1, x) {
  if (!(edge1 > edge0)) return x >= edge1 ? 1 : 0;
  const t = clampNumber((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}
function finiteOrInfinity(value) { return Number.isFinite(value) ? value : Number.POSITIVE_INFINITY; }
