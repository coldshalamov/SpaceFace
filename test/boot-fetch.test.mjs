import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchBootBytes, fetchBootText } from '../src/runtime/bootFetch.js';

// The boot download watchdog times silence, not total time: a phone that is slow to read is never
// failed, a request or body that goes quiet is retried, and an HTTP error is reported at once.

const settle = () => new Promise((resolve) => setImmediate(resolve));

function streamed() {
  let controller;
  const body = new ReadableStream({ start(c) { controller = c; } });
  return {
    response: new Response(body, { status: 200 }),
    push: (text) => controller.enqueue(new TextEncoder().encode(text)),
    end: () => controller.close(),
  };
}

function streamedBytes() {
  let controller;
  const body = new ReadableStream({ start(c) { controller = c; } });
  return {
    response: new Response(body, { status: 200 }),
    push: (bytes) => controller.enqueue(bytes),
    end: () => controller.close(),
  };
}

// A reader fed from a fixed queue of chunks (views exactly as a real body reader
// yields them), then done.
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

// A reader whose first read stays pending until the test settles it late, and whose
// cancel neither settles nor resolves: nothing about it cooperates with abandonment.
function silentReader() {
  let resolveRead;
  const pendingRead = new Promise((resolve) => { resolveRead = resolve; });
  const state = { readCalls: 0, cancelCalls: 0, releaseCalls: 0 };
  const reader = {
    read() {
      state.readCalls++;
      return state.readCalls === 1 ? pendingRead : new Promise(() => {});
    },
    cancel() { state.cancelCalls++; return new Promise(() => {}); },
    releaseLock() { state.releaseCalls++; },
  };
  return { reader, state, resolveLate: (value) => resolveRead({ done: false, value }) };
}

function silentFetch() {
  return (_url, { signal } = {}) => new Promise((_, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
}

test('a body that keeps arriving is never cut off, however long the whole download takes', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const body = streamed();
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => { requests++; return body.response; });
  const pending = fetchBootText('https://game.example/a.json', { idleMs: 30_000 });
  await settle();
  for (const part of ['{"rows":', '[1,', '2,', '3]}']) {
    t.mock.timers.tick(25_000);
    body.push(part);
    await settle();
  }
  body.end();
  assert.equal(await pending, '{"rows":[1,2,3]}', 'a 100 s download with no 30 s silence completes');
  assert.equal(requests, 1);
});

test('a request that stays silent is retried, and the last silent attempt fails as a TimeoutError', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let requests = 0;
  const silent = silentFetch();
  t.mock.method(globalThis, 'fetch', (url, init) => { requests++; return silent(url, init); });
  const pending = fetchBootText('https://game.example/a.json', { idleMs: 30_000, attempts: 3, label: 'scenario' });
  const failed = assert.rejects(pending, (error) => error.name === 'TimeoutError' && /scenario received nothing for 30000 ms/.test(error.message));
  for (let attempt = 1; attempt <= 3; attempt++) {
    await settle();
    assert.equal(requests, attempt);
    t.mock.timers.tick(29_999);
    await settle();
    assert.equal(requests, attempt, 'no retry before 30 s of silence');
    t.mock.timers.tick(1);
  }
  await failed;
  assert.equal(requests, 3);
});

test('a body that goes quiet mid-read is abandoned and the next attempt delivers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = streamed();
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return requests === 1 ? first.response : new Response('{"ok":2}', { status: 200 });
  });
  const pending = fetchBootText('https://game.example/a.json', { idleMs: 30_000 });
  await settle();
  first.push('{"ok":');
  await settle();
  t.mock.timers.tick(30_000);
  await settle();
  assert.equal(await pending, '{"ok":2}');
  assert.equal(requests, 2);
});

test('an HTTP error status is reported at once with its status, not retried', async (t) => {
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => { requests++; return new Response('missing', { status: 404 }); });
  await assert.rejects(fetchBootText('https://game.example/a.json', { label: 'census' }),
    (error) => error.status === 404 && /census: HTTP 404/.test(error.message));
  assert.equal(requests, 1);
});

test('a silent non-cooperative reader is abandoned after one silence window and its late chunk is inert', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = silentReader();
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return requests === 1
      ? { ok: true, status: 200, body: { getReader: () => first.reader } }
      : new Response('{"ok":2}', { status: 200 });
  });
  const pending = fetchBootText('https://game.example/a.json', { idleMs: 30_000 });
  await settle();
  assert.equal(requests, 1);
  assert.equal(first.state.readCalls, 1);
  t.mock.timers.tick(30_000);
  await settle();
  assert.equal(await pending, '{"ok":2}', 'the retry runs even though cancel() never resolves');
  assert.equal(requests, 2);
  assert.equal(first.state.cancelCalls, 1);
  assert.equal(first.state.releaseCalls, 1, 'lock release is attempted without awaiting cancel');
  first.resolveLate(new TextEncoder().encode('LATE'));
  await settle();
  await settle();
  assert.equal(first.state.readCalls, 1, 'a late chunk cannot resume the timed-out attempt');
  assert.equal(requests, 2);
});

