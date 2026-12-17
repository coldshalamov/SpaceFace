import test from 'node:test';
import assert from 'node:assert/strict';
import { createTerminalArtwork } from '../src/ui/loadingTerminalArt.js';
import { pumpUiFrame, resetUiFrameClockForTests, uiFrameClockBusy } from '../src/ui/uiFrameClock.js';

function fake2dCanvas(calls) {
  const ctx = new Proxy({
    fillStyle: '', globalAlpha: 1, font: '', textAlign: '', textBaseline: '', imageSmoothingEnabled: false,
    createPattern: () => ({}),
    createRadialGradient: () => ({ addColorStop() {} }),
    createLinearGradient: () => ({ addColorStop() {} }),
    measureText: () => ({ width: 10 }),
    clearRect() { calls.total += 1; },
    fillRect() { calls.total += 1; },
    drawImage() { calls.total += 1; },
    fillText() { calls.total += 1; },
  }, {
    get: (o, k) => (k in o ? o[k] : () => {}),
    set: (o, k, v) => { o[k] = v; return true; },
  });
  return {
    width: 640, height: 380, style: {},
    getContext: () => ctx,
    getBoundingClientRect: () => ({ width: 640, height: 380, left: 0, top: 0 }),
    addEventListener() {}, removeEventListener() {},
  };
}

function loadingFixture({ reduced = false } = {}) {
  const calls = { total: 0 };
  const clock = { textContent: '' };
  const pct = { textContent: '' };
  const overlay = {
    querySelector: (sel) => sel === '[data-loading-clock]' ? clock : sel === '[data-loading-pct]' ? pct : null,
    addEventListener() {}, removeEventListener() {},
  };
  const document = {
    documentElement: { classList: { contains: (name) => reduced && name === 'sf-reduce-motion' } },
    createElement: () => fake2dCanvas(calls),
  };
  const canvas = fake2dCanvas(calls);
  return { calls, clock, pct, overlay, document, canvas };
}

test('createTerminalArtwork returns stable control interface', () => {
  resetUiFrameClockForTests();
  const f = loadingFixture();
  const instance = createTerminalArtwork({
    canvas: f.canvas,
    overlay: f.overlay,
    force2D: true,
    document: f.document,
  });

  assert.equal(typeof instance.start, 'function');
  assert.equal(typeof instance.stop, 'function');
  assert.equal(typeof instance.updateProgress, 'function');
  assert.equal(typeof instance.destroy, 'function');

  instance.start();
  instance.updateProgress({ progress: 0.5, id: 'stage_test' });
  pumpUiFrame(16);
  instance.stop();
  assert.equal(uiFrameClockBusy(), false);
  instance.destroy();
});

test('loading film and clock advance by host UI delta, reset on re-entry and discard hidden time', () => {
  resetUiFrameClockForTests();
  const f = loadingFixture();
  const art = createTerminalArtwork({
    canvas: f.canvas,
    overlay: f.overlay,
    force2D: true,
    document: f.document,
  });
  assert.equal(uiFrameClockBusy(), false, 'creating a hidden film schedules no work');
  art.start();
  assert.equal(uiFrameClockBusy(), true, 'start schedules the film on the shared UI clock');
  pumpUiFrame(100); // first frame of the subscription discards the host delta
  assert.equal(f.clock.textContent, '00:00', 'the committed loading clock is shown at once');
  const firstDrawn = f.calls.total;
  assert.ok(firstDrawn > 0, 'the film paints its first frame');
  pumpUiFrame(200); // host uiDt 0.1 s
  assert.ok(f.calls.total > firstDrawn, 'normal UI motion advances on the host clock');
  for (let i = 0; i < 11; i += 1) pumpUiFrame(1200 + (i + 1) * 100);
  assert.equal(f.clock.textContent, '00:01', 'elapsed loading time follows the shared UI delta');

  art.stop();
  assert.equal(uiFrameClockBusy(), false, 'stop releases the film and clock callbacks');
  const stoppedAt = f.calls.total;
  pumpUiFrame(52_000); // hidden gap while stopped
  assert.equal(f.calls.total, stoppedAt, 'no film callback runs while stopped');

  art.start();
  assert.equal(uiFrameClockBusy(), true, 'a re-entry subscribes once');
  assert.equal(f.clock.textContent, '00:00', 're-entry resets the committed clock before any animation');
  pumpUiFrame(52_100); // first frame of the new subscription discards the clamped hidden delta
  assert.equal(f.clock.textContent, '00:00', 'hidden time is not caught up on restore');
  const resumedAt = f.calls.total;
  pumpUiFrame(52_116);
  assert.ok(f.calls.total > resumedAt, 'normal UI motion resumes after re-entry');
  assert.equal(f.clock.textContent, '00:00', 'the loading clock resumes from zero, not from the hidden interval');
  for (let i = 0; i < 10; i += 1) pumpUiFrame(52_116 + (i + 1) * 100);
  assert.equal(f.clock.textContent, '00:01', 'the loading clock continues from the reset entry');

  art.destroy();
  assert.equal(uiFrameClockBusy(), false);
});

test('loading film honours reduced motion and leaves no callback after destroy', () => {
  resetUiFrameClockForTests();
  const f = loadingFixture({ reduced: true });
  const art = createTerminalArtwork({
    canvas: f.canvas,
    overlay: f.overlay,
    force2D: true,
    document: f.document,
  });
  art.start();
  pumpUiFrame(16);
  const afterFirst = f.calls.total;
  assert.ok(afterFirst > 0);
  pumpUiFrame(32);
  pumpUiFrame(1200);
  assert.equal(f.calls.total, afterFirst, 'reduced motion holds the artwork still');
  art.stop();
  assert.equal(uiFrameClockBusy(), false, 'stop releases the telemetry callback too');
  art.destroy();
  assert.equal(uiFrameClockBusy(), false);
  pumpUiFrame(5000);
  assert.equal(f.calls.total, afterFirst);
});
