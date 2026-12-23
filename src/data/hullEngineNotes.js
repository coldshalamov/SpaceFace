// What each ship's engine sounds like. A drive family sets the voice; a hull changes it until a pilot
// could name the ship with the screen off. src/audio/voiceGraphs.js builds exactly these fields:
//
//   osc1, osc2   the two oscillators ('sawtooth' | 'square' | 'triangle' | 'sine')
//   harmonic     osc2's pitch over osc1's        detune   osc2's drift from that, in cents
//   register     the whole engine's pitch over its tier (idle 55, cruise 65, thrust 78, boost 110 Hz)
//   bright       where the tone closes, in multiples of the pitch: low is a hum, high a snarl
//   subMult      a sine an octave down           noiseMult, noiseHz   exhaust and air at thrust
//   beat         turns of the clockwork per second at thrust; it speeds up with the engine
//   chug         how far the engine drops between beats (0 steady, 1 to nothing)
//   uneven       how much weaker every second beat lands
//   gait         where in the pair the second beat falls (0.5 a clock, 0.25 clack-clack and a gap)
//   tick, tickHz a struck bit of metal on each beat, tick then tock
//   sway         slow drift in pitch, in cents   level    trims every hull to one loudness
import { DRIVE_FAMILIES } from '../core/flight/propulsionCatalog.js';

const voice = (family, fields) => Object.freeze({
  family, osc1: 'sawtooth', osc2: 'sine', harmonic: 1, detune: 6, register: 1, bright: 6,
  subMult: 0.5, noiseMult: 0.3, noiseHz: 900, beat: 9, chug: 0.2, uneven: 0, gait: 0.5, tick: 0, tickHz: 1600, sway: 0, level: 1,
  ...fields,
});

const { REACTION, GRAVIMETRIC, PULSE_PLATE, TORCH, SAIL } = DRIVE_FAMILIES;

export const ENGINE_FAMILY_AUDIO = Object.freeze({
  [REACTION]: voice(REACTION, {}),
  [GRAVIMETRIC]: voice(GRAVIMETRIC, {
    osc1: 'triangle', harmonic: 2, detune: -7, register: 1.2, bright: 5, noiseMult: 0.05, subMult: 0.35, chug: 0, sway: 9,
  }),
  [PULSE_PLATE]: voice(PULSE_PLATE, {
    osc1: 'square', osc2: 'triangle', harmonic: 0.5, detune: 3, register: 0.7, bright: 4, noiseMult: 0.2, subMult: 1,
    beat: 2, chug: 0.85,
  }),
  [TORCH]: voice(TORCH, {
    osc2: 'sawtooth', harmonic: 0.5, detune: 11, register: 0.8, bright: 5, noiseMult: 1, noiseHz: 520, subMult: 0.8, chug: 0.05,
  }),
  [SAIL]: voice(SAIL, {
    osc1: 'triangle', harmonic: 1.5, detune: 0, register: 2, bright: 4, noiseMult: 0.12, noiseHz: 3800, subMult: 0, chug: 0, sway: 14,
  }),
});

