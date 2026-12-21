// L17 (LOAD-32): duplicate byte materialization between fetch, GLB prepass and
// parse. Copy counts are seam counts, proven by buffer identity / detachment
// on fake workers cloned with real transfer semantics (the pattern in
// test/glb-prepass.test.mjs), never by timing. Baseline literals are the ones
// pinned by test/boot-fetch.test.mjs ([1,2,3,4,5]) and test/glb-prepass.test.mjs
// ([2,4,6,8]); payloads must stay byte-identical after the span changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchBootBytes, fetchBootText } from '../src/runtime/bootFetch.js';
import { createGlbPrepasser, glbDecodePeakBytes } from '../src/render/glbPrepass.js';

const flush = async () => {
  for (let i = 0; i < 12; i++) await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
};

// A reader fed from a fixed queue of chunks (views exactly as a real body
// reader yields them), then done. Mirrors test/boot-fetch.test.mjs.
function queuedReader(chunks) {
  let index = 0;
  return {
    read() {
      return index < chunks.length
        ? Promise.resolve({ done: false, value: chunks[index++] })
        : Promise.resolve({ done: true, value: undefined });
    },
    async cancel() {},
    releaseLock() {},
  };
}

function mockFetchChunks(t, chunks) {
  t.mock.method(globalThis, 'fetch', async () => (
    { ok: true, status: 200, body: { getReader: () => queuedReader(chunks) } }
  ));
}

// Fake prepass worker with browser transfer semantics: postMessage clones
// with transfer, which detaches the sender's span in this realm too.
const constructed = [];
class FakeWorker {
  constructor() { this.handlers = {}; this.terminateCount = 0; constructed.push(this); }
  addEventListener(type, fn) { this.handlers[type] = fn; }
  postMessage(data, transfer) { this.sent = structuredClone(data, { transfer }); }
  emit(type, data) { this.handlers[type]?.({ data, preventDefault() {} }); }
  answer() {
    const data = structuredClone({ ...this.sent, ok: true, decoded: [], images: [], attributes: [] },
      { transfer: [this.sent.glb] });
    this.emit('message', data);
  }
  terminate() { this.terminateCount += 1; }
}

function fakeTimers() {
  let next = 1;
  const timers = new Map();
  return {
    setTimer: (fn, ms) => { const id = next++; timers.set(id, { fn, ms }); return id; },
    clearTimer: (id) => timers.delete(id),
  };
}

const instantBudget = { acquire: async () => () => {}, promote: () => {} };

function blockedBudget() {
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  return {
    budget: { acquire: () => gate.then(() => () => {}), promote: () => {} },
    open: () => open(),
  };
}

function fakePrepasser(t, budget = instantBudget) {
  constructed.length = 0;
  const prepasser = createGlbPrepasser({
    WorkerImpl: FakeWorker, workerUrl: 'x', budget, ...fakeTimers(),
  });
  t.after(() => prepasser.dispose());
  return prepasser;
}

test('L17(i/v) bootFetch offset-view chunks: exact baseline payload, copied once (never aliased)', async (t) => {
  const chunks = [
    new Uint8Array([0xee, 0xee, 1, 2, 3, 0xee]).subarray(2, 5),
    new Uint8Array([9]).subarray(1, 1),
    new Uint8Array(new Uint8Array([0xdd, 4, 5, 0xdd, 0xdd]).buffer, 1, 2),
  ];
  mockFetchChunks(t, chunks);
  const bytes = await fetchBootBytes('https://game.example/a.wasm');
  assert.ok(bytes instanceof ArrayBuffer);
  assert.equal(bytes.byteLength, 5, 'unrelated prefix and suffix bytes are not copied');
  assert.deepEqual(Array.from(new Uint8Array(bytes)), [1, 2, 3, 4, 5]);
  for (const chunk of chunks) {
    assert.notEqual(bytes, chunk.buffer, 'offset/multi-chunk span is materialized once, not aliased');
  }
});

test('L17(i) bootFetch sole exact-span chunk: buffer handed over, 0 copied bytes', async (t) => {
  const chunk = new Uint8Array([7, 8, 9, 10]);
  mockFetchChunks(t, [chunk]);
  const bytes = await fetchBootBytes('https://game.example/a.wasm');
  assert.equal(bytes, chunk.buffer, 'identity proves no duplicate materialization');
  assert.deepEqual(Array.from(new Uint8Array(bytes)), [7, 8, 9, 10]);
});

