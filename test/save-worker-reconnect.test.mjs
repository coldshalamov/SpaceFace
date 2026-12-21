import test from 'node:test';
import assert from 'node:assert/strict';
import { Worker } from 'node:worker_threads';
import { campaignStore } from './helpers/campaignStore.mjs';
import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { createPageSaveHost } from '../src/save/pageSaveHost.js';
import { createSaveClient } from '../src/save/saveClient.js';
import { SimWorkerHost, createBrowserChannel } from '../src/runtime/simWorkerChannel.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { createBus } from '../src/core/eventBus.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { laneRpc, laneSetMode } from '../src/core/simLaneCommands.js';
import scenarioContract from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };

class BrowserWorker extends Worker {
  constructor() {
    // Initialize Node's lazy MessageEvent before Rapier replaces Function.
    const entry = new URL('./fixtures/whole-sim-browser-worker-thread.mjs', import.meta.url);
    super(`void globalThis.MessageEvent; import(${JSON.stringify(entry.href)})`, { eval: true });
    this.on('message', data => this.onmessage?.({ data }));
    this.on('error', error => this.onerror?.({ error }));
  }
}

function next(bus, event) {
  return new Promise(resolve => {
    const off = bus.on(event, row => { off(); resolve(row); });
  });
}

test('failed replacement startups are bounded and release the quit waiter', { timeout: 5000 }, async t => {
  let attempts = 0, writer;
  const host = createPageSaveHost({
    createWriter() {
      attempts++;
      if (attempts === 2) throw new Error('worker unavailable');
      return writer = {
        postMessage(msg) {
          if (msg.kind === 'attach') this.port = msg.port;
          if (msg.kind === 'barrier') queueMicrotask(() => this.onerror());
        },
        terminate() { this.port.close(); },
      };
    },
  });
  const finished = Promise.withResolvers(), sent = [];
  const channel = createBrowserChannel({ saveHost: host, WorkerImpl: class {
    postMessage(msg) {
      sent.push(msg.kind);
      if (msg.kind === 'savePort') finished.resolve(msg.savePort);
    }
    terminate() {}
  } });
  t.after(async () => { channel.terminate(); await host.dispose(); });
  channel.receive({ kind: 'boot' });
  channel.post({ kind: 'init', seq: 1 });
  writer.onerror();
  assert.equal(await finished.promise, null);
  assert.deepEqual(sent, ['init', 'saveWriterFailed', 'savePort']);
  assert.equal(attempts, 4);
});

