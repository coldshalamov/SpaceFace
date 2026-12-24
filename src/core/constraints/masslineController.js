// SpaceFace Flight V3 — Massline / tractor-tether controller.
//
// This is not a second physics solver. Rapier owns momentum exchange and the
// relative response of light/heavy bodies. This module owns two things:
//
//   1. The winch: a smoothed rest length that loses authority under load, so a
//      heavy target feels heavy without ad-hoc velocity corrections.
//   2. The line's ONE load envelope (stepLineEnvelope): the single rule every rope
//      breaks by. The rope carries no heat, energy or integrity. It fails one
//      physical way — its load stays above its rating for longer than its grace, or
//      spikes past the catastrophic ratio — and never before the pilot has seen the
//      near-break warning for a full window. The attachment authority
//      (combat/attachments.js) is the only caller that acts on the verdict.

import { LINE_CLASS_BUDGET_MULT } from '../../data/lineProgression.js';

export const MASSLINE_SCHEMA_VERSION = 2;

// The one envelope every line is graded against. Ratios are load / rated load.
export const LINE_ENVELOPE = Object.freeze({
  // The line starts to sing (tether:nearBreak) at three quarters of its rating.
  warnRatio: 0.75,
  // A warned line re-arms its warning only after the load falls well clear.
  rearmRatio: 0.375,
  // Thirty-six fixed ticks (0.6 s at 60 Hz): every break is preceded by at least this
  // much visible warning, however violent the load (03_COMBAT ruling: a break announces
  // itself for 0.6 s first; overload otherwise pays out line instead of snapping).
  warningTicks: 36,
  // A winch line may sit above its rating this long before it parts, unless its
  // definition authors its own grace. Plain ropes without a winch have none.
  winchGraceS: 0.22,
  // Above this multiple of the rating the line parts as soon as the warning has shown.
  catastrophicRatio: 1.75,
  // Overload time drains faster than it fills, so a line that recovers is forgiven.
  overloadDrainPerTick: 1.8,
});

export const DEFAULT_MASSLINE_DEF = Object.freeze({
  id: 'attachment_massline_s',
  minLength: 8,
  maxLength: 220,
  defaultLength: 70,
  reelInSpeed: 28,
  reelOutSpeed: 42,
  reelAcceleration: 90,
  holdCompliance: 0.035,
  damping: 18,
  // Rated tension: the winch stalls against it and the envelope grades load by it.
  maxTension: 10250,
  visual: Object.freeze({
    coreRadius: 0.16,
    haloRadius: 0.52,
    pulseSpeed: 3.4,
    noiseAmplitude: 0.65,
    slackSag: 5.5,
  }),
});

export function createMasslineRuntime(defLike = DEFAULT_MASSLINE_DEF) {
  const def = normalizeDef(defLike);
  return {
    schemaVersion: MASSLINE_SCHEMA_VERSION,
    state: 'idle',
    restLength: def.defaultLength,
    targetLength: def.defaultLength,
    reelVelocity: 0,
    lastTension: 0,
  };
}

/**
 * Advance the winch state. The winch never cuts the line: load failure belongs to
 * stepLineEnvelope, and deliberate cuts belong to the attachment service.
 *
 * @param {Object} args
 * @param {number} args.dt fixed simulation step
 * @param {Object} args.def attachment definition
 * @param {Object} args.runtime previous serialized runtime
 * @param {Object} args.telemetry physics attachment telemetry
 * @param {Object} args.command {reel:-1..1, overdrive:boolean}
 * @param {Object} args.ownerBody optional mass/velocity data
 * @param {Object} args.targetBody optional mass/velocity data
 */
export function stepMassline(args = {}) {
  const dt = clamp(finite(args.dt), 0, 0.25);
  const def = normalizeDef(args.def);
  const prev = normalizeRuntime(args.runtime, def);
  const t = normalizeTelemetry(args.telemetry, prev.restLength);
  const command = normalizeCommand(args.command);
  if (!(dt > 0)) return buildResult(prev, def, t, args.ownerBody, args.targetBody);

  const requestedReel = command.reel;
  const reelMax = requestedReel < 0 ? def.reelInSpeed : def.reelOutSpeed;
  const overdriveMult = command.overdrive ? 1.45 : 1;
  const desiredReelVelocity = requestedReel * reelMax * overdriveMult;
  const reelVelocity = approach(prev.reelVelocity, desiredReelVelocity, def.reelAcceleration * dt);
  let targetLength = clamp(prev.targetLength + reelVelocity * dt, def.minLength, def.maxLength);

  // The joint length is smoothed rather than teleported. Under high tension, the
  // winch also loses authority; this is what makes a heavy target feel heavy without
  // writing ad-hoc velocity corrections.
  const tensionRatio = t.tension / Math.max(def.maxTension, 1);
  const stall = clamp(1 - Math.max(0, tensionRatio - 0.65) / 0.75, 0.08, 1);
  const lengthRate = Math.abs(reelVelocity) * stall;
  let restLength = moveToward(prev.restLength, targetLength, lengthRate * dt);

  // Overload slips: above rating the winch pays out line at its own pay-out rate instead of
  // holding the load until something parts. The target follows the slipped length so the
  // winch does not reel the slack straight back.
  const slipping = tensionRatio > 1;
  if (slipping) {
    restLength = Math.min(def.maxLength, Math.max(restLength, prev.restLength + def.reelOutSpeed * dt));
    targetLength = Math.max(targetLength, restLength);
  }

  let state = 'holding';
  if (slipping) state = 'paying-out';
  else if (requestedReel < -0.01) state = 'reeling-in';
  else if (requestedReel > 0.01) state = 'paying-out';
  else if (t.distance < restLength - 0.2) state = 'slack';

  const next = {
    schemaVersion: MASSLINE_SCHEMA_VERSION,
    state,
    restLength,
    targetLength,
    reelVelocity,
    lastTension: t.tension,
  };
  return buildResult(next, def, t, args.ownerBody, args.targetBody);
}

