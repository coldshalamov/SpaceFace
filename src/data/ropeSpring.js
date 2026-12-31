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

/** WU/s^2 the line's tension puts on a hull. A stiff line barely stretches, so this is how it shows its work. */
export function hullPull(hull, tension) {
  const mass = hull?.physicsBody?.mass || hull?.mass;
  return mass > 0 && tension > 0 ? tension / mass : 0;
}

// The pull at which the line glows and creaks its hardest: a boulder's snatch or a hard, tight swing.
// A steady tow is about half.
const FULL_VOICE_PULL = 450;

export function pilotPull(pilot, telemetry) {
  return hullPull(pilot, telemetry?.tension) / FULL_VOICE_PULL;
}

// The line's colour takes over where that glow is long full, and tells a boulder from a wreck: blue up
// to the first pull, red at the second. A Hitch swinging on 95 of line pulls 360 with 10 t on it,
// 660 with 35 t, 850 with 150 t and about 1,040 round a big rock, which rocks on the line as it goes.
// A hull that swings slower is hauled less: a Mule tops out near 500 and its line stays blue.
export const ROPE_STRESS_PULL = Object.freeze({ from: 600, full: 1000 });