test('a writer crash fails one quick save, then the same flight saves, autosaves and retries a crashed quit',
  { timeout: 90000 }, async t => {
    const { request, store } = await campaignStore(t);
    const receipts = [], errors = [];
    let blocked;
    function blockNext(op) {
      blocked = { op, started: Promise.withResolvers(), release: Promise.withResolvers() };
      return blocked;
    }
    const { host, workers } = saveWriterHarness(t, {
      onReceipt: row => receipts.push(row),
      async transport(call) {
        if (call.op === blocked?.op) {
          const gate = blocked;
          blocked = null;
          gate.started.resolve();
          await gate.release.promise;
        }
        return request(call);
      },
    });
    const page = new SimWorkerHost(host);
    const channel = page.start({ WorkerImpl: BrowserWorker });
    const bus = createBus(), state = createGameState(4242);
    const helpers = { scenarioContract, drainSaveWriter: host.drain };
    const lane = createSimLaneRuntime({ host: page, state, registry: {}, bus, helpers,
      flags: { lane: 'worker', warnings: [], sab: false } });
    const save = createLaneSystemFacade({ state, bus, helpers })('save');
    const pump = setInterval(() => {
      if (!lane.runner.isClosed()) lane.runner.prepareWithoutAdvance();
    }, 10);
    bus.on('save:error', row => errors.push(row.reason));
    let gate;
    try {
      await lane.readyPromise;
      assert.equal((await laneRpc('newGameBoot', { opts: { seed: 4242 } })).ok, true);
      laneSetMode(state, bus, 'flight');
      gate = blockNext('list');
      const failed = next(bus, 'save:error');
      bus.emit('game:save', { slot: 'quick' });
      await gate.started.promise;
      workers[0].onerror(new Error('writer crashed'));
      assert.equal((await failed).reason, 'save_worker_failed');
      const started = next(bus, 'save:started');
      const quick = next(bus, 'save:completed');
      bus.emit('game:save', { slot: 'quick' });
      await started;
      assert.equal(workers.length, 1, 'the old disk call is still outstanding');
      gate.release.resolve();
      const saved = await quick;
      assert.equal(saved.slot, 'quick');
      const folder = store.campaign(saved.campaignId);
      assert.equal((await folder.read('quick')).header.savedAt, saved.savedAt);

      const auto = next(bus, 'save:completed');
      bus.emit('dock:undocked', {});
      const checkpoint = await auto;
      assert.equal(checkpoint.trigger, 'undock');
      assert.equal((await folder.read('auto')).header.savedAt, checkpoint.savedAt);

      gate = blockNext('list');
      const exit = next(bus, 'save:completed');
      const quitting = save.prepareForQuit();
      await gate.started.promise;
      workers[1].onmessageerror(new Error('quit writer failed'));
      gate.release.resolve();
      assert.equal((await quitting).ok, true);
      const final = await exit;
      assert.equal(final.trigger, 'exit_to_menu');
      assert.equal((await folder.read('auto-2')).header.savedAt, final.savedAt);

      // This time the page already has the bytes when the worker dies.
      gate = blockNext('write');
      const committed = next(bus, 'save:completed');
      const closing = save.prepareForQuit();
      await gate.started.promise;
      workers[2].onerror(new Error('receipt lost'));
      gate.release.resolve();
      assert.equal((await closing).ok, true);
      assert.equal((await folder.read('auto-3')).header.savedAt, (await committed).savedAt);
      assert.equal((await folder.read('auto')).header.generation, 1, 'one quit rotates only once');
      assert.equal(workers.length, 4);
      assert.deepEqual(errors, ['save_worker_failed']);
      assert.deepEqual(receipts.map(r => [r.serial, r.slot, r.ok || r.reason]), [
        [1, 'quick', 'save_worker_failed'], [2, 'quick', true], [2, 'auto', true],
        [2, 'auto', 'save_worker_failed'], [3, 'auto', true],
        [3, 'auto', 'save_worker_failed'], [4, 'auto', true],
      ]);
    } finally {
      gate?.release.resolve();
      clearInterval(pump);
      page.dispose();
      await channel.raw.terminate();
    }
  });

// RP02 — an isolated port failure rejects the outstanding sender call once;
// only a later explicit send opens a new port, with no replayed request.
const flushTurn = () => new Promise(setImmediate);
function track(promise) {
  const row = { settlements: 0, promise: promise.then(() => { row.settlements++; },
    error => { row.settlements++; row.error = error; throw error; }) };
  row.promise.catch(() => {});
  return row;
}

// In-process fake writer: the host hands it the real port2 peer, so a test
// can close that attached peer while the writer itself stays alive.
function fakeSaveRig(t) {
  const writers = [], attaches = [], requests = [], detaches = [], gates = [];
  const host = createPageSaveHost({
    createWriter() {
      const writer = {
        terminated: false,
        postMessage(msg) {
          if (msg.kind === 'detach') {
            detaches.push(msg.serial);
            queueMicrotask(() => writer.onmessage?.({ data: { kind: 'detached', serial: msg.serial } }));
          }
          if (msg.kind === 'barrier')
            queueMicrotask(() => writer.onmessage?.({ data: { kind: 'barrier', id: msg.id } }));
          if (msg.kind !== 'attach') return;
          const peer = msg.port;
          attaches.push({ serial: msg.serial, scope: msg.scope, peer });
          peer.onmessage = ({ data }) => {
            requests.push({ serial: msg.serial, id: data.id, type: data.type, payload: data.payload });
            writer.onmessage?.({ data: { kind: 'accepted', serial: msg.serial, id: data.id,
              type: data.type, op: data.payload?.op, slot: data.payload?.slot } });
            const reply = () => {
              writer.onmessage?.({ data: { kind: 'receipt', serial: msg.serial, id: data.id, ok: true } });
              peer.postMessage({ type: data.type === 'prepare_legacy' ? 'legacy_result' : 'file_result',
                id: data.id, result: { serial: msg.serial, id: data.id, op: data.payload?.op } });
            };
            const gate = gates.shift();
            if (gate) { gate.reply = reply; gate.started.resolve(); }
            else queueMicrotask(reply);
          };
        },
        terminate() { writer.terminated = true; },
      };
      writers.push(writer);
      return writer;
    },
  });
  t.after(() => host.dispose());
  return { host, writers, attaches, requests, detaches,
    holdNext() {
      const gate = { started: Promise.withResolvers(), reply: null };
      gates.push(gate);
      return gate;
    } };
}

