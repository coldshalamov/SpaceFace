// Faster close than release, with a brief seat against the shutter stop.
// Unequal gaps and a rare second blink keep nearby machines out of lockstep.
function closeAt(age) {
  if (age < 0 || age >= .23) return 0;
  const x = Math.min(1, age / .065, (.23 - age) / .135);
  return x * x * (3 - 2 * x);
}

export function shutterBlink(time, offset) {
  const t = (time + offset) % 19;
  return closeAt(t - 2.1) + closeAt(t - 6.7) + closeAt(t - 7.04)
    + closeAt(t - 12.8) + closeAt(t - 16.1);
}

// Cuts land on the requested pose. Ignore repeated timestamps for continuous
// motion, but let a still preview replace a pose at the same time explicitly.
export function jointEase(previous, now, reduced, rate, retargeted) {
  const dt = now - previous;
  return reduced || previous == null || dt < 0 || dt > .4 || (dt === 0 && retargeted)
    ? 1 : -Math.expm1(-rate * dt);
}
