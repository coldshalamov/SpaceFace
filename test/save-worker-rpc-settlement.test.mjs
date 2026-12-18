import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { createSaveClient } from '../src/save/saveClient.js';
import { decodeSfs } from '../src/save/store/sfsCodec.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { campaignStore } from './helpers/campaignStore.mjs';
import { installRealmFs } from '../src/sim/runtime/simRealm.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { installSimCommandSink, uninstallSimCommandSink, laneCommandSink } from '../src/core/simLaneCommands.js';

// Initialize Node's lazy MessageEvent before Rapier temporarily replaces
// Function during boot. Undici captures that constructor on first use.
void globalThis.MessageEvent;
installRealmFs({ readFileSync, resolve });

async function boot(t) {
  const { request } = await campaignStore(t);
  const { host } = saveWriterHarness(t, { transport: request });
  const link = host.connect({ kind: 'campaigns' });
  t.after(() => link.close());
  const lane = createSimHost();
  await lane.init({ profile: 'production', seed: 4242, savePort: link.port });
  await lane.tick({ steps: 0, commands: [{ t: 'rpc', seq: 1, p: {
    id: 'boot', op: 'newGameBoot', payload: { opts: { seed: 4242 } },
  } }] });
  return lane;
}

async function slotFixture(lane, slot = 'quick') {
  const owner = lane.host.registry.get('save');
  assert.equal(await owner.saveAsync(slot), true);
  return owner.serialize(slot);
}

function mainFacade(lane) {
  let seq = 10;
  const bus = createBus(), replies = [];
  const sink = async (descriptor) => {
    const previous = laneCommandSink();
    uninstallSimCommandSink(); // Separate worker realm semantics in this single-process test.
    try {
      const command = structuredClone({ t: 'rpc', seq: ++seq, p: {
        id: descriptor.id, op: descriptor.op, payload: descriptor.args,
      } });
      const reply = await lane.tick({ steps: 0, commands: [command] });
      const ack = reply.rpcAcks.find((row) => row.id === descriptor.id);
      // Finish a broken pre-fix nested restore before teardown; its Promise still cannot clone.
      if (ack?.result?.result?.then) await ack.result.result;
      const delivered = structuredClone(reply);
      replies.push(delivered);
      return delivered.rpcAcks.find((row) => row.id === descriptor.id);
    } finally { if (previous) installSimCommandSink(previous); }
  };
  installSimCommandSink(sink);
  return { save: createLaneSystemFacade({ state: createGameState(4242), bus })('save'), replies,
    release() { uninstallSimCommandSink(); } };
}

test('compressed named Load settles before the real worker reply is structured-cloned', async t => {
  const lane = await boot(t);
  try {
    const envelope = await slotFixture(lane);
    const oldPlayer = lane.host.state.entities.get(lane.host.state.playerId);
    const reply = await lane.tick({ steps: 0, commands: [structuredClone({ t: 'rpc', seq: 2, p: {
      id: 'load', op: 'saveLoad', payload: { slot: 'quick' },
    } })] });
    const ack = reply.rpcAcks.find((row) => row.id === 'load');
    if (ack?.result?.result?.then) await ack.result.result;
    const delivered = structuredClone(reply).rpcAcks.find((row) => row.id === 'load');
    assert.equal(delivered.ok, true);
    assert.equal(delivered.result.ok, true);
    assert.equal(delivered.result.result, true);
    assert.equal(lane.host.state.world.currentSectorId, envelope.data.world.currentSectorId);
    assert.notEqual(lane.host.state.entities.get(lane.host.state.playerId), oldPlayer);
    assert.equal(lane.host.state.entities.get(lane.host.state.playerId).alive, true);
  } finally { lane.shutdown(); }
});

