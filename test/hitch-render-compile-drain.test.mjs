import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackgroundDrainDispatcher } from '../src/render/compilePresentSlice.js';
import { createPipelineAdmissionTracker } from '../src/render/pipelineReadiness.js';
import { installRendererCompileDrain } from '../src/render/renderer.js';
import { createPresentationRunner } from '../src/core/loop.js';

test('background drain dispatcher never runs in the arming turn and coalesces while armed', async () => {
  const events = [];
  const dispatch = createBackgroundDrainDispatcher(() => events.push('drain'), { label: 'test-drain' });
  assert.equal(dispatch(), true);
  events.push('arming-turn');
  assert.equal(dispatch(), false, 'the armed drain is already owed');
  assert.deepEqual(events, ['arming-turn'], 'no compile work runs inside the presented callback');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(events, ['arming-turn', 'drain']);
  assert.equal(dispatch(), true, 'a later frame may arm the next drain');
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(events, ['arming-turn', 'drain', 'drain']);
});

test('installed readiness drain compiles one queued subject after each presented frame', async () => {
  const frames = [];
  const compiled = [];
  const tracker = createPipelineAdmissionTracker((subjects) => { compiled.push(...subjects); }, { quietMs: 10_000, maxWaitMs: 10_000 });
  const pending = ['a', 'b', 'c'].map((subject) => tracker.compile(subject));
  let now = 0;
  let drew = 0;
  const state = {
    mode: 'flight', timeScale: 1, accumulator: 0, simTime: 0, ui: {},
    render: { displayHz: 60 },
    settings: { video: { frameCap: 30, vsync: true } },
  };
  installRendererCompileDrain(state, tracker, () => true);
  assert.equal(typeof state.render.drainAfterPresentCompile, 'function');
  const simulation = {
    advance() { return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
    prepareWithoutAdvance() { return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
    consumeLatestCompletedTick() { return 0; },
    interpolationAlpha() { return 0; },
    setLifecycleGeneration() {},
    close() { return true; },
    getDiagnostics() { return {}; },
  };
  const runner = createPresentationRunner(state, {
    get: () => null,
    renderUpdate() { drew += 1; return true; },
  }, simulation, {
    requestFrame(callback) { frames.push(callback); return frames.length; },
    nowMs: () => now, perfNow: () => now,
    visibilityTarget: null, focusTarget: null, lifecyclePort: null, inputResumeTarget: null,
  });
  try {
    frames.shift()(now += 1000 / 60);
    assert.equal(drew, 1, 'the first frame presents');
    assert.deepEqual(compiled, [], 'compilation does not run in the present callback');
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(compiled, ['a']);
    frames.shift()(now += 1000 / 60);
    assert.equal(drew, 1, 'the 30 fps cap skips the second draw');
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.deepEqual(compiled, ['a'], 'a capped frame does not drain');
    for (const expected of [['a', 'b'], ['a', 'b', 'c']]) {
      frames.shift()(now += 1000 / 30);
      await new Promise((resolve) => setTimeout(resolve, 10));
      assert.deepEqual(compiled, expected);
    }
    await Promise.all(pending);
  } finally { runner.close(); }
});


test('renderer drain respects the loading hold and admits one subject when it lifts', async () => {
  let held = true;
  const compiled = [];
  const tracker = createPipelineAdmissionTracker((subjects) => { compiled.push(...subjects); }, {
    deferAutoFlush: () => held, quietMs: 10_000, maxWaitMs: 10_000,
  });
  const pending = ['a', 'b'].map((subject) => tracker.compile(subject));
  const state = { render: {} };
  installRendererCompileDrain(state, tracker, () => true);
  state.render.drainAfterPresentCompile();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(compiled, []);
  held = false;
  state.render.drainAfterPresentCompile();
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.deepEqual(compiled, ['a']);
  state.render.drainAfterPresentCompile();
  await Promise.all(pending);
  assert.deepEqual(compiled, ['a', 'b']);
});

test('a throwing admission guard is rejected without wedging the next subject', async () => {
  const compiled = [];
  const tracker = createPipelineAdmissionTracker((subjects) => { compiled.push(...subjects); }, {
    quietMs: 10_000, maxWaitMs: 10_000, onRejected() {},
  });
  const bad = tracker.compile('bad', { isActive() { throw new Error('guard-boom'); } });
  const rejected = assert.rejects(bad, { name: 'AbortError' });
  const good = tracker.compile('good');
  const state = { render: {} };
  installRendererCompileDrain(state, tracker, () => true);
  state.render.drainAfterPresentCompile();
  await rejected;
  await good;
  assert.deepEqual(compiled, ['good']);
  assert.equal(tracker.queuedCount, 0);
});