test('L17(ii/iii) bootFetch unknown-length growth: many offset chunks assemble the exact payload', async (t) => {
  const chunks = [
    new Uint8Array([99, 10, 11, 99]).subarray(1, 3),
    new Uint8Array([12]),
    new Uint8Array(0),
    new Uint8Array([98, 13, 14, 15, 98]).subarray(1, 4),
    new Uint8Array([16]).subarray(0, 1),
  ];
  mockFetchChunks(t, chunks);
  const bytes = await fetchBootBytes('https://game.example/grown.wasm');
  assert.equal(bytes.byteLength, 7);
  assert.deepEqual(Array.from(new Uint8Array(bytes)), [10, 11, 12, 13, 14, 15, 16]);
  for (const chunk of chunks) assert.notEqual(bytes, chunk.buffer);
});

test('L17(iii/v) bootFetch empty streamed body stays an exact zero-length ArrayBuffer', async (t) => {
  mockFetchChunks(t, []);
  const bytes = await fetchBootBytes('https://game.example/empty.wasm');
  assert.ok(bytes instanceof ArrayBuffer);
  assert.equal(bytes.byteLength, 0);
});

test('L17(v) bootFetch text baseline literal is unchanged', async (t) => {
  mockFetchChunks(t, [new TextEncoder().encode('ok'), new TextEncoder().encode('-2')]);
  assert.equal(await fetchBootText('https://game.example/a.txt'), 'ok-2');
});

test('L17(i) prepass exact whole-buffer view: transferred once, 0 copied bytes', async (t) => {
  const prepasser = fakePrepasser(t);
  const backing = new Uint8Array([2, 4, 6, 8]).buffer;
  const pending = prepasser.prepass(new Uint8Array(backing));
  await flush();
  assert.equal(constructed.length, 1);
  assert.deepEqual(Array.from(new Uint8Array(constructed[0].sent.glb)), [2, 4, 6, 8]);
  assert.equal(backing.byteLength, 0, 'transfer detached the caller span: no copy was made');
  constructed[0].answer();
  const result = await pending;
  assert.deepEqual(Array.from(new Uint8Array(result.glb)), [2, 4, 6, 8]);
});

test('L17(i) prepass partial offset view: exactly the span is copied, caller buffer untouched', async (t) => {
  const prepasser = fakePrepasser(t);
  const backing = new Uint8Array([99, 99, 2, 4, 6, 8, 99]);
  const pending = prepasser.prepass(backing.subarray(2, 6));
  await flush();
  assert.deepEqual(Array.from(new Uint8Array(constructed[0].sent.glb)), [2, 4, 6, 8],
    'worker receives the exact span, never the larger backing buffer');
  assert.equal(backing.buffer.byteLength, 7, 'partial span was copied (4 bytes), not transferred');
  assert.deepEqual(Array.from(backing), [99, 99, 2, 4, 6, 8, 99]);
  constructed[0].answer();
  const result = await pending;
  assert.deepEqual(Array.from(new Uint8Array(result.glb)), [2, 4, 6, 8]);
  assert.notEqual(result.glb, backing.buffer);
});

test('L17(i/v) prepass passthrough returns the caller input untouched (ArrayBuffer and view)', async () => {
  const prepasser = createGlbPrepasser({ WorkerImpl: undefined });
  const buffer = new Uint8Array([2, 4, 6, 8]).buffer;
  const fromBuffer = await prepasser.prepass(buffer);
  assert.equal(fromBuffer.glb, buffer);
  assert.equal(buffer.byteLength, 4, 'passthrough must not detach');
  const view = new Uint8Array([5, 2, 4, 6, 8, 5]).subarray(1, 5);
  const fromView = await prepasser.prepass(view);
  assert.equal(fromView.glb, view, 'unavailable passthrough hands the original view back');
  assert.deepEqual(Array.from(view), [2, 4, 6, 8]);
  assert.equal(fromView.bufferViews, null);
});

test('L17(i) glbDecodePeakBytes honours a view span with no copy and the same count', () => {
  const view = new Uint8Array([9, 9, 1, 2, 3]).subarray(2, 5);
  assert.equal(glbDecodePeakBytes(view), 3);
  assert.equal(glbDecodePeakBytes(new Uint8Array([9, 9, 1, 2, 3]).buffer.slice(2, 5)), 3);
  assert.equal(glbDecodePeakBytes(new Uint8Array([1, 2, 3]).buffer), 3);
});

