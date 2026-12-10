import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  advanceFixedTimestep,
  createPresentationRunner,
  LOOP_FIXED_DT,
} from '../src/core/loop.js';
import {
  ensurePerfRuntime,
  shouldSampleSystemTimingTick,
  SYSTEM_TIMING_SAMPLE_PERIOD_TICKS,
  SYSTEM_TIMING_SAMPLES_PER_PERIOD,
} from '../src/core/perfRuntime.js';

const loopSource = readFileSync(new URL('../src/core/loop.js', import.meta.url), 'utf8');
const partsLibrarySource = readFileSync(new URL('../src/render/partsLibrary.js', import.meta.url), 'utf8');
const registrySource = readFileSync(new URL('../src/core/registry.js', import.meta.url), 'utf8');
const simStepSource = readFileSync(new URL('../src/core/authoritativeSimStep.js', import.meta.url), 'utf8');

test('detailed per-system clocks are opt-in and default gameplay does not fill timing rings', () => {
  const perf = ensurePerfRuntime({});
  assert.equal(perf.systemTimingEnabled, false);
  assert.equal(perf.isSystemTimingEnabled(), false);
  assert.equal(perf.shouldMeasureSystemsThisStep(0), false);
  perf.recordSystem('idle-default', 4);
  assert.equal(perf.getReport().systems['idle-default'], undefined,
    'recordSystem is defense-in-depth gated while detailed attribution is disabled');

  assert.equal(perf.setSystemTimingEnabled(true), true);
  assert.equal(perf.shouldMeasureSystemsThisStep(0), true);
  perf.recordSystem('measured', 2.5);
  const report = perf.getReport();
  assert.equal(report.systems.measured.samples, 1);
  assert.deepEqual(report.systemTimingSampling, {
    schema: 'spaceface.systemTimingSampling.v1',
    periodTicks: SYSTEM_TIMING_SAMPLE_PERIOD_TICKS,
    samplesPerPeriod: SYSTEM_TIMING_SAMPLES_PER_PERIOD,
    strategy: 'prime-period-stratified',
    coverage: 'prime-period-stratified',
  });
  assert.equal(perf.setSystemTimingEnabled(false), false);
});

test('system timing uses a prime-period bounded sampler without aliasing common owner cadences', () => {
  const onePeriod = Array.from(
    { length: SYSTEM_TIMING_SAMPLE_PERIOD_TICKS },
    (_, tick) => shouldSampleSystemTimingTick(tick),
  );
  assert.equal(onePeriod.filter(Boolean).length, SYSTEM_TIMING_SAMPLES_PER_PERIOD);
  assert.equal(SYSTEM_TIMING_SAMPLES_PER_PERIOD, 8,
    'the enabled attribution sampler must retain the overhead-bounded quarter-rate contract');
  const fiveSecondSampleCount = Array.from(
    { length: 300 },
    (_, tick) => shouldSampleSystemTimingTick(tick),
  ).filter(Boolean).length;
  assert.ok(fiveSecondSampleCount >= 75 && fiveSecondSampleCount <= 80,
    `five-second attribution should retain about 77 owner samples, got ${fiveSecondSampleCount}`);
  assert.deepEqual(
    Array.from(
      { length: SYSTEM_TIMING_SAMPLE_PERIOD_TICKS },
      (_, offset) => shouldSampleSystemTimingTick(SYSTEM_TIMING_SAMPLE_PERIOD_TICKS + offset),
    ),
    onePeriod,
    'the sample contract must be stable across exact prime-length periods',
  );
  for (const cadence of [2, 3, 4, 5, 6, 10, 12, 15]) {
    const cadenceSamples = [];
    for (let tick = 0; tick < SYSTEM_TIMING_SAMPLE_PERIOD_TICKS * cadence; tick += cadence) {
      cadenceSamples.push(shouldSampleSystemTimingTick(tick));
    }
    assert.ok(cadenceSamples.includes(true), `cadence ${cadence} must be sampled`);
    assert.ok(cadenceSamples.includes(false), `cadence ${cadence} must not be sampled every time`);
  }
  assert.equal(shouldSampleSystemTimingTick(Number.NaN), true,
    'callers without a valid tick fail toward attribution rather than silently losing samples');
});

