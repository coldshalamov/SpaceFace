import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { ensureHitchRecorder } from '../src/core/hitchRecorder.js';
import { ensurePerfRuntime } from '../src/core/perfRuntime.js';
import { createGpuTimers } from '../src/render/gpuTimers.js';

const GRAPH_PASSES = [
  'graphShadow', 'graphScene', 'graphNormalShadow', 'graphNormal', 'graphAo',
  'graphAtmosphere', 'graphBloom', 'graphDistortion', 'graphComposite',
];
const BLOOM_PASSES = ['bloomScene', 'nocturneAtmosphere', 'bloomDownsample', 'weaponDistortion', 'bloomComposite'];
const GPU_FIELDS = ['gpuShadowMs', 'gpuWorldMs', 'gpuAoMs', 'gpuAtmoMs', 'gpuBloomMs', 'gpuCompositeMs', 'gpuTotalMs'];

function createDelayedTimerGl() {
  let active = null;
  let frame = 0;
  let disjoint = false;
  let allocated = 0;
  let elapsedNs = 0;
  const ext = {
    TIME_ELAPSED_EXT: 1,
    QUERY_RESULT_EXT: 2,
    QUERY_RESULT_AVAILABLE_EXT: 3,
    GPU_DISJOINT_EXT: 4,
    createQueryEXT() { allocated++; return { readyAt: 0, elapsedNs: 0 }; },
    deleteQueryEXT() {},
    beginQueryEXT(_target, query) {
      assert.equal(active, null);
      active = query;
    },
    endQueryEXT() {
      assert.notEqual(active, null);
      active.readyAt = frame + 3;
      active.elapsedNs = elapsedNs;
      active = null;
    },
    getQueryObjectEXT(query, pname) {
      if (pname === 3) return frame >= query.readyAt;
      assert.ok(frame >= query.readyAt, 'readback must never block for an unfinished query');
      return query.elapsedNs;
    },
  };
  return {
    gl: {
      getExtension(name) { return name === 'EXT_disjoint_timer_query' ? ext : null; },
      getParameter() { return disjoint; },
    },
    get allocated() { return allocated; },
    advance(nextFrame, invalid = false) { frame = nextFrame; disjoint = invalid; },
    setElapsedMs(ms) { elapsedNs = ms * 1_000_000; },
  };
}

function createFixture(fake, gl, shell = null, windowTarget = null) {
  const timers = createGpuTimers(gl);
  timers.setEnabled(true);
  const state = { frameTruth: {}, render: { gpuTimers: timers, gpu: { tier: 'integrated' } } };
  const perf = ensurePerfRuntime(state);
  const recorder = ensureHitchRecorder(state, { devTooling: false, nowMs: () => 0, shell, windowTarget });
  const origin = {};
  const sample = { callbackMs: 8 };
  let now = 0;

  function frame(tick, dt = 16, passes = GRAPH_PASSES, invalid = false) {
    fake.advance(tick, invalid);
    now += dt;
    perf.beginFrame(dt / 1000, now, now);
    if (passes) {
      perf.beginRenderFrame(tick);
      perf.readFrameIdentity(origin);
      timers.openGpuFrame(origin, tick === 190 ? 'station' : tick <= 37 ? 'swarm' : 'adventure');
      for (let i = 0; i < passes.length; i++) {
        fake.setElapsedMs(i + 1 + tick % 5);
        if (timers.begin(passes[i], origin)) timers.end();
      }
      timers.closeGpuFrame(true);
    }
    sample.tick = tick;
    sample.framePresented = Boolean(passes);
    sample.rawFrameDtMs = dt;
    sample.frameWallMs = now;
    sample.drawCalls = 100 + tick;
    sample.trianglesK = 20 + tick;
    sample.programCount = 11;
    recorder.observeFrame(sample, now);
  }

  return { frame, recorder, timers };
}

