// The two tunes of the ordinary rope. The live line and the bare physics owner both read them here.

// The pilot's own line. Stiff and underdamped: it snaps taut, the load hauls the ship back, they buck
// once and move off together. A fixed K leaves the rhythm to the masses: a crate jerks, a boulder
// heaves. The catch stays short: a longer one lets the line stretch while it is weak, then throws the
// load back off it.
export const PILOT_ROPE_SPRING = Object.freeze({
  K: 1500, zeta: 0.35, captureS: 0.02, maxStretchRatio: 1.44, reelSafeStretchRatio: 1.32,
});

// Every other line: work crews, tugs, hunters. Soft and damped, so a lift can be set down exactly.
export const WORK_ROPE_SPRING = Object.freeze({
  K: 140, zeta: 0.95, captureS: 0.35, maxStretchRatio: 1.44, reelSafeStretchRatio: 1.32,
});

// WU/s^2 of pull on the pilot's hull that shows as a full strain: a boulder's snatch or a hard, tight
// swing. A steady tow is about half.
const FULL_PULL_ACCEL = 450;

/** A stiff line barely stretches, so it glows and creaks by how hard it hauls the pilot's own hull. */
export function pilotPull(pilot, telemetry) {
  const mass = pilot?.physicsBody?.mass || pilot?.mass;
  return mass > 0 && telemetry?.tension > 0 ? telemetry.tension / (mass * FULL_PULL_ACCEL) : 0;
}
