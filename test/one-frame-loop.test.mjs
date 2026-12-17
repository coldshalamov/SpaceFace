// The browser host pumps UI after sampling input, even under cover or at the frame cap.
// The HUD only runs on presented frames. Every recurring foreground UI/presentation animator
// subscribes to the one UI frame clock (src/ui/uiFrameClock.js), which hands each callback the host
// timestamp and one shared uiDt (seconds, clamped to 0.1).
// Raw rAF/setInterval counts are ratcheted by check-arch row rawFramePumps
// (scripts/engine/ratchets.json); the row is shrink-only, so a new raw clock fails the architecture
// guard rather than an exact-count allow-list here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');

function stripComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, ' '))
    .split('\n')
    .map((line) => line.replace(/(^|[^:'"`\\])\/\/.*$/, '$1'))
    .join('\n');
}

test('the loop facade composes the presentation loop and the ORRERY scheduler has no private rAF', async () => {
  // New rule: tests compose the loop through its facade (loop.js), not by
  // reading runner internals — the facade is the one frame-loop entry point.
  const facade = await import('../src/core/loop.js');
  assert.equal(typeof facade.startLoop, 'function', 'startLoop is the facade entry point');
  assert.equal(typeof facade.createPresentationRunner, 'function',
    'the loop facade composes the one presentation loop');
  const motion = stripComments(readFileSync(join(SRC, 'ui', 'orrery', 'motion.js'), 'utf8'));
  assert.doesNotMatch(motion, /requestAnimationFrame\s*\(/, 'ORRERY springs ride the UI frame clock');
  const { onFrame } = await import('../src/ui/orrery/motion.js');
  const clock = await import('../src/ui/uiFrameClock.js');
  const ticks = [];
  const off = onFrame(now => ticks.push(now));
  try {
    clock.pumpUiFrame(10);
    assert.deepEqual(ticks, [10], 'ORRERY animation advances from the same host callback');
  } finally { off(); clock.resetUiFrameClockForTests(); }
});

test('the UI frame clock runs listeners until they return false and one-shots once', async () => {
  const clock = await import('../src/ui/uiFrameClock.js');
  clock.resetUiFrameClockForTests();
  const seen = [];
  let left = 2;
  clock.onUiFrame((now, dt) => { seen.push(['loop', now, dt]); return --left > 0; });
  const id = clock.requestUiFrame((now, dt) => seen.push(['once', now, dt]));
  const dropped = clock.requestUiFrame(() => seen.push(['dropped']));
  clock.cancelUiFrame(dropped);
  assert.equal(clock.uiFrameClockBusy(), true);
  clock.pumpUiFrame(10);
  clock.pumpUiFrame(20);
  clock.pumpUiFrame(30);
  assert.ok(id > 0);
  assert.deepEqual(seen, [['once', 10, 0], ['loop', 10, 0], ['loop', 20, 0.01]]);
  assert.equal(clock.uiFrameClockBusy(), false, 'an empty clock costs nothing: nothing ticks');
  // A one-shot scheduled from inside a pump waits for the next frame, like requestAnimationFrame.
  clock.requestUiFrame(() => { seen.push(['outer']); clock.requestUiFrame(() => seen.push(['inner'])); });
  clock.pumpUiFrame(40);
  assert.deepEqual(seen.slice(-1), [['outer']]);
  clock.pumpUiFrame(50);
  assert.deepEqual(seen.slice(-1), [['inner']]);
});

test('the UI frame clock clamps its shared uiDt to 0.1 s and resets with the test seam', async () => {
  const clock = await import('../src/ui/uiFrameClock.js');
  clock.resetUiFrameClockForTests();
  const seen = [];
  clock.onUiFrame((now, dt) => { seen.push(dt); });
  clock.pumpUiFrame(100);
  clock.pumpUiFrame(116);
  clock.pumpUiFrame(516);
  assert.deepEqual(seen, [0, 0.016, 0.1]);
  clock.resetUiFrameClockForTests();
  assert.equal(clock.uiFrameClockBusy(), false);
  const after = [];
  clock.requestUiFrame((now, dt) => after.push(dt));
  clock.pumpUiFrame(1000);
  assert.deepEqual(after, [0], 'a reset host has no previous frame to subtract');
  clock.resetUiFrameClockForTests();
});

test('input is sampled on every browser callback before the frame cap decides to present', async () => {
  const { createPresentationRunner } = await import('../src/core/loop.js');
  const queued = [];
  let now = 0;
  const events = [];
  const state = {
    mode: 'flight', timeScale: 1, accumulator: 0, tick: 0, simTime: 0, input: { actions: {} },
    settings: { video: { vsync: false, frameCap: 30 } }, render: { displayHz: 60 }, ui: { screenStack: [] },
  };
  const simulation = {
    clockOwner: 'worker-local', fixedDt: 1 / 60,
    prepareWithoutAdvance() {
      events.push('sample');
      return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 };
    },
    consumeLatestCompletedTick() { return 0; },
    interpolationAlpha() { return 0; },
    setLifecycleGeneration() {}, setClockActive() {}, close() {},
    getDiagnostics() { return {}; },
  };
  const ui = { sampleInput() { events.push('ui'); } };
  const runner = createPresentationRunner(state, {
    renderUpdate() { events.push('present'); },
    get(name) { return name === 'ui' ? ui : null; },
  }, simulation, {
    requestFrame(callback) { queued.push(callback); return queued.length; },
    cancelFrame() { queued.length = 0; },
    nowMs: () => now, visibilityTarget: null, focusTarget: null, lifecyclePort: null,
  });
  try {
    for (let i = 0; i < 12; i++) {
      now += 1000 / 60;
      queued.shift()(now);
    }
    assert.equal(events.filter(event => event === 'ui').length, 12);
    assert.equal(events.filter(event => event === 'sample').length, 12);
    const presents = events.filter(event => event === 'present').length;
    assert.ok(presents >= 5 && presents < 12, `the cap must skip some presents (got ${presents})`);
    for (let i = 0; i < events.length; i++) {
      if (events[i] === 'present') assert.equal(events[i - 1], 'sample', 'a present follows the pre-cap sample');
    }
  } finally { runner.close(); }
});

test('the runner posts work found during draw after the host returns, even with no world on the next turn', async t => {
  const { createPresentationRunner } = await import('../src/core/loop.js');
  const { afterPresent } = await import('../src/core/pacedSlice.js');
  t.mock.method(performance, 'now', () => 0);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const frames = [], events = [];
  const state = {
    mode: 'flight', timeScale: 1, accumulator: 0, tick: 0, simTime: 0, input: { actions: {} },
    settings: { video: { vsync: false, frameCap: 30 } }, render: { displayHz: 60 }, ui: { screenStack: [] },
  };
  let work;
  const runner = createPresentationRunner(state, {
    renderUpdate() {
      events.push('draw');
      work = afterPresent({ run: () => events.push('after') });
    },
    get() { return null; },
  }, {
    clockOwner: 'worker-local', fixedDt: 1 / 60,
    prepareWithoutAdvance() { return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
    consumeLatestCompletedTick() { return 0; }, interpolationAlpha() { return 0; },
    setLifecycleGeneration() {}, setClockActive() {}, close() {}, getDiagnostics() { return {}; },
  }, {
    requestFrame(fn) { frames.push(fn); return frames.length; }, cancelFrame() { frames.length = 0; },
    nowMs: () => 0, visibilityTarget: null, focusTarget: null, lifecyclePort: null,
  });
  t.after(() => runner.close());
  frames.shift()(16);
  await Promise.resolve();
  assert.deepEqual(events, ['draw']);
  assert.equal(frames.length, 1);
  t.mock.timers.tick(0);
  await work;
  const skip = afterPresent({ required: true, run: () => events.push('load') });
  frames.shift()(32);
  assert.deepEqual(events, ['draw', 'after']);
  t.mock.timers.tick(0);
  await skip;
  assert.deepEqual(events, ['draw', 'after', 'load']);
  assert.equal(frames.length, 1);
});

test('presentation focus loss and input resume ride the central input router', async () => {
  const { createPresentationRunner } = await import('../src/core/loop.js');
  const target = new EventTarget();
  const state = {
    mode: 'flight', timeScale: 1, accumulator: 0, tick: 0, simTime: 0, input: { actions: {} },
    settings: { gameplay: { pauseOnFocusLoss: true }, audio: { muteOnFocusLoss: false }, video: { vsync: false, frameCap: 0 } },
    render: { displayHz: 60 }, ui: { screenStack: [] },
  };
  const simulation = {
    clockOwner: 'worker-local', fixedDt: 1 / 60,
    prepareWithoutAdvance() { return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
    consumeLatestCompletedTick() { return 0; }, interpolationAlpha() { return 0; },
    setLifecycleGeneration() {}, setClockActive() {}, close() {}, getDiagnostics() { return {}; },
  };
  const runner = createPresentationRunner(state, { renderUpdate() {}, get() { return null; } }, simulation, {
    requestFrame() { return 1; }, cancelFrame() {}, nowMs: () => 0,
    visibilityTarget: null, focusTarget: target, lifecyclePort: null,
  });
  try {
    target.dispatchEvent(new Event('blur'));
    assert.equal(state.timeScale, 0, 'window blur holds the clock');
    target.dispatchEvent(new Event('pointerdown'));
    assert.equal(state.timeScale, 1, 'active pointer input clears the focus hold');
    target.dispatchEvent(new Event('blur'));
    target.dispatchEvent(new Event('keydown'));
    assert.equal(state.timeScale, 1, 'active keyboard input clears the focus hold');
    target.dispatchEvent(new Event('blur'));
    target.dispatchEvent(new Event('touchstart'));
    assert.equal(state.timeScale, 1, 'active touch input clears the focus hold');
    target.dispatchEvent(new Event('blur'));
    target.dispatchEvent(new Event('focus'));
    assert.equal(state.timeScale, 1, 'window focus clears the focus hold');
  } finally { runner.close(); }
});

test('the lane touch deck has no frame callback of its own', async () => {
  const { createLaneTouchSurface } = await import('../src/systems/mobile/laneTouchSurface.js');
  const { createGameState } = await import('../src/core/gameState.js');
  const { installSimCommandSink } = await import('../src/core/simLaneCommands.js');
  class FakeEventTarget {
    constructor() { this.listeners = new Map(); }
    addEventListener(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) { this.listeners.get(type)?.delete(fn); }
  }
  const names = ['window', 'document', 'innerWidth', 'innerHeight', 'addEventListener', 'removeEventListener'];
  const prev = {};
  for (const name of names) prev[name] = { present: Object.hasOwn(globalThis, name), value: globalThis[name] };
  const win = new FakeEventTarget();
  win.innerWidth = 1280; win.innerHeight = 800;
  let rafCalls = 0, cancelCalls = 0;
  win.requestAnimationFrame = () => { rafCalls++; return 1; };
  win.cancelAnimationFrame = () => { cancelCalls++; };
  const doc = new FakeEventTarget();
  doc.body = { classList: { contains: () => false } };
  doc.getElementById = () => null;
  globalThis.window = win; globalThis.document = doc;
  globalThis.innerWidth = 1280; globalThis.innerHeight = 800;
  globalThis.addEventListener = win.addEventListener.bind(win);
  globalThis.removeEventListener = win.removeEventListener.bind(win);
  const state = createGameState(11);
  state.mode = 'flight';
  state.ui.screenStack = [];
  state.settings.controls.touch = { enabled: false };
  const removeSink = installSimCommandSink(() => {});
  let surface = null;
  try {
    surface = createLaneTouchSurface({ state, helpers: {
      mobileSeams: { mountView() { return { root: {}, render() {}, destroy() {}, cancelAll() {} }; } },
    } });
    assert.equal(typeof surface.tick, 'function');
    assert.equal(rafCalls, 0, 'constructing the deck schedules no private frame');
    surface.tick();
    surface.tick();
    assert.equal(rafCalls, 0, 'sampling the deck schedules no private frame');
    assert.equal(cancelCalls, 0);
  } finally {
    surface?.dispose();
    removeSink();
    for (const [name, entry] of Object.entries(prev)) {
      if (entry.present) globalThis[name] = entry.value;
      else delete globalThis[name];
    }
  }
});