test('headers that arrive after the watchdog fired cannot start reading the stale body', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let resolveFirstFetch;
  const firstFetch = new Promise((resolve) => { resolveFirstFetch = resolve; });
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return requests === 1 ? firstFetch : new Response('{"ok":2}', { status: 200 });
  });
  const pending = fetchBootText('https://game.example/a.json', { idleMs: 30_000 });
  await settle();
  assert.equal(requests, 1);
  t.mock.timers.tick(30_000);
  await settle();
  assert.equal(await pending, '{"ok":2}', 'a fetch that ignores the abort signal still times out on silence');
  assert.equal(requests, 2);
  let getReaderCalls = 0;
  let staleReads = 0;
  resolveFirstFetch({
    ok: true,
    status: 200,
    body: {
      getReader() {
        getReaderCalls++;
        return {
          read() { staleReads++; return Promise.resolve({ done: true, value: undefined }); },
          async cancel() {},
          releaseLock() {},
        };
      },
    },
  });
  await settle();
  await settle();
  assert.equal(getReaderCalls, 0, 'late headers are inert');
  assert.equal(staleReads, 0);
  assert.equal(requests, 2);
});

test('empty chunks do not re-arm the watchdog; only bytes count as progress', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const body = streamedBytes();
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    return requests === 1 ? body.response : new Response('{"ok":2}', { status: 200 });
  });
  const pending = fetchBootText('https://game.example/a.json', { idleMs: 30_000 });
  await settle();
  assert.equal(requests, 1);
  t.mock.timers.tick(15_000);
  body.push(new Uint8Array(0));
  await settle();
  t.mock.timers.tick(14_999);
  body.push(new Uint8Array(0));
  await settle();
  assert.equal(requests, 1, 'still inside the first silence window');
  t.mock.timers.tick(1);
  await settle();
  assert.equal(await pending, '{"ok":2}');
  assert.equal(requests, 2);
});

test('split multi-byte characters decode exactly across chunk boundaries', async (t) => {
  const body = streamedBytes();
  t.mock.method(globalThis, 'fetch', async () => body.response);
  const expected = 'aé→🚀z';
  const bytes = new TextEncoder().encode(expected);
  const pending = fetchBootText('https://game.example/a.txt');
  await settle();
  // Cut inside é (bytes 1-2), inside → (bytes 3-5) and inside 🚀 (bytes 6-9), so no
  // chunk boundary falls on a character boundary.
  for (const part of [bytes.subarray(0, 2), bytes.subarray(2, 4), bytes.subarray(4, 8), bytes.subarray(8)]) {
    body.push(part);
    await settle();
  }
  body.end();
  assert.equal(await pending, expected);
});

test('binary assembly copies exactly the received views, with Blob unavailable', async (t) => {
  const chunks = [
    new Uint8Array([0xee, 0xee, 1, 2, 3, 0xee]).subarray(2, 5),
    new Uint8Array([9]).subarray(1, 1),
    new Uint8Array(new Uint8Array([0xdd, 4, 5, 0xdd, 0xdd]).buffer, 1, 2),
  ];
  let requests = 0;
  let released = 0;
  t.mock.method(globalThis, 'fetch', async () => {
    requests++;
    const reader = queuedReader(chunks);
    reader.releaseLock = () => { released++; };
    return { ok: true, status: 200, body: { getReader: () => reader } };
  });
  const savedBlob = globalThis.Blob;
  globalThis.Blob = undefined;
  try {
    const bytes = await fetchBootBytes('https://game.example/a.wasm');
    assert.ok(bytes instanceof ArrayBuffer, 'the result is an exact ArrayBuffer, not a Blob');
    assert.equal(bytes.byteLength, 5, 'unrelated prefix and suffix bytes are not copied');
    assert.deepEqual(Array.from(new Uint8Array(bytes)), [1, 2, 3, 4, 5]);
  } finally {
    globalThis.Blob = savedBlob;
  }
  assert.equal(requests, 1);
  assert.equal(released, 1, 'a successful body releases its lock');
});

test('an empty binary body returns an exact zero-length ArrayBuffer', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => (
    { ok: true, status: 200, body: { getReader: () => queuedReader([]) } }
  ));
  const bytes = await fetchBootBytes('https://game.example/empty.wasm');
  assert.ok(bytes instanceof ArrayBuffer);
  assert.equal(bytes.byteLength, 0);
});
