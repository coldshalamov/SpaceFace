import assert from 'node:assert/strict';
import test from 'node:test';
import { installSoakFrameRecorder } from '../scripts/lib/soakFrameRecorder.mjs';
import { summarizeSoakStatus, sustainedFlightP99Verdict } from '../scripts/soak.mjs';
import { getLoadSession } from '../src/render/loadSession.js';

function recorder() {
  const origin = 2700;
  let now = origin;
  let nextFrame;
  let visibilityListener;
  const state = { mode: 'flight', timeScale: 1, render: { worldSubmittedFrames: 0 }, ui: {},
    run: { kind: 'adventure', phase: 'inactive' } };
  const document = {
    visibilityState: 'visible',
    addEventListener(_type, fn) { visibilityListener = fn; },
    removeEventListener() { visibilityListener = null; },
  };
  const host = {
    document, SF: { state }, performance: { now: () => now },
    requestAnimationFrame(fn) { nextFrame = fn; },
  };
  installSoakFrameRecorder(host, { compareFlight: true });
  const advance = (delta, submitted = true) => {
    now += delta;
    if (submitted) state.render.worldSubmittedFrames++;
    const frame = nextFrame;
    nextFrame = null;
    frame(now);
  };
  const open = (minute) => {
    state.mode = 'flight';
    advance(origin + minute * 60_000 - now);
  };
  const close = (minute) => {
    state.mode = 'paused';
    advance(10);
    advance(origin + minute * 60_000 + 1 - now);
  };
  const visibility = (value) => {
    document.visibilityState = value;
    visibilityListener();
  };
  return { recorder: host.__soakFrames, state, advance, open, close, visibility, at: () => now };
}

function capturedWindows(lateMs) {
  const fixture = recorder();
  const { advance, open, close, at, state, visibility } = fixture;
  open(10);
  const forcedStart = at() + 1;
  advance(400);
  fixture.recorder.dropRange(forcedStart, at());

  state.mode = 'loading';
  advance(300);
  state.mode = 'flight';
  getLoadSession(state.render).veil.holdsSim = true;
  advance(300);
  getLoadSession(state.render).veil.holdsSim = false;
  state.mode = 'paused';
  advance(400);
  state.mode = 'flight';
  visibility('hidden');
  advance(1000, false);
  visibility('visible');
  advance(600);

  for (let i = 0; i < 200; i++) advance(20);
  for (let i = 0; i < 3; i++) {
    advance(20, false);
    advance(20, false);
    advance(20);
  }
  close(20);
  open(110);
  for (let i = 0; i < 100; i++) advance(lateMs);
  close(120);
  return fixture.recorder.flightComparison();
}

const status = verdict => summarizeSoakStatus({ verdicts: [verdict], fatal: null, consoleErrors: [] });

test('p99 uses raw completed flight intervals and excludes setup, paused, hidden and forced GC intervals', () => {
  const windows = capturedWindows(66);
  assert.deepEqual(windows, [
    { startMinute: 10, endMinute: 20, complete: true, missing: false, count: 203, p99Ms: 60 },
    { startMinute: 110, endMinute: 120, complete: true, missing: false, count: 100, p99Ms: 66 },
  ]);
  assert.deepEqual(status(sustainedFlightP99Verdict(windows, 120)), { verdict: 'PASS', exitCode: 0 });
  assert.deepEqual(status(sustainedFlightP99Verdict(capturedWindows(67), 120)), { verdict: 'FAIL', exitCode: 1 });
});

test('a long soak fails a missing, unfinished or nonadvancing world-frame window', () => {
  const fixture = recorder();
  fixture.open(10);
  for (let i = 0; i < 100; i++) fixture.advance(16);
  fixture.close(20);
  fixture.open(110);
  for (let i = 0; i < 100; i++) fixture.advance(16);
  assert.equal(status(sustainedFlightP99Verdict(fixture.recorder.flightComparison(), 120)).verdict, 'FAIL');
  fixture.advance(10_001, false);
  fixture.close(120);
  const windows = fixture.recorder.flightComparison();
  assert.equal(windows[1].missing, true);
  assert.equal(status(sustainedFlightP99Verdict(windows, 120)).verdict, 'FAIL');
  assert.equal(status(sustainedFlightP99Verdict(null, 120)).verdict, 'FAIL');
  assert.equal(sustainedFlightP99Verdict(null, 10), null);
});
