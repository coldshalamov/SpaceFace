import { stageLoadSession } from '../src/core/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';
import { observePlayerFlightCadence } from '../scripts/lib/playerFlightCadence.mjs';

function stubPage(t) {
  const previous = globalThis.window;
  t.after(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
  let now = 1_000;
  let timer;
  let cleared = false;
  const render = stageLoadSession({ 'paint.firstPlayableFrameAt': 900, frameCap: 60, admissionRunGeneration: 1,
    readWorldRaster: () => ({ width: 1280, height: 720, path: 'bloom' }) });
  const frameTruth = { startedAtMs: 500, frames: {
    size: 4, count: 4, write: 1, columns: {
      wallMs: [612, 490, 510, 590], rawFrameDtMs: [900, 901, 17, 33], callbackMs: [902, 903, 5, 25],
      renderPrepareMs: [904, 905, 3, 5], renderDrawMs: [906, 907, 4, 18],
    },
  }, replies: { size: 2, count: 1, write: 1, columns: {
    wallMs: [550, 0], stepsMs: [8, 0], steps: [5, 0], stallMs: [19, 0],
  } },
  timeline: [
    { kind: 'longtask', startMs: 990, durationMs: 40 },
    { kind: 'long-animation-frame', startMs: 1075, durationMs: 100, scripts: [{ sourceURL: 'renderer.js' }] },
    { kind: 'longtask', startMs: 1_101, durationMs: 800 },
    { kind: 'gc', startMs: 1002, durationMs: 200 },
  ] };
  const state = { mode: 'flight', world: {}, render, frameTruth,
    settings: { video: { resolution: 720, qualityPreset: 'medium', qualityMode: 'manual' } } };
  const frame = { committedPicture: { admissionGeneration: 1, timeOrigin: 130, monotonicMs: 900 } };
  globalThis.window = { SF: { state, loop: { getPresentationFrame: () => frame } },
    performance: { now: () => now, timeOrigin: 100 },
    setTimeout(callback) { timer = callback; return 1; }, clearTimeout() { cleared = true; } };
  return { state, render, frame, at: (value) => { now = value; }, runTimer: () => timer(), wasCleared: () => cleared };
}

test('cadence uses accepted world submissions and retained work from one bounded browser window', (t) => {
  const f = stubPage(t);
  assert.equal(observePlayerFlightCadence({ durationMs: 100 }).status, 'armed');
  const witness = window.__SF_WORLD_DRAW_WITNESS__;
  f.state.simTime = 0;
  f.at(1005); witness(f.render);
  f.at(1009); witness({});
  f.at(1020); f.frame.committedPicture.admissionGeneration = 2; witness(f.render);
  f.frame.committedPicture.admissionGeneration = 1;
  f.state.simTime = 0.060;
  f.at(1080); witness(f.render);
  f.state.simTime = 20;
  f.at(1110); witness(f.render);
  assert.equal(window.__SF_WORLD_DRAW_WITNESS__, undefined);
  const result = observePlayerFlightCadence();
  assert.equal(result.status, 'captured');
  assert.equal(result.endedAtMs, 1100);
  assert.equal(result.fixed720Balanced, true);
  assert.equal(result.submits, 3);
  assert.equal(result.pace, 0.8, 'only accepted submissions inside the window set the pace');
  assert.deepEqual(result.intervalMs, { count: 2, p50: 15, p95: 60, p99: 60, max: 60 });
  assert.deepEqual(result.pictureAgeAtSubmitMs, { count: 2, p50: 75, p95: 150, p99: 150, max: 150 });
  assert.equal(result.leadingWaitMs, 5);
  assert.equal(result.trailingWaitMs, 20);
  assert.equal(result.browserCallback.max, 33);
  assert.deepEqual(result.frameGroups.map(row => [row.group, row.p99]), [['renderDrawMs', 18], ['renderPrepareMs', 5]]);
  assert.equal(result.workerReplyGroups.stepsMs.p99, 8);
  assert.equal(result.workerReplyGroups.steps.p99, 5);
  assert.equal(result.workerReplyGroups.stallMs.p99, 19);
  assert.deepEqual(result.longWork.map(row => [row.kind, row.overlapMs]), [['longtask', 30], ['long-animation-frame', 25]]);
  assert.equal(result.longWork[1].scripts[0].sourceURL, 'renderer.js');
  assert.equal(f.wasCleared(), true);
  assert.equal(observePlayerFlightCadence().status, 'unavailable');
});

test('cadence leaves existing witnesses alone and flags interrupted captures', (t) => {
  const f = stubPage(t);
  const foreign = () => {};
  window.__SF_WORLD_DRAW_WITNESS__ = foreign;
  assert.deepEqual(observePlayerFlightCadence({ durationMs: 100 }), { status: 'unavailable', reason: 'draw-witness-in-use' });
  assert.equal(window.__SF_WORLD_DRAW_WITNESS__, foreign);
  delete window.__SF_WORLD_DRAW_WITNESS__;
  assert.equal(observePlayerFlightCadence({ durationMs: 100 }).status, 'armed');
  f.at(1040);
  window.__SF_WORLD_DRAW_WITNESS__ = foreign;
  const result = observePlayerFlightCadence();
  assert.equal(result.status, 'incomplete');
  assert.equal(result.witnessReplaced, true);
  assert.equal(result.intervalMs.p99, null);
  assert.equal(window.__SF_WORLD_DRAW_WITNESS__, foreign);
});

test('the page deadline removes the recorder even when the closing evaluation never arrives', (t) => {
  const f = stubPage(t);
  assert.equal(observePlayerFlightCadence({ durationMs: 100 }).status, 'armed');
  f.at(1020); window.__SF_WORLD_DRAW_WITNESS__(f.render);
  f.at(1040); window.__SF_WORLD_DRAW_WITNESS__(f.render);
  f.at(1100); f.runTimer();
  assert.equal(window.__SF_WORLD_DRAW_WITNESS__, undefined);
  assert.equal(observePlayerFlightCadence().status, 'captured');
});

test('the native Swarm window retains all 7,200 accepted pictures over 120 seconds', (t) => {
  const f = stubPage(t);
  f.state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1, retireToken: 4 };
  const durationMs = 120_000;
  assert.equal(observePlayerFlightCadence({ durationMs }).status, 'armed');
  const witness = window.__SF_WORLD_DRAW_WITNESS__;
  for (let frame = 1; frame <= 7200; frame++) {
    f.at(1000 + frame * 1000 / 60);
    if (frame === 6001) f.state.run = { ...f.state.run, wave: 2 };
    witness(f.render);
  }
  const receipt = observePlayerFlightCadence();
  assert.equal(receipt.status, 'captured');
  assert.equal(receipt.requestedMs, durationMs);
  assert.equal(receipt.measuredMs, durationMs);
  assert.equal(receipt.overflow, false);
  assert.equal(receipt.submits, 7200);
  assert.equal(receipt.intervalMs.count, 7199);
  assert.deepEqual([receipt.startRound, receipt.endRound], [1, 2]);
});

test('the native Swarm window records a pause even if the same run resumes', (t) => {
  const f = stubPage(t);
  f.state.run = { kind: 'survival', ruleset: 'swarm', phase: 'active', wave: 1, retireToken: 4 };
  f.state.timeScale = 1;
  assert.equal(observePlayerFlightCadence({ durationMs: 120_000 }).status, 'armed');
  const witness = window.__SF_WORLD_DRAW_WITNESS__;
  f.at(1020); witness(f.render);
  f.at(1040); f.state.timeScale = 0; witness(f.render);
  f.at(1060); f.state.timeScale = 1; witness(f.render);
  f.at(121000);
  const receipt = observePlayerFlightCadence();
  assert.equal(receipt.sameFlight, true);
  assert.equal(receipt.status, 'incomplete');
  assert.equal(receipt.interruption, 'simulation-paused');
});
