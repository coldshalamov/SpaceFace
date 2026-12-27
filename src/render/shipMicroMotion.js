// SpaceFace — Ship micro-motion, mechanical articulation, and physical reaction presentation system.
//
// Solves visual stiffness across combat, flight, and environmental interactions:
//   1. Weapon Fire Mechanical Recoil: Hull kicks backward along local -X on firing, scaled by
//      gun family, on a closed-form critically damped return paced by hull mass.
//   2. Weapon Barrel Recoil Stroke: Individual weapon barrels visibly stroke backward on the ship
//      mesh when their hardpoint discharges: compress, short hold, mechanical return along the
//      axis the gun fired on. Another shot starts from wherever the barrel is.
//   3. Dynamic Turret Target Tracking: Articulated weapon heads smoothly traverse toward active
//      targets with realistic mechanical angular velocity, then park on a watch angle and stop.
//   4. Weapon Cooling Fins Blackbody Glow: Radiator fins transition from black to cherry-red,
//      fiery orange, and incandescent white heat as weapons fire, cooling with convective dissipation.
//   5. Forced Heat Venting: Overheating ships enter rapid thermal dump with lateral steam jets.
//   6. Mining Drill Rotation: Auger bit spins rapidly when mining laser / extractor is active.
//   7. Combat Damage & Collision Flinch: When struck by projectiles or collision, the hull receives an
//      angular and positional jolt away from the impact vector, plus decaying strike shudder.
//      The shot direction is the damage receipt's approach/normal — a hit from port dents port.
//   8. Environmental Hazard Buffet: Violent atmospheric/ion turbulence injects roll/pitch jitter.
//   9. Jump Drive Spool-Up Vibration: High-frequency reactor tremor ramps with jump charge progress,
//      releasing with a dramatic warp-out forward snap and deceleration dive.
//  10. Docking Clamp Contact Clonk: Magnetic berth connection delivers a crisp mechanical contact shudder.
//  11. Flight Throttle Dynamics: speeding up squats the tail and braking loads the nose, from
//      measured acceleration along the hull. It returns to zero once the speed holds; the steady
//      thrust lean belongs to shipPitchPresentation.
//  12. Turn Bank: the hull loads into a turn and settles out of it at its own weight's pace.
//  13. Powerplant Boost Shudder: High-frequency micro-tremor conveys engine strain at peak boost.
//  14. Rest: an idle hull settles to its exact pose and stays there. Nothing bobs.
//  15. RCS Attitude Justification: Signed actuator demand resolves to Newton-correct corner-nozzle
//      firings (translation pairs, yaw diagonal couples, retro twins); the hull kicks with the push
//      and VFX renders razor-sharp white cold-gas puffs at the live nozzles.
//  16. Engine Bell Gimbal: Exhaust bells/swirl sockets steer a few degrees toward the commanded
//      thrust vector with critically damped lag, so the drive visibly aims the ship.
//  17. Boost Ignition Pop: The boost rising edge punches the hull, snaps the gimbal, and flares the
//      plume for a beat — a punchy afterburner light-off for player and NPC alike.
//  18. Death Spiral: A witnessed ship kill leaves a tumbling hulk — runaway RCS, secondary armor-seam
//      pops, then a core detonation flash — before the wreck settles to dead drift.
//  19. Materialize-on-Spawn: Ships and drones arrive — a fast scale settle with a breath of
//      overshoot — instead of popping into existence mid-frame. Player respawn rides the same ramp.
//  20. Dock Two-Beat Clamp & Undock Push: Berth contact lands a clonk, then a second, lighter
//      clamp-lock beat; undocking pushes the hull off the cradle. (The docked/undocked events carry
//      no entity id — they are player-intent events, resolved to the player hull on the next frame.)
//  21. Cloak Phase Ripple: cloak:engaged/dropped ripples the hull scale — a shimmer that reads as
//      the field washing over the ship, which previously got only an audio cue.
//  22. Massline Swing-Dash Bank: ship:swingDash rolls the hull into the arc and stretches it along
//      the swing — the slingshot finally has a body.
//  23. Subsystem Reboot Self-Test: combat:subsystemEnabled runs a short control-check — a gimbal
//      sweep and a roll rock — the way a pilot wiggles the stick after a bus comes back.
//  24. Shield-State Breath: the hull inhales when the field re-inflates (0 → up) and exhales on
//      collapse — a slow single-beat scale swell keyed off the live shield edge.
//  25. Critical-Hull List: a ship under ~28% hull carries a seeded off-axis list, periodic strain
//      coughs, and a sputtering gimbal — a dying craft reads dying before the kill lands.
//  26. Contact Kicks (Newton's third law): jettison, beacon drops, countermeasure puffs, and scan
//      discharges nudge the throwing hull forward with mass-scaled shudder; a seating clamp plate
//      (charge:stuck) jolts the host away from the attach point with a lever-arm yaw twist.
//  27. Contact Yield: a real shove shortens the hull along the push and bulges it across that
//      axis, then one elastic rebound settles it. Lights crumple; a hauler under the same
//      momentum barely flexes. Scrapes under the floor do not twitch the silhouette.
//  28. Line Haul: while a tether is taut, both ends lean toward the line and a light hull
//      stretches along it. Letting go collapses that pose and thumps the body back.
//
// PURE RENDER-ONLY PRESENTATION: Never mutates sim state, determinism-safe, zero per-frame garbage.
// Transform edits stay on position/rotation/scale. Engine-bell cooldown clones a material onto
// that bell once and writes only the clone, so a shared hull material is never tinted.
//  29. Nozzle thermal decay: sustained burn charges the bells white-hot; releasing them cools
//      through cherry to gunmetal over two seconds.
//  30. Drift slipstream demand: cutting forward thrust while sliding or yawing publishes a
//      cold-gas ribbon request the overhead presentation draws along the slide.
//  31. Break Roll (FND-PLAY-BREAK-ROLL): ship:breakRoll turns the hull a full 360° about its
//      long axis over the dodge window with a wingtip-vapour slipstream beat; a break refused
//      on cooldown (ship:breakDenied) sputters the RCS instead of rolling.
//  31. Sub-Tumble Weapon Reaction: a hit that does NOT earn a solver tumble still lands on a body.
//      The struck hull rocks (roll/pitch), the nose swings and — for the concussive family — the
//      helm visibly leaves the pilot's hands for a beat before the recovery pose claws it back.
//      Contact yield follows the delivered impulse, the drive servos flail and the bells flash
//      heat (existing hull transforms / material state), and cold-gas nozzle hardware breathes a
//      correction. `combat:tumbled` adds a precession wobble to the same child channel so a hull
//      the solver IS turning over reads as a body rolling, never a static mannequin.

import { createMotionMeshBindings, pruneMotionRecords } from './motionMeshBindings.js';
import { clamp01, clamp } from '../core/math.js';
import { stepBarrelStroke } from './weapons/barrelStroke.js';
import { resolveRcsFirings, resolveActuatorScale } from './rcsJets.js';
import { hullSettlePace, massYieldScale } from './bodyImpactCompression.js';
import {
  applyLocalMotionPose, createPoseOffsetRecord, readDrawnTurn, turnFromYaw, unprojectHullSocket, writeTurnLeft,
} from './instanceLayer/poseOffsets.js';
import { resolveFracturePose } from './vfx/wreckAftermathState.js';
import { damageLayer, KILL_HOLD_S, resolveGunHullNudge, strikeAxes } from './feel.js';
export { massYieldScale } from './bodyImpactCompression.js';
import {
  hullBankAuthorityFor,
  integrateHullBank,
  targetHullBankRad,
} from './thruster/hullBanking.js';
import { createHullRock, hullRockAtRest, resetHullRock, stepHullRock } from './hullRock.js';
import { hasWholeHulkGeometry, isPhysicsBoundWholeHulk } from '../data/wholeShipVisualIdentity.js';
import { swarmCharacterFor } from '../data/swarmCharacter.js';
import { hullClassForMass } from '../data/hullFractureSeams.js';
import { WINDUP_POSES, WINDUP_TAIL_S, windupCharge, windupPose } from './windupPose.js';
import { SEAT_LEVEL_S, wreckIsSeated } from './haulPresentation.js';
import { cloneMaterialPreservingShaderHooks } from './materialClone.js';
import { clampSlideAgainstHulls, deathSlideOffset, DEATH_SLIDE_S } from './deathSlide.js';
import { WEAPON_BY_ID } from '../data/weapons.js';
import { gunFamilyOf } from '../data/gunFamilies.js';
import { GOD_RANK_TOTAL, swarmRankTotal } from '../data/swarmRanks.js';
import {
  integrateBellHeat,
  resolveSlipstreamInto,
  sampleBellThermal,
} from '../presentation/flightOverheadMath.js';

// Quiet parked craft still paid full RCS/gimbal/bell/haul springs every closure tick.
// The settled fast path holds the exact rest pose and skips the rest.

const SETTLED_SPRING_EPS = 1e-4;
const SETTLED_SPEED_MAX = 12;

// --- Hull load response ---------------------------------------------------------------------
// Every kick is a velocity on a critically damped spring solved in closed form, so it peaks once
// at v / (e * rate), never swings past rest, and reads the same at any frame rate. Hull weight
// scales the time fed to the springs (hullSettlePace), not their rates: a heavy ship takes the
// same authored lean and is slower to load and settle.
const DT_MAX_S = 0.25;              // the renderer's own world-step ceiling
const RECOIL_RATE = 12.5;
const FLINCH_RATE = 10.8;
const IMPACT_YAW_RATE = 9.1;
const RECOIL_SHUDDER_DECAY = 14;
const FLINCH_SHUDDER_DECAY = 12;
const FLINCH_TRAVEL_DECAY = 16;
// Ceilings on the summed recoil + hit response. Loft, haul and the death slide have their own.
const HIT_ROLL_MAX = 0.28;          // rad
const HIT_PITCH_MAX = 0.20;         // rad
const HIT_TRAVEL_RADII = 0.08;      // hull radii, clamped to the next two
const HIT_TRAVEL_MIN_WU = 0.45;
const HIT_TRAVEL_MAX_WU = 1.2;
const REDUCED_HIT_SCALE = 0.3;
// The player's admitted shove already rolls and pitches the hull (shipPitchPresentation). While
// it runs this layer gives up its own roll and pitch, so one hit moves the body once.
const SHOVE_HANDOFF_RATE = 30;

// Throttle load, from acceleration along the hull. Positive pitch is nose up.
const ACCEL_FILTER_RATE = 16;       // smooths sim-step velocity edges across display rates
const ACCEL_DEADZONE = 12;          // wu/s^2
const ACCEL_FULL = 200;
const ACCEL_SQUAT_PITCH = 0.035;    // speeding up: the tail takes the load
const BRAKE_DIVE_PITCH = -0.105;    // braking: the nose takes the load
const LOAD_RATE = 10;
const LOAD_RETURN_RATE = 5;         // twice as long coming back

// The Rope bites: the hull cocks toward the anchor, catches, and eases back. Lighter turns further.
const LATCH_COCK_S = 0.07;
const LATCH_HOLD_S = 0.05;
const LATCH_EASE_S = 0.26;
const LATCH_S = LATCH_COCK_S + LATCH_HOLD_S + LATCH_EASE_S;
const LATCH_YAW = Object.freeze({ light: Math.PI / 20, medium: Math.PI / 30, heavy: Math.PI / 60 });

/** How far a hull is into its latch settle, 0..1, `t` seconds (already paced) after the Rope bit. */
export function latchSettle(t) {
  if (!(t >= 0) || t >= LATCH_S) return 0;
  if (t < LATCH_COCK_S) { const left = 1 - t / LATCH_COCK_S; return 1 - left * left; }
  if (t < LATCH_COCK_S + LATCH_HOLD_S) return 1;
  const u = 1 - (t - LATCH_COCK_S - LATCH_HOLD_S) / LATCH_EASE_S;
  return u * u * u;
}

// A live ship held by the Rope, a telekinesis box or a mass seed fights the hold: it wrenches in
// tenths of a second, like an escapement, and burns its thrusters away from you.
const SQUIRM_YAW = Math.PI / 18;
const SQUIRM_ROLL = Math.PI / 30;
const SQUIRM_PUFF_S = 0.18;

// The drawn hull never winds up further back than this from the body the guns really hit.
const WINDUP_BACK_MAX_WU = 3;
// Calls and shadowing use the same event, but no blow follows them.
const NOT_A_BLOW = new Set(['pack_call', 'pirate_stalk']);
const windupScratch = { back: 0, pitch: 0, roll: 0, yaw: 0 };

const WEAK_HULL_FRAC = 0.35;
const STRAIN_SHAKE_S = 0.04;
const STRAIN_SHAKE_RADII = 0.07;
const STRAIN_CREAK_S = 0.35;

const TURRET_PARK_YAW = 0.22;       // rad, resting spread between mounts
const turretOwner = { x: 0, y: 0, z: 0, rot: 0 };
const turretTarget = { x: 0, y: 0, z: 0, rot: 0 };
const turretLocal = { lx: 0, ly: 0, lz: 0 };

// A jump in position, a rewound clock or a long sleep ends every passing reaction.
const JUMP_FLOOR_WU = 80;
const SLEEP_GAP_S = 0.5;

// One damped step. Returns the new offset and leaves the new velocity in `springVel`.
let springVel = 0;
function dampedStep(offset, velocity, rate, dt) {
  const decay = Math.exp(-rate * dt);
  const term = velocity + rate * offset;
  springVel = (velocity - rate * term * dt) * decay;
  return (offset + term * dt) * decay;
}

// Identity for small values, flattening toward `limit`. Never clips a moving hull to a hard stop.
function softLimit(value, limit) {
  return limit * Math.tanh(value / limit);
}

function craftCosmeticSettled(rec, entity, options, speed, isBoosting) {
  if (!rec) return false;
  if (isBoosting || speed >= SETTLED_SPEED_MAX) return false;
  if (rec.inHazard || rec.jumpCharging || rec.jumpKick) return false;
  if (rec.deathSlideT >= 0 || rec.dockClampAt > 0) return false;
  if (rec.swingDashT0 >= 0 || rec.rebootT0 >= 0) return false;
  if (rec.breakRollT0 >= 0 || rec.windupT0 >= 0 || rec.setDownT0 >= 0) return false;
  if (rec.latchAt >= 0 || rec.squirm) return false;
  if (rec.materializeT0 >= 0 || rec.cloakWaveT0 >= 0 || rec.shieldBreathT0 >= 0) return false;
  if (rec.subTumbleT >= 0 || rec.strike.active) return false;
  if (rec.tumbleReadUntil > (rec.frameSim || 0) && rec.tumbleReadStart <= (rec.frameSim || 0)) return false;
  if (entity.presentation && entity.presentation.tumble
      && (entity.presentation.tumble.recovering || entity.presentation.tumble.mode === 'tumbling')) {
    return false;
  }
  if (rec.isVenting || rec.boostFlashT > 0) return false;
  if ((rec.weaponHeat || 0) > SETTLED_SPRING_EPS) return false;
  if ((rec.bellHeat || 0) >= 0.004) return false;
  if (Math.abs(rec.recoilX) > SETTLED_SPRING_EPS || Math.abs(rec.recoilVelX) > SETTLED_SPRING_EPS) return false;
  if (Math.abs(rec.recoilPitch) > SETTLED_SPRING_EPS || Math.abs(rec.recoilVelPitch) > SETTLED_SPRING_EPS) return false;
  if ((rec.recoilShudder || 0) > SETTLED_SPRING_EPS) return false;
  if (Math.abs(rec.flinchX) > SETTLED_SPRING_EPS || Math.abs(rec.flinchZ) > SETTLED_SPRING_EPS) return false;
  if (Math.abs(rec.flinchRoll) > SETTLED_SPRING_EPS || Math.abs(rec.flinchPitch) > SETTLED_SPRING_EPS) return false;
  if (Math.abs(rec.flinchVelRoll) > SETTLED_SPRING_EPS || Math.abs(rec.flinchVelPitch) > SETTLED_SPRING_EPS) return false;
  if ((rec.flinchShudder || 0) > SETTLED_SPRING_EPS) return false;
  if (Math.abs(rec.impactYaw) > SETTLED_SPRING_EPS || Math.abs(rec.impactVelYaw) > SETTLED_SPRING_EPS) return false;
  if ((rec.lineLean || 0) > SETTLED_SPRING_EPS || (rec.lineStrain || 0) > SETTLED_SPRING_EPS) return false;
  if (Math.abs(rec.accelSurge || 0) > SETTLED_SPRING_EPS || !hullRockAtRest(rec.rock)) return false;
  if (Math.abs(rec.turnBank || 0) > SETTLED_SPRING_EPS) return false;
  if ((rec.tumbleLoft || 0) > 1e-2 || Math.abs(rec.critLean) > SETTLED_SPRING_EPS) return false;
  if (Math.abs(rec.gimbalYaw || 0) > SETTLED_SPRING_EPS || Math.abs(rec.gimbalPitch || 0) > SETTLED_SPRING_EPS) return false;
  if (options && options.tetherActive
      && (entity.id === options.playerId || entity.id === options.tetherTargetId)) {
    return false;
  }
  const hullMax = Number.isFinite(entity.hullMax) && entity.hullMax > 0 ? entity.hullMax : 0;
  if (hullMax > 0 && Number.isFinite(entity.hull) && entity.hull / hullMax < CRIT_HULL_FRAC) return false;
  const frame = entity._flightFrame || null;
  const actuators = frame && frame.actuators ? frame.actuators : null;
  if (actuators) {
    const lat = Number.isFinite(actuators.lateral) ? actuators.lateral : 0;
    const yaw = Number.isFinite(actuators.yaw) ? actuators.yaw : 0;
    const main = Number.isFinite(actuators.main) ? actuators.main : 0;
    const reverse = Number.isFinite(actuators.reverse) ? actuators.reverse : 0;
    if (Math.abs(lat) > 1e-3 || Math.abs(yaw) > 1e-3 || main > 1e-3 || reverse > 1e-3) return false;
  } else {
    // No actuator block: observed-motion fallback synthesizes RCS from yaw/lat change.
    const angVel = Number.isFinite(entity.angVel) ? entity.angVel : 0;
    if (Math.abs(angVel) > 1e-3) return false;
    if (rec.prevRot != null) {
      const rot = Number.isFinite(entity.rot) ? entity.rot : 0;
      let dRot = rot - rec.prevRot;
      if (dRot > Math.PI) dRot -= Math.PI * 2;
      if (dRot < -Math.PI) dRot += Math.PI * 2;
      if (Math.abs(dRot) > 1e-4) return false;
    }
  }
  return true;
}


function wrapAngle(a) {
  let res = (a + Math.PI) % (Math.PI * 2);
  if (res < 0) res += Math.PI * 2;
  return res - Math.PI;
}

/**
 * Is the wreck mesh actually presenting a drawable layer? The renderer unsubmits the whole root
 * while a packaged-body admission is pending (authoredPending) — and attachPackagedBody also
 * hides every procedural child until the authored group lands or the fallback is restored. The
 * death spiral and materialize clocks must never elapse against a hulk that draws nothing.
 */
function wreckMeshPresenting(mesh) {
  if (!mesh || mesh.visible === false) return false;
  const state = mesh.userData && mesh.userData.authoredAssetState;
  if (state == null
      || state === 'authored'
      || state === 'authored-with-cleanup-error'
      || state === 'same-semantic-fallback'
      || state === 'procedural-settled'
      || state === 'fallback-after-error') {
    return true;
  }
  const children = mesh.children;
  return Array.isArray(children) && children.some((child) => !!(child && child.visible === true));
}

// --- Aerospace locomotion tuning (presentation judgment, not sim values) ---
const RCS_PULSE_MIN_INTENSITY = 0.22;   // below this a firing is trim, not worth a puff
const RCS_PULSE_COOLDOWN_S = 0.12;      // per-craft puff cadence while maneuvering
const RCS_PULSE_COOLDOWN_REDUCED_S = 0.22;
const RCS_OBSERVED_YAW_GAIN = 4.0;      // fallback: observed yaw accel -> pseudo-demand
const RCS_OBSERVED_LAT_GAIN = 0.55;     // fallback: observed lateral accel -> pseudo-demand
const RCS_OBSERVED_FWD_GAIN = 0.35;     // fallback: observed forward accel -> pseudo-demand
const GIMBAL_YAW_MAX = 0.13;            // ~7.5 deg bell steer, lateral/yaw demand
const GIMBAL_PITCH_MAX = 0.09;          // ~5 deg bell nod, main-drive demand
const GIMBAL_SMOOTH = 9.0;              // critically damped-ish follow rate
const GIMBAL_STILL = 2e-4;             // rad: under a hundredth of a pixel at the bell's lip
const BOOST_FLASH_S = 0.38;             // ignition flare window
const BOOST_IGNITION_KICK = 2.4;        // hull punch on the boost rising edge
const DEATH_SPIRAL_S = 1.5;             // full spiral before dead drift owns the wreck
const DEATH_FLASH_AT_S = 0.85;          // seam pops stop here (no late core flash: vfx owns the one kill beat), inside the spiral
const DEATH_KILL_MATCH_WU = 30;         // wreck must sit near a fresh kill to spiral
const DEATH_KILL_MATCH_S = 3.0;         // kills older than this read as cold salvage
const TAKEOVER_S = 2 * KILL_HOLD_S;     // a whole wreck first drawn this soon follows straight on the ship it was
const DEATH_SPIN_START = 7.0;           // rad/s at spiral ignition
const DEATH_SPIN_END = 1.2;             // rad/s handed to dead drift
const RECENT_KILL_SLOTS = 8;
const SLAM_NOTE_S = 0.2;                // how long a wreck slammed onto the haul is known by the event alone
const MAX_BELL_PIVOTS = 12;
const MAX_RCS_PIVOTS = 4;
// Whole authored ships run ~140 nodes; 64 starved the scan before any pivot was reached.
const MOUNT_SCAN_NODE_CAP = 192;

// Materialize ramp (spawn/respawn): settle from ~55% scale with one overshoot breath.
const MATERIALIZE_S = 0.55;
const MATERIALIZE_OVERSHOOT = 0.05;
// Boss arrival choreography (FX-BOSS-SETDOWN): bosses hang briefly above the deck (larger and
// slightly lifted), drop nose-first under gravity to contact compression, play the existing slam
// thud on contact, and settle through family-tuned clockwork catches. Corsair Wing has no
// capitalBoss:start (flies in with materialize); Iron Maw enters through the furnace door.
const SET_DOWN_BOUNCE = Object.freeze([0.03, 0.012, 0.005]);
const SET_DOWN_CATCH_S = 0.09;
const SET_DOWN_DEFAULT_THUD_GAIN = 0.9;
const DEG_TO_RAD = Math.PI / 180;

const setDownSpec = (dropS, catches, opts = {}) => Object.freeze({
  dropS,
  catches,
  startScale: opts.startScale ?? 1.10,
  contactScale: opts.contactScale ?? 0.97,
  pitchDeg: opts.pitchDeg ?? 3,
  rollDeg: opts.rollDeg ?? 0,
  liftWu: opts.liftWu ?? 5,
  thudGain: opts.thudGain ?? SET_DOWN_DEFAULT_THUD_GAIN,
});

export const BOSS_SET_DOWN = Object.freeze({
  capital_boss_foreman: setDownSpec(0.36, 1, { liftWu: 4.5, rollDeg: 1.2, thudGain: 0.8 }),
  capital_boss_regent: setDownSpec(0.48, 2, { liftWu: 5.5, thudGain: 0.9 }),
  capital_boss_crane: setDownSpec(0.52, 2, { liftWu: 7, thudGain: 0.9 }),
  capital_boss_anvil: setDownSpec(0.60, 3, { liftWu: 8, thudGain: 1.0 }),
  capital_boss_brood_queen: setDownSpec(0.50, 2, { startScale: 1.11, contactScale: 0.96, pitchDeg: 3.5, rollDeg: 1.8, liftWu: 6, thudGain: 0.92 }),
  capital_boss_tendril: setDownSpec(0.34, 1, { startScale: 1.09, contactScale: 0.975, pitchDeg: 4, rollDeg: 2.2, liftWu: 4, thudGain: 0.78 }),
  capital_boss_casket_worm: setDownSpec(0.38, 1, { startScale: 1.09, contactScale: 0.97, pitchDeg: 3.5, rollDeg: 2, liftWu: 4.5, thudGain: 0.82 }),
  capital_boss_nest_carrier: setDownSpec(0.54, 2, { startScale: 1.12, contactScale: 0.965, pitchDeg: 2.5, rollDeg: 1.5, liftWu: 7, thudGain: 0.95 }),
  capital_boss_furnace_maw: setDownSpec(0.46, 2, { startScale: 1.11, contactScale: 0.965, pitchDeg: 3.5, liftWu: 6, thudGain: 0.92 }),
  capital_boss_yardmaster: setDownSpec(0.50, 2, { pitchDeg: 2, rollDeg: 1.5, liftWu: 6.5, thudGain: 0.92 }),
  capital_boss_adjudicator: setDownSpec(0.44, 2, { pitchDeg: 2, liftWu: 5, thudGain: 0.88 }),
  capital_boss_hive_hulk: setDownSpec(0.58, 3, { startScale: 1.12, contactScale: 0.96, rollDeg: 1.2, liftWu: 8, thudGain: 1.0 }),
  capital_boss_tollman: setDownSpec(0.40, 1, { liftWu: 5, thudGain: 0.85 }),
  capital_boss_ala: setDownSpec(0.36, 1, { pitchDeg: 3.5, rollDeg: 1.5, liftWu: 4.5, thudGain: 0.8 }),
  default: setDownSpec(0.40, 1, { liftWu: 5, thudGain: 0.9 }),
});

/**
 * Sample a boss's set-down pose `age` seconds after drop start.
 * Drop eases in quadratically from hover (`startScale`, `liftWu`) down to contact (`contactScale`,
 * `lift = 0`) with nose down `pitchDeg` and optional `rollDeg`; catches rebound grounded on the
 * deck over 90 ms beats while pitch and roll level linearly. Reduced motion holds rest geometry.
 */
