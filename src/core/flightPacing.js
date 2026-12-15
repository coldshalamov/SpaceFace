// Only an authoritative flight clock evaluates the crowd. Title, pause and
// diagnostics can read the current scale without running scanner logic.
import { createTimeEffects, readTimeEffectScale } from './timeEffects.js';
import { FixedStepClock, MAX_CLOCK_STEPS, SIM_DT } from './clock.js';
import { isHostileToPlayer } from '../systems/scannerReadModel.js';

// The encounter, not machine speed, decides whether the world gets a slower beat.
// Stop at three: the clock only needs the threshold, and the index owns the hull roster.
function crowdPaceAssist(state) {
  const player = state?.entities?.get(state.playerId);
  if (!player?.alive || !player.pos) return 0;
  let count = 0;
  for (const hull of state.entityIndex?.shipLike || []) {
    if (!hull.alive || hull === player || !hull.pos) continue;
    const dx = hull.pos.x - player.pos.x;
    const dz = hull.pos.z - player.pos.z;
    if (dx * dx + dz * dz <= 900 * 900 && isHostileToPlayer(hull, player.team, state) && ++count >= 3) return 1;
  }
  return 0;
}

const PACE_ASSIST_SOURCE = 'runtime:pace-assist';
// Leave room in the half-second response for detection and a complete
// settled tick (the published rate is an interval mean, not the endpoint).
const PACE_ASSIST_EASE_MS = 440;

// Only a committed step changes the crowd request. Commands and diagnostics
// can read the winning time effect without walking the ship index.
function updatePaceAssist(state) {
  const assist = crowdPaceAssist(state);
  state.paceAssist = assist;
  const effects = createTimeEffects(state);
  if (assist) {
    if (readTimeEffectScale(state, PACE_ASSIST_SOURCE) !== 0.88) {
      effects.set(PACE_ASSIST_SOURCE, { scale: 0.88, easeMs: PACE_ASSIST_EASE_MS, releaseEaseMs: PACE_ASSIST_EASE_MS });
    }
  } else if (readTimeEffectScale(state, PACE_ASSIST_SOURCE) !== 1) {
    effects.clear(PACE_ASSIST_SOURCE);
  }
  return effects;
}

export function effectiveFlightScale(state) {
  return updatePaceAssist(state).getEffectiveScale();
}

const STEP_MS = SIM_DT * 1000;

// Invert the same integral that earned the step. Constant-rate intervals
// have a direct solution. Only an active ease needs a bounded search.
function crossingMs(ramp, start, end, owedMs) {
  if (!ramp.active(start)) return start + owedMs / ramp.target;
  let lo = start, hi = end;
  for (let i = 0; i < 32; i++) {
    const mid = (lo + hi) / 2;
    if ((mid - start) * ramp.average(start, mid) < owedMs) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

// The accumulator owns all debt. Keep just the wall crossings of its four
// newest whole steps, including any that the work budget defers to a later turn.
export class FlightStepClock extends FixedStepClock {
  stamps = Array.from({ length: MAX_CLOCK_STEPS }, () => ({ deadlineMs: 0, rate: 0 }));
  next = 0;
  phaseStartMs = NaN;

  resetPhase() {
    super.resetPhase();
    this.phaseStartMs = NaN;
  }

  record(deadlineMs, rate) {
    const stamp = this.stamps[this.next];
    stamp.deadlineMs = deadlineMs;
    stamp.rate = rate;
    this.next = (this.next + 1) % MAX_CLOCK_STEPS;
    this.phaseStartMs = deadlineMs;
  }

  stampFor(remaining) {
    return this.stamps[(this.next + MAX_CLOCK_STEPS - remaining) % MAX_CLOCK_STEPS];
  }

  accrueInterval(start, end, ramp) {
    if (!(end > start)) return;
    const before = this.accumulator;
    const whole = Math.floor((before + 1e-12) / SIM_DT);
    const phase = (before - whole * SIM_DT) * 1000;
    if (!Number.isFinite(this.phaseStartMs)) this.phaseStartMs = start - phase / ramp.value(start);
    this.accrue(end - start, ramp.average(start, end));
    const earned = Math.floor((this.accumulator + 1e-12) / SIM_DT) - whole;
    // Skip a shed backlog in one jump, preserving the fractional phase.
    const skip = Math.max(0, earned - MAX_CLOCK_STEPS);
    if (skip) this.phaseStartMs = crossingMs(ramp, start, end, skip * STEP_MS - phase);
    for (let i = skip + 1; i <= earned; i++) {
      const deadline = crossingMs(ramp, start, end, i * STEP_MS - phase);
      // The start can precede the latest retarget. The full interval earned
      // exactly one dt across all of those ramp segments.
      this.record(deadline, STEP_MS / (deadline - this.phaseStartMs));
    }
  }

  pullNextTick(now, ramp) {
    const credit = super.pullNextTick();
    if (credit > 0) {
      // The action spends the fractional tick now. Its early credit is
      // neither a rate spike nor time owed again at the original deadline.
      const elapsed = now - this.phaseStartMs;
      this.record(now, elapsed > 0 ? (SIM_DT - credit) * 1000 / elapsed : ramp.value(now));
    }
    return credit;
  }
}
