import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));

function stubStoreNetwork() {
  const saved = { location: globalThis.location, fetch: globalThis.fetch };
  const traffic = [];
  // A worker served over http(s) is what makes the store reachable (sharedPlayerStoreAvailable).
  globalThis.location = { protocol: 'http:', origin: 'http://127.0.0.1:9', host: '127.0.0.1:9', href: 'http://127.0.0.1:9/' };
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).includes('__spaceface_player_store')) {
      const method = String(init.method || 'GET').toUpperCase();
      traffic.push({ method, keys: method === 'PUT' ? Object.keys(JSON.parse(init.body).keys || {}) : [] });
      return new Response(JSON.stringify({ ok: true, keys: {} }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response('', { status: 404 });
  };
  return {
    traffic,
    restore() {
      if (saved.location === undefined) delete globalThis.location; else globalThis.location = saved.location;
      globalThis.fetch = saved.fetch;
    },
  };
}

test('preparing twice leaves the store untouched and only init installs the write relay', { timeout: 90_000 }, async t => {
  const net = stubStoreNetwork();
  t.after(net.restore);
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
  assert.equal(typeof globalThis.localStorage, 'undefined', 'no lane storage shim before init');
  assert.deepEqual(net.traffic, []);
  const ready = await send({ kind: 'init', profile: 'production', timeScale: 0, seed: 4242, scenarioContract,
    initialSharedStoreKeys: { 'sf.settings': '{}' } });
  assert.equal(ready.kind, 'ready');
  assert.equal(localStorage.getItem('sf.settings'), '{}');
  localStorage.setItem('sf.after.init', 'y');
  const bye = await send({ kind: 'shutdown' });
  assert.equal(bye.kind, 'bye');
  assert.deepEqual(bye.storageOps.filter(op => op.key === 'sf.after.init'),
    [{ op: 'set', key: 'sf.after.init', value: 'y' }]);
  const { pushSharedPlayerStore } = await import('../src/save/sharedPlayerStore.js');
  assert.equal(await pushSharedPlayerStore({ 'sf.save.crucible_meta': '{}' }), true);
  assert.ok(net.traffic.some(row => row.method === 'PUT' && row.keys.includes('sf.save.crucible_meta')));
});
