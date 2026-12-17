// FND-TIME-21: one fixed-capacity numeric frame history in the presentation host, published
// only while a diagnostic subscribes. Readers (hitch dev detail, frame-rate log, pose age,
// runtime witness) consume those rows from their own cursors; gameplay and frame selection
// never wait for a reader. This file pins the ring contract the packet named: held vs distinct
// pictures, cap skips, overflow, and readers enabled / disabled / absent with no effect on
// world progress.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the ring writes nothing while no diagnostic subscribes, and stops when the last leaves', async () => {
  const { createFrameSampleRing } = await import('../src/core/presentationRunner.js');
  const ring = createFrameSampleRing(8);
  assert.equal(ring.active, false);
  assert.equal(ring.push({ wallMs: 1 }), false, 'absent readers: no row is stored');
  assert.equal(ring.seq, 0);
  assert.equal(ring.count, 0);

  let pumped = 0;
  const off = ring.subscribe(() => { pumped++; });
  assert.equal(ring.active, true);
  assert.equal(ring.push({ wallMs: 10, presented: 1, live: 1 }), true);
  assert.equal(ring.push({ wallMs: 26 }), true);
  assert.equal(ring.seq, 2);
  ring.pump();
  assert.equal(pumped, 1);

  off();
  off(); // unsubscribe is idempotent
  assert.equal(ring.active, false);
  assert.equal(ring.push({ wallMs: 99 }), false, 'disabled readers: publishing stops again');
  assert.equal(ring.seq, 2, 'the sequence does not advance while unsubscribed');
});

test('readSince reports overflow skips and wraps by sequence', async () => {
  const { createFrameSampleRing } = await import('../src/core/presentationRunner.js');
  const ring = createFrameSampleRing(8);
  const off = ring.subscribe(() => {});
  for (let i = 0; i < 20; i++) ring.push({ wallMs: i * 16, presented: 1 });
  const seen = [];
  const { cursor, skipped } = ring.readSince(0, (_ring, index, seq) => {
    seen.push([seq, _ring.columns.wallMs[index]]);
  });
  assert.equal(skipped, 12, 'a cursor behind the wrap hears exactly how many rows it lost');
  assert.equal(cursor, 20);
  assert.deepEqual(seen, Array.from({ length: 8 }, (_, i) => [12 + i, (12 + i) * 16]),
    'the surviving rows arrive in order after the wrap');
  const again = ring.readSince(cursor, () => assert.fail('no new rows to visit'));
  assert.equal(again.skipped, 0);
  off();
});

test('pump isolates a throwing reader from the frame and from other readers', async () => {
  const { createFrameSampleRing } = await import('../src/core/presentationRunner.js');
  const ring = createFrameSampleRing(4);
  ring.subscribe(() => { throw new Error('reader bug'); });
  let good = 0;
  ring.subscribe(() => { good++; });
  ring.push({ wallMs: 1 });
  assert.doesNotThrow(() => ring.pump());
  assert.equal(good, 1, 'the healthy reader still runs');
});

test('held and distinct accounting: every presented row is exactly one of them', async () => {
  const { createFrameSampleRing } = await import('../src/core/presentationRunner.js');
  const ring = createFrameSampleRing(64);
  ring.subscribe(() => {});
  // presented+distinct, presented+held (same moment again), cap-skip (not presented), presented+distinct.
  ring.push({ wallMs: 0, presented: 1, distinct: 1, live: 1 });
  ring.push({ wallMs: 16, presented: 1, distinct: 0, live: 1 });
  ring.push({ wallMs: 33, presented: 0, distinct: 0, capSkip: 1, live: 1 });
  ring.push({ wallMs: 50, presented: 1, distinct: 1, live: 1 });
  let presented = 0, distinct = 0, held = 0, capSkips = 0;
  ring.readSince(0, (_ring, i) => {
    if (_ring.columns.presented[i] === 1) {
      presented++;
      if (_ring.columns.distinct[i] === 1) distinct++; else held++;
    }
    if (_ring.columns.capSkip[i] === 1) capSkips++;
  });
  assert.equal(presented, 3);
  assert.equal(distinct + held, presented, 'held + distinct partitions the presented pictures');
  assert.equal(held, 1);
  assert.equal(capSkips, 1, 'a cap skip is a row with no picture, not a missing row');
});

function runnerHarness() {
  return {
    state: {
      mode: 'flight', timeScale: 1, accumulator: 0, tick: 0, simTime: 0, input: { actions: {} },
      settings: { video: { vsync: false, frameCap: 30 } }, render: { displayHz: 60 }, ui: { screenStack: [] },
    },
    simulation: null,
  };
}

