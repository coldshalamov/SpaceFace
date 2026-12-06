import assert from 'node:assert/strict';
import test from 'node:test';

import {
  HITCH_THRESHOLD_MS,
  accumulateHitch,
  classifyHitchFrame,
  createHitchHistogram,
  hitchCoverage,
  hitchHistogramReport,
  hitchThresholdForBudget,
  isHitchFrame,
} from '../src/render/hitchClassifier.js';
import { ensurePerfRuntime } from '../src/core/perfRuntime.js';

test('frames inside two vsyncs are not hitches', () => {
  assert.equal(isHitchFrame(16.6), false);
  assert.equal(isHitchFrame(32), false);
  assert.equal(isHitchFrame(32.1), true);
  assert.equal(classifyHitchFrame({ frameMs: 16.8, compileMs: 12 }), null);
});

test('a capped cadence never calls a healthy presented frame a hitch', () => {
  const at30 = hitchThresholdForBudget(1000 / 30);
  assert.equal(at30, 50);
  assert.equal(isHitchFrame(33.3, at30), false, 'a 30 Hz present is on time');
  assert.equal(isHitchFrame(49.9, at30), false);
  assert.equal(isHitchFrame(66.7, at30), true, 'a dropped present at 30 Hz is a hitch');
  assert.equal(isHitchFrame(18, hitchThresholdForBudget(1000 / 60)), false);
});

test('a named phase that owns the excess is the hitch owner', () => {
  const compile = classifyHitchFrame({
    frameMs: 80,
    compileMs: 50,
    presentMs: 8,
    simMs: 4,
  });
  assert.equal(compile.owner, 'compile');
  assert.equal(compile.attributed, true);
  assert.ok(compile.ownerMs >= 50);

  const compose = classifyHitchFrame({
    frameMs: 180,
    composeMs: 140,
    presentMs: 10,
  });
  assert.equal(compose.owner, 'compose');

  const unknown = classifyHitchFrame({
    frameMs: 90,
    presentMs: 4,
    simMs: 3,
  });
  assert.equal(unknown.owner, 'unknown');
  assert.equal(unknown.attributed, false);
});

test('a nearly coextensive detailed phase outranks its broad container, but a sliver does not', () => {
  assert.equal(classifyHitchFrame({ frameMs: 60, compileMs: 40, presentMs: 45 }).owner, 'compile');
  assert.equal(classifyHitchFrame({ frameMs: 60, compileMs: 10, simMs: 40 }).owner, 'sim');
});

test('histogram coverage is the share of named hitch owners', () => {
  const histogram = createHitchHistogram();
  accumulateHitch(histogram, null);
  accumulateHitch(histogram, classifyHitchFrame({ frameMs: 90, compileMs: 60 }));
  accumulateHitch(histogram, classifyHitchFrame({ frameMs: 70, uploadMs: 40 }));
  accumulateHitch(histogram, classifyHitchFrame({ frameMs: 80 }));
  const report = hitchHistogramReport(histogram);
  assert.equal(report.frames, 4);
  assert.equal(report.hitches, 3);
  assert.equal(report.named, 2);
  assert.equal(report.unknown, 1);
  assert.ok(hitchCoverage(histogram) > 0.6);
  assert.equal(report.counts.compile, 1);
  assert.equal(report.counts.upload, 1);
  assert.equal(report.firstHitches, 1);
  assert.equal(report.echoHitches, 2);
  assert.equal(report.longestStreak, 3);
  assert.ok(HITCH_THRESHOLD_MS > 16);
});

test('hitch run accounting separates first misses from echo misses', () => {
  const histogram = createHitchHistogram();
  accumulateHitch(histogram, classifyHitchFrame({ frameMs: 50, simMs: 40 }));
  accumulateHitch(histogram, classifyHitchFrame({ frameMs: 55, simMs: 42 }));
  accumulateHitch(histogram, null);
  accumulateHitch(histogram, classifyHitchFrame({ frameMs: 60, presentMs: 45 }));
  const report = hitchHistogramReport(histogram);
  assert.equal(report.firstHitches, 2);
  assert.equal(report.echoHitches, 1);
  assert.equal(report.longestStreak, 2);
});

test('vfx-owned hitches are named vfx', () => {
  const classified = classifyHitchFrame({ frameMs: 50, vfxMs: 30, simMs: 2 });
  assert.equal(classified.owner, 'vfx');
  assert.equal(classified.attributed, true);
});

test('an external callback gap is named scheduling only when it owns the frame', () => {
  const scheduled = classifyHitchFrame({ frameMs: 50, scheduleMs: 38, presentMs: 4 });
  assert.equal(scheduled.owner, 'externalScheduling');
  assert.equal(scheduled.attributed, true);

  const sliver = classifyHitchFrame({ frameMs: 36, scheduleMs: 6, presentMs: 5 });
  assert.equal(sliver.owner, 'unknown');
  assert.equal(sliver.attributed, false);
});

test('untracked callback and feel work remain distinct owners', () => {
  assert.equal(classifyHitchFrame({ frameMs: 70, untrackedMs: 45 }).owner, 'callbackUntracked');
  assert.equal(classifyHitchFrame({ frameMs: 50, feelMs: 30 }).owner, 'feel');
});

