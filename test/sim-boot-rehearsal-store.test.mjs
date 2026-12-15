import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));

test('prepare and init leave browser storage untouched, shutdown carries no save bytes', { timeout: 90_000 }, async t => {
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const posts = [];
  let resolveReply;
  globalThis.self = globalThis;
  globalThis.postMessage = message => {
    posts.push(message);
    if (message.seq != null || message.kind === 'error') resolveReply(message);
  };
  let seq = 0;
  const send = async directive => {
    const reply = new Promise(resolve => { resolveReply = resolve; });
    self.onmessage({ data: { ...directive, seq: ++seq } });
    const result = await reply;
    assert.notEqual(result.kind, 'error', result.stack || result.message);
    return result;
  };
  await import('../src/core/wholeSimBrowserWorker.js');
  await send({ kind: 'prepare' });
  await send({ kind: 'prepare' });
  await new Promise(setImmediate);
  assert.deepEqual(posts.map(m => m.kind), ['boot', 'prepared', 'prepared']);
  assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), storage);
  const ready = await send({ kind: 'init', profile: 'production', timeScale: 0, seed: 4242, scenarioContract });
  assert.equal(ready.kind, 'ready');
  assert.deepEqual(Object.getOwnPropertyDescriptor(globalThis, 'localStorage'), storage);
  const bye = await send({ kind: 'shutdown' });
  assert.deepEqual(bye, { kind: 'bye', seq });
});
