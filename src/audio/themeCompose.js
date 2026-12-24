// The sector beds as PCM, and the stranger's listen.
//
// Pure DSP: render per-sector beds, encode and decode WAV, and recover the pitch a listener
// would hum. Audio is presentation.
// Seed 15803. No Math.random, no wall clock.

import { THEME_MATRIX_SEED, SECTOR_BEDS, resolveSectorBed } from './themeMatrix.js';
import { renderComposedSectorBedPcm } from './sectorScoreBeds.js';

export const THEME_SAMPLE_RATE = 32000;
export const THEME_BED_SECONDS = 2;

const SEMITONES = Object.freeze({
  C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5,
  'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11,
});
export function noteToHz(note, octave = 4) {
  const s = SEMITONES[note];
  if (s == null) return 440;
  return 440 * Math.pow(2, (s - 9) / 12 + (octave - 4));
}

export function sampleOsc(phase, wave) {
  const p = phase - Math.floor(phase);
  if (wave === 'triangle') return 1 - 4 * Math.abs(p - 0.5);
  if (wave === 'sawtooth') return 2 * p - 1;
  if (wave === 'square') return p < 0.5 ? 1 : -1;
  return Math.sin(2 * Math.PI * p);
}

function hash32(str) {
  let h = 0x811c9dc5 ^ THEME_MATRIX_SEED;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h >>> 0;
}

function noiseAt(i, seed) {
  let x = Math.imul(i + 1, 0x6d2b79f5) ^ seed;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  return (x / 4294967296) * 2 - 1;
}

export function renderSectorBedPcm(bed, options = {}) {
  const row = bed && bed.hzA ? bed : resolveSectorBed(bed);
  if (row.composition) return renderComposedSectorBedPcm(row, { ...options, sampleRate: options.sampleRate || THEME_SAMPLE_RATE });
  const sr = options.sampleRate || THEME_SAMPLE_RATE;
  const seconds = options.seconds == null ? THEME_BED_SECONDS : options.seconds;
  const n = Math.max(1, Math.round(seconds * sr));
  const pcm = new Float64Array(n);
  const seed = hash32(row.id || row.label || 'bed');
  const ampA = 0.42;
  const ampB = 0.22;
  const noiseAmp = Math.max(0, Number(row.noise) || 0) * 0.55;
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const a = sampleOsc(t * row.hzA, row.waveA || 'sine');
    const b = sampleOsc(t * row.hzB, row.waveB || 'sine');
    const white = noiseAt(i, seed);
    lp = lp * 0.72 + white * 0.28;
    let s = ampA * a + ampB * b + noiseAmp * lp;
    const fade = Math.min(1, t / 0.03, (seconds - t) / 0.03);
    pcm[i] = s * fade;
  }
  return pcm;
}

export function encodeWavPcm16(pcm, sampleRate = THEME_SAMPLE_RATE) {
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) peak = Math.max(peak, Math.abs(pcm[i]));
  const norm = peak > 1e-9 ? 0.97 / peak : 0;
  const n = pcm.length;
  const data = n * 2;
  const buf = Buffer.alloc(44 + data);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + data, 4); buf.write('WAVE', 8);
  buf.write('fmt ', 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sampleRate, 24); buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(data, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, pcm[i] * norm));
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}

export function decodePcmWav(buf) {
  if (!buf || buf.length < 44) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') return null;
  const channels = buf.readUInt16LE(22);
  const sampleRate = buf.readUInt32LE(24);
  const bits = buf.readUInt16LE(34);
  if (channels !== 1 || bits !== 16) return null;
  const dataBytes = buf.readUInt32LE(40);
  const n = Math.floor(dataBytes / 2);
  const pcm = new Float64Array(n);
  for (let i = 0; i < n; i++) pcm[i] = buf.readInt16LE(44 + i * 2) / 32768;
  return { pcm, sampleRate, seconds: n / sampleRate };
}

export function detectPitchHz(pcm, sampleRate, start = 0, end = pcm.length, options = {}) {
  const i0 = Math.max(0, start | 0);
  const i1 = Math.min(pcm.length, end | 0);
  const n = i1 - i0;
  if (n < 32) return 0;
  const minHz = options.minHz || 180;
  const maxHz = options.maxHz || 1000;
  const minLag = Math.max(2, Math.floor(sampleRate / maxHz));
  const maxLag = Math.min(n - 2, Math.floor(sampleRate / minHz));
  let bestLag = 0;
  let bestCorr = 0;
  const corrs = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let acc = 0;
    let e1 = 0;
    let e2 = 0;
    const count = n - lag;
    for (let i = 0; i < count; i++) {
      const a = pcm[i0 + i];
      const b = pcm[i0 + i + lag];
      acc += a * b;
      e1 += a * a;
      e2 += b * b;
    }
    const corr = acc / Math.sqrt(e1 * e2 + 1e-12);
    corrs.push(corr);
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  if (bestCorr < 0.55 || !bestLag) return 0;
  // Shortest local peak near the global max — fundamental, not a shoulder or subharmonic.
  const floor = bestCorr * 0.9;
  let chosen = bestLag;
  for (let lag = minLag + 1; lag < maxLag; lag++) {
    const c = corrs[lag - minLag];
    if (c < floor) continue;
    if (c >= corrs[lag - 1 - minLag] && c >= corrs[lag + 1 - minLag]) {
      chosen = lag;
      break;
    }
  }
  const idx = chosen - minLag;
  const c0 = corrs[idx - 1] || 0;
  const c1 = corrs[idx];
  const c2 = corrs[idx + 1] || 0;
  const denom = c0 - 2 * c1 + c2;
  const delta = Math.abs(denom) > 1e-9 ? 0.5 * (c0 - c2) / denom : 0;
  const lag = chosen + Math.max(-0.45, Math.min(0.45, delta));
  return sampleRate / lag;
}

