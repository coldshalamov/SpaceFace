// Frame cap is a present gate, not a sim gate. On the worker lane rAF never
// advances the sim (the worker clock owns it); every callback still services
// the presentation boundary (prepareWithoutAdvance), and only
// registry.renderUpdate is skipped when the player asked for 30 fps.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createPresentationRunner } from '../src/core/loop.js';

function stubWorkerClock() {
  let serviced = 0;
  return {
    clockOwner: 'worker-local',
    serviced: () => serviced,
    advance() { throw new Error('rAF must not advance a worker-owned clock'); },
    prepareWithoutAdvance() {
      serviced += 1;
      return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 };
    },
    consumeLatestCompletedTick() { return 0; },
    interpolationAlpha() { return 0; },
    setLifecycleGeneration() {},
    setClockActive() {},
    close() { return true; },
    getDiagnostics() { return {}; },
    fixedDt: 1 / 60,
  };
}

function startCappedLoop({
  frameCap = 30, vsync = true, displayHz = 60, visibilityTarget = null, gpu = null, qualityMode,
} = {}) {
  const queued = [];
  let now = 0;
  let presents = 0;
  const simulation = stubWorkerClock();
  const state = {
    accumulator: 0,
    timeScale: 1,
    tick: 0,
    simTime: 0,
    input: { actions: {} },
    render: { displayHz, gpu },
    settings: { video: { vsync, frameCap, qualityMode } },
  };
  const runner = createPresentationRunner(
    state,
    {
      renderUpdate() { presents += 1; },
      get() { return null; },
    },
    simulation,
    {
      requestFrame(callback) {
        queued.push(callback);
        return queued.length;
      },
      cancelFrame() { queued.length = 0; },
      nowMs: () => now,
      visibilityTarget,
      lifecyclePort: null,
      inputResumeTarget: null,
    },
  );
  function pump(dtMs) {
    now += dtMs;
    const callback = queued.shift();
    if (callback) callback(now);
  }
  return {
    pump,
    presents: () => presents,
    serviced: () => simulation.serviced(),
    close: () => runner.close(),
    diagnostics: () => runner.getDiagnostics(),
  };
}

test('30 fps cap skips GPU presents and still services the worker clock every rAF', () => {
  const loop = startCappedLoop({ frameCap: 30, vsync: true });
  try {
    for (let i = 0; i < 12; i++) loop.pump(1000 / 60);
    // First rAF is forced on so the opening picture is not a black frame; after that the
    // 30/60 debt presents every other callback → 1 + 6 = 7 of 12, or 1 + 5 = 6 depending
    // on the first-frame debt reset. Bound it: fewer presents than rAFs, sim on every rAF.
    assert.ok(loop.presents() >= 6 && loop.presents() <= 7, `presents=${loop.presents()}`);
    assert.ok(loop.presents() < 12, 'cap must skip some presents');
    assert.equal(loop.serviced(), 12, 'the presentation boundary still services every rAF; the worker sim itself is never gated by the cap');
    assert.ok(loop.diagnostics().frameCapSkips >= 5, 'skips are counted');
  } finally {
    loop.close();
  }
});

test('uncapped vsync-off presents every rAF', () => {
  const loop = startCappedLoop({ frameCap: 0, vsync: false });
  try {
    for (let i = 0; i < 8; i++) loop.pump(1000 / 60);
    assert.equal(loop.presents(), 8);
    assert.equal(loop.serviced(), 8);
    assert.equal(loop.diagnostics().frameCapSkips, 0);
  } finally {
    loop.close();
  }
});

test('a 30 fps cap preserves callbacks already arriving at 30 fps', () => {
  const loop = startCappedLoop({ frameCap: 30 });
  try {
    for (let i = 0; i < 12; i++) loop.pump(1000 / 30);
    assert.equal(loop.presents(), 12, 'a slow renderer must not halve the requested cap again');
    assert.equal(loop.serviced(), 12);
    assert.equal(loop.diagnostics().frameCapSkips, 0);
  } finally { loop.close(); }
});

test('explicit and Auto caps both present at display rate (new rule: the retired integrated Auto 30 fps cap is gone; Auto + vsync resolves to display Hz)', () => {
  // This test pinned the old integrated-Auto 30 fps cap and was already red
  // at HEAD before this port (verified via own-tree serving HEAD): the Auto
  // rule it pinned was retired, so it is rewritten with the new rule.
  const options = { gpu: { tier: 'integrated' }, qualityMode: 'auto' };
  const chosen = startCappedLoop({ ...options, frameCap: 60 });
  const automatic = startCappedLoop({ ...options, frameCap: 0 });
  try {
    for (let i = 0; i < 12; i++) {
      chosen.pump(1000 / 60);
      automatic.pump(1000 / 60);
    }
    assert.equal(chosen.presents(), 12);
    assert.equal(automatic.presents(), 12, 'Auto caps at display Hz, not at a retired integrated-GPU 30 fps floor');
    assert.equal(chosen.serviced(), automatic.serviced());
  } finally { chosen.close(); automatic.close(); }
});

