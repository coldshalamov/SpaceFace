import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import test from 'node:test';

import { createSimEventRingBuffer } from '../src/core/simEventRing.js';

async function transport(t, label) {
  const originalSelf = globalThis.self;
  const replies = [];
  let closes = 0;
  let onReady;
  const ready = new Promise(resolve => { onReady = resolve; });
  const self = {
    postMessage(reply) {
      replies.push(reply);
      if (reply.kind === 'ready' || reply.kind === 'error') onReady(reply);
    },
    close() { closes++; },
  };
  globalThis.self = self;
  t.after(() => {
    if (originalSelf === undefined) delete globalThis.self;
    else globalThis.self = originalSelf;
  });
  await import(`../src/core/wholeSimBrowserWorker.js?directive-decode-${label}`);
  return {
    replies,
    ready,
    get closes() { return closes; },
    send(data) { self.onmessage({ data }); },
    failDecode() { self.onmessageerror?.({ type: 'messageerror' }); },
  };
}

test('an unreadable init reports one startup fault and closes the worker', async (t) => {
  const worker = await transport(t, 'startup');
  assert.deepEqual(worker.replies.map(reply => reply.kind), ['boot']);

  worker.failDecode();
  worker.failDecode();

  assert.deepEqual(worker.replies.map(reply => reply.kind), ['boot', 'error']);
  assert.match(worker.replies[1].message, /directive deserialization failed/);
  assert.equal(worker.closes, 1);
});

test('an unreadable live directive retires the worker before queued commands execute', { timeout: 10_000 }, async (t) => {
  const worker = await transport(t, 'live');
  const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url), 'utf8'));
  worker.send({ kind: 'init', seq: 1, profile: 'production', clockMode: 'worker-local',
    timeScale: 0, scenarioContract, eventRing: createSimEventRingBuffer() });
  const initialized = await worker.ready;
  assert.equal(initialized.kind, 'ready', initialized.message);
  assert.equal(initialized.seq, 1);

  worker.send({ kind: 'finalize', seq: 2 });
  worker.failDecode();
  worker.failDecode();
  worker.send({ kind: 'laneHeartbeat', motionSampleId: 3 });
  await setImmediate();

  assert.deepEqual(worker.replies.map(reply => reply.kind), ['boot', 'ready', 'error']);
  assert.match(worker.replies[2].message, /directive deserialization failed/);
  assert.equal(worker.closes, 1);
});
