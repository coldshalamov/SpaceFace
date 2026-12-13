// One pure fixed-step clock, extracted from the worker host (engine.clock-fixedstep).
// The clock bounds catch-up debt while keeping a short backlog for recovery.
// a 14 ms directive work budget, and deadline scheduling that skips missed deadlines in
// one bounded jump rather than spinning zero-delay catch-up turns. Pacing only: which
// steps run, and their order, is unchanged, so determinism and the replay golden hold.

import { perfNow } from './perfRuntime.js';

export const TICKS_PER_SECOND = 60;
export const SIM_DT = 1 / TICKS_PER_SECOND;

// The newest publication starts a one-tick blend. Both realms stamp wall
// time from their performance origins. Missing callbacks never build debt
// here, and a late or repeated frame stops at the newest committed pose.
export class DisplayClock {
  reset() {
    this.lastTime = -Infinity;
    this.epoch = this.life = undefined;
  }

  constructor() { this.reset(); }

  timeOf(snapshot, wallMs, scale = 1) {
    if (!snapshot?.valid || !Number.isFinite(snapshot.simTime)) return NaN;
    const { epoch, lifecycleGeneration, simTime, wallStampMs } = snapshot;
    if (epoch !== this.epoch || lifecycleGeneration !== this.life || simTime < this.lastTime) {
      this.reset();
      this.epoch = epoch;
      this.life = lifecycleGeneration;
    }
    const elapsed = (wallMs - wallStampMs) / 1000;
    const lag = scale > 0 && Number.isFinite(elapsed)
      ? Math.max(0, SIM_DT - Math.max(0, elapsed) * scale) : 0;
    // A rate change during a tick must never rewind an already drawn pose.
    this.lastTime = Math.max(this.lastTime, simTime - lag);
    return this.lastTime;
  }
}

// The one now(): the host-pacing read goes through perfNow(), the sanctioned wall-clock seam
// (src/core/perfRuntime.js). Pacing only; it never enters a step.
export function nowMs() {
  return perfNow();
}

// Reply work budget for one tick directive: once the host has spent this much wall time
// inside a directive it stops early and leaves the unexecuted steps in the bounded
// accumulator. 14 ms lets one heavy step (or two light steps) plus the fixed directive
// tail (~2 ms measured) fit one wake; the rest stays as bounded debt for the next turn.
// Explicit-step directives carry no budget and always run exactly the steps requested.
export const CLOCK_WORK_BUDGET_MS = 14;

// Four whole steps at most. Always keep the fractional deadline phase.
export const MAX_CLOCK_STEPS = 4;
export const MAX_DEBT_TICKS = MAX_CLOCK_STEPS;
export const MAX_DEBT_SECONDS = MAX_DEBT_TICKS / TICKS_PER_SECOND;

// Keep timer wakeups on the fixed-step deadline rather than adding a full interval
// after every asynchronous authoritative tick. A late callback (or a long tick) skips
// missed deadlines in one bounded jump; it never spins a zero-delay catch-up loop after
// the step cap has shed the debt.
export function nextFixedStepDeadline(deadlineMs, nowMsValue, intervalMs = SIM_DT * 1000) {
  const interval = Number.isFinite(intervalMs) && intervalMs > 0 ? intervalMs : SIM_DT * 1000;
  const now = Number.isFinite(nowMsValue) ? nowMsValue : 0;
  let next = Number.isFinite(deadlineMs) && deadlineMs > 0 ? deadlineMs : now;
  if (next <= now) {
    next += (Math.floor((now - next) / interval) + 1) * interval;
    // Floating-point phase ratios can land exactly on `now` after the skip.
    // Keep the returned deadline strictly future so a delayed worker cannot
    // manufacture a zero-delay timer turn.
    if (next <= now) next += interval;
  }
  return next;
}