test('L17(iv) queued cancel during owner replacement: buffer intact, never dispatched, no partial exposed', async (t) => {
  const { budget, open } = blockedBudget();
  const prepasser = fakePrepasser(t, budget);
  const buffer = new Uint8Array([2, 4, 6, 8]).buffer;
  const controller = new AbortController();
  const pending = prepasser.prepass(buffer, { signal: controller.signal });
  const rejected = assert.rejects(pending, (error) => error === controller.signal.reason);
  await flush();
  assert.equal(constructed[0].sent, undefined, 'job is still queued behind the budget gate');
  controller.abort();
  await rejected;
  await flush();
  assert.equal(buffer.byteLength, 4, 'queued cancel never transfers the owner buffer');
  assert.deepEqual(Array.from(new Uint8Array(buffer)), [2, 4, 6, 8]);
  open();
  await flush();
  assert.equal(constructed[0].sent, undefined, 'a canceled job is not dispatched after the gate opens');
});

test('L17(iv) span transferred away while queued: settles lost, worker never sees a detached buffer', async (t) => {
  const { budget, open } = blockedBudget();
  const prepasser = fakePrepasser(t, budget);
  const buffer = new Uint8Array([2, 4, 6, 8]).buffer;
  const pending = prepasser.prepass(buffer);
  await flush();
  // The replacement owner takes the exact span before dispatch.
  structuredClone(buffer, { transfer: [buffer] });
  assert.equal(buffer.byteLength, 0);
  open();
  await flush();
  assert.equal(await pending, null, 'detached span settles lost for loader recovery, never exposed');
  assert.equal(constructed[0].sent, undefined, 'no detached buffer was posted to a worker');
});

test('L17(iv) dispatched cancel: worker retired, late reply inert, transferred span stays lost', async (t) => {
  const prepasser = fakePrepasser(t);
  const buffer = new Uint8Array([2, 4, 6, 8]).buffer;
  const controller = new AbortController();
  const pending = prepasser.prepass(buffer, { signal: controller.signal });
  const rejected = assert.rejects(pending, (error) => error === controller.signal.reason);
  await flush();
  assert.deepEqual(Array.from(new Uint8Array(constructed[0].sent.glb)), [2, 4, 6, 8]);
  assert.equal(buffer.byteLength, 0, 'the dispatched span was transferred, not copied');
  controller.abort();
  await rejected;
  assert.equal(constructed[0].terminateCount, 1, 'cancel retires only the owning isolate');
  constructed[0].answer();
  await flush();
  await assert.rejects(pending, (error) => error === controller.signal.reason);
});

test('L17(iv) queue timeout after span transferred while queued: settles lost, never dispatched; intact span still passes through', async (t) => {
  // Local fake timers in the fakeTimers() idiom above, plus fire-by-ms as in
  // the clock() rig of test/mobile-runtime-workers.test.mjs. queueTimeoutMs
  // is explicit, so the queue timer is the only 1000ms timer that can fire.
  const armQueuedPrepasser = (budget) => {
    let next = 1;
    const timers = new Map();
    const prepasser = createGlbPrepasser({
      WorkerImpl: FakeWorker, workerUrl: 'x', budget, queueTimeoutMs: 1000,
      setTimer: (fn, ms) => { const id = next++; timers.set(id, { fn, ms }); return id; },
      clearTimer: (id) => timers.delete(id),
    });
    t.after(() => prepasser.dispose());
    return {
      prepasser,
      fireQueueTimer: () => {
        let fired = 0;
        for (const [id, timer] of [...timers]) {
          if (timer.ms !== 1000) continue;
          timers.delete(id);
          fired += 1;
          timer.fn();
        }
        return fired;
      },
    };
  };

  // Detached while queued: the queue timer must settle lost (null), exactly
  // as dispatch does, so the loader re-fetches instead of parsing an empty
  // passthrough buffer. Spawn is eager at enqueue, so the seam is `sent`.
  constructed.length = 0;
  const detachedGate = blockedBudget();
  const detached = armQueuedPrepasser(detachedGate.budget);
  const detachedBuffer = new Uint8Array([2, 4, 6, 8]).buffer;
  const detachedPending = detached.prepasser.prepass(detachedBuffer);
  await flush();
  assert.equal(constructed[0].sent, undefined, 'job is queued behind the budget gate');
  structuredClone(detachedBuffer, { transfer: [detachedBuffer] });
  assert.equal(detachedBuffer.byteLength, 0, 'replacement owner detached the queued span');
  assert.equal(detached.fireQueueTimer(), 1, 'the armed queue timer fires');
  assert.equal(await detachedPending, null, 'detached span settles lost on queue timeout, never passthrough');
  assert.equal(constructed[0].sent, undefined, 'no detached buffer was posted to a worker');
  detachedGate.open();
  await flush();
  assert.equal(constructed.length, 1, 'gate opening after the loss spawns no further worker');
  assert.equal(constructed[0].sent, undefined, 'a lost job is not dispatched after the gate opens');
  detached.prepasser.dispose();

  // Intact while queued: the timeout verdict is unchanged passthrough(span).
  constructed.length = 0;
  const intactGate = blockedBudget();
  const intact = armQueuedPrepasser(intactGate.budget);
  const intactBuffer = new Uint8Array([2, 4, 6, 8]).buffer;
  const intactPending = intact.prepasser.prepass(intactBuffer);
  await flush();
  assert.equal(constructed[0].sent, undefined, 'job is queued behind the budget gate');
  assert.equal(intact.fireQueueTimer(), 1, 'the armed queue timer fires');
  const intactResult = await intactPending;
  assert.equal(intactResult.glb, intactBuffer, 'intact span passes through untouched on queue timeout');
  assert.deepEqual(Array.from(new Uint8Array(intactResult.glb)), [2, 4, 6, 8]);
  assert.equal(intactResult.bufferViews, null);
  assert.equal(intactBuffer.byteLength, 4);
  intactGate.open();
  await flush();
  assert.equal(constructed[0].sent, undefined, 'a timed-out job is not dispatched after the gate opens');
  intact.prepasser.dispose();
});