/**
 * The one load envelope. Pure: reads the previous envelope record and this tick's
 * load, returns the next record and the verdict. The caller owns the side effects
 * (the warning receipt and the single break call).
 *
 * @param {Object} prev {nearBreakWarned, breakWarningUntilTick, overloadTicks}
 * @param {Object} input
 * @param {number} input.tick current fixed tick
 * @param {boolean} input.armed false inside the line's creation grace
 * @param {number} input.tension measured line tension
 * @param {number} input.ratedTension the line's rating (fitted spool and Line Class included)
 * @param {boolean} input.tensionCanBreak false for manual-only endpoints: ambient tension is read, never failed
 * @param {number} input.storedLoad deliberate reaction load the line carries (brace recoil, blade cuts)
 * @param {number} input.storedRating the rating stored load is graded against
 * @param {number} input.graceTicks ticks the load may sit above the rating before the line parts
 * @param {number} input.catastrophicRatio ratio that parts the line as soon as the warning has shown
 */
export function stepLineEnvelope(prev = {}, input = {}) {
  const tick = Math.trunc(finite(input.tick));
  const rated = finite(input.ratedTension);
  const tensionRatio = rated > 0 ? Math.max(0, finite(input.tension)) / rated : 0;
  const storedRating = finite(input.storedRating);
  const storedRatio = storedRating > 0 ? Math.max(0, finite(input.storedLoad)) / storedRating : 0;
  // The reading is honest on every line; only the failing ratio is gated.
  const loadRatio = Math.max(tensionRatio, storedRatio);
  const failRatio = Math.max(input.tensionCanBreak === true ? tensionRatio : 0, storedRatio);
  const storedDominant = storedRatio > 0 && storedRatio >= (input.tensionCanBreak === true ? tensionRatio : 0);

  let nearBreakWarned = prev.nearBreakWarned === true;
  let breakWarningUntilTick = Number.isFinite(prev.breakWarningUntilTick) ? prev.breakWarningUntilTick : null;
  let overloadTicks = Math.max(0, finite(prev.overloadTicks));
  let warn = false;
  let cut = false;

  if (input.armed !== false) {
    if (failRatio >= LINE_ENVELOPE.warnRatio && !nearBreakWarned) {
      nearBreakWarned = true;
      breakWarningUntilTick = tick + LINE_ENVELOPE.warningTicks;
      warn = true;
    } else if (nearBreakWarned && failRatio < LINE_ENVELOPE.rearmRatio
      && (breakWarningUntilTick == null || tick >= breakWarningUntilTick)) {
      nearBreakWarned = false;
    }
    overloadTicks = failRatio >= 1
      ? overloadTicks + 1
      : Math.max(0, overloadTicks - LINE_ENVELOPE.overloadDrainPerTick);
    const catastrophicRatio = finite(input.catastrophicRatio) > 1
      ? input.catastrophicRatio
      : LINE_ENVELOPE.catastrophicRatio;
    const warningShown = nearBreakWarned && breakWarningUntilTick != null && tick >= breakWarningUntilTick;
    cut = failRatio >= 1 && warningShown
      && (failRatio >= catastrophicRatio || overloadTicks >= Math.max(0, finite(input.graceTicks)));
  } else {
    overloadTicks = 0;
  }

  return {
    loadRatio,
    failRatio,
    storedDominant,
    warn,
    cut,
    nearBreakWarned,
    breakWarningUntilTick,
    overloadTicks,
  };
}

/**
 * Approximate qualitative mass response for HUD/AI only. The solver remains the
 * source of truth. A ratio near 0 means the owner is the anchor; near 1 means the
 * owner will be moved far more than the target.
 */
export function estimateMasslineResponse(ownerMass, targetMass) {
  const a = positive(ownerMass, 1);
  const b = positive(targetMass, 1);
  const sum = a + b;
  return {
    ownerMotionShare: b / sum,
    targetMotionShare: a / sum,
    reducedMass: a * b / sum,
    massRatio: a / b,
  };
}

