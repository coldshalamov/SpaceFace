import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchBootText } from '../src/runtime/bootFetch.js';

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
