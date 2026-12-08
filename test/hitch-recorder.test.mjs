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
    noteEvent(kind, detail) { this.events.push({ kind, ...detail }); },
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
  recorder.noteRingIngestCost(0.01);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(saved.length, 0, '749ms does not trigger');

  now += 16;
  recorder.observeFrame({ rawFrameDtMs: HITCH_TRIGGER_MS, callbackMs: 10, wallMs: 2 });
  recorder.noteRingIngestCost(0.01);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(saved.length, 1, '750ms triggers exactly once');
  const report = JSON.parse(saved[0].json);
  assert.equal(report.schema, 'spaceface.hitchReport.v1');
  assert.equal(report.reason, 'auto-frame-over-750ms');
  assert.ok(report.recorderCost.framesMeasured >= 2);

  now += 1000;
  recorder.observeFrame({ rawFrameDtMs: 1200, callbackMs: 20, wallMs: 3 });
  recorder.noteRingIngestCost(0.01);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(saved.length, 1, 'the automatic save is rate-limited');

  now += HITCH_AUTOSAVE_RATE_LIMIT_MS + 1;
  recorder.observeFrame({ rawFrameDtMs: 900, callbackMs: 20, wallMs: 4 });
  recorder.noteRingIngestCost(0.01);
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
  const expectCounts = { other: 0, compile: 0, upload: 0, gc: 0, catchUp: 0, workerStall: 0 };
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
