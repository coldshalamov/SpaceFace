export const HAZARD_AUDIO_RECIPES = [
  // --- HAZARD-TOW-1: the Arc Coil's low electrical hum while it is on the pilot's line ---
  // A sustained loop, not a one-shot. 55 Hz saw into a tight lowpass reads as a charged
  // capacitor; the 7 Hz vibrato is the "live" flutter under it.
  {
    id: 'sfx_hazard_coil_hum',
    category: 'engine', bus: 'engine',
    type: 'continuous_oscillator',
    wave: 'sawtooth',
    baseFreq: 55,
    gainEnvelope: { attack: 0.18, sustain: 1.0, release: 0.35 },
    filterType: 'lowpass', filterFreq: 240, filterQ: 1.4,
    lfoRate: 7, lfoDepth: 0.04,
  },

  // A shot opens the Crucible's casing. Copper tears, the shell rings and a jet escapes.
  // One positioned voice. Leave the low end and the next beat to the actual rupture.
  {
    id: 'sfx_crucible_crack', category: 'weapon', bus: 'combat', type: 'noise_burst',
    noiseColor: 'white', filterType: 'bandpass', filterFreq: 3150, filterQ: 1.5,
    gainEnvelope: { attack: 0.001, decay: 0.023, sustain: 0.05, release: 0.045 },
    parts: [
      { type: 'oscillator', wave: 'triangle', baseFreq: 825, freqSweep: [825, 680], sweepTimeS: 0.055,
        gainEnvelope: { attack: 0.002, decay: 0.065, sustain: 0.12, release: 0.15 }, gain: 0.62 },
      { type: 'oscillator', wave: 'sine', baseFreq: 2070, freqSweep: [2070, 1940], sweepTimeS: 0.032,
        gainEnvelope: { attack: 0.001, decay: 0.037, sustain: 0.08, release: 0.11 }, gain: 0.3 },
      { type: 'noise_filtered', noiseColor: 'white', filterType: 'bandpass', filterFreq: 3350, filterQ: 1.7,
        filterSweep: [3350, 1280], sweepTimeS: 0.2, delayS: 0.028,
        gainEnvelope: { attack: 0.016, decay: 0.125, sustain: 0.25, release: 0.155 }, gain: 0.95 },
    ],
  },
];
