import test from 'node:test';
import assert from 'node:assert/strict';
import { createBackgroundDrainDispatcher } from '../src/render/compilePresentSlice.js';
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

test('the render compile drain is armed from a presented frame and never from a capped one', () => {
  const frames = [];
  const drains = [];
  let now = 0;
  let drew = 0;
  const state = {
    mode: 'flight', timeScale: 1, accumulator: 0, simTime: 0, ui: {},
    render: {
      displayHz: 60,
      drainAfterPresentCompile(arg) { drains.push(arg.leftoverMs); },
    },
    settings: { video: { frameCap: 30, vsync: true } },
  };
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
    assert.equal(drains.length, 1, 'a presented frame arms exactly one compile drain');
    assert.ok(Number.isFinite(drains[0]) && drains[0] >= 0, 'the drain gets the honest frame remainder');
    frames.shift()(now += 1000 / 60);
    assert.equal(drew, 1, 'the 30 fps cap skips the second draw');
    assert.equal(drains.length, 1, 'a capped frame must not arm the compile drain');
  } finally { runner.close(); }
});
