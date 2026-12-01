// Massline presentation UVP — pure intent mappers (no Three, no DOM, no physics writes).
//
// Consumers: shipPitchPresentation (pose), vfx (continuous thrash / neon force cues), feel (punches).
// Simulation authority for tumble scheduling and player immunity remains in tumbleStates / combat.

import { INACTIVE_TUMBLE_VFX_PLAN } from './inactiveVfxPlan.js';
import { worldNowFor } from './worldFrame.js';

export const TUMBLE_STATUS_ID = 'status_tumbling';
const EMPTY_THROWN_TRAIL_INPUT = Object.freeze({});

/** @typedef {'idle'|'tumbling'|'drifting'|'recovering'} TumbleVisualMode */

/**
 * Read presentation-only control-loss flags from combat runtime. Pure over state snapshot.
 * Player is always idle (product rule: player never tumbles / never gets this body language).
 */
export function readControlLossPresentation(state, entity, out = null) {
  const result = out || {};
  const idle = !entity || !state
    || (entity.id != null && entity.id === state.playerId);
  if (idle) return writeIdleControlLossPresentation(result);
  const runtime = state.combat && state.combat.entities
    ? state.combat.entities[String(entity.id)]
    : null;
  const status = runtime && runtime.statuses ? runtime.statuses[TUMBLE_STATUS_ID] : null;
  const tumbling = !!(status && status.id === TUMBLE_STATUS_ID);
  const drifting = !!(runtime && runtime.capabilities && runtime.capabilities.drive === false);
  const now = Number.isFinite(worldNowFor(state))
    ? worldNowFor(state)
    : (Number.isFinite(state.tick) ? state.tick / 60 : 0);
  const data = status && status.data ? status.data : null;
  const startedAt = data && Number.isFinite(data.startedAt) ? data.startedAt : null;
  const until = data && Number.isFinite(data.until) ? data.until : null;
  const spin = data && Number.isFinite(data.spin) ? Math.abs(data.spin) : Math.abs(finite(entity.angVel, 0));
  const elapsedS = startedAt != null ? Math.max(0, now - startedAt) : 0;
  const remainS = until != null ? Math.max(0, until - now) : 0;
  const cause = tumbling && data && typeof data.cause === 'string' ? data.cause : null;
  const attackerId = tumbling && status && Object.prototype.hasOwnProperty.call(status, 'attackerId')
    ? status.attackerId
    : null;
  const playerCaused = state.playerId != null && attackerId === state.playerId;
  let mode = 'idle';
  if (tumbling) mode = 'tumbling';
  else if (drifting) mode = 'drifting';
  result.mode = mode;
  result.tumbling = tumbling;
  result.drifting = drifting;
  result.startedAt = startedAt;
  result.until = until;
  result.spin = spin;
  result.elapsedS = elapsedS;
  result.remainS = remainS;
  result.cause = cause;
  result.attackerId = attackerId;
  result.playerCaused = playerCaused;
  result.dirX = tumbling && data ? finite(data.dirX, NaN) : NaN;
  result.dirZ = tumbling && data ? finite(data.dirZ, NaN) : NaN;
  result.hitSide = tumbling && data ? finite(data.hitSide, 1) : 1;
  result.startRot = tumbling && data ? finite(data.startRot, NaN) : NaN;
  result.startSpeed = tumbling && data ? finite(data.startSpeed, NaN) : NaN;
  return result;
}

function writeIdleControlLossPresentation(result) {
  result.mode = 'idle';
  result.tumbling = false;
  result.drifting = false;
  result.startedAt = null;
  result.until = null;
  result.spin = 0;
  result.elapsedS = 0;
  result.remainS = 0;
  result.cause = null;
  result.attackerId = null;
  result.playerCaused = false;
  result.dirX = NaN;
  result.dirZ = NaN;
  result.hitSide = 1;
  result.startRot = NaN;
  result.startSpeed = NaN;
  return result;
}

function idleControlLossPresentation() {
  return writeIdleControlLossPresentation({});
}

/**
 * Translational thrown-body trail intent. This remains separate from angular tumble body language:
 * its axis and carry are derived only from the craft's live velocity snapshot.
 */
