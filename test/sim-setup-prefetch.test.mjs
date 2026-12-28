import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { createBrowserChannel } from '../src/runtime/simWorkerChannel.js';

function channelFor(t, sent) {
  class WorkerImpl {
    postMessage(msg) { sent.push(msg); }
    terminate() {}
  }
  const channel = createBrowserChannel({ WorkerImpl });
  t.after(() => channel.terminate());
  return channel;
}

test('only a booted, idle browser worker spends a single setup hint, never an init slot', t => {
  const sent = [];
  const channel = channelFor(t, sent);
  channel.post({ kind: 'prepare' });
  assert.equal(channel.prefetchDoor('flight'), false);
  channel.receive({ kind: 'boot' });
  assert.deepEqual(sent, [{ kind: 'prepare' }]);
  assert.equal(channel.prefetchDoor('continue'), false);
  assert.equal(channel.prefetchDoor('swarm'), true);
  assert.equal(channel.prefetchDoor('swarm'), false);
  assert.equal(channel.prefetchDoor('flight'), false);
  channel.post({ kind: 'init', door: 'flight', seed: 123, seq: 7 });
  assert.deepEqual(sent.map(m => m.kind), ['prepare', 'prefetchDoor', 'init']);
  assert.deepEqual(sent[1], { kind: 'prefetchDoor', door: 'swarm' });
  assert.equal(sent[2].door, 'flight');
  assert.equal(sent[2].seed, 123);
  const active = channelFor(t, []);
  active.receive({ kind: 'boot' });
  active.post({ kind: 'init', seq: 1, door: 'swarm' });
  assert.equal(active.prefetchDoor('flight'), false);
  const retired = channelFor(t, []);
  retired.receive({ kind: 'boot' });
  retired.terminate();
  assert.equal(retired.prefetchDoor('swarm'), false);
});

test('a slow or failed setup import cannot hold up a different launch or publish a world', async t => {
  // Exercise the browser directive handler with an unresolved import, without
  // constructing a physics world, opening storage or starting a real worker.
  const workerUrl = new URL('../src/core/wholeSimBrowserWorker.js?setup-prefetch', import.meta.url).href;
  const stubs = new Map([
    ['../runtime/workerSystemFactoryTable.js', 'export const prepareWorkerModules = door => self.loadDoor(door)'],
    ['../runtime/laneSimulationService.js', `
      export const createLaneProgressPublisher = () => ({ bind() {} });
      export const createSimHost = () => ({ host: {}, effectiveTimeScale: () => 0,
        init: ({ door, seed }) => ({ door, seed }) });
    `],
    ['../data/modelTruth.js', 'export const installModelTruthCensusBytes = () => null'],
    ['./initializePhysicsModules.js', 'export const initializePhysicsModules = () => {}'],
  ]);
  const original = Object.getOwnPropertyDescriptor(globalThis, 'self');
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'self', original);
    else delete globalThis.self;
  });
  const load = Promise.withResolvers(), imports = [], replies = [];
  globalThis.self = {
    loadDoor(door) { imports.push(door); return load.promise; },
    postMessage(msg) { replies.push(msg); },
  };
  const hook = registerHooks({
    resolve(specifier, context, next) {
      if (context.parentURL !== workerUrl || !stubs.has(specifier)) return next(specifier, context);
      return { url: 'data:text/javascript,' + encodeURIComponent(stubs.get(specifier)), shortCircuit: true };
    },
  });
  const worker = await import('../src/core/wholeSimBrowserWorker.js?setup-prefetch').finally(() => hook.deregister());
  const send = data => self.onmessage({ data });
  send({ kind: 'prefetchDoor', door: 'flight' });
  assert.deepEqual(imports, ['flight']);
  assert.equal(worker.currentWorkerHost(), null);
  send({ kind: 'init', door: 'swarm', seed: 765, seq: 1 });
  await new Promise(setImmediate);
  assert.deepEqual(replies.map(m => m.kind), ['boot', 'ready'], replies[1]?.stack);
  assert.equal(replies[1].door, 'swarm');
  assert.equal(replies[1].seed, 765);
  send({ kind: 'prefetchDoor', door: 'swarm' });
  send({ kind: 'shutdown', seq: 2 });
  await new Promise(setImmediate);
  assert.deepEqual(imports, ['flight']);
  assert.equal(worker.currentWorkerHost(), null);
  load.reject(new Error('stale speculative import'));
  await new Promise(setImmediate);
  assert.deepEqual(replies.map(m => m.kind), ['boot', 'ready', 'bye']);
});