export class FixedStepClock {
  constructor() {
    // Fractional seconds of sim time the wall clock has owed and not yet executed.
    this.accumulator = 0;
    // Ticks the wall clock has owed while active — stepped vs owed is the sim/wall
    // numerator and denominator the lane attributes.
    this.owedTicks = 0;
    this.shedEpisodes = 0;
    this.shedding = false;
  }

  // Close an elapsed wall interval at the given time scale: the owed sim seconds
  // accrue onto the accumulator. Non-finite or negative intervals owe nothing.
  accrue(wallMs, scale) {
    const seconds = Number.isFinite(wallMs) ? Math.max(0, wallMs / 1000) : 0;
    const owedSeconds = seconds * scale;
    this.accumulator += owedSeconds;
    this.owedTicks += owedSeconds / SIM_DT;
  }

  // Consume the accumulator into one bounded batch of steps. The debt cap is hard:
  // a spike longer than the cap is one honest pause, never a replayed backlog.
  // Returns { steps, shedSteps } — the steps to execute now and the steps the world
  // lost to the cap. Step sequence is unchanged; only how steps group into batches.
  takeSteps({ capTicks } = {}) {
    const cap = Math.min(MAX_CLOCK_STEPS, Number.isSafeInteger(capTicks) && capTicks > 0 ? capTicks : 1);
    const due = Math.floor((this.accumulator + 1e-12) / SIM_DT);
    const shedSteps = Math.max(0, due - MAX_DEBT_TICKS);
    const steps = Math.min(due, cap);
    this.accumulator -= (steps + shedSteps) * SIM_DT;
    if (shedSteps > 0 && !this.shedding) {
      this.shedding = true;
      this.shedEpisodes++;
    }
    if (this.accumulator < 1e-12) {
      this.accumulator = 0;
    }
    if (!shedSteps && this.accumulator < SIM_DT) this.shedding = false;
    return { steps, shedSteps };
  }

  // Raise the owed time to exactly one tick if it is below it (never more), so the next
  // takeSteps() yields a step now instead of after the wall time the slow pacing would take.
  // Telekinesis uses this at almost-freeze pacing (0.03x: a tick every ~555 ms) so a fire or
  // cancel edge is read by the sim this frame and the ease-out starts at once. Returns the owed
  // seconds added (0 when a whole tick was already owed).
  pullNextTick() {
    if (this.accumulator + 1e-12 >= SIM_DT) return 0;
    const added = SIM_DT - this.accumulator;
    this.accumulator = SIM_DT;
    this.owedTicks += added / SIM_DT;
    return added;
  }

  // A pause or epoch boundary preserves only the sub-tick phase. Whole-step debt from
  // the previous flight interval must not execute after a hidden or paused interval.
  resetPhase() {
    this.shedding = false;
    this.accumulator %= SIM_DT;
    if (this.accumulator < 1e-12 || SIM_DT - this.accumulator < 1e-12) {
      this.accumulator = 0;
    }
  }
}

// ---------------------------------------------------------------------------
// Pacing ramp: how fast wall time feeds the fixed 60 Hz sim eases between scales.
//
// The simulation still takes whole fixed steps; this only shapes the rate at which the owed
// seconds accrue (time effects request a scale plus an `easeMs`, src/core/timeEffects.js). A smooth
// step in wall milliseconds, never a snap: telekinesis slow time rides it in 200 ms and out in 120 ms.
// A change to or from 0 (pause, loading, a modal) and any lab speed above 1 are snaps: pacing must
// stop and start exactly when the owner says so.
//
// One instance per clock host. The worker's local clock drives `localClock.scale` through one and
// the presentation realm keeps another advanced by presentation time, which is both the main-lane
// fallback pacing value and what render reads (easedPacingScale) for the grey-out.
// ---------------------------------------------------------------------------

export const PACING_RAMP_MIN_MS = 1;

export class PacingRamp {
  constructor(scale = 1) {
    this.from = scale;
    this.to = scale;
    this.startMs = 0;
    this.durMs = 0;
  }