export function resolveThrownBodyTrailPlan(input = {}, out = {}) {
  const source = input && typeof input === 'object' ? input : EMPTY_THROWN_TRAIL_INPUT;
  const plan = out && typeof out === 'object' ? out : {};
  const velocityX = source.velocityX;
  const velocityZ = source.velocityZ;
  const finiteVelocity = Number.isFinite(velocityX) && Number.isFinite(velocityZ);
  const speed = finiteVelocity ? Math.hypot(velocityX, velocityZ) : 0;
  const active = Number.isFinite(speed)
    && source.mode === 'tumbling'
    && source.cause === 'thrown'
    && source.playerCaused === true
    && source.isPlayer !== true
    && source.alive === true
    && speed > 48;

  if (!active) return clearThrownBodyTrailPlan(plan);

  const intensity = clamp01((speed - 48) / 192);
  const reduced = source.reduced === true;
  const fullLength = 14 + intensity * 38;
  const fullWidth = 0.4 + intensity;
  const fullOpacity = 0.55 + intensity * 0.3;
  const length = reduced ? Math.min(22, fullLength * 0.42) : fullLength;
  const width = reduced ? fullWidth * 0.65 : fullWidth;
  const radius = Math.max(0, finite(source.radius, 0));
  const carry = reduced ? 0.18 : 0.35;

  plan.active = true;
  plan.reduced = reduced;
  plan.speed = speed;
  plan.intensity = intensity;
  plan.axisX = velocityX / speed;
  plan.axisZ = velocityZ / speed;
  plan.length = length;
  plan.width = width;
  plan.centerOffset = radius + length * 0.5;
  plan.life = reduced ? 0.28 + intensity * 0.04 : 0.16 + intensity * 0.08;
  plan.opacity = reduced ? Math.min(0.32, fullOpacity * 0.42) : fullOpacity;
  plan.cadenceHz = reduced ? 4 : 8 + intensity * 4;
  plan.carry = carry;
  plan.sourceVelocityX = velocityX;
  plan.sourceVelocityZ = velocityZ;
  plan.residentVelocityX = velocityX * carry;
  plan.residentVelocityZ = velocityZ * carry;
  plan.admissionPriority = source.targetRelevant === true ? 0.98 : 0.92;
  plan.color = '#d8fbff';
  return plan;
}

function clearThrownBodyTrailPlan(plan) {
  plan.active = false;
  plan.reduced = false;
  plan.speed = 0;
  plan.intensity = 0;
  plan.axisX = 0;
  plan.axisZ = 0;
  plan.length = 0;
  plan.width = 0;
  plan.centerOffset = 0;
  plan.life = 0;
  plan.opacity = 0;
  plan.cadenceHz = 0;
  plan.carry = 0;
  plan.sourceVelocityX = 0;
  plan.sourceVelocityZ = 0;
  plan.residentVelocityX = 0;
  plan.residentVelocityZ = 0;
  plan.admissionPriority = 0;
  plan.color = '#d8fbff';
  return plan;
}

/**
 * Sustained hull pose + thrash/dead-drive intent while control is lost.
 * bank/pitch are the existing cosmetic axes applied to hull.rotation.x / .z.
 *
 * TUMBLE-READ-1: this is one continuous end-over-end rotation, not a bounded
 * decorative wobble. The horizontal rotation axis is chosen from the inertia
 * direction recorded by the sim; the rate comes from entry spin and bleeds down
 * over the tumble. Everything is a pure function of sim-time inputs.
 */
const TUMBLE_ENTRY_SNAP_S = 0.055;
const TUMBLE_SPIN_BLEED = 0.42;
const TUMBLE_TWO_PI = Math.PI * 2;

function smooth01(x) {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
}

function writeIdleTumbleBodyLanguage(input, out, mode, cause, attackerId, playerCaused, motionReduce) {
  out.mode = motionReduce && mode !== 'idle' ? mode : 'idle';
  out.cause = cause;
  out.attackerId = attackerId;
  out.playerCaused = playerCaused;
  out.bank = finite(input.flightBank, 0);
  out.pitch = finite(input.flightPitch, 0);
  out.poseIntensity = 0;
  out.rcsThrash = 0;
  out.deadThruster = mode === 'drifting' && !motionReduce ? 1 : 0;
  out.spinRibbon = 0;
  out.muzzleScatter = 0;
  out.hullBlur = 0;
  out.thrashCadenceHz = 0;
  out.flipAxis = 'pitch';
  out.flipAngle = 0;
  out.visualSpinRate = 0;
  out.recovering = false;
  return out;
}

