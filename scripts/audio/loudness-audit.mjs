#!/usr/bin/env node
// AUDIO-AUDIT-1 — measure every used sound asset the way a loudness meter hears it.
//
// Reads the runtime sample manifest (the only assets the game fetches), decodes each WAV, and
// reports BS.1770 K-weighted loudness plus true peak. Files shorter than the 400 ms gating block
// (most one-shots) are measured whole: the integrated gate has nothing to gate, and the honest
// number for a 0.14 s click is its K-weighted level over its own length. Music-length files use
// the gated integrated measure.
//
// Usage:
//   node scripts/audio/loudness-audit.mjs            # table
//   node scripts/audio/loudness-audit.mjs --json     # machine-readable rows
//
// No runtime dependency, no game boot, no Web Audio.

import fs from 'node:fs';
import path from 'node:path';
import { SAMPLE_MANIFEST } from '../../src/audio/sampleLibrary.js';

const ROOT = process.cwd();

/** Target loudness per asset family. Mirrors the AUDIO-AUDIT-1 brief. */
export const FAMILY_TARGET_LUFS = Object.freeze({
  music: -18,
  combat: -15,
  ui: -20,
  voice: -16,
  world: -16,
});

/** Map an asset path to the family whose target it answers to. */
export function familyForFile(file) {
  const rel = String(file || '').replace(/\\/g, '/');
  const family = rel.split('/')[2] || '';
  if (family === 'music') return 'music';
  if (family === 'voice' || family === 'comms') return 'voice';
  if (family === 'ui') return 'ui';
  if (family === 'world' || family === 'station' || family === 'arrival') return 'world';
  // weapons, explosions, impacts, doctrine, massline, engine, mining, combat
  return 'combat';
}

export function decodeWav(file) {
  const buf = fs.readFileSync(file);
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
    throw new Error(`not a RIFF/WAVE file: ${file}`);
  }
  let offset = 12;
  let fmt = null;
  let data = null;
  while (offset + 8 <= buf.length) {
    const id = buf.toString('ascii', offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === 'fmt ') {
      fmt = {
        format: buf.readUInt16LE(body),
        channels: buf.readUInt16LE(body + 2),
        sampleRate: buf.readUInt32LE(body + 4),
        bits: buf.readUInt16LE(body + 14),
      };
      if (fmt.format === 0xfffe && size >= 40) {
        fmt.format = buf.readUInt16LE(body + 24);
      }
    } else if (id === 'data') {
      data = { offset: body, size: Math.min(size, buf.length - body) };
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!fmt || !data) throw new Error(`missing fmt/data chunk: ${file}`);
  const bytes = fmt.bits / 8;
  const frames = Math.floor(data.size / (bytes * fmt.channels));
  const channels = [];
  for (let c = 0; c < fmt.channels; c++) channels.push(new Float32Array(frames));
  for (let i = 0; i < frames; i++) {
    for (let c = 0; c < fmt.channels; c++) {
      const at = data.offset + (i * fmt.channels + c) * bytes;
      let v;
      if (fmt.bits === 16) v = buf.readInt16LE(at) / 32768;
      else if (fmt.bits === 24) v = buf.readIntLE(at, 3) / 8388608;
      else if (fmt.bits === 32) {
        v = fmt.format === 3 ? buf.readFloatLE(at) : buf.readInt32LE(at) / 2147483648;
      } else throw new Error(`unsupported bit depth ${fmt.bits}: ${file}`);
      channels[c][i] = v;
    }
  }
  return { sampleRate: fmt.sampleRate, channels, frames };
}

/** RBJ biquad coefficients. */
function biquad(kind, fs, f0, q, gainDb = 0) {
  const w0 = 2 * Math.PI * f0 / fs;
  const cos = Math.cos(w0);
  const sin = Math.sin(w0);
  const alpha = sin / (2 * q);
  let b0, b1, b2, a0, a1, a2;
  if (kind === 'highshelf') {
    const A = Math.pow(10, gainDb / 40);
    const beta = 2 * Math.sqrt(A) * alpha;
    b0 = A * ((A + 1) + (A - 1) * cos + beta);
    b1 = -2 * A * ((A - 1) + (A + 1) * cos);
    b2 = A * ((A + 1) + (A - 1) * cos - beta);
    a0 = (A + 1) - (A - 1) * cos + beta;
    a1 = 2 * ((A - 1) - (A + 1) * cos);
    a2 = (A + 1) - (A - 1) * cos - beta;
  } else {
    b0 = (1 + cos) / 2;
    b1 = -(1 + cos);
    b2 = (1 + cos) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cos;
    a2 = 1 - alpha;
  }
  return { b0: b0 / a0, b1: b1 / a0, b2: b2 / a0, a1: a1 / a0, a2: a2 / a0 };
}

function applyBiquad(samples, coeffs) {
  const out = new Float32Array(samples.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    const y = coeffs.b0 * x + coeffs.b1 * x1 + coeffs.b2 * x2 - coeffs.a1 * y1 - coeffs.a2 * y2;
    out[i] = y;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
  }
  return out;
}

/** BS.1770 K-weighting: +4 dB high shelf at 1.68 kHz, then a 38 Hz high-pass. */
function kWeight(channel, fs) {
  const shelf = biquad('highshelf', fs, 1681.97, 0.7072, 3.999);
  const hp = biquad('highpass', fs, 38.135, 0.5003);
  return applyBiquad(applyBiquad(channel, shelf), hp);
}

function meanSquare(samples, from, to) {
  let sum = 0;
  for (let i = from; i < to; i++) sum += samples[i] * samples[i];
  return sum / Math.max(1, to - from);
}

