import { PacingRamp } from '../../src/core/clock.js';
import { expireTimeEffectHolds, readTimeEaseMs } from '../../src/core/timeEffects.js';

// Exercise the clock with a controlled wall time. Expiration can cross several
// deadlines between samples. Each release starts at its actual deadline.
const clocks = new WeakMap();
export function workerRateAt(state, nowMs) {
  let ramp = clocks.get(state);
  if (!ramp) {
    ramp = new PacingRamp(state.timeScale ?? 1);
    clocks.set(state, ramp);
  }
  const advance = at => {
    const next = state.timeScale ?? 1;
    if (next !== ramp.target) ramp.retarget(next, readTimeEaseMs(state), at);
  };
  advance(nowMs);
  expireTimeEffectHolds(state, nowMs, advance);
  return ramp.value(nowMs);
}
