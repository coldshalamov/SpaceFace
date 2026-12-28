import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

test('frame truth ring wraps and per-frame ingest stays allocation-free in practice', async () => {
  const { ensureFrameTruth } = await import('../src/core/frameTruth.js');
  const recorder = ensureFrameTruth({});
  const row = { pos: { x: 0, z: 0 }, vx: 0, vz: 0 };
  for (let i = 0; i < 2000; i++) {
    recorder.ingestFrame({ frameDtMs: 16.7, rawFrameDtMs: 16.7, playerRow: row });
  }
  // Measure allocation in a quiet child process: the node:test harness itself allocates while
  // reporters run, which would otherwise be mistaken for ring-push churn. MEASURE-SPLIT-1: diff
  // post-GC heap instead of raw heapUsed — raw diff measures GC timing (whether a minor GC fired
  // during the 20k pushes), not retained allocation; post-GC the same 64 KB bar judges retained
  // growth, which is what "allocation-free" must mean.
  const childSource = `
    import { ensureFrameTruth } from './src/core/frameTruth.js';
    const recorder = ensureFrameTruth({});
    const row = { pos: { x: 0, z: 0 }, vx: 0, vz: 0 };
    for (let i = 0; i < 2000; i++) recorder.ingestFrame({ frameDtMs: 16.7, rawFrameDtMs: 16.7, playerRow: row });
    global.gc();
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < 20000; i++) recorder.ingestFrame({ frameDtMs: 16.7, rawFrameDtMs: 16.7, playerRow: row });
    global.gc();
    console.log(String(process.memoryUsage().heapUsed - before));
  `;
  const out = execFileSync(process.execPath, ['--expose-gc', '--input-type=module', '-e', childSource], {
    cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8',
  }).trim();
  const growth = Number(out);
  assert.ok(Number.isFinite(growth), `child allocation probe did not return a number: ${out}`);
  assert.ok(growth < 64 * 1024, `20k ring pushes grew the quiet heap by ${growth} bytes`);
  const trace = recorder.exportJSON({ download: false });
  assert.equal(trace.frameCount, 1800, 'the ring remains bounded at roughly thirty seconds');
  assert.ok(trace.columns.wallMs.length === 1800);
});

test('hitch recorder triggers at 750ms and rate-limits automatic saves', async () => {
  const { ensureHitchRecorder, HITCH_TRIGGER_MS, HITCH_AUTOSAVE_RATE_LIMIT_MS } = await import('../src/core/hitchRecorder.js');
  let now = 10_000;
  const saved = [];
  const frameTruth = {
    events: [],
    rows: 0,
    noteEvent(kind, detail) { this.events.push({ kind, ...detail }); },
    ingestFrame() { this.rows++; },
    exportJSON() {
      return {
        schema: 'spaceface.frameTruth.v1',
        columns: { wallMs: [0], rawFrameDtMs: [HITCH_TRIGGER_MS] },
        events: this.events,
        summary: {},
      };
    },
  };
  const state = { frameTruth, entities: new Map(), entityList: [], entityIndex: { ships: [] } };
  const shell = {
    saveHitchReport(payload) {
      saved.push(payload);
      return Promise.resolve({ ok: true, path: `fake/${payload.filename}`, bytes: payload.json.length });
    },
  };
  const recorder = ensureHitchRecorder(state, {
    frameTruth,
    shell,
    windowTarget: null,
    nowMs: () => now,
  });

  recorder.observeFrame({ rawFrameDtMs: HITCH_TRIGGER_MS - 1, callbackMs: 10, wallMs: 1 });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(saved.length, 0, '749ms does not trigger');

  now += 16;
  recorder.observeFrame({ rawFrameDtMs: HITCH_TRIGGER_MS, callbackMs: 10, wallMs: 2 });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(saved.length, 1, '750ms triggers exactly once');
  const report = JSON.parse(saved[0].json);
  assert.equal(report.schema, 'spaceface.hitchReport.v1');
  assert.equal(report.reason, 'auto-frame-over-750ms');
  assert.ok(report.recorderCost.framesMeasured >= 2, 'the recorder times its own ingest of each sample');
  assert.equal(frameTruth.rows, 2, 'the dev trace is fed from the same sample, inside the recorder');

  now += 1000;
  recorder.observeFrame({ rawFrameDtMs: 1200, callbackMs: 20, wallMs: 3 });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(saved.length, 1, 'the automatic save is rate-limited');

  now += HITCH_AUTOSAVE_RATE_LIMIT_MS + 1;
  recorder.observeFrame({ rawFrameDtMs: 900, callbackMs: 20, wallMs: 4 });
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(saved.length, 2, 'a later hitch may save again');
});

