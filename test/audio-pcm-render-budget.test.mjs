// fh2-perf-audio-pcm-check: composed sector beds and barks no longer render sample-by-sample
// on the main thread in play. Bench (before the move, this machine): longest bed render
// ~43 ms, a 3 s bark ~11-14 ms — both over the 4 ms bar, so both moved to the audio PCM
// worker. The renders stay single-sourced; the play paths now only peek/copy cached PCM.
// Timing here is diagnostic only (t.diagnostic); the assertions are behavioural: the worker
// handler returns byte-identical PCM to the direct renders, a cold cache peeks null instead
// of rendering, and a landed render swaps the band graph onto the composed PCM in place.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  COMPOSED_SECTOR_BEDS,
  peekComposedBedPcm,
  primeComposedSectorBeds,
  requestComposedBedPcm,
  renderComposedSectorBedPcm,
} from '../src/audio/sectorScoreBeds.js';
import { renderAudioPcmRequest } from '../src/audio/audioPcmWorker.js';
import { configureSharedAudioPcmWorkerClient } from '../src/audio/audioPcmWorkerClient.js';
import { cachedBarkBuffer, requestBarkBuffer } from '../src/audio/barkPcmCache.js';
import { resolveBarkVoice, renderBarkUtterancePcm } from '../src/audio/barkVoice.js';
import { createBandBedRuntime } from '../src/audio/bandBeds.js';

// Stand-in for the PCM worker: bark renders resolve immediately with the real render; bed
// renders stay pending until releaseBeds(), so cold/warm cache states are deterministic.
let bedWaiters = [];
configureSharedAudioPcmWorkerClient({
  requestBarkPcm: async (resolved) => renderBarkUtterancePcm(resolved, { sampleRate: 16000 }),
  requestBedPcm: (bedId) => new Promise((resolve) => {
    bedWaiters.push({ bedId, resolve });
  }),
  dispose() { bedWaiters = []; },
});
function releaseBeds() {
  const waiters = bedWaiters;
  bedWaiters = [];
  for (const { resolve } of waiters) resolve(new Float32Array(64).fill(0.1));
}

test('worker handler renders the longest bed and a 3 s bark byte-identically (bench)', (t) => {
  let longestId = null;
  let longestLen = 0;
  for (const [id, bed] of Object.entries(COMPOSED_SECTOR_BEDS)) {
    const len = Math.round((bed.composition.beats * 60 / bed.composition.bpm) * 16000);
    if (len > longestLen) { longestLen = len; longestId = id; }
  }
  const bed = COMPOSED_SECTOR_BEDS[longestId];
  let started = performance.now();
  const directBed = renderComposedSectorBedPcm(bed);
  const directBedMs = performance.now() - started;
  started = performance.now();
  const workerBed = renderAudioPcmRequest({ kind: 'bed', bedId: longestId }).pcm;
  const workerBedMs = performance.now() - started;
  assert.deepEqual(workerBed, directBed, 'worker bed PCM matches the direct render');
  assert.equal(workerBed.length, longestLen);

  const line = resolveBarkVoice({
    factionId: 'faction_free',
    situation: 'scan',
    line: 'one two three four five six seven eight nine ten eleven twelve thirteen',
  });
  assert.ok(line.speech.durationS > 3, 'bench line is a 3 s-class bark');
  started = performance.now();
  const directBark = renderBarkUtterancePcm(line, { sampleRate: 16000 });
  const directBarkMs = performance.now() - started;
  const workerBark = renderAudioPcmRequest({ kind: 'bark', resolved: line, sampleRate: 16000 }).pcm;
  assert.deepEqual(workerBark, directBark, 'worker bark PCM matches the direct render');
  t.diagnostic(
    `longest bed ${longestId} (${longestLen} samples): direct ${directBedMs.toFixed(1)} ms, `
    + `via worker handler ${workerBedMs.toFixed(1)} ms; ${line.speech.durationS}s bark direct ${directBarkMs.toFixed(1)} ms. `
    + 'In play both now read cached PCM (peek + buffer copy), never this render.',
  );
  assert.throws(() => renderAudioPcmRequest({ kind: 'bed', bedId: 'sector_nowhere' }), /unknown composed sector bed/);
});

test('bark play path peeks synchronously and renders only through the worker client', async () => {
  const ctx = {
    createBuffer: (ch, len, sr) => ({ length: len, sampleRate: sr, getChannelData: () => new Float32Array(len) }),
  };
  const cache = new Map();
  const resolved = resolveBarkVoice({ factionId: 'faction_scn', situation: 'scan', line: 'Manifest checked.' });
  assert.equal(cachedBarkBuffer(ctx, cache, resolved), null, 'a cold peek renders nothing on the spot');
  const buffer = await requestBarkBuffer(ctx, cache, resolved);
  assert.ok(buffer, 'the worker render fills the cache');
  assert.equal(cachedBarkBuffer(ctx, cache, resolved), buffer, 'the warm peek hits synchronously');
  for (let i = 0; i < 12; i++) {
    await requestBarkBuffer(ctx, cache, resolveBarkVoice({ factionId: 'faction_scn', line: `Count ${i}.` }));
  }
  assert.equal(cache.size, 8, 'the cache stays bounded at 8');
});

test('band graph uses cached bed PCM and swaps onto it when the render lands', async () => {
  const param = (v = 0) => ({ value: v, setTargetAtTime(x) { this.value = x; }, cancelScheduledValues() {} });
  const node = (extra = {}) => ({ connect() {}, disconnect() {}, ...extra });
  const ctx = {
    currentTime: 0,
    sampleRate: 16000,
    createGain: () => node({ gain: param(1) }),
    createBiquadFilter: () => node({ type: '', frequency: param(0), Q: param(0) }),
    createStereoPanner: () => node({ pan: param(0) }),
    createOscillator: () => node({ type: '', frequency: param(0), detune: param(0), start() {}, stop() {} }),
    createBufferSource: () => node({ buffer: null, loop: false, start() {}, stop() {} }),
    createBuffer: (ch, len) => ({ getChannelData: () => new Float32Array(len) }),
  };
  const bed = COMPOSED_SECTOR_BEDS.sector_dione_lane;
  assert.equal(peekComposedBedPcm(bed), null, 'the bench bed starts cold');
  const rt = createBandBedRuntime(ctx, { connect() {} }, { random: () => 0.5 });
  const intent = { active: true, strength: 0.8, bed };
  const cold = rt.setIntent(intent);
  assert.equal(cold.usedPcm, false, 'cold cache plays the oscillator carrier, no render in play');
  releaseBeds();
  const pcm = await requestComposedBedPcm(bed);
  assert.ok(pcm && pcm.length === 64, 'the worker render lands in the cache');
  primeComposedSectorBeds(); // already-cached beds stay deduped; must not throw or re-render
  const warm = rt.setIntent(intent);
  assert.equal(warm.usedPcm, true, 'the same intent swaps onto the composed PCM once it lands');
  rt.destroy();
});