function buildResult(runtime, def, telemetry, ownerBody = null, targetBody = null) {
  const slack = Math.max(0, runtime.restLength - telemetry.distance);
  const tensionFraction = clamp(telemetry.tension / Math.max(def.maxTension, 1), 0, 2);
  const relative = estimateMasslineResponse(ownerBody && ownerBody.mass, targetBody && targetBody.mass);
  return {
    schemaVersion: MASSLINE_SCHEMA_VERSION,
    runtime,
    action: {
      restLength: runtime.restLength,
      // Rapier rope joints are rebuilt only when the change is meaningful; this
      // threshold prevents needless allocation churn at 60 Hz.
      shouldUpdateJoint: Math.abs(runtime.restLength - telemetry.restLength) >= 0.015,
    },
    telemetry: {
      attachmentId: telemetry.attachmentId,
      state: runtime.state,
      distance: telemetry.distance,
      restLength: runtime.restLength,
      targetLength: runtime.targetLength,
      slack,
      tension: telemetry.tension,
      tensionFraction,
      reelVelocity: runtime.reelVelocity,
      massResponse: relative,
    },
    visual: {
      coreRadius: def.visual.coreRadius * (1 + 0.45 * tensionFraction),
      haloRadius: def.visual.haloRadius * (1 + 0.75 * tensionFraction),
      pulseSpeed: def.visual.pulseSpeed * (1 + 1.2 * tensionFraction),
      noiseAmplitude: def.visual.noiseAmplitude * (1 - clamp(tensionFraction, 0, 1) * 0.72),
      sag: def.visual.slackSag * clamp(slack / Math.max(runtime.restLength, 1), 0, 1),
      overload: tensionFraction > 1,
    },
  };
}

// Only frozen definitions prepared by this module can take the fast path.
const preparedDefs = new WeakSet();
function normalizeDef(defLike = {}) {
  if (preparedDefs.has(defLike)) return defLike;
  const d = { ...DEFAULT_MASSLINE_DEF, ...(defLike || {}), visual: { ...DEFAULT_MASSLINE_DEF.visual, ...((defLike && defLike.visual) || {}) } };
  d.minLength = positive(d.minLength, DEFAULT_MASSLINE_DEF.minLength);
  d.maxLength = Math.max(d.minLength, positive(d.maxLength, DEFAULT_MASSLINE_DEF.maxLength));
  d.defaultLength = clamp(positive(d.defaultLength, DEFAULT_MASSLINE_DEF.defaultLength), d.minLength, d.maxLength);
  return d;
}

export function lineClassReachScale(classIndex) {
  const idx = Math.max(1, Math.min(8, Math.floor(Number(classIndex) || 1)));
  return 1 + 0.12 * (idx - 1);
}

// Deployed lines already carry the length bought at latch. Class changes can
// raise tension and reel speed without silently changing that joint's payout.
export function scaleMasslineDefForClass(defLike, classIndex, deployedLength = null) {
  const def = normalizeDef(defLike);
  const idx = Math.max(1, Math.min(8, Math.floor(Number(classIndex) || 1)));
  const mult = LINE_CLASS_BUDGET_MULT[idx] || 1.0;
  const prepared = idx <= 1 ? def : {
    ...def,
    maxTension: def.maxTension * mult,
    reelInSpeed: def.reelInSpeed * mult,
    reelOutSpeed: def.reelOutSpeed * mult,
    maxLength: deployedLength ?? def.maxLength * lineClassReachScale(idx),
  };
  Object.freeze(prepared.visual);
  preparedDefs.add(prepared);
  return Object.freeze(prepared);
}

// Old saves carried heat, integrity, overheat, work and load-history fields; they are
// dropped here, so a Continue resumes the same line with none of them.
function normalizeRuntime(runtime, def) {
  const r = runtime && typeof runtime === 'object' ? runtime : createMasslineRuntime(def);
  return {
    schemaVersion: MASSLINE_SCHEMA_VERSION,
    state: String(r.state || 'idle'),
    restLength: clamp(finite(r.restLength, def.defaultLength), def.minLength, def.maxLength),
    targetLength: clamp(finite(r.targetLength, def.defaultLength), def.minLength, def.maxLength),
    reelVelocity: finite(r.reelVelocity),
    lastTension: Math.max(0, finite(r.lastTension)),
  };
}

function normalizeTelemetry(t = {}, fallbackLength) {
  return {
    attachmentId: t.attachmentId == null ? null : String(t.attachmentId),
    restLength: positive(t.restLength, fallbackLength),
    distance: Math.max(0, finite(t.distance, fallbackLength)),
    tension: Math.max(0, finite(t.tension)),
  };
}

function normalizeCommand(command = {}) {
  return {
    reel: clamp(finite(command.reel), -1, 1),
    overdrive: !!command.overdrive,
  };
}

function approach(cur, target, amount) { return moveToward(cur, target, Math.abs(amount)); }
function moveToward(cur, target, amount) { const d = target - cur; return Math.abs(d) <= amount ? target : cur + Math.sign(d) * amount; }
function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function finite(v, fallback = 0) { return Number.isFinite(v) ? v : fallback; }
function positive(v, fallback) { return Number.isFinite(v) && v > 0 ? v : fallback; }
