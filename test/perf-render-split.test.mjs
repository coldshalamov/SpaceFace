// MEASURE-SPLIT-1 — render split (fix 3) and slow-apply export (fix 9).
// Focused tests: split present + sums to renderMs within 0.5 ms, caller-owned
// scratch reused (no per-frame allocation), post refined only from the existing
// recordRenderWork hook, splits do not double-count into frameAccountedMs, and
// the lane exports the per-reply apply split + names slow applies >10 ms.
import assert from 'node:assert/strict';
import test from 'node:test';

import { ensurePerfRuntime } from '../src/core/perfRuntime.js';
import { runRenderUpdatePhase } from '../src/core/renderUpdatePhase.js';
import { ensureFrameTruth } from '../src/core/frameTruth.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';

function frameWithPerf() {
  const state = {};
  const perf = ensurePerfRuntime(state);
  perf.beginFrame(1 / 30, null, null, 1 / 30);
  return perf;
}

test('readFrameSample reports prepare/draw/post that sum to renderMs within 0.5 ms', () => {
  const perf = frameWithPerf();
  perf.recordPhase('render', 12);
  perf.recordPhase('renderPrepare', 4);
  perf.recordPhase('renderDraw', 8);
  perf.recordPhase('renderPost', 0);
  const out = {};
  const returned = perf.readFrameSample(out);
  assert.equal(returned, out, 'caller-owned scratch is reused, not re-allocated');
  assert.equal(out.renderMs, 12);
  assert.equal(out.renderPrepareMs, 4);
  assert.equal(out.renderDrawMs, 8);
  assert.equal(out.renderPostMs, 0);
  const sum = out.renderPrepareMs + out.renderDrawMs + out.renderPostMs;
  assert.ok(Math.abs(sum - out.renderMs) <= 0.5, `split sum ${sum} must match render ${out.renderMs}`);
  // The breakdown rides getReport too (a zero post still samples once).
  const report = perf.getReport();
  assert.equal(report.phases.renderPrepare.samples, 1);
  assert.equal(report.phases.renderDraw.samples, 1);
  assert.equal(report.phases.renderPost.samples, 1);
});

test('render splits do not double-count into frameAccountedMs (untracked stays honest)', () => {
  const perf = frameWithPerf();
  perf.recordPhase('render', 12);
  perf.recordPhase('renderPrepare', 4);
  perf.recordPhase('renderDraw', 7);
  perf.recordPhase('renderPost', 1);
  perf.recordFrameCallback(33);
  const out = {};
  perf.readFrameSample(out);
  assert.equal(out.untrackedMs, 21, `untracked must be 33-12=21, got ${out.untrackedMs}`);
});

test('post is refined from recordRenderWork only; bloomScene stays in draw', () => {
  const perf = frameWithPerf();
  perf.setRenderWorkEnabled(true);
  perf.recordPhase('render', 15);
  perf.recordPhase('renderPrepare', 5);
  perf.recordPhase('renderDraw', 10);
  perf.recordPhase('renderPost', 0);
  perf.recordRenderWork('bloomDownsample', 2);
  perf.recordRenderWork('bloomComposite', 3);
  perf.recordRenderWork('bloomScene', 4); // scene draw, not post
  perf.recordRenderWork('nocturneAtmosphere', 0); // zero contributes nothing
  const out = {};
  perf.readFrameSample(out);
  assert.equal(out.renderPrepareMs, 5);
  assert.equal(out.renderPostMs, 5, 'downsample + composite = post');
  assert.equal(out.renderDrawMs, 5, 'draw is the draw interval minus post');
  assert.equal(out.renderMs, 15);
  assert.equal(out.renderPrepareMs + out.renderDrawMs + out.renderPostMs, 15);
  // A post larger than the draw interval clamps; the split still sums.
  perf.setRenderWorkEnabled(false);
  const perf2 = frameWithPerf();
  perf2.setRenderWorkEnabled(true);
  perf2.recordPhase('render', 10);
  perf2.recordPhase('renderPrepare', 2);
  perf2.recordPhase('renderDraw', 6);
  perf2.recordPhase('renderPost', 0);
  perf2.recordRenderWork('bloomComposite', 50);
  const out2 = {};
  perf2.readFrameSample(out2);
  assert.equal(out2.renderPostMs, 6, 'post clamps to the draw interval');
  assert.equal(out2.renderDrawMs, 0);
  assert.equal(out2.renderPrepareMs + out2.renderDrawMs + out2.renderPostMs, 8);
  // With render-work off, post is 0 and draw is the whole interval.
  const perf3 = frameWithPerf();
  perf3.recordPhase('render', 10);
  perf3.recordPhase('renderPrepare', 2);
  perf3.recordPhase('renderDraw', 8);
  perf3.recordPhase('renderPost', 0);
  const out3 = {};
  perf3.readFrameSample(out3);
  assert.equal(out3.renderPostMs, 0);
  assert.equal(out3.renderDrawMs, 8);
  perf.setRenderWorkEnabled(false);
  perf2.setRenderWorkEnabled(false);
});