test('a one-vsync hitch is unknown unless one phase owns the frame', () => {
  const classified = classifyHitchFrame({ frameMs: 36, presentMs: 6, simMs: 5 });
  assert.equal(classified.owner, 'unknown');
  assert.equal(classified.attributed, false);
});

test('an admission stall on the interval that just ended is named admission', () => {
  const state = { entityList: [], settings: { video: {} } };
  const perf = ensurePerfRuntime(state);
  perf.setHitchAttributionEnabled(true);
  perf.beginFrame(0.016);
  perf.recordAdmissionWork(250);
  perf.beginFrame(0.27);
  const report = perf.getHitchHistogram();
  assert.equal(report.counts.admission, 1);
});

test('live hitch attribution pairs the interval with the previous frame phases', () => {
  const state = { entityList: [], settings: { video: {} } };
  const perf = ensurePerfRuntime(state);
  perf.setHitchAttributionEnabled(true);
  perf.beginFrame(0.016);
  perf.recordSimFrame(60);
  perf.recordFrameCallback(60);
  perf.beginFrame(0.062);
  const report = perf.getHitchHistogram();
  assert.equal(report.hitches, 1);
  assert.equal(report.counts.sim, 1);
});

test('live sim attribution uses total sim-frame work, not only the final fixed step', () => {
  const state = { entityList: [], settings: { video: {} } };
  const perf = ensurePerfRuntime(state);
  perf.setHitchAttributionEnabled(true);
  perf.beginFrame(0.016, 0, 0);
  perf.recordStepTotal(5);
  perf.recordSimFrame(40);
  perf.recordFrameCallback(45);
  perf.beginFrame(0.05, 50, 50);
  const report = perf.getHitchHistogram();
  assert.equal(report.counts.sim, 1);
});

test('live callback-untracked attribution uses the preceding callback remainder', () => {
  const state = { entityList: [], settings: { video: {} } };
  const perf = ensurePerfRuntime(state);
  perf.setHitchAttributionEnabled(true);
  perf.beginFrame(0.016, 0, 0);
  perf.recordFrameCallback(40);
  perf.beginFrame(0.05, 50, 50);
  const report = perf.getHitchHistogram();
  assert.equal(report.counts.callbackUntracked, 1);
});

test('live hitch attribution uses the callback gap for the interval that just ended', () => {
  const state = { entityList: [], settings: { video: {} } };
  const perf = ensurePerfRuntime(state);
  perf.setHitchAttributionEnabled(true);
  perf.beginFrame(0.016, 0, 0);
  perf.recordFrameCallback(5);
  perf.beginFrame(0.05, 50, 50);
  const report = perf.getHitchHistogram();
  assert.equal(report.hitches, 1);
  assert.equal(report.counts.externalScheduling, 1);
  assert.equal(report.unknown, 0);
});

test('live hitch attribution joins detailed render work to the exact frame', () => {
  for (const [label, owner] of [
    ['pipelineAdmissionSync', 'compile'],
    ['gpuResidencyUpload', 'upload'],
    ['compose', 'compose'],
    ['bloomScene', 'bloom'],
  ]) {
    const state = { entityList: [], settings: { video: {} } };
    const perf = ensurePerfRuntime(state);
    perf.setRenderWorkEnabled(true);
    perf.setHitchAttributionEnabled(true);
    perf.beginFrame(0.016, 0, 0);
    perf.recordPhase('render', 45);
    perf.recordRenderWork(label, 35);
    perf.recordFrameCallback(50);
    perf.beginFrame(0.05, 50, 50);
    const report = perf.getHitchHistogram();
    assert.equal(report.counts[owner], 1, `${label} should map to ${owner}`);
    assert.equal(report.counts.present, 0, `${label} should be removed from the present residual`);
  }
});

test('completed autosave blocking work is available to the next hitch interval', () => {
  const state = { entityList: [], settings: { video: {} } };
  const perf = ensurePerfRuntime(state);
  perf.setHitchAttributionEnabled(true);
  perf.beginFrame(0.016, 0, 0);
  perf.recordSave({ autosave: true, elapsedMs: 45, totalBlockingMs: 40, ok: true });
  perf.recordFrameCallback(45);
  perf.beginFrame(0.05, 50, 50);
  const report = perf.getHitchHistogram();
  assert.equal(report.counts.autosave, 1);
});

test('live hitch attribution is off by default and reset clears the ring', () => {
  const state = { entityList: [], settings: { video: {} } };
  const perf = ensurePerfRuntime(state);
  assert.equal(perf.hitchAttributionEnabled, false);
  perf.setHitchAttributionEnabled(true);
  perf.recordLoop(1, false, 0, 0);
  state.accumulator = 0;
  perf.beginFrame?.(0.05, 0, 0, 16.7);
  if (typeof perf.recordFrameDt === 'function') perf.recordFrameDt(40);
  // Interval comes from lastFrameDtMs when the loop has one.
  perf.recordFrameCallback(5);
  perf.reset();
  const report = perf.getHitchHistogram();
  assert.equal(report.frames, 0);
  assert.equal(report.hitches, 0);
});