export function bossSetDownSample(age, row, reduced, out, hand = 1) {
  out.scale = 1;
  out.pitch = 0;
  out.roll = 0;
  out.lift = 0;
  out.done = false;
  if (!(age >= 0) || !row || !(row.dropS > 0)) {
    out.done = true;
    return out;
  }
  const startScale = row.startScale ?? 1.10;
  const contactScale = row.contactScale ?? 0.97;
  const pitchRad = (row.pitchDeg ?? 3) * DEG_TO_RAD;
  const rollRad = (row.rollDeg ?? 0) * DEG_TO_RAD * (hand < 0 ? -1 : 1);
  const liftWu = row.liftWu ?? 0;
  const catches = row.catches ?? 1;
  if (age < row.dropS) {
    const u = age / row.dropS;
    const drop = u * u;
    if (!reduced) {
      out.scale = startScale - (startScale - contactScale) * drop;
      out.pitch = -pitchRad * drop;
      out.roll = rollRad * drop;
      out.lift = liftWu * (1 - drop);
    }
    return out;
  }
  const t = age - row.dropS;
  const i = Math.floor(t / SET_DOWN_CATCH_S);
  if (i < catches) {
    if (!reduced) {
      const f = (t - i * SET_DOWN_CATCH_S) / SET_DOWN_CATCH_S;
      const base = i === 0 ? contactScale : 1;
      const bounce = SET_DOWN_BOUNCE[i] ?? SET_DOWN_BOUNCE[SET_DOWN_BOUNCE.length - 1];
      out.scale = base + (1 - base) * f + bounce * Math.sin(Math.PI * f);
      const level = 1 - t / (catches * SET_DOWN_CATCH_S);
      out.pitch = -pitchRad * level;
      out.roll = rollRad * level;
    }
    return out;
  }
  out.done = true;
  return out;
}
// Cloak ripple: three-field-wobble decaying envelope.
const CLOAK_WAVE_S = 0.6;
const CLOAK_WAVE_AMP = 0.045;
// Swing-dash: bank into the arc + slight stretch along the swing axis.
const SWING_DASH_S = 0.85;
const SWING_BANK_MAX = 0.10;
const SWING_STRETCH_MAX = 0.055;
// Break roll: one full turn about the long axis across the sim's 0.45 s dodge window.
const BREAK_ROLL_S = 0.45;
const BREAK_ROLL_REDUCED_SCALE = 0.35;
// Subsystem reboot self-test window.
const REBOOT_S = 0.7;
// Shield-state breath (collapse exhale / restore inhale).
const SHIELD_BREATH_S = 0.5;
const SHIELD_BREATH_AMP = 0.045;
// Critical-hull list: slow seeded bias + periodic strain coughs under this fraction.
const CRIT_HULL_FRAC = 0.28;
const CRIT_LIST_MAX = 0.035;
const DOCK_CLAMP_SECOND_S = 0.22;   // clamp-lock beat after berth contact

const RECOIL_DEFS = Object.freeze({
  light:     { kickX: 0.12, pitchRise: 0.015, heatCost: 0.08 },
  medium:    { kickX: 0.24, pitchRise: 0.030, heatCost: 0.15 },
  heavy:     { kickX: 0.48, pitchRise: 0.055, heatCost: 0.28 },
  explosive: { kickX: 0.40, pitchRise: 0.045, heatCost: 0.22 },
  beam:      { kickX: 0.06, pitchRise: 0.008, heatCost: 0.18 },
});

// Every gun's barrel stroke and fin heat follow what the gun IS — its §3.1 family, the same
// family the shop, hull nudge and hit reactions read — never substrings of its id. A Plasma
// Cannon is a burn gun (beam stroke), an Autocannon is a Pew gun (light), and a Hose is light
// because it streams, not because of how its id is spelled.
const RECOIL_CLASS_BY_FAMILY = Object.freeze({
  hose: 'light',
  pew: 'light',
  burn: 'beam',
  flame: 'beam',
  needle: 'medium',
  thump: 'heavy',
  boom: 'explosive',
  trick: 'light',
});

// Weapon families read differently through the hull. Kinetic and concussive loads
// physically rock a body; coherent and induction defects mostly shake the frame; thermal
// and explosive hits sit between. These are presentation multipliers, never damage or force.
//
// `stagger` is the bodily (sub-tumble) response, `helm` how much heading the hit takes from the
// pilot, and `spool` the drive/vent disruption. All three keep the same ladder as the hull
// multipliers — concussive > explosive > kinetic > thermal > induction > coherent — because they
// are family authority, not damage: a concussion slug trades damage for momentum and must read
// like it.
const HIT_REACTION_DEFS = Object.freeze({
  concussive: Object.freeze({ key: 'concussive', flinch: 1.80, roll: 1.55, yaw: 2.10, yield: 1.55, stagger: 1.40, helm: 1.00, spool: 0.85 }),
  explosive: Object.freeze({ key: 'explosive', flinch: 1.45, roll: 1.30, yaw: 1.35, yield: 1.30, stagger: 1.10, helm: 0.62, spool: 0.70 }),
  kinetic: Object.freeze({ key: 'kinetic', flinch: 1.18, roll: 1.12, yaw: 0.82, yield: 1.18, stagger: 0.85, helm: 0.38, spool: 0.40 }),
  thermal: Object.freeze({ key: 'thermal', flinch: 1.00, roll: 0.92, yaw: 0.45, yield: 0.92, stagger: 0.62, helm: 0.24, spool: 0.34 }),
  induction: Object.freeze({ key: 'induction', flinch: 0.90, roll: 0.85, yaw: 0.55, yield: 0.62, stagger: 0.50, helm: 0.18, spool: 0.26 }),
  coherent: Object.freeze({ key: 'coherent', flinch: 0.82, roll: 0.72, yaw: 0.30, yield: 0.68, stagger: 0.34, helm: 0.10, spool: 0.16 }),
  default: Object.freeze({ key: 'default', flinch: 1.00, roll: 1.00, yaw: 0.55, yield: 1.00, stagger: 0.65, helm: 0.30, spool: 0.35 }),
});

function hitReactionFor(weaponId, damageType) {
  const id = String(weaponId || '').toLowerCase();
  const type = String(damageType || '').toLowerCase();
  // The authored family is ground truth when it names one; id fragments only fill gaps. This is
  // what keeps a plasma cannon thermal (its id carries 'cannon') instead of reading as kinetic.
  if (id.includes('concussion') || id.includes('shunt') || id.includes('bumper') || id.includes('wedge')) {
    return HIT_REACTION_DEFS.concussive;
  }
  if (type === 'explosive' || id.includes('missile') || id.includes('torpedo') || id.includes('bomb')) {
    return HIT_REACTION_DEFS.explosive;
  }
  if (type === 'thermal' || id.includes('plasma') || id.includes('thermal') || id.includes('cooker')) {
    return HIT_REACTION_DEFS.thermal;
  }
  if (type === 'ion' || type === 'emp'
    || id.includes('emp') || id.includes('disruptor') || id.includes('primer')) {
    return HIT_REACTION_DEFS.induction;
  }
  if (type === 'energy' || id.includes('laser') || id.includes('beam') || id.includes('pulse')) {
    return HIT_REACTION_DEFS.coherent;
  }
  if (type === 'kinetic' || id.includes('rail') || id.includes('cannon') || id.includes('slug')
    || id.includes('driver') || id.includes('autocannon') || id.includes('flak') || id.includes('glaive')) {
    return HIT_REACTION_DEFS.kinetic;
  }
  return HIT_REACTION_DEFS.default;
}

// Weapon metadata is data-driven (no hardcoded ids): the reaction reads authored mass, damage
// reference and delivered impulse from the same table the gun fires from. Uniques fall back to
// their base hardware for any field they do not override.

function weaponEntry(weaponId) {
  return weaponId == null ? null : WEAPON_BY_ID.get(String(weaponId)) || null;
}

function weaponNumber(weaponId, field) {
  const entry = weaponEntry(weaponId);
  if (entry && Number.isFinite(entry[field])) return entry[field];
  const base = entry && entry.baseId ? WEAPON_BY_ID.get(entry.baseId) : null;
  return base && Number.isFinite(base[field]) ? base[field] : 0;
}

const CONCUSSION_IMPULSE = weaponNumber('wpn_concussion_cannon_s', 'impulsePerHit');
const HIT_HOLD_S = 0.05;
const HIT_RETURN_S = 0.12;
const HIT_HOLD_LAG_RADII = 0.5;

// Lock the drawn child in world space while its simulation root keeps flying.
// Keep solving bank, thrust and recoil behind the hold and blend back into their
// current pose. A stream of beam ticks must never pin a pilot in place, or turn their nose.
function applyStrike(rec, now, reduced, ownNose) {
  const h = rec.strike;
  if (!h.active) return;
  const pose = rec.localPose;
  if (h.start == null) {
    h.start = now;
    h.x = rec.px;
    h.z = rec.pz;
    h.yaw = rec.rot;
    h.rx = pose.rx;
    h.ry = pose.ry;
    h.rz = pose.rz;
    h.y = pose.y;
  }
  const age = now - h.start;
  const hold = h.lethal ? KILL_HOLD_S : HIT_HOLD_S;
  if (age < 0 || age >= hold + HIT_RETURN_S || (h.lethal && age >= hold)) {
    h.active = false;
    return;
  }
  const t = Math.max(0, (age - hold) / HIT_RETURN_S);
  const weight = 1 - t * t * (3 - 2 * t);
  const snap = age < hold || reduced ? 0 : 2 * rec.radius * (h.heavy ? 0.30 : 0.15);
  // A hull flung or boosting past the hold must not leave its shield, reticle and line
  // behind: the held lag stops at half a radius, so a fast body hitches instead of detaching.
  let lagX = h.x - rec.px;
  let lagZ = h.z - rec.pz;
  const lag = Math.hypot(lagX, lagZ);
  const lagMax = rec.radius * HIT_HOLD_LAG_RADII;
  if (lag > lagMax) {
    lagX *= lagMax / lag;
    lagZ *= lagMax / lag;
  }
  const dx = lagX + h.ax * snap;
  const dz = lagZ + h.az * snap;
  const c = Math.cos(rec.rot), s = Math.sin(rec.rot);
  const turn = rec.rot - h.yaw;
  pose.x += (dx * c + dz * s - pose.x) * weight;
  pose.z += (dz * c - dx * s - pose.z) * weight;
  pose.y += (h.y - pose.y) * weight;
  pose.rx += (h.rx - pose.rx) * weight;
  if (!ownNose) pose.ry += (h.ry + Math.atan2(Math.sin(turn), Math.cos(turn)) - pose.ry) * weight;
  pose.rz += (h.rz - pose.rz) * weight;
}

function weaponDamageType(weaponId) {
  const entry = weaponEntry(weaponId);
  if (entry && entry.damageType) return entry.damageType;
  const base = entry && entry.baseId ? WEAPON_BY_ID.get(entry.baseId) : null;
  return base && base.damageType ? base.damageType : '';
}

function payloadWeaponId(payload) {
  if (!payload) return null;
  const origin = payload.origin;
  const id = payload.weaponId
    || (origin && (origin.weaponId || origin.id));
  return id == null ? null : String(id);
}

// The sub-tumble tier is a WEAPON/HARDWARE answer. Collisions are already answered by
// physics:impact, and repeated environmental/DoT sources must not run a body beat every tick.
// A legacy receipt with no origin is allowed (focused callers, directionless test payloads).
const SUB_TUMBLE_SOURCES = new Set([
  'weapon', 'action', 'emergent', 'bomb', 'mine', 'impulse_charge', 'detonator_dart',
  'massline_whip', 'ram_plate', 'thrown_mass', 'hull_burst',
]);

function isWeaponReactionSource(payload) {
  const origin = payload && payload.origin;
  const kind = origin && origin.kind;
  if (kind == null) return true;
  return SUB_TUMBLE_SOURCES.has(String(kind));
}

// --- Sub-tumble weapon reaction -------------------------------------------------------------
// The solver owns hitstun: it decides whether a delivered impulse earns a tumble, for how long,
// and how fast the hull spins. This tier is what a hit looks like when that answer is "not a
// tumble" — and the first beat of the answer when it is. Render-only: no status is applied, no
// impulse is queued, and `setsTumble` is permanently false.
export const SUB_TUMBLE_ROLL_MAX = 0.17;     // rad — hull roll at full severity
export const SUB_TUMBLE_PITCH_MAX = 0.11;    // rad — pitch at full severity
export const SUB_TUMBLE_YAW_MAX = 0.12;      // rad — short strike-side swing
export const SUB_TUMBLE_HELM_MAX = 0.26;     // rad — heading the pilot loses before recovering
export const SUB_TUMBLE_REF_DAMAGE = 60;     // authored damage that reads as a full hit
export const SUB_TUMBLE_REF_IMPULSE = 500;   // mass·wu/s — authored impulse that reads as a full shove
export const SUB_TUMBLE_REF_MASS = 24;       // tonnes — L hardpoint
export const SUB_TUMBLE_S_MIN = 0.34;        // s — lightest readable beat
export const SUB_TUMBLE_S_MAX = 0.78;        // s — heaviest sub-tumble beat
export const SUB_TUMBLE_BELL_HEAT = 0.34;    // 0..1 — exhaust/vent flash on the disrupted drive
export const TUMBLE_READ_ROLL = 0.085;       // rad — precession wobble on a live solver tumble
export const TUMBLE_READ_PITCH = 0.055;
const SUB_TUMBLE_HEAVE_MAX = 0.05;

// A knocked hull tumbling end over end reads as a bowling ball, not a spinning sticker: the body
// lifts off the flight plane while the solver's tumble runs and settles back as it recovers.
// Presentation only (hull child position.y) — the simulation stays flat and never reads this.
export const TUMBLE_LOFT_MAX_WU = 9;          // ceiling for the hull-local lift
export const TUMBLE_LOFT_RADII = 0.6;         // lift at full spin, in hull radii
const TUMBLE_LOFT_RISE_RATE = 8;              // 1/s — lift follows the throw quickly
const TUMBLE_LOFT_FALL_RATE = 7;              // 1/s — and lands without a bounce
const TUMBLE_LOFT_RECOVER_SHARE = 0.35;       // the nozzle-recovery phase is already coming down

/** Target hull-local lift (WU) for the entity's solver tumble state; 0 when it is not tumbling. */
export function tumbleLoftTarget(entity) {
  const tumble = entity && entity.presentation && entity.presentation.tumble;
  if (!tumble) return 0;
  const tumbling = tumble.mode === 'tumbling';
  const recovering = tumble.recovering === true || tumble.mode === 'recover';
  if (!tumbling && !recovering) return 0;
  const spin = Math.max(Math.abs(Number(tumble.visualSpinRate) || 0), Math.abs(Number(entity.angVel) || 0));
  const spinNorm = clamp01(spin / 4.5);
  const radius = Math.max(2, Number(entity.radius) || 8);
  const share = tumbling ? 1 : TUMBLE_LOFT_RECOVER_SHARE;
  return Math.min(TUMBLE_LOFT_MAX_WU, radius * TUMBLE_LOFT_RADII * (0.5 + 0.5 * spinNorm) * share);
}