test('L17(iv) queued span shortened while queued: sole-worker retire settles lost, never truncated passthrough; intact span still passes through', async (t) => {
  // Synthetic resizable seam: no live producer hands prepass a resizable
  // buffer (bootFetch materializes fixed-length ArrayBuffers), so this pins
  // the shortened-span contract at settleLost directly. The job queues
  // behind the budget gate, the owner buffer is resized to a nonzero
  // prefix, then the sole worker errors and retire() must settle lost
  // (null for loader refetch), exactly as dispatch/the queue timer do.
  const shortenedGate = blockedBudget();
  const shortenedPrepasser = fakePrepasser(t, shortenedGate.budget);
  const shortenedBuffer = new ArrayBuffer(4, { maxByteLength: 8 });
  new Uint8Array(shortenedBuffer).set([2, 4, 6, 8]);
  assert.equal(shortenedBuffer.resizable, true, 'fixture seam: a resizable owner buffer');
  assert.equal(shortenedBuffer.byteLength, 4);
  const shortenedPending = shortenedPrepasser.prepass(shortenedBuffer);
  await flush();
  assert.equal(constructed[0].sent, undefined, 'job is still queued behind the budget gate');
  shortenedBuffer.resize(2);
  assert.equal(shortenedBuffer.byteLength, 2, 'owner shortened the queued span to a nonzero prefix');
  constructed[0].emit('error', new Error('sole worker lost'));
  assert.equal(await shortenedPending, null, 'shortened span settles lost on retire, never truncated passthrough');
  assert.equal(constructed[0].sent, undefined, 'no shortened buffer was posted to a worker');
  shortenedGate.open();
  await flush();
  assert.equal(constructed[0].sent, undefined, 'a lost job is not dispatched after the gate opens');

  // Intact control: same retire seam, untouched span passes through by identity.
  const intactGate = blockedBudget();
  const intactPrepasser = fakePrepasser(t, intactGate.budget);
  const intactBuffer = new Uint8Array([2, 4, 6, 8]).buffer;
  const intactPending = intactPrepasser.prepass(intactBuffer);
  await flush();
  assert.equal(constructed[0].sent, undefined, 'job is still queued behind the budget gate');
  constructed[0].emit('error', new Error('sole worker lost'));
  const intactResult = await intactPending;
  assert.equal(intactResult.glb, intactBuffer, 'intact span passes through untouched on retire');
  assert.deepEqual(Array.from(new Uint8Array(intactResult.glb)), [2, 4, 6, 8]);
  assert.equal(intactResult.bufferViews, null);
  assert.equal(intactBuffer.byteLength, 4);
  intactGate.open();
  await flush();
  assert.equal(constructed[0].sent, undefined, 'a settled job is not dispatched after the gate opens');
});