test('callbacks below the requested cap all present while faster displays remain capped', () => {
  const slow = startCappedLoop({ frameCap: 45, displayHz: 60 });
  const fast = startCappedLoop({ frameCap: 30, displayHz: 144 });
  try {
    for (let i = 0; i < 12; i++) slow.pump(1000 / 40);
    assert.equal(slow.presents(), 12, '40 Hz throughput is already below a 45 fps cap');
    for (let i = 0; i < 144; i++) fast.pump(1000 / 144);
    assert.ok(fast.presents() >= 30 && fast.presents() <= 31, `144 Hz presents=${fast.presents()}`);
    assert.equal(fast.serviced(), 144, 'the cap still gates presentation alone');
  } finally { slow.close(); fast.close(); }
});

test('uncapped vsync presents every overloaded callback', () => {
  const loop = startCappedLoop({ frameCap: 0, vsync: true });
  try {
    for (let i = 0; i < 12; i++) loop.pump(i % 2 ? 45 : 20);
    assert.equal(loop.presents(), 12);
    assert.equal(loop.diagnostics().frameCapSkips, 0);
  } finally { loop.close(); }
});

test('a long callback interval does not create a burst of overdue capped presents', () => {
  const loop = startCappedLoop({ frameCap: 30 });
  try {
    loop.pump(1000 / 60);
    loop.pump(250);
    assert.equal(loop.presents(), 2, 'the late callback presents once');
    const before = loop.presents();
    for (let i = 0; i < 12; i++) loop.pump(1000 / 60);
    assert.equal(loop.presents() - before, 6, 'only fractional cap phase carries past a hitch');
  } finally { loop.close(); }
});

test('suspend time is discarded and restore presents immediately before the cap resumes', () => {
  let visibilityChanged = null;
  const visibilityTarget = {
    visibilityState: 'visible',
    addEventListener(type, fn) { if (type === 'visibilitychange') visibilityChanged = fn; },
    removeEventListener() { visibilityChanged = null; },
  };
  const loop = startCappedLoop({ frameCap: 30, visibilityTarget });
  try {
    loop.pump(1000 / 60);
    loop.pump(1000 / 60);
    visibilityTarget.visibilityState = 'hidden';
    visibilityChanged();
    const before = loop.presents();
    loop.pump(2000);
    assert.equal(loop.presents(), before, 'hidden time produces no presentations');
    visibilityTarget.visibilityState = 'visible';
    visibilityChanged();
    loop.pump(1000 / 60);
    assert.equal(loop.presents(), before + 1, 'the restore picture is immediate');
    const restored = loop.presents();
    for (let i = 0; i < 12; i++) loop.pump(1000 / 60);
    assert.equal(loop.presents() - restored, 6, 'hidden time never becomes cap debt');
  } finally { loop.close(); }
});

function startCapableLoop(state) {
  const queued = [];
  let now = 0;
  const simulation = stubWorkerClock();
  const runner = createPresentationRunner(
    state,
    { renderUpdate() {}, get() { return null; } },
    simulation,
    {
      requestFrame(callback) { queued.push(callback); return queued.length; },
      cancelFrame() { queued.length = 0; },
      nowMs: () => now,
      visibilityTarget: null,
      lifecyclePort: null,
      inputResumeTarget: null,
    },
  );
  return {
    pump(dtMs) { now += dtMs; const cb = queued.shift(); if (cb) cb(now); },
    close: () => runner.close(),
  };
}

test('a jittery callback interval is not learned as the display rate', () => {
  const state = {
    accumulator: 0, timeScale: 1, tick: 0, simTime: 0,
    input: { actions: {} },
    render: { displayHz: 60 },
    settings: { video: { vsync: true, frameCap: 0 } },
  };
  const loop = startCapableLoop(state);
  try {
    // Saturated machine: intervals swing 24–70 ms with a ~33 ms mean — the loop's own
    // throughput, not a vsync beat. The lock counter must never reach a learned write.
    for (let i = 0; i < 120; i += 1) loop.pump(i % 3 === 0 ? 70 : 24);
    assert.equal(state.render.displayHz, 60, 'starved-loop intervals must not rewrite displayHz');
  } finally {
    loop.close();
  }
});

test('a steady vsync cadence still learns the display rate', () => {
  const state = {
    accumulator: 0, timeScale: 1, tick: 0, simTime: 0,
    input: { actions: {} },
    render: { displayHz: 60 },
    settings: { video: { vsync: true, frameCap: 0 } },
  };
  const loop = startCapableLoop(state);
  try {
    for (let i = 0; i < 120; i += 1) loop.pump(1000 / 75);
    assert.equal(state.render.displayHz, 75, 'a stable 75 Hz cadence is learned');
  } finally {
    loop.close();
  }
});