test('reset clears the split and a fresh frame starts at zero', () => {
  const perf = frameWithPerf();
  perf.recordPhase('render', 9);
  perf.recordPhase('renderPrepare', 3);
  perf.recordPhase('renderDraw', 6);
  perf.reset();
  const out = {};
  perf.readFrameSample(out);
  assert.equal(out.renderMs, 0);
  assert.equal(out.renderPrepareMs, 0);
  assert.equal(out.renderDrawMs, 0);
  assert.equal(out.renderPostMs, 0);
  perf.beginFrame(1 / 30, null, null, 1 / 30);
  const out2 = {};
  perf.readFrameSample(out2);
  assert.equal(out2.renderPrepareMs, 0);
  assert.equal(out2.renderPostMs, 0);
});

test('renderUpdatePhase records prepare and draw intervals that sum to render', () => {
  let now = 0;
  const clock = () => now;
  const calls = [];
  const records = [];
  const ctx = {
    render: {
      prepareFrame() { calls.push('prepare'); now += 4; return true; },
      drawPreparedFrame() { calls.push('draw'); now += 6; return true; },
    },
    vfx: { update() { calls.push('vfx'); now += 1; } },
    feel: { frame() { calls.push('feel'); } },
    ui: { frame() { calls.push('ui'); } },
    state: { ui: { docked: false } },
  };
  const accepted = runRenderUpdatePhase({
    ...ctx,
    alpha: 1,
    frameDt: 1 / 60,
    recordPhase: (name, ms) => { records.push([name, ms]); },
    now: clock,
  });
  assert.equal(accepted, true);
  assert.deepEqual(calls, ['prepare', 'vfx', 'draw', 'feel', 'ui']);
  const byName = new Map(records);
  assert.equal(byName.get('render'), 10, 'render total unchanged');
  assert.equal(byName.get('renderPrepare'), 4);
  assert.equal(byName.get('renderDraw'), 6);
  assert.equal(byName.get('renderPost'), 0);
  // FEEDBACK: prepare + draw + post must equal render within 0.5 ms.
  const sum = byName.get('renderPrepare') + byName.get('renderDraw') + byName.get('renderPost');
  assert.ok(Math.abs(sum - byName.get('render')) <= 0.5, `sum ${sum} vs render ${byName.get('render')}`);
});

test('frame truth carries the split as columns', () => {
  const recorder = ensureFrameTruth({});
  recorder.ingestFrame({
    frameDtMs: 33.3, rawFrameDtMs: 33.3, callbackMs: 20, presentMs: 16,
    renderMs: 12, renderPrepareMs: 4, renderDrawMs: 7, renderPostMs: 1,
    playerRow: { pos: { x: 0, z: 0 }, vx: 0, vz: 0 },
  });
  const trace = recorder.exportJSON({ download: false });
  assert.ok(Object.hasOwn(trace.columns, 'renderPrepareMs'), 'prepare column exists');
  assert.ok(Object.hasOwn(trace.columns, 'renderDrawMs'), 'draw column exists');
  assert.ok(Object.hasOwn(trace.columns, 'renderPostMs'), 'post column exists');
  assert.equal(trace.columns.renderMs.at(-1), 12);
  assert.equal(trace.columns.renderPrepareMs.at(-1), 4);
  assert.equal(trace.columns.renderDrawMs.at(-1), 7);
  assert.equal(trace.columns.renderPostMs.at(-1), 1);
});

