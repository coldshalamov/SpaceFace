// W2-CANVAS-ENCODE — the flight-clip recorder has no main-thread encode. With no worker encoder
// and no WebCodecs backend, a frame is closed, the recorder stops, and its status reads
// unavailable — the Clips screen says clips are unavailable instead of quietly showing an
// empty reel. canvas.toBlob never runs, and no main-thread canvas is ever built for capture.
import assert from 'node:assert/strict';
import test from 'node:test';

import { installFlightFootage } from '../src/ui/screens/flightFootage.js';

function fakeBrowser() {
  const calls = { streams: 0, toBlob: 0, canvases: 0 };
  let poll = null;
  const frameCallbacks = [];
  const saved = {};
  const globals = ['document', 'performance'];
  for (const key of globals) saved[key] = Object.getOwnPropertyDescriptor(globalThis, key);
  const savedTimers = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval };
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => 0 } });
  globalThis.setInterval = (fn) => { poll = fn; return 1; };
  globalThis.clearInterval = () => {};
  const video = {
    readyState: 2,
    play: () => Promise.resolve(),
    pause() {}, load() {}, removeAttribute() {},
    requestVideoFrameCallback(fn) { frameCallbacks.push(fn); return frameCallbacks.length; },
    cancelVideoFrameCallback() {},
  };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      hidden: false,
      addEventListener() {},
      removeEventListener() {},
      createElement(tag) {
        if (tag === 'video') return video;
        calls.canvases += 1;
        return {
          width: 300,
          height: 150,
          getContext: () => ({ drawImage() {} }),
          toBlob(done) { calls.toBlob += 1; done(new Blob([new Uint8Array(8)])); },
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
    poll: async () => { poll(); await Promise.resolve(); },
    async captureFrame() {
      const callback = frameCallbacks.shift();
      assert.ok(callback, 'a video-frame callback is waiting');
      state.tick += 6;
      state.replay.latestPoseSample.tick = state.tick;
      callback();
      for (let i = 0; i < 6; i += 1) await Promise.resolve();
    },
    pendingCallbacks: () => frameCallbacks.length,
    restore() {
      for (const key of globals) {
        if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
        else delete globalThis[key];
      }
      globalThis.setInterval = savedTimers.setInterval;
      globalThis.clearInterval = savedTimers.clearInterval;
    },
  };
}

test('with no worker encoder and no WebCodecs backend, a frame marks capture unavailable and never encodes on the main thread', async () => {
  // This Node scope has no Worker, OffscreenCanvas, createImageBitmap or VideoEncoder: both the
  // worker slots and the codec are unbuildable — exactly the host the old fallback encoded on.
  const browser = fakeBrowser();
  let footage = null;
  try {
    footage = installFlightFootage({ on: () => () => {} }, { stateOf: () => browser.state, startDelayMs: 0 });
    await browser.poll();
    assert.equal(browser.calls.streams, 1, 'the established stream arm is what the recorder fell back to');

    await browser.captureFrame();
    assert.equal(browser.calls.toBlob, 0, 'no main-thread JPEG encode');
    assert.equal(browser.calls.canvases, 0, 'no main-thread capture canvas was even built');
    assert.equal(footage.ring.frames.length, 0, 'the frame was closed, not recorded as pixels');

    const status = footage.status();
    assert.equal(status.pixelCaptureAvailable, false, 'the status reads unavailable');
    assert.equal(status.pixelCaptureEnabled, false, 'pixel capture stops instead of re-building a dead pipeline');
    assert.equal(status.capturing, false, 'the recorder is not capturing');

    // The video callback chain ended: nothing re-arms a recorder that cannot encode, so a
    // later frame can never resurrect the pipeline or reach canvas.toBlob.
    assert.equal(browser.pendingCallbacks(), 0, 'no video-frame callback is waiting');
    await browser.poll();
    assert.equal(browser.calls.toBlob, 0, 'the poll rebuilt nothing that could encode');
    assert.equal(footage.ring.frames.length, 0);
  } finally {
    footage?.dispose();
    browser.restore();
  }
});
