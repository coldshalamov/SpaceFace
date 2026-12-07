// W2-CANVAS-ENCODE — the flight-clip recorder has no main-thread encode. The recorder captures
// the presented picture through WebCodecs only; a host without a codec records no pixels, and
// recording() still returns the pose tape. No canvas encode ever runs on the main thread, and
// status() reads captureBackend webcodecs throughout.
import { stageLoadSession } from '../src/render/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import { installFlightFootage } from '../src/ui/screens/flightFootageCapture.js';

function fakeBrowser() {
  const calls = { toBlob: 0, canvases: 0 };
  let poll = null;
  const saved = {};
  const globals = ['document', 'performance'];
  for (const key of globals) saved[key] = Object.getOwnPropertyDescriptor(globalThis, key);
  const savedTimers = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval };
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => 0 } });
  globalThis.setInterval = (fn) => { poll = fn; return 1; };
  globalThis.clearInterval = () => {};
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      hidden: false,
      addEventListener() {},
      removeEventListener() {},
      createElement(tag) {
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
  };
  const state = {
    mode: 'flight',
    paused: false,
    tick: 6,
    render: stageLoadSession({ renderer: { domElement: source }, canvas: source, 'paint.firstPlayableFrameAt': 0 }),
    replay: { latestPoseSample: { tick: 6, poses: [], events: [] } },
  };
  return {
    calls,
    state,
    poll: async () => { poll(); await Promise.resolve(); },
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

test('a host without a codec records no pixels, never encodes on the main thread, and still returns the pose tape', async () => {
  // This Node scope has no Worker, VideoEncoder or VideoFrame: no codec can be built, exactly
  // the host the recorder must degrade on instead of encoding on the main thread.
  const browser = fakeBrowser();
  let footage = null;
  try {
    footage = installFlightFootage({ on: () => () => {} }, { stateOf: () => browser.state, startDelayMs: 0 });
    await browser.poll();

    assert.equal(browser.calls.toBlob, 0, 'no main-thread JPEG encode');
    assert.equal(browser.calls.canvases, 0, 'no main-thread capture canvas was even built');
    assert.equal(footage.ring.frames.length, 0, 'no frame was recorded as pixels');
    assert.ok(!browser.state.render.flightFootagePresentHook, 'no present hook installs without a VideoFrame');

    const status = footage.status();
    assert.equal(status.captureBackend, 'webcodecs', 'the one backend is WebCodecs');
    assert.equal(status.captureSource, 'presented', 'the one source is the presented picture');
    assert.equal(status.pixelCaptureAvailable, false, 'the status reads unavailable');
    assert.equal(status.pixelCaptureEnabled, false, 'pixel capture stops instead of re-building a dead pipeline');
    assert.equal(status.capturing, false, 'the recorder is not capturing');

    // The pose tape keeps recording even though no pixels do.
    browser.state.tick = 12;
    browser.state.replay.latestPoseSample = { tick: 12, poses: [], events: [] };
    await browser.poll();
    assert.equal(browser.calls.toBlob, 0, 'the poll rebuilt nothing that could encode');
    assert.equal(footage.ring.frames.length, 0);
    const recording = footage.recording();
    assert.ok(recording && recording.poseFrames.length > 0, 'recording() still returns the pose tape');
  } finally {
    footage?.dispose();
    browser.restore();
  }
});