/**
 * K-weighted loudness. Integrated (gated, 400 ms blocks) when the file has at least two blocks;
 * otherwise the whole-file K-weighted level. Returns LUFS and true peak dBFS.
 */
export function measureWav(file) {
  const { sampleRate, channels } = decodeWav(file);
  const weighted = channels.map((ch) => kWeight(ch, sampleRate));
  const frames = weighted[0].length;
  const block = Math.max(1, Math.round(sampleRate * 0.4));
  const step = Math.max(1, Math.round(block / 4));
  const loudnessOf = (z) => -0.691 + 10 * Math.log10(Math.max(1e-12, z));

  let loudness;
  let gated = false;
  if (frames >= block * 2) {
    const blocks = [];
    for (let start = 0; start + block <= frames; start += step) {
      let z = 0;
      for (const ch of weighted) z += meanSquare(ch, start, start + block);
      blocks.push(z / weighted.length);
    }
    const absGated = blocks.filter((z) => loudnessOf(z) > -70);
    const ungated = absGated.length ? absGated.reduce((a, b) => a + b, 0) / absGated.length : 0;
    const relGate = loudnessOf(ungated) - 10;
    const kept = absGated.filter((z) => loudnessOf(z) > relGate);
    const mean = kept.length ? kept.reduce((a, b) => a + b, 0) / kept.length : ungated;
    loudness = loudnessOf(mean);
    gated = true;
  } else {
    let z = 0;
    for (const ch of weighted) z += meanSquare(ch, 0, frames);
    loudness = loudnessOf(z / weighted.length);
  }

  // True peak: 4x oversampled with a short windowed-sinc interpolator (BS.1770 Annex 2 shape).
  let peak = 0;
  const taps = 8;
  for (const ch of channels) {
    for (let i = 0; i < ch.length; i++) {
      const v = Math.abs(ch[i]);
      if (v > peak) peak = v;
      for (let phase = 1; phase < 4; phase++) {
        let acc = 0;
        for (let k = -taps + 1; k <= taps; k++) {
          const idx = i + k;
          if (idx < 0 || idx >= ch.length) continue;
          const x = (phase / 4) - k;
          const sinc = x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x);
          const win = 0.5 + 0.5 * Math.cos(Math.PI * x / taps);
          acc += ch[idx] * sinc * win;
        }
        if (Math.abs(acc) > peak) peak = Math.abs(acc);
      }
    }
  }
  return {
    file,
    seconds: frames / sampleRate,
    lufs: Math.round(loudness * 10) / 10,
    truePeakDb: Math.round(20 * Math.log10(Math.max(1e-9, peak)) * 10) / 10,
    gated,
  };
}

/**
 * The seam a looping WAV exposes: the sample-to-sample jump from its last frame back to its first,
 * and the level of the first and last 10 ms. A bed whose ends meet has a jump near zero; a click
 * is a large jump or a silent head against a loud tail.
 */
export function loopDiscontinuity(file) {
  const { sampleRate, channels, frames } = decodeWav(file);
  const span = Math.max(1, Math.round(sampleRate * 0.01));
  let jump = 0;
  let first = 0;
  let last = 0;
  for (const ch of channels) {
    jump = Math.max(jump, Math.abs(ch[frames - 1] - ch[0]));
    for (let i = 0; i < span; i++) {
      first += ch[i] * ch[i];
      last += ch[frames - 1 - i] * ch[frames - 1 - i];
    }
  }
  const db = (sum) => 20 * Math.log10(Math.sqrt(sum / (span * channels.length)) + 1e-9);
  return { jump, firstDb: db(first), lastDb: db(last) };
}

export function usedAssets() {
  const seen = new Set();
  const rows = [];
  for (const [id, entry] of SAMPLE_MANIFEST) {
    if (seen.has(entry.file)) continue;
    seen.add(entry.file);
    rows.push({ id, file: entry.file, family: familyForFile(entry.file) });
  }
  return rows;
}

export function audit() {
  const rows = [];
  for (const row of usedAssets()) {
    const measured = measureWav(path.join(ROOT, row.file));
    const target = FAMILY_TARGET_LUFS[row.family];
    rows.push({
      ...row,
      seconds: Math.round(measured.seconds * 100) / 100,
      lufs: measured.lufs,
      truePeakDb: measured.truePeakDb,
      target,
      delta: Math.round((measured.lufs - target) * 10) / 10,
    });
  }
  return rows;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
if (isMain) {
  const rows = audit();
  if (process.argv.includes('--write-fixture')) {
    const out = path.join(ROOT, 'test/fixtures/audio-loudness.json');
    fs.writeFileSync(out, `${JSON.stringify(rows, null, 2)}
`);
    console.log(`wrote ${out} (${rows.length} assets)`);
  } else if (process.argv.includes('--json')) {
    console.log(JSON.stringify(rows, null, 2));
  } else {
    const pad = (v, n) => String(v).padEnd(n);
    console.log(`${pad('asset', 34)}${pad('family', 8)}${pad('sec', 6)}${pad('LUFS', 7)}${pad('target', 8)}${pad('Δ', 7)}TP`);
    for (const r of rows) {
      console.log(`${pad(r.id, 34)}${pad(r.family, 8)}${pad(r.seconds, 6)}${pad(r.lufs, 7)}${pad(r.target, 8)}${pad(r.delta, 7)}${r.truePeakDb}`);
    }
    const outliers = rows.filter((r) => Math.abs(r.delta) > 4);
    console.log(`\n${rows.length} used assets, ${outliers.length} more than 4 LU from target.`);
  }
}