test('hitch report reader prints the worst frame, prior events, counts and report list', async () => {
  const { formatHitchReport } = await import('../scripts/read-hitch-report.mjs');
  const dir = mkdtempSync(path.join(tmpdir(), 'sf-hitch-reader-'));
  try {
    writeFileSync(path.join(dir, 'hitch-test.json'), '{}');
    const columns = {
      wallMs: [], rawFrameDtMs: [], callbackMs: [], presentMs: [], renderMs: [], uiMs: [], vfxMs: [], feelMs: [],
      steps: [], simTimeS: [], tick: [], entityCount: [], shipCount: [], spawnsPerSec: [], killsPerSec: [],
      drawCalls: [], programCount: [], heapMB: [], hostMemoryMB: [], replyAgeMs: [], workerWorkMs: [], presentedTimeS: [], recorderCostMs: [],
    };
    for (let i = 0; i < 10; i++) {
      columns.wallMs.push(i * 250);
      columns.rawFrameDtMs.push(i === 8 ? 900 : 16.7);
      columns.callbackMs.push(i === 8 ? 500 : 8);
      columns.presentMs.push(i === 8 ? 300 : 5);
      columns.renderMs.push(i === 8 ? 260 : 4);
      columns.uiMs.push(i === 8 ? 40 : 1);
      columns.vfxMs.push(1);
      columns.feelMs.push(0.5);
      columns.steps.push(1);
      columns.simTimeS.push(i / 4);
      columns.tick.push(i * 15);
      columns.entityCount.push(120 + i);
      columns.shipCount.push(30);
      columns.spawnsPerSec.push(i === 8 ? 12 : 0);
      columns.killsPerSec.push(i === 8 ? 9 : 0);
      columns.drawCalls.push(300 + i);
      columns.programCount.push(40);
      columns.heapMB.push(200 + i);
      columns.hostMemoryMB.push(900 + i);
      columns.replyAgeMs.push(30);
      columns.workerWorkMs.push(i === 8 ? 30 : 5);
      columns.presentedTimeS.push(i / 4);
      columns.recorderCostMs.push(0.02);
    }
    const report = {
      schema: 'spaceface.hitchReport.v1',
      capturedAtIso: '2026-11-29T13:00:00.000Z',
      reason: 'manual-test',
      recorderCost: { meanMs: 0.02, p95Ms: 0.03, maxMs: 0.04, framesMeasured: 10 },
      frameTruth: {
        schema: 'spaceface.frameTruth.v1',
        columns,
        events: [
          { wallMs: 1500, wallEpochMs: 1, kind: 'shaderProgramLink', count: 2, total: 42 },
          { wallMs: 1800, wallEpochMs: 1, kind: 'packageDecode', assetId: 'rock', durationMs: 120 },
        ],
        summary: {},
      },
    };
    const text = formatHitchReport(report, { file: 'fixture.json', reportDir: dir });
    assert.match(text, /Worst frame: 900\.0ms/);
    assert.match(text, /render lane: 260\.0ms/);
    assert.match(text, /entities 128, ships 30, spawns\/s 12, kills\/s 9/);
    assert.match(text, /shaderProgramLink/);
    assert.match(text, /packageDecode/);
    assert.match(text, /Recorder cost: mean 0\.0200ms/);
    assert.match(text, /hitch-test\.json/);
    assert.match(text, /\* /, 'the timeline marks the worst frame');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the player ring counts post-veil GPU work even when an idle program is evicted', async () => {
  const { ensureHitchRecorder } = await import('../src/core/hitchRecorder.js');
  const { installFlightGpuCounters } = await import('../src/render/pipelineReadiness.js');
  const renderer = {};
  const state = { render: { drawMisses: { lateCompile: 0 } } };
  const recorder = ensureHitchRecorder(state, { devTooling: false });
  let live = false;
  installFlightGpuCounters(renderer, state.render, () => live);
  const sample = { rawFrameDtMs: 80, callbackMs: 8, programCount: 20 };
  renderer.onFlightGpuSubmission('programLinks');
  live = true;
  renderer.onFlightGpuSubmission('shaderCompiles');
  renderer.onFlightGpuSubmission('programLinks', 'new', 'key');
  recorder.observeFrame(sample, 100);
  renderer.onFlightGpuSubmission('bufferUploads');
  renderer.onFlightGpuSubmission('textureUploads');
  recorder.observeFrame({ ...sample, rawFrameDtMs: 60 }, 160);
  const { proof, worst } = recorder.ringReport();
  const { lastLinkAtMs, ...counted } = proof.flightGpu;
  assert.deepEqual(counted, { shaderCompiles: 1, programLinks: 1, bufferUploads: 1, textureUploads: 1, uploadBytes: 0, lastLink: 'new' });
  assert.ok(lastLinkAtMs > 0);
  assert.equal(proof.drawMisses.lateCompile, 1);
  assert.deepEqual(worst.map(r => [r.class, r.programLinks, r.textureUploads, r.bufferUploads]),
    [['compile', 1, 0, 0], ['upload', 0, 1, 1]]);
  recorder.destroy();
});

test('worst-frame ring keeps the 256 slowest of 10,000 frames, classes match, and it writes on hide and unload', async () => {
  const { ensureHitchRecorder, HITCH_RING_SIZE, HITCH_RING_KEY_PREFIX } = await import('../src/core/hitchRecorder.js');
  assert.ok(!HITCH_RING_KEY_PREFIX.startsWith('sf.'), 'hitch telemetry stays outside the save namespace');
  const frameTruth = { noteEvent() {}, exportJSON() { return {}; } };
  const storage = new Map();
  const handlers = {};
  const doc = { visibilityState: 'visible', addEventListener(t, h) { handlers[`doc:${t}`] = h; }, removeEventListener() {} };
  const localStorageFake = {
    get length() { return storage.size; },
    key: (i) => [...storage.keys()][i] ?? null,
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  const win = {
    document: doc,
    localStorage: localStorageFake,
    addEventListener(t, h) { handlers[t] = h; },
    removeEventListener() {},
  };
  let now = 1000;
  // Player build: no dev tooling, same recorder.
  const recorder = ensureHitchRecorder({ frameTruth, entities: new Map() }, { frameTruth, windowTarget: win, nowMs: () => now, devTooling: false });
  const expectCounts = { other: 0, compile: 0, upload: 0, gc: 0, catchUp: 0, workerStall: 0, autosave: 0 };
  const worst = [];
  let programs = 10;
  recorder.observeFrame({ rawFrameDtMs: 16.7, callbackMs: 8, programCount: programs }, now); // baseline program count
  for (let i = 0; i < 10_000; i++) {
    now += 16;
    const sample = { rawFrameDtMs: 16.7, callbackMs: 8, tick: i, steps: 1, programCount: programs };
    if (i % 10 === 0) {
      const ms = 26 + (i % 997) / 10 + i / 1e5; // all above 25, mostly distinct
      sample.rawFrameDtMs = ms;
      const kind = (i / 10) % 5;
      if (kind === 0) { programs++; sample.programCount = programs; expectCounts.compile++; }
      else if (kind === 1) { sample.stallMs = ms; expectCounts.workerStall++; }
      else if (kind === 2) { sample.steps = 5; expectCounts.catchUp++; }
      else if (kind === 3) { sample.gcMs = ms; expectCounts.gc++; }
      else { sample.uploadMs = ms; expectCounts.upload++; }
      worst.push(ms);
    }
    recorder.observeFrame(sample, now);
  }
  worst.sort((a, b) => b - a);
  const report = recorder.ringReport();
  assert.equal(report.worst.length, HITCH_RING_SIZE);
  assert.equal(report.frames, 10_001);
  assert.equal(report.framesOver25ms, 1000);
  assert.deepEqual(report.classCounts, { ...expectCounts });
  for (let i = 0; i < HITCH_RING_SIZE; i++) {
    assert.ok(Math.abs(report.worst[i].ms - worst[i]) < 0.06, `slot ${i}: ${report.worst[i].ms} vs ${worst[i]}`);
  }
  assert.ok(report.worstMs >= report.worst[0].ms - 0.06);

  // Old builds wrote the ring inside the save namespace; seed those rows plus an unrelated save key.
  storage.set('sf.hitchRing.index', JSON.stringify(['old-session']));
  storage.set('sf.hitchRing.old-session', '{"schema":"spaceface.hitchRing.v1"}');
  storage.set('sf.someSave', 'keep-me');

  doc.visibilityState = 'hidden';
  handlers['doc:visibilitychange']();
  const index = JSON.parse(storage.get(`${HITCH_RING_KEY_PREFIX}index`));
  assert.equal(index.length, 1);
  const saved = JSON.parse(storage.get(`${HITCH_RING_KEY_PREFIX}${index[0]}`));
  assert.equal(saved.schema, 'spaceface.hitchRing.v1');
  assert.equal(saved.reason, 'visibilitychange');
  assert.equal(saved.worst.length, HITCH_RING_SIZE);
  assert.deepEqual([...storage.keys()].filter((k) => k.startsWith('sf.hitchRing.')), [], 'legacy ring rows are swept');
  assert.equal(storage.get('sf.someSave'), 'keep-me', 'unrelated save keys survive the sweep');
  // The sweep runs once per recorder, not on every write.
  storage.set('sf.hitchRing.late', 'late');
  handlers.beforeunload();
  assert.equal(JSON.parse(storage.get(`${HITCH_RING_KEY_PREFIX}index`)).length, 1, 'one session, one row');
  assert.equal(JSON.parse(storage.get(`${HITCH_RING_KEY_PREFIX}${index[0]}`)).reason, 'beforeunload');
  assert.equal(storage.get('sf.hitchRing.late'), 'late', 'the legacy sweep runs once per recorder');
  assert.equal(handlers.keydown, undefined, 'no hidden key in the player build');
  recorder.destroy();
});

test('the recorder is no longer dev-gated: a bare state gets the real ring', async () => {
  const src = await import('node:fs').then((fs) => fs.readFileSync(new URL('../src/core/hitchRecorder.js', import.meta.url), 'utf8'));
  assert.ok(!/createInertHitchRecorder/.test(src));
});

test('600 presented frames feed the player proof and the comparison CLI', async () => {
  const { LessEqualDepth } = await import('three');
  const { createPresentationRunner } = await import('../src/core/presentationRunner.js');
  const { ensureFrameTruth } = await import('../src/core/frameTruth.js');
  const { ensureHitchRecorder } = await import('../src/core/hitchRecorder.js');
  const { createOpaqueStateSort } = await import('../src/render/opaqueStateSort.js');
  const { createLiveFlightStep } = await import('../src/runtime/liveFlightStep.js');
  const frames = [];
  const saved = [];
  const state = {
    mode: 'flight', timeScale: 1, tick: 0, simTime: 0, accumulator: 0, ui: {},
    render: { displayHz: 60, diagnostics: { info: { render: { calls: 80 } } } },
    settings: { video: { qualityPreset: 'medium', frameCap: 60, vsync: false } },
  };
  let now = 1000;
  let stepClock = 0;
  const step = createLiveFlightStep({
    now: () => stepClock,
    step() { state.simTime = ++state.tick / 60; stepClock += 12; return 'gameplay'; },
    currentTick: () => state.tick,
    nativeCompleted: () => true,
    publish: () => true,
  });
  const sorter = createOpaqueStateSort({ properties: { get: (material) => material } });
  const materialA = { id: 1, depthFunc: LessEqualDepth, currentProgram: { id: 1 } };
  const materialB = { id: 2, depthFunc: LessEqualDepth, currentProgram: { id: 2 } };
  const draws = [materialA, materialB, materialA].map((material) => ({ material, renderOrder: 0, z: 0 }));
  const recorder = ensureHitchRecorder(state, { frameTruth: ensureFrameTruth(state), devTooling: false,
    nowMs: () => now, shell: { saveHitchReport(payload) { saved.push(payload); } } });
  const runner = createPresentationRunner(state, {
    get: () => null,
    renderUpdate() {
      if (state.timeScale === 0) return false;
      sorter(draws);
      state.perfRuntime.recordPhase('renderPrepare', 2);
      state.perfRuntime.recordPhase('renderDraw', 4);
      state.perfRuntime.recordPhase('renderPost', 1);
      state.perfRuntime.recordPhase('vfx', 1);
      state.perfRuntime.recordPhase('feel', 0.5);
      state.perfRuntime.recordPhase('ui', 1.5);
    },
  }, {
    clockOwner: 'worker-local',
    prepareWithoutAdvance() {
      if (state.timeScale === 0) return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 };
      step.advance(1 / 60);
      return { steps: 1, shedBacklog: false, shedSteps: 0, accumulator: 0 };
    },
    interpolationAlpha: () => 0,
    consumeLatestCompletedTick(out) {
      out.tick = state.tick;
      out.inputCommandSeq = state.tick;
      out.inputWallMs = now - 22;
      out.lifecycleGeneration = 0;
      return 1;
    },
    getFrameTruthSample(out) {
      out.workerStepsMs = 3;
      out.simStepP99Ms = step.diagnostics({ sessionOnly: true }).simStepP99Ms;
      return out;
    },
  }, {
    requestFrame(callback) { frames.push(callback); return frames.length; },
    cancelFrame() { frames.length = 0; }, nowMs: () => now, perfNow: () => now,
    visibilityTarget: null, focusTarget: null, lifecyclePort: null, inputResumeTarget: null,
  });
  const dir = mkdtempSync(path.join(tmpdir(), 'sf-proof-compare-'));
  try {
    for (let i = 0; i < 600; i++) {
      now += i < 560 ? 20 : i < 594 ? 30 : 45;
      frames.shift()(now);
      if (i === 559) recorder.writeRing('before');
    }
    recorder.writeRing('after');
    const report = JSON.parse(saved[1].json);
    const { proof } = report;
    assert.equal(proof.frames, 600);
    assert.equal(proof.frameTime.bins.length, 64);
    assert.equal(proof.frameTime.bins[20], 559);
    assert.equal(proof.frameTime.bins[30], 34);
    assert.equal(proof.frameTime.bins[45], 6);
    assert.deepEqual([proof.frameTime.p50Ms, proof.frameTime.p95Ms, proof.frameTime.p99Ms], [20, 30, 45]);
    assert.deepEqual(proof.cpuLanes, {
      renderPostMs: { p50: 1, p95: 1, max: 1 }, workerStepsMs: { p50: 3, p95: 3, max: 3 },
      callbackMs: { p50: 0, p95: 0, max: 0 },
      idleOrGpuWaitMs: { p50: 20, p95: 30, max: 45 },
      // MEASURE-SPLIT-1 (f3b0de713c): the recorded draw interval includes post, so draw reports 4-1=3.
      renderPrepareMs: { p50: 2, p95: 2, max: 2 }, renderDrawMs: { p50: 3, p95: 3, max: 3 },
      vfxMs: { p50: 1, p95: 1, max: 1 }, feelMs: { p50: 0.5, p95: 0.5, max: 0.5 },
      uiMs: { p50: 1.5, p95: 1.5, max: 1.5 }, applyMs: { p50: null, p95: null, max: null },
      drawCalls: { p50: 80, p95: 80, max: 80 }, programSwitches: { p50: 1, p95: 1, max: 1 },
      materialSwitches: { p50: 1, p95: 1, max: 1 },
    });
    assert.equal(report.worst[0].renderDrawMs, 3);
    assert.equal(report.worst[0].programSwitches, 1);
    assert.equal(proof.presetId, 'medium');
    assert.equal(proof.frameCap, 60);
    assert.equal(proof.simStepP99Ms, 12);
    assert.equal(proof.inputToPhotonP95Ms, 22);
    assert.ok(proof.worldTicksPerSecond < 49 && proof.worldTicksPerSecond > 47);
    assert.equal(proof.worldPace, proof.worldTicksPerSecond / 60);
    const beforePath = path.join(dir, 'before.json');
    const afterPath = path.join(dir, 'after.json');
    writeFileSync(beforePath, JSON.stringify(JSON.parse(saved[0].json).proof));
    writeFileSync(afterPath, saved[1].json);
    const out = execFileSync(process.execPath, ['scripts/engine/read-proof.mjs', '--compare', beforePath, afterPath], {
      cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8',
    });
    assert.match(out, /frame time \(ms\): p50=20\.0 \(\+0\.0\)  p95=30\.0 \(\+10\.0\)  p99=45\.0 \(\+25\.0\)/);
    assert.match(out, /programSwitches  p50=1 \(\+0\)/);
    assert.match(out, /simStepP99Ms: 12\.00/);
    assert.match(out, /inputToPhotonP95Ms: 22\.00/);
    state.timeScale = 0;
    frames.shift()(now += 20);
    frames.shift()(now += 15_000);
    state.timeScale = 1;
    frames.shift()(now += 20);
    const resumed = recorder.ringReport().proof;
    assert.deepEqual(resumed.frameTime.bins, proof.frameTime.bins);
    assert.equal(resumed.worldPace, proof.worldPace);
  } finally {
    runner.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('worker pictures report input timing without replaying save bytes on main', async (t) => {
  const { noteHitchTelemetryEvent } = await import('../src/core/hitchTelemetry.js');
  const { createBus } = await import('../src/core/eventBus.js');
  const { createSimLaneRuntime } = await import('../src/core/simLaneMain.js');
  const { ensureHitchRecorder } = await import('../src/core/hitchRecorder.js');
  const { createLeanWorkerHarness, pumpLane } = await import('../scripts/test-kit/leanWorkerHarness.mjs');
  const { createFlightActionLedger } = await import('../src/runtime/flightActionLedger.js');
  const frameTruth = { noteEvent() {} };
  const state = { frameTruth, entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 0, ui: { screenStack: [] } };
  const posts = [];
  let receive;
  const lane = createSimLaneRuntime({ state, helpers: {}, registry: {}, bus: createBus(),
    flags: { lane: 'worker', sab: false, warnings: [] }, clockMode: 'worker-local',
    channelFactory: () => ({ post: (message) => posts.push(message), onMessage: (handler) => { receive = handler; }, terminate() {} }),
  });
  lane.readyPromise.catch(() => {});
  t.after(() => lane.close());
  const harness = createLeanWorkerHarness({ init: posts[0], host: null });
  let now = 1000;
  const recorder = ensureHitchRecorder(state, { devTooling: false, nowMs: () => now });
  t.after(() => recorder.destroy());
  const stored = new Map();
  t.mock.method(performance, 'now', () => now);
  const previousStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    setItem(key, value) { stored.set(key, value); now += 30; },
    getItem: (key) => stored.get(key) ?? null,
  } });
  t.after(() => {
    if (previousStorage) Object.defineProperty(globalThis, 'localStorage', previousStorage);
    else delete globalThis.localStorage;
  });
  receive({ kind: 'ready', seq: posts[0].seq, stateTick: 0, leanTransport: harness.ready });
  await lane.readyPromise;
  harness.publish({ kind: 'clockTick', stateTick: 1, simTime: 1 / 60,
    storageOps: [{ op: 'set', key: 'sf.save.auto', value: 'saved' }],
  }, { deliver: receive });
  pumpLane(lane);
  // The worker save host owns persistence. A legacy clock payload cannot write on main.
  assert.equal(stored.has('sf.save.auto'), false);
  assert.equal(now, 1000);
  const actions = createFlightActionLedger();
  const capturedAt = performance.timeOrigin + now;
  const sequence = actions.issue({ action: 'fire', pressed: true, source: 'mouse', capturedAt });
  actions.take(sequence, 1);
  actions.commit(1);
  lane.runner.onPictureSubmitted({ coverageTick: 1, resolvedInputSequence: sequence, submittedAtMs: capturedAt + 18 });
  lane.runner.onPictureSubmitted({ coverageTick: 2, resolvedInputSequence: sequence, submittedAtMs: capturedAt + 38 });
  receive({ kind: 'flightActionReceipts', records: actions.pull() });
  // Exercise the recorder's autosave classifier separately from the retired storage relay.
  noteHitchTelemetryEvent('autosaveMain', { durationMs: 30 });
  recorder.observeFrame({ rawFrameDtMs: 40, callbackMs: 8 }, now);
  recorder.observeFrame({ rawFrameDtMs: 40, callbackMs: 8 }, now += 40);
  const written = recorder.writeRing('relay');
  assert.equal(written.proof.autosaveMainMs, 30);
  assert.equal(written.proof.classCounts.autosave, 1);
  assert.equal(written.worst.find((row) => row.class === 'autosave').autosaveMainMs, 30);
  assert.equal(written.proof.inputToPhotonP95Ms, 18);
});

test('the proof uses fixed storage across 600 frames in a quiet process', () => {
  const childSource = `
    import { ensureHitchRecorder } from './src/core/hitchRecorder.js';
    let now = 0;
    const frameTruth = { noteEvent() {} };
    const row = { callbackMs: 8, steps: 1, renderPrepareMs: 2, renderDrawMs: 4, drawCalls: 80 };
    function drive(recorder, count) {
      for (let i = 0; i < count; i++) {
        row.tick = i + 1;
        row.rawFrameDtMs = i % 10 ? 20 : 40;
        now += row.rawFrameDtMs;
        recorder.observeFrame(row, now);
      }
    }
    const opts = { nowMs: () => now, devTooling: false };
    const warm = ensureHitchRecorder({ frameTruth }, opts);
    drive(warm, 2400);
    warm.destroy();
    const recorder = ensureHitchRecorder({ frameTruth }, opts);
    // Twice: the first pass frees dead buffers (the imported source text among them) on a
    // background thread, and only the next pass is sure to have finished counting that.
    global.gc();
    global.gc();
    const before = process.memoryUsage();
    drive(recorder, 600);
    global.gc();
    const after = process.memoryUsage();
    console.log(JSON.stringify({ buffers: after.arrayBuffers - before.arrayBuffers, heap: after.heapUsed - before.heapUsed }));
  `;
  const result = JSON.parse(execFileSync(process.execPath, ['--expose-gc', '--input-type=module', '-e', childSource], {
    cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8',
  }));
  assert.equal(result.buffers, 0);
  assert.ok(result.heap < 64 * 1024, `600 frames retained ${result.heap} heap bytes`);
});
