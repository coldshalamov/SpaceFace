import { stageLoadSession } from '../src/render/loadSession.js';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { installFlightFootage } from '../src/ui/screens/flightFootageCapture.js';

const rendererSource = readFileSync(new URL('../src/render/renderer.js', import.meta.url), 'utf8');

class FakeWorker {
  static instances = [];

  constructor(url, options) {
    this.url = url;
    this.options = options;
    this.posted = [];
    this.terminated = false;
    FakeWorker.instances.push(this);
  }

  postMessage(data, transfer) {
    this.posted.push({ data, transfer });
    if (this.options.name === 'spaceface-footage-video') {
      if (data.kind === 'configure') {
        queueMicrotask(() => this.onmessage?.({ data: {
          kind: 'ready',
          config: { codec: 'vp8', width: 640, height: 340, framerate: 10 },
        } }));
      } else if (data.kind === 'encode') {
        queueMicrotask(() => this.onmessage?.({ data: {
          kind: 'chunk',
          id: data.id,
          type: 'key',
          timestamp: 1000,
          data: new Uint8Array([1, 2, 3, 4]).buffer,
          decoderConfig: { codec: 'vp8', codedWidth: 640, codedHeight: 340 },
          codec: 'vp8',
        } }));
      }
    }
  }

  terminate() { this.terminated = true; }
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function installBrowser({ withVideoFrame = true } = {}) {
  const saved = new Map();
  for (const name of ['document', 'performance', 'Worker', 'Blob', 'OffscreenCanvas', 'URL', 'VideoEncoder', 'VideoFrame', 'createImageBitmap']) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
  const savedTimers = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval };
  const calls = { frames: [], bitmaps: 0 };
  let poll = null;
  let visibility = null;
  FakeWorker.instances.length = 0;

  const source = {
    width: 1466,
    height: 779,
  };
  const document = {
    hidden: false,
    addEventListener(type, listener) { if (type === 'visibilitychange') visibility = listener; },
    removeEventListener() {},
    createElement() {
      return {
        width: 0,
        height: 0,
        getContext: () => ({ drawImage() {} }),
      };
    },
  };
  const renderer = { domElement: source };
  const state = {
    mode: 'flight',
    paused: false,
    tick: 6,
    render: stageLoadSession({ renderer, canvas: source, 'paint.firstPlayableFrameAt': 0 }),
    replay: { latestPoseSample: { tick: 6, poses: [], events: [] } },
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => 5000 } });
  Object.defineProperty(globalThis, 'Worker', { configurable: true, writable: true, value: FakeWorker });
  Object.defineProperty(globalThis, 'Blob', { configurable: true, writable: true, value: Blob });
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, writable: true, value: class {} });
  Object.defineProperty(globalThis, 'URL', {
    configurable: true,
    writable: true,
    value: { createObjectURL: () => 'blob:presented-test', revokeObjectURL() {} },
  });
  Object.defineProperty(globalThis, 'VideoEncoder', { configurable: true, writable: true, value: class VideoEncoder {} });
  if (withVideoFrame) {
    class Frame {
      constructor(canvas, { timestamp }) {
        this.canvas = canvas; this.timestamp = timestamp;
        this.displayWidth = canvas?.width; this.displayHeight = canvas?.height;
        calls.frames.push(this);
      }
      close() { this.closed = true; }
    }
    Object.defineProperty(globalThis, 'VideoFrame', { configurable: true, writable: true, value: Frame });
  }
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    writable: true,
    value: () => {
      calls.bitmaps += 1;
      return Promise.resolve({ close() {} });
    },
  });
  globalThis.setInterval = (fn) => { poll = fn; return 1; };
  globalThis.clearInterval = () => {};

  const footage = installFlightFootage({ on: () => () => {} }, { stateOf: () => state, startDelayMs: 0 });
  poll();
  return {
    calls,
    state,
    footage,
    worker: () => FakeWorker.instances.find((entry) => entry.options.name === 'spaceface-footage-video'),
    poll,
    visibility,
    cleanup() {
      footage?.dispose?.();
      for (const [name, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else delete globalThis[name];
      }
      globalThis.setInterval = savedTimers.setInterval;
      globalThis.clearInterval = savedTimers.clearInterval;
    },
  };
}