  // The scale the ramp is easing toward.
  get target() { return this.to; }

  // True while a ramp has not reached its target at `nowMs`.
  active(nowMs) {
    return this.durMs > 0 && nowMs < this.startMs + this.durMs;
  }

  // Instantaneous eased scale at `nowMs`.
  value(nowMs) {
    if (!(this.durMs > 0)) return this.to;
    const u = (nowMs - this.startMs) / this.durMs;
    if (u <= 0) return this.from;
    if (u >= 1) return this.to;
    return this.from + (this.to - this.from) * (u * u * (3 - 2 * u));
  }

  // Start easing toward `target` over `easeMs` of wall time from `nowMs`. Snaps when either end is
  // zero, the target exceeds 1 (lab speed), the ease is not positive, or nothing changes.
  retarget(target, easeMs, nowMs) {
    const next = Number.isFinite(target) ? Math.max(0, target) : 0;
    if (next === this.to && !this.active(nowMs)) return;
    const current = this.value(nowMs);
    const snap = !(easeMs >= PACING_RAMP_MIN_MS) || next <= 0 || current <= 0 || next > 1 || current > 1;
    this.from = snap ? next : current;
    this.to = next;
    this.startMs = nowMs;
    this.durMs = snap ? 0 : easeMs;
  }

  // Snap straight to `scale` (a lifecycle boundary).
  reset(scale) {
    this.from = scale;
    this.to = scale;
    this.startMs = 0;
    this.durMs = 0;
  }

  // Mean eased scale over [t0Ms, t1Ms]: the exact integral of the smooth step, so an interval
  // that straddles a ramp accrues exactly the sim time the ramp owes and nothing depends on how
  // often the host happens to wake.
  average(t0Ms, t1Ms) {
    const span = t1Ms - t0Ms;
    if (!(span > 0)) return this.value(t1Ms);
    if (!(this.durMs > 0)) return this.to;
    return (this._integral(t1Ms) - this._integral(t0Ms)) / span;
  }

  _integral(t) {
    const { from, to, startMs, durMs } = this;
    if (t <= startMs) return from * (t - startMs);
    const u = (t - startMs) / durMs;
    // Antiderivative of the smooth step 3u^2 - 2u^3 is u^3 - u^4 / 2 (0.5 at u = 1).
    if (u < 1) return from * (t - startMs) + (to - from) * durMs * (u * u * u - u * u * u * u / 2);
    return from * durMs + (to - from) * durMs * 0.5 + to * (t - startMs - durMs);
  }
}

// Below this eased pacing scale a telekinesis fire or cancel edge pulls the next tick forward.
export const INSTANT_EDGE_PACING_BELOW = 0.2;

// The main-thread fallback has no worker clock to pull. Its input system raises this request on an
// instant edge (a fire, a tap that leaves aim, a cancel) and the presentation runner takes it once
// per frame, pulling the runner's next tick forward if pacing is still almost frozen.
let instantTickRequested = false;
export function requestInstantTick() { instantTickRequested = true; }
export function takeInstantTickRequest() {
  const was = instantTickRequested;
  instantTickRequested = false;
  return was;
}

// Is this raw input descriptor one that must be read by the sim at once while time is almost
// frozen? A left-mouse release (fire), a right-mouse tap (leaves aim), a Backspace press (cancel) or a Tab (the lock lands now). Right-mouse box drags are
// not: the world keeps its slow crawl while the player draws.
export function isInstantTelekinesisEdge(d) {
  if (!d || d.repeat === true) return false;
  // Every button or key edge is a verb edge (a box closing, the throw arrow, a cancel, a Tab lock, the
  // line's press and release): while time is almost frozen the sim must read it on the next frame, not
  // up to half a second later. Pointer travel and held-key repeats are not edges.
  return d.type === 'mousedown' || d.type === 'mouseup' || d.type === 'keydown' || d.type === 'keyup';
}
