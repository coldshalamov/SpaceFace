// installFlightFootage must stay out of the opening, and must never encode on the main thread.
//
// The recorder runs a captureStream of the 1832x973 WebGL canvas into a detached video and encodes 10 JPEGs a
// second in a worker. In the 2026-10-13 launch profile its toBlob readback cost ~162 ms inside the first 4.6 s
// of flight (three captures of 35-66 ms each) while the player was still paying for the opening. The stream now
// starts 5 s after the first playable frame (metadata keeps recording during the delay). W2-CANVAS-ENCODE went
// further: with no encoder at all there is no main-thread canvas and no capture, and the status says unavailable.
import assert from 'node:assert/strict';
import test from 'node:test';

import { installFlightFootage } from '../src/ui/screens/flightFootage.js';

function fakeBrowser() {
  const calls = { streams: 0, dimensionWrites: 0, draws: 0 };
  let clock = 0;
  let poll = null;
  const frameCallbacks = [];
  const saved = {
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    performance: Object.getOwnPropertyDescriptor(globalThis, 'performance'),
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  };
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => clock } });
  globalThis.setInterval = (fn) => { poll = fn; return 1; };
  globalThis.clearInterval = () => {};
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      hidden: false,
      addEventListener() {},
      removeEventListener() {},
      createElement(tag) {
        if (tag === 'video') {
          return {
            readyState: 2,
            play: () => Promise.resolve(),
            pause() {}, load() {}, removeAttribute() {},
            requestVideoFrameCallback(fn) { frameCallbacks.push(fn); return frameCallbacks.length; },
            cancelVideoFrameCallback() {},
          };
        }
        let width = 300;
        let height = 150;
        return {
          get width() { return width; },
          set width(value) { calls.dimensionWrites += 1; width = value; },
          get height() { return height; },
          set height(value) { calls.dimensionWrites += 1; height = value; },
          getContext: () => ({ drawImage() { calls.draws += 1; } }),
          toBlob(done) { done(new Blob([new Uint8Array(8)])); },
        };
      },
    },
  });
  const source = {
    width: 1832,
    height: 973,
    captureStream() { calls.streams += 1; return { getTracks: () => [{ stop() {} }] }; },
  };
  const state = {
    mode: 'flight',
    paused: false,
    tick: 6,
    render: { canvas: source, firstPlayableFrameAt: 0 },
    replay: { latestPoseSample: { tick: 6, poses: [], events: [] } },
  };
  return {
    calls,
    state,
    advance(ms) { clock = ms; },
    poll: async () => { poll(); await Promise.resolve(); },
    captureFrame() {
      const callback = frameCallbacks.shift();
      assert.ok(callback, 'a video-frame callback is waiting');
      state.tick += 6;
      state.replay.latestPoseSample.tick = state.tick;
      callback();
    },
    pendingCallbacks: () => frameCallbacks.length,
    restore() {
      for (const key of ['document', 'performance']) {
        if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
        else delete globalThis[key];
      }
      globalThis.setInterval = saved.setInterval;
      globalThis.clearInterval = saved.clearInterval;
    },
  };
}

test('no capture stream exists during the opening; one starts exactly when the delay ends', async () => {
  const browser = fakeBrowser();
  try {
    const footage = installFlightFootage({ on: () => () => {} }, { stateOf: () => browser.state });
    await browser.poll();
    assert.equal(browser.calls.streams, 0, 'the first eligible poll does not start capturing');
    browser.advance(4999);
    await browser.poll();
    assert.equal(browser.calls.streams, 0, 'still inside the 5 s opening');
    browser.advance(5000);
    await browser.poll();
    assert.equal(browser.calls.streams, 1, 'capture starts once the delay has passed');
    await browser.poll();
    assert.equal(browser.calls.streams, 1, 'and is not restarted on later polls');
    footage.dispose();
  } finally {
    browser.restore();
  }
});

test('a new game restarts the opening window from its own first playable frame', async () => {
  const browser = fakeBrowser();
  try {
    const handlers = new Map();
    const bus = { on(event, fn) { handlers.set(event, fn); return () => handlers.delete(event); } };
    const footage = installFlightFootage(bus, { stateOf: () => browser.state });
    browser.advance(1000);
    await browser.poll();
    browser.advance(6000);
    await browser.poll();
    assert.equal(browser.calls.streams, 1, 'the first flight is past its opening and capturing');

    handlers.get('game:new')();
    assert.equal(footage.status().capturing, false, 'a new game stops the old stream');
    browser.state.render.firstPlayableFrameAt = 7000; // the new game's own first picture
    browser.advance(8000);
    await browser.poll();
    assert.equal(browser.calls.streams, 1, 'one second into the new flight: no new stream yet');
    browser.advance(12000);
    await browser.poll();
    assert.equal(browser.calls.streams, 2, 'five seconds after the new first picture it captures again');
    footage.dispose();
  } finally {
    browser.restore();
  }
});

test('startDelayMs 0 keeps the old immediate start for callers that need opening pixels', async () => {
  const browser = fakeBrowser();
  try {
    const footage = installFlightFootage({ on: () => () => {} }, { stateOf: () => browser.state, startDelayMs: 0 });
    await browser.poll();
    assert.equal(browser.calls.streams, 1);
    footage.dispose();
  } finally {
    browser.restore();
  }
});

test('with no encoder at all, the first frame stops capture and no main-thread canvas is ever built', async () => {
  const browser = fakeBrowser();
  try {
    // This scope has no Worker, OffscreenCanvas or createImageBitmap, so no worker slot can be
    // built and no codec exists: capture is unavailable. The old fallback built a 2D canvas,
    // drew the frame and JPEG-encoded it with toBlob on the main thread — that path is gone.
    const footage = installFlightFootage({ on: () => () => {} }, { stateOf: () => browser.state, startDelayMs: 0 });
    await browser.poll();
    browser.captureFrame();
    assert.equal(browser.pendingCallbacks(), 0, 'the video callback chain ended: capture stopped');
    assert.equal(footage.ring.frames.length, 0, 'no frame was recorded as pixels');
    assert.equal(browser.calls.dimensionWrites, 0, 'no main-thread canvas was even built, let alone resized');
    assert.equal(browser.calls.draws, 0, 'no main-thread 2D draw');
    const status = footage.status();
    assert.equal(status.pixelCaptureAvailable, false, 'the status reads unavailable');
    assert.equal(status.capturing, false, 'the recorder is not capturing');
    footage.dispose();
  } finally {
    browser.restore();
  }
});