test('300 timed frames write exact delayed splits, legacy pass groups and missing rows', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'sf-gpu-frame-split-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const reportFile = path.join(dir, 'hitch-ring-synthetic.json');
  const win = new EventTarget();
  win.document = new EventTarget();
  const fake = createDelayedTimerGl();
  const { frame, recorder, timers } = createFixture(fake, fake.gl, {
    saveHitchReport({ json }) { writeFileSync(reportFile, json); return { ok: true }; },
  }, win);
  t.after(() => { recorder.destroy(); timers.dispose(); });
  for (let tick = 1; tick <= 300; tick++) {
    const dt = tick === 37 ? 75 : tick === 100 ? 50 : tick === 190 || tick === 200 ? 40 : tick === 300 ? 39 : 16;
    frame(tick, dt, tick === 190 ? BLOOM_PASSES : tick === 200 ? null : GRAPH_PASSES, tick === 101);
    if (tick === 37) assert.equal(timers.splitForSeq(37), null);
    if (tick === 40) assert.deepEqual(Array.from(timers.splitForSeq(37)), [8, 4, 13, 8, 9, 21, 63]);
  }

  const split = (row) => GPU_FIELDS.map((key) => row[key]);
  win.document.visibilityState = 'hidden';
  win.document.dispatchEvent(new Event('visibilitychange'));
  const hidden = JSON.parse(readFileSync(reportFile, 'utf8'));
  assert.equal(hidden.reason, 'visibilitychange');
  assert.equal(hidden.frames, 300);
  assert.equal(hidden.gpu.vendorTier, 'integrated');
  // Results return three frames later, after the picture has already changed.
  assert.equal(hidden.gpu.byMode.swarm.total.samples, 37);
  assert.deepEqual(hidden.gpu.byMode.station.total, { samples: 1, p50: 15, p95: 15, p99: 15 });
  assert.ok(hidden.gpu.byMode.adventure.world.samples > 100);
  assert.deepEqual(hidden.worst.map((row) => row.tick), [37, 100, 190, 200, 300]);
  assert.deepEqual(hidden.worst.map(split), [
    [8, 4, 13, 8, 9, 21, 63],
    [-1, -1, -1, -1, -1, -1, -1],
    [-1, 1, -1, 2, 3, 9, 15],
    [-1, -1, -1, -1, -1, -1, -1],
    [-1, -1, -1, -1, -1, -1, -1],
  ]);
  assert.deepEqual(hidden.worst.map(({ drawCalls, triangles, programs }) => [drawCalls, triangles, programs]), [
    [137, 57, 11], [200, 120, 11], [290, 210, 11], [0, 0, 11], [400, 320, 11],
  ]);
  assert.equal(timers.splitForSeq(37), null, 'old completions are evicted from the 16-row timer ring');

  fake.advance(303);
  win.dispatchEvent(new Event('beforeunload'));
  const json = readFileSync(reportFile, 'utf8');
  const report = JSON.parse(json);
  assert.equal(report.reason, 'beforeunload');
  assert.deepEqual(split(report.worst.at(-1)), [4, 2, 9, 6, 7, 17, 45]);
  assert.deepEqual(report.proof.gpu, report.gpu);
  assert.equal(report.gpu.status, 'disjoint');
  assert.equal(report.gpu.passes.total.samples, 296);
  assert.equal(report.gpu.passes.total.max, 81);
  assert.ok(report.gpu.passes.world.avg > 1);
  const cli = execFileSync(process.execPath, ['scripts/engine/read-proof.mjs', reportFile], { encoding: 'utf8' });
  assert.match(cli, /GPU timers disjoint {2}vendor tier integrated/);
  assert.match(cli, /gpuWorldMs=4\.00/);
  assert.match(cli, /draws=137 {2}triangles=57k {2}programs=11/);
  if (process.env.SPACEFACE_GPU_SPLIT_TEST_REPORT) writeFileSync(process.env.SPACEFACE_GPU_SPLIT_TEST_REPORT, json);
});

test('an unsupported context writes unavailable without touching driver query objects', () => {
  const fake = createDelayedTimerGl();
  const { frame, recorder, timers } = createFixture(fake, { getExtension() { return null; } });
  frame(1, 55);
  const report = recorder.ringReport();
  assert.equal(timers.enabled, false);
  assert.equal(fake.allocated, 0);
  assert.equal(report.gpu.status, 'unavailable');
  assert.deepEqual(GPU_FIELDS.map((key) => report.worst[0][key]), Array(7).fill(-1));
  assert.equal(report.worst[0].drawCalls, 101);
  recorder.destroy();
});

test('600 steady frames reuse the driver pool and retain zero additional array-buffer bytes', (t) => {
  const childSource = `
    import assert from 'node:assert/strict';
    import { ensureHitchRecorder } from './src/core/hitchRecorder.js';
    import { ensurePerfRuntime } from './src/core/perfRuntime.js';
    import { createGpuTimers } from './src/render/gpuTimers.js';
    const GRAPH_PASSES = ${JSON.stringify(GRAPH_PASSES)};
    ${createDelayedTimerGl.toString()}
    ${createFixture.toString()}
    const fake = createDelayedTimerGl();
    const { frame } = createFixture(fake, fake.gl);
    function drive(first, count) {
      for (let i = first; i < first + count; i++) frame(i, i % 10 ? 16 : 40);
    }
    drive(1, 2400);
    const queries = fake.allocated;
    global.gc();
    const before = process.memoryUsage();
    drive(2401, 600);
    global.gc();
    const after = process.memoryUsage();
    console.log(JSON.stringify({ queries, newQueries: fake.allocated - queries,
      buffers: after.arrayBuffers - before.arrayBuffers, heap: after.heapUsed - before.heapUsed }));
  `;
  const result = JSON.parse(execFileSync(process.execPath, ['--expose-gc', '--input-type=module', '-e', childSource], {
    cwd: path.resolve(import.meta.dirname, '..'), encoding: 'utf8',
  }));
  assert.equal(result.queries, GRAPH_PASSES.length * 3);
  assert.equal(result.newQueries, 0);
  assert.ok(result.buffers <= 0, `600 frames retained ${result.buffers} new array-buffer bytes`);
  assert.ok(result.heap < 64 * 1024, `600 frames retained ${result.heap} heap bytes`);
  t.diagnostic(`${result.newQueries} new driver queries, ${Math.max(0, result.buffers)} bytes of array-buffer growth, ${result.heap} bytes net heap change`);
});