test('closing the attached peer rejects the profile read once; the same handle then succeeds on a new attach', { timeout: 5000 }, async t => {
  const rig = fakeSaveRig(t);
  const profile = rig.host.profile();
  const gate = rig.holdNext();
  const first = track(profile.read('racing'));
  await gate.started.promise;
  rig.attaches[0].peer.close();
  await assert.rejects(first.promise, /save_worker_failed/);
  await flushTurn();
  assert.equal(first.settlements, 1, 'posted request rejects exactly once');
  assert.equal(rig.writers.length, 1, 'writer was never replaced');
  assert.equal(rig.writers[0].terminated, false, 'writer stays alive across an isolated port close');
  assert.deepEqual(rig.detaches, [1], 'retired binding closed its connect link');

  const gate2 = rig.holdNext();
  const second = profile.read('racing');
  await gate2.started.promise;
  assert.equal(rig.attaches.length, 2, 'later explicit read opened one fresh connection');
  assert.equal(rig.attaches[1].serial, 2);
  assert.deepEqual(rig.requests.map(row => [row.serial, row.id]), [[1, 1], [2, 2]],
    'the failed request is not replayed on the new port');
  // A delayed close of the superseded peer cannot disconnect the new sender.
  rig.attaches[0].peer.close();
  gate2.reply();
  const result = await second;
  assert.equal(result.serial, 2);
  assert.equal(result.id, 2);
  assert.equal(rig.writers.length, 1);
  // Deliver the stranded host receipt (the reply itself goes nowhere: the
  // peer is closed) so the host barrier in dispose can settle.
  try { gate.reply(); } catch { /* the closed peer refuses the reply */ }
});

class ControlledPort {
  constructor() {
    this.listeners = new Map();
    this.posted = [];
    this.throwNext = false;
    this.isClosed = false;
  }
  addEventListener(type, fn) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  fire(type) { for (const fn of this.listeners.get(type) ?? []) fn(); }
  postMessage(message) {
    if (this.throwNext) { this.throwNext = false; throw new Error('controlled send refusal'); }
    this.posted.push(message);
  }
  close() { this.isClosed = true; }
}

test('messageerror closes the client once; a delayed old close cannot disturb its replacement', { timeout: 5000 }, async () => {
  const reasons = [];
  const port = new ControlledPort();
  const client = createSaveClient(port, reason => reasons.push(reason));
  const request = client.openRequest(1);
  let settlements = 0;
  const done = new Promise((resolve, reject) => {
    request.onmessage = resolve;
    request.onerror = error => { settlements++; reject(error); };
  });
  request.postMessage({ type: 'file', id: 1, payload: { op: 'read', slot: 'racing' } });
  port.onmessageerror(new Error('decode failed'));
  await assert.rejects(done, /save_worker_failed/);
  await flushTurn();
  assert.equal(settlements, 1);
  assert.deepEqual(reasons, ['save_worker_failed']);
  assert.equal(client.openRequest(2), null);

  const replacementReasons = [];
  const port2 = new ControlledPort();
  const replacement = createSaveClient(port2, reason => replacementReasons.push(reason));
  // Late close and messageerror events for the superseded client.
  port.fire('close');
  port.onmessageerror(new Error('late decode failure'));
  await flushTurn();
  assert.deepEqual(reasons, ['save_worker_failed'], 'close notification fires once');
  const next = replacement.openRequest(1);
  assert.ok(next, 'replacement client survives the delayed old close');
  const answered = new Promise(resolve => { next.onmessage = resolve; });
  next.postMessage({ type: 'file', id: 1, payload: { op: 'read', slot: 'racing' } });
  port2.onmessage({ data: { id: 1, type: 'file_result', result: 'ok' } });
  assert.equal((await answered).data.result, 'ok');
  assert.deepEqual(replacementReasons, []);
});

