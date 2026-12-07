import { stageLoadSession } from '../src/render/loadSession.js';
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  createFootageViewer,
  installFlightFootage,
} from '../src/ui/screens/flightFootage.js';
import { decodeFootageFrameToBlob } from '../src/ui/screens/footageVideoCodec.js';

// The recorder captures through WebCodecs only: ring entries carry encoded chunks and the viewer
// decodes them on demand. This controllable fake stands in for VideoDecoder.
//   fake.failNext   - number of upcoming decodes that report an error through the decoder callback
//   fake.delay      - when true, flush() waits until fake.release() is called (one release per decode)
function installFakeDecoder() {
  const fake = { constructed: 0, failNext: 0, delay: false, gates: [] };
  fake.release = (index = 0) => { fake.gates[index]?.(); };
  class FakeVideoDecoder {
    constructor({ output, error }) { this.output = output; this.error = error; fake.constructed += 1; this.failing = false; }
    configure() {}
    decode() {
      if (fake.failNext > 0) { fake.failNext -= 1; this.failing = true; this.error(new Error('decode failed')); return; }
      this.pendingFrame = { close() {} };
    }
    flush() {
      if (this.failing) return new Promise(() => {});
      const emit = () => { if (this.pendingFrame) this.output(this.pendingFrame); };
      if (!fake.delay) { emit(); return Promise.resolve(); }
      return new Promise((resolve) => { fake.gates.push(() => { emit(); resolve(); }); });
    }
    close() {}
  }
  class FakeEncodedVideoChunk { constructor(init) { Object.assign(this, init); } }
  class FakeOffscreenCanvas {
    constructor(width, height) { this.width = width; this.height = height; }
    getContext() { return { drawImage() {} }; }
    convertToBlob() { return Promise.resolve(new Blob([new Uint8Array([9])])); }
  }
  Object.defineProperty(globalThis, 'VideoDecoder', { configurable: true, writable: true, value: FakeVideoDecoder });
  Object.defineProperty(globalThis, 'EncodedVideoChunk', { configurable: true, writable: true, value: FakeEncodedVideoChunk });
  Object.defineProperty(globalThis, 'OffscreenCanvas', { configurable: true, writable: true, value: FakeOffscreenCanvas });
  return fake;
}

function encodedFrame(tick, byte = 1) {
  return {
    tick, width: 640, height: 360,
    encoded: {
      data: new Uint8Array([byte]).buffer, type: 'key', codec: 'vp8', timestamp: tick,
      decoderConfig: { codec: 'vp8', codedWidth: 640, codedHeight: 360 },
    },
  };
}

const flush = async (n = 6) => { for (let i = 0; i < n; i += 1) await Promise.resolve(); };

function setupRecorder() {
  const saved = {
    document: Object.getOwnPropertyDescriptor(globalThis, 'document'),
    performance: Object.getOwnPropertyDescriptor(globalThis, 'performance'),
    createImageBitmap: Object.getOwnPropertyDescriptor(globalThis, 'createImageBitmap'),
    VideoDecoder: Object.getOwnPropertyDescriptor(globalThis, 'VideoDecoder'),
    EncodedVideoChunk: Object.getOwnPropertyDescriptor(globalThis, 'EncodedVideoChunk'),
    OffscreenCanvas: Object.getOwnPropertyDescriptor(globalThis, 'OffscreenCanvas'),
    setInterval: globalThis.setInterval,
    clearInterval: globalThis.clearInterval,
  };
  const state = {
    mode: 'flight',
    paused: false,
    tick: 12,
    render: stageLoadSession({ canvas: { width: 640, height: 360 }, 'paint.firstPlayableFrameAt': 0 }),
    replay: { latestPoseSample: { tick: 12, poses: [], events: [] } },
  };
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: { hidden: false, addEventListener() {}, removeEventListener() {}, createElement() { return {}; } },
  });
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => 5000 } });
  globalThis.setInterval = () => 1;
  globalThis.clearInterval = () => {};
  const footage = installFlightFootage({ on: () => () => {} }, { stateOf: () => state, startDelayMs: 0 });
  return {
    state,
    footage,
    restore() {
      footage.dispose();
      if (saved.document) Object.defineProperty(globalThis, 'document', saved.document);
      else delete globalThis.document;
      if (saved.performance) Object.defineProperty(globalThis, 'performance', saved.performance);
      else delete globalThis.performance;
      if (saved.createImageBitmap) Object.defineProperty(globalThis, 'createImageBitmap', saved.createImageBitmap);
      else delete globalThis.createImageBitmap;
      for (const key of ['VideoDecoder', 'EncodedVideoChunk', 'OffscreenCanvas']) {
        if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
        else delete globalThis[key];
      }
      globalThis.setInterval = saved.setInterval;
      globalThis.clearInterval = saved.clearInterval;
    },
  };
}

