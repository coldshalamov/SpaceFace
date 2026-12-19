// NIGHT-2 S06 — retire aborted request listeners in every port-loss case
// (worker crash, port close, cancel during reply, barrier reply after loss,
// reused numeric id) without replaying posted mutations, keeping a later
// explicit request usable. Drives the real createSaveClient /
// createCampaignSaveClient / createPageSaveHost seams against counting
// fake ports and a fake writer (shaped on save-worker-reconnect.test.mjs).
//
// Fail-on-before pins: handler/listener retirement counts, a throwing
// waiter stranding the rest of a client close, a throwing cancel post
// escaping retirement, posted-id reuse silently returning a request, and
// the sender waiter hung when the writer crashes inside the detach window
// (its onFailure was disarmed by link close before the detach landed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSaveClient, createCampaignSaveClient } from '../src/save/saveClient.js';
import { createPageSaveHost } from '../src/save/pageSaveHost.js';

const flush = () => new Promise(resolve => setImmediate(resolve));

function track(promise) {
  const row = { settlements: 0, value: undefined, error: undefined };
  row.promise = Promise.resolve(promise).then(
    value => { row.settlements++; row.value = value; },
    error => { row.settlements++; row.error = error; });
  return row;
}

// Self-bound every detach-window await: a settlement regression must fail
// this block fast with a named error, never hang the lane (the parent run
// passes no --test-timeout). The timer is cleared on settle, so a passing
// block retains no handle.
async function bounded(promise, label, ms = 2000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} did not settle within ${ms}ms`)), ms);
  });
  try { return await Promise.race([promise, timeout]); }
  finally { clearTimeout(timer); }
}

// Counting port double: records listeners (and removals), posted messages,
// and can refuse the next post. onmessage/onmessageerror are plain props,
// like a real MessagePort.
class FakePort {
  constructor() {
    this.listeners = new Map();
    this.posted = [];
    this.throwNextPost = false;
    this.closed = false;
    this.onmessage = null;
    this.onmessageerror = null;
  }
  addEventListener(type, fn) {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type) ?? [];
    const at = list.indexOf(fn);
    if (at >= 0) list.splice(at, 1);
  }
  listenerCount(type) { return this.listeners.get(type)?.length ?? 0; }
  fire(type, ...args) { for (const fn of [...(this.listeners.get(type) ?? [])]) fn(...args); }
  postMessage(message) {
    if (this.throwNextPost) { this.throwNextPost = false; throw new Error('port post refused'); }
    this.posted.push(message);
  }
  deliver(data) { this.onmessage?.({ data }); }
  close() { this.closed = true; }
}

test('reply settles once with the exact payload and retires every request listener', async () => {
  const port = new FakePort();
  const reasons = [];
  const client = createSaveClient(port, reason => reasons.push(reason));
  const request = client.openRequest(1);
  const seen = [];
  request.onmessage = ({ data }) => seen.push(data);
  request.onerror = error => seen.push(['error', error]);
  request.postMessage({ type: 'file', id: 1, payload: { op: 'read' } });
  assert.equal(port.listenerCount('close'), 1);

  const payload = { type: 'file_result', id: 1, result: { serial: 9, values: [1, 2, 3] } };
  port.deliver(payload);
  assert.equal(seen.length, 1);
  assert.equal(seen[0], payload, 'success payload passes through unchanged');
  assert.equal(request.onmessage, null, 'reply handler retired on settle');
  assert.equal(request.onerror, null, 'error handler retired on settle');

  port.deliver(payload);
  assert.equal(seen.length, 1, 'duplicate reply is dropped by pending absence');
  request.close();
  assert.equal(port.posted.filter(message => message.type === 'cancel').length, 0,
    'closing after the reply posts no cancel');

  client.close();
  assert.deepEqual(reasons, ['save_client_closed']);
  assert.equal(port.listenerCount('close'), 0, 'port close listener removed on close');
  client.close();
  port.deliver(payload);
  await flush();
  assert.deepEqual(reasons, ['save_client_closed'], 'close notification fires exactly once');
  assert.equal(seen.length, 1);
  assert.equal(client.openRequest(2), null, 'a closed client opens no further requests');
});

test('client close rejects every waiter once even when one handler throws or re-enters', async () => {
  const port = new FakePort();
  const order = [];
  const client = createSaveClient(port, reason => order.push(['closed', reason]));
  const a = client.openRequest(1);
  const b = client.openRequest(2);
  const c = client.openRequest(3);
  for (const [request, id] of [[a, 1], [b, 2], [c, 3]])
    request.postMessage({ type: 'file', id, payload: {} });
  a.onerror = () => { order.push(['a']); b.close(); throw new Error('waiter exploded'); };
  b.onerror = error => order.push(['b', error.message]);
  c.onerror = error => order.push(['c', error.message]);

  client.close();
  assert.deepEqual(order, [['a'], ['b', 'save_client_closed'], ['c', 'save_client_closed'], ['closed', 'save_client_closed']],
    'pending is cleared before callbacks: the re-entered cancel is a no-op, the snapshot still rejects b once, and the throw cannot strand c or onClose');
  assert.equal(b.onmessage, null);
  assert.equal(b.onerror, null, 'every snapshot handler is retired before invocation');
  assert.equal(port.posted.filter(message => message.type === 'cancel').length, 0,
    'no cancel is posted to the already-closed port during retirement');

  port.fire('close');
  port.deliver({ id: 3, type: 'file_result', result: 'late' });
  await flush();
  assert.deepEqual(order, [['a'], ['b', 'save_client_closed'], ['c', 'save_client_closed'], ['closed', 'save_client_closed']],
    'late close and reply after retirement change nothing');
});

test('cancel during reply settles the waiter once in either order and never throws past retirement', async () => {
  const port = new FakePort();
  const client = createSaveClient(port);

  // Cancel first: the late reply is dropped, the waiter is not notified.
  const cancelled = client.openRequest(1);
  const cancelledCalls = [];
  cancelled.onmessage = () => cancelledCalls.push('message');
  cancelled.onerror = () => cancelledCalls.push('error');
  cancelled.postMessage({ type: 'file', id: 1, payload: {} });
  cancelled.close();
  assert.deepEqual(port.posted.at(-1), { id: 1, type: 'cancel' });
  assert.equal(cancelled.onmessage, null);
  assert.equal(cancelled.onerror, null);
  cancelled.close();
  assert.equal(port.posted.filter(message => message.type === 'cancel').length, 1,
    'double cancel posts exactly one cancel');
  port.deliver({ id: 1, type: 'file_result', result: 'late' });
  assert.deepEqual(cancelledCalls, [], 'late reply after cancel is dropped silently');

  // Reply first: the later cancel is a no-op and posts nothing.
  const answered = client.openRequest(2);
  const answeredCalls = [];
  answered.onmessage = ({ data }) => answeredCalls.push(data.result);
  answered.onerror = () => answeredCalls.push('error');
  answered.postMessage({ type: 'file', id: 2, payload: {} });
  port.deliver({ id: 2, type: 'file_result', result: 'ok' });
  answered.close();
  assert.deepEqual(answeredCalls, ['ok']);
  assert.equal(port.posted.filter(message => message.type === 'cancel').length, 1);

  // A cancel whose post is refused still retires the request.
  const refused = client.openRequest(3);
  const refusedCalls = [];
  refused.onmessage = () => refusedCalls.push('message');
  refused.postMessage({ type: 'file', id: 3, payload: {} });
  port.throwNextPost = true;
  assert.doesNotThrow(() => refused.close(), 'cancel post failure must not escape retirement');
  assert.equal(refused.onmessage, null);
  port.deliver({ id: 3, type: 'file_result', result: 'late' });
  assert.deepEqual(refusedCalls, []);
  assert.ok(client.openRequest(4), 'the client stays usable after a refused cancel post');
});

test('a posted id cannot be reused on the same port; a never-posted id still can', async () => {
  const port = new FakePort();
  const client = createSaveClient(port);

  const posted = client.openRequest(1);
  posted.postMessage({ type: 'file', id: 1, payload: {} });
  posted.close();
  assert.throws(() => client.openRequest(1), /already posted on this port/,
    'reusing a posted id fails fast instead of hanging at the worker watermark');

  const refused = client.openRequest(2);
  port.throwNextPost = true;
  assert.throws(() => refused.postMessage({ type: 'file', id: 2, payload: {} }), /port post refused/);
  refused.close();
  assert.equal(port.posted.filter(message => message.type === 'cancel' && message.id === 2).length, 0,
    'a request that never left posts no cancel');
  const reused = client.openRequest(2);
  assert.ok(reused, 'the never-posted id is reusable, as before');
  assert.throws(() => client.openRequest(2), /Duplicate save request/,
    'a still-pending id keeps the duplicate guard');

  const seen = [];
  reused.onmessage = ({ data }) => seen.push(data.result);
  reused.postMessage({ type: 'file', id: 2, payload: {} });
  port.deliver({ id: 2, type: 'file_result', result: 'ok' });
  assert.deepEqual(seen, ['ok']);
  assert.throws(() => client.openRequest(2), /already posted on this port/,
    'the watermark survives a reply-settled request too');
});

// In-process fake writer shaped on save-worker-reconnect.test.mjs: the host
// hands it the real MessageChannel peer, so tests can close that peer or
// crash the writer while the host process stays alive.
function fakeWriterRig(t) {
  const writers = [], attaches = [], requests = [], detaches = [], gates = [], receipts = [];
  const host = createPageSaveHost({
    createWriter() {
      const writer = {
        terminated: false,
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        dropNextDetach: false,
        throwOnDetach: false,
        holdBarrier: false,
        postMessage(msg) {
          if (msg.kind === 'detach') {
            detaches.push(msg.serial);
            if (writer.throwOnDetach) { writer.throwOnDetach = false; throw new Error('detach post refused'); }
            if (writer.dropNextDetach) { writer.dropNextDetach = false; return; }
            attaches.find(row => row.serial === msg.serial)?.peer.close();
            queueMicrotask(() => writer.onmessage?.({ data: { kind: 'detached', serial: msg.serial } }));
            return;
          }
          if (msg.kind === 'barrier') {
            if (!writer.holdBarrier)
              queueMicrotask(() => writer.onmessage?.({ data: { kind: 'barrier', id: msg.id } }));
            return;
          }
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
    onReceipt: receipt => receipts.push(receipt),
  });
  t.after(() => host.dispose());
  return { host, writers, attaches, requests, detaches, receipts,
    holdNext() {
      const gate = { started: Promise.withResolvers(), reply: null };
      gates.push(gate);
      return gate;
    } };
}

test('worker crash settles the sender once, retires writer listeners, and the next explicit request succeeds without replay', { timeout: 5000 }, async t => {
  const rig = fakeWriterRig(t);
  const profile = rig.host.profile();
  const gate = rig.holdNext();
  const first = track(profile.read('racing'));
  await gate.started.promise;

  const crashedWriter = rig.writers[0];
  const lateHandler = crashedWriter.onmessage;
  crashedWriter.onerror(new Error('writer crashed'));
  await first.promise;
  assert.equal(first.settlements, 1);
  assert.match(first.error.message, /save_worker_failed/);
  assert.equal(crashedWriter.terminated, true);
  // Writer handlers are NOT nulled (base contract): receive()/fail() drop
  // late events by source identity, and real adapters such as
  // saveWriterHarness invoke worker.onmessage/onerror unguarded
  // (worker.on('message', data => worker.onmessage({ data }))), where a
  // null handler throws instead of retiring. The captured late handler
  // below proves the guard, not the null.
  assert.equal(crashedWriter.onmessage, lateHandler, 'late events retire by source identity, handler stays installed');
  assert.deepEqual(rig.receipts.map(row => [row.serial, row.id, row.ok, row.reason]),
    [[1, 1, false, 'save_worker_failed']]);

  // Barrier and receipt replies arriving after the crash resurrect nothing.
  lateHandler({ data: { kind: 'barrier', id: 1 } });
  lateHandler({ data: { kind: 'receipt', serial: 1, id: 1, ok: true } });
  await flush();
  assert.equal(first.settlements, 1);
  assert.equal(rig.receipts.length, 1);

  const second = track(profile.read('racing'));
  await second.promise;
  assert.equal(second.settlements, 1);
  assert.deepEqual(second.value, { serial: 2, id: 2, op: 'read' },
    'a later explicit request succeeds on the replacement writer');
  assert.equal(rig.writers.length, 2);
  assert.deepEqual(rig.requests.map(row => [row.serial, row.id]), [[1, 1], [2, 2]],
    'the crashed mutation-era request is not replayed; sender ids stay monotonic');
  try { gate.reply(); } catch { /* the terminated writer refuses the late reply */ }
});

test('isolated port close rejects once; a stale reply and receipt cannot settle the replacement request', { timeout: 5000 }, async t => {
  const rig = fakeWriterRig(t);
  const profile = rig.host.profile();
  const gate = rig.holdNext();
  const first = track(profile.read('racing'));
  await gate.started.promise;

  rig.attaches[0].peer.close();
  await first.promise;
  assert.equal(first.settlements, 1);
  assert.match(first.error.message, /save_worker_failed/);
  await flush();
  assert.equal(rig.writers[0].terminated, false, 'an isolated port close never replaces the writer');
  assert.deepEqual(rig.detaches, [1]);

  const gate2 = rig.holdNext();
  const second = track(profile.read('racing'));
  await gate2.started.promise;
  assert.equal(rig.attaches.length, 2);
  assert.equal(rig.attaches[1].serial, 2);

  // Stale terminal reply for the retired request, delivered on the new port.
  rig.attaches[1].peer.postMessage({ id: 1, type: 'file_result', result: 'STALE' });
  await flush();
  assert.equal(second.settlements, 0, 'stale id-1 reply cannot settle the id-2 waiter');

  // Stale host receipt settles only the retired serial's row.
  rig.writers[0].onmessage({ data: { kind: 'receipt', serial: 1, id: 1, ok: true } });
  await flush();
  assert.equal(second.settlements, 0);
  assert.deepEqual(rig.receipts.map(row => [row.serial, row.id, row.ok]), [[1, 1, true]]);

  gate2.reply();
  await second.promise;
  assert.equal(second.settlements, 1);
  assert.deepEqual(second.value, { serial: 2, id: 2, op: 'read' });

  // The held first reply finally lands: duplicate receipt is a no-op.
  try { gate.reply(); } catch { /* the closed peer refuses the reply */ }
  await flush();
  assert.equal(first.settlements, 1);
  assert.equal(second.settlements, 1);
  assert.deepEqual(rig.receipts.map(row => [row.serial, row.id, row.ok]), [[1, 1, true], [2, 2, true]]);
});

test('a crash inside the detach window still settles the sender waiter instead of hanging it', { timeout: 5000 }, async t => {
  const rig = fakeWriterRig(t);
  const profile = rig.host.profile();
  const gate = rig.holdNext();
  const first = track(profile.read('racing'));
  await gate.started.promise;

  // Dispose closes the link and posts the detach to a writer that dies
  // before processing it: no peer close, no detached confirmation. The
  // host port is locally closed by link close, so no reply or peer-close
  // event can ever reach the sender side (the real worker likewise drops
  // replies once detached, saveWorkerEntry serveSavePort). Link close
  // therefore retires the sender locally — same save_worker_failed reason
  // a peer port close carries in the reconnect tests — without waiting
  // for the worker. The host-side receipt stays open until the crash
  // settles it through fail() below.
  rig.writers[0].dropNextDetach = true;
  rig.writers[0].holdBarrier = true;
  const quitting = track(rig.host.dispose());
  await bounded(first.promise, 'sender waiter after link close');
  assert.equal(first.settlements, 1, 'link close settles the sender without worker cooperation');
  assert.match(first.error.message, /save_worker_failed/);

  rig.writers[0].onerror(new Error('crash during detach'));
  await bounded(quitting.promise, 'dispose barrier after crash in detach window');
  assert.deepEqual(quitting.value, [{ ok: false, reason: 'save_worker_failed' }],
    'the barrier waiter settles from the same failure');
  assert.deepEqual(rig.detaches, [1]);
  assert.deepEqual(rig.receipts.map(row => [row.serial, row.id, row.ok, row.reason]),
    [[1, 1, false, 'save_worker_failed']]);
});

test('a refused detach post routes through fail() and settles the sender waiter', { timeout: 5000 }, async t => {
  const rig = fakeWriterRig(t);
  const profile = rig.host.profile();
  const gate = rig.holdNext();
  const first = track(profile.read('racing'));
  await gate.started.promise;

  rig.writers[0].throwOnDetach = true;
  const quitting = track(rig.host.dispose());
  await bounded(first.promise, 'sender waiter after refused detach');
  assert.equal(first.settlements, 1);
  assert.match(first.error.message, /save_worker_failed/);
  await bounded(quitting.promise, 'dispose after refused detach');
  assert.deepEqual(quitting.value, []);
  assert.equal(rig.writers[0].terminated, true);
  // No onmessage-null assert: handlers stay installed behind the source
  // identity guard (see the crash block), as at base.
});

test('a reused numeric id on a fresh port is discriminated by serial; stale arrivals settle only their own waiter', { timeout: 5000 }, async t => {
  const rig = fakeWriterRig(t);
  function writeRequest(link) {
    const client = createSaveClient(link.port);
    const request = client.openRequest(1);
    const result = track(new Promise((resolve, reject) => {
      request.onmessage = ({ data }) => resolve(data);
      request.onerror = reject;
      request.postMessage({ type: 'file', id: 1, payload: { op: 'write', slot: 'quick' } });
    }));
    return { client, result, portHandler: link.port.onmessage };
  }

  const clientA = { close: () => {} };
  const linkA = rig.host.connect({ kind: 'campaign', campaignId: 'one' },
    reason => clientA.close(reason));
  const gate = rig.holdNext();
  const old = writeRequest(linkA);
  clientA.close = reason => old.client.close(reason);
  await gate.started.promise;

  old.client.close();
  await old.result.promise;
  assert.equal(old.result.settlements, 1);
  assert.match(old.result.error.message, /save_client_closed/);
  linkA.close();

  const linkB = rig.host.connect({ kind: 'campaign', campaignId: 'two' });
  const gate2 = rig.holdNext();
  const current = writeRequest(linkB);
  await gate2.started.promise;

  // The retired request's queued reply, delivered through its old port.
  old.portHandler({ data: { id: 1, type: 'file_result', result: 'STALE' } });
  await flush();
  assert.equal(old.result.settlements, 1);
  assert.equal(current.result.settlements, 0, 'the stale reply cannot settle the reused-id waiter');

  // Its host receipt settles only serial A's row.
  rig.writers[0].onmessage({ data: { kind: 'receipt', serial: linkA.serial, id: 1, ok: true } });
  await flush();
  assert.equal(current.result.settlements, 0);
  assert.deepEqual(rig.receipts.map(row => [row.serial, row.id, row.ok]), [[linkA.serial, 1, true]]);

  try { gate.reply(); } catch { /* the closed peer refuses the stranded reply */ }
  gate2.reply();
  await current.result.promise;
  assert.equal(current.result.settlements, 1);
  assert.deepEqual(current.result.value.result, { serial: linkB.serial, id: 1, op: 'write' },
    'the replacement request settles with its own payload only');
  assert.deepEqual(rig.receipts.map(row => [row.serial, row.id, row.ok]),
    [[linkA.serial, 1, true], [linkB.serial, 1, true]]);
  linkB.close();
  await flush();
});

test('campaign client removes its port listeners on replace, failure and close', async () => {
  const campaign = createCampaignSaveClient();
  const portA = new FakePort();
  campaign.attachSaveWriter(portA);
  assert.equal(portA.listenerCount('close'), 2, 'campaign and client listeners on the live port');

  const first = campaign.openRequest(1);
  const firstErrors = [];
  first.onerror = error => firstErrors.push(error.message);
  first.onmessage = () => firstErrors.push('message');
  first.postMessage({ type: 'file', id: 1, payload: {} });

  const portB = new FakePort();
  campaign.attachSaveWriter(portB);
  assert.deepEqual(firstErrors, ['save_worker_failed'], 'the replaced waiter settles once, honestly');
  assert.equal(first.onerror, null);
  assert.equal(portA.listenerCount('close'), 0, 'both listeners retired from the replaced port');
  assert.equal(portB.listenerCount('close'), 2);

  portA.fire('close');
  const second = campaign.openRequest(2);
  assert.ok(second, 'a delayed close of the superseded port cannot disturb the replacement');
  const secondSeen = [];
  second.onmessage = ({ data }) => secondSeen.push(data.result);
  second.postMessage({ type: 'file', id: 2, payload: {} });
  portB.deliver({ id: 2, type: 'file_result', result: 'ok' });
  assert.deepEqual(secondSeen, ['ok']);

  const portC = new FakePort();
  campaign.attachSaveWriter(portC);
  const third = campaign.openRequest(3);
  const thirdErrors = [];
  third.onerror = error => thirdErrors.push(error.message);
  third.postMessage({ type: 'file', id: 3, payload: {} });
  campaign.failSaveWriter();
  assert.deepEqual(thirdErrors, ['save_worker_failed']);
  assert.equal(portC.listenerCount('close'), 0, 'failure retires the failed port listeners');
  assert.ok(campaign.reconnecting instanceof Promise, 'recovery is marked before attach');

  const portD = new FakePort();
  campaign.attachSaveWriter(portD);
  assert.equal(campaign.reconnecting, null, 'attach finishes the marked recovery');
  const fourth = campaign.openRequest(4);
  assert.ok(fourth, 'an explicit request works on the recovered port');
  campaign.close();
  assert.equal(portD.listenerCount('close'), 0, 'close retires the last port listeners');
  assert.equal(campaign.openRequest(5), undefined);
});
