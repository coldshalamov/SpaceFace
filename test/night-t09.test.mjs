// T09 (NIGHT-2): every pending handshake/timer/port/command closes exactly
// once on shutdown, worker error and postMessage throw — no ghost replies,
// no duplicate lifetime callbacks, one terminal reason per close.
// Channel cases drive the live createBrowserChannel behind a fake Worker
// (the rig shape of sim-worker-channel.test.mjs); worker cases drive the
// wholeSimBrowserWorker module in a vm context with a fake host and fake
// timers (the rig shape of worker-delayed-consumer.test.mjs). No real
// worker thread boots.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

import { createBrowserChannel } from '../src/runtime/simWorkerChannel.js';

// ---------------------------------------------------------------- channel --
function fakeWorkerRig(t) {
  const workers = [];
  class FakeWorker {
    constructor(url, options) {
      this.url = url; this.options = options;
      this.listenerReady = false; this.delivered = [];
      this.terminated = false; this.terminations = 0; this.throwOnPost = false;
      workers.push(this);
    }
    postMessage(message) {
      if (this.throwOnPost) throw new Error('postBoom');
      if (this.listenerReady) this.delivered.push(message);
    }
    emit(data) {
      if (data?.kind === 'boot') this.listenerReady = true;
      this.onmessage?.({ data });
    }
    fail(message) { this.onerror?.({ message }); }
    terminate() { this.terminations++; this.terminated = true; }
  }
  const channel = createBrowserChannel({ WorkerImpl: FakeWorker });
  t?.after?.(() => { try { channel.terminate(); } catch { /* already retired */ } });
  return { workers, channel, worker: workers[0] };
}

const flushMicro = async () => { await Promise.resolve(); await Promise.resolve(); };

function pendingEntry(channel, id) {
  const call = Promise.withResolvers();
  channel.pending.set(id, { ...call });
  const rec = { settled: 0, reasons: [] };
  call.promise.then(
    () => { rec.settled++; rec.reasons.push('resolved'); },
    (error) => { rec.settled++; rec.reasons.push(error?.message ?? String(error)); },
  );
  return rec;
}

function fakePort({ closeThrows = false } = {}) {
  return {
    onmessage: () => {}, closed: false, posts: [],
    postMessage(message) { this.posts.push(message); },
    close() { this.closed = true; if (closeThrows) throw new Error('port close boom'); },
  };
}

test('T09 channel parity: boot flush order, ready buffering and clean bye termination', async () => {
  const { channel, worker } = fakeWorkerRig(null);
  channel.post({ kind: 'prepare' });
  channel.post({ kind: 'init', seq: 'i1' });
  assert.deepEqual(worker.delivered, [], 'nothing crosses before the boot handshake');
  channel.simInitSeq = 'i1';
  worker.emit({ kind: 'boot', workerDataPresent: false });
  assert.deepEqual(worker.delivered.map(m => m.kind), ['prepare', 'init']);
  worker.emit({ kind: 'ready', seq: 'i1', ok: true });
  const seen = [];
  channel.onMessage(msg => seen.push(msg.kind));
  await flushMicro();
  assert.deepEqual(seen, ['ready'], 'the buffered ready replays once to the first subscriber');
  channel.shutdown(7);
  assert.equal(worker.delivered.at(-1).kind, 'shutdown');
  worker.emit({ kind: 'bye', seq: 7 });
  assert.equal(worker.terminations, 1, 'the matching bye terminates the booted worker');
});