export function resolveTumbleBodyLanguage(input = {}, out = {}) {
  const mode = input.mode || 'idle';
  const cause = typeof input.cause === 'string' ? input.cause : null;
  const attackerId = Object.prototype.hasOwnProperty.call(input, 'attackerId')
    ? input.attackerId
    : null;
  const playerCaused = input.playerCaused === true;
  const angVel = finite(input.angVel, 0);
  const simTime = finite(input.simTime, 0);
  const elapsedS = Math.max(0, finite(input.elapsedS, 0));
  const remainS = Math.max(0, finite(input.remainS, 0));
  const spinAuth = Math.max(Math.abs(angVel), Math.abs(finite(input.spin, 0)));
  const motionReduce = !!input.motionReduce;

  if (mode === 'idle' || motionReduce) {
    return writeIdleTumbleBodyLanguage(input, out, mode, cause, attackerId, playerCaused, motionReduce);
  }

  const spinNorm = clamp01(spinAuth / 4.5);
  const durationS = Math.max(0.001, elapsedS + remainS);
  const timeProgress = mode === 'tumbling' ? clamp01(elapsedS / durationS) : 0.75;
  const startSpeed = Math.max(0, finite(input.startSpeed, 0));
  const currentSpeed = Math.hypot(finite(input.velX, 0), finite(input.velZ, 0));
  const speedLoss = startSpeed > 1 ? clamp01(1 - currentSpeed / startSpeed) : timeProgress;
  const progress = clamp01(timeProgress * 0.65 + speedLoss * 0.35);
  const life = 1 - progress;
  const snapTau = TUMBLE_ENTRY_SNAP_S;
  const snapRate = elapsedS > 0 ? 1 - Math.exp(-elapsedS / snapTau) : 0;
  const rampedAge = Math.max(0, elapsedS - snapTau * (1 - Math.exp(-elapsedS / snapTau)));
  const rateFactor = Math.max(0.18, 1 - TUMBLE_SPIN_BLEED * progress);
  const integratedBleed = Math.max(0.2, 1 - TUMBLE_SPIN_BLEED * 0.5 * progress);
  const spinAngle = spinAuth * rampedAge * integratedBleed;
  const visualSpinRate = spinAuth * snapRate * rateFactor;

  let dx = finite(input.dirX, NaN);
  let dz = finite(input.dirZ, NaN);
  let len = Math.hypot(dx, dz);
  if (!(len > 1e-5)) {
    dx = finite(input.velX, 0);
    dz = finite(input.velZ, 0);
    len = Math.hypot(dx, dz);
  }
  if (!(len > 1e-5)) {
    dx = 1;
    dz = 0;
    len = 1;
  }
  dx /= len;
  dz /= len;
  const rot = finite(input.rot, 0);
  const cosR = Math.cos(rot);
  const sinR = Math.sin(rot);
  const forward = dx * cosR + dz * sinR;
  const lateral = -dx * sinR + dz * cosR;
  const flipAxis = Math.abs(forward) >= Math.abs(lateral) ? 'pitch' : 'roll';
  const axisSign = flipAxis === 'pitch'
    ? (forward < 0 ? -1 : 1)
    : (lateral < 0 ? -1 : 1);
  const hitSide = finite(input.hitSide, 1) < 0 ? -1 : 1;
  const flipAngle = hitSide * axisSign * spinAngle;

  const wobblePhase = simTime * (2.2 + spinAuth * 0.85) + finite(input.phaseBias, 0);
  const wobbleAmp = (0.045 + spinNorm * 0.055) * (0.45 + life * 0.55) * (0.15 + snapRate * 0.85);
  const wobbleA = Math.sin(wobblePhase) * wobbleAmp;
  const wobbleB = Math.cos(wobblePhase * 0.83) * wobbleAmp * 0.55;
  let bank;
  let pitch;
  if (flipAxis === 'pitch') {
    pitch = flipAngle + wobbleB;
    bank = wobbleA;
  } else {
    bank = flipAngle + wobbleA;
    pitch = wobbleB;
  }

  const exitFight = smooth01((progress - 0.62) / 0.38);
  const sputter = progress < 0.22 && Math.sin(simTime * 39 + finite(input.phaseBias, 0)) > 0.25 ? 1 : 0;
  const thrashLife = clamp01(exitFight * (0.42 + spinNorm * 0.58) + sputter * 0.16);
  const poseIntensity = mode === 'tumbling'
    ? clamp01(0.42 + spinNorm * 0.58) * (0.65 + life * 0.35)
    : clamp01(0.18 + spinNorm * 0.35);
  const deadThruster = mode === 'drifting' ? 1 : clamp01(1 - exitFight * 0.72);
  const rcsThrash = mode === 'tumbling' ? thrashLife : thrashLife * 0.4;
  const spinRibbon = mode === 'tumbling' ? clamp01(spinNorm * 0.9 + rateFactor * 0.25) : spinNorm * 0.25;
  const muzzleScatter = mode === 'tumbling' ? clamp01(0.4 + spinNorm * 0.6) : 0.15 * spinNorm;
  const hullBlur = mode === 'tumbling' ? clamp01(spinNorm * 0.75) : spinNorm * 0.2;
  const thrashCadenceHz = rcsThrash > 0.08 ? (5 + rcsThrash * 12) : 0;

  out.mode = mode;
  out.cause = cause;
  out.attackerId = attackerId;
  out.playerCaused = playerCaused;
  out.bank = bank;
  out.pitch = pitch;
  out.poseIntensity = poseIntensity;
  out.rcsThrash = rcsThrash;
  out.deadThruster = deadThruster;
  out.spinRibbon = spinRibbon;
  out.muzzleScatter = muzzleScatter;
  out.hullBlur = hullBlur;
  out.thrashCadenceHz = thrashCadenceHz;
  out.flipAxis = flipAxis;
  out.flipAngle = flipAngle;
  out.visualSpinRate = visualSpinRate;
  out.recovering = false;
  return out;
}

