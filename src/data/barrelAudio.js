// Rotary barrels winding up under a held trigger, and coasting down after it. Pure data.
export const BARREL_AUDIO_RECIPES = [
  {
    id: 'sfx_emergent_barrels_up', category: 'weapon', bus: 'combat', type: 'oscillator', wave: 'sawtooth',
    baseFreq: 70, freqSweep: [70, 330], sweepTimeS: 0.95, gainMult: 0.4,
    filterType: 'lowpass', filterFreq: 1100, filterQ: 1.6, lfoRate: 26, lfoDepth: 0.12,
    gainEnvelope: { attack: 0.12, decay: 0.75, sustain: 0.35, release: 0.35 },
  },
  {
    id: 'sfx_emergent_barrels_down', category: 'weapon', bus: 'combat', type: 'oscillator', wave: 'sawtooth',
    baseFreq: 300, freqSweep: [300, 55], sweepTimeS: 0.9, gainMult: 0.32,
    filterType: 'lowpass', filterFreq: 900, filterQ: 1.4, lfoRate: 18, lfoDepth: 0.14,
    gainEnvelope: { attack: 0.01, decay: 0.6, sustain: 0.2, release: 0.4 },
  },
];