test('T09 channel parity: retire-before-boot settles the handshake waiter once and clears timers', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let fired = 0;
  const { channel, worker } = fakeWorkerRig(t);
  const waiter = pendingEntry(channel, 'init-1');
  channel.schedule(() => { fired++; }, 100);
  channel.post({ kind: 'prepare' });
  assert.equal(channel.booted, false);
  const oldHandler = worker.onmessage;
  channel.shutdown('retire-before-boot');
  await flushMicro();
  assert.equal(waiter.settled, 1, 'the pending handshake settles exactly once');
  assert.match(waiter.reasons[0], /closed/, 'clean retire uses the existing closed reason');
  assert.equal(worker.terminations, 1, 'a never-booted worker terminates at once');
  t.mock.timers.tick(500);
  assert.equal(fired, 0, 'the armed timer was cleared by the retire');
  oldHandler({ data: { kind: 'boot', workerDataPresent: false } });
  assert.equal(channel.booted, false, 'a late boot cannot complete the retired handshake');
  assert.deepEqual(worker.delivered, [], 'no queued startup work reaches the retired worker');
});

test('T09 channel parity: old timers never fire after replacement', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = fakeWorkerRig(t);
  let oldFired = 0;
  first.channel.schedule(() => { oldFired++; }, 100);
  first.channel.release('gen1-gone');
  first.channel.schedule(() => { oldFired++; }, 100); // armed after release: suppressed
  const second = fakeWorkerRig(t);
  let newFired = 0;
  second.channel.schedule(() => { newFired++; }, 100);
  t.mock.timers.tick(200);
  assert.equal(oldFired, 0, 'gen1 timers are cleared / closed-guarded after retire');
  assert.equal(newFired, 1, 'the replacement timer fires normally');
});

test('T09 channel defect: a throwing detachBridge must not strand pendings, timers, ports or cleanup', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { channel, worker } = fakeWorkerRig(t);
  worker.emit({ kind: 'boot', workerDataPresent: false });
  const port1 = fakePort(), port2 = fakePort();
  channel.simInitParts = { poseChannel: { port1, port2 } };
  let cleaned = 0, fired = 0;
  channel.cleanup.push(() => { cleaned++; });
  channel.schedule(() => { fired++; }, 100);
  const waiter = pendingEntry(channel, 'rpc-1');
  channel.detachBridge = () => { throw new Error('detach boom'); };
  assert.doesNotThrow(() => channel.release('gone'), 'release completes despite the detach throw');
  await flushMicro();
  assert.equal(waiter.settled, 1, 'the pending command settles once');
  assert.deepEqual(waiter.reasons, ['gone'], 'every pending gets the one terminal reason');
  assert.equal(cleaned, 1, 'cleanup entries still run');
  assert.equal(port1.closed, true);
  assert.equal(port2.closed, true);
  assert.equal(port1.onmessage, null, 'port handlers detach before close');
  t.mock.timers.tick(500);
  assert.equal(fired, 0, 'the armed timer was cleared');
});

test('T09 channel defect: a throwing reject must not strand the remaining pendings', async () => {
  const { channel, worker } = fakeWorkerRig(null);
  worker.emit({ kind: 'boot', workerDataPresent: false });
  let cleaned = 0;
  channel.cleanup.push(() => { cleaned++; });
  const thrower = Promise.withResolvers();
  channel.pending.set('first', { ...thrower, reject: () => { throw new Error('reject boom'); } });
  const second = pendingEntry(channel, 'second');
  assert.doesNotThrow(() => channel.release('stop'), 'release completes despite the throwing reject');
  await flushMicro();
  assert.equal(second.settled, 1, 'the second pending still settles');
  assert.deepEqual(second.reasons, ['stop']);
  assert.equal(cleaned, 1, 'ports/cleanup still close after the throw');
  assert.equal(channel.pending.size, 0);
});

test('T09 channel defect: a throwing error handler must not abort terminate()', async () => {
  const { channel, worker } = fakeWorkerRig(null);
  worker.emit({ kind: 'boot', workerDataPresent: false });
  let calls = 0;
  channel.onError(() => { calls++; throw new Error('handler boom'); });
  const waiter = pendingEntry(channel, 'init-9');
  assert.doesNotThrow(() => channel.terminate(), 'terminate completes despite the handler throw');
  await flushMicro();
  assert.equal(calls, 1, 'the error handler fired once');
  assert.equal(waiter.settled, 1, 'the pending handshake settles once');
  assert.match(waiter.reasons[0], /sim lane closed/, 'direct terminate keeps the existing default reason');
  assert.equal(worker.terminations, 1, 'the raw worker still terminates');
  assert.equal(worker.onmessage, null, 'raw handlers detach');
});