/**
 * Continuous VFX spawn plan from presentation.tumble intent.
 * Consumers (vfx._updateTumbleBodyLanguageVfx) must honor these flags — especially hullBlur.
 */
export function resolveTumbleContinuousVfxPlan(tumble = {}) {
  const thrash = Math.max(0, finite(tumble.rcsThrash, 0));
  const ribbon = Math.max(0, finite(tumble.spinRibbon, 0));
  const hullBlur = Math.max(0, finite(tumble.hullBlur, 0));
  const recovering = !!tumble.recovering;
  const mode = tumble.mode || 'idle';
  const active = mode === 'tumbling' || mode === 'drifting' || recovering;
  if (!active) return INACTIVE_TUMBLE_VFX_PLAN;
  return {
    active,
    thrash,
    ribbon,
    hullBlur,
    spawnThrash: thrash > 0.08,
    spawnRibbon: ribbon > 0.15,
    spawnHullBlur: hullBlur > 0.12,
    thrashCadenceHz: Math.max(0, finite(tumble.thrashCadenceHz, thrash > 0.08 ? 8 : 0)),
  };
}

/** Brief settle after tumble end — damp the residual flip toward the nearest level pose. */
function nearestLevelEquivalent(from, to) {
  return to + Math.round((from - to) / TUMBLE_TWO_PI) * TUMBLE_TWO_PI;
}

export function resolveTumbleRecoverPose(input = {}, out = {}) {
  const age = Math.max(0, finite(input.ageS, 0));
  const windowS = Math.max(0.05, finite(input.windowS, 0.35));
  const t = clamp01(age / windowS);
  const ease = t * t * (3 - 2 * t);
  const fromBank = finite(input.fromBank, 0);
  const fromPitch = finite(input.fromPitch, 0);
  const flightBank = finite(input.flightBank, 0);
  const flightPitch = finite(input.flightPitch, 0);
  const toBank = nearestLevelEquivalent(fromBank, flightBank);
  const toPitch = nearestLevelEquivalent(fromPitch, flightPitch);
  const fight = Math.sin(Math.PI * t);
  out.mode = t >= 1 ? 'idle' : 'recovering';
  out.bank = fromBank + (toBank - fromBank) * ease;
  out.pitch = fromPitch + (toPitch - fromPitch) * ease;
  out.poseIntensity = (1 - ease) * 0.35;
  out.rcsThrash = fight * 0.85;
  out.deadThruster = 0;
  out.spinRibbon = (1 - ease) * 0.2;
  out.muzzleScatter = 0;
  out.hullBlur = 0;
  out.thrashCadenceHz = fight > 0.05 ? 7 + fight * 9 : 0;
  out.flipAxis = typeof input.flipAxis === 'string' ? input.flipAxis : 'pitch';
  out.flipAngle = 0;
  out.visualSpinRate = (1 - ease) * Math.max(0, finite(input.visualSpinRate, 0));
  out.recovering = t < 1;
  out.settle = ease;
  return out;
}

/**
 * Neon / energy scale for force cues. Hulls stay grounded; only force lanes use these multipliers.
 * baselineIntensity is the lane's current authored intensity (1 = as-authored).
 */
/**
 * Which tether record the cable draws from this frame.
 *
 * A committed combat frame is authoritative only while it actually carries a line. When it is
 * `managed` but empty (the tick before its attachment row lands, or a packet that publishes no
 * attachment), the legacy player tether is still live and must keep drawing: a latched Line is
 * never allowed to vanish because one publication path is a frame behind. Pure so the rule can be
 * pinned without a renderer.
 */
export function resolveTetherCableView(playerTether, remoteTether, committed) {
  const committedTether = committed && committed.managed === true && committed.tether
    ? committed.tether
    : null;
  const remote = committedTether
    ? committedTether.remote === true
    : !!(remoteTether && remoteTether.active
      && remoteTether.sourceId != null && remoteTether.targetId != null);
  return {
    tether: committedTether || (remote ? remoteTether : playerTether) || null,
    remote,
    committed: committedTether !== null,
  };
}

export function tetherEndpointIsStale({
  live, sourceGeneration = null, targetGeneration = null,
  lastSourceGeneration = null, lastTargetGeneration = null,
} = {}) {
  if (live === true) return false;
  return (lastSourceGeneration != null && sourceGeneration !== lastSourceGeneration)
    || (lastTargetGeneration != null && targetGeneration !== lastTargetGeneration);
}

