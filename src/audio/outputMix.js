// Explicit output policies, applied on settings changes to the existing graph.

// The only bus levels in the game. A slider left at its default position writes exactly these.
// `alarm` carries the low-shield and low-hull warnings, and keeps them as far above a gunshot as they were.
// `world` is a horn, a bell or a neighbour's voice close by; it follows the Ambient slider. `voice` is spoken
// radio; it follows Voice and Comms and never the effects slider.
export const MIX_BUS_LEVELS = Object.freeze({
  master: 0.5, combat: 0.5, engine: 0.25, ambient: 0.125, ui: 0.2, comms: 0.32, voice: 0.32, world: 0.5, music: 0.4, alarm: 8.3,
});

// The most one synth voice may ask of the limiter at the default sliders (1 = full scale).
export const VOICE_CEILING = 1.4;

// Slider position (0..1) -> gain on top of the bus level. `normal` is the slider's default and reads
// as 1: below it the response is squared (0 is silent), above it climbs to 1 + lift at the top.
export function fader(value, normal, lift = 0.414) {
  const n = value == null ? NaN : Number(value);
  const v = Number.isNaN(n) ? normal : Math.min(1, Math.max(0, n));
  return v <= normal ? (v / normal) ** 2 : 1 + lift * (v - normal) / (1 - normal);
}

// A combat voice bows the ambience by how loud it reaches the ear: nothing under the floor, the full
// 6 dB from an ordinary gun close by (weapon base peak 0.3).
export function combatDuckGain(level) {
  const depth = Math.min(1, Math.max(0, (level - 0.02) / 0.18));
  return 10 ** (-0.3 * depth);
}

export function loudestCombat(voices) {
  let level = 0;
  for (const v of voices || []) if (v && v.busName === 'combat' && !v._stopped && v._audibility > level) level = v._audibility;
  return level;
}

export function applyOutputMix(rt, audio = {}) {
  if (!rt || !rt.masterGain || !rt.limiter) return;
  rt.masterGain.channelCount = audio.mono ? 1 : 2;
  rt.masterGain.channelCountMode = 'explicit';
  rt.masterGain.channelInterpretation = 'speakers';
  const night = audio.nightMode === true;
  const values = night
    ? { threshold: -28, knee: 18, ratio: 6, attack: 0.003, release: 0.3 }
    : { threshold: -6, knee: 6, ratio: 12, attack: 0.003, release: 0.25 };
  for (const [key, value] of Object.entries(values)) if (rt.limiter[key]) rt.limiter[key].value = value;
}

export function heatScoreLift(level) { return Math.min(0.45, Math.max(0, Number(level) || 0) * 0.09); }

export function stationIdentNotes(stationId) {
  if (!stationId) return [];
  let hash = 2166136261;
  for (const c of String(stationId)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619) >>> 0;
  const notes = ['A', 'B', 'C', 'D', 'E', 'F', 'G'];
  return [notes[hash % 7], notes[(hash >>> 4) % 7], 'A'];
}