// --- fix 9: lane export ------------------------------------------------------

function makeLane(t) {
  const posts = [];
  let receive = null;
  const state = {
    entities: new Map(),
    entityList: [],
    settings: { controls: { mouse: {} } }, mode: 'flight',
    render: {},
    meta: { seed: 1 }, input: {}, ui: { screenStack: [] },
    tick: 0, simTime: 0, accumulator: 0, timeScale: 1, world: {},
  };
  const bus = createBus();
  const lane = createSimLaneRuntime({
    state, registry: {}, bus,
    flags: { lane: 'worker', warnings: [], sab: false, sabEnvelope: false },
    clockMode: 'worker-local',
    channelFactory: () => ({
      terminate() {},
      post(msg) { posts.push(msg); },
      onMessage(h) { receive = h; },
    }),
  });
  t.after(() => {
    try { lane.close(); } catch (_) { /* teardown is best-effort */ }
  });
  receive({ kind: 'ready', seq: posts[0].seq });
  const pump = () => lane.runner.prepareWithoutAdvance();
  const finish = () => {
    let guard = 0;
    while (lane.getDiagnostics().replySlices.open && guard++ < 4000) pump();
  };
  return { posts, lane, state, bus, pump, finish, receive: (msg) => receive(msg) };
}

const clockReply = (seq, extra = {}) => ({
  kind: 'clockTick', clockSequence: seq, lifecycleGeneration: 0,
  stateTick: seq, simTime: seq / 60, journalStart: 0, journalEnd: 0,
  pack: { count: 0, start: 0, end: 0 },
  ...extra,
});

test('lane exports the per-reply apply split and names every >10 ms slow apply', (t) => {
  const h = makeLane(t);
  const spun = { n: 0 };
  h.bus.on('slow:probe', () => {
    spun.n++;
    // A 15 ms listener: past the 10 ms capture and the 8 ms slow-event line.
    const start = performance.now();
    while (performance.now() - start < 15) { /* spin */ }
  });
  h.receive(clockReply(1, { events: [{ t: 'slow:probe', m: 'flight', p: {} }] }));
  h.pump();
  h.finish();
  assert.equal(spun.n, 1, 'the slow listener actually ran');
  const diag = h.lane.getDiagnostics();
  assert.ok(Number.isFinite(diag.workerApplyMs), 'apply ms present');
  assert.ok(diag.workerApplyMs > 10, `apply must exceed 10 ms, got ${diag.workerApplyMs}`);
  assert.equal(diag.workerSlowApplies.length, 1, 'the >10 ms apply is captured in the ring');
  const slow = diag.workerSlowApplies[0];
  assert.ok(slow.applyMs > 10, 'ring entry names its apply ms');
  assert.equal(slow.eventTypes['slow:probe'], 1, 'ring entry names the event type');
  assert.equal(slow.eventCount, 1);
  assert.ok(diag.workerSlowEvents.some((e) => e.t === 'slow:probe'), 'the slow listener is named');
  assert.equal(diag.workerApplyOver100, 0, 'the 100 ms counter keeps its meaning');
  // Per-reply split rides getDiagnostics work and getFrameTruthSample scratch.
  const work = diag.workerLastReplyWork;
  assert.ok(Number.isFinite(work.applyFoldMs), 'applyFoldMs present');
  assert.ok(Number.isFinite(work.applyReconcileMs), 'applyReconcileMs present');
  assert.ok(Number.isFinite(work.applyEventsMs), 'applyEventsMs present');
  const out = {};
  const returned = h.lane.runner.getFrameTruthSample(out);
  assert.equal(returned, out, 'frame-truth scratch is reused');
  assert.equal(out.applyFoldMs, work.applyFoldMs);
  assert.equal(out.applyReconcileMs, work.applyReconcileMs);
  assert.equal(out.applyEventsMs, work.applyEventsMs);
  assert.equal(out.applyMs, diag.workerApplyMs);
});
