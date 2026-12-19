// A capped present gate must not drop a due picture because its callback landed a
// fraction of a millisecond before the nominal cap interval. Callbacks arrive on
// display refreshes, so a machine drawing at 30 fps on a 60 Hz panel delivers
// intervals of two refreshes with timestamp jitter around 33.33 ms.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createPresentationRunner } from '../src/core/loop.js';

function startCappedLoop({ frameCap = 30, displayHz = 60 } = {}) {
  const queued = [];
  let now = 0;
  let presents = 0;
  const state = {
    accumulator: 0, timeScale: 1, tick: 0, simTime: 0,
    input: { actions: {} },
    render: { displayHz },
    settings: { video: { vsync: true, frameCap } },
  };
  const simulation = {
    clockOwner: 'worker-local',
    fixedDt: 1 / 60,
    prepareWithoutAdvance() { return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
    consumeLatestCompletedTick() { return 0; },
    interpolationAlpha() { return 0; },
    setLifecycleGeneration() {},
    setClockActive() {},
    close() { return true; },
    getDiagnostics() { return {}; },
  };
  const runner = createPresentationRunner(state, {
    renderUpdate() { presents += 1; },
    get() { return null; },
  }, simulation, {
    requestFrame(callback) { queued.push(callback); return queued.length; },
    cancelFrame() { queued.length = 0; },
    nowMs: () => now,
    visibilityTarget: null,
    lifecyclePort: null,
    inputResumeTarget: null,
  });
  return {
    pump(dtMs) { now += dtMs; const cb = queued.shift(); if (cb) cb(now); },
    presents: () => presents,
    skips: () => runner.getDiagnostics().frameCapSkips,
    close: () => runner.close(),
  };
}

test('a 30 fps machine on a 60 Hz panel presents every two-refresh callback despite timestamp jitter', () => {
  const loop = startCappedLoop({ frameCap: 30 });
  try {
    loop.pump(1000 / 60);
    for (let i = 0; i < 24; i++) loop.pump(i % 2 ? 33.47 : 33.2);
    assert.equal(loop.skips(), 0, 'a 33.2 ms interval is a due 30 fps picture, not a skip');
    assert.equal(loop.presents(), 25);
  } finally { loop.close(); }
});

test('after a three-refresh hitch the next slightly short interval still presents', () => {
  const loop = startCappedLoop({ frameCap: 30 });
  try {
    loop.pump(1000 / 60);
    loop.pump(1000 / 60);
    loop.pump(50);
    const before = loop.presents();
    for (let i = 0; i < 12; i++) loop.pump(33.25);
    assert.equal(loop.presents() - before, 12, 'the hitch must not leave the gate on a knife edge');
  } finally { loop.close(); }
});

test('the slack never lets a jittery 60 Hz panel exceed the 30 fps cap', () => {
  const loop = startCappedLoop({ frameCap: 30 });
  try {
    loop.pump(1000 / 60);
    for (let i = 0; i < 60; i++) loop.pump(i % 2 ? 16.83 : 16.5);
    assert.ok(loop.presents() >= 30 && loop.presents() <= 31, `presents=${loop.presents()}`);
  } finally { loop.close(); }
});
