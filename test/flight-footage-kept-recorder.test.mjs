// HITCH-HUNT-2: the clip recorder is built once and kept; nothing is rebuilt after a veil lifts.
//
// The presented recorder (the production arm) captures the presented picture through WebCodecs
// only. It used to be torn down on every pause, every loading veil and every game:new, and
// rebuilt 5 s after each first picture: a codec worker and the present hook, about 3-4 s after
// every lift, Again included. It is now built while the game is not in flight (the title, the
// loading veil), kept through pause, loading and new runs, and a new run only starts a new
// capture session. It still records nothing outside flight and nothing inside the opening delay,
// and it never does a bitmap readback: the frame goes to the codec as a VideoFrame.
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

class FakeVideoFrame {
  constructor(canvas, init) {
    this.canvas = canvas;
    this.timestamp = init?.timestamp;
    this.displayWidth = canvas?.width;
    this.displayHeight = canvas?.height;
  }
  close() { this.closed = true; }
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

function installBrowser() {
  const saved = new Map();
  for (const name of ['document', 'performance', 'Worker', 'Blob', 'OffscreenCanvas', 'URL', 'VideoEncoder', 'VideoFrame', 'createImageBitmap']) {
    saved.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  }
  const savedTimers = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval };
  const calls = { bitmaps: 0, frames: 0 };
  let poll = null;
  let clock = 0;
  FakeWorker.instances.length = 0;
  const source = {
    width: 1466, height: 779,
  };
  const document = {
    hidden: false,
    addEventListener() {}, removeEventListener() {},
    createElement() { return { width: 0, height: 0, getContext: () => ({ drawImage() {} }) }; },
  };
  const state = {
    mode: 'menu', paused: false, tick: 6,
    render: stageLoadSession({ renderer: { domElement: source }, canvas: source, 'paint.firstPlayableFrameAt': null }),
    replay: { latestPoseSample: { tick: 6, poses: [], events: [] } },
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => clock } });
  Object.defineProperty(globalThis, 'Worker', { configurable: true, writable: true, value: FakeWorker });
  Object.defineProperty(globalThis, 'Blob', { configurable: true, writable: true, value: Blob });
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, writable: true, value: class {} });
  Object.defineProperty(globalThis, 'URL', { configurable: true, writable: true, value: { createObjectURL: () => 'blob:kept', revokeObjectURL() {} } });
  Object.defineProperty(globalThis, 'VideoEncoder', { configurable: true, writable: true, value: class VideoEncoder {} });
  class Frame extends FakeVideoFrame {
    constructor(canvas, init) { super(canvas, init); calls.frames += 1; }
  }
  Object.defineProperty(globalThis, 'VideoFrame', { configurable: true, writable: true, value: Frame });
  Object.defineProperty(globalThis, 'createImageBitmap', { configurable: true, writable: true,
    value: () => { calls.bitmaps += 1; return Promise.resolve({ close() {} }); } });
  globalThis.setInterval = (fn) => { poll = fn; return 1; };
  globalThis.clearInterval = () => {};
  const handlers = new Map();
  const bus = { on(event, fn) { handlers.set(event, fn); return () => handlers.delete(event); } };
  const footage = installFlightFootage(bus, { stateOf: () => state });
  return {
    calls, state, footage, handlers,
    poll: () => poll(),
    at(ms) { clock = ms; },
    hook: () => state.render.flightFootagePresentHook,
    workers: () => FakeWorker.instances.length,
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

test('the recorder is built at the title, kept through the veil, and records only after the opening', async () => {
  const b = installBrowser();
  try {
    b.poll();
    const hook = b.hook();
    assert.equal(typeof hook, 'function', 'built while still in the menu, ahead of any flight');
    assert.equal(b.footage.status().captureSource, 'presented');
    assert.equal(b.footage.status().captureBackend, 'webcodecs');
    const workersAtTitle = b.workers();
    assert.ok(workersAtTitle >= 1);
    hook(b.state.render.renderer.domElement);
    assert.equal(b.calls.frames, 0, 'records nothing at the title');

    b.state.mode = 'loading'; b.at(1000); b.poll();
    assert.equal(b.hook(), hook, 'kept through the loading veil');

    b.state.mode = 'flight'; getLoadSession(b.state.render).paint.firstPlayableFrameAt = 2000; b.at(2500); b.poll();
    assert.equal(b.hook(), hook, 'the lift does not rebuild it');
    hook(b.state.render.renderer.domElement);
    assert.equal(b.calls.frames, 0, 'nothing recorded inside the opening delay');
    b.at(7100); b.poll();
    assert.equal(b.hook(), hook, 'nor does the end of the opening delay');
    assert.equal(b.workers(), workersAtTitle, 'no new worker after the lift');
    hook(b.state.render.renderer.domElement);
    assert.equal(b.calls.frames, 1, 'a VideoFrame is submitted after the opening delay');
    assert.equal(b.calls.bitmaps, 0, 'and never through a bitmap readback');
    assert.equal(b.footage.status().activeReadbackJobs, 1, 'one codec capture is in flight');
    await flush();
  } finally {
    b.cleanup();
  }
});

test('pause and Again keep the recorder; a new run only starts a new capture session', async () => {
  const b = installBrowser();
  try {
    b.state.mode = 'flight'; getLoadSession(b.state.render).paint.firstPlayableFrameAt = 0; b.at(0); b.poll();
    b.at(6000); b.poll();
    const hook = b.hook();
    assert.equal(typeof hook, 'function');
    const workers = b.workers();

    b.state.paused = true; b.poll();
    assert.equal(b.hook(), hook, 'pause keeps the recorder');
    hook(b.state.render.renderer.domElement);
    assert.equal(b.calls.frames, 0, 'and records nothing while paused');
    b.state.paused = false; b.poll();
    assert.equal(b.hook(), hook, 'resume reuses it');

    b.handlers.get('game:new')();
    b.state.mode = 'loading'; b.poll();
    assert.equal(b.hook(), hook, 'Again keeps the recorder');
    assert.equal(b.footage.ring.frames.length, 0, 'the old run\'s clip ring is cleared');
    b.state.mode = 'flight'; getLoadSession(b.state.render).paint.firstPlayableFrameAt = 9000; b.at(9500); b.poll();
    b.state.tick = 600; b.state.replay.latestPoseSample.tick = 600;
    hook(b.state.render.renderer.domElement);
    assert.equal(b.calls.frames, 0, 'the new run waits out its own opening delay');
    b.at(14100); b.poll();
    hook(b.state.render.renderer.domElement);
    assert.equal(b.calls.frames, 1, 'then records');
    assert.equal(b.workers(), workers, 'no worker was rebuilt across pause and Again');
    await flush();
  } finally {
    b.cleanup();
  }
});
