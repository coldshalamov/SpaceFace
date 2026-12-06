import assert from 'node:assert/strict';
import test from 'node:test';

import { createBus } from '../src/core/eventBus.js';
import { reportBootWork } from '../src/core/bootWork.js';
import * as pipelineReadiness from '../src/render/pipelineReadiness.js';
import { createLoadingPresenter, installLoadingReadiness } from '../src/ui/loadingPresenter.js';

const { LOAD_STALL_MS, createLoadStallWatch } = pipelineReadiness;
// The title chunk imports no render code, so the game runtime hands the presenter its readiness module.
installLoadingReadiness(pipelineReadiness);

// A fake clock whose scheduler runs due timers in order: the watch sees only fake time.
function fakeTime() {
  let t = 0;
  let id = 0;
  const timers = new Map();
  return {
    now: () => t,
    schedule(fn, delay) { const key = ++id; timers.set(key, { at: t + delay, fn }); return key; },
    cancel(key) { timers.delete(key); },
    advance(ms) {
      const end = t + ms;
      for (;;) {
        let next = null;
        for (const [key, timer] of timers) if (timer.at <= end && (!next || timer.at < next.timer.at)) next = { key, timer };
        if (!next) break;
        timers.delete(next.key);
        t = Math.max(t, next.timer.at);
        next.timer.fn();
      }
      t = end;
    },
  };
}

test('a load whose progress keeps moving is never failed, however long it takes', () => {
  const clock = fakeTime();
  let mark = 0;
  let stalls = 0;
  const watch = createLoadStallWatch({ ...clock, progress: () => mark, onStall: () => { stalls += 1; } });
  watch.start();
  // Ten times the stall window, with progress every 30 s: total load time is unbounded while work moves.
  for (let elapsed = 0; elapsed < LOAD_STALL_MS * 10; elapsed += 30000) { mark += 1; clock.advance(30000); }
  assert.equal(stalls, 0, 'no wall ceiling: moving work is never refused');
  watch.stop();
});

test('hidden or inactive time does not count toward a stall', () => {
  const clock = fakeTime();
  let visible = true;
  let stalls = 0;
  const watch = createLoadStallWatch({ ...clock, canCount: () => visible, onStall: () => { stalls += 1; } });
  watch.start();
  clock.advance(LOAD_STALL_MS - 10000);
  visible = false;
  clock.advance(LOAD_STALL_MS * 5);
  assert.equal(stalls, 0, 'a hidden tab burns no stall time');
  visible = true;
  clock.advance(5000);
  assert.equal(stalls, 0);
  clock.advance(10000);
  assert.equal(stalls, 1, 'watched time resumes where it left off and then fires once');
  clock.advance(LOAD_STALL_MS * 3);
  assert.equal(stalls, 1, 'the watch fires once and stops');
});

test('LOAD_STALL_MS is the one wall constant: 90 s of watched time with no progress', () => {
  assert.equal(LOAD_STALL_MS, 90000);
});

function presenterHarness(state = { mode: 'loading', render: {} }) {
  const overlay = fakeElement();
  const document = { getElementById: () => overlay, querySelector: () => null, createElement: () => fakeElement() };
  // The failure pane builds its Back button from the global document.
  globalThis.document = document;
  overlay.classList.add('hidden');
  overlay.style.display = 'none';
  const bus = createBus();
  const failures = [];
  bus.on('game:startFailed', (payload) => failures.push(payload));
  const clock = fakeTime();
  const presenter = createLoadingPresenter({ document, bus, state, stall: { ...clock } });
  return { bus, clock, failures, overlay, presenter, state };
}

test('a stalled launch shows the startup error exactly once', () => {
  const { bus, clock, failures, presenter } = presenterHarness();
  bus.emit('game:loadingProgress', { id: 'render-pipelines', progress: 0.78, label: 'Preparing the visuals' });
  clock.advance(LOAD_STALL_MS - 2000);
  assert.equal(failures.length, 0);
  clock.advance(4000);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].code, 'LOADING_STALLED');
  assert.equal(failures[0].stage, 'render-pipelines');
  clock.advance(LOAD_STALL_MS * 3);
  assert.equal(failures.length, 1, 'one failure event, never a second');
  presenter.destroy();
});

test('boot-work receipts count as progress and keep the veil up', () => {
  const state = { mode: 'loading', render: {} };
  const { bus, clock, failures, presenter } = presenterHarness(state);
  bus.emit('game:loadingProgress', { id: 'gpu-resources', progress: 0.9, label: 'Preparing' });
  for (let i = 0; i < 12; i += 1) {
    clock.advance(30000);
    reportBootWork(state.render, { kind: 'programs', key: 1, total: 100, completed: i, status: 'progress' });
  }
  assert.equal(failures.length, 0, 'six minutes of loading with work moving is not a stall');
  presenter.destroy();
});

test('a Continue launch that owns a fail path ends in exactly one failure through it', () => {
  const calls = [];
  const render = { admissionRunGeneration: 3, continueAdmission: { admission: 3, fail: () => calls.push('fail') } };
  const { bus, clock, failures, presenter } = presenterHarness({ mode: 'loading', render });
  bus.emit('game:loadingProgress', { id: 'authored-visuals', progress: 0.5, label: 'Building' });
  clock.advance(LOAD_STALL_MS + 5000);
  assert.deepEqual(calls, ['fail']);
  assert.equal(failures.length, 0, 'the Continue path raises its own failure, not a second event');
  presenter.destroy();
});

test('the watch does not run while the cold boot shell is up', () => {
  const { bus, clock, failures, presenter } = presenterHarness();
  bus.emit('game:loadingProgress', { id: 'boot-modules', progress: 0.1, label: 'Starting' });
  clock.advance(LOAD_STALL_MS * 3);
  assert.equal(failures.length, 0);
  presenter.destroy();
});

function fakeElement() {
  const classes = new Set();
  return {
    textContent: '',
    style: {},
    dataset: {},
    attributes: new Map(),
    classList: {
      add(value) { classes.add(value); },
      remove(value) { classes.delete(value); },
      contains(value) { return classes.has(value); },
    },
    setAttribute(name, value) { this.attributes.set(name, String(value)); },
    removeAttribute(name) { this.attributes.delete(name); },
    appendChild() {},
    addEventListener() {},
    focus() {},
    closest() { return null; },
    querySelector() { return null; },
  };
}