/** Keyed by ship id. Only what differs from the drive family. */
export const HULL_ENGINE_NOTES = Object.freeze({
  // Hitch: a rattling drum with a loose bearing under it.
  ship_kestrel: { detune: 10, beat: 11, chug: 0.45, noiseMult: 0.35, tick: 0.22, tickHz: 2100, uneven: 0.35, level: 1.34 },
  // Pelican: low and chugging, two drives a hair out of step.
  ship_pelican: { osc2: 'square', detune: 32, register: 0.72, bright: 7, subMult: 1, beat: 5, chug: 0.8, noiseMult: 0.2, level: 1.88 },
  // Shiv: a thin hot whine.
  ship_wasp: { osc2: 'sawtooth', harmonic: 2, detune: 22, register: 4.4, bright: 7, subMult: 0, noiseMult: 4, noiseHz: 3000, beat: 41, chug: 0.6, level: 0.2 },
  // Mule: a diesel bark, low and lame in one leg.
  ship_mule: { osc1: 'square', osc2: 'sawtooth', harmonic: 0.5, register: 0.8, bright: 15, beat: 9, chug: 0.92, uneven: 0.8, gait: 0.38, noiseMult: 0.35, noiseHz: 700, level: 1.88 },
  // Drifter: two drives in different keys, and a cough.
  ship_drifter: { osc2: 'triangle', harmonic: 1.4, detune: 19, register: 1.25, bright: 9, beat: 1.5, chug: 0.9, uneven: 1, gait: 0.84, noiseMult: 0.15, level: 1.43 },
  // Hornet: the grip of a gravity drive, tight and high.
  ship_hornet: { osc2: 'triangle', harmonic: 3, register: 1.9, bright: 7, subMult: 0.2, noiseMult: 1.1, noiseHz: 1900, beat: 26, chug: 0.65, level: 0.59 },
  // Ironback: one plate going off behind you, again and again.
  ship_ironback: { register: 0.62, bright: 16, beat: 1.8, chug: 0.97, subMult: 1.1, uneven: 0.35, noiseMult: 0.5, noiseHz: 300, tick: 1.4, tickHz: 420, level: 2.43 },
  // Hawser: a torch with a winch pawl running over it.
  ship_hawser: { register: 0.72, noiseMult: 0.9, beat: 6.5, chug: 0.12, tick: 0.6, tickHz: 950, level: 0.95 },
  // Bastion: a drone you could lean on.
  ship_bastion: { osc1: 'sawtooth', osc2: 'sawtooth', harmonic: 0.5, detune: 0, register: 0.8, bright: 9, subMult: 0.8, sway: 0, noiseMult: 1.4, noiseHz: 210, beat: 17, chug: 0.15, tick: 0.5, tickHz: 260, level: 0.69 },
  // Atlas: a freight train, wheels over a rail joint.
  ship_atlas: { osc2: 'sawtooth', harmonic: 0.5, register: 0.6, bright: 14, subMult: 1, noiseMult: 0.3, noiseHz: 260, beat: 3.4, chug: 0.3, uneven: 0.2, gait: 0.2, tick: 1.9, tickHz: 330, level: 1.18 },
  // Ranger: a glider. Wind over a wing that comes and goes; the note is almost not there.
  ship_ranger: { osc1: 'sine', osc2: 'sine', register: 0.8, bright: 3, noiseMult: 9, noiseHz: 1500, beat: 0.8, chug: 0.35, sway: 0, level: 0.07 },
  // Bailiff: two notes a fourth apart, held like a verdict.
  ship_warden: { osc1: 'square', osc2: 'sawtooth', harmonic: 4 / 3, detune: 0, register: 2, bright: 9, subMult: 0, noiseMult: 1, sway: 0, beat: 31, chug: 0.2, level: 0.41 },
  // Colossus: a torch under a bank of capacitors that never stops charging.
  ship_colossus: { harmonic: 16, detune: 15, register: 0.55, bright: 18, subMult: 1.2, noiseMult: 1, noiseHz: 380, beat: 0.8, chug: 0.3, level: 0.95 },
  // Leviathan: a pipe organ two octaves deep, with the bellows turning over under it.
  ship_leviathan: { osc1: 'triangle', osc2: 'triangle', harmonic: 4, detune: 0, register: 0.95, bright: 12, subMult: 1.2, noiseMult: 1.8, noiseHz: 480, beat: 0.55, chug: 0.45, uneven: 0.4, level: 0.59 },
  // Saucer: a rotor of torn air and metal going round and round. No drive at all.
  ship_saucer: { osc1: 'triangle', osc2: 'sawtooth', harmonic: 2.76, detune: 0, register: 1.5, bright: 9, subMult: 0.5, noiseMult: 2, noiseHz: 1300, sway: 9, beat: 5.5, chug: 0.6, uneven: 0.3, level: 0.45 },
});

const _voices = new Map();
for (const defId of Object.keys(HULL_ENGINE_NOTES)) {
  for (const family of Object.values(ENGINE_FAMILY_AUDIO)) {
    _voices.set(`${defId}|${family.family}`, Object.freeze({ ...family, ...HULL_ENGINE_NOTES[defId], defId }));
  }
}

/** One frozen voice per hull and drive family, so a refitted drive changes the note and nothing is built in flight. */
export function hullEngineVoice(defId, family) {
  return _voices.get(`${defId}|${family}`) || ENGINE_FAMILY_AUDIO[family];
}