function goertzelMag(pcm, sampleRate, freq) {
  if (!(freq > 0)) return 0;
  const w = 2 * Math.PI * freq / sampleRate;
  const coeff = 2 * Math.cos(w);
  let s0 = 0;
  let s1 = 0;
  let s2 = 0;
  const i0 = Math.floor(pcm.length * 0.1);
  const i1 = Math.floor(pcm.length * 0.9);
  for (let i = i0; i < i1; i++) {
    s0 = pcm[i] + coeff * s1 - s2;
    s2 = s1;
    s1 = s0;
  }
  const real = s1 - s2 * Math.cos(w);
  const imag = s2 * Math.sin(w);
  return Math.hypot(real, imag) / Math.max(1, i1 - i0);
}

export function measureBedFromPcm(pcm, sampleRate = THEME_SAMPLE_RATE) {
  const f0 = detectPitchHz(
    pcm,
    sampleRate,
    Math.floor(pcm.length * 0.15),
    Math.floor(pcm.length * 0.85),
    { minHz: 35, maxHz: 250 },
  );
  const mag1 = goertzelMag(pcm, sampleRate, f0);
  const mag2 = goertzelMag(pcm, sampleRate, f0 * 2);
  const mag3 = goertzelMag(pcm, sampleRate, f0 * 3);
  const even = mag1 > 1e-9 ? mag2 / mag1 : 0;
  const odd = mag1 > 1e-9 ? mag3 / mag1 : 0;
  let waveGuess = 'sine';
  if (even > 1.0) waveGuess = 'sawtooth';
  else if (odd > 0.25 && even < 0.5) waveGuess = 'square';
  else if (odd > 0.05 && even < 0.25) waveGuess = 'triangle';
  let hf = 0;
  let all = 0;
  const i0 = Math.floor(pcm.length * 0.15);
  const i1 = Math.floor(pcm.length * 0.85);
  let prev = 0;
  for (let i = i0; i < i1; i++) {
    const x = pcm[i];
    all += x * x;
    const d = x - prev;
    hf += d * d;
    prev = x;
  }
  const count = Math.max(1, i1 - i0);
  const noise = Math.sqrt(hf / count) / (Math.sqrt(all / count) + 1e-9);
  const brightness = goertzelMag(pcm, sampleRate, Math.max(400, f0 * 8));
  return {
    f0,
    even,
    odd,
    waveGuess,
    noise,
    brightness,
  };
}

/** Blind name: energy at each authored bed's hz/wave, never the clip's label. */
export function identifySectorBedFromPcm(pcm, sampleRate = THEME_SAMPLE_RATE) {
  let best = null;
  let bestScore = -Infinity;
  for (const [sectorId, bed] of Object.entries(SECTOR_BEDS)) {
    const magA = goertzelMag(pcm, sampleRate, bed.hzA);
    const magB = goertzelMag(pcm, sampleRate, bed.hzB);
    const hf = goertzelMag(pcm, sampleRate, Math.max(600, bed.hzA * 8));
    const sawBonus = bed.waveA === 'sawtooth' || bed.waveA === 'square' ? hf * 4 : -hf * 2;
    const score = magA * 2 + magB + sawBonus;
    if (score > bestScore) {
      bestScore = score;
      best = sectorId;
    }
  }
  return best;
}

export function describeBedFromPcm(pcm, sampleRate = THEME_SAMPLE_RATE) {
  const m = measureBedFromPcm(pcm, sampleRate);
  let character = 'other';
  if (m.waveGuess === 'sine' && m.noise < 0.12) character = 'warm-sine';
  else if (m.waveGuess === 'sawtooth') character = 'saw-growl';
  else if (m.waveGuess === 'square') character = 'square-buzz';
  else if (m.waveGuess === 'triangle') character = 'triangle';
  return { f0: m.f0, wave: m.waveGuess, noise: m.noise, character, measured: m };
}

export const THEME_ASSETS = Object.freeze([
  ...Object.keys(SECTOR_BEDS).map((sectorId) => Object.freeze({
    id: SECTOR_BEDS[sectorId].id,
    family: 'music',
    tier: 2,
    loop: true,
    kind: 'bed',
    sectorId,
    seconds: THEME_BED_SECONDS,
  })),
]);
