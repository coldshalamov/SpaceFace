// Every ship has its own engine note. These tests run the game's own worklet and measure the sound it
// makes, because the notes table was once full of numbers no graph ever read.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createOfflineElementary } from '../scripts/lib/elementaryOffline.mjs';
import { ELEMENTARY_VOICE_KEYS, SILENT_ELEMENTARY_VOICE, collectElementaryConsts, resolveEngineAudioIdentity, stepElementaryVoices } from '../src/audio/elementaryVoices.js';
import { createVoiceGraph } from '../src/audio/voiceGraphs.js';
import { ENGINE_FAMILY_AUDIO, HULL_ENGINE_NOTES } from '../src/data/hullEngineNotes.js';
import { SHIPS } from '../src/data/ships.js';
import { getDerivedStats } from '../src/systems/ships.js';

const RATE = 48000;
const flyable = SHIPS.filter((ship) => HULL_ENGINE_NOTES[ship.id]);
const hull = (defId) => {
  const derived = getDerivedStats(defId);
  return { mass: derived.mass, data: { defId, derived } };
};

/** One instance for the whole file: a hull change in flight is a new graph on the same worklet. */
const synth = createOfflineElementary(RATE);
function fly(drive, { seconds = 1.4, input = {} } = {}) {
  const graph = createVoiceGraph(drive || undefined);
  let voice = { engineGain: 0, ropeGain: 0 };
  return synth.run(seconds, () => {
    voice = stepElementaryVoices(voice, { throttle: 1, tier: 'thrust', drive, dt: 128 / RATE, flight: true, ...input });
    if (graph.set(voice)) synth.render(graph.left, graph.right);
  });
}

/** In-place radix-2 FFT. */
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) for (let k = 0; k < len / 2; k++) {
    const c = Math.cos(-2 * Math.PI * k / len), s = Math.sin(-2 * Math.PI * k / len);
    for (let i = k; i < n; i += len) {
      const o = i + len / 2, x = re[o] * c - im[o] * s, y = re[o] * s + im[o] * c;
      re[o] = re[i] - x; im[o] = im[i] - y; re[i] += x; im[i] += y;
    }
  }
}

/** A-weighted level, and the share of it in each of 24 bands from 40 Hz to 10 kHz. */
function hear(samples, from = 0.4) {
  const n = 8192, bands = new Array(24).fill(0);
  let frames = 0;
  for (let o = Math.floor(from * RATE); o + n <= samples.length; o += n, frames++) {
    const re = Float64Array.from({ length: n }, (_, i) => samples[o + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n)));
    const im = new Float64Array(n);
    fft(re, im);
    for (let i = 1; i < n / 2; i++) {
      const f = i * RATE / n, f2 = f * f, band = Math.floor(24 * Math.log(f / 40) / Math.log(250));
      if (band < 0 || band > 23) continue;
      const a = 1.2589 * 12194 ** 2 * f2 * f2 / ((f2 + 20.6 ** 2) * Math.sqrt((f2 + 107.7 ** 2) * (f2 + 737.9 ** 2)) * (f2 + 12194 ** 2));
      bands[band] += (re[i] ** 2 + im[i] ** 2) * a * a * 16 / 3 / n ** 2;
    }
  }
  const total = bands.reduce((s, v) => s + v, 0);
  return { level: 10 * Math.log10(total / frames), bands: bands.map((e) => Math.max(-40, 10 * Math.log10(e / total))) };
}

/** How the loudness pulses: the depth of the envelope at each rate from 0.7 to 45 beats a second. */
function pulse(samples, from = 0.4) {
  const hop = 480, env = [];
  for (let i = Math.floor(from * RATE); i + hop <= samples.length; i += hop) {
    let e = 0;
    for (let k = 0; k < hop; k++) e += samples[i + k] ** 2;
    env.push(Math.sqrt(e / hop));
  }
  const mean = env.reduce((s, v) => s + v, 0) / env.length;
  return Array.from({ length: 12 }, (_, b) => {
    const w = 2 * Math.PI * 0.7 * 64 ** (b / 11) * hop / RATE;
    let re = 0, im = 0;
    env.forEach((v, i) => { re += (v / mean - 1) * Math.cos(w * i); im += (v / mean - 1) * Math.sin(w * i); });
    return 2 * Math.hypot(re, im) / env.length;
  });
}

