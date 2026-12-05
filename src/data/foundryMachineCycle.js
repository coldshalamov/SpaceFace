export const FOUNDRY_PRESS_TIMING = Object.freeze({ warmup: 12, tell: 1.5, active: 1, period: 7 });

/**
 * R13-6: the start press's trap stroke. A hostile, or a body the pilot set
 * moving, entering the press bed fires a short tell and a short surge; the press's ambient
 * cycle then carries on from the trap stamp (see `restartedCyclePhase`).
 */
export const FOUNDRY_PRESS_TRAP = Object.freeze({
  armS: 3, minSpeedWuS: 30, tellS: 0.35, surgeS: 0.6, anvilRadius: 46, provenanceTicks: 180,
});

/**
 * One cycle restarted at an origin. The first cycle after the origin may run a shorter tell and
 * surge (a trap stroke); its calm is the ordinary calm, so the next ordinary tell lands one calm
 * after the trap surge ends, and every later cycle is the ordinary period.
 * `age` is seconds since the origin; `cycle` is { tell, surge, calm }; `first` is optional
 * { tell, surge }. Returns { phase: 'warning'|'surge'|'calm', time, remaining, cycle, trap }.
 */
export function restartedCyclePhase(age, cycle, first) {
  const tell = Math.max(0, cycle.tell);
  const surge = Math.max(0, cycle.surge);
  const calm = Math.max(0, cycle.calm);
  const firstTell = Number.isFinite(first?.tell) ? Math.max(0, first.tell) : tell;
  const firstSurge = Number.isFinite(first?.surge) ? Math.max(0, first.surge) : surge;
  const t0 = Number.isFinite(age) ? Math.max(0, age) : 0;
  const firstLen = firstTell + firstSurge + calm;
  if (t0 < firstLen) {
    if (t0 < firstTell) return { phase: 'warning', time: t0, remaining: firstTell - t0, cycle: 0, trap: true };
    if (t0 < firstTell + firstSurge) {
      return { phase: 'surge', time: t0 - firstTell, remaining: firstTell + firstSurge - t0, cycle: 0, trap: true };
    }
    return { phase: 'calm', time: t0 - firstTell - firstSurge, remaining: firstLen - t0, cycle: 0, trap: true };
  }
  const period = tell + surge + calm;
  if (!(period > 0)) return { phase: 'calm', time: 0, remaining: 0, cycle: 1, trap: false };
  const after = t0 - firstLen;
  const n = Math.floor(after / period);
  const t = after - n * period;
  if (t < tell) return { phase: 'warning', time: t, remaining: tell - t, cycle: n + 1, trap: false };
  if (t < tell + surge) return { phase: 'surge', time: t - tell, remaining: tell + surge - t, cycle: n + 1, trap: false };
  return { phase: 'calm', time: t - tell - surge, remaining: period - t, cycle: n + 1, trap: false };
}

// Read by both the fixed-step hazards and the physical fixtures that warn about them.
// `clock` (optional) restarts the cycle at `clock.originS` (same units as `elapsed`) with an
// optional short first tell/surge: { originS, tellS, surgeS }.
export function foundryMachinePhase(machine, elapsed, clock) {
  if (clock && Number.isFinite(clock.originS)) {
    const age = elapsed - clock.originS;
    if (!(age >= 0)) return null;
    const phase = restartedCyclePhase(age, {
      tell: machine.tell, surge: machine.active, calm: machine.period - machine.tell - machine.active,
    }, { tell: clock.tellS, surge: clock.surgeS });
    if (phase.phase === 'calm') return null;
    return { phase: phase.phase, time: phase.time, cycle: phase.cycle, trap: phase.trap };
  }
  const age = elapsed - machine.warmup;
  if (!(age >= 0)) return null;
  const cycle = Math.floor(age / machine.period);
  const time = age - cycle * machine.period;
  if (time < machine.tell) return { phase: 'warning', time, cycle };
  if (time < machine.tell + machine.active) return { phase: 'surge', time: time - machine.tell, cycle };
  return null;
}