test('a synchronous send refusal forgets only the unsent request; multi-post cancel release is unchanged', { timeout: 5000 }, async () => {
  const port = new ControlledPort();
  const client = createSaveClient(port);
  const refused = client.openRequest(1);
  let failures = 0;
  refused.onerror = () => { failures++; };
  port.throwNext = true;
  assert.throws(() => refused.postMessage({ type: 'file', id: 1, payload: {} }), /controlled send refusal/);
  refused.close();
  const reused = client.openRequest(1);
  refused.close();
  assert.throws(() => client.openRequest(1), /Duplicate save request/, 'late close leaves the replacement intact');
  reused.close();
  assert.equal(failures, 0, 'closing the unsent request posts no failure callback');
  assert.deepEqual(port.posted, [], 'no cancel is posted for a request that never left');

  const next = client.openRequest(2);
  const answered = new Promise(resolve => { next.onmessage = resolve; });
  next.postMessage({ type: 'file', id: 2, payload: {} });
  port.onmessage({ data: { id: 1, type: 'file_result', result: 'stale' } });
  port.onmessage({ data: { id: 2, type: 'file_result', result: 'ok' } });
  assert.equal((await answered).data.result, 'ok');

  // A partial multi-post request still releases its assembly exactly once.
  const chunked = client.openRequest(3);
  chunked.postMessage({ type: 'encode_begin', id: 3, payload: {} });
  chunked.close();
  chunked.close();
  assert.deepEqual(port.posted.at(-1), { id: 3, type: 'cancel' });
  assert.equal(port.posted.filter(message => message.type === 'cancel').length, 1);
});

test('the single-post sender rejects an uncloneable send with the original error and keeps its binding', { timeout: 5000 }, async t => {
  const rig = fakeSaveRig(t);
  const profile = rig.host.profile();
  await assert.rejects(
    profile.write('racing', { kind: 'profile' }, { payloadFn: () => 1 }, null),
    /could not be cloned/, 'the original postMessage error reaches the caller');
  assert.deepEqual(rig.requests, [], 'nothing was posted to the writer');
  assert.equal(rig.attaches.length, 1, 'no new connection was opened');
  const read = await profile.read('racing');
  assert.equal(read.serial, 1, 'the next send reuses the same binding');
  assert.equal(rig.attaches.length, 1);
  assert.deepEqual(rig.requests.map(row => [row.serial, row.id]), [[1, 2]],
    'only the unsent request was forgotten; ids keep their order');
});

test('writer-crash recovery still runs for Swarm and legacy sender handles', { timeout: 5000 }, async t => {
  const rig = fakeSaveRig(t);
  const swarm = rig.host.swarm();
  assert.equal((await swarm.read('resume')).serial, 1);
  const gate = rig.holdNext();
  const crashed = track(swarm.read('resume'));
  await gate.started.promise;
  rig.writers[0].onerror(new Error('writer crashed'));
  await assert.rejects(crashed.promise, /save_worker_failed/);
  await flushTurn();
  assert.equal(crashed.settlements, 1);
  assert.equal(rig.writers[0].terminated, true);
  assert.equal((await swarm.read('resume')).serial, 2, 'the same Swarm handle recovers on a fresh writer');
  assert.equal(rig.writers.length, 2);
  assert.equal(rig.attaches.length, 2);
  const legacy = await rig.host.prepareLegacyFlight({ hint: 'kept' });
  assert.equal(legacy.serial, 3, 'the legacy sender owns its own fresh binding');
  assert.deepEqual(rig.requests.map(row => [row.serial, row.id]), [[1, 1], [1, 2], [2, 3], [3, 1]]);
});