test('every ship a pilot can fly has a note', () => {
  assert.equal(flyable.length, Object.keys(HULL_ENGINE_NOTES).length, 'and no note names a ship that is gone');
  assert.deepEqual(SHIPS.filter((ship) => !HULL_ENGINE_NOTES[ship.id]).map((ship) => ship.id), []);
});

test('no two ships sound alike, and none is louder than its neighbours', () => {
  const heard = flyable.map((ship) => {
    const { voice } = resolveEngineAudioIdentity(hull(ship.id));
    const [left] = fly(voice);
    assert.ok(left.every((v) => Number.isFinite(v) && Math.abs(v) < 0.95), `${ship.id} neither breaks nor clips`);
    return { id: ship.id, ...hear(left), pulse: pulse(left) };
  });
  const loud = heard.filter((h) => h.id !== 'ship_ranger').map((h) => h.level); // the glider is meant to be nearly silent
  assert.ok(Math.max(...loud) - Math.min(...loud) < 5, `spread ${(Math.max(...loud) - Math.min(...loud)).toFixed(1)} dB`);
  let closest = { d: Infinity };
  for (let i = 0; i < heard.length; i++) for (let j = 0; j < i; j++) {
    const tone = Math.sqrt(heard[i].bands.reduce((s, v, b) => s + (v - heard[j].bands[b]) ** 2, 0) / 24);
    const beat = Math.sqrt(heard[i].pulse.reduce((s, v, b) => s + (v - heard[j].pulse[b]) ** 2, 0));
    const d = tone + beat * 12; // a dB of tone counts like a twelfth of a full pulse
    if (d < closest.d) closest = { d, tone, beat, pair: `${heard[i].id} / ${heard[j].id}` };
  }
  assert.ok(closest.d > 5, `closest pair: ${JSON.stringify(closest)}`);
});

test('a hull changes its family voice, a bare drive keeps it, and nothing is built twice', () => {
  const mule = resolveEngineAudioIdentity(hull('ship_mule'));
  assert.equal(mule.voice.osc1, 'square');
  assert.equal(mule.family, 'reaction');
  const bare = resolveEngineAudioIdentity({ mass: 60, data: { derived: { driveId: 'drive_torch_l' } } });
  assert.equal(bare.voice, ENGINE_FAMILY_AUDIO[bare.family]);
  assert.equal(resolveEngineAudioIdentity(hull('ship_leviathan')).voice, resolveEngineAudioIdentity(hull('ship_leviathan')).voice);
});

test('letting go of the throttle is silence, and boost is higher than thrust', () => {
  const { voice } = resolveEngineAudioIdentity(hull('ship_wasp'));
  const quiet = fly(voice, { seconds: 1, input: { throttle: 0, tier: 'idle' } })[0].slice(RATE / 2);
  assert.ok(quiet.every((v) => Math.abs(v) < 1e-4));
  const centre = (samples) => {
    const share = hear(samples).bands.map((db) => 10 ** (db / 10));
    return share.reduce((s, v, i) => s + v * i, 0) / share.reduce((s, v) => s + v, 0);
  };
  assert.ok(centre(fly(voice, { input: { tier: 'boost' } })[0]) > centre(fly(voice)[0]));
});

test('the Rope gets louder, brighter and rougher as its load rises', () => {
  const at = (load) => fly(null, { input: { throttle: 0, tier: 'idle', playing: true, load } })[1];
  const [slack, half, full] = [0.05, 0.5, 1.1].map((load) => hear(at(load)));
  assert.ok(slack.level < half.level && half.level < full.level);
  const bright = (h) => h.bands.slice(14).reduce((s, v) => s + 10 ** (v / 10), 0);
  assert.ok(bright(slack) < bright(half) && bright(half) < bright(full));
});

test('one graph lasts the flight: a frame only writes its eight numbers', () => {
  const graph = createVoiceGraph();
  assert.deepEqual([graph.left, graph.right].flatMap((root) => collectElementaryConsts(root).map((row) => row.key)).sort(),
    [...ELEMENTARY_VOICE_KEYS].sort());
  assert.equal(graph.set({ ...SILENT_ELEMENTARY_VOICE, engineGain: 0.4 }), true);
  assert.equal(graph.set({ ...SILENT_ELEMENTARY_VOICE, engineGain: 0.4 }), false, 'an unchanged frame says so');
});
