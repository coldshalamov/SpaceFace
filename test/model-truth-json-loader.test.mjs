import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  loadModelTruthCensus,
  modelTruthCensus,
  modelTruthRows,
  modelTruthRow,
} from '../src/data/modelTruth.js';

test('Node import initializes the complete canonical census before synchronous consumers run', async () => {
  const expected = JSON.parse(await readFile(new URL('../src/data/modelTruthCensus.json', import.meta.url), 'utf8'));
  assert.deepEqual(modelTruthCensus(), expected);
  assert.equal(modelTruthRows().length, expected.rows.length);
  assert.equal(modelTruthRow('place_station_trade_hub')?.id, 'place_station_trade_hub');
});

test('model truth census loading is memoized and keeps the synchronous getter object stable', async () => {
  const first = loadModelTruthCensus();
  const second = loadModelTruthCensus(new URL('../src/data/modelTruthCensus.json', import.meta.url));
  assert.equal(first, second);
  const loaded = await first;
  assert.equal(loaded, modelTruthCensus());
});

// New rule (12-05): the census download times silence, not total time (src/runtime/bootFetch.js).
// A slow body that keeps arriving completes; a silent request is retried up to three times; three
// silent attempts fail as "timed out" and leave the explicit Retry path open.
test('browser census loading waits out a slow body, retries silence three times, then allows Retry', async (t) => {
  const nodeProcess = globalThis.process;
  let browserCensus;
  try {
    globalThis.process = undefined;
    browserCensus = await import('../src/data/modelTruth.js?browser-deadline');
  } finally {
    globalThis.process = nodeProcess;
  }
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const settle = () => new Promise((resolve) => setImmediate(resolve));
  const assetUrl = 'https://game.example/modelTruthCensus.json';
  let requests = 0;
  let slowBody = null;
  t.mock.method(globalThis, 'fetch', (url, { signal } = {}) => {
    assert.equal(url, assetUrl);
    const request = ++requests;
    if (request <= 3) {
      return new Promise((_, reject) => signal?.addEventListener('abort', () => reject(signal.reason), { once: true }));
    }
    let controller;
    const body = new ReadableStream({ start(c) { controller = c; } });
    slowBody = controller;
    return Promise.resolve(new Response(body, { status: 200 }));
  });

  const first = browserCensus.loadModelTruthCensus(assetUrl);
  const timedOut = assert.rejects(first, /Model truth census download timed out \(nothing for 30000 ms on 3 attempts\)/);
  assert.equal(browserCensus.loadModelTruthCensus(assetUrl), first, 'the attempts share one in-flight load');
  for (let attempt = 1; attempt <= 3; attempt++) {
    await settle();
    assert.equal(requests, attempt);
    t.mock.timers.tick(30_000);
  }
  await timedOut;
  assert.equal(requests, 3, 'three silent attempts, then the boot may offer Retry');
  assert.equal(browserCensus.isModelTruthCensusLoaded(), false);

  const retry = browserCensus.loadModelTruthCensus(assetUrl);
  await settle();
  const source = await readFile(new URL('../src/data/modelTruthCensus.json', import.meta.url));
  const chunk = Math.ceil(source.length / 3);
  for (let start = 0; start < source.length; start += chunk) {
    t.mock.timers.tick(25_000);
    slowBody.enqueue(source.subarray(start, start + chunk));
    await settle();
  }
  slowBody.close();
  assert.equal(await retry, browserCensus.modelTruthCensus(), 'a 75 s body with no 30 s silence completes');
  assert.equal(browserCensus.modelTruthRow('ship_hornet')?.id, 'ship_hornet');
  assert.equal(browserCensus.loadModelTruthCensus(assetUrl), retry);
  assert.equal(requests, 4);
});
