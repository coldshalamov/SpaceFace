// Fixed-step policy shared by explicit worker commands and headless tools.
import { FixedStepClock, SIM_DT as LOOP_FIXED_DT } from './clock.js';

export { LOOP_FIXED_DT };
export const MAX_CATCHUP_STEPS = 4;
// Legacy hitch classification remains available to diagnostics; pacing keeps the full
// catch-up ceiling and lets the shared clock bound the debt.
export const HITCH_FRAME_TICKS = 6.5;
export const HITCH_CATCHUP_STEPS = 2;

/** True when this callback's frame delta is a hitch rather than a slow-but-steady frame rate. */
export function isHitchFrame(frameDt, fixedDt = LOOP_FIXED_DT) {
  const dt = Number.isFinite(fixedDt) && fixedDt > 0 ? fixedDt : LOOP_FIXED_DT;
  return Number.isFinite(frameDt) && frameDt > dt * HITCH_FRAME_TICKS;
}

/** Step cap for this callback, including after a hitch. */
export function frameSimStepCap({
  frameDt = 0,
  fixedDt = LOOP_FIXED_DT,
  maxSteps = MAX_CATCHUP_STEPS,
} = {}) {
  const configured = Math.max(1, Math.floor(Number.isFinite(maxSteps) ? maxSteps : MAX_CATCHUP_STEPS));
  return configured;
}

export function advanceFixedTimestep(
  accumulator,
  frameDt,
  timeScale,
  step,
  out = null,
  dt = LOOP_FIXED_DT,
  maxSteps = MAX_CATCHUP_STEPS,
  clock = new FixedStepClock(),
) {
  const result = out || { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 };
  result.steps = 0;
  result.shedBacklog = false;
  result.shedSteps = 0;
  result.accumulator = Number.isFinite(accumulator) ? Math.max(0, accumulator) : 0;

  const scale = Number.isFinite(timeScale) ? timeScale : 0;
  const frameSeconds = Number.isFinite(frameDt) ? Math.max(0, frameDt) : 0;
  const fixedDt = Number.isFinite(dt) && dt > 0 ? dt : LOOP_FIXED_DT;
  if (!(scale > 0)) return result;
  clock.accumulator = result.accumulator;
  clock.accrue(frameSeconds * 1000, scale);
  const taken = clock.takeSteps({ capTicks: maxSteps });
  while (result.steps < taken.steps) {
    if (step(fixedDt) === false) break;
    result.steps++;
  }
  clock.accumulator += (taken.steps - result.steps) * fixedDt;
  result.accumulator = clock.accumulator;
  result.shedSteps = taken.shedSteps;
  result.shedBacklog = taken.shedSteps > 0;
  return result;
}