test('viewer shares one in-flight materialization for requests landing on the same frame', async () => {
  const recorder = setupRecorder();
  const fake = installFakeDecoder();
  fake.delay = true;
  let bitmapCalls = 0;
  let draws = 0;
  let closes = 0;
  const bitmap = { close() { closes += 1; } };
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    writable: true,
    value: async () => { bitmapCalls += 1; return bitmap; },
  });
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage() { draws += 1; } }) };
  recorder.footage.ring.push(encodedFrame(12));
  const viewer = createFootageViewer(canvas);
  try {
    const results = Promise.all([viewer.show(12), viewer.show(13), viewer.show(15)]);
    await flush();
    assert.equal(fake.constructed, 1, 'one decoder serves all three requests');
    assert.equal(fake.gates.length, 1);
    assert.equal(draws, 0);
    fake.release(0);
    assert.deepEqual(await results, [true, true, true]);
    assert.equal(fake.constructed, 1);
    assert.equal(bitmapCalls, 1);
    assert.equal(draws, 1);
    assert.equal(closes, 1);
  } finally {
    viewer.dispose();
    recorder.restore();
  }
});

test('viewer retries the same tick after a shared materialization fails', async () => {
  const recorder = setupRecorder();
  const fake = installFakeDecoder();
  fake.failNext = 1;
  let draws = 0;
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    writable: true,
    value: async () => ({ close() {} }),
  });
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage() { draws += 1; } }) };
  recorder.footage.ring.push(encodedFrame(12));
  const viewer = createFootageViewer(canvas);
  try {
    await Promise.all([assert.rejects(viewer.show(12), /decode failed/), assert.rejects(viewer.show(12), /decode failed/)]);
    assert.equal(fake.constructed, 1, 'the failed decode was shared by both requests');
    assert.equal(await viewer.show(12), true);
    assert.equal(fake.constructed, 2);
    assert.equal(draws, 1);
  } finally {
    viewer.dispose();
    recorder.restore();
  }
});

test('viewer drops a delayed decode when a cleared ring receives a new frame at the same tick', async () => {
  const recorder = setupRecorder();
  const fake = installFakeDecoder();
  fake.delay = true;
  let draws = 0;
  let closes = 0;
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    writable: true,
    value: async () => ({ close() { closes += 1; } }),
  });
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage() { draws += 1; } }) };
  recorder.footage.ring.push(encodedFrame(12, 1));
  const viewer = createFootageViewer(canvas);
  try {
    const pending = viewer.show(12);
    await flush();
    assert.equal(fake.gates.length, 1, 'the viewer reached decoding');
    recorder.footage.clear();
    recorder.footage.ring.push(encodedFrame(12, 2));
    const replacement = viewer.show(12);
    await flush();
    assert.equal(fake.gates.length, 2, 'the replacement is a distinct frame');
    fake.release(0);
    assert.equal(await pending, false);
    assert.equal(draws, 0);
    assert.equal(closes, 1);
    fake.release(1);
    assert.equal(await replacement, true);
    assert.equal(draws, 1);
    assert.equal(closes, 2);
  } finally {
    viewer.dispose();
    recorder.restore();
  }
});

test('a later request for the visible frame cancels an older delayed frame', async () => {
  const recorder = setupRecorder();
  const fake = installFakeDecoder();
  let draws = 0;
  Object.defineProperty(globalThis, 'createImageBitmap', {
    configurable: true,
    writable: true,
    value: async () => ({ close() {} }),
  });
  const canvas = { width: 0, height: 0, getContext: () => ({ drawImage() { draws += 1; } }) };
  recorder.footage.ring.push(encodedFrame(12, 1));
  recorder.footage.ring.push(encodedFrame(18, 2));
  const viewer = createFootageViewer(canvas);
  try {
    assert.equal(await viewer.show(12), true);
    fake.delay = true;
    const pendingB = viewer.show(18);
    await flush();
    assert.equal(fake.gates.length, 1, 'the second frame is awaiting decode');
    assert.equal(await viewer.show(12), true, 'the visible frame remains a fast no-op');
    fake.release(0);
    assert.equal(await pendingB, false);
    assert.equal(draws, 1, 'the stale delayed frame did not repaint the viewer');
  } finally {
    viewer.dispose();
    recorder.restore();
  }
});

test('frame materialization honors an already-aborted decode signal', async () => {
  const controller = new AbortController();
  controller.abort();
  const isAbort = (error) => error?.name === 'AbortError';
  // Abort wins even when the frame has nothing decodable.
  await assert.rejects(decodeFootageFrameToBlob({}, { signal: controller.signal }), isAbort);
  const recorder = setupRecorder();
  const fake = installFakeDecoder();
  try {
    await assert.rejects(decodeFootageFrameToBlob(encodedFrame(12), { signal: controller.signal }), isAbort);
    assert.equal(fake.constructed, 0, 'no decoder is built for an aborted request');
  } finally {
    recorder.restore();
  }
});