export function resolveForceNeonScale(kind, metrics = {}) {
  const k = String(kind || '');
  const load = clamp01(finite(metrics.load, metrics.tension, 0));
  const severity = clamp01(finite(metrics.severity, 0));
  const rating = String(metrics.rating || '');
  const reduced = !!metrics.flashReduce || !!metrics.motionReduce;

  // Relative to a "hull-neutral" baseline of 1.0 — force cues must resolve strictly > 1 when active.
  const HULL_NEUTRAL = 1.0;
  let energy = HULL_NEUTRAL;
  let lightPeak = 1.0;
  let particleBoost = 1.0;
  let coreWhite = 0;

  if (k === 'massline.taut' || k === 'taut') {
    energy = 1.15 + load * 1.35;          // 1.15..2.5
    lightPeak = 1.2 + load * 1.6;
    coreWhite = 0.15 + load * 0.55;
    particleBoost = 1;
  } else if (k === 'massline.throw' || k === 'throw') {
    energy = 1.85;
    lightPeak = 2.1;
    particleBoost = 1.45;
    coreWhite = 0.55;
  } else if (k === 'massline.whip' || k === 'whip' || k === 'tether.whip_impact') {
    const tier = rating === 'crushing' ? 1 : (rating === 'solid' ? 0.72 : (rating === 'glance' || rating === 'light' ? 0.4 : Math.max(0.45, severity)));
    energy = 1.4 + tier * 1.2;
    lightPeak = 1.5 + tier * 1.5;
    particleBoost = 1.2 + tier * 0.9;
    coreWhite = 0.35 + tier * 0.45;
  } else if (k === 'massline.tumble' || k === 'tumble' || k === 'ship.tumble' || k === 'tumble.continuous') {
    const thrash = clamp01(finite(metrics.rcsThrash, metrics.poseIntensity, 0.5));
    energy = 1.25 + thrash * 0.95;
    lightPeak = 1.15 + thrash * 0.9;
    particleBoost = 1.1 + thrash * 0.7;
    coreWhite = 0.2 + thrash * 0.35;
  } else if (k === 'impulse.detonate' || k === 'charge.detonated' || k === 'impulse') {
    energy = 2.05;
    lightPeak = 2.4;
    particleBoost = 1.55;
    coreWhite = 0.7;
  } else {
    energy = HULL_NEUTRAL;
  }

  if (reduced) {
    energy = HULL_NEUTRAL + (energy - HULL_NEUTRAL) * 0.45;
    lightPeak = 1 + (lightPeak - 1) * 0.4;
    particleBoost = 1 + (particleBoost - 1) * 0.35;
    coreWhite *= 0.5;
  }

  return {
    kind: k || 'unknown',
    hullNeutral: HULL_NEUTRAL,
    energy,
    lightPeak,
    particleBoost,
    coreWhite: clamp01(coreWhite),
    brighterThanHull: energy > HULL_NEUTRAL + 0.05,
  };
}

/**
 * Player-facing feel punch selection for massline payoffs.
 * Returns null when motionReduce or when the event should not vestibular-punch.
 * Informational-only path still returns `{ suppress: true, ... }` with zero vestibular fields
 * when the caller wants a caption path — for motionReduce we return null (caller skips punch).
 */
export function resolveMasslineFeelPunch(event, context = {}) {
  if (!event) return null;
  if (context.motionReduce) return null;
  if (context.mode && context.mode !== 'flight') return null;

  const type = String(event.type || event.id || '');
  const rating = String(event.rating || event.tier || '').toLowerCase();
  const severity = clamp01(finite(event.severity, 0));
  const important = !!(event.important || event.named || event.ace
    || context.important || context.named || context.ace);

  // Clean / razor release (tether:releaseRated tiers).
  // Release snap is a render-phase hitstop. feel.js is nodeSafe:false and is absent from
  // scripts/sf-sim.mjs, so the 47-A tapes cannot see it. motionReduce still returns null
  // before any of these branches.
  if (type === 'tether.release.razor' || rating === 'razor' || event.tier === 'razor') {
    return punch('release.razor', { hsDur: 0.055, fov: 2.4, trauma: 0.16, vig: 0 });
  }
  if (type === 'tether.release.clean' || rating === 'clean' || event.tier === 'clean') {
    return punch('release.clean', { hsDur: 0.038, fov: 1.6, trauma: 0.09, vig: 0 });
  }
  if (type === 'tether.release.good' || rating === 'good' || event.tier === 'good') {
    // Good is intentional but light — still "I did that," below clean.
    return punch('release.good', { hsDur: 0.020, fov: 0.9, trauma: 0.04, vig: 0 });
  }
  if (type === 'tether.release.messy' || rating === 'messy') {
    return null;
  }

  // Tumble start — full punch only for named/important targets; ordinary hosts get a lighter nudge.
  if (type === 'massline.tumbled' || type === 'massline:tumbled' || type === 'ship.tumble.start') {
    if (important) {
      return punch('tumble.important', { hsDur: 0.028, fov: 2.0, trauma: 0.14, vig: 0 });
    }
    return punch('tumble.ordinary', { hsDur: 0, fov: 0.7, trauma: 0.05, vig: 0 });
  }

  // Whip impact severity tiers.
  if (type === 'tether.whip_impact' || type === 'tether:whipImpact' || type === 'massline.whip') {
    if (rating === 'crushing' || severity >= 0.85) {
      return punch('whip.crushing', { hsDur: 0.050, fov: 2.8, trauma: 0.2, vig: 0.06 });
    }
    if (rating === 'solid' || severity >= 0.55) {
      return punch('whip.solid', { hsDur: 0.030, fov: 1.8, trauma: 0.12, vig: 0 });
    }
    // glance / light / default
    return punch('whip.glance', { hsDur: 0, fov: 0.8, trauma: 0.05, vig: 0 });
  }

  // Recover settle — soft FOV only, no hit-stop.
  if (type === 'massline.tumbleEnd' || type === 'massline:tumbleEnd' || type === 'ship.tumble.recover') {
    return punch('tumble.recover', { hsDur: 0, fov: 0.55, trauma: 0.03, vig: 0 });
  }

  return null;
}