function numberOr(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Pure sub-tumble reaction for a weapon damage receipt. Writes into `out` when supplied (the
 * per-ship record's retained scratch) so the hit path allocates nothing.
 *
 * `severity` is physical authority — delivered damage + authored impulse + hardware mass,
 * weighted by family. `recoveryS` is the whole beat: the hit pose, the helm plateau, and the
 * counter-correction that settles the body. `setsTumble` is always false: this never touches the
 * sim's hitstun law, so a sub-tumble hit can never become a tumble in presentation.
 */
export function resolveSubTumbleReaction(payload, out = null) {
  if (!payload) return null;
  const weaponId = payloadWeaponId(payload);
  const damageType = payload.damageType || weaponDamageType(weaponId);
  const family = hitReactionFor(weaponId, damageType);
  const damage = Math.max(
    numberOr(payload.hullDamage, 0),
    numberOr(payload.applied, 0),
    numberOr(payload.amount, 0),
    numberOr(payload.damage, 0),
    numberOr(payload.rawTotal, 0),
  );
  const struck = damage > 0
    || payload.shieldHit === true || payload.armorHit === true || payload.hullHit === true
    || payload.brokeShield === true;
  if (!struck) return null;

  const impulse = Math.max(0, weaponNumber(weaponId, 'impulsePerHit'));
  const mass = Math.max(0, weaponNumber(weaponId, 'mass'));
  const refDamage = Math.max(0, weaponNumber(weaponId, 'dmg'));
  const delivered = refDamage > 0 ? Math.min(1.25, Math.max(0.25, damage / refDamage)) : 1;
  const damageU = clamp(damage / SUB_TUMBLE_REF_DAMAGE, 0, 1.35);
  const impulseU = clamp(impulse / SUB_TUMBLE_REF_IMPULSE, 0, 1.60);
  const massU = clamp(mass / SUB_TUMBLE_REF_MASS, 0, 1);
  const severity = clamp((0.35 * damageU + 0.45 * impulseU + 0.20 * massU) * family.stagger, 0, 1.6);
  const scaled = Math.min(1, severity);

  const target = out || {};
  target.family = family.key;
  target.severity = severity;
  target.rollAmp = SUB_TUMBLE_ROLL_MAX * scaled;
  target.pitchAmp = SUB_TUMBLE_PITCH_MAX * scaled;
  target.yawAmp = SUB_TUMBLE_YAW_MAX * scaled;
  // Helm loss is the concussive family's signature; coherent fire barely moves the nose.
  target.helmAmp = SUB_TUMBLE_HELM_MAX * scaled * family.helm;
  // Contact yield is bought with delivered momentum, exactly like a collision; the frame path
  // divides it by the struck hull's mass so the same shot folds a fighter and nudges a hauler.
  target.yieldMomentum = impulse * delivered;
  target.spool = clamp(family.spool * (0.30 + 0.90 * severity) * (0.60 + 0.40 * impulseU), 0, 1);
  target.rcs = clamp(target.spool * 0.80 + severity * 0.15, 0, 1);
  target.recoveryS = SUB_TUMBLE_S_MIN
    + (SUB_TUMBLE_S_MAX - SUB_TUMBLE_S_MIN) * Math.min(1, severity / 1.2);
  target.setsTumble = false;
  return target;
}

// One beat, three phases: a hard over-rotation, a helm plateau the pilot fights, then a single
// counter-correction that settles the body. Values stay bounded in 0..1 so every pose amplitude
// is authored by the tier constants above.
function subTumbleEnvelope(k) {
  if (!(k > 0)) return 0;
  if (k < 0.22) {
    const u = k / 0.22;
    return 1 - (1 - u) * (1 - u);
  }
  if (k < 0.55) return 1 - 0.22 * ((k - 0.22) / 0.33);
  const u = (k - 0.55) / 0.45;
  return 0.78 * Math.cos(u * Math.PI * 1.5) * (1 - u);
}

function subTumbleHelmHold(k) {
  if (!(k > 0)) return 0;
  if (k < 0.14) return k / 0.14;
  if (k < 0.74) return 1;
  return Math.max(0, 1 - (k - 0.74) / 0.26);
}

/**
 * Advance this hull's sub-tumble beat and solver-tumble precession into the record's retained
 * pose channels. Mutates the record only; zero allocation. Reduced motion keeps the tier's state
 * (severity/family/spool are still live) but scales the vestibular pose, exactly like the other
 * angular channels in this file.
 */
function stepSubTumbleReaction(rec, dt, simTime, reducedMotion) {
  const poseScale = reducedMotion ? 0.3 : 1;
  let roll = 0;
  let pitch = 0;
  let yaw = 0;
  let heave = 0;
  let spool = 0;
  let rcs = 0;

  if (rec.subTumbleT >= 0) {
    rec.subTumbleT += dt;
    const k = rec.subTumbleDur > 1e-4 ? rec.subTumbleT / rec.subTumbleDur : 1;
    if (!Number.isFinite(k) || k < 0 || k >= 1) {
      rec.subTumbleT = -1;
      rec.subTumbleSpool = 0;
      rec.subTumbleRcs = 0;
      rec.subTumbleSpoolNow = 0;
      rec.subTumbleRcsNow = 0;
    } else {
      // Reduced motion keeps the short directional give and drops the counter-swing.
      const env = reducedMotion ? Math.max(0, subTumbleEnvelope(k)) : subTumbleEnvelope(k);
      const helm = rec.subTumbleHelmAmp * subTumbleHelmHold(k);
      roll = rec.subTumbleRollAmp * env * poseScale;
      pitch = rec.subTumblePitchAmp * env * poseScale;
      yaw = (rec.subTumbleYawAmp * env + helm) * poseScale;
      // The body drops into the hit and climbs back out — vertical, not a silhouette change.
      heave = -Math.abs(env) * SUB_TUMBLE_HEAVE_MAX * rec.subTumbleSeverity * poseScale;
      // Drive disruption leads the pose: the servos answer first, the body follows.
      const driveEnv = Math.max(0, 1 - k);
      spool = rec.subTumbleSpool * driveEnv * (0.55 + 0.45 * Math.max(0, env));
      // Cold-gas correction: hardware breathes hardest on the counter-swing.
      const correct = Math.max(0, -env) + 0.35 * Math.max(0, 1 - Math.abs(k - 0.7) / 0.3);
      rcs = rec.subTumbleRcs * driveEnv * Math.min(1, correct);
    }
  }

  // Solver tumble read: shipPitchPresentation owns the large end-over-end angle; this
  // child channel adds only small precession and the late cold-gas fight, so the two
  // presentation lanes never fight over the same rotation.
  let tumbleRoll = 0;
  let tumblePitch = 0;
  let tumbleSpool = 0;
  const until = rec.tumbleReadUntil;
  const start = rec.tumbleReadStart;
  if (until > simTime && start <= simTime) {
    const span = Math.max(0.3, until - start);
    const age = simTime - start;
    const env = Math.min(1, age / 0.25) * Math.min(1, (until - simTime) / Math.min(0.4, span * 0.5));
    const spin = Math.min(12, Math.abs(rec.tumbleReadSpin || 0));
    const phase = rec.tumbleReadPhase + age * (2.2 + spin * 0.55);
    tumbleRoll = Math.sin(phase) * TUMBLE_READ_ROLL * env * rec.tumbleReadSeverity * poseScale;
    tumblePitch = Math.cos(phase * 0.83 + 1.1) * TUMBLE_READ_PITCH * env * rec.tumbleReadSeverity * poseScale;
    const fight = Math.min(1, Math.max(0, (age / span - 0.55) / 0.45));
    tumbleSpool = fight * (0.25 + 0.35 * Math.abs(Math.sin(phase * 1.7)));
  } else if (until > simTime) {
    // Retrograde read from a dead sim epoch: expire it rather than wobble forever.
    rec.tumbleReadUntil = -1;
  }

  rec.subTumbleRoll = roll + tumbleRoll;
  rec.subTumblePitch = pitch + tumblePitch;
  rec.subTumbleYaw = yaw;
  rec.subTumbleHeave = heave;
  rec.subTumbleSpoolNow = Math.max(spool, tumbleSpool);
  rec.subTumbleRcsNow = Math.max(rcs, tumbleSpool * 0.7);
}

// Start (or refresh) the beat for one struck hull. `nx`/`nz` are the way the hull is pushed,
// in ship-local axes (+X forward, +Z starboard), and it leans with the push; `side` is the strike
// side for the heading swing. A materially smaller follow-up only tops up the drive disruption —
// it does not restart the body beat, so a burst cannot turn the reaction into a vibration.
function startSubTumbleReaction(rec, reaction, nx, nz, side) {
  if (!rec || !reaction || !(reaction.severity > 0)) return false;
  const live = rec.subTumbleT >= 0;
  if (live && reaction.severity < rec.subTumbleSeverity * 0.75) {
    rec.subTumbleSpool = Math.max(rec.subTumbleSpool, reaction.spool * 0.6);
    rec.subTumbleRcs = Math.max(rec.subTumbleRcs, reaction.rcs * 0.6);
    return false;
  }
  // The same momentum rocks a fighter and barely leans on a hauler: the authored pose is
  // mass-relative (the same law contact yield uses), floored so a capital still reads the hit.
  const massScale = clamp(massYieldScale(rec.mass), 0.25, 1.15);
  rec.subTumbleT = 0;
  rec.subTumbleDur = reaction.recoveryS;
  rec.subTumbleSeverity = reaction.severity;
  rec.subTumbleRollAmp = nz * reaction.rollAmp * massScale;
  rec.subTumblePitchAmp = -nx * reaction.pitchAmp * massScale;
  rec.subTumbleYawAmp = side * reaction.yawAmp * massScale;
  rec.subTumbleHelmAmp = side * reaction.helmAmp * massScale;
  rec.subTumbleSpool = Math.max(reaction.spool, live ? rec.subTumbleSpool * 0.5 : 0);
  rec.subTumbleRcs = Math.max(reaction.rcs, live ? rec.subTumbleRcs * 0.5 : 0);
  return true;
}

function resolveRecoilClass(weaponId) {
  const cls = RECOIL_CLASS_BY_FAMILY[gunFamilyOf(weaponId)] || 'light';
  return RECOIL_DEFS[cls];
}

// --- Contact kicks: Newton's third law for ship-initiated world interactions -----------------
// Every throw has a thrower. Ejecting a pod aft, dropping a buoy, puffing chaff, discharging the
// sensor array, or catching a magnetic clamp plate all push the hull — small, directional, and
// mass-scaled (a hauler barely notices what a fighter feels). `push` is an axial recoil-velocity
// impulse (+ = forward surge, the ejecta went aft); `yaw`/`pitch` are angular tickles; `shudder`
// is the decaying strike rattle. Applied through the same recoil/flinch springs as gunfire, so
// contact kicks compose with combat instead of fighting it.
const CONTACT_KICK_DEFS = Object.freeze({
  jettison: Object.freeze({ push: 0.55, shudder: 0.14, yaw: 0, pitch: 0 }),
  beaconDrop: Object.freeze({ push: 0.32, shudder: 0.12, yaw: 0, pitch: 0 }),
  scanPulse: Object.freeze({ push: 0, shudder: 0.05, yaw: 0, pitch: 0.25 }),
  countermeasure: Object.freeze({ push: 0.18, shudder: 0.08, yaw: 0.3, pitch: 0 }),
  chargeStuck: Object.freeze({ push: 0, shudder: 0.3, yaw: 1.1, pitch: 0 }),
});

const CONTACT_KICK_REF_MASS_T = 400; // a fighter reads the full kick; heavier hulls less

/**
 * Mass-scaled contact kick for a ship-initiated interaction. Pure and frozen.
 * `amountScale` (jettison load) further scales the push, capped so a full-hold dump reads as one
 * firm shove, not a launch. Unknown kinds and masses degrade to a soft neutral tickle.
 */
export function resolveContactKick(kind, massT, amountScale = 1) {
  const def = CONTACT_KICK_DEFS[String(kind || '')] || CONTACT_KICK_DEFS.beaconDrop;
  const mass = Number(massT);
  const intensity = clamp(CONTACT_KICK_REF_MASS_T / (Number.isFinite(mass) && mass > 0 ? mass : CONTACT_KICK_REF_MASS_T), 0.2, 1.3);
  const load = clamp(Number(amountScale), 0.35, 1.6);
  return Object.freeze({
    kind: String(kind || 'unknown'),
    intensity,
    push: def.push * intensity * (kind === 'jettison' ? load : 1),
    shudder: Math.min(0.35, def.shudder * intensity * load),
    yaw: def.yaw * intensity,
    pitch: def.pitch * intensity,
  });
}

// --- Line haul: a taut tether is a force you can see in both hulls ---------------------
export const LINE_HAUL_STRETCH = 0.14;  // light-hull elongate at full strain
export const LINE_HAUL_BANK = 0.11;     // rad, lean into a line off the bow
export const LINE_HAUL_YAW = 0.055;     // rad, nose yaws toward the line
export const TOW_GLYPH_INTERVAL_S = 0.35; // s between hitch glyphs while tow-locked
const LINE_HAUL_FOLLOW = 6.5;
const LINE_RELEASE_FOLLOW = 14;
const TAUT_LINE_PHASES = new Set(['capture', 'loaded', 'overload']);

/**
 * Scale / shift / bank / yaw for a hull being hauled along a ship-local pull.
 * `stretch` is the mass-scaled 0..1 elongate. `lean` is the shared 0..1 pose so a
 * heavy hull still noses toward the line when it barely stretches.
 */
export function lineHaulPose(stretch, lean, pullFwd, pullLat, out) {
  const s = clamp(Number(stretch) || 0, 0, 1) * LINE_HAUL_STRETCH;
  const leanN = clamp(Number(lean) || 0, 0, 1);
  let fx = Number(pullFwd) || 0;
  let fz = Number(pullLat) || 0;
  const len = Math.hypot(fx, fz);
  if (len < 1e-5) { fx = 1; fz = 0; }
  else { fx /= len; fz /= len; }
  const fx2 = fx * fx;
  const fz2 = fz * fz;
  const x = 1 + s * fx2 - s * 0.4 * fz2;
  const y = 1 - s * 0.25;
  const z = 1 + s * fz2 - s * 0.4 * fx2;
  const shiftX = fx * (s * 4 + leanN * 0.12);
  const shiftZ = fz * (s * 4 + leanN * 0.12);
  const bank = fz * leanN * LINE_HAUL_BANK;
  const yaw = fz * leanN * LINE_HAUL_YAW;
  if (out) {
    out.x = x; out.y = y; out.z = z;
    out.shiftX = shiftX; out.shiftZ = shiftZ;
    out.bank = bank; out.yaw = yaw;
    return out;
  }
  return { x, y, z, shiftX, shiftZ, bank, yaw };
}

// --- God-rank ship look (fh2-feel-swarm-curve-25): the hull itself shows total ranks -------
// Three sources only, scaled by totalRanks / GOD_RANK_TOTAL: the engine trail lengthens
// (x1 -> x2.5, applied by the plasma stream's trail cap), the gun cooling fins carry a heat
// floor (none -> white-orange), and the running lights brighten (x1 -> x2). Every glow sits
// on the hull: no aura, no ring, no shake. At GOD_RANK_TOTAL all three sit at max.
export function godRankShipParams(totalRanks) {
  const total = Number.isFinite(totalRanks) ? Math.max(0, totalRanks) : 0;
  const fraction = GOD_RANK_TOTAL > 0 ? Math.min(1, total / GOD_RANK_TOTAL) : 0;
  return {
    fraction,
    trailScale: 1 + 1.5 * fraction,
    lightScale: 1 + fraction,
    heatFloor: 0.9 * fraction,
  };
}

/** Blackbody tiers for weapon cooling fins (shared by firing heat and the god-rank floor). */
export function finGlowForHeat(heat, out = {}) {
  const h = Number.isFinite(heat) ? Math.max(0, Math.min(1, heat)) : 0;
  if (h < 0.2) { out.r = 0; out.g = 0; out.b = 0; out.intensity = 0; return out; }
  if (h < 0.55) {
    const k = (h - 0.2) / 0.35;
    out.r = 0.5 + 0.5 * k; out.g = 0.05 * k; out.b = 0.01 * k; out.intensity = 0.5 + 1.2 * k;
  } else if (h < 0.85) {
    const k = (h - 0.55) / 0.3;
    out.r = 1.0; out.g = 0.1 + 0.45 * k; out.b = 0.05 * k; out.intensity = 1.7 + 1.5 * k;
  } else {
    const k = (h - 0.85) / 0.15;
    out.r = 1.0; out.g = 0.55 + 0.4 * k; out.b = 0.1 + 0.7 * k; out.intensity = 3.2 + 2.0 * k;
  }
  return out;
}

/**
 * Stamp the god-rank look on a statically built ship mesh (shipShot stills): running lights at
 * their authored base times the rank light scale, cooling fins at the rank heat floor. The live
 * per-frame path in the tracker below applies the same params without fighting the damage
 * driver; this one-shot form is for meshes nothing else updates.
 */
export function applyGodRankShipLook(mesh, totalRanks) {
  if (!mesh || !mesh.userData) return false;
  const params = godRankShipParams(totalRanks);
  const hull = mesh.userData.hull || null;
  const parts = mesh.userData.damageParts
    || (hull && hull.userData && hull.userData.damageParts) || null;
  if (parts && Array.isArray(parts.navLights)) {
    const bases = Array.isArray(parts.navLightBase) ? parts.navLightBase : null;
    for (let i = 0; i < parts.navLights.length; i++) {
      const mat = parts.navLights[i] && parts.navLights[i].material;
      if (!mat || !Number.isFinite(mat.emissiveIntensity)) continue;
      const base = bases && Number.isFinite(bases[i]) ? bases[i] : mat.emissiveIntensity;
      mat.emissiveIntensity = base * params.lightScale;
    }
  }
  const weapons = mesh.userData.weapons || (hull && hull.userData && hull.userData.weapons);
  if (weapons && Array.isArray(weapons)) {
    const glow = finGlowForHeat(params.heatFloor);
    for (let i = 0; i < weapons.length; i++) {
      const fins = weapons[i] && weapons[i].userData && weapons[i].userData.coolingFins;
      if (!fins) continue;
      for (let f = 0; f < fins.length; f++) {
        const mat = fins[f] && fins[f].material;
        if (!mat || !mat.emissive || typeof mat.emissive.setRGB !== 'function') continue;
        mat.emissive.setRGB(glow.r, glow.g, glow.b);
        mat.emissiveIntensity = glow.intensity;
      }
    }
  }
  return true;
}

export function createShipMicroMotionTracker() {
  // Pool of active micro-motion records keyed by entity ID
  const craftMotion = new Map();
  const bindings = createMotionMeshBindings('mountMesh', clearRecordMeshRefs);
  let busSubscribers = [];
  let busRef = null;
  let resolveImpactEntity = null;
  let lastSimTime = 0;

  // Family-agnostic actuator scale for presentation intensities. Nozzle SELECTION is exact
  // (signs only); per-family authority ceilings would only rescale puff brightness.
  const defaultActuatorScale = resolveActuatorScale(null);

  // Recent witnessed kills, preallocated ring (death-spiral freshness matching).
  const recentKills = [];
  for (let i = 0; i < RECENT_KILL_SLOTS; i++) {
    recentKills.push({ x: 0, z: 0, t: -1e9, used: false });
  }
  let killCursor = 0;
  // Wreck ids that already spiraled (consume-once; cleared for recycled ids on spawn).
  const spiralDone = new Map();
  // Wrecks slammed onto the haul, id to the end of the note. They are seen at once, never held back.
  const slams = new Map();
  // Ships just killed, id to when it died and until when a still copy of it stands where its wreck is.
  const stills = new Map();

  // Reused emission payloads. bus.emit is synchronous and every listener copies numbers
  // immediately, so sharing one object per event kind is safe and allocation-free.
  const rcsPulsePayload = { x: 0, z: 0, dirX: 1, dirZ: 0, intensity: 0, radius: 6, shipId: 0, runaway: false };
  const towGlyphPayload = {
    id: 'tether.towLock', lane: 'tether', position: { x: 0, z: 0 },
    direction: { x: 1, z: 0 }, particles: 6, lights: 0, magnitude: 1, targetId: 0,
  };
  const deathPopPayload = { x: 0, z: 0, radius: 6, shipId: 0, seam: 0 };
  const contactSquashPayload = { entityId: null, dv: 0, mass: 0, normal: { x: 1, z: 0 }, pos: null };
  const setDownScratch = { scale: 1, pitch: 0, roll: 0, lift: 0, done: true };

  // feel.js classifies these receipts in a DEFERRED presentation listener, so a burst of
  // emissions queues before any listener runs — every queued tail must read the fields its
  // own emit carried, not the values the latest emit refilled into the shared record. The
  // bus's pooled-payload contract (same one physics:impact uses) clones pos/normal at emit
  // time; everything else on the payload is scalar.
  function snapshotContactSquashPayload(p) {
    return { ...p, normal: { ...p.normal }, pos: p.pos ? { ...p.pos } : null };
  }

  const contactSquashPos = { x: 0, z: 0 };
  function emitContactSquash(entityId, nx, nz, dv, mass, pos = null) {
    if (!busRef || typeof busRef.emit !== 'function' || entityId == null) return;
    // Re-arm on every emit on purpose: setPayloadSnapshot is idempotent inside the bus (a
    // Map.get + identity compare) and bus.clear() wipes payloadSnapshots while this tracker
    // cannot observe it — the physics:impact pooled-payload pattern.
    if (busRef.setPayloadSnapshot) busRef.setPayloadSnapshot('ship:contactSquash', snapshotContactSquashPayload);
    contactSquashPayload.entityId = entityId;
    contactSquashPayload.dv = Number(dv) || 0;
    contactSquashPayload.mass = Number(mass) || 0;
    contactSquashPayload.normal.x = Number.isFinite(nx) ? nx : 1;
    contactSquashPayload.normal.z = Number.isFinite(nz) ? nz : 0;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
      contactSquashPos.x = pos.x;
      contactSquashPos.z = pos.z;
      contactSquashPayload.pos = contactSquashPos;
    } else {
      contactSquashPayload.pos = null;
    }
    busRef.emit('ship:contactSquash', contactSquashPayload);
  }

  function getRecord(entityId, generation = null) {
    let rec = craftMotion.get(entityId);
    if (rec && generation != null && rec.generation != null && generation !== rec.generation) {
      bindings.release(rec);
      spiralDone.delete(entityId);
      rec = null;
    }
    if (rec && generation != null) rec.generation = generation;
    if (!rec) {
      rec = {
        generation, localPose: createPoseOffsetRecord(),
        strike: { active: false, start: null },
        solidParts: [],
        presented: false,   // true once a frame has shown this body; guards the reset checks
        pace: 1,            // hullSettlePace of the live mass
        hitShare: 1,        // 0 while the player's admitted shove owns the roll and pitch
        barrelReset: false,
        // Recoil state (spring damped)
        recoilX: 0,
        recoilVelX: 0,
        recoilPitch: 0,
        recoilVelPitch: 0,
        recoilShudder: 0,
        barrelKicks: [],

        // Impact flinch state
        flinchX: 0,
        flinchZ: 0,
        flinchRoll: 0,
        flinchPitch: 0,
        flinchShudder: 0,
        flinchVelRoll: 0,
        flinchVelPitch: 0,
        // Directional bounce: cosmetic yaw swing off the contact lever arm (render-only; the
        // solver deliberately strips player sim yaw — we replay its measured kick).
        impactYaw: 0,
        impactVelYaw: 0,
        // Sub-tumble weapon reaction (render-only). subTumbleT < 0 = idle; the beat writes a
        // bounded pose + helm plateau + drive disruption, never a sim status.
        subTumbleT: -1,
        subTumbleDur: 0,
        subTumbleSeverity: 0,
        subTumbleRollAmp: 0,
        subTumblePitchAmp: 0,
        subTumbleYawAmp: 0,
        subTumbleHelmAmp: 0,
        subTumbleSpool: 0,
        subTumbleRcs: 0,
        subTumbleRoll: 0,
        subTumblePitch: 0,
        subTumbleYaw: 0,
        subTumbleHeave: 0,
        subTumbleSpoolNow: 0,
        subTumbleRcsNow: 0,
        subTumbleScratch: null, // lazy retained output for resolveSubTumbleReaction
        // Live solver-tumble read: precession + drive distress on the hull child channel while
        // `combat:tumbled` says the helm is gone. Sim clock (startedAt/until), never a timer.
        tumbleReadStart: 0,
        tumbleReadUntil: -1,
        tumbleReadSpin: 0,
        tumbleReadSeverity: 0,
        tumbleReadPhase: 0,
        // Per-frame sim stamp so the settled fast path can see a live tumble without a clock arg.
        frameSim: 0,
        // Taut-line haul. lineStrain is the mass-scaled stretch; lineLean is the shared nose-in.
        lineStrain: 0,
        lineLean: 0,
        linePullFwd: 1,
        linePullLat: 0,
        lineLatched: false,
        towGlyphCd: 0,
        lineRelease: 0,
        lineSnapStamp: -1,
        haulPose: null,
        // Last-seen kinematics so physics:impact (a sim-tick event) can place the contact lever.
        mass: 400,
        px: 0,
        pz: 0,
        rot: 0,
        radius: 12,

        // Weapon thermal & venting
        weaponHeat: 0,
        isVenting: false,
        ventDuration: 0,
        // God-rank running lights (player only, written by applyRankNavLights below):
        // the lights array last scaled, our last written intensity per light, and the
        // scale that write carried — together they keep steady frames from compounding.
        rankNavLights: null,
        rankNavSet: null,
        rankNavScale: 1,

        // Environmental hazard buffet
        inHazard: false,
        hazardIntensity: 0,

        // Hyperspace jump dynamics
        jumpCharging: false,
        jumpKick: 0,
        jumpKickShudder: 0,
        deathSlideT: -1,
        deathSlideVel: null,
        jumpProgress: 0,

        // Flight surge & settle
        prevSpeed: null,
        accelSurge: 0,
        rock: createHullRock(),
        fwdAccel: 0,
        critLean: 0,
        prevBank: 0,
        turnBank: 0,
        prevVx: 0, prevVz: 0,
        bankInput: { yawRate: 0, yawCommand: 0, lateralCommand: 0, bankAuthority: 1,
          reducedMotion: false, pathTurn: 0, speedSq: 0 },

        // Stable per-hull phase
        idlePhase: (Number(entityId) * 1.6180339887) % (Math.PI * 2),

        // Aerospace locomotion: observed-motion history for actuator fallback synthesis
        prevRot: null,
        prevFwdV: 0,
        prevLatV: 0,
        prevYawRate: 0,
        actFallback: null, // lazy { lateral, yaw, reverse, main } pseudo-actuators
        rcsPose: null,     // lazy { x, z, rot, radius } scratch for the RCS resolver
        rcsFirings: null,  // lazy reused out-array for resolveRcsFirings (read: station/side/role/intensity)
        rcsPulseCd: 0,
        rcsMax: 0,
        rcsLat: 0,
        rcsYaw: 0,
        rcsMain: 0,
        bellHeat: 0,
        bellCool: true,
        bellThermalSample: { r: 0, g: 0, b: 0, intensity: 0 },
        slipstream: null,

        // Engine bell gimbal + boost ignition
        prevBoosting: false,
        boostFlashT: 0,
        gimbalYaw: 0,
        gimbalPitch: 0,
        mountMesh: null,   // mesh identity the pivot caches below were scanned from
        mountHull: null,   // hull object the scale base was captured from — changes on authored swap
        bells: null,       // lazy [{ node, baseY, baseZ, baseSX, baseSY, baseSZ, isPlume }]
        bellCount: 0,
        flareApplied: 1,   // last frame's plume flare factor (unapplied before re-flaring)
        rcsNozzles: null,  // lazy [{ node, baseSX, baseSY, baseSZ }]
        rcsNozzleCount: 0,

        // Death spiral (fresh wrecks near a witnessed kill)
        spiralState: 0, // 0 off, 1 active, 2 holding frozen yaw offset
        spiralT0: 0,
        spiralY: 0,
        spiralDir: 1,
        spiralPopCd: 0,
        spiralRcsCd: 0,
        spiralRcsSide: 1,
        poseYaw: 0,        // the yaw the renderer gave the root, and the one last drawn over it (NaN: none)
        turnedYaw: NaN,

        // Landing on the haul: it starts from the last loose picture and ends level in its place.
        drawnTurn: null, // that picture's turn; once it is aboard, the turn it still has to lose
        drawnAt: -1,
        seatedAt: null,

        // Materialize ramp + hull-scale capture (base scale restored multiplicatively)
        materializeT0: -1,
        setDownT0: -1,
        setDownRow: null,
        setDownThud: false,
        setDownSeen: false,
        setDownHeld: false,
        hullScaleX: 1,
        hullScaleY: 1,
        hullScaleZ: 1,
        // Wreck arrival ramp: first frame a drawable layer actually presents (authored install,
        // restored procedural fallback, or a plain procedural wreck) starts the same scale-in
        // ships/drones get on spawn. Hidden roots never start it — a cold GLB decode can't burn
        // the ramp (or the death spiral) off-screen.
        wreckPresented: false,
        flownScale: 0,
        fitStarted: 0,
        afterStill: false, // the last picture still held the ship this wreck was
        wreckScaleBaseX: 1,
        wreckScaleBaseY: 1,
        wreckScaleBaseZ: 1,

        // Player-intent queue (dock/cloak/respawn events carry no entity id)
        pendingPlayer: null, // lazy array of kind strings

        // Timed one-shot windows (simTime stamps; -1 = idle)
        cloakWaveT0: -1,
        swingDashT0: -1,
        breakRollT0: -1,
        windupT0: -1,
        windupS: 0,
        windupPhase: null,
        windupCharge: 0,
        weak: false,
        strainShakeAt: -1,
        latchAt: -1,
        latchYaw: 0,
        squirm: false,
        squirmPuffAt: 0,
        breakRollDir: 1,
        breakDeniedT0: -1,
        breakDeniedDir: 1,
        breakPuffCd: 0,
        rebootT0: -1,
        shieldBreathT0: -1,
        shieldBreathDir: 0,   // +1 restore inhale, -1 collapse exhale
        prevShield: null,
        dockClampAt: -1,      // pending second clamp beat

        lastUpdate: 0,
      };
      craftMotion.set(entityId, rec);
    }
    return rec;
  }

  function onFire(payload) {
    if (!payload || !payload.ownerId) return;
    const rec = getRecord(payload.ownerId);
    const rClass = resolveRecoilClass(payload.weaponId);

    // Gun hull weight (feel.js owns the family table): thump/needle/boom nudge the hull model
    // backward along local -X with a muzzle pitch tickle; every other family (hose included)
    // leaves the hull still. Presentation only — the sim already applied the gun's real recoil
    // to velocity, and this spring writes hull transforms, never forces. The barrel stroke and
    // heat below follow the gun's family too: the gun itself still works on every shot.
    const nudge = resolveGunHullNudge(payload.weaponId);
    if (nudge > 0) {
      rec.recoilVelX -= nudge * 14.0;
      rec.recoilVelPitch += nudge * 0.66;
      rec.recoilShudder = Math.max(rec.recoilShudder, nudge * 0.19);
    }

    // Accumulate weapon thermal load
    rec.weaponHeat = Math.min(1.0, (rec.weaponHeat || 0) + (rClass.heatCost || 0.12));

    // Slot zero is the unindexed volley. Each muzzle owns one stroke per
    // picture even when a burst spans multiple simulation steps.
    const slot = Number.isInteger(payload.hardpointIdx) && payload.hardpointIdx >= 0 ? payload.hardpointIdx + 1 : 0;
    rec.barrelKicks[slot] = Math.max(rec.barrelKicks[slot] || 0, rClass.kickX);
  }

  function onVent(payload) {
    if (!payload || !payload.ownerId) return;
    const rec = getRecord(payload.ownerId);
    if (payload.phase === 'start') {
      rec.weaponHeat = 1.0;
      rec.isVenting = true;
      rec.ventDuration = 2.0;
      rec.recoilShudder = Math.max(rec.recoilShudder, 0.35);
    } else if (payload.phase === 'end') {
      rec.isVenting = false;
      rec.weaponHeat = 0;
    }
  }

  function onDamage(payload) {
    if (payload?.targetId == null) return;
    const layer = damageLayer(payload);
    if (!layer) return;
    const id = payload.targetId;
    const generation = payload.targetGeneration ?? payload.cueTargetGeneration;
    const live = resolveImpactEntity?.(id);
    if (live && live.type !== 'ship' && live.type !== 'drone' && live.type !== 'freighter') return;
    const current = live?.occupantGeneration ?? craftMotion.get(id)?.generation;
    if (generation != null && current != null && generation !== current) return;
    const rec = getRecord(id, generation);
    const dmg = Number(payload.applied) || Number(payload.hullDamage) || Number(payload.amount)
      || Number(payload.damage) || 10;
    const weaponId = payloadWeaponId(payload);
    const h = rec.strike;
    const lethal = payload.before?.hull > 0 && payload.after?.hull <= 0;
    if (lethal) {
      h.projectileId = payload.projectileId;
      h.weaponId = weaponId;
      h.contactX = payload.pos?.x;
      h.contactZ = payload.pos?.z;
      h.contactY = payload.pos?.y;
      // The recoil read is planar. Retain the approach elevation separately
      // for the frozen final shot after the body has left the worker.
      const v = payload.approach;
      const speed = v?.y ? Math.hypot(v.x, v.y, v.z) : 0;
      h.shotY = speed ? v.y / speed : 0;
      h.attacker = payload.attackerId;
    }
    // Coalesce simultaneous hits and continuous fire without extending the hold.
    const repeat = payload.beamContact || payload.origin?.beamKey;
    if (!h.active || lethal || (!repeat && h.start != null && rec.frameSim - h.start >= HIT_HOLD_S)) {
      h.start = null;
      h.heavy = false;
      h.lethal = lethal;
      h.active = true;
    }
    const impulse = payload.impulse;
    const momentum = Number.isFinite(impulse) ? impulse : Math.hypot(impulse?.x, impulse?.z);
    h.heavy ||= (Number.isFinite(momentum) ? momentum : weaponNumber(weaponId, 'impulsePerHit')) > CONCUSSION_IMPULSE;
    strikeAxes(payload, payload.presentedTargetX ?? live?.pos?.x ?? rec.px,
      payload.presentedTargetZ ?? live?.pos?.z ?? rec.pz, h);
    const pushX = h.ax, pushZ = h.az;
    const struck = !!(pushX || pushZ);
    if (rec.weak) rec.strainShakeAt = lastSimTime;
    // The hull answers in its own frame, so a ship that has turned still gives on the struck side.
    const rot = Number.isFinite(rec.rot) ? rec.rot : 0;
    const cf = Math.cos(rot);
    const sf = Math.sin(rot);
    const pushFwd = pushX * cf + pushZ * sf;
    const pushLat = pushX * -sf + pushZ * cf;
    const reaction = hitReactionFor(weaponId, payload.damageType);
    const originKind = payload.origin && payload.origin.kind;
    const fromContact = typeof originKind === 'string' && originKind.indexOf('collision') === 0;
    // Family/impulse/mass decide the bodily tier. Retained scratch: no per-hit object.
    // Contact damage is answered by physics:impact; environmental/DoT ticks are not a weapon
    // answer and must not run a body beat every tick.
    const sub = !fromContact && isWeaponReactionSource(payload)
      ? resolveSubTumbleReaction(payload, rec.subTumbleScratch || (rec.subTumbleScratch = {}))
      : null;

    // Every hit rocks the hull; the weapon family decides how much of the answer is a
    // physical roll, a directional yaw swing and a local shape yield.
    const intensity = Math.min(1.9, Math.max(0.18, dmg / 32.0) * reaction.flinch);

    if (struck) {
      rec.flinchVelRoll += pushLat * intensity * 4.6 * reaction.roll;
      rec.flinchVelPitch -= pushFwd * intensity * 3.8 * reaction.roll;
      // Off-centre contacts twist the model as well as the solver. The sim remains the
      // sole writer of real heading; this is the visible hull child riding that response.
      if (payload.targetId !== rememberedPlayerId && payload.pos && rec.px != null && rec.pz != null) {
        const rx = (Number(payload.pos.x) || 0) - rec.px;
        const rz = (Number(payload.pos.z) || 0) - rec.pz;
        const invR = 1 / (Number.isFinite(rec.radius) && rec.radius > 0 ? rec.radius : 12);
        const leverYaw = clamp((rx * pushZ - rz * pushX) * invR, -1.4, 1.4);
        rec.impactVelYaw += leverYaw * intensity * 1.9 * reaction.yaw;
      }
    } else {
      // No contact axis on the receipt: a stable shiver from the hull's own phase,
      // not a fresh random draw, so the same hit reads the same way twice.
      const wobble = Math.sin(rec.idlePhase * 4.1);
      rec.flinchVelRoll += wobble * intensity * 2.6 * reaction.roll;
      rec.flinchVelPitch += Math.cos(rec.idlePhase * 2.7) * intensity * 1.9 * reaction.roll;
    }
    rec.flinchShudder = Math.min(0.48, rec.flinchShudder + intensity * 0.30);

    // A shot that does not earn a solver tumble still lands on a body: the visible tier is the
    // helm jolt, the hull rock and the drive's correction. The player's authored heading is
    // protected by the frame path (the yaw channel is simply not applied to the player hull).
    if (sub) {
      let nx;
      let nz;
      if (struck) {
        const len = Math.hypot(pushFwd, pushLat);
        nx = pushFwd / len;
        nz = pushLat / len;
      } else {
        nx = Math.sin(rec.idlePhase * 3.3);
        nz = Math.cos(rec.idlePhase * 2.1);
      }
      // The nose leaves the line toward the struck side; a player hull never reads this.
      const leverSide = struck && payload.pos && rec.px != null
        ? Math.sign(((Number(payload.pos.x) || 0) - rec.px) * pushZ
          - ((Number(payload.pos.z) || 0) - rec.pz) * pushX)
        : 0;
      const side = leverSide !== 0 ? leverSide : (nz !== 0 ? Math.sign(nz) : Math.sign(nx) || 1);
      startSubTumbleReaction(rec, sub, nx, nz, side);
    }

    // Collisions already crumple through physics:impact. A second yield here doubles the dent.
    if (!fromContact && !payload.emp) {
      // Delivered impulse sets the crumple when the receipt knows its weapon; damage alone is
      // the fallback for directionless/legacy receipts. Same law, same floor, same mass scaling:
      // momentum ÷ struck mass is a Δv, so the same shot folds a fighter and nudges a hauler.
      const hullMass = Number.isFinite(rec.mass) && rec.mass > 0 ? rec.mass : 400;
      const dv = sub
        ? Math.max(
          Math.min(80, dmg * 0.55),
          Math.min(80, (sub.yieldMomentum || 0) / hullMass),
        ) * reaction.yield
        : Math.min(80, dmg * 0.55) * reaction.yield;
      // The field takes a shield hit; the hull only shivers.
      emitContactSquash(payload.targetId, pushX, pushZ, layer === 'shield' ? dv * 0.3 : dv, rec.mass, payload.pos || null);
    }
  }

  function onImpact(payload) {
    if (!payload) return;
    const aId = payload.aId || (payload.entityA && payload.entityA.id);
    const bId = payload.bId || (payload.entityB && payload.entityB.id);
    // Real exchanged momentum — deltaV/dv were never on this payload, so the old flinch read a
    // constant fallback. dp is impulse·impactScale (mass·wu/s); per-hull Δv = dp/mass.
    const dp = Number(payload.dp) || Math.abs(Number(payload.impulse)) || 0;
    const nx = Number.isFinite(payload.normal && payload.normal.x) ? payload.normal.x : 0;
    const nz = Number.isFinite(payload.normal && payload.normal.z) ? payload.normal.z : 0;
    const hasContact = Number.isFinite(payload.pos && payload.pos.x) && Number.isFinite(payload.pos.z);
    const cx = hasContact ? payload.pos.x : null;
    const cz = hasContact ? payload.pos.z : null;

    // The contact normal points a→b: a is pushed along −n, b along +n.
    applyImpactFlinch(aId, payload.aGeneration, -nx, -nz, dp, cx, cz);
    applyImpactFlinch(bId, payload.bGeneration, nx, nz, dp, cx, cz);

    // Player cosmetic yaw: the authority measured this kick and then deliberately suppressed it
    // (the player is not ammunition). Nothing is replayed — the player hull's yaw channel IS the
    // authored heading, so solverPlayerYawRateKick stays receipt evidence only.
  }

  // Directional bounce for one involved hull. push = the impulse direction on this entity in
  // world XZ; the contact point gives the lever arm that drives pitch/roll weighting and yaw.
  function applyImpactFlinch(id, generation, pushX, pushZ, dp, cx, cz) {
    if (id == null) return;
    if (resolveImpactEntity && Number.isSafeInteger(generation)) {
      const entity = resolveImpactEntity(id);
      const liveGeneration = entity?.occupantGeneration;
      if (!entity || entity.alive === false
        || (Number.isSafeInteger(liveGeneration) && liveGeneration !== generation)) return;
    }
    const rec = getRecord(id);
    const mass = Number.isFinite(rec.mass) && rec.mass > 0 ? rec.mass : 400;
    const dv = dp / mass;
    const intensity = clamp(dv / 28, 0.10, 1.6);   // ~28 wu/s of shove reads as a full hit

    // Ship frame: +X forward, +Z starboard (same convention as the RCS/flight math below).
    const rot = Number.isFinite(rec.rot) ? rec.rot : 0;
    const cf = Math.cos(rot);
    const sf = Math.sin(rot);
    const pushFwd = pushX * cf + pushZ * sf;
    const pushLat = pushX * -sf + pushZ * cf;

    // Lever arm from the measured contact point, normalized by hull radius.
    let leverFwd = 0;
    let leverLat = 0;
    let leverYaw = 0;
    if (cx != null) {
      const rx = cx - rec.px;
      const rz = cz - rec.pz;
      const invR = 1 / (Number.isFinite(rec.radius) && rec.radius > 0 ? rec.radius : 12);
      leverFwd = clamp((rx * cf + rz * sf) * invR, -1.4, 1.4);
      leverLat = clamp((rx * -sf + rz * cf) * invR, -1.4, 1.4);
      leverYaw = clamp((rx * pushZ - rz * pushX) * invR, -1.4, 1.4); // r × push
    }

    rec.flinchVelPitch += -pushFwd * (0.55 + Math.abs(leverFwd) * 0.9) * intensity * 3.2;
    rec.flinchVelRoll += pushLat * (0.55 + Math.abs(leverLat) * 0.9) * intensity * 3.6;
    // NPCs get their yaw from the solver already; this swing still helps them read the impact
    // direction — it is small beside the real angular response and shares the damped spring.
    if (id !== rememberedPlayerId) rec.impactVelYaw += leverYaw * intensity * 2.4;
    rec.flinchX += pushFwd * intensity * 0.30;
    rec.flinchZ += pushLat * intensity * 0.30;
    rec.flinchShudder = Math.min(0.4, rec.flinchShudder + intensity * 0.3);
    if (rec.weak) rec.strainShakeAt = lastSimTime;
    emitContactSquash(id, pushX, pushZ, dv, mass, cx != null ? { x: cx, z: cz } : null);
  }

  // A witnessed solver tumble: the physics body owns the spin and the helm loss. This only
  // records the receipt's own sim envelope so the child hull channel can precess as a body
  // rolling over itself. No status, no torque, no timer, no sim write.
  function onTumbled(payload) {
    if (!payload || payload.victimId == null) return;
    // The player is immune to forced tumbles; even a stray receipt must not wobble their hull.
    if (payload.victimId === rememberedPlayerId) return;
    const rec = getRecord(payload.victimId);
    const startedAt = Number(payload.startedAt);
    const until = Number(payload.until);
    const durationS = Number(payload.durationS);
    const start = Number.isFinite(startedAt) ? startedAt : lastSimTime;
    const end = Number.isFinite(until)
      ? until
      : start + (Number.isFinite(durationS) && durationS > 0 ? durationS : 1);
    if (!(end > start)) return;
    dropWindup(rec);
    rec.tumbleReadStart = start;
    rec.tumbleReadUntil = end;
    rec.tumbleReadSpin = clamp(Number(payload.spin) || 0, -12, 12);
    const u = Number(payload.u);
    const u01 = Number.isFinite(u) ? clamp(u, 0, 1) : 0.5;
    rec.tumbleReadSeverity = clamp(
      0.55 + u01 * 0.6 + Math.min(1, (end - start) / 2.2) * 0.35,
      0.55,
      1.4,
    );
    // Deterministic phase from the hull's own seed + the receipt tick: no RNG.
    const tick = Number(payload.tick);
    rec.tumbleReadPhase = (rec.idlePhase * 3.1 + (Number.isFinite(tick) ? tick : 0) * 0.017)
      % (Math.PI * 2);
    // TUMBLE-ANIM-1: visible entry jolt over the first ~100-200 ms spin-up — directional
    // hull kick + contact yield along the actual impulse vector.
    const dx = Number(payload.dirX);
    const dz = Number(payload.dirZ);
    const dlen = Math.hypot(Number.isFinite(dx) ? dx : 0, Number.isFinite(dz) ? dz : 0);
    if (dlen > 1e-4) {
      const cf = Math.cos(rec.rot || 0);
      const sf = Math.sin(rec.rot || 0);
      const nx = dx / dlen;
      const nz = dz / dlen;
      const pushFwd = nx * cf + nz * sf;
      const pushLat = -nx * sf + nz * cf;
      const jolt = clamp(0.45 + u01 * 0.55, 0.45, 1.0);
      rec.flinchX = clamp((rec.flinchX || 0) + pushFwd * jolt * 0.55, -1.2, 1.2);
      rec.flinchZ = clamp((rec.flinchZ || 0) + pushLat * jolt * 0.55, -1.2, 1.2);
      rec.flinchShudder = Math.min(0.45, Math.max(rec.flinchShudder || 0, 0.22 + u01 * 0.2));
      const dv = Number(payload.deltaV);
      if (Number.isFinite(dv) && dv > 0) emitContactSquash(payload.victimId, nx, nz, dv, rec.mass, null);
    }
  }

  // Stabilization ended (or the helm came back early): stop the precession with it.
  function onTumbleEnd(payload) {
    if (!payload || payload.victimId == null) return;
    const rec = craftMotion.get(payload.victimId);
    if (rec) rec.tumbleReadUntil = -1;
  }

  function onHazardEnter(payload) {
    const id = payload && (payload.targetId || payload.id || payload.entityId);
    if (!id) return;
    const rec = getRecord(id);
    rec.inHazard = true;
    rec.hazardIntensity = Number(payload.intensity) || 0.75;
  }

  function onHazardExit(payload) {
    const id = payload && (payload.targetId || payload.id || payload.entityId);
    if (!id) return;
    const rec = getRecord(id);
    rec.inHazard = false;
  }

  function onJumpChargeStart(payload) {
    const id = payload && (payload.playerId || payload.id);
    if (!id) return;
    const rec = getRecord(id);
    rec.jumpCharging = true;
    rec.jumpProgress = 0;
  }

  function onJumpChargeTick(payload) {
    const id = payload && (payload.playerId || payload.id);
    if (!id) return;
    const rec = getRecord(id);
    rec.jumpCharging = true;
    rec.jumpProgress = Number(payload.progress) || 0;
  }

  function onJumpStart(payload) {
    const id = payload && payload.playerId;
    if (!id) return;
    const rec = getRecord(id);
    rec.jumpCharging = false;
    rec.jumpKick = -8.5;
    rec.jumpKickShudder = 0.55;
  }

  function onJumpArrive(payload) {
    const id = payload && payload.playerId;
    if (!id) return;
    const rec = getRecord(id);
    rec.jumpCharging = false;
    rec.jumpKick = 6;
    rec.jumpKickShudder = 0.45;
  }

  function onPlayerDeathSlide(payload) {
    const vel = payload && payload.victimVel;
    if (!vel) return;
    pendingDeathSlide = { x: Number(vel.x) || 0, z: Number(vel.z) || 0 };
  }

  function onJumpChargeAbort(payload) {
    const id = payload && (payload.playerId || payload.id);
    if (!id) return;
    const rec = getRecord(id);
    rec.jumpCharging = false;
    rec.jumpProgress = 0;
  }

  // dock:docked / dock:undocked carry only { stationId } — player-intent events (balance
  // harnesses emit them for script hops too, where no hull exists). Queue and resolve to the
  // player record on its next update.
  const pendingPlayerActions = [];
  let pendingDeathSlide = null;
  // No player yaw-kick queue: contact yaw stays off the player hull's authored heading channel.
  // Last tether ends, so a let-go that carries only a target id can still thump both hulls.
  let rememberedPlayerId = null;
  let rememberedTargetId = null;

  function queuePlayerAction(kind) {
    if (pendingPlayerActions.length < 8) pendingPlayerActions.push(kind);
    else { pendingPlayerActions.shift(); pendingPlayerActions.push(kind); }
  }

  // Jettison load scale for the next queued 'jettison' action (cargo:jettisoned carries the
  // dumped amount but no ship id, so the scale rides alongside the player queue and is consumed
  // when the action applies). Max-wins: a burst of dumps reads as one firm shove.
  let pendingJettisonLoad = 1;

  // Drop every passing reaction at once. Commanded state (throttle, boost edge, tether) stays.
  function resetTransientPose(rec) {
    rec.strike.active = false;
    rec.recoilX = rec.recoilVelX = 0;
    rec.recoilPitch = rec.recoilVelPitch = 0;
    rec.recoilShudder = rec.flinchShudder = 0;
    rec.flinchX = rec.flinchZ = 0;
    rec.flinchRoll = rec.flinchVelRoll = 0;
    rec.flinchPitch = rec.flinchVelPitch = 0;
    rec.impactYaw = rec.impactVelYaw = 0;
    rec.subTumbleT = -1;
    rec.subTumbleSpool = rec.subTumbleRcs = 0;
    rec.subTumbleSpoolNow = rec.subTumbleRcsNow = 0;
    rec.accelSurge = rec.fwdAccel = 0;
    resetHullRock(rec.rock);
    rec.turnBank = 0;
    rec.breakRollT0 = -1;
    dropWindup(rec);
    rec.strainShakeAt = -1;
    rec.latchAt = -1;
    rec.breakDeniedT0 = -1;
    rec.hitShare = 1;
    rec.prevRot = null;
    rec.prevVx = rec.prevVz = 0;
    rec.prevFwdV = rec.prevLatV = rec.prevYawRate = 0;
    rec.barrelKicks.length = 0;
    rec.barrelReset = true;
  }

  function presentationBroke(rec, entity, simTime) {
    const gap = simTime - rec.frameSim;
    if (gap < -1e-3 || gap > SLEEP_GAP_S) return true;
    if (!entity.pos || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) return false;
    const speed = entity.vel ? Math.hypot(entity.vel.x, entity.vel.z) : 0;
    const reach = JUMP_FLOOR_WU + Math.max(speed || 0, rec.prevSpeed || 0) * Math.max(0, gap) * 3;
    return Math.hypot(entity.pos.x - rec.px, entity.pos.z - rec.pz) > reach;
  }

  function applyPlayerAction(rec, kind, simTime) {
    if (kind === 'docked') {
      rec.recoilVelX -= 1.4; // heavy mechanical clamp rebound
      rec.flinchVelPitch += Math.sin(rec.idlePhase * 7.13) * 1.25;
      rec.flinchShudder = Math.max(rec.flinchShudder, 0.5);
      rec.dockClampAt = simTime + DOCK_CLAMP_SECOND_S;
    } else if (kind === 'undocked') {
      rec.recoilVelX -= 0.9; // cradle push-off
      rec.flinchVelRoll += Math.cos(rec.idlePhase * 5.71) * 0.9;
      rec.flinchShudder = Math.max(rec.flinchShudder, 0.3);
    } else if (kind === 'respawn') {
      // The new body owes nothing to the last one's final hit.
      resetTransientPose(rec);
      rec.deathSlideT = -1;
      rec.deathSlideVel = null;
      pendingDeathSlide = null;
      rec.materializeT0 = simTime;
    } else if (kind === 'cloakOn' || kind === 'cloakOff') {
      rec.cloakWaveT0 = simTime;
    } else if (kind === 'jettison') {
      const kick = resolveContactKick('jettison', rec.mass, pendingJettisonLoad);
      pendingJettisonLoad = 1;
      rec.recoilVelX += kick.push; // pod went aft — the hull breathes forward
      rec.flinchShudder = Math.max(rec.flinchShudder, kick.shudder);
    } else if (kind === 'beaconDrop') {
      const kick = resolveContactKick('beaconDrop', rec.mass);
      rec.recoilVelX += kick.push; // buoy dropped aft — a soft mass-settle forward
      rec.flinchShudder = Math.max(rec.flinchShudder, kick.shudder);
    } else if (kind === 'scanPulse') {
      const kick = resolveContactKick('scanPulse', rec.mass);
      rec.flinchVelPitch += kick.pitch; // the array discharges — a sensor-mast rock
      rec.flinchShudder = Math.max(rec.flinchShudder, kick.shudder);
    }
  }

  function onDocked(payload) {
    const id = payload && (payload.playerId || payload.id);
    if (id != null) {
      applyPlayerAction(getRecord(id), 'docked', lastSimTime);
      return;
    }
    queuePlayerAction('docked');
  }

  function onUndocked(payload) {
    const id = payload && (payload.playerId || payload.id);
    if (id != null) {
      applyPlayerAction(getRecord(id), 'undocked', lastSimTime);
      return;
    }
    queuePlayerAction('undocked');
  }

  function onPlayerRespawn() { queuePlayerAction('respawn'); }
  function onCloakEngaged() { queuePlayerAction('cloakOn'); }
  function onCloakDropped() { queuePlayerAction('cloakOff'); }

  function onSwingDash(payload) {
    const shipId = payload && payload.shipId;
    if (shipId == null) return;
    getRecord(shipId).swingDashT0 = lastSimTime;
  }

  function onBreakRoll(payload) {
    const shipId = payload && payload.shipId;
    if (shipId == null) return;
    const rec = getRecord(shipId);
    rec.breakRollT0 = lastSimTime;
    rec.breakRollDir = payload.dir < 0 ? -1 : 1;
  }

  function onCapitalBossStart(p) {
    if (!p || p.bossId == null) return;
    // Iron Maw enters through the furnace blast door instead of being dropped onto the deck.
    if (p.encounterId === 'capital_boss_hulk') return;
    const prior = craftMotion.get(p.bossId);
    // Keep an already-presented boss from popping back up on save-load re-emits or duplicate starts.
    if (prior && prior.presented && !(prior.materializeT0 >= 0) && !(prior.setDownT0 >= 0)) return;
    if (prior && prior.setDownT0 >= 0) return;
    const rec = prior || getRecord(p.bossId);
    rec.setDownT0 = lastSimTime;
    rec.setDownRow = (Object.hasOwn(BOSS_SET_DOWN, p.encounterId) && BOSS_SET_DOWN[p.encounterId])
      || BOSS_SET_DOWN.default;
    rec.setDownThud = false;
    rec.setDownSeen = false;
    rec.setDownHeld = false;
    rec.materializeT0 = -1;
  }

  // An enemy's attack is winding up. A pending cue is sent again with the ticks it has left; the
  // pose already running is the honest one.
  function onTelegraph(payload) {
    const id = payload && payload.entityId;
    if (id == null || !(payload.durationTicks > 0) || NOT_A_BLOW.has(payload.kind)) return;
    const rec = getRecord(id);
    if (rec.windupT0 >= 0 && rec.windupPhase === payload.phase && lastSimTime - rec.windupT0 < rec.windupS) return;
    rec.windupT0 = lastSimTime;
    // A fuse burns on through the run in; the hull lets go when the run starts.
    rec.windupS = Math.max(0.1, (payload.windupTicks ?? payload.durationTicks) / 60);
    rec.windupPhase = payload.phase;
  }

  // It let fly early, broke off or fled: the cocked hull lets go now, never threatening a blow that is not coming.
  function onDoctrinePhase(payload) {
    const rec = craftMotion.get(payload?.entityId);
    if (!rec || !(rec.windupT0 >= 0) || !rec.windupPhase || payload.phase === rec.windupPhase) return;
    const age = lastSimTime - rec.windupT0;
    if (age > 0.25 * rec.windupS) rec.windupS = Math.min(rec.windupS, age);
    else dropWindup(rec);
  }

  function dropWindup(rec) {
    rec.windupT0 = -1;
    rec.windupCharge = 0;
  }

  // A break refused on cooldown does nothing but sputter: a shudder beat plus corner-jet
  // puffs (emitted on the entity's next update, where the hull pose is known — the yaw tick
  // the first cut wrote to impactVelYaw was zeroed every player frame before it could read,
  // and the shudder offset is disabled under reduced motion, so the puffs carry the beat
  // there). Never the roll itself.
  function onBreakDenied(payload) {
    const shipId = payload && payload.shipId;
    if (shipId == null) return;
    const rec = getRecord(shipId);
    rec.recoilShudder = Math.max(rec.recoilShudder, 0.28);
    rec.breakDeniedT0 = lastSimTime;
    rec.breakDeniedDir = payload.dir < 0 ? -1 : 1;
  }

  function onSubsystemEnabled(payload) {
    const targetId = payload && payload.targetId;
    if (targetId == null) return;
    getRecord(targetId).rebootT0 = lastSimTime;
  }

  // A magnetic clamp plate seats on a hull: a sharp local jolt away from the attach point plus a
  // yaw swing off the lever arm — the same directional grammar as collision flinch, at clamp
  // magnitude (fixed intensity: a seating clamp reads the same on any hull, mass only softens it).
  function onChargeStuck(payload) {
    const hostId = payload && payload.hostId;
    if (hostId == null) return;
    const rec = getRecord(hostId);
    const kick = resolveContactKick('chargeStuck', rec.mass);
    const hasPoint = payload.pos && Number.isFinite(payload.pos.x) && Number.isFinite(payload.pos.z);
    const rot = Number.isFinite(rec.rot) ? rec.rot : 0;
    const cf = Math.cos(rot);
    const sf = Math.sin(rot);
    let pushFwd = 0;
    let pushLat = 0;
    if (hasPoint) {
      const invR = 1 / (Number.isFinite(rec.radius) && rec.radius > 0 ? rec.radius : 12);
      const rx = clamp((payload.pos.x - rec.px) * invR, -1.4, 1.4);
      const rz = clamp((payload.pos.z - rec.pz) * invR, -1.4, 1.4);
      // The plate struck the attach side — the hull rocks away from it.
      pushFwd = -(rx * cf + rz * sf);
      pushLat = -(rx * -sf + rz * cf);
    }
    // Lever yaw off the attach offset: an off-center clamp visibly twists the hull.
    const yawKick = hasPoint
      ? clamp(((payload.pos.x - rec.px) * -sf + (payload.pos.z - rec.pz) * cf)
        / (Number.isFinite(rec.radius) && rec.radius > 0 ? rec.radius : 12), -1.4, 1.4)
      : 0;
    rec.flinchVelPitch += -pushFwd * 2.2 * kick.intensity;
    rec.flinchVelRoll += pushLat * 2.4 * kick.intensity;
    rec.impactVelYaw += yawKick * kick.yaw;
    rec.flinchX += pushFwd * 0.22 * kick.intensity;
    rec.flinchZ += pushLat * 0.22 * kick.intensity;
    rec.flinchShudder = Math.max(rec.flinchShudder, kick.shudder);
  }

  // Cargo pods leave aft at 60 wu/s — player inventory only, so this resolves via the queue.
  function onJettison(payload) {
    const amount = Number(payload && payload.amount);
    if (Number.isFinite(amount) && amount > 0) {
      pendingJettisonLoad = Math.max(pendingJettisonLoad, clamp(0.35 + amount / 60, 0.35, 1.6));
    }
    queuePlayerAction('jettison');
  }

  // Countermeasure puff: chaff/decoy blooms aft, the hull breathes forward with a whisper of yaw.
  function onCountermeasure(payload) {
    const shipId = payload && payload.shipId;
    if (shipId == null) return;
    const rec = getRecord(shipId);
    const kick = resolveContactKick('countermeasure', rec.mass);
    rec.recoilVelX += kick.push;
    // Deterministic whisper direction from the hull's idle phase — no per-event RNG.
    rec.impactVelYaw += Math.sin(rec.idlePhase * 3.7) * kick.yaw;
    rec.flinchShudder = Math.max(rec.flinchShudder, kick.shudder);
  }

  function onBeaconDeployed() { queuePlayerAction('beaconDrop'); }

  function onScanPulse() { queuePlayerAction('scanPulse'); }

  // The Rope bit. The hull holding it answers toward the anchor, once.
  function onTetherAttached(payload) {
    const rec = payload && craftMotion.get(payload.actorId);
    if (!rec) return;
    const toward = Math.atan2(payload.targetZ - payload.sourceZ, payload.targetX - payload.sourceX);
    if (!Number.isFinite(toward)) return;
    const off = Math.atan2(Math.sin(toward - rec.rot), Math.cos(toward - rec.rot));
    const reach = LATCH_YAW[hullClassForMass(rec.mass)];
    rec.latchYaw = clamp(off, -reach, reach);
    rec.latchAt = lastSimTime;
  }

  const staked = new Set();
  function heldAgainstItsWill(entity, isPlayer, options) {
    if (isPlayer || entity.type !== 'ship' || entity.alive === false) return false;
    if (options.tetherActive && options.tetherTargetId === entity.id) return true;
    if (staked.size && staked.has(entity.id)) return true;
    const orbit = options.orbit;
    if (orbit) for (let i = 0; i < orbit.length; i++) if (orbit[i].id === entity.id) return true;
    return false;
  }

  // The line let go. Collapse the haul on both ends and thump the body along the old pull.
  // released and broke are mutually exclusive per cut, but a stamp guards a double emit.
  function onTetherLetGo(payload) {
    const targetId = payload && payload.targetId != null ? payload.targetId : rememberedTargetId;
    const stamp = lastSimTime;
    punchLineRelease(rememberedPlayerId, stamp);
    punchLineRelease(targetId, stamp);
  }

  function punchLineRelease(id, stamp) {
    if (id == null) return;
    const rec = craftMotion.get(id);
    if (!rec) return;
    if (rec.lineSnapStamp === stamp) return;
    if (!(rec.lineLean > 0.18 || rec.lineStrain > 0.08)) return;
    rec.lineSnapStamp = stamp;
    rec.lineRelease = 0.28;
    rec.lineLatched = false;
    rec.impactVelYaw += (rec.linePullLat || 0) * (0.35 + rec.lineStrain);
    rec.flinchShudder = Math.min(0.45, Math.max(rec.flinchShudder, 0.14 + rec.lineStrain * 0.3));
  }

  function onKilled(payload) {
    if (!payload) return;
    // Ships and drones die into wrecks; anything else typed is not our spiral.
    if (payload.type && payload.type !== 'ship' && payload.type !== 'drone') return;
    // The death spiral owns the wreck's motion; a stale helm-loss precession must not ride it.
    const deadRec = payload.id != null ? craftMotion.get(payload.id) : null;
    if (deadRec) deadRec.tumbleReadUntil = -1;
    const pos = payload.pos || null;
    if (pos && Number.isFinite(pos.x) && Number.isFinite(pos.z)) {
      const slot = recentKills[killCursor];
      slot.x = pos.x;
      slot.z = pos.z;
      slot.t = lastSimTime;
      slot.id = payload.id;
      slot.generation = deadRec?.generation;
      const seen = deadRec?.localPose.positionValid ? deadRec.localPose : null;
      slot.rx = seen ? seen.rx : null;
      slot.ry = seen ? seen.ry : null;
      slot.rz = seen ? seen.rz : null;
      slot.swarmScale = seen?.swarmScale;
      slot.swarmId = seen?.swarmId;
      slot.used = true;
      killCursor = (killCursor + 1) % RECENT_KILL_SLOTS;
    }
  }

  /** How a ship's hull was turned when it was last drawn: from its own record or, once that is gone, its kill. */
  function lastSeen(id, generation, killedAt) {
    const ship = craftMotion.get(id);
    if (ship?.localPose.positionValid && (generation == null || ship.generation === generation)
        && Math.abs(killedAt - ship.frameSim) < DEATH_KILL_MATCH_S) return ship.localPose;
    return recentKills.find(k => k.used && k.id === id && k.rx !== null && (generation == null || k.generation === generation)
      && Math.abs(killedAt - k.t) <= DEATH_KILL_MATCH_S) || null;
  }

  function onSpawned(payload) {
    // Entity ids recycle: a fresh wreck reusing an old id must be allowed to spiral again.
    const entity = payload && payload.entity;
    const id = payload && payload.id != null ? payload.id : (entity && entity.id);
    if (id == null) return;
    const type = (payload && payload.type) || (entity && entity.type);
    if (type === 'wreck') spiralDone.delete(id);
    // A recycled id is a fresh hull: no beat, no precession, no stale pose from the old body.
    // Existing records only — spawning an asteroid/prop must not fabricate a craft record.
    const existing = craftMotion.get(id);
    const freshSetDown = !!(existing && existing.setDownT0 >= 0
      && lastSimTime >= existing.setDownT0 && lastSimTime - existing.setDownT0 < 0.1);
    if (existing) {
      existing.strike.active = false;
      existing.fragmentPose = false;
      existing.drawnAt = -1;
      existing.seatedAt = null;
      existing.subTumbleT = -1;
      existing.subTumbleSpool = 0;
      existing.subTumbleRcs = 0;
      existing.tumbleReadUntil = -1;
      if (!freshSetDown) {
        existing.setDownT0 = -1;
        existing.setDownRow = null;
        existing.setDownThud = false;
        existing.setDownSeen = false;
        existing.setDownHeld = false;
      }
    }
    // Ships and drones materialize on arrival instead of popping in mid-frame.
    if (type === 'ship' || type === 'drone') {
      const r = existing || getRecord(id);
      if (!(r.setDownT0 >= 0 && lastSimTime >= r.setDownT0 && lastSimTime - r.setDownT0 < 0.1)) {
        r.materializeT0 = lastSimTime;
      }
    }
  }

  function clearSpiralMemory() {
    for (let i = 0; i < recentKills.length; i++) {
      recentKills[i].used = false;
      recentKills[i].t = -1e9;
    }
    spiralDone.clear();
    slams.clear();
    stills.clear();
  }

  function clearRunScopedPresentationState() {
    clearSpiralMemory();
    pendingPlayerActions.length = 0;
    pendingDeathSlide = null;
    pendingJettisonLoad = 1;
    staked.clear();
  }

  function matchFreshKill(x, z, simTime) {
    const r2 = DEATH_KILL_MATCH_WU * DEATH_KILL_MATCH_WU;
    for (let i = 0; i < recentKills.length; i++) {
      const k = recentKills[i];
      if (!k.used) continue;
      if (simTime - k.t > DEATH_KILL_MATCH_S) continue;
      const dx = x - k.x;
      const dz = z - k.z;
      if (dx * dx + dz * dz <= r2) return true;
    }
    return false;
  }

  const squirmPuff = { x: 0, z: 0, dirX: 0, dirZ: 0, intensity: 0.75 };
  function emitRcsPulse(entity, firing, runaway) {
    if (!busRef || typeof busRef.emit !== 'function' || !firing) return;
    rcsPulsePayload.x = firing.x;
    rcsPulsePayload.z = firing.z;
    rcsPulsePayload.dirX = firing.dirX;
    rcsPulsePayload.dirZ = firing.dirZ;
    rcsPulsePayload.intensity = firing.intensity;
    rcsPulsePayload.radius = Number.isFinite(entity.radius) && entity.radius > 0 ? entity.radius : 6;
    rcsPulsePayload.shipId = entity.id != null ? entity.id : 0;
    rcsPulsePayload.runaway = runaway === true;
    busRef.emit('ship:rcsPulse', rcsPulsePayload);
  }

  // Tow-lock glyph: a short cool streak at the hitch (the hull edge facing the towed body),
  // drawn by the existing presentation-cue pool as a tether flash along the pull. While the
  // line is locked taut the hull cannot fly freely, and this is the visible reason at the
  // point the load takes hold.
  function emitTowGlyph(entity, hitchX, hitchZ, dirX, dirZ) {
    if (!busRef || typeof busRef.emit !== 'function') return;
    towGlyphPayload.position.x = hitchX;
    towGlyphPayload.position.z = hitchZ;
    towGlyphPayload.direction.x = dirX;
    towGlyphPayload.direction.z = dirZ;
    towGlyphPayload.targetId = entity.id != null ? entity.id : 0;
    busRef.emit('presentation:vfxCue', towGlyphPayload);
  }

  // Iterative mount scan, duck-typed for THREE groups and plain mock graphs. Runs once per
  // mesh identity (rebuilds rescan); never on the steady-state path. Transform targets only.
  function captureBellHeatSkin(entry) {
    if (!entry || !entry.heatSkin || entry.heatMats) return;
    const node = entry.node;
    if (!node) return;
    // Rescans re-enter here after heatMats is cleared — clone the authored source, not the
    // detached clone still installed on the node, or the heat base bakes the last tint in.
    const src = entry.heatSrc || node.material;
    const list = Array.isArray(src) ? src : (src ? [src] : []);
    const clones = new Array(list.length);
    const base = new Array(list.length);
    let any = false;
    for (let i = 0; i < list.length; i++) {
      const mat = list[i];
      if (!mat || !mat.emissive || typeof mat.clone !== 'function' || typeof mat.emissive.setRGB !== 'function') {
        clones[i] = null;
        base[i] = null;
        continue;
      }
      const cloned = cloneMaterialPreservingShaderHooks(mat);
      clones[i] = cloned;
      base[i] = {
        r: cloned.emissive.r,
        g: cloned.emissive.g,
        b: cloned.emissive.b,
        intensity: Number.isFinite(cloned.emissiveIntensity) ? cloned.emissiveIntensity : 0,
      };
      any = true;
    }
    // Even with nothing tintable, record the scan — a null-filled list skips the per-frame
    // recapture attempt in applyBellThermal.
    if (!entry.heatSrc) entry.heatSrc = src;
    entry.heatMats = clones;
    entry.heatBase = base;
    if (!any) return;
    node.material = Array.isArray(src) ? clones.map((cloned, i) => cloned || list[i]) : clones[0];
  }

  function applyBellThermal(rec, heat, flashReduce) {
    const sample = sampleBellThermal(heat, rec.bellThermalSample);
    const flash = flashReduce ? 0.28 : 1;
    for (let i = 0; i < rec.bellCount; i++) {
      const bell = rec.bells[i];
      if (!bell || !bell.heatSkin) continue;
      if (!bell.heatMats) captureBellHeatSkin(bell);
      const mats = bell.heatMats;
      if (!mats) continue;
      for (let m = 0; m < mats.length; m++) {
        const mat = mats[m];
        const base = bell.heatBase[m];
        if (!mat || !base) continue;
        if (sample.intensity <= 0.001) {
          mat.emissive.setRGB(base.r, base.g, base.b);
          mat.emissiveIntensity = base.intensity;
        } else {
          mat.emissive.setRGB(sample.r, sample.g, sample.b);
          mat.emissiveIntensity = sample.intensity * flash;
        }
      }
    }
  }

  // Restore a bell node's authored material before its heat clones are disposed — disposing
  // a material still installed on a live mesh frees the shared program the authored source
  // is also using. In a same-node rescan entry.node still carries a clone (restore matches);
  // after a repoint it holds the new node's authored material (prev.indexOf misses, no-op).
  function releaseHeatSkin(entry) {
    const prev = entry.heatMats;
    if (prev) {
      if (entry.node && entry.heatSrc) {
        const cur = entry.node.material;
        if (Array.isArray(cur) && Array.isArray(entry.heatSrc)) {
          entry.node.material = cur.map((m) => {
            const idx = prev.indexOf(m);
            return idx >= 0 ? entry.heatSrc[idx] : m;
          });
        } else if (!Array.isArray(cur) && prev.indexOf(cur) >= 0) {
          entry.node.material = entry.heatSrc;
        }
      }
      for (const m of prev) {
        if (m && typeof m.dispose === 'function') {
          try { m.dispose(); } catch { /* best effort */ }
        }
      }
    }
    entry.heatMats = null;
    entry.heatBase = null;
    entry.heatSrc = null;
  }

  function scanMountPivots(rec, mesh, hull) {
    bindings.bind(rec, mesh);
    rec.mountHull = hull;
    rec.solidParts.length = 0;
    rec.bellCount = 0;
    rec.rcsNozzleCount = 0;
    rec.flareApplied = 1;
    // Capture the hull's authored base scale — the materialize/breath/ripple channels write
    // multiplicatively on top of it every frame. A live scale beyond a plausible authored range
    // is corruption, not the base: recover the recipe's authored scale (instantiateRenderPackagePart
    // stores it) or identity rather than perpetuating ±1e7+ (2026-09-25: kestrel/atlas/mule hulls
    // and boundaries were all captured at −7.9e6..−2.4e8 and stayed invisible-or-monster).
    const HULL_SCALE_LIMIT = 2000;
    if (hull && hull.scale) {
      const recipe = hull.userData && hull.userData.spacefaceFlightPackageRecipe;
      const authored = recipe && Array.isArray(recipe.scale) ? recipe.scale : null;
      const sane = (v, fallback, i) => (Number.isFinite(v) && Math.abs(v) <= HULL_SCALE_LIMIT)
        ? v
        : (authored && Number.isFinite(authored[i]) ? authored[i] : fallback);
      rec.hullScaleX = sane(hull.scale.x, 1, 0);
      rec.hullScaleY = sane(hull.scale.y, 1, 1);
      rec.hullScaleZ = sane(hull.scale.z, 1, 2);
      // Force one write this frame so a corrupted live scale is restored to the authored base
      // even when no scale channel is active; it clears to scaleActive on the next pass.
      rec.hullScaleDirty = true;
    }
    // Authored hull yaw (packaged hulls can carry one) — the impact swing writes relative to it.
    rec.hullYawBase = hull && hull.rotation && Number.isFinite(hull.rotation.y) ? hull.rotation.y : 0;
    if (!rec.bells) rec.bells = [];
    if (!rec.rcsNozzles) rec.rcsNozzles = [];
    const addBellEntry = (node, lower, isSocket, demandScale) => {
      if (rec.bellCount >= MAX_BELL_PIVOTS || !node.rotation) return;
      let entry = rec.bells[rec.bellCount];
      if (!entry) entry = rec.bells[rec.bellCount] = {};
      entry.node = node;
      entry.baseY = Number.isFinite(node.rotation.y) ? node.rotation.y : 0;
      entry.baseZ = Number.isFinite(node.rotation.z) ? node.rotation.z : 0;
      entry.isPlume = lower.indexOf('plume') >= 0 && !isSocket;
      entry.isSocket = isSocket;
      entry.demandScale = demandScale;
      if (node.scale) {
        entry.baseSX = Number.isFinite(node.scale.x) ? node.scale.x : 1;
        entry.baseSY = Number.isFinite(node.scale.y) ? node.scale.y : 1;
        entry.baseSZ = Number.isFinite(node.scale.z) ? node.scale.z : 1;
      } else {
        entry.baseSX = 1; entry.baseSY = 1; entry.baseSZ = 1;
      }
      entry.heatSkin = !entry.isPlume && !isSocket && (
        lower.indexOf('nozzle') >= 0 || lower.indexOf('bell') >= 0
        || lower.indexOf('exhaust') >= 0 || lower.indexOf('engine') >= 0
      );
      // Rescan on a new hull/mesh tree: release the previous heat-skin clones.
      releaseHeatSkin(entry);
      rec.bellCount++;
    };
    // Part-owned articulation: a part that carries a swinging emitter declares its pivots on the
    // hull (retroMounts is the procedural reference; authored GLB nodes can flag the same via
    // userData.spacefaceGimbal extras). Declared nodes take bell slots BEFORE the name scan — a
    // socket-owning pack must never lose its swing to traversal order or the node cap.
    const claimedNodes = new Set();
    const declared = hull && hull.userData && hull.userData.spacefaceArticulatingNodes;
    if (Array.isArray(declared)) {
      for (const spec of declared) {
        const node = spec && spec.node;
        if (!node || claimedNodes.has(node)) continue;
        // Stale entries from a replaced build are skipped: the node must still live here.
        let underRoots = false;
        for (let o = node; o; o = o.parent) {
          if (o === hull || o === mesh) { underRoots = true; break; }
        }
        if (!underRoots) continue;
        claimedNodes.add(node);
        addBellEntry(node, (node.name || '').toLowerCase(), false,
          Number.isFinite(spec.demandScale) ? spec.demandScale : 1);
      }
    }
    const roots = [];
    if (hull) roots.push(hull);
    if (mesh && mesh !== hull) roots.push(mesh);
    // hull is also a descendant of mesh — without a visited set every node under it registers
    // twice: a duplicated bell entry clones the clone (detached C1 written forever, C2's base
    // baked warm) and burns a MAX_BELL_PIVOTS slot.
    const seen = new Set();
    let scanned = 0;
    const bellHits = [];
    const flaggedPivots = [];
    for (let r = 0; r < roots.length; r++) {
      const stack = [roots[r]];
      while (stack.length > 0 && scanned < MOUNT_SCAN_NODE_CAP) {
        const node = stack.pop();
        if (!node || seen.has(node)) continue;
        seen.add(node);
        scanned++;
        // Index solid draw leaves during the existing one-time fittings scan.
        // A kill can then borrow their last matrices without walking the scene.
        if (node.isMesh && !node.isInstancedMesh && !node.isSkinnedMesh && node.geometry
          && node.material && !node.material.transparent && !node.userData?.plume) {
          rec.solidParts.push(node);
        }
        const name = typeof node.name === 'string' ? node.name : '';
        const lower = name.toLowerCase();
        const isSocket = name.indexOf('SOCKET_') === 0;
        if (!isSocket && lower.indexOf('rcs') >= 0 && node.scale && rec.rcsNozzleCount < MAX_RCS_PIVOTS) {
          let entry = rec.rcsNozzles[rec.rcsNozzleCount];
          if (!entry) entry = rec.rcsNozzles[rec.rcsNozzleCount] = {};
          entry.node = node;
          entry.baseSX = Number.isFinite(node.scale.x) ? node.scale.x : 1;
          entry.baseSY = Number.isFinite(node.scale.y) ? node.scale.y : 1;
          entry.baseSZ = Number.isFinite(node.scale.z) ? node.scale.z : 1;
          rec.rcsNozzleCount++;
        } else if (node.rotation && !claimedNodes.has(node)) {
          if (node.userData && node.userData.spacefaceGimbal) {
            claimedNodes.add(node);
            flaggedPivots.push(node);
            continue;
          }
          const isBell = lower.indexOf('nozzle') >= 0 || lower.indexOf('bell') >= 0
            || lower.indexOf('drive') >= 0 || lower.indexOf('engine') >= 0
            || lower.indexOf('plume') >= 0 || lower.indexOf('thruster') >= 0
            || lower.indexOf('exhaust') >= 0;
          const isGimbalSocket = isSocket && (lower.indexOf('engine') >= 0 || lower.indexOf('trail') >= 0);
          if ((isBell && !isSocket) || isGimbalSocket) {
            claimedNodes.add(node);
            bellHits.push({ node, lower, isSocket });
          }
        }
        const children = node.children;
        if (children && children.length > 0) {
          for (let i = 0; i < children.length; i++) stack.push(children[i]);
        }
      }
    }
    // Flagged authored pivots take slots next; then name-scan order.
    for (const node of flaggedPivots) {
      const lower = (node.name || '').toLowerCase();
      const spec = node.userData && node.userData.spacefaceGimbal;
      addBellEntry(node, lower, false,
        Number.isFinite(spec && spec.demandScale) ? spec.demandScale : 1);
    }
    for (const hit of bellHits) {
      addBellEntry(hit.node, hit.lower, hit.isSocket,
        hit.lower.indexOf('retro') >= 0 ? 0.55 : 1);
    }
    releaseUnusedPivots(rec);
  }

  // Restore authored materials and reuse the slots without retaining the retired mesh.
  function releaseUnusedPivots(rec) {
    for (let i = rec.bellCount; i < (rec.bells?.length ?? 0); i++) {
      const entry = rec.bells[i];
      if (!entry) continue;
      releaseHeatSkin(entry);
      entry.node = null;
    }
    for (let i = rec.rcsNozzleCount; i < (rec.rcsNozzles?.length ?? 0); i++) {
      const entry = rec.rcsNozzles[i];
      if (entry) entry.node = null;
    }
  }

  function bindEvents(bus, findImpactEntity = null) {
    if (!bus || typeof bus.on !== 'function') return;
    busRef = bus;
    resolveImpactEntity = findImpactEntity;
    const committedImpact = (fn) => (p) => {
      if (p?.reliableGameplayFact === true) return;
      fn(p);
    };
    busSubscribers.push(bus.on('entity:killed', committedImpact(onKilled), { committedPresentation: true }));
    busSubscribers.push(bus.on('entity:spawned', onSpawned, { presentation: true }));
    busSubscribers.push(bus.on('sector:enter', clearSpiralMemory));
    busSubscribers.push(bus.on('run:started', () => { slams.clear(); stills.clear(); }));
    busSubscribers.push(bus.on('save:loaded', clearRunScopedPresentationState));
    busSubscribers.push(bus.on('game:newGame', clearRunScopedPresentationState));
    busSubscribers.push(bus.on('combat:fire', onFire));
    busSubscribers.push(bus.on('weapons:vent', onVent));
    busSubscribers.push(bus.on('combat:damage', committedImpact(onDamage), { committedPresentation: true }));
    busSubscribers.push(bus.on('combat:tumbled', onTumbled, { presentation: true }));
    busSubscribers.push(bus.on('massline:tumbleEnd', onTumbleEnd, { presentation: true }));
    busSubscribers.push(bus.on('physics:impact', onImpact, { presentation: true }));
    busSubscribers.push(bus.on('hazard:enter', onHazardEnter));
    busSubscribers.push(bus.on('hazard:exit', onHazardExit));
    busSubscribers.push(bus.on('jump:chargeStart', onJumpChargeStart));
    busSubscribers.push(bus.on('jump:chargeTick', onJumpChargeTick));
    busSubscribers.push(bus.on('jump:start', onJumpStart));
    busSubscribers.push(bus.on('jump:arrive', onJumpArrive));
    busSubscribers.push(bus.on('jump:chargeAbort', onJumpChargeAbort));
    busSubscribers.push(bus.on('dock:docked', onDocked));
    busSubscribers.push(bus.on('dock:undocked', onUndocked));
    busSubscribers.push(bus.on('player:respawn', onPlayerRespawn));
    busSubscribers.push(bus.on('player:death', onPlayerDeathSlide));
    busSubscribers.push(bus.on('cloak:engaged', onCloakEngaged));
    busSubscribers.push(bus.on('cloak:dropped', onCloakDropped));
    busSubscribers.push(bus.on('ship:swingDash', onSwingDash));
    busSubscribers.push(bus.on('ship:breakRoll', onBreakRoll));
    busSubscribers.push(bus.on('capitalBoss:start', onCapitalBossStart));
    busSubscribers.push(bus.on('ai:telegraph', onTelegraph, { committedPresentation: true }));
    busSubscribers.push(bus.on('ai:doctrinePhase', onDoctrinePhase, { committedPresentation: true }));
    busSubscribers.push(bus.on('ship:breakDenied', onBreakDenied));
    busSubscribers.push(bus.on('combat:subsystemEnabled', onSubsystemEnabled));
    busSubscribers.push(bus.on('charge:stuck', onChargeStuck));
    busSubscribers.push(bus.on('cargo:jettisoned', onJettison));
    busSubscribers.push(bus.on('countermeasure:deployed', onCountermeasure));
    busSubscribers.push(bus.on('beacon:deployed', onBeaconDeployed));
    busSubscribers.push(bus.on('scan:pulse', onScanPulse));
    busSubscribers.push(bus.on('tether:attached', onTetherAttached));
    busSubscribers.push(bus.on('massSeed:staked', (p) => { if (p?.targetId != null) staked.add(p.targetId); }));
    busSubscribers.push(bus.on('massSeed:stakeReleased', (p) => { if (p) staked.delete(p.targetId); }));
    busSubscribers.push(bus.on('tether:released', onTetherLetGo));
    busSubscribers.push(bus.on('tether:broke', onTetherLetGo));
  }

  function unbindEvents() {
    for (const unsub of busSubscribers) {
      if (typeof unsub === 'function') unsub();
    }
    busSubscribers = [];
    busRef = null;
    resolveImpactEntity = null;
    for (const rec of craftMotion.values()) bindings.release(rec);
    craftMotion.clear();
    clearSpiralMemory();
    rememberedPlayerId = null;
    rememberedTargetId = null;
  }

  const finGlowScratch = { r: 0, g: 0, b: 0, intensity: 0 };

  // Cooling-fin blackbody glow at an effective heat (firing heat, floored by god rank for
  // the player). One writer for both the live and settled weapon loops.
  function writeFinGlow(wProp, glow) {
    const fins = wProp && wProp.userData && wProp.userData.coolingFins;
    if (!fins || !fins.length) return;
    for (let f = 0; f < fins.length; f++) {
      const mat = fins[f] && fins[f].material;
      if (!mat) continue;
      if (glow.intensity <= 0) {
        if (mat.emissiveIntensity > 0) mat.emissiveIntensity = 0;
      } else if (mat.emissive && typeof mat.emissive.setRGB === 'function') {
        mat.emissive.setRGB(glow.r, glow.g, glow.b);
        mat.emissiveIntensity = glow.intensity;
      }
    }
  }

  // God-rank running lights: scale whatever the damage driver just wrote this frame (its
  // authored base, flicker and all) by the rank light scale. The damage driver rewrites
  // every damaged/critical frame but leaves operational steady frames alone, so an
  // untouched light (still holding our last write) first has our previous scale divided
  // back out — repeated frames brighten once, never compound.
  function applyRankNavLights(rec, mesh, hull, lightScale) {
    const parts = (mesh.userData && mesh.userData.damageParts)
      || (hull && hull.userData && hull.userData.damageParts) || null;
    const lights = parts && Array.isArray(parts.navLights) ? parts.navLights : null;
    if (!lights || !lights.length) {
      rec.rankNavLights = null;
      rec.rankNavSet = null;
      rec.rankNavScale = 1;
      return;
    }
    if (rec.rankNavLights !== lights || !rec.rankNavSet || rec.rankNavSet.length !== lights.length) {
      rec.rankNavLights = lights;
      rec.rankNavSet = new Float32Array(lights.length).fill(NaN);
      rec.rankNavScale = 1;
    }
    const prevScale = rec.rankNavScale || 1;
    for (let i = 0; i < lights.length; i++) {
      const mat = lights[i] && lights[i].material;
      if (!mat || !Number.isFinite(mat.emissiveIntensity)) continue;
      const cur = mat.emissiveIntensity;
      const last = rec.rankNavSet[i];
      const untouched = Number.isFinite(last)
        && Math.abs(cur - last) <= 1e-3 * Math.max(1, Math.abs(last));
      mat.emissiveIntensity = untouched ? (cur / prevScale) * lightScale : cur * lightScale;
      rec.rankNavSet[i] = mat.emissiveIntensity;
    }
    rec.rankNavScale = lightScale;
  }

  // One local pose per occupant. Snapshot sync still owns the root and primary bank.
  function commitHullPose(hull, rec, scaleX = 1, scaleY = 1, scaleZ = 1) {
    const motion = rec.localPose;
    motion.positionValid = motion.yawValid = true;
    const scaled = scaleX !== 1 || scaleY !== 1 || scaleZ !== 1;
    motion.stretchX = scaleX;
    motion.stretchY = scaleY;
    motion.stretchZ = scaleZ;
    motion.scaleValid = !!hull.scale && (scaled || rec.hullScaleDirty === true);
    if (motion.scaleValid) {
      motion.sx = rec.hullScaleX * scaleX;
      motion.sy = rec.hullScaleY * scaleY;
      motion.sz = rec.hullScaleZ * scaleZ;
      rec.hullScaleDirty = scaled;
    }
    applyLocalMotionPose(hull, motion);
  }

  function updateCraftMicroMotion(entity, mesh, simTime, frameDt, options = {}) {
    if (!entity || !mesh) return;
    const hull = mesh.userData && mesh.userData.hull;
    if (!hull) return;

    const reducedMotion = options.motionReduce === true;
    const dt = Math.min(DT_MAX_S, Math.max(0, Number.isFinite(frameDt) ? frameDt : 0));
    if (dt <= 0) return;
    const rec = getRecord(entity.id, entity.occupantGeneration);
    const motion = rec.localPose;
    // Compare with the last shown frame before anything below overwrites it. A record made by an
    // event has no last frame, and its kick must survive.
    if (rec.presented && presentationBroke(rec, entity, simTime)) resetTransientPose(rec);
    rec.presented = true;
    rec.pace = hullSettlePace(entity.mass);
    rec.frameSim = simTime;
    // The last visible fit belongs to this pose, so a restored wreck never replays the handoff.
    motion.swarmScale = entity.data?.swarmCharacter?.scale;
    motion.swarmId = motion.swarmScale ? entity.data.lootTableId : null;
    const isPlayer = options.playerId != null ? entity.id === options.playerId : entity.isPlayer === true;
    const piloted = isPlayer && options.chase;
    // Local roll is about the pitched fuselage. Keep all the attachments
    // on that same rotation, including the two independently sampled jets.
    if (piloted) motion.rotationOrder = 'ZYX';
    else if (motion.rotationOrder) motion.rotationOrder = 'XYZ';
    // God-rank ship look (fh2-feel-swarm-curve-25): player only, from the live run record
    // the renderer passes as options.run (the same record the rank picker writes).
    const rankParams = isPlayer ? godRankShipParams(swarmRankTotal(options && options.run)) : null;
    if (isPlayer) {
      rememberedPlayerId = entity.id;
      rec.impactYaw = 0;
      rec.impactVelYaw = 0;
    }

    // Player-intent queue: dock/cloak/respawn events carry no entity id — resolve to the
    // player record the first frame it updates after the event.
    if (pendingPlayerActions.length > 0 && isPlayer) {
      for (let i = 0; i < pendingPlayerActions.length; i++) {
        applyPlayerAction(rec, pendingPlayerActions[i], simTime);
      }
      pendingPlayerActions.length = 0;
    }
    // Last-seen kinematics for directional impact decomposition (physics:impact fires mid-tick).
    rec.mass = Number.isFinite(entity.mass) && entity.mass > 0 ? entity.mass : 400;
    rec.px = entity.pos && Number.isFinite(entity.pos.x) ? entity.pos.x : 0;
    rec.pz = entity.pos && Number.isFinite(entity.pos.z) ? entity.pos.z : 0;
    rec.rot = Number.isFinite(entity.rot) ? entity.rot : 0;
    rec.radius = Number.isFinite(entity.radius) && entity.radius > 0 ? entity.radius : 12;
    // Second clamp-lock beat after berth contact — the berth grabs, then seats.
    if (rec.dockClampAt > 0 && simTime >= rec.dockClampAt) {
      rec.dockClampAt = -1;
      rec.recoilVelX -= 0.7;
      rec.flinchShudder = Math.max(rec.flinchShudder, 0.28);
    }
    // Shield-state edge: field re-inflates → the hull inhales; collapses → it exhales.
    const shieldNow = Number.isFinite(entity.shield) ? entity.shield : null;
    if (shieldNow != null && rec.prevShield != null) {
      if (rec.prevShield <= 0 && shieldNow > 0) {
        rec.shieldBreathT0 = simTime;
        rec.shieldBreathDir = 1;
      } else if (rec.prevShield > 0 && shieldNow <= 0) {
        rec.shieldBreathT0 = simTime;
        rec.shieldBreathDir = -1;
      }
    }
    if (shieldNow != null) rec.prevShield = shieldNow;

    if (rec.jumpKick) {
      if (!reducedMotion) {
        rec.recoilVelX += rec.jumpKick;
        rec.flinchShudder = Math.max(rec.flinchShudder, rec.jumpKickShudder || 0);
      }
      rec.jumpKick = 0;
    }
    if (pendingDeathSlide && isPlayer) {
      if (!reducedMotion) {
        rec.deathSlideVel = pendingDeathSlide;
        rec.deathSlideT = 0;
      }
      pendingDeathSlide = null;
    }

    // A stationary ship can die before a spring ever wakes. Cache the
    // fittings on first presentation and on authored hull replacement.
    if (rec.mountMesh !== mesh || rec.mountHull !== hull) scanMountPivots(rec, mesh, hull);

    const wasHeld = rec.squirm;
    rec.squirm = heldAgainstItsWill(entity, isPlayer, options);
    // The Rope takes a fighter's attack from it. An elite or a boss fights on at the end of the line.
    if (rec.squirm && !wasHeld && rec.windupT0 >= 0 && options.tetherTargetId === entity.id
        && !entity.data?.boss && !entity.data?.nemesis && !entity.data?.missionTag
        && entity.data?.runRole !== 'elite') dropWindup(rec);

    // Close the weapon even if the interruption also lets this hull sleep.
    if (rec.windupT0 >= 0) rec.windupCharge = isPlayer ? 0 : windupCharge(simTime - rec.windupT0, rec.windupS);
    hull.userData?.setAttackStroke?.(reducedMotion ? rec.windupCharge * 0.3 : rec.windupCharge);

    // Quiet settled craft: hold the rest pose, skip RCS/gimbal/bell/haul springs.
    {
      const speed0 = entity.vel ? Math.hypot(entity.vel.x, entity.vel.z) : 0;
      const boosting0 = !!(entity.flags && entity.flags.boosting);
      if (craftCosmeticSettled(rec, entity, options, speed0, boosting0)) {
        lastSimTime = simTime;
        if (rec.prevSpeed == null) rec.prevSpeed = speed0;
        rec.prevSpeed = speed0;
        const rot0 = Number.isFinite(entity.rot) ? entity.rot : 0;
        const bank0 = Number.isFinite(entity.bank) ? entity.bank : 0;
        if (rec.prevRot == null) {
          rec.prevRot = rot0;
          rec.prevBank = bank0;
          rec.prevFwdV = 0;
          rec.prevLatV = 0;
          rec.prevYawRate = 0;
        } else {
          rec.prevRot = rot0;
          rec.prevBank = bank0;
        }
        rec.prevVx = entity.vel ? entity.vel.x : 0;
        rec.prevVz = entity.vel ? entity.vel.z : 0;
        rec.fwdAccel = 0;
        rec.hitShare = 1;
        rec.prevBoosting = false;
        rec.rcsMax = 0;
        rec.rcsLat = 0;
        rec.rcsYaw = 0;
        rec.rcsMain = 0;
        if (!rec.rcsFirings) rec.rcsFirings = [];
        else rec.rcsFirings.length = 0;
        // Absolute writes: do not rely on pose-apply having just reset bank/pitch. The flight bank
        // is dropped here exactly as the full path drops it, so going to sleep cannot pop the roll.
        const held = entity.presentation;
        const rollOwned = !!(held && (held.externalShove || held.tumbleRecover
          || held.tumble?.mode === 'drifting'));
        motion.x = motion.y = motion.z = 0;
        motion.rx = piloted || rollOwned || Math.abs(bank0) >= Math.PI * 0.5 ? bank0 : 0;
        motion.rz = Number.isFinite(entity.pitch) ? entity.pitch : 0;
        if (rec.hullYawBase == null) rec.hullYawBase = Number.isFinite(hull.rotation.y) ? hull.rotation.y : 0;
        motion.ry = rec.hullYawBase;
        commitHullPose(hull, rec);
        updateMountArticulation(entity, mesh, hull, dt, options, rankParams, rec);
        return;
      }
    }

    // 1. Recoil, hit and bounce springs, on hull-weighted time.
    const loadDt = dt * rec.pace;
    rec.recoilX = dampedStep(rec.recoilX, rec.recoilVelX, RECOIL_RATE, loadDt);
    rec.recoilVelX = springVel;
    rec.recoilPitch = dampedStep(rec.recoilPitch, rec.recoilVelPitch, RECOIL_RATE, loadDt);
    rec.recoilVelPitch = springVel;
    rec.flinchRoll = dampedStep(rec.flinchRoll, rec.flinchVelRoll, FLINCH_RATE, loadDt);
    rec.flinchVelRoll = springVel;
    rec.flinchPitch = dampedStep(rec.flinchPitch, rec.flinchVelPitch, FLINCH_RATE, loadDt);
    rec.flinchVelPitch = springVel;
    // Clamped: a bounce rocks the ship, it never spins it around.
    rec.impactYaw = clamp(dampedStep(rec.impactYaw, rec.impactVelYaw, IMPACT_YAW_RATE, loadDt), -0.38, 0.38);
    rec.impactVelYaw = springVel;
    const travelDecay = Math.exp(-FLINCH_TRAVEL_DECAY * loadDt);
    rec.flinchX *= travelDecay;
    rec.flinchZ *= travelDecay;
    rec.recoilShudder *= Math.exp(-RECOIL_SHUDDER_DECAY * dt);
    rec.flinchShudder *= Math.exp(-FLINCH_SHUDDER_DECAY * dt);
    // Sub-tumble weapon beat + live solver-tumble precession (bounded pose, retained fields).
    stepSubTumbleReaction(rec, dt, simTime, reducedMotion);

    // 3. Environmental hazard atmospheric buffet
    if (rec.inHazard && !reducedMotion) {
      const hScale = (rec.hazardIntensity || 0.6) * 1.5;
      const buffetDt = Math.min(0.05, dt);
      rec.flinchVelRoll += (Math.sin(simTime * 37.0) + (Math.sin(simTime * 17.0))) * hScale * 4.0 * buffetDt;
      rec.flinchVelPitch += (Math.cos(simTime * 41.0) + (Math.cos(simTime * 19.0))) * hScale * 3.2 * buffetDt;
      rec.flinchShudder = Math.max(rec.flinchShudder, hScale * 0.12);
    }

    const speed = entity.vel ? Math.hypot(entity.vel.x, entity.vel.z) : 0;
    rec.prevSpeed = speed;
    const isBoosting = !!(entity.flags && entity.flags.boosting);

    // 5. Hyperspace drive spool-up reactor vibration
    let jumpShudderX = 0;
    let jumpShudderZ = 0;
    if (rec.jumpCharging && !reducedMotion) {
      const p = Math.max(0, Math.min(1, rec.jumpProgress || 0));
      const jAmp = Math.pow(p, 2.5) * 0.045;
      rec.recoilShudder = Math.max(rec.recoilShudder, p * 0.4);
      jumpShudderX = Math.sin(simTime * 230.0) * jAmp;
      jumpShudderZ = Math.cos(simTime * 210.0) * jAmp;
    }

    // 6. Boost powerplant micro-vibration
    let boostJitterX = 0;
    let boostJitterY = 0;
    if (!reducedMotion && isBoosting && speed > 20) {
      const vFreq = simTime * 190.0;
      boostJitterX = Math.sin(vFreq) * 0.022;
      boostJitterY = Math.cos(vFreq * 1.3) * 0.018;
    }

    // 8. Aerospace locomotion: RCS demand, bell gimbal, boost ignition (presentation only)
    lastSimTime = simTime;
    const rot = Number.isFinite(entity.rot) ? entity.rot : 0;
    const cf = Math.cos(rot);
    const sf = Math.sin(rot);
    const vx = entity.vel && Number.isFinite(entity.vel.x) ? entity.vel.x : 0;
    const vz = entity.vel && Number.isFinite(entity.vel.z) ? entity.vel.z : 0;
    const fwdV = vx * cf + vz * sf;
    const latV = vx * -sf + vz * cf;
    const observedYawRate = rec.prevRot == null ? 0 : wrapAngle(rot - rec.prevRot) / dt;
    // In twin-stick / mouse-aim / worker-interpolated poses, entity.angVel can sit at finite 0
    // while entity.rot rotates smoothly; fall back to observed rot delta whenever angVel is ~0.
    const yawRate = (Number.isFinite(entity.angVel) && Math.abs(entity.angVel) > 1e-3)
      ? entity.angVel
      : observedYawRate;

    // Signed flight-computer demand when published; otherwise synthesize pseudo-demand from
    // observed motion deltas so drones and assist trims still justify their attitude puffs.
    const frame = entity._flightFrame || null;
    let actuators = frame && frame.actuators ? frame.actuators : null;
    if (!actuators) {
      if (!rec.actFallback) rec.actFallback = { lateral: 0, yaw: 0, reverse: 0, main: 0 };
      const firstObs = rec.prevRot == null;
      const yawAccel = firstObs ? 0 : (yawRate - rec.prevYawRate) / dt;
      const latAccel = firstObs ? 0 : (latV - rec.prevLatV) / dt;
      const fwdAccel = firstObs ? 0 : (fwdV - rec.prevFwdV) / dt;
      rec.actFallback.lateral = latAccel * RCS_OBSERVED_LAT_GAIN;
      rec.actFallback.yaw = yawAccel * RCS_OBSERVED_YAW_GAIN;
      rec.actFallback.reverse = Math.max(0, -fwdAccel) * RCS_OBSERVED_FWD_GAIN;
      rec.actFallback.main = Math.max(0, fwdAccel) * RCS_OBSERVED_FWD_GAIN;
      actuators = rec.actFallback;
    }
    const sc = defaultActuatorScale;
    const latRaw = Number.isFinite(actuators.lateral) ? actuators.lateral : 0;
    const yawRaw = Number.isFinite(actuators.yaw) ? actuators.yaw : 0;
    const mainRaw = Number.isFinite(actuators.main) ? actuators.main : 0;
    const latN = clamp(latRaw / sc.strafe, -1, 1);
    const yawN = clamp(yawRaw / sc.yaw, -1, 1);
    const mainN = clamp(mainRaw / sc.main, 0, 1);
    rec.rcsLat = latN;
    rec.rcsYaw = yawN;
    rec.rcsMain = mainN;

    if (!rec.rcsPose) rec.rcsPose = { x: 0, z: 0, rot: 0, radius: 6 };
    if (!rec.rcsFirings) rec.rcsFirings = [];
    const epos = entity.pos || null;
    rec.rcsPose.x = epos && Number.isFinite(epos.x) ? epos.x : 0;
    rec.rcsPose.z = epos && Number.isFinite(epos.z) ? epos.z : 0;
    rec.rcsPose.rot = rot;
    rec.rcsPose.radius = Number.isFinite(entity.radius) && entity.radius > 0 ? entity.radius : 6;
    const firings = resolveRcsFirings(actuators, rec.rcsPose, sc, rec.rcsFirings);

    let rcsMax = 0;
    let pushX = 0;
    let pushZ = 0;
    for (let i = 0; i < firings.length; i++) {
      const f = firings[i];
      if (f.intensity > rcsMax) rcsMax = f.intensity;
      pushX += f.pushX * f.intensity;
      pushZ += f.pushZ * f.intensity;
    }
    rec.rcsMax = rcsMax;
    // The hull rides WITH the push (reaction physics, centimeters): exhaust kicks one way,
    // multi-ton hull answers the other. Ship-local: +X forward, +Z starboard.
    const rcsKickFwd = (pushX * cf + pushZ * sf) * 0.035;
    const rcsKickLat = (pushX * -sf + pushZ * cf) * 0.035;
    const rcsRoll = yawN * 0.012;
    const bankNow = Number.isFinite(entity.bank) ? entity.bank : 0;
    const pitchRate = rec.prevRot == null ? 0 : (bankNow - rec.prevBank) / dt;
    const rcsPitchKick = clamp(pitchRate * 0.03, -0.02, 0.02);
    // CX-086 presentation-only hull banking: roll hulls into turns up to 25° for both player
    // and enemy ships without mutating sim entity.bank.
    const pose = entity.presentation;
    const tumbleState = pose && pose.tumble;
    const isTumblingPose = !!(pose?.tumbleRecover || (tumbleState &&
      (tumbleState.mode === 'tumbling' || tumbleState.mode === 'drifting' || tumbleState.recovering)));
    // The bend in world velocity distinguishes a powered carve from yawing
    // across a straight trail. The lateral component in hull space alone
    // has the wrong sign while the nose leads the turn.
    const bank = rec.bankInput;
    bank.speedSq = vx * vx + vz * vz;
    const along = rec.prevVx * vx + rec.prevVz * vz;
    bank.pathTurn = along > 16 && dt > 0 && !pose?.externalShove
      ? (rec.prevVx * vz - rec.prevVz * vx) / (along * dt) : 0;
    bank.yawRate = yawRate;
    bank.yawCommand = yawN;
    bank.lateralCommand = latN;
    bank.bankAuthority = hullBankAuthorityFor(entity);
    bank.reducedMotion = reducedMotion;
    rec.turnBank = isTumblingPose || piloted ? 0
      : integrateHullBank(rec.turnBank, targetHullBankRad(bank), dt, bank.bankAuthority);

    // Throttle load: the real velocity change along the hull. Turning the nose is not braking, and
    // a step no drive can make is a hit, which the springs above already answer.
    const dvx = vx - rec.prevVx;
    const dvz = vz - rec.prevVz;
    const driven = rec.prevRot != null && !isTumblingPose && !pose?.externalShove
      && Math.hypot(dvx, dvz) < ACCEL_FULL * 1.3 * dt + 5;
    const accelDecay = Math.exp(-ACCEL_FILTER_RATE * dt);
    rec.fwdAccel = rec.fwdAccel * accelDecay
      + (driven ? (dvx * cf + dvz * sf) / dt : 0) * (1 - accelDecay);
    const accelLoad = clamp01((Math.abs(rec.fwdAccel) - ACCEL_DEADZONE) / (ACCEL_FULL - ACCEL_DEADZONE));
    const surgeTarget = accelLoad * (rec.fwdAccel > 0 ? ACCEL_SQUAT_PITCH : BRAKE_DIVE_PITCH);
    const surgeLoading = Math.abs(surgeTarget) > Math.abs(rec.accelSurge)
      || surgeTarget * rec.accelSurge < 0;
    rec.accelSurge += (surgeTarget - rec.accelSurge)
      * (1 - Math.exp(-(surgeLoading ? LOAD_RATE : LOAD_RETURN_RATE) * loadDt));
    if (accelLoad === 0 && Math.abs(rec.accelSurge) < SETTLED_SPRING_EPS) rec.accelSurge = 0;
    // Everything that moved the hull rocks it. A tumble or an admitted shove already owns the pose.
    // A strafe leans over the way it is pushed, further from behind, where the turn bank is not drawn.
    const rocked = rec.prevRot != null && !isTumblingPose && !pose?.externalShove;
    const joltF = rocked ? dvx * cf + dvz * sf : 0, joltL = rocked ? dvz * cf - dvx * sf : 0;
    // A sideways pull a hull could make itself is a turn, and the bank has that. On a Rope it is the Rope.
    const unread = actuators === rec.actFallback, own = ACCEL_FULL * 2 * dt;
    stepHullRock(rec.rock, loadDt, joltF, joltL,
      unread ? clamp(joltF, -own, own) : rocked ? ((actuators.main || 0) - (actuators.reverse || 0)) * dt : 0,
      unread || !((rec.lineLean || 0) > 0.02) ? clamp(joltL, -own, own) : rocked ? latRaw * dt : 0,
      rocked && !unread ? latN * (piloted ? 1 : 0.5) * clamp01(1 - Math.abs(bank.pathTurn)) : 0);

    rec.prevVx = vx;
    rec.prevVz = vz;
    rec.prevBank = bankNow;
    rec.prevRot = rot;
    rec.prevFwdV = fwdV;
    rec.prevLatV = latV;
    rec.prevYawRate = yawRate;

    // Massline swing-dash: bank into the arc (toward lateral velocity) + stretch along the
    // swing axis. The slingshot finally has a body.
    let swingBank = 0;
    let swingStretch = 0;
    if (rec.swingDashT0 >= 0) {
      const sk = (simTime - rec.swingDashT0) / SWING_DASH_S;
      // sk < 0 = stale T0 from a dead sim epoch: recs outlive game transitions and simTime
      // resets to ~0; a retrograde envelope must expire, never evaluate (see materialize below —
      // its cubic produced the −1.3e7 hull scales seen live 2026-09-25).
      if (!Number.isFinite(sk) || sk < 0 || sk >= 1) {
        rec.swingDashT0 = -1;
      } else {
        const env = Math.sin(sk * Math.PI) * (reducedMotion ? 0.5 : 1);
        swingBank = env * SWING_BANK_MAX * (latV >= 0 ? 1 : -1);
        swingStretch = env * SWING_STRETCH_MAX;
      }
    }

    // Break roll: the hull turns one full revolution about its long axis across the dodge
    // window (drawn pose only — the sim impulse already moved the body sideways). The same
    // retrograde guard as the swing envelope: a stale T0 from a dead sim epoch expires.
    let breakRollAngle = 0;
    let breakRollEnv = 0;
    if (rec.breakRollT0 >= 0) {
      const bk = (simTime - rec.breakRollT0) / BREAK_ROLL_S;
      if (!Number.isFinite(bk) || bk < 0 || bk >= 1) {
        rec.breakRollT0 = -1;
      } else {
        const scale = reducedMotion ? BREAK_ROLL_REDUCED_SCALE : 1;
        // Full motion: one eased revolution (snaps in, settles out; 360 degrees lands on the
        // rest pose). Reduced motion: a partial tilt that returns to level, never a snap back.
        const eased = bk * bk * (3 - 2 * bk);
        breakRollAngle = reducedMotion
          ? rec.breakRollDir * Math.sin(bk * Math.PI) * Math.PI * scale
          : rec.breakRollDir * eased * Math.PI * 2;
        breakRollEnv = Math.sin(bk * Math.PI) * scale;
      }
    }

    // Break-roll wingtip vapour + denied-break sputter, drawn through the same cold-gas
    // pulse seam as ordinary RCS trim (ship:rcsPulse → VFX puffs): vapour streams from both
    // wingtips while the hull comes around; a refused break sputters from the corner jet on
    // the break side for a few beats. Puffs are particles, not hull motion, so they still
    // read under reduced motion where the shudder offset is disabled.
    rec.breakPuffCd = Math.max(0, (rec.breakPuffCd || 0) - dt);
    if (busRef && entity.pos && rec.breakPuffCd <= 0) {
      const cosR = Math.cos(entity.rot || 0);
      const sinR = Math.sin(entity.rot || 0);
      const rx = -sinR;
      const rz = cosR;
      const radius = rec.radius > 0 ? rec.radius : 12;
      if (breakRollEnv > 0) {
        const halfW = radius * 0.95;
        const inten = (0.35 + 0.6 * breakRollEnv) * (reducedMotion ? 0.6 : 1);
        for (const s of [-1, 1]) {
          emitRcsPulse(entity, {
            x: entity.pos.x + rx * halfW * s,
            z: entity.pos.z + rz * halfW * s,
            dirX: rx * s * 0.7 - cosR * 0.7,
            dirZ: rz * s * 0.7 - sinR * 0.7,
            intensity: inten,
          }, false);
        }
        rec.breakPuffCd = 0.09;
      } else if (rec.breakDeniedT0 >= 0) {
        const age = simTime - rec.breakDeniedT0;
        if (!Number.isFinite(age) || age < 0 || age > 0.3) {
          rec.breakDeniedT0 = -1;
        } else {
          const s = rec.breakDeniedDir;
          emitRcsPulse(entity, {
            x: entity.pos.x + rx * radius * 0.8 * s + cosR * radius * 0.3,
            z: entity.pos.z + rz * radius * 0.8 * s + sinR * radius * 0.3,
            dirX: rx * s,
            dirZ: rz * s,
            intensity: reducedMotion ? 0.45 : 0.7,
          }, false);
          rec.breakPuffCd = 0.1;
        }
      }
    }

    // Critical-hull list: a dying craft carries a fixed seeded list with periodic strain
    // coughs and a sputtering gimbal — it reads dying before the kill lands.
    let critList = 0;
    let critCough = 0;
    const hullMax = Number.isFinite(entity.hullMax) && entity.hullMax > 0 ? entity.hullMax : 0;
    if (hullMax > 0 && Number.isFinite(entity.hull)) {
      const frac = entity.hull / hullMax;
      if (frac < CRIT_HULL_FRAC) {
        const sev = 1 - Math.max(0, frac) / CRIT_HULL_FRAC;
        critList = (Math.sin(rec.idlePhase) < 0 ? -1 : 1) * CRIT_LIST_MAX * sev;
        if (!reducedMotion) {
          const c = Math.sin(simTime * 1.7 + rec.idlePhase * 2.3);
          critCough = Math.pow(Math.max(0, c), 14) * 0.02 * sev;
          rec.flinchShudder = Math.max(rec.flinchShudder, critCough * 6);
          rec.gimbalYaw += Math.sin(simTime * 9.7 + rec.idlePhase) * 0.028 * sev;
        }
      }
    }

    rec.critLean += (critList - rec.critLean) * (1 - Math.exp(-3 * loadDt));

    // Boost rising edge: afterburner light-off punch, gimbal snap, plume flare window.
    if (isBoosting && !rec.prevBoosting) {
      rec.boostFlashT = BOOST_FLASH_S;
      rec.recoilVelX -= BOOST_IGNITION_KICK;
      rec.gimbalYaw += 0.045;
      rec.gimbalPitch -= 0.03;
      rec.recoilShudder = Math.max(rec.recoilShudder, 0.3);
    }
    rec.prevBoosting = isBoosting;
    if (rec.boostFlashT > 0) rec.boostFlashT = Math.max(0, rec.boostFlashT - dt);

    // Engine bells steer with stern-local demand (translation minus yaw couple): the drive
    // visibly aims the push. Pitch nods with main-drive power.
    // A weapon that staggered the helm also interrupts the drive: the bells flash their heat
    // skin and the servos flail for the length of the beat. Existing material state only.
    if (rec.subTumbleSpoolNow > 0.001) {
      rec.bellHeat = Math.max(rec.bellHeat || 0, SUB_TUMBLE_BELL_HEAT * rec.subTumbleSpoolNow);
      if (!reducedMotion) rec.recoilShudder = Math.max(rec.recoilShudder, 0.10 * rec.subTumbleSpoolNow);
    }
    const driveHeat = isBoosting ? 1 : mainN;
    rec.bellHeat = integrateBellHeat(rec.bellHeat || 0, driveHeat, dt);
    if (!((rec.bellHeat || 0) < 0.004 && rec.bellCool)) {
      applyBellThermal(rec, rec.bellHeat, !!(options && options.flashReduce));
      rec.bellCool = rec.bellHeat < 0.004;
    }
    if (!rec.slipstream) rec.slipstream = { active: false, intensity: 0, side: 0, yawCouple: 0 };
    resolveSlipstreamInto({
      throttle: mainN,
      boosting: isBoosting,
      lateralSpeed: latV,
      yawRate,
      lateralDemand: latN,
      yawDemand: yawN,
    }, rec.slipstream);
    // Through the roll the slipstream hiss demand peaks mid-turn (audio only — the drawn
    // vapour is the wingtip pulse stream above, emitted earlier in this update).
    if (breakRollEnv > 0) {
      rec.slipstream.active = true;
      rec.slipstream.intensity = Math.max(rec.slipstream.intensity || 0, breakRollEnv);
    }
    const gimbalScale = reducedMotion ? 0.5 : 1.0;
    const targetGimbalYaw = (yawN - latN) * GIMBAL_YAW_MAX * gimbalScale;
    const targetGimbalPitch = -mainN * GIMBAL_PITCH_MAX * gimbalScale;
    const gimbalK = 1 - Math.exp(-GIMBAL_SMOOTH * dt);
    rec.gimbalYaw += (targetGimbalYaw - rec.gimbalYaw) * gimbalK;
    rec.gimbalPitch += (targetGimbalPitch - rec.gimbalPitch) * gimbalK;

    // Subsystem reboot self-test: a short control-check sweep on the gimbal plus a roll rock,
    // the way a pilot wiggles the stick after a bus comes back.
    let rebootRock = 0;
    if (rec.rebootT0 >= 0) {
      const rk = (simTime - rec.rebootT0) / REBOOT_S;
      if (!Number.isFinite(rk) || rk < 0 || rk >= 1) {
        rec.rebootT0 = -1;
      } else {
        const renv = 1 - rk;
        rec.gimbalYaw += Math.sin(rk * Math.PI * 4) * 0.10 * renv;
        rebootRock = Math.sin(rk * Math.PI * 2) * 0.022 * renv;
      }
    }
    // Battle-damage drive correction: the servos hunt for the vector, so the bells flail a few
    // degrees while the hull staggers and settle as the beat ends. Reduced motion keeps a smaller
    // mechanical tick (hardware state, not the body's vestibular pose).
    if (rec.subTumbleSpoolNow > 0.001) {
      const p = simTime * 33.0 + rec.idlePhase;
      const flail = (reducedMotion ? 0.35 : 1) * rec.subTumbleSpoolNow;
      rec.gimbalYaw += Math.sin(p) * 0.085 * flail;
      rec.gimbalPitch += Math.cos(p * 0.87) * 0.055 * flail;
    }
    // Plume flare is multiplicative over the drive-state base (which resets scale every
    // frame): unapply last frame's factor first so mock graphs without a drive driver
    // cannot compound, then apply this frame's.
    const boostFlash01 = rec.boostFlashT > 0 ? rec.boostFlashT / BOOST_FLASH_S : 0;
    const flare = 1 + boostFlash01 * 1.1 + (isBoosting ? 0.15 : 0);
    for (let i = 0; i < rec.bellCount; i++) {
      const b = rec.bells[i];
      const node = b.node;
      if (!node || !node.rotation) continue;
      const ds = b.demandScale == null ? 1 : b.demandScale;
      const turn = node.rotation, yaw = b.baseY + rec.gimbalYaw * ds, pitch = b.baseZ + rec.gimbalPitch * ds;
      // A bell that has settled is left alone: each write re-measures the whole hull.
      if (Math.abs(turn.y - yaw) > GIMBAL_STILL || Math.abs(turn.z - pitch) > GIMBAL_STILL) {
        if (turn.isEuler) turn.set(turn.x, yaw, pitch);
        else { turn.y = yaw; turn.z = pitch; }
      }
      if (b.isPlume && !b.isSocket && node.scale) {
        if (rec.flareApplied !== 1 && rec.flareApplied > 0) {
          node.scale.x /= rec.flareApplied;
          node.scale.y /= rec.flareApplied;
          node.scale.z /= rec.flareApplied;
        }
        if (flare !== 1) {
          node.scale.x *= flare;
          node.scale.y *= flare;
          node.scale.z *= flare;
        }
      }
    }
    rec.flareApplied = flare;
    // RCS nozzle hardware breathes with total attitude effort (absolute set; we own it). A
    // stagger adds the cold-gas correction beat on top: the hardware visibly answers the hit.
    const nozzlePulse = (1 + rcsMax * 0.4)
      * (1 + rec.subTumbleRcsNow * (0.20 + 0.20 * Math.sin(simTime * 41.0 + rec.idlePhase)));
    for (let i = 0; i < rec.rcsNozzleCount; i++) {
      const nz = rec.rcsNozzles[i];
      const node = nz.node;
      if (!node || !node.scale) continue;
      node.scale.x = nz.baseSX * nozzlePulse;
      node.scale.y = nz.baseSY * nozzlePulse;
      node.scale.z = nz.baseSZ * nozzlePulse;
    }

    // Throttled cold-gas puff emission for VFX (top two nozzles: a couple reads as a
    // pair). Culled meshes stay silent. VFX skips owners already served by the production
    // RCS path, so player and NPCs share this seam without double-puffing.
    rec.rcsPulseCd -= dt;
    if (busRef && rcsMax >= RCS_PULSE_MIN_INTENSITY && rec.rcsPulseCd <= 0
        && mesh.visible !== false && firings.length > 0) {
      let i0 = 0;
      for (let i = 1; i < firings.length; i++) {
        if (firings[i].intensity > firings[i0].intensity) i0 = i;
      }
      emitRcsPulse(entity, firings[i0], false);
      let i1 = -1;
      for (let i = 0; i < firings.length; i++) {
        if (i === i0) continue;
        if (i1 < 0 || firings[i].intensity > firings[i1].intensity) i1 = i;
      }
      if (i1 >= 0 && firings[i1].intensity >= RCS_PULSE_MIN_INTENSITY) {
        emitRcsPulse(entity, firings[i1], false);
      }
      rec.rcsPulseCd = reducedMotion ? RCS_PULSE_COOLDOWN_REDUCED_S : RCS_PULSE_COOLDOWN_S;
    }

    // 8b. Line haul — a taut tether leans both hulls toward the line and stretches a light one.
    if (options && options.tetherActive && options.tetherTargetId != null) {
      rememberedTargetId = options.tetherTargetId;
    }
    let haulTargetLean = 0;
    let haulTargetStretch = 0;
    const haulInvolved = !!(options && options.tetherActive
      && (entity.id === options.playerId || entity.id === options.tetherTargetId));
    let haulDirX = 0;
    let haulDirZ = 0;
    let haulOtherKnown = false;
    if (haulInvolved && options.tetherLoad > 0.05 && options.entities
        && typeof options.entities.get === 'function') {
      const otherId = entity.id === options.playerId ? options.tetherTargetId : options.playerId;
      const other = options.entities.get(otherId);
      if (other && other.pos && entity.pos) {
        const hdx = other.pos.x - entity.pos.x;
        const hdz = other.pos.z - entity.pos.z;
        const hlen = Math.hypot(hdx, hdz);
        if (hlen > 1) {
          rec.linePullFwd = (hdx * cf + hdz * sf) / hlen;
          rec.linePullLat = (hdx * -sf + hdz * cf) / hlen;
          haulDirX = hdx / hlen;
          haulDirZ = hdz / hlen;
          haulOtherKnown = true;
          const taut = TAUT_LINE_PHASES.has(options.tetherPhase);
          const loadPose = (taut ? 1 : 0.35) * clamp(options.tetherLoad, 0, 1);
          haulTargetLean = loadPose;
          haulTargetStretch = clamp(loadPose * massYieldScale(rec.mass), 0, 1);
        }
      }
    }
    if (!rec.lineLatched && haulTargetLean > 0.3) {
      rec.lineLatched = true;
      rec.flinchShudder = Math.max(rec.flinchShudder, 0.18);
      rec.impactVelYaw += rec.linePullLat * 0.35;
    }
    if (haulTargetLean < 0.05) rec.lineLatched = false;
    const haulFollow = rec.lineRelease > 0 ? LINE_RELEASE_FOLLOW : LINE_HAUL_FOLLOW;
    if (rec.lineRelease > 0) rec.lineRelease = Math.max(0, rec.lineRelease - dt);
    const haulBlend = 1 - Math.exp(-haulFollow * dt);
    rec.lineLean += (haulTargetLean - rec.lineLean) * haulBlend;
    rec.lineStrain += (haulTargetStretch - rec.lineStrain) * haulBlend;

    // Tow-lock glyph at the hitch: while the line is latched taut, pulse the short streak
    // cue on the hull edge facing the other end. Slack or released lines stay silent.
    rec.towGlyphCd = Math.max(0, (rec.towGlyphCd || 0) - dt);
    const towLocked = haulInvolved && haulOtherKnown && rec.lineLatched && rec.towGlyphCd <= 0
      && TAUT_LINE_PHASES.has(options.tetherPhase)
      && entity.pos && Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z);
    if (towLocked) {
      rec.towGlyphCd = TOW_GLYPH_INTERVAL_S;
      const hitchR = (Number.isFinite(rec.radius) && rec.radius > 0 ? rec.radius : 12) * 0.75;
      emitTowGlyph(entity, entity.pos.x + haulDirX * hitchR, entity.pos.z + haulDirZ * hitchR, haulDirX, haulDirZ);
    }

    const haulVis = reducedMotion ? 0.45 : 1;
    if (!rec.haulPose) {
      rec.haulPose = { x: 1, y: 1, z: 1, shiftX: 0, shiftZ: 0, bank: 0, yaw: 0 };
    }
    lineHaulPose(rec.lineStrain * haulVis, rec.lineLean * haulVis, rec.linePullFwd, rec.linePullLat, rec.haulPose);
    const haulShiftX = rec.haulPose.shiftX;
    const haulShiftZ = rec.haulPose.shiftZ;

    // 9. High frequency shudder synthesis
    const shudderPhase = simTime * 140.0;
    const totalShudder = (rec.recoilShudder + rec.flinchShudder) * (reducedMotion ? 0.2 : 1.0);
    // A hull about to come apart shakes when it is asked for anything: a hit, a wall, a line gone taut.
    rec.weak = hullMax > 0 && entity.hull / hullMax < WEAK_HULL_FRAC;
    if (rec.weak && rec.lineLean > 0.5 && !(simTime - rec.strainShakeAt < STRAIN_CREAK_S)) rec.strainShakeAt = simTime;
    const shudderOffset = totalShudder > 0.002
      ? Math.sin(shudderPhase) * totalShudder * 0.35
      : 0;

    // Tumble loft: knocked hulls rise off the plane while the solver tumble runs (reduced motion
    // keeps them flat), then settle back as it clears.
    const loftTarget = reducedMotion ? 0 : tumbleLoftTarget(entity);
    const loftCurrent = rec.tumbleLoft || 0;
    const loftRate = loftTarget > loftCurrent ? TUMBLE_LOFT_RISE_RATE : TUMBLE_LOFT_FALL_RATE;
    rec.tumbleLoft = reducedMotion ? 0
      : Math.abs(loftTarget - loftCurrent) < 1e-4 ? loftTarget
        : loftCurrent + (loftTarget - loftCurrent) * (1 - Math.exp(-loftRate * dt));

    // One pose, in order: the commanded bank and pitch, then one bounded hit response, then the
    // fitted parts (updateMountArticulation). Local space: +X forward, +Y up, +Z lateral.
    const hitScale = reducedMotion ? REDUCED_HIT_SCALE : 1;
    rec.hitShare += ((pose?.externalShove ? 0 : 1) - rec.hitShare)
      * (1 - Math.exp(-SHOVE_HANDOFF_RATE * dt));
    let hitX = (rec.recoilX + rec.flinchX) * hitScale;
    let hitZ = rec.flinchZ * hitScale + (reducedMotion ? 0 : shudderOffset);
    const hitTravel = Math.hypot(hitX, hitZ);
    if (hitTravel > 1e-6) {
      const limit = clamp(rec.radius * HIT_TRAVEL_RADII, HIT_TRAVEL_MIN_WU, HIT_TRAVEL_MAX_WU);
      const keep = softLimit(hitTravel, limit) / hitTravel;
      hitX *= keep;
      hitZ *= keep;
    }
    const hitRoll = softLimit((rec.flinchRoll * hitScale + rec.subTumbleRoll) * rec.hitShare,
      HIT_ROLL_MAX);
    const hitPitch = softLimit(rec.recoilPitch * hitScale
      + (rec.flinchPitch * hitScale + rec.subTumblePitch) * rec.hitShare, HIT_PITCH_MAX);
    // The mass slides against the throttle: aft under power, forward under braking.
    const surgeShiftX = rec.accelSurge * 0.8;
    if (!reducedMotion) {
      motion.x = hitX + boostJitterX - surgeShiftX + jumpShudderX + rcsKickFwd
        + haulShiftX;
      motion.y = boostJitterY + rec.subTumbleHeave + rec.tumbleLoft;
      motion.z = hitZ + jumpShudderZ + rcsKickLat
        + haulShiftZ;
    } else {
      motion.x = hitX + rcsKickFwd * 0.3 + haulShiftX;
      motion.y = 0;
      motion.z = hitZ + rcsKickLat * 0.3 + haulShiftZ;
    }

    if (rec.deathSlideT >= 0 && entity.pos && mesh && mesh.position) {
      rec.deathSlideT += dt;
      if (reducedMotion || rec.deathSlideT >= DEATH_SLIDE_S) {
        rec.deathSlideT = -1;
        rec.deathSlideVel = null;
      } else {
        const offset = deathSlideOffset(rec.deathSlideVel, rec.deathSlideT);
        const hulls = [];
        const entities = options.entities;
        if (entities && typeof entities.forEach === 'function') {
          entities.forEach((other) => {
            if (!other || other.id === entity.id || !other.pos) return;
            if (other.type !== 'ship' && other.type !== 'station' && other.type !== 'asteroid') return;
            hulls.push({
              id: other.id,
              x: other.pos.x,
              z: other.pos.z,
              r: other.radius || 8,
            });
          });
        }
        clampSlideAgainstHulls(entity.pos, offset, hulls, entity.id);
        // The root may be camera-relative. Project the world slide into its local basis.
        const yaw = mesh.rotation?.y ?? -rec.rot;
        const cos = Math.cos(yaw), sin = Math.sin(yaw);
        motion.x += offset.x * cos - offset.z * sin;
        motion.z += offset.x * sin + offset.z * cos;
      }
    }

    // CX-086: presentation-only turn banking replaces sim bank on normal flight (bounded <= 25°),
    // leaving tumble/recovery roll untouched.
    motion.rx = hull.rotation.x;
    motion.rz = hull.rotation.z;
    if (!piloted && !isTumblingPose && Math.abs(bankNow) < Math.PI * 0.5) {
      // The external impulse spring owns the base roll until it settles.
      motion.rx += rec.turnBank - (pose?.externalShove ? 0 : bankNow);
    }
    motion.rx += (rcsRoll + swingBank + rebootRock
      + rec.critLean + critCough + rec.haulPose.bank) * (reducedMotion ? 0.3 : 1.0);
    // The break roll itself: a full turn about the long axis (already reduced-motion scaled).
    motion.rx += breakRollAngle;
    motion.rx += rec.rock.outRoll * (reducedMotion ? 0.3 : 1.0);
    motion.rz += (rec.accelSurge + rcsPitchKick + rec.rock.outPitch) * (reducedMotion ? 0.3 : 1.0);
    motion.rx += hitRoll;
    motion.rz += hitPitch;
    const ownPose = reducedMotion ? 0.3 : 1;
    let ownYaw = 0;
    if (rec.latchAt >= 0) {
      const t = (simTime - rec.latchAt) * rec.pace;
      const turn = rec.latchYaw * latchSettle(t) * ownPose;
      // Your own nose never leaves the pointer, so your ship leans into the bite instead of turning.
      if (isPlayer) motion.rx += turn; else ownYaw += turn;
      if (!(t >= 0 && t < LATCH_S)) rec.latchAt = -1;
    }
    if (rec.squirm) {
      const t = Math.floor(simTime * 10) / 10;
      ownYaw += SQUIRM_YAW * Math.sin(Math.PI * 5 * t) * ownPose;
      motion.rx += SQUIRM_ROLL * Math.sin(Math.PI * 3.4 * t) * ownPose;
      if (!(Math.abs(simTime - rec.squirmPuffAt) < SQUIRM_PUFF_S)) {
        rec.squirmPuffAt = simTime;
        const you = craftMotion.get(rememberedPlayerId);
        const dx = rec.px - (you ? you.px : 0), dz = rec.pz - (you ? you.pz : 0);
        const d = Math.hypot(dx, dz) || 1;
        squirmPuff.x = rec.px - dx / d * rec.radius * 0.8;
        squirmPuff.z = rec.pz - dz / d * rec.radius * 0.8;
        squirmPuff.dirX = -dx / d;
        squirmPuff.dirZ = -dz / d;
        emitRcsPulse(entity, squirmPuff, false);
      }
    }
    // Impact yaw swing on the hull channel — unowned here (entity sync only resets the root yaw,
    // which is −entity.rot, so sim-frame yaw writes mirrored). Absolute set around the authored
    // base, spring-decays back to it; for the player hull that channel is the heading itself, so
    // the stagger helm loss is NPC-only and the player keeps every degree of authored heading.
    const recoverYawTrim = !isPlayer && entity.presentation && entity.presentation.tumble
      && Number.isFinite(entity.presentation.tumble.recoverYawTrim)
      ? entity.presentation.tumble.recoverYawTrim
      : 0;
    const hullYawOffset = isPlayer
      ? 0
      : clamp((rec.impactYaw + rec.haulPose.yaw + recoverYawTrim) * (reducedMotion ? 0.3 : 1.0) + rec.subTumbleYaw + ownYaw, -0.62, 0.62);
    motion.ry = (rec.hullYawBase || 0) - hullYawOffset;
    if (rec.windupT0 >= 0) {
      const age = simTime - rec.windupT0;
      if (!Number.isFinite(age) || age < 0 || age >= rec.windupS + WINDUP_TAIL_S) rec.windupT0 = -1;
      else if (!isPlayer) {
        const d = entity.data || {};
        const row = WINDUP_POSES[d.enemyTypeId || d.lootTableId || d.archetypeId] || WINDUP_POSES.default;
        const p = windupPose(row, age, rec.windupS, reducedMotion, Math.sin(rec.idlePhase) < 0 ? -1 : 1, windupScratch);
        motion.x -= Math.min(WINDUP_BACK_MAX_WU, p.back * 2 * rec.radius);
        motion.rz -= p.pitch;
        motion.rx += p.roll;
        motion.ry += p.yaw;
      }
    }
    let setDownActive = false;
    if (rec.setDownT0 >= 0 && !isPlayer) {
      const setDownVisible = mesh.visible !== false && wreckMeshPresenting(mesh);
      if (!rec.setDownSeen) {
        if (!setDownVisible) {
          // Hold the drop until the authored hull is actually visible (never burn it behind a cold load).
          rec.setDownT0 = simTime;
          rec.setDownHeld = true;
        } else {
          // Re-anchor if the start stamp came from before a clock reset or a hidden wait.
          if (simTime < rec.setDownT0 || rec.setDownHeld) rec.setDownT0 = simTime;
          rec.setDownHeld = false;
          rec.setDownSeen = true;
        }
      }
      if (rec.setDownSeen) {
        const age = simTime - rec.setDownT0;
        const row = rec.setDownRow || BOSS_SET_DOWN.default;
        const hand = Math.sin(rec.idlePhase) < 0 ? -1 : 1;
        const s = bossSetDownSample(age, row, reducedMotion, setDownScratch, hand);
        if (s.done) {
          rec.setDownT0 = -1;
          rec.setDownRow = null;
          rec.setDownSeen = false;
          rec.setDownHeld = false;
        } else {
          setDownActive = true;
          motion.rz += s.pitch;
          motion.rx += s.roll;
          if (!reducedMotion) motion.y += s.lift;
          if (!rec.setDownThud && age >= row.dropS) {
            rec.setDownThud = true;
            if (busRef) {
              busRef.emit('audio:cue', {
                id: 'combat.impact.slam',
                gain: row.thudGain ?? SET_DOWN_DEFAULT_THUD_GAIN,
                importance: 0.9,
              });
            }
          }
        }
      }
    }

    // Hull-scale channels: materialize ramp, cloak ripple, swing stretch, shield breath.
    // hull.scale is set-once-at-build everywhere, so this tracker owns it multiplicatively
    // off the base captured by scanMountPivots.
    let scaleX = 1, scaleY = 1, scaleZ = 1;
    if (rec.materializeT0 >= 0) {
      const k = (simTime - rec.materializeT0) / MATERIALIZE_S;
      // k < 0 means T0 belongs to a previous game epoch (recs survive Crucible→adventure while
      // simTime restarts at ~0): (1−k)³ explodes to −1e7 and hull.scale inherits it — the exact
      // −12,566,739.59 seen on every authored boundary. Expire retrograde envelopes.
      if (!Number.isFinite(k) || k < 0 || k >= 1) {
        rec.materializeT0 = -1;
      } else {
        const e = 1 - Math.pow(1 - k, 3);
        const f = (0.55 + 0.45 * e)
          * (1 + (reducedMotion ? 0 : Math.sin(k * Math.PI) * MATERIALIZE_OVERSHOOT));
        scaleX *= f; scaleY *= f; scaleZ *= f;
      }
    }
    if (setDownActive) {
      scaleX *= setDownScratch.scale;
      scaleY *= setDownScratch.scale;
      scaleZ *= setDownScratch.scale;
    }
    if (rec.cloakWaveT0 >= 0) {
      const k = (simTime - rec.cloakWaveT0) / CLOAK_WAVE_S;
      if (!Number.isFinite(k) || k < 0 || k >= 1) {
        rec.cloakWaveT0 = -1;
      } else {
        const w = Math.sin(k * Math.PI * 3) * CLOAK_WAVE_AMP * (1 - k);
        scaleX += w; scaleZ += w; scaleY -= w * 0.6;
      }
    }
    if (swingStretch > 0) scaleX += swingStretch;
    scaleX *= rec.haulPose.x;
    scaleY *= rec.haulPose.y;
    scaleZ *= rec.haulPose.z;
    if (rec.shieldBreathT0 >= 0) {
      const k = (simTime - rec.shieldBreathT0) / SHIELD_BREATH_S;
      if (!Number.isFinite(k) || k < 0 || k >= 1) {
        rec.shieldBreathT0 = -1;
      } else {
        const w = Math.sin(k * Math.PI) * SHIELD_BREATH_AMP * rec.shieldBreathDir;
        scaleX += w; scaleY += w * 0.7; scaleZ += w;
      }
    }
    applyStrike(rec, simTime, reducedMotion, isPlayer);
    // Last, so the frozen beat of a hit trembles too.
    const strainAge = simTime - rec.strainShakeAt;
    if (rec.weak && !reducedMotion && rec.strainShakeAt >= 0 && strainAge >= 0 && strainAge < STRAIN_SHAKE_S) {
      motion.z += (strainAge < STRAIN_SHAKE_S / 2 ? 1 : -1) * STRAIN_SHAKE_RADII * rec.radius;
    }
    commitHullPose(hull, rec, scaleX, scaleY, scaleZ);

    // 9. Weapon thermal dissipation & cooling fin blackbody glow
    if (rec.isVenting) {
      rec.ventDuration -= dt;
      rec.weaponHeat = Math.max(0, rec.weaponHeat - dt * 0.65);
      if (rec.ventDuration <= 0) rec.isVenting = false;
    } else if (rec.weaponHeat > 0) {
      rec.weaponHeat = Math.max(0, rec.weaponHeat - dt * 0.22);
    }

    updateMountArticulation(entity, mesh, hull, dt, options, rankParams, rec);
  }

  function updateMountArticulation(entity, mesh, hull, dt, options, rankParams, rec) {
    // 10. Mechanical weapon barrel recoil stroke & dynamic turret target tracking
    const weapons = (mesh.userData && mesh.userData.weapons)
      || (hull.userData && hull.userData.weapons);
    if (weapons && Array.isArray(weapons)) {
      // Determine target entity for dynamic turret traverse
      let targetEntity = null;
      if (options.entities && typeof options.entities.get === 'function') {
        const targetId = (options.playerId === entity.id)
          ? options.playerTargetId
          : (entity.data && (entity.data.targetId || (entity.data.ai && entity.data.ai.targetId)));
        if (targetId) targetEntity = options.entities.get(targetId);
      }

      let aim = null;
      const glow = finGlowForHeat(rankParams
        ? Math.max(rec.weaponHeat || 0, rankParams.heatFloor)
        : (rec.weaponHeat || 0), finGlowScratch);
      for (let i = 0; i < weapons.length; i++) {
        const wProp = weapons[i];
        if (!wProp || !wProp.userData) continue;

        const data = wProp.userData;

        // --- Dynamic turret tracking ---
        if (data.isTurret && data.turretHead) {
          const turretHead = data.turretHead;
          // The mount keeps its own aim. Reading it back off the node would pick up whatever a
          // draw callback left there.
          if (data.turretYaw == null) data.turretYaw = turretHead.rotation.y || 0;
          if (data.turretPitch == null) data.turretPitch = turretHead.rotation.z || 0;
          let desiredYaw = 0, desiredPitch = 0;
          let inArc = false;

          if (targetEntity && targetEntity.pos && entity.pos) {
            // Sample once per ship. The hull pose has already committed its roll, pitch and stretch.
            if (!aim) {
              const frame = options.frameRecord;
              const drawn = frame?.presented?.(entity.id, turretOwner);
              const origin = drawn || entity.pos;
              const target = frame?.presented?.(targetEntity.id, turretTarget) || targetEntity.pos;
              const yaw = drawn?.rot ?? (Number.isFinite(entity.rot) ? entity.rot : -(mesh.rotation?.y || 0));
              aim = unprojectHullSocket(turretLocal, target.x - origin.x, (target.y || 0) - (origin.y || 0),
                target.z - origin.z, yaw, null, wProp.position ? rec.localPose : null);
            }
            const mount = wProp.position;
            const dx = aim.lx - (mount?.x || 0), dz = aim.lz - (mount?.z || 0);
            const turn = wProp.rotation?.y || 0, c = Math.cos(turn), s = Math.sin(turn);
            // Aim from the resting pivot, never the previous frame's moving recoil offset.
            const x = c * dx - s * dz - (mount ? data.barrelBaseX ?? turretHead.position?.x ?? 0 : 0);
            const y = aim.ly - (mount?.y || 0) - (mount ? data.barrelBaseY ?? turretHead.position?.y ?? 0 : 0);
            const z = s * dx + c * dz - (mount ? data.barrelBaseZ ?? turretHead.position?.z ?? 0 : 0);
            inArc = Math.atan2(Math.hypot(y, z), x) <= 1.31;
            if (inArc) {
              desiredYaw = Math.atan2(-z, x);
              desiredPitch = Math.atan2(y, Math.hypot(x, z));
            }
          }

          // No target: return to a watch angle and stay there.
          if (!inArc) desiredYaw = Math.sin(i * 1.6) * TURRET_PARK_YAW;

          const diff = wrapAngle(desiredYaw - data.turretYaw);
          const lift = desiredPitch - data.turretPitch;
          const travel = Math.hypot(diff, lift);
          const maxStep = (inArc ? 3.4 : 1.6) * dt;
          data.turretYaw = travel <= maxStep ? desiredYaw : data.turretYaw + diff * maxStep / travel;
          data.turretPitch = travel <= maxStep ? desiredPitch : data.turretPitch + lift * maxStep / travel;
          // Local +X elevates about Z, then traverses about Y. The bank belongs to the hull.
          const rotation = turretHead.rotation;
          if (rotation.isEuler) rotation.set(0, data.turretYaw, data.turretPitch, 'XYZ');
          else { rotation.y = data.turretYaw; rotation.z = data.turretPitch; }
        }

        // --- Recoil barrel stroke (after the aim, so it latches the presented axis) ---
        if (data.barrel) {
          // Empty sockets are absent from weapons, but fire events retain the fitted slot.
          const slot = data.slotIndex ?? i;
          stepBarrelStroke(data, data.barrel, rec.barrelKicks[slot + 1] || rec.barrelKicks[0],
            dt, rec.barrelReset);
        }

        writeFinGlow(wProp, glow);
      }
    }
    rec.barrelKicks.length = 0;
    rec.barrelReset = false;

    if (rankParams) applyRankNavLights(rec, mesh, hull, rankParams.lightScale);

    // 11. Mining drill auger rotation
    const drill = (mesh.userData && mesh.userData.drill)
      || (hull.userData && hull.userData.drill);
    if (drill && drill.userData && drill.userData.drillBit) {
      const isMining = (entity.data && entity.data.miningBeamActive)
        || (options.playerMiningActive && entity.id === options.playerId);
      if (isMining) {
        drill.userData.drillBit.rotation.x += dt * 32.0;
      }
    }
  }

  /** The haul broke this ship and its wreck is already on the way to its place: show it from now on. */
  function showSlammedWreck(id, simTime) {
    if (id == null) return;
    for (const [other, until] of slams) if (until <= simTime) slams.delete(other);
    slams.set(id, simTime + SLAM_NOTE_S);
    const rec = craftMotion.get(id);
    if (rec) showHeldWreck(rec);
  }

  function isSlammed(id, simTime) {
    const until = slams.get(id);
    if (until === undefined) return false;
    if (simTime < until) return true;
    slams.delete(id);
    return false;
  }

  /** The effects were told of this ship's kill. A still copy of it is in the picture until `until`, if there is one. */
  function noteKillStill(id, killedAt, until) {
    if (id == null) return;
    for (const [other, still] of stills) if (Math.abs(killedAt - still.killedAt) > DEATH_KILL_MATCH_S) stills.delete(other);
    stills.set(id, { killedAt, until });
  }

  /** Is the ship itself still in the picture? With no word of its kill, for as long as a kill is held. */
  function shipStillShown(data, simTime) {
    const { killedAt } = data;
    const still = stills.get(data.fractureVisual?.sourceId ?? data.aftermath?.victimId);
    // Ids are used again: the word is about this wreck's ship only when both died at the same time.
    if (still && Math.abs(still.killedAt - killedAt) < KILL_HOLD_S) return simTime < still.until;
    return simTime >= killedAt && simTime - killedAt < KILL_HOLD_S;
  }

  function showHeldWreck(rec) {
    if (rec.heldWreck) rec.heldWreck.visible = true;
    rec.heldWreck = null;
  }

  // Death spiral for fresh wrecks near a witnessed kill: uncontrolled spin with runaway
  // attitude thrusters, secondary armor-seam pops, then a core detonation flash. Owns the
  // wreck ROOT transform (updateWreckMotion owns children[0]), so both run every frame with
  // no handoff snap: the spin composes with dead drift, then freezes as a static knock angle.
  function updateDeathSpiral(entity, mesh, simTime, frameDt, a11y = {}) {
    if (!entity || !mesh || entity.type !== 'wreck') return false;
    lastSimTime = simTime;
    const dt = Math.min(0.05, Math.max(0, Number.isFinite(frameDt) ? frameDt : 0));
    const rec = getRecord(entity.id, entity.occupantGeneration);
    const motion = rec.localPose;
    const visual = entity.data?.fractureVisual, free = mesh.userData?.freeAttitude === true;
    // The event and the body's own flag can land on different frames; either is enough.
    const seated = isSlammed(entity.id, simTime) || wreckIsSeated(entity);
    // Keep the successor out of the intact silhouette until the cut. The root
    // continues to receive physics poses, including on a free-attitude floor.
    if (!seated && Number.isFinite(entity.data?.killedAt) && shipStillShown(entity.data, simTime)
        && (visual?.sourceId != null || entity.data.arenaShardOf || hasWholeHulkGeometry(entity))) {
      if (mesh.visible) {
        mesh.visible = false;
        rec.heldWreck = mesh;
      }
      return false;
    }
    rec.afterStill = rec.heldWreck === mesh;
    if (rec.afterStill) showHeldWreck(rec);
    if (entity.data?.fracturePiece && visual?.sourceId != null) {
      if (!rec.wreckPresented && wreckMeshPresenting(mesh)) {
        noteWreckPresented(rec, mesh);
        if (visual.sourceGeneration != null && entity.data.fractureVictimRadius > 0
            && simTime - entity.data.killedAt < TAKEOVER_S) {
          beginWreckFit(rec, mesh, visual, lastSeen(visual.sourceId, visual.sourceGeneration,
            entity.data.killedAt), simTime);
        }
      }
      if (rec.flownScale) {
        // The root carries the fit while the child below coasts in the last
        // bank. In particular, never overwrite the free body's quaternion.
        const f = remainingWreckFit(rec, simTime, seated || a11y.reducedMotion || a11y.motionReduce);
        mesh.scale.x = rec.wreckScaleBaseX * f;
        mesh.scale.y = rec.wreckScaleBaseY * f;
        mesh.scale.z = rec.wreckScaleBaseZ * f;
        if (mesh.matrixAutoUpdate === false) mesh.updateMatrix();
      }
      // Keep the solver's yaw and centre. Only the local child carries
      // the parent's last visible tilt. A native free body owns all three axes.
      const hull = mesh.userData?.hull || mesh.children?.[0];
      if (!hull?.rotation || hull === mesh || free) {
        rec.fragmentPose = false;
        if (free) noteLoosePicture(rec, mesh, hull === mesh ? null : hull, simTime);
        return false;
      }
      const age = Math.max(0, simTime - (entity.data.killedAt ?? simTime));
      if (!rec.fragmentPose) {
        rec.fragmentPose = true;
        rec.coastFrom = entity.data.killedAt ?? simTime;
        rec.splitBank = visual.bank || 0;
        rec.splitYaw = 0;
        rec.splitPitch = visual.pitch || 0;
        if (age < DEATH_KILL_MATCH_S && visual.sourceGeneration != null) {
          // A committed picture may arrive ahead of the kill receipt. Take
          // the exact prior occupant while its measured pose is still live.
          const source = lastSeen(visual.sourceId, visual.sourceGeneration, entity.data.killedAt);
          if (source) {
            rec.splitBank = source.rx;
            rec.splitPitch = source.rz;
          }
        }
      }
      const reduced = a11y.reducedMotion || a11y.motionReduce;
      // The decision owner reads the carried provenance (bank/pitch/rollVel/
      // pitchVel); the latched split tilt above seeds the base angles, so the
      // piece starts at the parent's last presented pose and coasts from it.
      const fp = rec.fracturePose || (rec.fracturePose = { bank: 0, pitch: 0, rx: 0, rz: 0, active: false });
      motion.x = motion.y = motion.z = 0;
      motion.scaleValid = motion.positionValid = false;
      // A piece that never rode the haul keeps the yaw its hull was built with.
      motion.yawValid = seated || rec.splitYaw !== 0;
      if (!seated || rec.seatedAt === null) {
        fp.bank = rec.splitBank;
        fp.pitch = rec.splitPitch;
        resolveFracturePose(visual, Math.max(0, simTime - rec.coastFrom), reduced, fp);
        motion.rx = fp.rx;
        motion.ry = rec.splitYaw;
        motion.rz = fp.rz;
        applyLocalMotionPose(hull, motion);
      }
      if (seated) {
        // The slam lays it flat while it travels to its place. Let go, it rolls on from there.
        if (rec.seatedAt === null && !startLanding(rec, mesh.rotation.y, simTime)) {
          rec.drawnTurn = readDrawnTurn(rec.drawnTurn, hull);
          rec.seatedAt = simTime;
        }
        writeTurnLeft(motion, rec.drawnTurn, landingLeft(rec, simTime));
        applyLocalMotionPose(hull, motion);
        rec.splitBank = motion.rx;
        rec.splitYaw = motion.ry;
        rec.splitPitch = motion.rz;
        rec.coastFrom = simTime;
      } else noteLoosePicture(rec, mesh, hull, simTime);
      motion.positionValid = true;
      return true;
    }
    // The row can say that it is aboard while the picture still shows it loose on the arena floor.
    const landed = seated && !free;
    motion.positionValid = motion.yawValid = motion.scaleValid = false;
    // The renderer leaves the root of a wreck that lies still alone, with the turn drawn here still on it.
    if (mesh.rotation?.y !== rec.turnedYaw) rec.poseYaw = mesh.rotation?.y ?? 0;
    motion.rx = mesh.rotation?.x ?? 0;
    motion.ry = rec.poseYaw;
    motion.rz = mesh.rotation?.z ?? 0;
    if (landed) {
      seatWholeWreck(entity, mesh, rec, motion, simTime);
      return false;
    }
    const active = advanceSpiral(entity, mesh, simTime, dt, a11y, rec, motion);
    turnRoot(rec, mesh, motion);
    noteLoosePicture(rec, mesh, null, simTime);
    return active;
  }

  function turnRoot(rec, mesh, motion) {
    if (motion.yawValid || motion.scaleValid || motion.rx !== mesh.rotation?.x || motion.rz !== mesh.rotation?.z) {
      applyLocalMotionPose(mesh, motion);
    }
    rec.turnedYaw = motion.yawValid ? mesh.rotation?.y : NaN;
  }

  function noteLoosePicture(rec, mesh, hull, simTime) {
    rec.drawnTurn = readDrawnTurn(rec.drawnTurn, mesh, hull);
    rec.drawnAt = simTime;
    rec.seatedAt = null;
  }

  /** It has just joined the haul: take the turn it was last seen with. False when nobody has just seen it. */
  function startLanding(rec, yaw, simTime) {
    const since = simTime - rec.drawnAt;
    if (!(since >= 0 && since <= DT_MAX_S)) return false;
    turnFromYaw(rec.drawnTurn, yaw);
    rec.seatedAt = simTime;
    return true;
  }

  function landingLeft(rec, simTime) {
    return 1 - clamp01((simTime - rec.seatedAt) / SEAT_LEVEL_S);
  }

  /**
   * The ship this whole wreck follows on from in this very picture. It goes on from how that was last drawn, at its
   * full size. Null for a wreck whose body comes late, or whose ship nobody saw fly.
   */
  function shipBefore(entity, rec, simTime) {
    const data = entity.data;
    return !rec.wreckPresented && (rec.afterStill || simTime - data?.killedAt < TAKEOVER_S)
      ? lastSeen(data.aftermath?.victimId, null, data.killedAt) : null;
  }

  function hullTurn(out, seen) {
    return readDrawnTurn(out, { rotation: { x: seen.rx, y: seen.ry, z: seen.rz } });
  }

  // Aboard the haul a whole ship goes to the yaw of its place, level and at its full size, and stays so. The
  // spiral is over for good, and what is left of its turn when the ship is let go early stays as it is.
  function seatWholeWreck(entity, mesh, rec, motion, simTime) {
    spiralDone.set(entity.id, 1);
    const before = shipBefore(entity, rec, simTime);
    if (rec.wreckPresented !== true) {
      if (wreckMeshPresenting(mesh)) noteWreckPresented(rec, mesh);
    } else if (rec.materializeT0 >= 0 || rec.flownScale) setWreckScale(rec, motion, 1);
    rec.flownScale = 0;
    rec.materializeT0 = -1;
    if (rec.seatedAt === null && !startLanding(rec, rec.poseYaw, simTime)) {
      if (before) rec.drawnTurn = hullTurn(rec.drawnTurn, before);
      rec.seatedAt = before ? simTime : -Infinity;
    }
    const left = landingLeft(rec, simTime);
    writeTurnLeft(motion, rec.drawnTurn, left, rec.poseYaw);
    motion.yawValid = motion.ry !== mesh.rotation.y;
    rec.spiralY = motion.ry - rec.poseYaw;
    rec.spiralState = left > 0 ? 2 : 0;
    turnRoot(rec, mesh, motion);
  }

  function keepSpiralYaw(rec, mesh, motion, boundHulk) {
    if (boundHulk || rec.spiralY === 0 || !mesh.rotation) return;
    // The angles of a wreck on the arena floor come from the solver's quaternion. Past a quarter turn they
    // read as rolled over, where a yaw counts the other way.
    const over = mesh.userData?.freeAttitude === true && Math.abs(motion.rx) > Math.PI / 2;
    motion.ry += over ? -rec.spiralY : rec.spiralY;
    motion.yawValid = true;
  }

  function noteWreckPresented(rec, mesh) {
    rec.wreckPresented = true;
    const base = mesh.scale;
    rec.wreckScaleBaseX = base && Number.isFinite(base.x) ? base.x : 1;
    rec.wreckScaleBaseY = base && Number.isFinite(base.y) ? base.y : 1;
    rec.wreckScaleBaseZ = base && Number.isFinite(base.z) ? base.z : 1;
  }

  function setWreckScale(rec, motion, share) {
    motion.scaleValid = true;
    motion.sx = rec.wreckScaleBaseX * share;
    motion.sy = rec.wreckScaleBaseY * share;
    motion.sz = rec.wreckScaleBaseZ * share;
  }

  // The wreck and each sawn half already fit their physical bodies.
  // Carry the dying ship’s visual multiplier across the cut once.
  function beginWreckFit(rec, mesh, visual, before, simTime) {
    const scale = before?.swarmScale;
    if (!mesh.scale || !Number.isFinite(scale) || scale === 1
        || !before.swarmId || before.swarmId !== visual?.lootTableId
        || swarmCharacterFor(before.swarmId)?.scale !== scale
        || !(mesh.userData?.hull?.userData?.hulkDeadBody
          || mesh.userData?.resolvingMarker?.userData?.admissionStandInHull)) return;
    rec.flownScale = scale;
    rec.fitStarted = simTime;
  }

  function remainingWreckFit(rec, simTime, stop) {
    const t = (simTime - rec.fitStarted) / MATERIALIZE_S;
    if (stop || !(t >= 0 && t < 1)) {
      rec.flownScale = 0;
      return 1;
    }
    // Ease into the physical fit.
    return 1 + (rec.flownScale - 1) * (1 - t * t * (3 - 2 * t));
  }

  function advanceSpiral(entity, mesh, simTime, dt, a11y, rec, motion) {
    const presenting = wreckMeshPresenting(mesh);
    const boundHulk = isPhysicsBoundWholeHulk(entity);
    // Root yaw is supplied by the physics pose. A late binding may arrive after
    // legacy presentation started, so retire its accumulated nonplanar tilt.
    // A wreck on the Foundry floor (freeAttitude) keeps the solver's tilt, so it is not flattened here.
    if (boundHulk && mesh.rotation && mesh.userData?.freeAttitude !== true) {
      motion.rx = motion.rz = 0;
      if (rec.wreckBoundPlanar === false) {
        motion.ry = -(Number.isFinite(entity.rot) ? entity.rot : 0);
        motion.yawValid = true;
      }
    }
    rec.wreckBoundPlanar = boundHulk;

    // Wreck materialize/scale-in on the first frame a drawable layer actually presents — the same
    // MATERIALIZE_S ramp ships and drones get on spawn, driven here because updateCraftMicroMotion
    // never runs for wrecks. Root scale is set-once-at-build, so this channel owns it
    // multiplicatively off the captured base.
    const before = presenting ? shipBefore(entity, rec, simTime) : null;
    if (presenting && rec.wreckPresented !== true) {
      noteWreckPresented(rec, mesh);
      if (before) {
        rec.materializeT0 = -1;
        if (!boundHulk) beginWreckFit(rec, mesh, entity.data.hulkVisual, before, simTime);
      } else if (!boundHulk && rec.materializeT0 < 0) rec.materializeT0 = simTime;
    }
    if (rec.flownScale) {
      setWreckScale(rec, motion, remainingWreckFit(rec, simTime, boundHulk || a11y.reducedMotion || a11y.motionReduce));
    }
    if (mesh.scale && rec.materializeT0 >= 0 && (!boundHulk || rec.wreckPresented)) {
      const k = (simTime - rec.materializeT0) / MATERIALIZE_S;
      let f = 1;
      if (boundHulk || !Number.isFinite(k) || k < 0 || k >= 1) rec.materializeT0 = -1;
      else f = (0.55 + 0.45 * (1 - Math.pow(1 - k, 3))) * (1 + Math.sin(k * Math.PI) * MATERIALIZE_OVERSHOOT);
      setWreckScale(rec, motion, f);
    }

    if (rec.spiralState === 2) {
      keepSpiralYaw(rec, mesh, motion, boundHulk);
      return true;
    }
    if (rec.spiralState === 0) {
      if (spiralDone.get(entity.id)) return false;
      const data = entity.data || null;
      if (!data || data.parentType !== 'ship') return false;
      if (!entity.pos || !Number.isFinite(entity.pos.x) || !Number.isFinite(entity.pos.z)) return false;
      // The spiral is a witnessed-kill read; igniting it while the packaged-body admission still
      // draws nothing lets the whole spin (and its detonation flash) elapse behind an invisible
      // root — the wreck then pops in mid/post-spiral on a cold GLB decode.
      if (!presenting) return false;
      if (!matchFreshKill(entity.pos.x, entity.pos.z, simTime)) return false;
      spiralDone.set(entity.id, 1);
      rec.spiralState = 1;
      rec.spiralT0 = simTime;
      const idNum = Number(entity.id);
      rec.spiralDir = (Number.isFinite(idNum) && Math.abs(Math.trunc(idNum)) % 2 === 1) ? -1 : 1;
      rec.spiralY = 0;
      // A body on the arena floor has the solver's tilt, and with reduced motion the hull keeps its own.
      if (before && !boundHulk && mesh.rotation && mesh.userData?.freeAttitude !== true && a11y?.reducedMotion !== true) {
        writeTurnLeft(motion, hullTurn(rec.drawnTurn, before), 1, rec.poseYaw);
        rec.spiralY = motion.ry - rec.poseYaw;
        motion.ry = rec.poseYaw;
      }
      rec.spiralPopCd = 0.12;
      rec.spiralRcsCd = 0;
      rec.spiralRcsSide = 1;
    }
    if (!presenting) {
      // Hidden mid-spiral (kept-GPU recook, late re-admission): freeze the clock so the spin
      // cannot finish off-screen — the flash still lands while the wreck is actually visible.
      rec.spiralT0 += dt;
      return true;
    }
    const reduced = !!(a11y && a11y.reducedMotion === true);
    const age = simTime - rec.spiralT0;
    // age < 0: spiralT0 from a dead sim epoch (rec survives a game transition, simTime reset) —
    // a frozen start-rate spin forever. Treat retrograde as finished.
    if (!Number.isFinite(age) || age < 0 || age >= DEATH_SPIRAL_S) {
      rec.spiralState = 2;
      keepSpiralYaw(rec, mesh, motion, boundHulk);
      return true;
    }
    const k = clamp01(age / DEATH_SPIRAL_S);
    const ease = 1 - k * k;
    const rate = (DEATH_SPIN_END + (DEATH_SPIN_START - DEATH_SPIN_END) * ease)
      * rec.spiralDir * (reduced ? 0.3 : 1.0);
    const dy = rate * dt;
    rec.spiralY += dy;
    if (!boundHulk && mesh.rotation) {
      // Root yaw is pose-owned (absolute every synced frame): add the running TOTAL so the
      // spin survives the reset. Root pitch/roll persist, so they accumulate directly.
      keepSpiralYaw(rec, mesh, motion, boundHulk);
      motion.rx += dy * 0.45;
      motion.rz += dy * 0.3;
    }
    const radius = Number.isFinite(entity.radius) && entity.radius > 0 ? entity.radius : 6;
    const meshVisible = mesh.visible !== false;
    // Runaway attitude thrusters: alternating corner firings walking bow/stern.
    rec.spiralRcsCd -= dt;
    if (busRef && rec.spiralRcsCd <= 0 && meshVisible) {
      rec.spiralRcsSide = -rec.spiralRcsSide;
      const side = rec.spiralRcsSide;
      const bow = (Math.floor(age / 0.18) % 2 === 0) ? 1 : -1;
      const rot = Number.isFinite(entity.rot) ? entity.rot : 0;
      const a = rot + (boundHulk ? 0 : rec.spiralY);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const lx = bow * radius * 0.45;
      const lz = side * radius * 0.3;
      rcsPulsePayload.x = entity.pos.x + lx * ca - lz * sa;
      rcsPulsePayload.z = entity.pos.z + lx * sa + lz * ca;
      rcsPulsePayload.dirX = -sa * side;
      rcsPulsePayload.dirZ = ca * side;
      rcsPulsePayload.intensity = reduced ? 0.55 : 0.9;
      rcsPulsePayload.radius = radius;
      rcsPulsePayload.shipId = entity.id != null ? entity.id : 0;
      rcsPulsePayload.runaway = true;
      busRef.emit('ship:rcsPulse', rcsPulsePayload);
      rec.spiralRcsCd = reduced ? 0.16 : 0.09;
    }
    // Secondary explosions popping through armor seams (before the core lets go).
    rec.spiralPopCd -= dt;
    if (busRef && rec.spiralPopCd <= 0 && age < DEATH_FLASH_AT_S && meshVisible) {
      const seam = Math.random() * Math.PI * 2;
      const rr = radius * (0.2 + Math.random() * 0.35);
      deathPopPayload.x = entity.pos.x + Math.cos(seam) * rr;
      deathPopPayload.z = entity.pos.z + Math.sin(seam) * rr;
      deathPopPayload.radius = radius;
      deathPopPayload.shipId = entity.id != null ? entity.id : 0;
      deathPopPayload.seam = seam;
      busRef.emit('ship:deathPop', deathPopPayload);
      rec.spiralPopCd = reduced ? 0.34 : 0.22;
    }
    return true;
  }

  function peekRecord(entityId) {
    return craftMotion.get(entityId) || null;
  }

  function clearRecordMeshRefs(rec) {
    rec.mountHull = null;
    rec.solidParts.length = 0;
    showHeldWreck(rec);
    rec.bellCount = 0;
    rec.rcsNozzleCount = 0;
    releaseUnusedPivots(rec);
  }

  function releaseEntityMesh(entityId) {
    bindings.release(craftMotion.get(entityId));
  }

  function prune(activeEntityIds) {
    if (typeof activeEntityIds?.has !== 'function') return;
    pruneMotionRecords(craftMotion, activeEntityIds, bindings.release);
    for (const id of spiralDone.keys()) {
      if (!activeEntityIds.has(id)) spiralDone.delete(id);
    }
  }

  return {
    bindEvents,
    unbindEvents,
    updateCraftMicroMotion,
    updateDeathSpiral,
    showSlammedWreck,
    noteKillStill,
    onFire,
    onVent,
    onDamage,
    onImpact,
    onTumbled,
    onTumbleEnd,
    onHazardEnter,
    onHazardExit,
    onJumpChargeStart,
    onJumpChargeTick,
    onJumpStart,
    onJumpArrive,
    onJumpChargeAbort,
    onDocked,
    onUndocked,
    onPlayerRespawn,
    onCloakEngaged,
    onCloakDropped,
    onSwingDash,
    onBreakRoll,
    onCapitalBossStart,
    onTelegraph,
    onDoctrinePhase,
    onBreakDenied,
    onSubsystemEnabled,
    onChargeStuck,
    onJettison,
    onCountermeasure,
    onBeaconDeployed,
    onScanPulse,
    onTetherLetGo,
    onKilled,
    onSpawned,
    prune,
    releaseEntityMesh,
    releaseMesh: bindings.releaseMesh,
    getRecord,
    peekRecord,
  };
}

export const globalShipMicroMotion = createShipMicroMotionTracker();