test('T09 channel defect: a throwing first error subscriber must not block the second', () => {
  const { channel, worker } = fakeWorkerRig(null);
  const first = [], second = [];
  channel.onError(error => { first.push(error?.message ?? String(error)); throw new Error('subscriber boom'); });
  channel.onError(error => { second.push(error?.message ?? String(error)); });
  assert.doesNotThrow(() => worker.fail('boom'), 'fail() notifies every subscriber');
  assert.deepEqual(first, ['boom']);
  assert.deepEqual(second, ['boom'], 'the second subscriber is still notified exactly once');
});

test('T09 channel defect: duplicate shutdown posts once and the first bye terminates', async () => {
  const { channel, worker } = fakeWorkerRig(null);
  worker.emit({ kind: 'boot', workerDataPresent: false });
  channel.shutdown(11);
  channel.shutdown(12);
  const shutdowns = worker.delivered.filter(m => m.kind === 'shutdown');
  assert.equal(shutdowns.length, 1, 'a second shutdown must not post again');
  worker.emit({ kind: 'bye', seq: 11 });
  assert.equal(worker.terminations, 1, 'the first bye still retires the worker');
  await flushMicro();
});

test('T09 channel parity: postMessage throw reaches the caller; terminate settles every pending with one reason', async () => {
  const { channel, worker } = fakeWorkerRig(null);
  worker.emit({ kind: 'boot', workerDataPresent: false });
  const a = pendingEntry(channel, 'a'), b = pendingEntry(channel, 'b'), c = pendingEntry(channel, 'c');
  worker.throwOnPost = true;
  assert.throws(() => channel.post({ kind: 'tick', seq: 'x' }), /postBoom/,
    'post throws stay synchronous for the producer (existing contract)');
  worker.throwOnPost = false;
  channel.terminate();
  await flushMicro();
  for (const rec of [a, b, c]) {
    assert.equal(rec.settled, 1, 'each pending settles exactly once');
    assert.match(rec.reasons[0], /sim lane closed/, 'all pendings share the one terminal reason');
  }
});

// ----------------------------------------------------------------- worker --
const workerSource = readFileSync(new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url), 'utf8');
const adapterSource = workerSource
  .replace(/import\s+[\s\S]*?from\s+['"][^'"]+['"];\s*/g, '')
  .replace(/export\s*\{[^}]+\}\s*from\s*['"][^'"]+['"];/g, '')
  .replace(/export\s*\{[^}]+\};/g, '')
  .replace(/export\s+(?=function|const)/g, '')
  + '\nglobalThis.fixture = { settled: () => chain,'
  + ' get simulation() { return simulation; }, get clock() { return localClock; },'
  + ' armWireRetry: () => scheduleWireRetry(), armOutcomeRetry: () => retryRequiredOutcomeCredit(),'
  + ' pushPending: env => localClock.pendingCommands.push(env),'
  + ' pendingCount: () => localClock.pendingCommands.length,'
  + ' setWakeChannel: ch => { localClockWakeChannel = ch; }, wakeChannel: () => localClockWakeChannel };';

