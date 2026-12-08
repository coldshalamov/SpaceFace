import assert from 'node:assert/strict';
import test from 'node:test';

import {
  classifyRuntimeWitness,
  collectRuntimeWitnessSample,
  createRuntimeWitness,
  formatRuntimeWitnessReport,
} from '../src/core/runtimeWitness.js';

function series(overrides = {}, count = 8) {
  return Array.from({ length: count }, (_, index) => ({
    simTime: index,
    executedFrames: index * 60,
    renderUpdates: index * 60,
    rendererFrame: index * 60,
    rendererFrameObserved: true,
    hasPos: true,
    posX: index * 4,
    posZ: 0,
    speed: 40,
    clockScale: 1,
    mode: 'flight',
    suspended: false,
    documentHidden: false,
    contextLost: false,
    hitch: false,
    frameErrorCount: 0,
    lastFrameError: null,
    topPhase: 'render',
    topPhaseP95: 8,
    ...overrides,
  }));
}

test('picture and worker-lane blocks surface the native contract and apply tail', () => {
  const samples = series();
  const last = samples[samples.length - 1];
  last.picture = {
    native: true, bufferWidth: 1600, bufferHeight: 900, cssWidth: 1280, cssHeight: 720,
    devicePixelRatio: 1.25, pixelRatio: 1.25, renderScale: 1, dynResScale: 1,
    hitchReliefLevel: 0, contentScale: 1, effectiveSceneScale: 1, activePath: 'bloom',
    bloomSelected: true, bloomLevels: 2, bloomStrength: 0.4, casSharpenActive: false,
    casReconstruction: 'bypass', particleQuality: 'medium', skyTier: 'mid',
    sharpen: false, frameCap: 30, contentNative: true,
  };
  last.lane = {
    workerApplyMaxMs: 224.7, appliesOver100ms: 2, msSinceLastAppliedReply: 16,
    freezeActive: false, commandInFlightWallMs: 12, replyCount: 99,
    lastReplyWork: { applyFoldMs: 3, applyReconcileMs: 8, applyEventsMs: 2 },
  };
  const text = formatRuntimeWitnessReport({ verdict: classifyRuntimeWitness(samples), samples });
  assert.match(text, /## Picture contract/);
  assert.match(text, /native: yes/);
  assert.match(text, /content: 1:1/);
  assert.match(text, /particles medium \| sky mid/);
  assert.match(text, /## Worker lane/);
  assert.match(text, /apply max: 224\.7 ms/);
  assert.match(text, /reconcile 8\.0 ms/);
});

test('a sub-native buffer is reported as a picture failure, not silently accepted', () => {
  const samples = series();
  samples[samples.length - 1].picture = {
    native: false, bufferWidth: 1280, bufferHeight: 720, cssWidth: 1280, cssHeight: 720,
    devicePixelRatio: 1.25, pixelRatio: 1,
  };
  const text = formatRuntimeWitnessReport({ verdict: classifyRuntimeWitness(samples), samples });
  assert.match(text, /native: NO/);
});

test('a native buffer with a 0.9 content scale is soft-picture, not presenting', () => {
  const samples = series();
  const last = samples[samples.length - 1];
  last.picture = {
    native: true, contentNative: false, effectiveSceneScale: 0.9, contentScale: 0.9,
    casSharpenActive: true,
  };
  const verdict = classifyRuntimeWitness(samples);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.kind, 'soft-picture');
  assert.equal(verdict.facts.contentNative, false);
});

// A 1920x1080 window at devicePixelRatio 2: the drawing buffer is the display (3840x2160) and the 720p
// selection draws the scene at half of it (1920x1080) inside that buffer.
function worldRaster({ resolution, buffer = [3840, 2160], scene = [1920, 1080], path = 'bloom' } = {}) {
  const ownerDocument = { defaultView: { innerWidth: 1920, innerHeight: 1080, devicePixelRatio: 2 } };
  const domElement = { ownerDocument, width: buffer[0], height: buffer[1] };
  return collectRuntimeWitnessSample({
    settings: { video: { resolution } },
    render: { renderer: { domElement }, readWorldRaster: () => scene && { path, width: scene[0], height: scene[1] } },
  }).worldRaster;
}

test('a measured 720p selection can present on a higher resolution display', () => {
  const raster = worldRaster();
  assert.deepEqual(raster, {
    resolution: 720, expectedWidth: 1920, expectedHeight: 1080, bufferExpectedWidth: 3840, bufferExpectedHeight: 2160,
    bufferWidth: 3840, bufferHeight: 2160, sceneWidth: 1920, sceneHeight: 1080, path: 'bloom', matches: true,
  });
  const samples = series({ worldRaster: raster, picture: { native: false, contentNative: false } });
  const verdict = classifyRuntimeWitness(samples);
  assert.equal(verdict.kind, 'presenting');
  assert.match(formatRuntimeWitnessReport({ verdict, samples }), /selected 720p .*scene 1920×1080 \| matched/);
});

test('the witness detects a smaller canvas or post target even when later counters advance', () => {
  const matched = worldRaster();
  const smallBuffer = worldRaster({ buffer: [1024, 576] });
  const smallScene = worldRaster({ path: 'renderGraph', scene: [960, 540] });
  for (const raster of [smallBuffer, smallScene]) {
    const samples = series({ worldRaster: matched });
    samples[3].worldRaster = raster;
    const verdict = classifyRuntimeWitness(samples);
    assert.equal(verdict.kind, 'resolution-mismatch');
    assert.equal(verdict.ok, false);
    assert.equal(verdict.facts.worldRasterMismatch, raster);
  }
  assert.equal(classifyRuntimeWitness(series({ worldRaster: worldRaster({ scene: null }) })).kind, 'resolution-unobserved');
});

test('explicit native evidence keeps the full DPR expectation', () => {
  const native = worldRaster({ resolution: 'native', buffer: [3840, 2160], scene: [3840, 2160], path: 'straight' });
  assert.equal(native.resolution, 'native');
  assert.equal(native.expectedWidth, 3840);
  assert.equal(native.expectedHeight, 2160);
  assert.equal(classifyRuntimeWitness(series({ worldRaster: native })).kind, 'presenting');
  const reduced = worldRaster({ resolution: 'native' });
  assert.equal(classifyRuntimeWitness(series({ worldRaster: reduced })).kind, 'resolution-mismatch');
});

test('a presented world that repeats a moment is world-hold, not presenting', () => {
  const samples = series();
  for (let i = 0; i < samples.length; i++) {
    samples[i].presented = { maxHeldMs: i === samples.length - 1 ? 400 : 0, gapsOver100: 0 };
  }
  const verdict = classifyRuntimeWitness(samples);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.kind, 'world-hold');
  assert.equal(verdict.facts.maxHeldPresentDeltaMs, 400);
});

