import test from 'node:test';
import assert from 'node:assert/strict';
import { createProgramCensus } from '../src/render/precompile.js';
import { installFlightGpuCounters } from '../src/render/pipelineReadiness.js';
import { ensureHitchRecorder } from '../src/core/hitchRecorder.js';
import { formatWaveProof } from '../scripts/engine/read-proof.mjs';

// A program built after the load is a pause the player feels. The log names what was being drawn.
function fight() {
  let now = 1000, wave = 1;
  const sent = [];
  const gl = { bufferSubData: (...args) => sent.push(args), texSubImage2D: (...args) => sent.push(args) };
  const renderer = { info: { programs: [] }, getContext: () => gl };
  const state = { render: {}, run: { get wave() { return wave; } } };
  const census = state.render.programCensus = createProgramCensus(renderer, { now: () => now });
  installFlightGpuCounters(renderer, state.render, () => true, () => state.run.wave);
  const link = (name) => renderer.onFlightGpuSubmission('programLinks', 'standard', 'key',
    { name: 'hull', isBatchedMesh: true, material: { type: 'MeshStandardMaterial', name } });
  return { state, census, gl, sent, link, at: (ms) => { now = ms; }, round: (n) => { wave = n; } };
}

test('a program linked after the load is listed with its drawing, time and round', () => {
  const f = fight();
  f.link('during-load');
  f.census.loadComplete();
  assert.deepEqual(f.census.lateLinked(), []);
  f.at(4400);
  f.link('wasp');
  f.at(9000); f.round(2);
  f.link('kestrel');
  assert.deepEqual(f.census.lateLinked(), [
    { label: 'MeshStandardMaterial:wasp:hull:batched', atMs: 3400, round: 1 },
    { label: 'MeshStandardMaterial:kestrel:hull:batched', atMs: 8000, round: 2 },
  ]);
  for (let i = 0; i < 28; i++) f.link(`more-${i}`);
  assert.equal(f.census.lateLinked().length, 24);
});

test('a long gap is logged with its shader, bytes, simulation step and busy script', () => {
  const f = fight();

  const observers = [];
  class PerformanceObserver {
    constructor(call) { this.call = call; observers.push(this); }
    observe({ type }) { this.type = type; }
    disconnect() {}
  }
  PerformanceObserver.supportedEntryTypes = ['longtask', 'long-animation-frame'];
  const deliver = (type, entry) => observers.find(o => o.type === type).call({ getEntries: () => [entry] });
  const win = { addEventListener() {}, removeEventListener() {}, PerformanceObserver };
  const recorder = ensureHitchRecorder(f.state, { devTooling: false, windowTarget: win, nowMs: () => 0 });
  f.census.loadComplete();
  const frame = (at, more) => recorder.observeFrame({ frameWallMs: at, rawFrameDtMs: 16, callbackMs: 5, workerStepsMs: 6, programCount: 1, ...more }, at);
  frame(1000);
  f.gl.bufferSubData(1, 0, new Float32Array(1000), 0, 10);
  f.gl.texSubImage2D(1, 0, 0, 0, 64, 64, 1, 1, { width: 64, height: 64 });
  assert.equal(f.sent.length, 2, 'every upload still reaches the driver');
  frame(1016);
  f.gl.bufferSubData(1, 0, new Float32Array(1000));
  f.link('wasp');
  frame(2009, { workerStepsMs: 41, rawFrameDtMs: 993 });
  deliver('longtask', { startTime: 1100, duration: 400 });
  deliver('long-animation-frame', { startTime: 1100, duration: 420,
    scripts: [{ duration: 390, invoker: 'MessagePort.onmessage', sourceFunctionName: 'apply', sourceURL: 'http://x/src/lane.js' }] });
  const report = recorder.ringReport();
  const [gap, ...others] = report.proof.longGaps;
  assert.deepEqual(others, []);
  assert.equal(gap.ms, 993);
  assert.equal(gap.uploadBytes, 4000);
  assert.equal(gap.links, 1);
  assert.equal(gap.lastLink, 'MeshStandardMaterial:wasp:hull:batched');
  assert.equal(gap.simStepMs, 41);
  assert.equal(gap.busyMs, 400);
  assert.equal(gap.script, 'MessagePort.onmessage apply lane.js');
  const text = formatWaveProof(report);
  assert.match(text, /built late {2}\+0\.0 s {2}round 1 {2}MeshStandardMaterial:wasp:hull:batched/);
  assert.match(text, /long gap {2}993 ms at 2\.0 s {2}round 1 {2}page busy 400 ms/);
  assert.doesNotMatch(formatWaveProof({ ...report, proof: { ...report.proof, lateLinks: undefined, longGaps: undefined } }), /built late|long gap/);
  recorder.destroy();
});