function punch(id, fields) {
  return Object.freeze({
    id,
    hsDur: fields.hsDur,
    fov: fields.fov,
    trauma: fields.trauma,
    vig: fields.vig,
    suppress: false,
  });
}

function finite(v, fb = 0) {
  return Number.isFinite(v) ? v : fb;
}

function clamp01(x) {
  if (!Number.isFinite(x)) return 0;
  if (x < 0) return 0;
  if (x > 1) return 1;
  return x;
}

/**
 * PIC-13 — the stored-swing-energy glow, as one scalar the rope material reads every frame.
 *
 * The sim already computes it: src/systems/tetherGameplay.js publishes `tether.strainGlow`
 * (whipGlowFromStoredEnergy / whipStrainGlow) each tick and writes 0 whenever the line is not
 * active. This is a transport, never a second law — no re-derivation from stretch or energy, no
 * smoothing, no accessibility gate (it is steady-state legibility, same class as the load colour).
 * Fails closed to 0 for absent, non-finite or legacy mirrors.
 */
export function resolveMasslineWhipGlow(tether = null) {
  return clamp01(finite(tether && tether.strainGlow, 0));
}

// ---------------------------------------------------------------------------
// Row 492 "The Line you can see": the Line's OWN colour. The neutral cyan the swing trace, the
// release annulus and the release wake already share (0.49, 0.89, 1) — the one value every
// "this body is bound to the Line" read wears, so a glance down the rope names the latched body.
// This is an effect-family colour, not a stage look value: moods (lookMoods.js) own the sector's
// light rig and grade; the Line's signal colour is the same in every mood, like its physics.
// ---------------------------------------------------------------------------
export const MASSLINE_LINE_COLOR = Object.freeze({ r: 0.49, g: 0.89, b: 1.0 });

// ---------------------------------------------------------------------------
// Cable surface profile (VFX_TECHNIQUE_STANDARD §3 "Loaded Massline").
//
// The pure tension -> SHAPE mapping for the drawn line. Everything here is a geometric channel:
// how finely the curve is sampled, how thick each cross-section is, and how the load ferrules are
// cut. Colour is resolved elsewhere (resolveForceNeonScale + the ribbon shader) and is deliberately
// NOT the only load read — width, ferrule profile and curve sampling all move with load on their
// own, so the line still reads loaded in greyscale.
//
// No Three, no clock, no GameState. src/render/masslineCableSurface.js turns these numbers into
// resident buffers; vfx.js owns the live endpoints and feeds them in.
// ---------------------------------------------------------------------------

/** Below this a straight span is already pixel-exact: the shader's travel is a varying, not a mesh. */
const CABLE_SEGMENT_FLOOR = 6;
/**
 * Spans the resident cable buffer holds. Reached only by a whipping, shivering, deeply bowed line.
 * src/render/masslineCableSurface.js allocates against this exact number and re-exports it, so the
 * planner can never ask for a span the buffer does not have.
 */
export const MASSLINE_CABLE_SEGMENT_CAPACITY = 48;
/** Chord-to-arc error accepted per span, in world units (~0.8 px at the supported gameplay camera). */
const CABLE_SAGITTA_TOLERANCE_WU = 0.045;
/** The slack bow is one half-cycle of sin(pi*t) across the span. */
const CABLE_BOW_CYCLES = 0.5;

/**
 * Spans needed to draw one lateral sinusoid inside the tolerance.
 *
 * A sinusoid of amplitude A and k spatial cycles, sampled with n straight spans, departs from the
 * true curve by about A * (pi*k/n)^2 / 2. Solving that for the tolerance gives one rule that covers
 * the slack bow, the whip harmonic and the load shiver alike, instead of a sagitta guess for the
 * first and a samples-per-cycle guess for the other two. A term whose whole amplitude is already
 * below the tolerance is invisible and buys no spans at all.
 */
