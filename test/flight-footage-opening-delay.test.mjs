// installFlightFootage must stay out of the opening, and must never encode on the main thread.
//
// The recorder captures the presented picture through WebCodecs only. In the 2026-10-13 launch
// profile encoding cost ~162 ms inside the first 4.6 s of flight (three captures of 35-66 ms
// each) while the player was still paying for the opening. The recorder now starts 5 s after
// the first playable frame (metadata keeps recording during the delay). With no codec at all
// there is no encode, no main-thread canvas and no capture, and the status says unavailable.
import { stageLoadSession } from '../src/render/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import { installFlightFootage } from '../src/ui/screens/flightFootageCapture.js';
import { getLoadSession } from '../src/render/loadSession.js';

class FakeWorker {
  static instances = [];
  constructor() { this.posted = []; this.terminated = false; FakeWorker.instances.push(this); }
  postMessage(data) { this.posted.push(data); }
  terminate() { this.terminated = true; }
}

function fakeBrowser() {
  const calls = { canvases: 0, dimensionWrites: 0, draws: 0 };
  let clock = 0;
  let poll = null;
  const saved = {
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    performance: Object.getOwnPropertyDescriptor(globalThis, 'performance'),
    Worker: Object.getOwnPropertyDescriptor(globalThis, 'Worker'),
    Blob: Object.getOwnPropertyDescriptor(globalThis, 'Blob'),
    URL: Object.getOwnPropertyDescriptor(globalThis, 'URL'),
    VideoEncoder: Object.getOwnPropertyDescriptor(globalThis, 'VideoEncoder'),
    VideoFrame: Object.getOwnPropertyDescriptor(globalThis, 'VideoFrame'),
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
        calls.canvases += 1;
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
  Object.defineProperty(globalThis, 'Worker', { configurable: true, writable: true, value: FakeWorker });
  Object.defineProperty(globalThis, 'Blob', { configurable: true, writable: true, value: Blob });
  Object.defineProperty(globalThis, 'URL', { configurable: true, writable: true, value: {
    createObjectURL() { return 'blob:opening'; }, revokeObjectURL() {},
  } });
  Object.defineProperty(globalThis, 'VideoEncoder', { configurable: true, writable: true, value: class VideoEncoder {} });
  class Frame {
    constructor(canvas, { timestamp }) { this.canvas = canvas; this.timestamp = timestamp; this.displayWidth = canvas?.width; this.displayHeight = canvas?.height; }
    close() { this.closed = true; }
  }
  Object.defineProperty(globalThis, 'VideoFrame', { configurable: true, writable: true, value: Frame });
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
    advance(ms) { clock = ms; },
    poll: async () => { poll(); await Promise.resolve(); },
    hook: () => state.render.flightFootagePresentHook,
    restore() {
      for (const key of ['document', 'performance', 'Worker', 'Blob', 'URL', 'VideoEncoder', 'VideoFrame']) {
        if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
        else delete globalThis[key];
      }
      globalThis.setInterval = saved.setInterval;
      globalThis.clearInterval = saved.clearInterval;
    },
  };
}

test('no capture exists during the opening; the present hook installs exactly when the delay ends', async () => {
  const browser = fakeBrowser();
  try {
    const footage = installFlightFootage({ on: () => () => {} }, { stateOf: () => browser.state });
    await browser.poll();
    assert.ok(!browser.hook(), 'the first eligible poll does not start capturing');
    assert.equal(footage.status().capturing, false);
    browser.advance(4999);
    await browser.poll();
    assert.ok(!browser.hook(), 'still inside the 5 s opening');
    browser.advance(5000);
    await browser.poll();
    assert.equal(typeof browser.hook(), 'function', 'capture starts once the delay has passed');
    assert.equal(footage.status().capturing, true);
    const hook = browser.hook();
    await browser.poll();
    assert.equal(browser.hook(), hook, 'and is not restarted on later polls');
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
    assert.equal(typeof browser.hook(), 'function', 'the first flight is past its opening and capturing');

    handlers.get('game:new')();
    assert.equal(footage.ring.frames.length, 0, 'a new game clears the old ring');
    getLoadSession(browser.state.render).paint.firstPlayableFrameAt = 7000; // the new game's own first picture
    browser.advance(8000);
    await browser.poll();
    browser.hook()?.(browser.state.render.renderer.domElement);
    assert.equal(footage.status().activeReadbackJobs, 0, 'one second into the new flight: no new capture yet');
    browser.advance(12000);
    await browser.poll();
    browser.hook()?.(browser.state.render.renderer.domElement);
    assert.equal(footage.status().activeReadbackJobs, 1, 'five seconds after the new first picture it captures again');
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
    assert.equal(typeof browser.hook(), 'function');
    footage.dispose();
  } finally {
    browser.restore();
  }
});

test('with no codec at all, the recorder records no pixels, builds no main-thread canvas, and the pose tape still records', async () => {
  const browser = fakeBrowser();
  try {
    // No Worker/VideoEncoder here means no codec can be built and no capture is available.
    // The old fallback built a 2D canvas, drew the frame and JPEG-encoded it with toBlob on
    // the main thread — that path is gone.
    delete globalThis.VideoEncoder;
    delete globalThis.VideoFrame;
    const footage = installFlightFootage({ on: () => () => {} }, { stateOf: () => browser.state, startDelayMs: 0 });
    await browser.poll();
    assert.ok(!browser.hook(), 'no present hook installs without a VideoFrame');
    assert.equal(browser.calls.dimensionWrites, 0, 'no main-thread canvas was even built, let alone resized');
    assert.equal(browser.calls.draws, 0, 'no main-thread 2D draw');
    assert.equal(browser.calls.canvases, 0, 'no element was created for capture');
    assert.equal(footage.ring.frames.length, 0, 'no frame was recorded as pixels');
    const status = footage.status();
    assert.equal(status.captureBackend, 'webcodecs', 'the one backend is WebCodecs');
    assert.equal(status.pixelCaptureAvailable, false, 'the status reads unavailable');
    assert.equal(status.capturing, false, 'the recorder is not capturing');
    const recording = footage.recording();
    assert.ok(recording && recording.poseFrames.length > 0, 'recording() still returns the pose tape');
    footage.dispose();
  } finally {
    browser.restore();
  }
});
