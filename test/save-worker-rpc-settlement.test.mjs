import { saveWriterHarness } from './helpers/save-worker-bundle.mjs';
import { createSaveClient } from '../src/save/saveClient.js';
import { decodeSfs } from '../src/save/store/sfsCodec.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { installRealmFs, stageLaneStorage } from '../src/sim/runtime/simRealm.js';
import { createSimHost } from '../scripts/lib/simWorkerHost.mjs';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { createGameState } from '../src/core/gameState.js';
import { createBus } from '../src/core/eventBus.js';
import { installSimCommandSink, uninstallSimCommandSink, laneCommandSink } from '../src/core/simLaneCommands.js';

// Initialize Node's lazy MessageEvent before Rapier temporarily replaces
// Function during boot. Undici captures that constructor on first use.
void globalThis.MessageEvent;
installRealmFs({ readFileSync, resolve });

async function boot() {
  const lane = createSimHost();
  await lane.init({ profile: 'production', seed: 4242 });
  await lane.tick({ steps: 0, commands: [{ t: 'rpc', seq: 1, p: {
    id: 'boot', op: 'newGameBoot', payload: { opts: { seed: 4242 } },
  } }] });
  return lane;
}

function slotFixture(lane, slot = 'quick') {
  const envelope = lane.host.registry.get('save').serialize(slot);
  const raw = JSON.stringify({ fmt: 'spaceface-save-gz', gz: 1, version: envelope.version,
    savedAt: envelope.savedAt, checksum: envelope.checksum,
    payload: gzipSync(JSON.stringify(envelope)).toString('base64') });
  // Owned staged worker storage, not a player's actual slot/profile. The index metadata and
  // compressed bytes both describe the real production owner's serialized envelope.
  stageLaneStorage({ [`sf.save.${slot}`]: raw, 'sf.save.index': JSON.stringify({ [slot]: {
    savedAt: envelope.savedAt, lastSavedAt: envelope.savedAt, version: envelope.version,
  } }) });
  return envelope;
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

test('compressed named Load settles before the real worker reply is structured-cloned', async () => {
  const lane = await boot();
  try {
    const envelope = slotFixture(lane);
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

test('worker boot reports a refused native backend with its recovery stage', async () => {
  const lane = await boot();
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

test('main save facade returns the settled owner refusal, not a truthy transport envelope', async () => {
  const lane = await boot();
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

test('latest Continue finds newly staged gzip bytes after the worker cached an empty slot index', async () => {
  const lane = await boot();
  const main = mainFacade(lane);
  try {
    stageLaneStorage({});
    assert.equal(await main.save.load('latest'), false, 'prime the worker index before staging the slot');
    const envelope = slotFixture(lane);
    assert.equal(await main.save.load('latest'), true, 'Continue finds the valid slot staged by main');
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