test('worker boot reports a refused native backend with its recovery stage', async t => {
  const lane = await boot(t);
  const physics = lane.host.registry.get('physics');
  const prepare = physics.prepareBackend;
  try {
    physics.prepareBackend = async () => false;
    const reply = await lane.tick({ steps: 0, commands: [{ t: 'rpc', seq: 2, p: {
      id: 'boot-refused', op: 'newGameBoot', payload: { opts: { seed: 4242 } },
    } }] });
    const ack = structuredClone(reply).rpcAcks.find(row => row.id === 'boot-refused');
    assert.equal(ack.ok, false);
    assert.equal(ack.code, 'PHYSICS_BACKEND_UNAVAILABLE');
    assert.equal(ack.stage, 'physics-authority');
    assert.equal(lane.host.pendingGameStarted, null);
  } finally {
    physics.prepareBackend = prepare;
    lane.shutdown();
  }
});

test('main save facade returns the settled owner refusal, not a truthy transport envelope', async t => {
  const lane = await boot(t);
  const main = mainFacade(lane);
  try {
    assert.equal(await main.save.load('missing-rpc-slot'), false);
    const ack = main.replies.at(-1).rpcAcks.at(-1);
    assert.equal(ack.ok, true, 'transport completion differs from owner acceptance');
    assert.equal(ack.result.ok, false);
    assert.equal(ack.result.result, false);
    assert.equal(lane.host.state.entities.get(lane.host.state.playerId)?.alive, true);
  } finally { main.release(); lane.shutdown(); }
});

test('latest Continue reads fresh campaign headers after an empty list', async t => {
  const lane = await boot(t);
  const main = mainFacade(lane);
  try {
    assert.equal(await main.save.load('latest'), false, 'no flight yet');
    const envelope = await slotFixture(lane);
    assert.equal(await main.save.load('latest'), true, 'Continue finds the slot just written by the owner');
    assert.equal(main.replies.at(-1).rpcAcks.at(-1).result.result, true);
    assert.equal(lane.host.state.world.currentSectorId, envelope.data.world.currentSectorId);
    assert.equal(lane.host.state.entities.get(lane.host.state.playerId)?.alive, true);
  } finally { main.release(); lane.shutdown(); }
});

