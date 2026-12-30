// The haul's own voices (FX-HAUL-SOUND): code recipes, no recording. src/audio/feelVerbCues.js says
// which one plays, how low and how loud. Nothing here has a pitchRange: the falling pitch is the count.

/** A struck plate. `pitch` scales it: 1 is the first wreck of a haul. */
const plate = (pitch) => ({
  type: 'oscillator', wave: 'triangle',
  baseFreq: 220 * pitch, freqSweep: [220 * pitch, 150 * pitch], sweepTimeS: 0.05,
  gainEnvelope: { attack: 0.001, decay: 0.16, sustain: 0, release: 0.06 },
  transientClick: { gain: 0.5 },
  distortionAmount: 0.25, distortionCurve: 'tanh',
});

/** One plate per delay, each lower than the last: a stack coming down. */
const plates = (delays, gain) => delays.map((delayS, i) => ({
  ...plate(1.1 - 0.5 * (i / (delays.length - 1))), delayS, gain,
}));

/** The floor under it, 58 Hz sinking to 34. */
const sub = (seconds, gain) => ({
  type: 'oscillator', wave: 'sine', baseFreq: 58, freqSweep: [58, 34], sweepTimeS: seconds,
  gainEnvelope: { attack: 0.01, decay: seconds * 0.7, sustain: 0.35, release: seconds * 0.3 - 0.01 }, gain,
});

/** One scrap landing: [when, how bright, how loud]. */
const scrap = ([delayS, filterFreq, gain]) => ({
  type: 'noise_burst', filterType: 'highpass', filterFreq, filterQ: 0.7,
  gainEnvelope: { attack: 0.001, decay: 0.014, sustain: 0.2, release: 0.03 }, delayS, gain,
});

/** One partial of struck steel. */
const ring = (baseFreq, seconds, gain) => ({
  type: 'oscillator', wave: 'sine', baseFreq,
  gainEnvelope: { attack: 0.001, decay: seconds, sustain: 0, release: 0.05 }, gain,
});

// Each size of burst stands about 3 dB over the one below it.
const burst = (id, gainMult, layers, parts) => ({
  id, twin: 'haul:burst', category: 'impact', bus: 'combat', type: 'layered', gainMult, layers, parts,
});

export const HAUL_AUDIO_RECIPES = [
  // A wreck lands on the ball: the plate's thump, and over it the ring of struck steel. The thump alone sat
  // under the guns and the engine, and in a fight the first five wrecks landed unheard. The ring's uneven
  // partials sit where nothing else in a fight does.
  {
    id: 'sfx_haul_clank', twin: 'haul:grew', category: 'impact', bus: 'combat', ...plate(1), gainMult: 1.5,
    parts: [ring(1180, 0.17, 0.4), ring(1910, 0.13, 0.31), ring(2990, 0.1, 0.27), ring(4310, 0.06, 0.2), scrap([0, 3200, 0.35])],
  },
  // Written at the 0.38 s that six ships ask for: the rate makes it 0.2 s for one and 0.6 s for twelve.
  // A band this narrow lets little noise through, so its own gain brings it up beside the Rope's twang.
  {
    id: 'sfx_haul_whoosh', twin: 'haul:launched', category: 'impact', bus: 'combat',
    type: 'noise_filtered',
    gainEnvelope: { attack: 0.09, decay: 0.22, sustain: 0.35, release: 0.2 },
    filterType: 'bandpass', filterFreq: 900, filterQ: 0.9,
    filterSweep: [900, 180], sweepTimeS: 0.38,
    gainMult: 5.5,
  },
  {
    id: 'sfx_haul_anvil', twin: 'haul:burst', category: 'impact', bus: 'combat',
    type: 'oscillator', wave: 'sine',
    baseFreq: 160, freqSweep: [160, 55], sweepTimeS: 0.18,
    gainEnvelope: { attack: 0.001, decay: 0.18, sustain: 0, release: 0.08 },
    transientClick: { gain: 0.6 },
  },
  // Scrap settling. It ends the biggest burst, and it is all that a throw which broke nothing gets.
  {
    id: 'sfx_haul_patter', twin: 'haul:burst', category: 'impact', bus: 'combat',
    ...scrap([0, 2000, 1]), gainMult: 0.4,
    parts: [
      [0.045, 3100, 0.8], [0.08, 2300, 0.95], [0.135, 4200, 0.7], [0.165, 2000, 0.85], [0.22, 2700, 0.75],
      [0.29, 3600, 0.6], [0.325, 2100, 0.65], [0.4, 3000, 0.5], [0.47, 2400, 0.4], [0.55, 3800, 0.3],
    ].map(scrap),
  },
  burst('sfx_haul_burst_small', 1, ['sfx_haul_anvil'], plates([0.025, 0.105, 0.215], 0.5)),
  burst('sfx_haul_burst_mid', 1.12, ['sfx_haul_anvil'], [
    ...plates([0.02, 0.055, 0.095, 0.14, 0.185, 0.24], 0.5), sub(0.35, 1),
  ]),
  burst('sfx_haul_burst_big', 1.4, ['sfx_haul_anvil', 'sfx_haul_patter'], [
    ...plates([0.015, 0.035, 0.06, 0.08, 0.11, 0.135, 0.16, 0.19, 0.215, 0.25], 0.5), sub(0.6, 1),
  ]),
];
