/**
 * Player thruster recipe — a swept-ribbon exhaust plus a stylistic history thread.
 *
 *  1. `jet`    Physical envelope of the exhaust: length, exit radius, shock train.
 *              These are engine properties, so the plume never scales with hull speed. The ribbon
 *              block below says what the gas inside this envelope looks like.
 *  2. `throat` Annular discharge channel and recessed cathode at each engine mouth.
 *  3. `thread` Path-thread release timing. The legacy hidden "snake" strip mesh was deleted; the
 *              live jet is the swept ribbon plume and the recorded wake is the contrail.
 *
 * Scale reference: lab ship ~8 WU long, nozzle bell radius ~1.35 WU.
 */

import { deepFreeze as freezeDeep } from '../../../core/deepFreeze.js';

// The columns of a hard burn from a fitted engine. The pressure at each
// bell throws the outside folds out to the sides before the flow reconnects.
// Width in world units, total twist in radians, and compression cells per jet.
// Ion drives split cleanly, torch banks shed hot scales and the field coils
// wind an interference pattern around the neutral column.
export const BOOST_EXHAUST = freezeDeep({
  engine_ion_small:    { edge: '#8244ff', spread: 4.55, twist: 0.32, cells: 2.1 },
  engine_ion_twin:     { edge: '#2562ff', spread: 3.20, twist: 0.53, cells: 2.7 },
  engine_vector:       { edge: '#0affc2', spread: 3.05, twist: 0.14, cells: 3.3 },
  engine_industrial:   { edge: '#ff5708', spread: 3.65, twist: 0.82, cells: 1.5 },
  engine_plasma_ring:  { edge: '#ff267d', spread: 4.75, twist: 4.85, cells: 2.2 },
  engine_resonator:    { edge: '#16ffbc', spread: 4.15, twist: 6.28, cells: 3.0 },
  engine_field_sprint: { edge: '#0dff84', spread: 4.00, twist: 3.80, cells: 3.7 },
});

// A stock Ion leaves the ship's original exhaust intact. A replacement
// motor colours the discharge with its actual nacelle glow (modules.js).
// Only the cooler outer gas has its own ink. Keep the hull's bell spacing
// and width limit even when fitting the fastest drive to a small twin.
export const FITTED_BURN = freezeDeep({
  mod_engine_fusion_m:         { edge: '#ff4108', width: 1.00, twist: 1.12, cells: 1.7 },
  mod_engine_sprint_m:         { edge: '#ff174f', width: 0.68, twist: 0.15, cells: 4.0 },
  mod_engine_endurance_m:      { edge: '#02bc97', width: 0.84, twist: 2.40, cells: 1.2 },
  mod_engine_warp_l:           { edge: '#7836ff', width: 0.96, twist: 5.85, cells: 2.5 },
  unique_pale_coil_warp_drive: { edge: '#5faaff', width: 0.87, twist: 6.28, cells: 3.6 },
});