test('FileReader import callback requires settled owner success, including explicit legacy owner results', async () => {
  const originalReader = globalThis.FileReader;
  const originalSink = laneCommandSink();
  const sent = [];
  globalThis.FileReader = class {
    readAsText(file) {
      this.result = file.text;
      queueMicrotask(() => this.onload());
    }
  };
  const save = createLaneSystemFacade({ state: createGameState(4242), bus: createBus() })('save');
  try {
    for (const [owner, expected] of [
      [{ ok: true, result: { ok: false, result: false } }, false],
      [{ ok: true, result: { ok: true, result: true } }, true],
      [{ ok: true, result: false }, false],
      [{ ok: true, result: true }, true],
      [{ ok: false }, false],
      [{ ok: true }, false],
      [{ ok: true, result: {} }, false],
      [undefined, false],
      [null, false],
      [false, false],
      [true, false],
    ]) {
      installSimCommandSink((descriptor) => {
        sent.push(structuredClone(descriptor));
        return Promise.resolve(structuredClone(owner));
      });
      const result = await new Promise((resolve) => save.importFile({ text: '{"fixture":"callback"}' }, resolve));
      assert.equal(result, expected, `callback for ${JSON.stringify(owner)}`);
      assert.equal(sent.at(-1).op, 'saveImport');
      assert.deepEqual(sent.at(-1).args, { json: '{"fixture":"callback"}', slot: null });
    }
    installSimCommandSink(() => Promise.reject(new Error('worker unavailable')));
    assert.equal(await new Promise((resolve) => save.importFile({ text: '{}' }, resolve)), false);
  } finally {
    if (originalReader === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = originalReader;
    uninstallSimCommandSink();
    if (originalSink) installSimCommandSink(originalSink);
  }
});

// RP07 — a file read started for one flight must not dispatch its import to a successor.
test('a delayed import read for a superseded flight dispatches nothing to the current lane', async () => {
  const originalReader = globalThis.FileReader;
  const originalSink = laneCommandSink();
  const readers = [];
  const sent = [];
  globalThis.FileReader = class {
    readAsText(file) {
      if (file?.throwOnRead) throw new Error('read exploded');
      this.file = file;
      readers.push(this);
    }
  };
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  const harness = ({ incarnation = 1, generation, supplyLane = true } = {}) => {
    const state = createGameState(4242);
    if (generation !== undefined) state.render.admissionRunGeneration = generation;
    const identity = { incarnation, closed: false };
    const ctx = { state, bus: createBus() };
    if (supplyLane) {
      ctx.simLaneRuntime = {
        get incarnation() { return identity.incarnation; },
        runner: { isClosed: () => identity.closed },
      };
    }
    return { state, identity, save: createLaneSystemFacade(ctx)('save') };
  };
  const startRead = (save, file, slot) => {
    const callbacks = [];
    save.importFile(file, (ok) => callbacks.push(ok), slot);
    return { callbacks, reader: readers.at(-1) };
  };
  const releaseRead = (reader) => { reader.result = reader.file.text; reader.onload(); };
  try {
    installSimCommandSink((descriptor) => {
      sent.push(structuredClone(descriptor));
      return Promise.resolve({ ok: true, result: { ok: true, result: true } });
    });
    // Replacement incarnation behind the same sink: the live getter moves, no RPC may leave.
    {
      const { identity, save } = harness({ generation: 7 });
      sent.length = 0;
      const { callbacks, reader } = startRead(save, { text: '{"fixture":"old-incarnation"}' }, 'keep');
      identity.incarnation += 1;
      releaseRead(reader);
      await flush();
      assert.deepEqual(callbacks, [false]);
      assert.equal(sent.length, 0);
      assert.equal(reader.onload, null);
    }
    // Superseding run generation on the same lane: likewise nothing dispatches.
    {
      const { state, save } = harness({ generation: 7 });
      sent.length = 0;
      const { callbacks, reader } = startRead(save, { text: '{"fixture":"old-generation"}' }, 'keep');
      state.render.admissionRunGeneration += 1;
      releaseRead(reader);
      await flush();
      assert.deepEqual(callbacks, [false]);
      assert.equal(sent.length, 0);
    }
    // First run transition during the read: generation appears (undefined -> 1)
    // on the same lane and incarnation, so the delayed read is stale too.
    {
      const { state, save } = harness();
      assert.equal(state.render.admissionRunGeneration, undefined);
      sent.length = 0;
      const { callbacks, reader } = startRead(save, { text: '{"fixture":"first-generation"}' }, 'keep');
      state.render.admissionRunGeneration = 1;
      releaseRead(reader);
      await flush();
      assert.deepEqual(callbacks, [false]);
      assert.equal(sent.length, 0);
      assert.equal(reader.onload, null);
      assert.equal(reader.onerror, null);
      assert.equal(reader.onabort, null);
    }
    // Same incarnation, but the captured lane has closed since the read started.
    {
      const { identity, save } = harness({ generation: 7 });
      sent.length = 0;
      const { callbacks, reader } = startRead(save, { text: '{"fixture":"closed-lane"}' }, 'keep');
      identity.closed = true;
      releaseRead(reader);
      await flush();
      assert.deepEqual(callbacks, [false]);
      assert.equal(sent.length, 0);
    }
    // Current flight: exactly one saveImport with the original JSON and destination slot.
    {
      const { save } = harness({ generation: 7 });
      sent.length = 0;
      const { callbacks, reader } = startRead(save, { text: '{"fixture":"current"}' }, 'dest');
      releaseRead(reader);
      await flush();
      assert.deepEqual(callbacks, [true]);
      assert.equal(sent.length, 1);
      assert.equal(sent[0].op, 'saveImport');
      assert.deepEqual(sent[0].args, { json: '{"fixture":"current"}', slot: 'dest' });
      assert.equal(reader.onload, null);
    }
    // A host supplying neither identity field imports exactly as before.
    {
      const { save } = harness({ supplyLane: false });
      sent.length = 0;
      const { callbacks, reader } = startRead(save, { text: '{"fixture":"plain"}' }, 'plain-slot');
      releaseRead(reader);
      await flush();
      assert.deepEqual(callbacks, [true]);
      assert.equal(sent.length, 1);
      assert.deepEqual(sent[0].args, { json: '{"fixture":"plain"}', slot: 'plain-slot' });
    }
  } finally {
    if (originalReader === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = originalReader;
    uninstallSimCommandSink();
    if (originalSink) installSimCommandSink(originalSink);
  }
});

test('import reader error, abort and synchronous read failure each settle once as false with no RPC', async () => {
  const originalReader = globalThis.FileReader;
  const originalSink = laneCommandSink();
  const readers = [];
  const sent = [];
  globalThis.FileReader = class {
    readAsText(file) {
      if (file?.throwOnRead) throw new Error('read exploded');
      this.file = file;
      readers.push(this);
    }
  };
  const save = createLaneSystemFacade({ state: createGameState(4242), bus: createBus() })('save');
  try {
    installSimCommandSink((descriptor) => {
      sent.push(structuredClone(descriptor));
      return Promise.resolve({ ok: true, result: { ok: true, result: true } });
    });
    for (const settle of ['error', 'abort']) {
      const callbacks = [];
      save.importFile({ text: '{}' }, (ok) => callbacks.push(ok), 'slot');
      const reader = readers.at(-1);
      const handler = settle === 'error' ? reader.onerror : reader.onabort;
      assert.equal(typeof handler, 'function');
      handler(new Error('read failed'));
      handler(new Error('read failed again'));
      assert.deepEqual(callbacks, [false]);
      assert.equal(reader.onload, null);
      assert.equal(reader.onerror, null);
      assert.equal(reader.onabort, null);
    }
    assert.equal(sent.length, 0);
    const callbacks = [];
    save.importFile({ throwOnRead: true, text: '{}' }, (ok) => callbacks.push(ok), 'slot');
    assert.deepEqual(callbacks, [false]);
    assert.equal(sent.length, 0);
  } finally {
    if (originalReader === undefined) delete globalThis.FileReader;
    else globalThis.FileReader = originalReader;
    uninstallSimCommandSink();
    if (originalSink) installSimCommandSink(originalSink);
  }
});

// The worker's control channel belongs to the page. The payload port is
// disposable, and two successive clients are free to use the same local id.
function writeFrom(link, campaignId, value) {
  const client = createSaveClient(link.port);
  const request = client.openRequest(1);
  const result = new Promise((resolve, reject) => {
    request.onmessage = ({ data }) => resolve(data);
    request.onerror = reject;
    request.postMessage({ type: 'file', id: 1, payload: {
      op: 'write', slot: 'quick', expectedGeneration: null,
      header: { kind: 'campaign', campaignId, schema: 1, gameVersion: 'test',
        savedAt: 1, generation: 1, playtime: 10, card: {} },
      payload: new Uint8Array([value]),
    } });
  });
  return { client, result };
}

test('a retired simulation keeps its own durable receipt when the next one reuses id 1', { timeout: 10000 }, async t => {
  const first = Promise.withResolvers(), second = Promise.withResolvers();
  const firstCall = Promise.withResolvers(), secondCall = Promise.withResolvers();
  const received = [], accepted = Promise.withResolvers(), settled = Promise.withResolvers();
  const { host, workers } = saveWriterHarness(t, {
    onAccepted: request => accepted.resolve(request),
    onReceipt: receipt => { received.push(receipt); settled.resolve(receipt); },
    transport(call) {
      if (call.campaignId === 'one') { firstCall.resolve(call); return first.promise; }
      secondCall.resolve(call);
      return second.promise;
    },
  });
  const binding = { kind: 'campaign', campaignId: 'one' };
  const a = host.connect(binding);
  binding.campaignId = 'two';
  const old = writeFrom(a, 'one', 17);
  const detached = assert.rejects(old.result, /save_client_closed/);
  assert.equal((await accepted.promise).serial, a.serial);
  old.client.close();
  a.close();
  await detached;
  const b = host.connect(binding);
  const current = writeFrom(b, 'two', 27);
  let answered = false;
  current.result.then(() => { answered = true; }, () => { answered = true; });
  const [one, two] = await Promise.all([firstCall.promise, secondCall.promise]);
  assert.equal(workers.length, 1);
  for (const [call, campaign, value] of [[one, 'one', 17], [two, 'two', 27]]) {
    assert.deepEqual(Object.keys(call).sort(), ['bytes', 'campaignId', 'expectedGeneration', 'kind', 'op', 'slot']);
    assert.equal(call.campaignId, campaign);
    assert.equal(call.slot, 'quick');
    assert.equal(call.expectedGeneration, null);
    const decoded = await decodeSfs(call.bytes);
    assert.equal(decoded.header.campaignId, campaign);
    assert.deepEqual([...decoded.payload], [value]);
  }
  const draining = host.drain();
  first.resolve();
  const receipt = await settled.promise;
  assert.equal(receipt.serial, a.serial);
  assert.equal(receipt.scope.campaignId, 'one');
  assert.equal(receipt.ok, true);
  assert.equal(answered, false);
  second.resolve();
  assert.equal((await current.result).type, 'file_result');
  assert.equal((await draining).length, 2);
  assert.deepEqual(received.map(r => [r.serial, r.id, r.ok]), [[a.serial, 1, true], [b.serial, 1, true]]);
  b.close();
});

test('a broken writer fails accepted requests once and drains outstanding host writes before replacement', { timeout: 10000 }, async t => {
  const started = Promise.withResolvers(), done = Promise.withResolvers();
  const receipts = [];
  const { host, workers } = saveWriterHarness(t, {
    transport() { started.resolve(); return done.promise; },
    onReceipt: receipt => receipts.push(receipt),
  });
  const link = host.connect({ kind: 'campaign', campaignId: 'one' }, reason => job.client.close(reason));
  const job = writeFrom(link, 'one', 1);
  const refused = assert.rejects(job.result, /save_worker_failed/);
  await started.promise;
  let drained = false;
  const quitting = host.drain().then(() => { drained = true; });
  workers[0].onerror(new Error('writer crashed'));
  await refused;
  assert.throws(() => host.connect(), /draining/);
  await new Promise(setImmediate);
  assert.equal(drained, false, 'quit must wait for a host commit after writer failure');
  done.resolve();
  await quitting;
  const next = host.connect({ kind: 'campaign', campaignId: 'two' });
  const mismatch = await writeFrom(next, 'one', 1).result;
  assert.equal(mismatch.type, 'error');
  assert.match(mismatch.reason, /scope mismatch/);
  assert.equal(workers.length, 2);
  assert.deepEqual(receipts.map(r => [r.serial, r.id, r.ok]), [[link.serial, 1, false], [next.serial, 1, false]]);
  next.close();
});

test('the page profile uses the Electron transport only for scoped encoded bytes', async t => {
  const calls = [];
  let file;
  const previous = globalThis.spacefaceShell;
  t.after(() => {
    if (previous === undefined) delete globalThis.spacefaceShell;
    else globalThis.spacefaceShell = previous;
  });
  globalThis.spacefaceShell = { saveFile(call) {
    calls.push(call);
    if (call.op === 'write') { file = call.bytes; return; }
    return { bytes: file, recovery: false };
  } };
  const { host } = saveWriterHarness(t);
  const profile = host.profile();
  await profile.write('racing', { kind: 'profile', campaignId: null, schema: 1, gameVersion: 'test',
    savedAt: 1, generation: 1, playtime: 10, card: {} }, new Uint8Array([42]), null);
  assert.deepEqual([...(await profile.read('racing')).payload], [42]);
  assert.deepEqual(calls.map(c => [c.kind, c.campaignId, c.op]), [['profile', null, 'write'], ['profile', null, 'read']]);
  assert.deepEqual([...(await decodeSfs(file)).payload], [42]);
});

// RP01 — lane death must release admitted durable-save waiters at once.
function trackSettlement(promise) {
  const tracked = { settled: false, value: undefined, error: undefined, promise: null };
  tracked.promise = Promise.resolve(promise).then(
    (value) => { tracked.settled = true; tracked.value = value; },
    (error) => { tracked.settled = true; tracked.error = error; },
  );
  return tracked;
}

const flushSettlementObservers = () => new Promise((resolve) => setImmediate(resolve));
const busListenerCount = (bus, event) => bus._listeners?.get(event)?.size ?? 0;

test('lane failure settles admitted save and prepareForQuit waiters and late receipts cannot release the replacement request', async () => {
  const bus = createBus();
  let drainCalls = 0;
  const save = createLaneSystemFacade({
    state: createGameState(4242), bus,
    helpers: { drainSaveWriter: async () => { drainCalls += 1; } },
  })('save');
  const previousSink = laneCommandSink();
  const admitted = [];
  const bothAdmitted = Promise.withResolvers();
  try {
    // Real admission acks ({ ok:true, result:{ ok:true, pending:true } }) and
    // deliberately no save:durabilitySettled events for either operation.
    installSimCommandSink((descriptor) => {
      admitted.push(descriptor);
      if (admitted.length === 2) bothAdmitted.resolve();
      return Promise.resolve({ ok: true, result: { ok: true, pending: true } });
    });
    const write = save.save('quick');
    const quit = save.prepareForQuit();
    const writeTracked = trackSettlement(write);
    const quitTracked = trackSettlement(quit);
    await bothAdmitted.promise;
    await flushSettlementObservers();
    assert.equal(writeTracked.settled, false, 'admission alone is not durable success');
    assert.equal(quitTracked.settled, false, 'admission alone is not durable success');
    assert.deepEqual(admitted.map((d) => [d.op, d.args.slot ?? null]),
      [['saveWrite', 'quick'], ['savePrepareQuit', null]]);
    const writeToken = admitted.find((d) => d.op === 'saveWrite').args.token;
    const quitToken = admitted.find((d) => d.op === 'savePrepareQuit').args.token;
    assert.equal(typeof writeToken, 'string');
    assert.equal(typeof quitToken, 'string');
    assert.notEqual(writeToken, quitToken);

    bus.emit('sim:laneFailed', { error: 'sim worker died', site: 'test-lane-failure' });
    assert.deepEqual(await write, { ok: false, reason: 'sim worker died' });
    assert.deepEqual(await quit, { ok: false, reason: 'sim worker died' });
    assert.equal(writeTracked.settled, true);
    assert.equal(quitTracked.settled, true);
    assert.equal(drainCalls, 0, 'failed operations must not trigger the writer drain');
    assert.equal(busListenerCount(bus, 'save:durabilitySettled'), 0, 'durability listener removed on settle');
    assert.equal(busListenerCount(bus, 'sim:laneFailed'), 0, 'lane-failure listener removed when idle');

    // Late successes for the captured (already settled) tokens change nothing.
    bus.emit('save:durabilitySettled', { token: writeToken, ok: true, localSaved: true });
    bus.emit('save:durabilitySettled', { token: quitToken, ok: true, reason: null });
    await flushSettlementObservers();
    assert.deepEqual(writeTracked.value, { ok: false, reason: 'sim worker died' });
    assert.deepEqual(quitTracked.value, { ok: false, reason: 'sim worker died' });
    assert.equal(drainCalls, 0, 'late success must not trigger the writer drain');

    // A new request on the replacement sink accepts its own receipt only.
    const replacementCalls = [];
    const replacementAdmitted = Promise.withResolvers();
    installSimCommandSink((descriptor) => {
      replacementCalls.push(descriptor);
      replacementAdmitted.resolve();
      return Promise.resolve({ ok: true, result: { ok: true, pending: true } });
    });
    const replacement = save.prepareForQuit();
    const replacementTracked = trackSettlement(replacement);
    await replacementAdmitted.promise;
    await flushSettlementObservers();
    assert.equal(replacementTracked.settled, false);
    assert.equal(replacementCalls.length, 1);
    assert.equal(replacementCalls[0].op, 'savePrepareQuit');
    const replacementToken = replacementCalls[0].args.token;
    assert.notEqual(replacementToken, writeToken);
    assert.notEqual(replacementToken, quitToken);
    bus.emit('save:durabilitySettled', { token: writeToken, ok: true });
    bus.emit('save:durabilitySettled', { token: quitToken, ok: true });
    await flushSettlementObservers();
    assert.equal(replacementTracked.settled, false, 'late success for a captured token must not release the next request');
    assert.equal(drainCalls, 0);
    const ownReceipt = { token: replacementToken, ok: true, reason: null };
    bus.emit('save:durabilitySettled', ownReceipt);
    assert.deepEqual(await replacement, ownReceipt);
    assert.equal(drainCalls, 1, 'only the matching successful receipt triggers the writer drain');
    assert.equal(busListenerCount(bus, 'save:durabilitySettled'), 0);
    assert.equal(busListenerCount(bus, 'sim:laneFailed'), 0);
  } finally {
    uninstallSimCommandSink();
    if (previousSink) installSimCommandSink(previousSink);
  }
});

test('a durability receipt arriving before the RPC ack settles its matching waiter', async () => {
  const bus = createBus();
  let drainCalls = 0;
  const save = createLaneSystemFacade({
    state: createGameState(4242), bus,
    helpers: { drainSaveWriter: async () => { drainCalls += 1; } },
  })('save');
  const previousSink = laneCommandSink();
  let capturedDescriptor = null;
  let capturedReceipt = null;
  try {
    installSimCommandSink((descriptor) => {
      capturedDescriptor = descriptor;
      capturedReceipt = { token: descriptor.args.token, ok: true, reason: null };
      bus.emit('save:durabilitySettled', capturedReceipt);
      return Promise.resolve({ ok: true, result: { ok: true, pending: true } });
    });
    const result = await save.prepareForQuit();
    assert.equal(capturedDescriptor.op, 'savePrepareQuit');
    assert.deepEqual(result, capturedReceipt);
    assert.equal(drainCalls, 1, 'matching successful receipt triggers the writer drain');
    assert.equal(busListenerCount(bus, 'save:durabilitySettled'), 0);
    assert.equal(busListenerCount(bus, 'sim:laneFailed'), 0);
  } finally {
    uninstallSimCommandSink();
    if (previousSink) installSimCommandSink(previousSink);
  }
});

test('a synchronous sink throw settles prepareForQuit as a failure without draining', async () => {
  const bus = createBus();
  let drainCalls = 0;
  const save = createLaneSystemFacade({
    state: createGameState(4242), bus,
    helpers: { drainSaveWriter: async () => { drainCalls += 1; } },
  })('save');
  const previousSink = laneCommandSink();
  try {
    installSimCommandSink(() => { throw new Error('sink exploded'); });
    assert.deepEqual(await save.prepareForQuit(), { ok: false, reason: 'sink exploded' });
    assert.equal(drainCalls, 0);
    assert.equal(busListenerCount(bus, 'save:durabilitySettled'), 0);
    assert.equal(busListenerCount(bus, 'sim:laneFailed'), 0);
  } finally {
    uninstallSimCommandSink();
    if (previousSink) installSimCommandSink(previousSink);
  }
});

test('rejected and refused RPC admissions settle as failures without draining', async () => {
  const bus = createBus();
  let drainCalls = 0;
  const save = createLaneSystemFacade({
    state: createGameState(4242), bus,
    helpers: { drainSaveWriter: async () => { drainCalls += 1; } },
  })('save');
  const previousSink = laneCommandSink();
  try {
    installSimCommandSink(() => Promise.reject(new Error('rpc rejected')));
    assert.deepEqual(await save.prepareForQuit(), { ok: false, reason: 'rpc rejected' });
    installSimCommandSink(() => Promise.resolve({ ok: true, result: { ok: false, reason: 'save-not-accepted' } }));
    assert.deepEqual(await save.prepareForQuit(), { ok: false, reason: 'save-not-accepted' });
    installSimCommandSink(() => Promise.resolve({ ok: false, reason: 'lane-closed' }));
    assert.deepEqual(await save.save('quick'), { ok: false, reason: 'lane-closed' });
    assert.equal(drainCalls, 0);
    assert.equal(busListenerCount(bus, 'save:durabilitySettled'), 0);
    assert.equal(busListenerCount(bus, 'sim:laneFailed'), 0);
  } finally {
    uninstallSimCommandSink();
    if (previousSink) installSimCommandSink(previousSink);
  }
});
