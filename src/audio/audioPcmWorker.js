// Worker for the audio PCM renders that used to run sample-by-sample on the main thread in
// play: composed sector beds (~43 ms for the longest, 15 closed-set beds) and bark utterances
// (~14 ms for a 3 s line). The renders themselves stay single-sourced in sectorScoreBeds.js and
// barkVoice.js; this entry only moves them off the main thread. Registered in
// src/core/runtimeWorkerUrls.js so the retail build emits it like the other module workers.
//
// The band's instruments and halls (bandKit.js) are drawn here too, one sample a request.
//
// Protocol: in { id, kind: 'bed', bedId }, { id, kind: 'bark', resolved, sampleRate } or
// { id, kind: 'band', voice, drawn } or { id, kind: 'orbit', place, role }.
// Out { id, ok: true, kind, pcm } with transferred buffers (band and orbit use one array
// per ear), or { id, ok: false, error }.
//
// The file is also importable off-worker for tests: renderAudioPcmRequest is a named export and
// the listener only registers when a worker global exists.
import { BAND_VOICES, drawBandHall, drawBandSample } from './bandKit.js';
import { renderOrbitPart } from './orbitScore.js';
import { renderBarkUtterancePcm } from './barkVoice.js';
import { COMPOSED_SECTOR_BEDS, renderComposedSectorBedPcm } from './sectorScoreBeds.js';

export function renderAudioPcmRequest(request = {}) {
  if (request.kind === 'orbit') return { kind: 'orbit', pcm: renderOrbitPart(request.place, request.role) };
  if (request.kind === 'bed') {
    const bed = Object.hasOwn(COMPOSED_SECTOR_BEDS, request.bedId)
      ? COMPOSED_SECTOR_BEDS[request.bedId]
      : null;
    if (!bed) throw new Error(`unknown composed sector bed: ${request.bedId}`);
    return { kind: 'bed', pcm: renderComposedSectorBedPcm(bed) };
  }
  if (request.kind === 'bark') {
    const sampleRate = Number.isFinite(request.sampleRate) && request.sampleRate > 0
      ? request.sampleRate
      : 16000;
    return { kind: 'bark', pcm: renderBarkUtterancePcm(request.resolved, { sampleRate }) };
  }
  if (request.kind === 'band') {
    if (request.voice === 'hall') return { kind: 'band', pcm: drawBandHall(request.drawn) };
    if (!Object.hasOwn(BAND_VOICES, request.voice)) throw new Error(`unknown band voice: ${request.voice}`);
    return { kind: 'band', pcm: drawBandSample(request.voice, request.drawn) };
  }
  throw new Error(`unknown audio PCM request kind: ${request.kind}`);
}

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function'
  && typeof self.postMessage === 'function') {
  self.addEventListener('message', (event) => {
    const request = event.data || {};
    try {
      const { kind, pcm } = renderAudioPcmRequest(request);
      self.postMessage({ id: request.id, ok: true, kind, pcm }, Array.isArray(pcm) ? pcm.map((channel) => channel.buffer) : [pcm.buffer]);
    } catch (error) {
      self.postMessage({
        id: request.id,
        ok: false,
        error: String((error && error.message) || error),
      });
    }
  });
}