test('a moving sim clock with a stuck GPU frame is draw-dead, not healthy', () => {
  const verdict = classifyRuntimeWitness(series({ rendererFrame: 12 }));
  assert.equal(verdict.ok, false);
  assert.equal(verdict.kind, 'draw-dead');
});

test('warm-up GPU draws cannot hide stopped world submissions', () => {
  const verdict = classifyRuntimeWitness(series({ worldSubmissionsObserved: true, worldSubmittedFrames: 10 }));
  assert.equal(verdict.kind, 'draw-dead');
});

test('successful world submissions take precedence over an intermediate render counter', () => {
  const samples = series({ worldSubmissionsObserved: true, rendererFrame: 12 })
    .map((row, index) => ({ ...row, worldSubmittedFrames: index * 60 }));
  assert.equal(classifyRuntimeWitness(samples).kind, 'presenting');
});

test('short callback work does not hide a long interval between callbacks', () => {
  const sample = collectRuntimeWitnessSample({ perfRuntime: {
    readFrameSample: () => ({ callbackMs: 4, callbackIntervalMs: 150 }),
  } });
  assert.equal(sample.hitch, true);
  assert.equal(sample.callbackIntervalMs, 150);
});

test('unchanged canvas hashes are draw-dead even when sim and rAF counters move', () => {
  const verdict = classifyRuntimeWitness(series(), {
    canvasHashes: ['aaaa', 'aaaa', 'aaaa'],
  });
  assert.equal(verdict.ok, false);
  assert.equal(verdict.kind, 'draw-dead');
});

test('sim, rAF, and GPU frames advancing is presenting', () => {
  const verdict = classifyRuntimeWitness(series());
  assert.equal(verdict.ok, true);
  assert.equal(verdict.kind, 'presenting');
  assert.match(verdict.headline, /render/);
});

test('stopped rAF and stopped sim is loop-dead', () => {
  const verdict = classifyRuntimeWitness(series({
    simTime: 10,
    executedFrames: 10,
    rendererFrame: 10,
  }));
  assert.equal(verdict.ok, false);
  assert.equal(verdict.kind, 'loop-dead');
});

test('repeated frame errors are draw-throwing', () => {
  const samples = series().map((row, index) => ({
    ...row,
    frameErrorCount: index + 3,
    lastFrameError: 'contact-shadow unsolicited upload',
  }));
  const verdict = classifyRuntimeWitness(samples);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.kind, 'draw-throwing');
});

test('GPU context lost wins over moving counters', () => {
  const verdict = classifyRuntimeWitness(series({ contextLost: true }));
  assert.equal(verdict.ok, false);
  assert.equal(verdict.kind, 'gpu-lost');
});

