import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { Worker } from 'node:worker_threads';
import { acceptWorkerIntent, compilePhysicsModules, SimWorkerHost } from '../src/runtime/simWorkerChannel.js';
import { PHYSICS_BUILD } from '../src/core/physicsModules.js';
import scenario from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };

import {
  createRapierCspFunctionConstructor,
  withRapierCspFunctionBridge,
  loadRapierCompatRuntime,
} from '../src/core/rapierCompatRuntime.js';

const source = { moduleUrl: 'https://game.test/src/runtime/simWorkerChannel.js' };
const sourceFetch = async url => new Response(await readFile(new URL('..' + new URL(url).pathname, import.meta.url)));

class PhysicsWorker extends Worker {
  constructor() {
    super(new URL('./helpers/physics-module-worker.mjs', import.meta.url));
    this.on('message', data => this.onmessage?.({ data }));
    this.on('error', error => {
      if (!this.onerror) throw error; // Surface the original exception even during teardown.
      this.onerror({ error });
    });
  }
  postMessage(msg, transfer) {
    if (msg.kind === 'init') {
      assert.ok(msg.physicsModules.rapier instanceof WebAssembly.Module);
      assert.ok(msg.physicsModules.crowd instanceof WebAssembly.Module);
      assert.ok(msg.physicsModules.battle instanceof WebAssembly.Module);
      assert.ok(!transfer.some(item => item instanceof WebAssembly.Module));
    }
    super.postMessage(msg, transfer);
  }
}

function startWorker(host, physicsModules, WorkerImpl = PhysicsWorker) {
  const contractPromise = Promise.resolve({ document: scenario });
  const channel = host.start({ WorkerImpl, physicsModules, contractPromise });
  acceptWorkerIntent(channel, {
    contractPromise,
    initFields: { seed: 47, withPoseChannel: false, clockMode: 'manual' },
  });
  return new Promise((resolve, reject) => {
    channel.onError(reject);
    channel.onMessage(msg => {
      if (msg.kind === 'error') reject(new Error(msg.message));
      if (msg.kind === 'ready') resolve({ ...msg, channel });
    });
  });
}

test('successive browser lanes clone one compile per asset and start with fresh private physics', { timeout: 60000 }, async t => {
  // Node 22 lazily compiles its own HTTP parser on first access to Response.
  void globalThis.Response;
  const fetch = t.mock.method(globalThis, 'fetch', sourceFetch);
  const compile = t.mock.method(WebAssembly, 'compile');
  const host = new SimWorkerHost();
  t.after(() => host.dispose());
  const first = await startWorker(host, compilePhysicsModules(source));
  const old = first.channel.raw; // start() stages the lane; nothing is current until a press adopts it
  host.dispose();
  await old.terminate();
  const second = await startWorker(host, compilePhysicsModules(source));
  assert.notEqual(first.threadId, second.threadId);
  assert.equal(first.sample.bodies, 2);
  assert.ok(first.sample.contacts > 0);
  assert.ok(first.sample.x > 0);
  assert.deepEqual(second.sample, first.sample);
  assert.equal(compile.mock.callCount(), 3);
  assert.deepEqual(fetch.mock.calls.map(call => call.arguments[0]).sort(), [
    'https://game.test/src/core/battle/battle.wasm',
    'https://game.test/src/core/crowdCore/crowd_core.wasm',
    'https://game.test/vendor/rapier3d-compat/rapier.wasm',
  ]);
});

test('a CSP refusal restores the binding and cannot publish a runtime', async () => {
  const locked = {};
  Object.defineProperty(locked, 'Function', { value: Function, configurable: false });
  await assert.rejects(loadRapierCompatRuntime({ globalObject: locked }), /configurable global Function/);
  assert.equal(locked.Function, Function);
});

test('a stalled module body leaves Retry able to fetch fresh bytes', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const options = { moduleUrl: 'https://silent.test/page.js' };
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream()));
  const failed = assert.rejects(compilePhysicsModules(options), { name: 'TimeoutError' });
  for (let i = 0; i < 3; i++) {
    await new Promise(setImmediate);
    t.mock.timers.tick(30_000);
  }
  await failed;
  fetch.mock.mockImplementation(sourceFetch);
  const { rapier, crowd, battle } = await compilePhysicsModules(options);
  assert.ok(rapier instanceof WebAssembly.Module && crowd instanceof WebAssembly.Module && battle instanceof WebAssembly.Module);
});

test('a compilation CSP error, stale worker or failed module clone rejects startup', async t => {
  const host = new SimWorkerHost();
  t.after(() => host.dispose());
  t.mock.method(globalThis, 'fetch', sourceFetch);
  class Stub {
    constructor() {
      queueMicrotask(() => this.onmessage({ data: { kind: 'boot', physicsBuild: this.build } }));
    }
    build = PHYSICS_BUILD;
    postMessage(msg) {
      if (msg.kind === 'init') throw new DOMException('cannot clone physics module', 'DataCloneError');
    }
    terminate() {}
  }
  const blocked = t.mock.method(WebAssembly, 'compile', async () => { throw new WebAssembly.CompileError('CSP blocked Wasm'); });
  const options = { moduleUrl: 'https://csp.test/page.js' };
  await assert.rejects(startWorker(host, compilePhysicsModules(options), Stub), /CSP blocked Wasm/);
  host.dispose();
  blocked.mock.restore();
  const modules = compilePhysicsModules(options);
  await assert.rejects(startWorker(host, modules, class extends Stub { build = 'old'; }), /Incompatible simulation worker/);
  host.dispose();
  await assert.rejects(startWorker(host, modules, Stub), { name: 'DataCloneError' });
});

test('Rapier CSP bridge permits only wasm-bindgen legacy global lookup', () => {
  const globalObject = {};
  const SafeFunction = createRapierCspFunctionConstructor(globalObject);

  assert.equal(new SafeFunction('return this')(), globalObject);
  assert.equal(new SafeFunction(' return this; ')(), globalObject);
  assert.throws(() => new SafeFunction('return globalThis'), /rejected dynamic JavaScript source/);
  assert.throws(() => new SafeFunction('value', 'return value'), /rejected dynamic JavaScript source/);
});

test('Rapier CSP bridge restores the native Function binding after success or failure', async () => {
  const original = function NativeFunctionFixture() {};
  const globalObject = {};
  Object.defineProperty(globalObject, 'Function', {
    configurable: true,
    enumerable: false,
    writable: true,
    value: original,
  });

  const result = await withRapierCspFunctionBridge(async () => {
    assert.notEqual(globalObject.Function, original);
    return new globalObject.Function('return this')();
  }, globalObject);
  assert.equal(result, globalObject);
  assert.equal(globalObject.Function, original);

  await assert.rejects(
    withRapierCspFunctionBridge(async () => {
      throw new Error('init failed');
    }, globalObject),
    /init failed/,
  );
  assert.equal(globalObject.Function, original);
});

test('Rapier CSP bridge can retain its capability-limited constructor for lazy Electron lookups', async () => {
  const original = function NativeFunctionFixture() {};
  const globalObject = {};
  Object.defineProperty(globalObject, 'Function', {
    configurable: true,
    writable: true,
    value: original,
  });

  await withRapierCspFunctionBridge(async () => true, globalObject, { retainAfterSuccess: true });
  assert.notEqual(globalObject.Function, original);
  assert.equal(new globalObject.Function('return this')(), globalObject);
  assert.throws(() => new globalObject.Function('return globalThis'), /rejected dynamic JavaScript source/);
});