async function driveRunner({ withReader }) {
  const { createPresentationRunner } = await import('../src/core/loop.js');
  const { state } = runnerHarness();
  const queued = [];
  let now = 0;
  let presents = 0;
  const simulation = {
    clockOwner: 'worker-local', fixedDt: 1 / 60,
    prepareWithoutAdvance() { return { steps: 1, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
    consumeLatestCompletedTick(out) { out.tick = ++state.tick; out.inputCommandSeq = state.tick; out.inputWallMs = now - 8; out.lifecycleGeneration = 0; return 1; },
    interpolationAlpha() { return 0; },
    setLifecycleGeneration() {}, setClockActive() {}, close() {},
    getDiagnostics() { return {}; },
  };
  const runner = createPresentationRunner(state, {
    renderUpdate() { presents++; },
    get() { return null; },
  }, simulation, {
    requestFrame(callback) { queued.push(callback); return queued.length; },
    cancelFrame() { queued.length = 0; },
    nowMs: () => now, visibilityTarget: null, focusTarget: null, lifecyclePort: null,
  });
  const rows = [];
  let cursor = 0;
  let off = null;
  if (withReader) {
    cursor = runner.getFrameSampleRing().seq;
    off = runner.subscribeFrameSamples((ring) => {
      cursor = ring.readSince(cursor, (_ring, i) => rows.push({
        wallMs: _ring.columns.wallMs[i], presented: _ring.columns.presented[i],
        distinct: _ring.columns.distinct[i], capSkip: _ring.columns.capSkip[i],
        executedFrames: _ring.columns.executedFrames[i], frameCapSkips: _ring.columns.frameCapSkips[i],
      })).cursor;
    });
  }
  try {
    for (let i = 0; i < 24; i++) {
      now += 1000 / 60;
      const cb = queued.shift();
      assert.ok(cb, 'the runner schedules the next callback');
      cb(now);
    }
  } finally {
    runner.close();
  }
  off?.();
  return { rows, presents, executedFrames: state.tick };
}

test('runner publishes held/distinct/cap-skip rows and world progress is identical with and without a reader', async () => {
  const withReader = await driveRunner({ withReader: true });
  const withoutReader = await driveRunner({ withReader: false });

  // The external reader leaves progress untouched: same presents, same executed frames.
  assert.equal(withReader.presents, withoutReader.presents, 'presents do not depend on the reader');
  assert.equal(withReader.executedFrames, withoutReader.executedFrames, 'sim ticks do not depend on the reader');
  assert.ok(withReader.presents > 0 && withReader.presents < 24, 'the 30 fps cap skips some callbacks');

  const presented = withReader.rows.filter((r) => r.presented === 1);
  const capSkips = withReader.rows.filter((r) => r.capSkip === 1);
  assert.ok(presented.length > 0, 'presented callbacks publish rows');
  assert.ok(capSkips.length > 0, 'cap-skipped callbacks publish rows too');
  assert.ok(capSkips.every((r) => r.presented === 0), 'a cap skip never claims a picture');
  assert.equal(
    presented.filter((r) => r.distinct === 1).length + presented.filter((r) => r.distinct === 0).length,
    presented.length,
    'every presented row is held or distinct',
  );
  const last = withReader.rows.at(-1);
  assert.ok(last.frameCapSkips >= capSkips.length, 'the cumulative cap-skip column covers the sampled skips');
  assert.ok(Number.isFinite(last.executedFrames) && last.executedFrames > 0);
});

test('the frame-rate reader consumes ring rows and reports one ten-second line', async () => {
  const { createFrameSampleRing } = await import('../src/core/presentationRunner.js');
  const { subscribeFrameRateLog } = await import('../src/core/frameRateLog.js');
  const ring = createFrameSampleRing(64);
  const lines = [];
  const state = {
    mode: 'flight', timeScale: 1, simTime: 0, ui: {},
    render: { frameCap: 60, dynResScale: 1 },
  };
  const off = subscribeFrameRateLog(ring, state, (tag, line) => lines.push([tag, line]));
  try {
    for (let wallMs = 0; wallMs <= 10000; wallMs += 16) {
      state.simTime = wallMs / 1000;
      ring.push({ wallMs, presented: 1, live: 1 });
      ring.pump();
    }
    assert.equal(lines.length, 1, 'one report at ten live seconds');
    assert.equal(lines[0][0], '[frame-rate]');
    const report = JSON.parse(lines[0][1]);
    assert.equal(report.schema, 'spaceface.frameRate.v1');
    assert.ok(report.fps > 60 && report.fps < 65, `fps reads the ring cadence (got ${report.fps})`);

    // A presented non-live row resets the interval, as the direct adapter did: the next live
    // row must not inherit the pause as a giant frame.
    state.simTime = 11;
    ring.push({ wallMs: 11000, presented: 1, live: 0 });
    ring.pump();
    state.simTime = 11.016;
    ring.push({ wallMs: 11016, presented: 1, live: 1 });
    ring.pump();
    assert.equal(lines.length, 1, 'the pause adds no phantom frame time');
  } finally { off(); }
});

test('pose age resumes from ring rows and owns no private timer', async (t) => {
  const src = readFileSync(new URL('../src/render/poseAgeRecorder.js', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /setInterval\s*\(/, 'the private pause watcher is deleted');

  const { createFrameSampleRing } = await import('../src/core/presentationRunner.js');
  const { recordPresentedPoseAge, readPoseAge } = await import('../src/render/poseAgeRecorder.js');
  const ring = createFrameSampleRing(16);
  ring.subscribe(() => {});
  let now = 0;
  t.mock.method(performance, 'now', () => now);
  const state = {
    mode: 'flight', timeScale: 1, simTime: 1, entities: new Map(), frameSampleRing: ring,
  };
  const meshes = new Map();
  ring.push({ wallMs: 0, presented: 1, live: 1 });
  recordPresentedPoseAge(state, meshes, null);
  assert.equal(readPoseAge().worstFrameGapMs, 0, 'the first frame starts fresh');

  // A long silence with no rows, then a live row: the host stamps resumed (lifecycle/time
  // reset), so the ten-second gap is a pause, not a freeze.
  now = 10000;
  ring.push({ wallMs: 10000, presented: 1, live: 1, resumed: 1 });
  recordPresentedPoseAge(state, meshes, null);
  assert.equal(readPoseAge().worstFrameGapMs, 0, 'a resumed interval is not counted as a frame gap');

  // Without a resume stamp the same silence IS a gap.
  now = 20000;
  recordPresentedPoseAge(state, meshes, null);
  assert.equal(readPoseAge().worstFrameGapMs, 10000, 'an unstamped silence still counts as a gap');

  // A replacement host publishes a fresh ring (sequence restarts at zero): the first call on
  // the new ring resumes fresh instead of hiding behind a stale cursor.
  const ring2 = createFrameSampleRing(16);
  ring2.subscribe(() => {});
  state.frameSampleRing = ring2;
  now = 30500;
  recordPresentedPoseAge(state, meshes, null);
  assert.equal(readPoseAge().worstFrameGapMs, 10000, 'the new ring starts resumed, not gapped');
  now = 45500;
  recordPresentedPoseAge(state, meshes, null);
  assert.equal(readPoseAge().worstFrameGapMs, 15000, 'and gaps count again on the new ring');
});

test('the runtime witness cadence rides the ring pump', async () => {
  const { createFrameSampleRing } = await import('../src/core/presentationRunner.js');
  const { createRuntimeWitness } = await import('../src/core/runtimeWitness.js');
  const ring = createFrameSampleRing(16);
  let wallMs = 0;
  const witness = createRuntimeWitness({
    nowMs: () => wallMs,
    readSample: (into) => { into.wallMs = wallMs; return into; },
  });
  const off = witness.attachFrameRing(ring, () => witness.observe({}, { wallMs }));
  try {
    ring.push({ wallMs: 0, presented: 1, live: 1 });
    ring.pump();
    assert.equal(witness.recent().length, 1, 'the first pumped row samples the witness');

    wallMs = 100; // inside the witness period: collapsed, not skipped into a 2 s gap
    ring.push({ wallMs: 100, presented: 1, live: 1 });
    ring.pump();
    assert.equal(witness.recent().length, 1);

    wallMs = 1000;
    ring.push({ wallMs: 1000, presented: 1, live: 1 });
    ring.pump();
    assert.equal(witness.recent().length, 2, 'the next period samples again from the ring');

    off();
    wallMs = 5000;
    ring.push({ wallMs: 5000, presented: 1, live: 1 });
    ring.pump();
    assert.equal(witness.recent().length, 2, 'detached: no more witness samples');
  } finally { off(); }
});

test('a replacement host ring re-points the hitch dev feed (runner recovery)', async () => {
  const { createFrameSampleRing } = await import('../src/core/presentationRunner.js');
  const { ensureHitchRecorder } = await import('../src/core/hitchRecorder.js');
  const ring1 = createFrameSampleRing(16);
  const ring2 = createFrameSampleRing(16);
  let fed = 0;
  const frameTruth = { noteEvent() {}, ingestFrame() { fed++; } };
  const recorder = ensureHitchRecorder({ entities: new Map() }, {
    frameTruth, frameSampleRing: ring1, windowTarget: null, nowMs: () => 0,
  });
  try {
    ring1.push({ wallMs: 0, presented: 1, live: 1, rawDtMs: 16, callbackMs: 4 });
    ring1.pump();
    assert.equal(fed, 1, 'the mint-time ring feeds the trace');

    recorder.setFrameRing(ring2);
    ring1.push({ wallMs: 16, presented: 1, live: 1, rawDtMs: 16, callbackMs: 4 });
    ring1.pump();
    assert.equal(fed, 1, 'the dead predecessor ring no longer feeds (and does not starve)');
    ring2.push({ wallMs: 32, presented: 1, live: 1, rawDtMs: 16, callbackMs: 4 });
    ring2.pump();
    assert.equal(fed, 2, 'the replacement ring feeds the trace again');

    recorder.setFrameRing(null);
    ring2.push({ wallMs: 48, presented: 1, live: 1, rawDtMs: 16, callbackMs: 4 });
    ring2.pump();
    assert.equal(fed, 2, 'detached: ring rows stop feeding');
    recorder.observeFrame({ rawFrameDtMs: 16, callbackMs: 4 }, 64);
    assert.equal(fed, 3, 'with no ring attached the direct sample feed resumes');
  } finally { recorder.destroy(); }
});

test('diagnostic hotkeys dispatch through onDiagnosticKey; the recorders own no key listener', async () => {
  const frameTruthSrc = readFileSync(new URL('../src/core/frameTruth.js', import.meta.url), 'utf8');
  const hitchSrc = readFileSync(new URL('../src/core/hitchRecorder.js', import.meta.url), 'utf8');
  const runnerSrc = readFileSync(new URL('../src/core/presentationRunner.js', import.meta.url), 'utf8');
  assert.doesNotMatch(frameTruthSrc, /addEventListener\(\s*['"]keydown['"]/, 'frame truth owns no key listener');
  assert.doesNotMatch(hitchSrc, /addEventListener\(\s*['"]keydown['"]/, 'hitch recorder owns no key listener');
  assert.match(runnerSrc, /registerScreenHandler\(/, 'the host registers through the input owner');
  assert.match(runnerSrc, /onDiagnosticKey/, 'the host dispatches to the recorders');

  const { ensureFrameTruth } = await import('../src/core/frameTruth.js');
  const truth = ensureFrameTruth({});
  const toggle = { ctrlKey: true, altKey: true, key: 'f', prevented: false, preventDefault() { this.prevented = true; } };
  assert.equal(truth.onDiagnosticKey(toggle), true);
  assert.equal(truth.overlayVisible, true, 'Ctrl+Alt+F toggles the overlay through the dispatch');
  assert.equal(toggle.prevented, true);
  assert.equal(truth.onDiagnosticKey({ ctrlKey: true, altKey: true, key: 'f' }), true);
  assert.equal(truth.overlayVisible, false);
  assert.equal(truth.onDiagnosticKey({ key: 'f' }), false, 'no modifiers: not consumed');

  const { ensureHitchRecorder } = await import('../src/core/hitchRecorder.js');
  const saved = [];
  const recorder = ensureHitchRecorder({ entities: new Map() }, {
    frameTruth: { noteEvent() {}, ingestFrame() {}, exportJSON: () => ({}) },
    shell: { saveHitchReport: (p) => { saved.push(p); return Promise.resolve({ ok: true }); } },
    windowTarget: null,
    nowMs: () => 100000,
  });
  try {
    const press = { ctrlKey: true, shiftKey: true, altKey: false, key: 'h', preventDefault() {} };
    assert.equal(recorder.onDiagnosticKey(press), true, 'Ctrl+Shift+H is consumed by the hitch recorder');
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.equal(saved.length, 1, 'the press captures a hitch report');
    assert.equal(JSON.parse(saved[0].json).reason, 'manual-hotkey');
    assert.equal(recorder.onDiagnosticKey({ ctrlKey: true, key: 'h' }), false, 'missing Shift: not consumed');
  } finally { recorder.destroy(); }
});