test('a recovered final sample cannot hide a GPU loss earlier in the same witness window', () => {
  const rows = series();
  rows[4].contextLost = true;
  const verdict = classifyRuntimeWitness(rows);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.kind, 'gpu-interrupted');
  assert.equal(verdict.facts.contextLost, false);
});

function witnessFlight() {
  const witness = createRuntimeWitness();
  const state = { mode: 'flight', timeScale: 1, render: {
    renderer: { domElement: { isConnected: true } }, contextRecovery: { losses: 0 },
  } };
  let index = 0;
  const sample = () => {
    state.simTime = index;
    state.render.worldSubmittedFrames = index * 60;
    witness.observe(state, { wallMs: index * 1000, diagnostics: { executedFrames: index * 60 } });
    index++;
  };
  return { witness, state, sample };
}

test('a short GPU loss between samples interrupts the window and steady recovery can pass', () => {
  const { witness, state, sample } = witnessFlight();
  for (let i = 0; i < 4; i++) sample();
  state.render.contextRecovery.losses++;
  for (let i = 0; i < 4; i++) sample();
  assert.equal(witness.verdict({ canvasHashes: ['before', 'after'] }).kind, 'gpu-interrupted');
  for (let i = 0; i < 4; i++) sample();
  assert.equal(witness.verdict().kind, 'presenting');
});

test('a detached or replaced canvas cannot borrow prior witness frames', () => {
  const { witness, state, sample } = witnessFlight();
  for (let i = 0; i < 6; i++) sample();
  state.render.renderer.domElement.isConnected = false;
  sample();
  assert.equal(witness.verdict().kind, 'canvas-detached');

  state.render.renderer.domElement = { isConnected: true };
  sample();
  const replacement = witness.verdict({ canvasHashes: ['before', 'after'] });
  assert.equal(replacement.ok, null);
  assert.equal(replacement.kind, 'picture-source-changed');
  for (let i = 0; i < 7; i++) sample();
  assert.equal(witness.verdict().kind, 'presenting');
});

test('hitching names the top phase instead of declaring the game healthy', () => {
  const verdict = classifyRuntimeWitness(series({ hitch: true, topPhase: 'admission', topPhaseP95: 40 }));
  assert.equal(verdict.ok, false);
  assert.equal(verdict.kind, 'hitching');
  assert.match(verdict.next, /admission/);
});

test('missing GPU observation cannot false-green a Node-only sample', () => {
  const verdict = classifyRuntimeWitness(series({ rendererFrameObserved: false, rendererFrame: 0 }));
  assert.equal(verdict.ok, null);
  assert.equal(verdict.kind, 'inconclusive');
});

test('collect reads player pose and renderer frame without throwing', () => {
  const state = {
    mode: 'flight',
    simTime: 12,
    tick: 720,
    clockScale: 1,
    playerId: 1,
    entities: new Map([[1, { pos: { x: 3, z: 4 }, vel: { x: 10, z: 0 } }]]),
    render: {
      renderer: { info: { render: { frame: 44, calls: 120 } } },
    },
  };
  const sample = collectRuntimeWitnessSample(state, {
    diagnostics: { executedFrames: 90, renderUpdates: 90, lifecycleState: 'foreground-visible' },
    lifecycleState: 'foreground-visible',
  });
  assert.equal(sample.hasPos, true);
  assert.equal(sample.speed, 10);
  assert.equal(sample.rendererFrame, 44);
  assert.equal(sample.rendererFrameObserved, true);
  assert.equal(sample.drawCalls, 120);
});

test('collect uses the completed-frame diagnostics mirror after renderer counters reset', () => {
  const state = {
    playerId: 1,
    entities: new Map([[1, { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } }]]),
    render: {
      renderer: { info: { render: { frame: 45, calls: 0 } } },
      diagnostics: { info: { calls: 87, triangles: 14000 } },
    },
  };
  const sample = collectRuntimeWitnessSample(state);
  assert.equal(sample.rendererFrame, 45);
  assert.equal(sample.drawCalls, 87);
});

test('witness ring throttles to one sample per period', () => {
  const witness = createRuntimeWitness({ nowMs: () => 1000 });
  const state = { simTime: 1, mode: 'flight', timeScale: 1 };
  const extras = { diagnostics: { executedFrames: 1 }, wallMs: 1000 };
  assert.ok(witness.observe(state, extras));
  assert.equal(witness.observe(state, extras), null);
  assert.ok(witness.observe(state, { ...extras, wallMs: 2000 }));
  assert.equal(witness.recent().length, 2);
});

test('plain-language report includes verdict and ranked costs', () => {
  const samples = series({
    costs: [{ name: 'render', p95: 12, avg: 8, max: 20 }],
  });
  const text = formatRuntimeWitnessReport({
    verdict: classifyRuntimeWitness(samples),
    samples,
  });
  assert.match(text, /Verdict: presenting/);
  assert.match(text, /render: p95 12/);
});