function spansForLateralTerm(amplitude, cycles, tolerance) {
  const a = Math.abs(Number.isFinite(amplitude) ? amplitude : 0);
  const k = Math.max(0, Number.isFinite(cycles) ? cycles : 0);
  if (!(a > tolerance) || k <= 0) return 0;
  return Math.ceil(Math.PI * k * Math.sqrt(a / (2 * tolerance)));
}
/** Reference tessellation the accepted collar length was authored against (the old fixed SEG). */
const CABLE_COLLAR_LENGTH_REFERENCE = 24 * 3.2;

/**
 * Curvature-sensitive tessellation plus the cross-section and ferrule cut for one drawn cable.
 *
 * `out` is caller-owned so the frame path never allocates.
 *
 * Inputs are all already-resolved presentation truth from the live cable:
 *   chord            world-unit distance between the two RENDERED attachment points
 *   load / taut      the presentation load read (tether.load, phase-floored) and its taut gate
 *   whip / reel      the latch/snap recoil envelope and the winch read, both 0..1
 *   bowMagnitude     peak lateral slack bow, world units (already signed-away)
 *   whipAmplitude    peak lateral whip displacement, world units
 *   shiverAmplitude  peak lateral load shiver, world units
 *   whipCycles       spatial cycles of the whip harmonic across the span
 *   shiverCycles     spatial cycles of the fastest shiver term across the span
 *   segmentCapacity  the resident buffer's span capacity
 */
export function resolveMasslineCableProfile(input = {}, out = {}) {
  const chord = Math.max(0, finite(input.chord, 0));
  const load = clamp01(finite(input.load, 0));
  const taut = input.taut === true;
  const whip = clamp01(finite(input.whip, 0));
  const reel = clamp01(finite(input.reel, 0));
  const parting = input.parting === true;
  const collarCount = Math.max(1, Math.trunc(finite(input.collarCount, 10)));
  const bow = Math.abs(finite(input.bowMagnitude, 0));
  const whipAmplitude = Math.abs(finite(input.whipAmplitude, 0));
  const shiverAmplitude = Math.abs(finite(input.shiverAmplitude, 0));
  const capacity = Math.max(
    CABLE_SEGMENT_FLOOR,
    Math.trunc(finite(input.segmentCapacity, MASSLINE_CABLE_SEGMENT_CAPACITY)),
  );

  // Sample the curve for what is actually on it this frame, term by term. A quiet, straight, taut
  // line needs almost no spans and loses nothing by having few, because the shader's travelling
  // structure rides `aAlong` — a perspective-correct varying that is exactly linear along a
  // straight span. A worked line asks for far more than the old fixed 24 precisely where the old
  // count was under-sampling its own shiver into the jagged read it was trying to avoid. Reduced
  // motion zeroes these amplitudes upstream, so removing the motion also removes its cost.
  const tolerance = CABLE_SAGITTA_TOLERANCE_WU;
  const sagittaNeed = spansForLateralTerm(bow, CABLE_BOW_CYCLES, tolerance);
  const waveNeed = Math.max(
    spansForLateralTerm(whipAmplitude, finite(input.whipCycles, 0), tolerance),
    spansForLateralTerm(shiverAmplitude, finite(input.shiverCycles, 0), tolerance),
  );
  const deviation = bow + whipAmplitude + shiverAmplitude;
  const segments = Math.max(
    CABLE_SEGMENT_FLOOR,
    Math.min(capacity, Math.max(sagittaNeed, waveNeed)),
  );

  // Cross-section. The authored relation is unchanged: a taut line reads THINNER than a slack one,
  // and load swells both draws so a heavy pull is legible in silhouette alone. The load terms are
  // sized for the shipping chase camera (~144 WU, 50° vFOV, 60° tilt ≈ 6.4 px per in-plane world
  // unit at 1600×1000): the ribbon shader's pow 9–18 cross-section concentrates the core into its
  // middle ~15%, and at the old 0.08 load term that filament stayed under a pixel wide at FULL
  // strain — the hairline the 2026-10-21 tape measured at play distance (frames 0042/0379). At
  // load 1 the core filament now spans ≈2 px and the sheath ≈22 px (before the line-class width
  // multiplier), while a quiet line keeps exactly the widths it always had.
  const coreHalfWidth = (taut ? 0.26 : 0.34) + load * 0.80 + whip * 0.08;
  const sheathHalfWidth = 0.62 + 1.10 * load + whip * 0.45 + reel * 0.30;

  // Load ferrules. Length is deliberately keyed off the CHORD against a fixed reference, never off
  // the live span count — otherwise adaptive tessellation would silently resize the hardware.
  //
  // It is then capped at a third of the pitch between rings. That cap is what keeps the hardware
  // legible when the line runs along the camera's screen axis: at the supported 60-degree gameplay
  // tilt a cable pointing up-screen foreshortens by about half, and rings that merely LOOK close
  // together still read as separate rings, while rings that actually touch read as one tube.
  const collarPitch = chord / (collarCount + 1);
  const collarHalfLength = Math.min(
    Math.min(1.9, Math.max(0.5, chord / CABLE_COLLAR_LENGTH_REFERENCE)) * (1 + load * 0.55),
    Math.max(0.05, collarPitch * 0.35),
  );
  // The cut itself is the load read. Slack: a rounded swell barely proud of the rope. Taut: the
  // lips undercut hard and the crown stands off, so the ferrule becomes a machined ring with a
  // real edge. Nothing in this relation is a colour.
  //
  // PARTING is the third state, and it is what keeps a snap distinct from a clean release without
  // touching either one's timing or adding a single particle. A parting line is no longer gripped:
  // the lips open back out toward the crown and the hard shoulder softens, so the hardware visibly
  // lets go while the rope lashes. A clean release has no whip envelope at all, so its ferrules
  // simply hold their shape and fade with the line while the released body carries the momentum —
  // which is exactly where the energy is supposed to go.
  const release = parting ? clamp01(whip) : 0;
  const grip = 1 - release;
  const collarCrownHalfWidth = coreHalfWidth * 1.34 + 0.08 + load * 0.30;
  const collarLipHalfWidth = coreHalfWidth * (0.94 - 0.34 * load * grip)
    + (collarCrownHalfWidth - coreHalfWidth * 0.94) * release * 0.75;
  // Plateau fraction: how much of the ferrule's length is crown rather than ramp. A slack ferrule
  // is a soft dome (long ramps, almost no plateau); a loaded one is a hard-shouldered ring whose
  // crown fills its length and whose sides stand near-vertical.
  const collarCrownFraction = (0.34 + load * 0.52) * grip + 0.18 * release;

  out.segments = segments;
  out.segmentCapacity = capacity;
  out.sagittaSegments = sagittaNeed;
  out.waveSegments = waveNeed;
  out.deviation = deviation;
  out.coreHalfWidth = coreHalfWidth;
  out.sheathHalfWidth = sheathHalfWidth;
  out.collarHalfLength = collarHalfLength;
  out.collarCrownHalfWidth = collarCrownHalfWidth;
  out.collarLipHalfWidth = collarLipHalfWidth;
  out.collarCrownFraction = clamp01(collarCrownFraction);
  out.collarCount = collarCount;
  out.collarPitch = collarPitch;
  out.parting = parting;
  out.grip = grip;
  out.load = load;
  out.taut = taut;
  return out;
}

