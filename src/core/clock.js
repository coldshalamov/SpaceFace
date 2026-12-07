// One pure fixed-step clock, extracted from the worker host (engine.clock-fixedstep).
// The arithmetic is bit-identical to the production rules it replaces: a hard debt cap
// of 3 ticks (the world loses time it cannot compute instead of replaying a backlog),
// a 14 ms directive work budget, and deadline scheduling that skips missed deadlines in
// one bounded jump rather than spinning zero-delay catch-up turns. Pacing only: which
// steps run, and their order, is unchanged, so determinism and the replay golden hold.

import { perfNow } from './perfRuntime.js';

export const TICKS_PER_SECOND = 60;
export const SIM_DT = 1 / TICKS_PER_SECOND;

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

// ONE WORLD CLOCK: the ordinary clock carries at most a few ticks of debt. When the
// simulation cannot keep up, the world LOSES the time (it runs slow, all layers
// together) instead of banking up to a second of it and replaying that at two steps a
// wake — the fast-forward after a slow patch.
export const MAX_DEBT_TICKS = 3;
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
    const cap = Number.isSafeInteger(capTicks) && capTicks > 0 ? capTicks : 1;
    let steps = 0;
    let shedSteps = 0;
    if (this.accumulator > MAX_DEBT_SECONDS) {
      shedSteps = Math.max(0, Math.ceil(
        (this.accumulator - MAX_DEBT_SECONDS) / SIM_DT - 1e-9,
      ));
      this.accumulator -= shedSteps * SIM_DT;
    }
    while (this.accumulator + 1e-12 >= SIM_DT && steps < cap) {
      this.accumulator -= SIM_DT;
      steps++;
    }
    if (this.accumulator < 1e-12) {
      this.accumulator = 0;
    }
    return { steps, shedSteps };
  }

  // A pause or epoch boundary preserves only the sub-tick phase. Whole-step debt from
  // the previous flight interval must not execute after a hidden or paused interval.
  resetPhase() {
    this.accumulator %= SIM_DT;
    if (this.accumulator < 1e-12 || SIM_DT - this.accumulator < 1e-12) {
      this.accumulator = 0;
    }
  }
}