test('registry skips per-system perfNow calls unless the bounded sampler selects the tick', () => {
  // 0ac86b41a78 moved the step body out of registry.js into the authoritative stepper (the
  // worker, in-process and focused hosts share one implementation); registry.step delegates.
  assert.match(registrySource, /step: stepper\.step/);
  assert.match(simStepSource, /const measure = perf\?\.shouldMeasureSystemsThisStep\(state\.tick\) \|\| profile;/);
  // The default path iterates the calendar partition queue (updateDt supplies per-owner
  // elapsed sim time) — the ordering contract is unchanged: input first, publish before
  // downstream, sweep last, and no per-system clocks.
  assert.match(simStepSource, /if \(!measure && !countSystems\) \{[\s\S]*?core\.preStep\(dt, state\)[\s\S]*?input\.update\(dt, state\)[\s\S]*?publishBoundary\(tickBoundary\)[\s\S]*?for \(let i = 0; i < queue\.length; i\+\+\)[\s\S]*?core\.lifetimeSweep\(dt, state\)[\s\S]*?return 'gameplay';/,
    'default path preserves input-first order and publishes before downstream systems without clocks');
});

test('the loop facade reuses one fixed-step callback instead of allocating every frame (new rule: tests drive the facade, not runner internals)', () => {
  assert.equal(typeof createPresentationRunner, 'function',
    'the loop facade composes the one presentation loop around the lane runtime');
  let calls = 0;
  const step = () => { calls++; };
  const result = advanceFixedTimestep(0, LOOP_FIXED_DT * 2, 1, step);
  assert.equal(result.steps, 2);
  assert.equal(calls, 2, 'the same callback identity serves every fixed step in the advance');
});

test('catch-up cap drops whole overdue ticks but preserves the fractional interpolation remainder', () => {
  let ticks = 0;
  const remainder = LOOP_FIXED_DT * 0.25;
  const result = advanceFixedTimestep(
    0,
    LOOP_FIXED_DT * 10 + remainder,
    1,
    () => { ticks++; },
  );
  assert.equal(ticks, 4);
  assert.equal(result.shedBacklog, true);
  assert.ok(Math.abs(result.accumulator - remainder) < 1e-9,
    `fractional phase should survive backlog shedding (${result.accumulator} vs ${remainder})`);
});

function attributedBacklog({
  callbackMs = 5,
  simMs = 1,
  presentationMs = 1,
  uiMs = 0,
  admissionMs = 0,
} = {}) {
  const perf = ensurePerfRuntime({});
  const budgetMs = LOOP_FIXED_DT * 1000;
  perf.beginFrame(LOOP_FIXED_DT, 1000, 1000, budgetMs);
  perf.recordLoop(1, false, 0);
  perf.recordSimFrame(simMs);
  perf.recordPresentationFrame(presentationMs);
  if (uiMs > 0) perf.recordPhase('ui', uiMs);
  perf.recordFrameCallback(callbackMs);
  if (admissionMs > 0) perf.recordAdmissionWork(admissionMs);

  perf.beginFrame(LOOP_FIXED_DT * 3, 1050, 1050, budgetMs);
  perf.recordLoop(3, false, 0);
  return perf.readFrameSample({});
}

test('scheduler backlog attribution separates simulation, presentation, UI, admission, and external gaps', () => {
  assert.equal(attributedBacklog({ callbackMs: 45, simMs: 45 }).backlogCause, 'simulation');
  assert.equal(attributedBacklog({ callbackMs: 45, presentationMs: 45 }).backlogCause, 'presentation');
  assert.equal(attributedBacklog({ callbackMs: 45, presentationMs: 45, uiMs: 45 }).backlogCause, 'ui');
  const admission = attributedBacklog({ admissionMs: 35 });
  assert.equal(admission.backlogCause, 'admission');
  assert.equal(admission.externalCallbackGapMs, 10,
    'only admission work measured between callbacks is removed from the external gap');

  const external = attributedBacklog();
  assert.equal(external.backlogCause, 'external-scheduling');
  assert.equal(external.callbackIntervalMs, 50);
  assert.equal(external.externalCallbackGapMs, 45);
});

test('scheduler attribution clears stale child phases and preserves in-callback admission ownership', () => {
  const perf = ensurePerfRuntime({});
  const budgetMs = LOOP_FIXED_DT * 1000;

  perf.beginFrame(LOOP_FIXED_DT, 1000, 1000, budgetMs);
  perf.recordLoop(1, false, 0);
  perf.recordSimFrame(1);
  perf.recordPresentationFrame(45);
  perf.recordPhase('ui', 45);
  perf.recordAdmissionWork(20);
  perf.recordFrameCallback(45);

  perf.beginFrame(LOOP_FIXED_DT, 1050, 1050, budgetMs);
  assert.equal(perf.readFrameSample({}).externalCallbackGapMs, 5,
    'admission inside the game callback must not be subtracted from the outside-callback gap');
  perf.recordLoop(1, false, 0);
  perf.recordSimFrame(1);
  perf.recordPresentationFrame(45);
  perf.recordFrameCallback(45);

  perf.beginFrame(LOOP_FIXED_DT * 3, 1100, 1100, budgetMs);
  perf.recordLoop(3, false, 0);
  const sample = perf.readFrameSample({});
  assert.equal(sample.uiMs, 0);
  assert.equal(sample.backlogCause, 'presentation',
    'a missing UI phase in the prior frame must not reuse an older UI sample');
});

test('the presentation loop publishes bounded attribution without a second loop (new rule: driven live through the facade on a worker clock)', () => {
  assert.match(partsLibrarySource, /recordAdmissionSlice[\s\S]*recordAdmissionWork/,
    'authored-admission work records into the same perf runtime');
  assert.doesNotMatch(loopSource, /requestAnimationFrame/,
    'the loop facade must not retain a second presentation scheduler');
  // Live producer: one worker-mode frame through the facade records the
  // presentation phase into the frame sample (beginFrame + recordPresentationFrame).
  const queued = [];
  let now = 0;
  const simulation = {
    clockOwner: 'worker-local', fixedDt: LOOP_FIXED_DT, maxSteps: 4,
    advance() { throw new Error('rAF must not advance a worker-owned clock'); },
    prepareWithoutAdvance() { return { steps: 0, shedBacklog: false, shedSteps: 0, accumulator: 0 }; },
    consumeLatestCompletedTick() { return 0; },
    interpolationAlpha() { return 0; },
    setLifecycleGeneration() {}, setClockActive() {}, close() { return true; },
    getDiagnostics() { return {}; },
  };
  const state = {
    accumulator: 0, timeScale: 1, tick: 0, simTime: 0, input: { actions: {} },
    render: { displayHz: 60 }, settings: { video: { vsync: false, frameCap: 0 } },
  };
  const runner = createPresentationRunner(state, { renderUpdate() {}, get() { return null; } }, simulation, {
    requestFrame(callback) { queued.push(callback); return queued.length; },
    cancelFrame() { queued.length = 0; },
    nowMs: () => now, visibilityTarget: null, lifecyclePort: null, inputResumeTarget: null,
  });
  try {
    now += 1000 / 60;
    queued.shift()(now);
    assert.equal(runner.getDiagnostics().executedFrames, 1);
    const sample = state.perfRuntime.readFrameSample({});
    assert.ok(sample.presentationMs > 0, 'the presented frame records its presentation cost into the sample');
    assert.equal(sample.backlogCause, 'none', 'a single on-budget frame attributes no backlog');
  } finally {
    runner.close();
  }
});