/**
 * Row 492: the strain → EMISSIVE law for the drawn cable, in one pure place.
 *
 * The cross-section widths above made strain readable in silhouette; this makes it read in light.
 * The core (the white-hot filament) and the sheath (the coloured halo) both scale their intensity
 * with the same working load read the widths use, multiplied by the force-neon energy so a taut
 * line sits strictly above hull-neutral. vfx.js applies its own radiance/accessibility scales on
 * top; `motionReduce`/`flashReduce` damp the neon energy exactly as resolveForceNeonScale does.
 * `heat` is the sustained over-class winch warning read (lineProgression), halo only.
 */
export function resolveMasslineCableRadiance(input = {}, out = {}) {
  const load = clamp01(finite(input.load, 0));
  const whip = clamp01(finite(input.whip, 0));
  const reel = clamp01(finite(input.reel, 0));
  const heat = clamp01(finite(input.heat, 0));
  const neon = resolveForceNeonScale('taut', {
    load,
    motionReduce: input.motionReduce === true,
    flashReduce: input.flashReduce === true,
  });
  const energy = input.taut === true ? neon.energy : 1 + (neon.energy - 1) * 0.35;
  // Core filament: hotter than the old 1.7·load law so a heavy swing's bright centre keeps a
  // multi-pixel read through the chase camera's AA, not a sub-pixel shimmer (tape 2026-10-21).
  out.core = (2.2 + load * 2.6 + reel * 1.5 + whip * 2.1) * energy;
  out.sheath = (1.5 + load * 2.2 + reel * 1.2 + whip * 1.7 + heat * 0.6) * energy;
  out.energy = energy;
  return out;
}

/**
 * Snarl strand lay. One physical relation: a rope's turn count is fixed by how it was laid, but a
 * slack rope's strands bow well away from the axis and a pulled one's collapse toward it. Amplitude
 * therefore carries the tension and turn count does not — which keeps the strand read stable while
 * the line works, instead of appearing to re-braid itself every frame.
 */
export function resolveMasslineWebStrandProfile(input = {}, out = {}) {
  const maxSlack = Math.max(1e-6, finite(input.maxSlack, 12));
  const slack = Math.max(0, Math.min(maxSlack, finite(input.slack, 0)));
  const slackNorm = clamp01(slack / maxSlack);
  out.slack = slack;
  out.slackNorm = slackNorm;
  out.braidTurns = 3;
  out.braidAmplitude = 0.30 + 0.62 * slackNorm;
  out.liftAmplitude = 0.20 + 0.42 * slackNorm;
  return out;
}