const workerImports = {};
for (const match of workerSource.matchAll(/import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"];/g)) {
  const namespace = await import(new URL(match[2], new URL('../src/core/wholeSimBrowserWorker.js', import.meta.url)).href);
  const named = match[1].match(/\{([\s\S]*)\}/);
  if (named) {
    for (const part of named[1].split(',')) {
      const [from, to] = part.trim().split(/\s+as\s+/);
      if (from) workerImports[to || from] = namespace[from];
    }
  }
  const lead = match[1].replace(/\{[\s\S]*\}/, '').replace(',', '').trim();
  if (lead && !lead.startsWith('*')) workerImports[lead] = namespace.default;
}

function makeWorker({ gatedTick = false, shutdownThrows = false } = {}) {
  let now = 1000;
  let nextTimer = 0;
  const timers = new Map();
  const posts = [];
  let postThrows = false;
  let selfClosed = 0;
  let shutdownCalls = 0;
  let releaseGate;
  const gate = new Promise(resolve => { releaseGate = resolve; });
  const context = vm.createContext({
    ...workerImports,
    performance: { now: () => now, timeOrigin: 0 },
    setTimeout(fn, delay) { const key = ++nextTimer; timers.set(key, { fn, at: now + delay }); return key; },
    clearTimeout(key) { timers.delete(key); },
    nowNs: () => BigInt(Math.floor(now * 1e6)),
    clockNowMs: () => now,
    installModelTruthCensusBytes: async () => 'digest',
    initializePhysicsModules: async () => {},
    createSimHost: () => ({
      host: { state: { tick: 0 }, journal: { getActiveGeneration: () => 1 } },
      init: async () => ({ booted: true }),
      tick: async (msg) => { if (gatedTick) await gate; return { seq: msg.seq, pack: null, stepsExecuted: 0 }; },
      finalize: async () => ({}),
      shutdown() { shutdownCalls++; if (shutdownThrows) throw new Error('sim shutdown boom'); },
      hasPendingDurable: () => false,
      applyPresentationTimeEffects() {}, effectiveTimeScale: () => 0,
      flightStepDiagnostics: () => null, releaseFlightControls() {},
      peekFlightActionReceipts: () => null, acknowledgeFlightActions() {},
      continueAdmissionHeld: () => false, resolveContinueAdmission: () => ({ status: 'rejected' }),
      openSimulationTurn: async directive => ({ directive }),
      advanceSimulationTurn: async () => {},
      projectSimulationTurn: () => ({ stepsExecuted: 0 }),
    }),
    MessageChannel: undefined,
    self: {
      postMessage(message) { if (postThrows) throw new Error('worker post boom'); posts.push(message); },
      close() { selfClosed++; },
    },
  });
  vm.runInContext(adapterSource, context);
  const send = message => context.self.onmessage({ data: message });
  const settle = async () => {
    for (;;) {
      const pending = context.fixture.settled();
      try { await pending; } catch { /* a poisoned chain still settles this probe */ }
      if (pending === context.fixture.settled()) break;
    }
  };
  const init = async (extra = {}) => {
    send({ kind: 'init', seq: 'init-1', seed: 4242, ...extra });
    await settle();
    return posts.find(m => m.kind === 'ready');
  };
  return {
    context, posts, timers, send, settle, init,
    releaseGate: () => releaseGate(),
    setPostThrows: value => { postThrows = value; },
    stats: () => ({ selfClosed, shutdownCalls }),
    postsOfKind: kind => posts.filter(m => m.kind === kind),
  };
}

test('T09 worker parity: prepare, init ready and explicit tickDone keep their wire shapes', async () => {
  const w = makeWorker();
  assert.equal(w.posts[0].kind, 'boot', 'module evaluation posts the boot handshake');
  w.send({ kind: 'prepare', seq: 'p1' });
  await w.settle();
  assert.deepEqual(w.postsOfKind('prepared').map(m => m.seq), ['p1']);
  const ready = await w.init();
  assert.equal(ready?.kind, 'ready');
  assert.equal(ready.seq, 'init-1');
  w.send({ kind: 'tick', seq: 't1' });
  await w.settle();
  assert.deepEqual(w.postsOfKind('tickDone').map(m => m.seq), ['t1']);
  w.send({ kind: 'shutdown', seq: 'bye-1' });
  await w.settle();
  assert.deepEqual(w.postsOfKind('bye').map(m => m.seq), ['bye-1']);
  assert.equal(w.postsOfKind('error').length, 0);
});

test('T09 worker parity: a mid-step retire completes the in-flight tick before bye, with no post after bye', async () => {
  const w = makeWorker({ gatedTick: true });
  await w.init();
  w.send({ kind: 'tick', seq: 'mid-1' });
  w.send({ kind: 'shutdown', seq: 'bye-mid' });
  w.releaseGate();
  await w.settle();
  const kinds = w.posts.map(m => m.kind);
  const tickAt = kinds.indexOf('tickDone'), byeAt = kinds.indexOf('bye');
  assert.ok(tickAt >= 0 && byeAt > tickAt,
    'the directive chain serializes: the in-flight tick replies before the retire is processed');
  assert.equal(w.posts.at(-1).kind, 'bye', 'nothing posts after the bye');
});

test('T09 worker defect: bypass messages after shutdown post no ghost replies', async () => {
  const w = makeWorker();
  await w.init();
  w.send({ kind: 'shutdown', seq: 'bye-2' });
  await w.settle();
  assert.equal(w.postsOfKind('bye').length, 1);
  const atBye = w.posts.length;
  w.send({ kind: 'lanePing', id: 9 });
  w.send({ kind: 'laneHeartbeat', motionSampleId: 5 });
  w.send({ kind: 'laneFlightTiming', seq: 'ft-1', fromEpochMs: 1, toEpochMs: 2 });
  assert.equal(w.posts.length, atBye,
    'lanePing/laneHeartbeat/laneFlightTiming after retire must not post pong, sample or timing replies');
});

test('T09 worker defect: onmessageerror retires timers, pose port, pending commands and the simulation', async () => {
  const w = makeWorker();
  const posePort = fakePort();
  await w.init({ posePort });
  w.context.fixture.armWireRetry();
  w.context.fixture.armOutcomeRetry();
  w.context.fixture.pushPending({ t: 'dom', seq: 1, p: { d: { type: 'keydown', code: 'KeyW' } } });
  assert.equal(w.timers.size, 2, 'wire-retry and outcome-credit timers are armed');
  assert.equal(w.context.fixture.pendingCount(), 1);
  w.context.self.onmessageerror();
  assert.equal(w.stats().selfClosed, 1, 'the worker still closes itself');
  assert.equal(posePort.closed, true, 'the pose port closes on the error retire');
  assert.equal(posePort.onmessage, null);
  assert.equal(w.stats().shutdownCalls, 1, 'the simulation shuts down on the error retire');
  assert.equal(w.timers.size, 0, 'no timer survives the error retire to fire after replacement');
  assert.equal(w.context.fixture.pendingCount(), 0, 'pending commands are drained, not stranded');
  assert.equal(w.postsOfKind('error').length, 1, 'the deserialization error is still reported once');
});

test('T09 worker defect: a throwing simulation shutdown still posts bye', async () => {
  const w = makeWorker({ shutdownThrows: true });
  await w.init();
  w.send({ kind: 'shutdown', seq: 'bye-3' });
  await w.settle();
  assert.equal(w.stats().shutdownCalls, 1);
  assert.deepEqual(w.postsOfKind('bye').map(m => m.seq), ['bye-3'],
    'the bye completes the retire even when simulation shutdown throws');
});

test('T09 worker defect: a throwing pose-port close still completes shutdown', async () => {
  const w = makeWorker();
  const posePort = fakePort({ closeThrows: true });
  await w.init({ posePort });
  w.send({ kind: 'shutdown', seq: 'bye-4' });
  await w.settle();
  assert.equal(w.stats().shutdownCalls, 1, 'simulation shutdown still runs');
  assert.deepEqual(w.postsOfKind('bye').map(m => m.seq), ['bye-4'], 'the bye still posts');
});

test('T09 worker defect: a postMessage throw during dispatch must not poison the directive chain', async (t) => {
  const unhandled = [];
  const onUnhandled = error => { unhandled.push(error); };
  process.on('unhandledRejection', onUnhandled);
  t.after(() => { process.off('unhandledRejection', onUnhandled); });
  const w = makeWorker();
  w.setPostThrows(true);
  w.send({ kind: 'prepare', seq: 'p-boom' });
  await w.settle();
  w.setPostThrows(false);
  w.send({ kind: 'prepare', seq: 'p-after' });
  await w.settle();
  assert.deepEqual(w.postsOfKind('prepared').map(m => m.seq), ['p-after'],
    'later directives still run after an earlier dispatch threw');
  assert.equal(unhandled.length, 0, 'no unhandled rejection is left by the failed dispatch');
});

// T09 r2 pin: a throwing wake-port close must not abort the retire funnel.
// Variant killed: closeLocalClockWakeChannel closed port1/port2 unguarded
// (mirroring nothing — closePosePort was already guarded), so a port1 throw
// skipped the port2 close, pendingCommands.drain(), simulation.shutdown()
// and the channel nulling, and escaped onmessageerror before its
// try/finally self.close(): the worker neither closed nor reported. Each
// wake close is now guarded individually and the channel nulls in a finally.
test('T09 worker defect: a throwing wake port1 close still completes the onmessageerror retire', async () => {
  const w = makeWorker();
  await w.init();
  const port1 = fakePort({ closeThrows: true });
  const port2 = fakePort();
  w.context.fixture.setWakeChannel({ port1, port2 });
  w.context.fixture.pushPending({ t: 'dom', seq: 1, p: { d: { type: 'keydown', code: 'KeyW' } } });
  assert.equal(w.context.fixture.pendingCount(), 1);
  assert.doesNotThrow(() => w.context.self.onmessageerror(),
    'the retire completes despite the wake port1 close throw');
  assert.equal(port1.closed, true, 'the throwing port1 close was attempted');
  assert.equal(port2.closed, true, 'port2 still closes after the port1 throw');
  assert.equal(w.context.fixture.wakeChannel(), null, 'the wake channel is nulled');
  assert.equal(w.context.fixture.pendingCount(), 0, 'pending commands are drained, not stranded');
  assert.equal(w.stats().shutdownCalls, 1, 'the simulation still shuts down exactly once');
  assert.equal(w.context.fixture.simulation, null, 'the simulation reference is nulled');
  assert.equal(w.stats().selfClosed, 1, 'the worker still closes itself');
  assert.equal(w.postsOfKind('error').length, 1, 'the deserialization error is still reported once');
});

test('T09 worker defect: a throwing wake port2 close still completes the onmessageerror retire', async () => {
  const w = makeWorker();
  await w.init();
  const port1 = fakePort();
  const port2 = fakePort({ closeThrows: true });
  w.context.fixture.setWakeChannel({ port1, port2 });
  w.context.fixture.pushPending({ t: 'dom', seq: 1, p: { d: { type: 'keydown', code: 'KeyW' } } });
  assert.equal(w.context.fixture.pendingCount(), 1);
  assert.doesNotThrow(() => w.context.self.onmessageerror(),
    'the retire completes despite the wake port2 close throw');
  assert.equal(port1.closed, true, 'port1 closes before the throwing port2 close');
  assert.equal(port2.closed, true, 'the throwing port2 close was attempted');
  assert.equal(w.context.fixture.wakeChannel(), null, 'the wake channel is nulled');
  assert.equal(w.context.fixture.pendingCount(), 0, 'pending commands are drained, not stranded');
  assert.equal(w.stats().shutdownCalls, 1, 'the simulation still shuts down exactly once');
  assert.equal(w.context.fixture.simulation, null, 'the simulation reference is nulled');
  assert.equal(w.stats().selfClosed, 1, 'the worker still closes itself');
  assert.equal(w.postsOfKind('error').length, 1, 'the deserialization error is still reported once');
});
