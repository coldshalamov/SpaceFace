// One frame sample feeds the hitch report (fh2:x-retail-recorder). These tests drive the live
// presentationRunner frame in a fresh process per build flavour, because the dev flag is a
// build-time define that every module reads once at load: the player bundle sets
// __SPACEFACE_DEV__ = false (scripts/build-bundle.mjs), the dev tree leaves it undefined.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');

// Boots the real presentation runner against a minimal lane, presents 120 frames at 20 ms with
// one 120 ms hitch, hides the page (the player-report write), and prints what a player build and a
// dev build each expose.
function runFrames({ playerBuild }) {
  const source = `
    ${playerBuild ? 'globalThis.__SPACEFACE_DEV__ = false;' : ''}
    const storage = new Map();
    const docHandlers = {};
    const doc = { visibilityState: 'visible',
      addEventListener(type, fn) { docHandlers[type] = fn; }, removeEventListener() {} };
    globalThis.window = {
      document: doc,
      localStorage: {
        get length() { return storage.size; },
        key: (i) => [...storage.keys()][i] ?? null,
        getItem: (k) => (storage.has(k) ? storage.get(k) : null),
        setItem: (k, v) => storage.set(k, String(v)),
        removeItem: (k) => storage.delete(k),
      },
      addEventListener() {}, removeEventListener() {},
    };
    const { createPresentationRunner } = await import('./src/core/presentationRunner.js');
    const state = {
      mode: 'flight', timeScale: 1, tick: 0, simTime: 0, accumulator: 0, ui: {},
      render: { displayHz: 60, diagnostics: { info: { render: { calls: 80 } } } },
      settings: { video: { qualityPreset: 'medium', frameCap: 60, vsync: false } },
    };
    const frames = [];
    let now = 1000;
    const runner = createPresentationRunner(state, {
      get: () => null,
      renderUpdate() { state.perfRuntime.recordPhase('renderDraw', 4); },
    }, {
      clockOwner: 'worker-local',
      prepareWithoutAdvance() {
        state.simTime = ++state.tick / 60;
        return { steps: 1, shedBacklog: false, shedSteps: 0, accumulator: 0 };
      },
      interpolationAlpha: () => 0,
      consumeLatestCompletedTick(out) {
        out.tick = state.tick; out.inputCommandSeq = state.tick; out.inputWallMs = now - 22;
        out.lifecycleGeneration = 0;
        return 1;
      },
      getFrameTruthSample(out) { out.applyMs = 1.5; out.stallMs = 0; out.simStepP99Ms = 7; return out; },
    }, {
      requestFrame(callback) { frames.push(callback); return frames.length; },
      cancelFrame() { frames.length = 0; }, nowMs: () => now, perfNow: () => now,
      visibilityTarget: null, focusTarget: null, lifecyclePort: null, inputResumeTarget: null,
    });
    for (let i = 0; i < 120; i++) {
      now += i === 60 ? 120 : 20;
      frames.shift()(now);
    }
    const recorder = state.hitchRecorder;
    const live = recorder.ringReport('read');
    doc.visibilityState = 'hidden';
    docHandlers.visibilitychange?.();
    runner.close();
    const index = JSON.parse(storage.get('spaceface.hitchRing.index') || '[]');
    const saved = index.length ? JSON.parse(storage.get('spaceface.hitchRing.' + index[0])) : null;
    console.log(JSON.stringify({
      globals: {
        SF: typeof window.SF,
        hitchRecorder: typeof window.__SF_HITCH_RECORDER__,
        frameTruth: typeof window.__SF_FRAME_TRUTH__,
        witness: typeof window.__SF_WITNESS__,
        hitchRing: typeof window.SF?.hitchRing,
        sameRecorder: window.__SF_HITCH_RECORDER__ === recorder,
      },
      trace: state.frameTruth ? { frames: state.frameTruth.frames.count } : null,
      liveFrames: live.frames,
      saved: saved && { reason: saved.reason, frames: saved.frames, over25: saved.framesOver25ms,
        worst: saved.worst[0], simStepP99Ms: saved.proof.simStepP99Ms,
        drawCallsP50: saved.proof.cpuLanes.drawCalls.p50 },
      costFrames: recorder.stats().cost.framesMeasured,
    }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', source], {
    cwd: ROOT, encoding: 'utf8',
  });
  const line = out.trim().split(/\r?\n/).filter((row) => row.startsWith('{')).pop();
  assert.ok(line, `the frame child printed no result:\n${out}`);
  return JSON.parse(line);
}

test('the player build defines the dev flag false, so the runs below are its launch config', () => {
  const build = readFileSync(path.join(ROOT, 'scripts/build-bundle.mjs'), 'utf8');
  assert.match(build, /__SPACEFACE_DEV__:\s*'false'/,
    'the player bundle must define __SPACEFACE_DEV__ false; the player-build test below simulates it');
});

test('a player build fills the hitch ring from the live frame sample and publishes no dev globals', () => {
  const result = runFrames({ playerBuild: true });
  assert.deepEqual(result.globals, {
    SF: 'undefined', hitchRecorder: 'undefined', frameTruth: 'undefined', witness: 'undefined',
    hitchRing: 'undefined', sameRecorder: false,
  }, 'a player build publishes no window.SF, __SF_HITCH_RECORDER__, __SF_FRAME_TRUTH__ or __SF_WITNESS__');
  assert.equal(result.trace, null, 'no frame-truth trace exists in a player build');
  assert.equal(result.costFrames, 0, 'the development cost/detail path never runs in a player build');
  assert.equal(result.liveFrames, 120);
  assert.ok(result.saved, 'hiding the page writes the player-report ring');
  assert.equal(result.saved.reason, 'visibilitychange');
  assert.equal(result.saved.frames, 120);
  assert.equal(result.saved.over25, 1, 'exactly the one 120 ms frame is a hitch');
  assert.equal(result.saved.worst.ms, 120);
  assert.equal(result.saved.worst.renderDrawMs, 4, 'the ring row carries the frame sample lanes');
  assert.equal(result.saved.worst.applyMs, 1.5);
  assert.equal(result.saved.worst.drawCalls, 80);
  assert.equal(result.saved.simStepP99Ms, 7);
  assert.equal(result.saved.drawCallsP50, 80);
});

test('a dev build feeds the frame-truth trace from the same one sample and keeps its console handles', () => {
  const result = runFrames({ playerBuild: false });
  assert.equal(result.globals.SF, 'object');
  assert.equal(result.globals.hitchRing, 'function');
  assert.equal(result.globals.sameRecorder, true);
  assert.equal(result.liveFrames, 120);
  assert.deepEqual(result.trace, { frames: 120 }, 'one trace row per ring frame: the same sample feeds both');
  assert.equal(result.costFrames, 120, 'the recorder times its own ingest in a dev build');
  assert.equal(result.saved.worst.ms, 120);
});

test('the frame loop makes one recorder call and never feeds the trace directly', () => {
  const runner = readFileSync(path.join(ROOT, 'src/core/presentationRunner.js'), 'utf8');
  assert.equal((runner.match(/hitchRecorder\.observeFrame\(/g) || []).length, 1);
  assert.doesNotMatch(runner, /\.ingestFrame\(/, 'the trace is fed inside the recorder, from the same sample');
  assert.doesNotMatch(runner, /noteRingIngestCost/, 'the recorder times itself; no second cost call');
});

test('the flight witness, now beaten only by its own 1 Hz clock, keeps a beat that lands a little early', async () => {
  const { createRuntimeWitness } = await import('../src/core/runtimeWitness.js');
  const witness = createRuntimeWitness({ readSample: (into) => into });
  assert.ok(witness.observe({}, { wallMs: 1000 }));
  assert.ok(witness.observe({}, { wallMs: 1995 }), 'a 995 ms beat is kept, never skipped into a 2 s gap');
  assert.equal(witness.observe({}, { wallMs: 2100 }), null, 'two beats inside one period still collapse to one');
});