test('disabling live canvas capture keeps collecting poses without reattaching the recorder', () => {
  const browser = installBrowser();
  try {
    const { footage, state, poll } = browser;
    assert.equal(typeof state.render.flightFootagePresentHook, 'function');
    const worker = browser.worker();
    footage.disablePixelCapture();
    assert.equal(state.render.flightFootagePresentHook, null);
    assert.equal(worker.terminated, true);
    state.replay.latestPoseSample = { tick: 12, poses: [], events: [] };
    poll();
    browser.visibility();
    assert.deepEqual(footage.recording().poseFrames.map(frame => frame.tick), [6, 12]);
    assert.equal(footage.status().pixelCaptureEnabled, false);
    assert.equal(footage.status().capturing, false);
    assert.equal(state.render.flightFootagePresentHook, null);
    assert.equal(browser.calls.bitmaps, 0);
  } finally { browser.cleanup(); }
});

test('presented canvas capture snapshots the submitted renderer canvas once per six ticks', async () => {
  const browser = installBrowser();
  try {
    assert.equal(browser.footage.status().captureSource, 'presented');
    assert.equal(browser.footage.status().captureBackend, 'webcodecs');
    const hook = browser.state.render.flightFootagePresentHook;
    assert.equal(typeof hook, 'function');

    hook(browser.state.render.renderer.domElement);
    assert.equal(browser.calls.frames.length, 1, 'a VideoFrame is minted synchronously at the draw boundary');
    assert.equal(browser.calls.bitmaps, 0, 'no bitmap readback on this path');
    await flush();
    const encodes = browser.worker().posted.filter(({ data }) => data.kind === 'encode');
    assert.equal(encodes.length, 1, 'one codec encode was submitted');
    await flush();
    assert.equal(browser.footage.ring.frames.length, 1);
    assert.deepEqual([browser.footage.ring.frames[0].width, browser.footage.ring.frames[0].height], [640, 340]);
    assert.ok(browser.footage.ring.frames[0].encoded, 'the committed frame is the codec chunk, not a JPEG blob');

    // A duplicate draw for the same tick is rejected by the existing six-sim-tick cadence gate.
    hook(browser.state.render.renderer.domElement);
    assert.equal(browser.calls.frames.length, 1);
    browser.state.tick = 12;
    browser.state.replay.latestPoseSample.tick = 12;
    hook(browser.state.render.renderer.domElement);
    assert.equal(browser.calls.frames.length, 2);
    await flush();
    assert.equal(browser.footage.ring.frames.length, 2);

    browser.footage.dispose();
    assert.equal(browser.state.render.flightFootagePresentHook, null, 'dispose removes only its own hook');
    assert.equal(browser.worker().terminated, true);
  } finally {
    browser.cleanup();
  }
});

test('presented hook does not install on a host without VideoFrame, and the recorder records no pixels', async () => {
  const browser = installBrowser({ withVideoFrame: false });
  try {
    assert.ok(!browser.state.render.flightFootagePresentHook);
    assert.equal(browser.footage.status().capturing, false);
    assert.equal(browser.footage.status().pixelCaptureAvailable, false);
    assert.equal(browser.footage.ring.frames.length, 0);
    assert.equal(browser.worker().terminated, true, 'the codec worker was torn down when the hook could not attach');
    const recording = browser.footage.recording();
    assert.ok(recording && recording.poseFrames.length > 0, 'recording() still returns the pose tape');
  } finally {
    browser.cleanup();
  }
});

test('renderer owns one failure-isolated presented hook at the completed draw boundary', () => {
  const drawBoundary = rendererSource.indexOf('this.state.render.worldSubmittedFrames =');
  const completedDraw = rendererSource.indexOf('return true;', drawBoundary);
  assert.ok(drawBoundary >= 0 && completedDraw > drawBoundary);
  const tail = rendererSource.slice(drawBoundary, completedDraw);
  assert.match(tail, /flightFootagePresentHook/);
  assert.match(tail, /try \{[\s\S]*flightFootagePresentHook\([\s\S]*catch \{/);
});