export function smoothstep(edge0, edge1, x) {
  if (!(edge1 > edge0)) return x >= edge1 ? 1 : 0;
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export const PLAYER_PLASMA_STREAM_RECIPE = freezeDeep({
  id: 'player_liquid_plasma_v30.0',
  kind: 'swept_ribbon_plasma',
  displayName: 'Player continuous liquid plasma thruster',
  notes: 'A recessed cathode and an annular discharge channel feed each folded jet. '
    + 'The jet and its cooling filaments follow the same bounded path for each engine.',

  // ---- Physical envelope of the plume -------------------------------------------------------
  jet: {
    lengthWU: 17,
    exitRadiusWU: 1.32,
    // Length at zero throttle as a fraction of lengthWU (a lit engine is never zero-length).
    driveLengthFloor: 0.45,
    // Standing shock train. Kept compact near the throat: a train that survives far downstream
    // reads as a rung ladder rather than the couple of diamonds a real nozzle shows.
    // `pinch` sets how strong the diamonds are.
    shock: {
      pitchWU: 1.5,
      boostGain: 0.4,
      pinch: 0.14,
      decayWU: 5.0,
    },
    // One-shot ignition transient so boost reads as an event, not a width ramp.
    ignition: { decayPerS: 3.6, lengthOvershoot: 0.24 },
    // Rotational memory of the live jet (owner ruling 2026-09-30). `exhaustRefSpeedWU` is the
    // convection speed of the visible structure: tipAgeS = jetLength / that, so a stubbier
    // throttle jet is stiffer and boost's longer jet lags more. `maxMemoryS` caps the reach;
    // `maxBendRad` soft-caps the root-to-tip bend via tanh — a hard pivot corkscrews the jet,
    // it does not knot it around the bell. The jet ROOT is always exactly on the bell; only the
    // downstream shape carries history. Recorded flight history is the contrail's and is untouched.
    lag: {
      exhaustRefSpeedWU: 20,
      maxMemoryS: 0.85,
      minTipAgeS: 0.12,
      maxBendRad: 1.4,
    },
  },

  // ---- Colour ramp -----------------------------------------------------------------------------
  // The jet's three tones, searing white at the throat through electric cyan to a deep blue fringe.
  // `resolveJetHandoff` reads them to colour the point where the jet becomes the recorded contrail.
  // Red is kept very low in the mid and edge tones on purpose: these are additive HDR values, the
  // tone mapper compresses green and blue past 1.0, and the surviving red decides how saturated the
  // plume looks.
  volume: {
    coreColor: [1.0, 0.99, 0.97],
    midColor: [0.14, 0.62, 1.0],
    edgeColor: [0.02, 0.10, 0.72],
  },

  // ---- Swept ribbon sheets (the live jet) ------------------------------------------------------
  // Consumed by plasmaStream._ribbonBase -> resolvePlumeShape. A collimated hot cord: the jet
  // spears out of the bell and only shreds downstream — the earlier wide fan read as gauze
  // hanging next to the hull rather than exhaust leaving a nozzle.
  // `clump` pulls the sheet fan toward three coarse lobes: bright folds bunched into petals with
  // dark interior between them (the standard's engine-jet row demands exactly that read), instead
  // of an even pinwheel that silhouettes as one solid cone.
  ribbon: {
    jetLength: 17,
    throatRadius: 1.32,
    embedWU: 0.15,
    // The luminous cord occupies the inner part of the bell. The collar and
    // the throat lamp keep the physical radius, even on a twin drive.
    filamentScale: 0.54,
    spread: 1.7,
    radiance: 1.55,
    opacity: 0.115,
    clump: 0.55,
  },

  // ---- Path-thread release --------------------------------------------------------------------
  // The retained live-head sampler drains after thrust stops (it also gates the cold-drive sleep
  // path). The strip mesh this timing once fed was force-hidden dead weight and is deleted.
  thread: {
    eraseS: 1.5,
  },

  path: {
    // 288 * 0.5 = 144 WU of retained thread — a little over twice the previous 48 WU.
    capacity: 288,
    sampleSpacingWU: 0.5,
    sampleHz: 90,
    discontinuityFloorWU: 160,
    discontinuityMaxWU: 640,
  },

  drive: {
    // Boost stretches the jet. Its extra heat comes from ribbon/driveEnvelope.js, and it never
    // widens: a uniform width multiply is what made boost read as a triangle inflating in place.
    boostLengthMul: 1.55,
  },

  // Heated hardware stays the same diameter across a burn. Its light follows
  // the chamber temperature, including the short ember after release.
  throat: {
    radiusWU: 1.24,
    opacity: 0.86,
    radiance: 2.7,
    color: [0.025, 0.62, 1.0],
  },
});

/**
 * Bow retro jets — the exhaust that fires FORWARD when braking or backing up.
 *
 * These used to be drawn by the attitude-control impulse system, which can only produce short
 * discrete pops. It fired one roughly every 0.11 s, so holding the brake — a sustained action —
 * rendered as about nine separate puffs a second in a line. That mismatch between a continuous
 * input and a burst-only renderer is what read as a dotted line, and no amount of tuning inside
 * the burst system could have fixed it.
 *
 * Retro is the same swept-ribbon + forge family as the main drive, only small: stubby and hard,
 * because a braking thruster is a short high-pressure jet rather than a long cruising plume.
 * Genuinely impulsive attitude pops (strafe, yaw) stay on the burst system, where that model is
 * correct. An isotropic density volume cannot make the crease the drive sheets do, so it is not
 * this recipe.
 */
export const PLAYER_RETRO_VOLUME_RECIPE = freezeDeep({
  id: 'player_retro_jet_v7',
  // Open, directional high-pressure exhaust. Avoid a short, wide envelope that integrates to a bulb.
  // v7: a slimmer dart with a live tail — the column holds collimated out of the lip, then frays
  // into curling streamer sheets that dissolve downstream (the sheet rules, M2/E2). Long enough to
  // read at chase height (~140 WU), still well under the main drive's 17 WU jet.
  lengthWU: 8.6,
  exitRadiusWU: 1.0,
  tailFlare: 1.16,
  spread: 0.58,
  radiance: 1.8,
  opacity: 0.155,
  ribbons: 8,
  stations: 40,
  across: 5,

  // Same temperature ramp as the main drive sheets so a stranger reads one engine family.
  coreColor: [1.0, 0.99, 0.97],
  midColor: [0.09, 0.55, 1.0],
  edgeColor: [0.015, 0.08, 0.86],
});
