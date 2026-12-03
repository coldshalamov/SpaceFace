export const FOUNDRY_PRESS_TIMING = Object.freeze({ warmup: 12, tell: 1.5, active: 1, period: 7 });

// Read by both the fixed-step hazards and the physical fixtures that warn about them.
export function foundryMachinePhase(machine, elapsed) {
  const age = elapsed - machine.warmup;
  if (!(age >= 0)) return null;
  const cycle = Math.floor(age / machine.period);
  const time = age - cycle * machine.period;
  if (time < machine.tell) return { phase: 'warning', time, cycle };
  if (time < machine.tell + machine.active) return { phase: 'surge', time: time - machine.tell, cycle };
  return null;
}
