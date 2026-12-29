// fh2-engine-boot-save-input-06-sim-channel-frame0: simWorkerChannel owns the
// one worker spawn. Through the live producer (a fake Worker behind the real
// browser channel, and a real lane built on that channel): prepare is the
// first message, init follows it after the worker boot handshake, spawning
// twice returns the same channel, and only ready opens the Launch gate.
import assert from 'node:assert/strict';
import { createSimTestChannel, createSimTransitionHost } from '../src/testing/simTestHost.js';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import scenario47a from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { installWorkerContinueTransition } from '../src/runtime/workerContinueTransition.js';
import { laneCommandSink } from '../src/core/simLaneCommands.js';
import { createBus } from '../src/core/eventBus.js';
import { flightKeyDownDescriptor } from '../src/core/inputCapture.js';
import { defaultSettings } from '../src/core/defaultSettings.js';
import { createLaneSystemFacade } from '../src/runtime/laneSystemFacades.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import {
  acceptWorkerIntent, buildSimInitParts, resolveWorkerIntent,
  createBrowserChannel,
  SimWorkerHost,
} from '../src/runtime/simWorkerChannel.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { createSimEventRingBuffer } from '../src/core/simEventRing.js';
import { observeSimLaneReady } from '../src/core/simLaneLaunchWait.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function fakeWorkerRig(t, saveHost) {
  const workers = [];
  class FakeWorker {
    constructor(url, options) {
      this.url = url;
      this.options = options;
      this.listenerReady = false;
      this.delivered = [];
      this.terminated = false;
      this.terminations = 0;
      workers.push(this);
    }
    postMessage(message) {
      if (this.listenerReady) this.delivered.push(message);
    }
    emit(data) {
      if (data?.kind === 'boot') this.listenerReady = true;
      this.onmessage?.({ data });
    }
    fail(message) { this.onerror?.({ message }); }
    terminate() { this.terminations++; this.terminated = true; }
  }
  const host = new SimWorkerHost(saveHost);
  t.after(() => host.dispose());
  return {
    workers, host,
    WorkerImpl: FakeWorker,
    start(extra = {}) {
      const channel = host.start({ WorkerImpl: FakeWorker, ...extra });
      if (extra.initFields) acceptWorkerIntent(channel, extra);
      return channel;
    },
  };
}

test('prepare plus init plus shutdown queue before worker boot without throwing, then flush in order', (t) => {
  const rig = fakeWorkerRig(t);
  const channel = rig.start();
  const worker = rig.workers[0];
  assert.equal(worker.options.type, 'module');
  channel.post({ kind: 'init', seq: 1 });
  channel.post({ kind: 'shutdown', seq: 2 });
  assert.deepEqual(worker.delivered, [], 'nothing reaches the worker before its boot handshake');
  assert.throws(() => channel.post({ kind: 'tick', seq: 3 }), /pre-boot message queue is full/,
    'the pre-boot seam stays bounded at prepare + init + shutdown');
  worker.emit({ kind: 'boot', workerDataPresent: false });
  assert.deepEqual(worker.delivered.map((m) => m.kind), ['prepare', 'init', 'shutdown']);
  assert.deepEqual(worker.delivered[0], { kind: 'prepare' });
  channel.terminate();
  assert.equal(rig.host.current, null, 'terminate retires the channel');
});

test('spawning twice returns the same channel and constructs one worker', (t) => {
  const rig = fakeWorkerRig(t);
  const first = rig.start();
  const second = rig.start();
  assert.equal(second, first);
  assert.equal(rig.workers.length, 1);
  first.terminate();
  const third = rig.start();
  assert.notEqual(third, first);
  assert.equal(rig.workers.length, 2, 'a terminated channel may spawn afresh');
  third.terminate();
});

test('prepare is independent of the scenario fetch and only init carries the contract', async (t) => {
  const rig = fakeWorkerRig(t);
  const { promise, resolve } = Promise.withResolvers();
  const channel = rig.start({ contractPromise: promise,
    initFields: { withPoseChannel: false } });
  const worker = rig.workers[0];
  worker.emit({ kind: 'boot', workerDataPresent: false });
  assert.deepEqual(worker.delivered, [{ kind: 'prepare' }]);
  const mark = 'sf:boot:worker-evaluated';
  performance.clearMarks(mark);
  worker.emit({ kind: 'prepared' });
  assert.equal(performance.getEntriesByName(mark).length, 1);
  assert.equal(channel.simInitReadyResult(), null, 'evaluating modules does not open Launch');
  performance.clearMarks(mark);
  resolve({ document: { scenario: 'contract-doc' }, path: 'src/data/scenarios/47a.scenario.json', sha256: 'abc123' });
  await new Promise(setImmediate);
  assert.deepEqual(worker.delivered.map(m => m.kind), ['prepare', 'init']);
  const init = worker.delivered[1];
  assert.deepEqual(init.scenarioContract, { scenario: 'contract-doc' });
  assert.equal(init.scenarioContractPath, 'src/data/scenarios/47a.scenario.json');
  assert.equal(init.scenarioContractHash, 'abc123');
  channel.terminate();
});

test('a ready reply from a different census release cannot open Launch', async t => {
  const rig = fakeWorkerRig(t);
  const census = { bytes: new SharedArrayBuffer(8), digest: 'a'.repeat(64) };
  const channel = rig.start({ initFields: {}, censusPromise: Promise.resolve(census) });
  channel.raw.emit({ kind: 'boot' });
  await new Promise(setImmediate);
  const init = channel.raw.delivered[1];
  channel.raw.emit({ kind: 'ready', seq: init.seq, modelTruthCensusDigest: 'b'.repeat(64) });
  assert.equal(channel.simInitReadyResult(), null);
  const lane = createSimLaneRuntime({ ...laneOptions(), host: rig.host });
  await assert.rejects(lane.readyPromise, /census digest/);
});

test('a worker error before any handler is buffered and replayed to the first registrant', async (t) => {
  const rig = fakeWorkerRig(t);
  const channel = createBrowserChannel({ WorkerImpl: rig.WorkerImpl });
  const worker = rig.workers[0];
  // The lane registers onError only when createSimLaneRuntime runs, long
  // after spawn: a script-load failure in between must not vanish.
  worker.onerror({ message: 'worker module failed to load' });
  worker.onerror({ message: 'second failure' });
  const first = [];
  channel.onError((error) => first.push(String(error?.message ?? error)));
  assert.deepEqual(first, [], 'the replay is deferred past the synchronous registration');
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(first, ['worker module failed to load'],
    'the first buffered error replays to the first registrant');
  const second = [];
  channel.onError((error) => second.push(String(error?.message ?? error)));
  assert.deepEqual(second, [], 'the replay happens once, to the first registrant only');
  worker.onerror({ message: 'later failure' });
  assert.deepEqual(first, ['worker module failed to load', 'later failure'],
    'errors after registration deliver directly as before');
  assert.deepEqual(second, ['later failure']);
  channel.terminate();
});

test('a buffered worker error fails a lane built on the channel fast, terminating the worker', async (t) => {
  // Through the live producer: the error lands before the lane exists, the
  // lane registers its handler mid-construction, and the deferred replay
  // must fail the lane (ready rejects, worker terminated) — never hang.
  const rig = fakeWorkerRig(t);
  const channel = rig.start();
  const worker = rig.workers[0];
  worker.fail('worker module failed to load');
  let lane = null;
  t.after(() => lane?.close());
  lane = createSimLaneRuntime({
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false },
    channel,
  });
  assert.ok(lane, 'construction completes; the deferred replay then fails it');
  await assert.rejects(lane.readyPromise, /sim worker error/,
    'ready rejects fast instead of hanging to the startup ceiling');
  const deadline = Date.now() + 5000;
  while (!worker.terminated && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(worker.terminated, true, 'the failed lane terminates the dead worker');
});

test('a lane built on the frame-zero channel sends init after prepare and spawns no second worker', async (t) => {
  const rig = fakeWorkerRig(t);
  const channel = rig.start();
  let lane = null;
  t.after(() => lane?.close());
  lane = createSimLaneRuntime({
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus: createBus(),
    flags: { lane: 'worker', warnings: [], sab: false },
    channel,
  });
  assert.ok(lane, 'the adopted channel builds the lane');
  assert.equal(rig.workers.length, 1, 'the lane adopts the spawned worker, never a second');
  const worker = rig.workers[0];
  assert.deepEqual(worker.delivered, [], 'init waits for the worker boot handshake behind prepare');
  worker.emit({ kind: 'boot', workerDataPresent: false });
  assert.deepEqual(worker.delivered.map((m) => m.kind), ['prepare', 'init']);
  const init = worker.delivered[1];
  worker.emit({ kind: 'ready', seq: init.seq, stateTick: 0, spawnInfos: [], domainUpdates: [],
    leanTransport: createLeanWorkerHarness({ init, host: null }).ready });
  await lane.readyPromise;
  lane.close();
});

test('launch gate opens on the ready reply alone; the lane owns the startup ceiling', async () => {
  // The live wiring in main.js gates Launch on the ready promise alone:
  // no spawn-time timer sits between the reply and the press, and
  // the lane itself owns the starting ceiling (main schedules no timer).
  const main = read('src/main.js');
  assert.doesNotMatch(main, /waitForSimWorkerRehearsalBudget|SIM_WORKER_PREPARE_BUDGET_MS/,
    'main no longer waits out a spawn-time budget at Launch');
  assert.match(main, /readyPromise: simulation\.readyPromise,/,
    'main hands the real launch gate the ready reply alone');

  // Ready path: the reply opens the gate at once; the observer owns no timer.
  const ready = [];
  observeSimLaneReady({
    readyPromise: Promise.resolve({ ok: true }),
    isClosed: () => false,
    onReady: () => ready.push('ready'),
    onFail: (why) => ready.push(`fail:${why}`),
  });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(ready, ['ready'], 'the Launch proceeds on the ready reply');

  // Failure path: the lane rejects its ready promise after the starting
  // ceiling; the observer fails once and never launches underneath it.
  const failed = [];
  let launched = false;
  observeSimLaneReady({
    readyPromise: Promise.reject(new Error('sim worker took too long to start')),
    isClosed: () => false,
    onReady: () => { launched = true; },
    onFail: (why) => { failed.push(why); },
  });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(failed, ['failed'], 'a rejected ready promise fails the gate once');
  assert.equal(launched, false, 'a failed wait never launches');

  // A ready reply that is not ok fails the gate rather than launching.
  const notOk = [];
  observeSimLaneReady({
    readyPromise: Promise.resolve({ ok: false }),
    isClosed: () => false,
    onReady: () => notOk.push('ready'),
    onFail: (why) => notOk.push(why),
  });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(notOk, ['failed'], 'a non-ok ready reply fails the gate');

  // A closed lane fails at once without waiting for the promise.
  const closed = [];
  observeSimLaneReady({
    readyPromise: new Promise(() => {}),
    isClosed: () => true,
    onReady: () => closed.push('ready'),
    onFail: (why) => closed.push(why),
  });
  assert.deepEqual(closed, ['closed'], 'a closed lane fails the wait at once');

  // A cancelled wait drops a late ready reply.
  const cancelled = [];
  let resolveLate;
  const cancel = observeSimLaneReady({
    readyPromise: new Promise((resolve) => { resolveLate = resolve; }),
    isClosed: () => false,
    onReady: () => cancelled.push('ready'),
    onFail: (why) => cancelled.push(why),
  });
  cancel();
  resolveLate({ ok: true });
  for (let i = 0; i < 6; i++) await Promise.resolve();
  assert.deepEqual(cancelled, [], 'a cancelled wait ignores the late ready reply');
});

test('the real worker advances shared progress only for game work', { timeout: 120_000 }, async (t) => {
  const { request, channel, dispose } = createSimTestChannel();
  t.after(dispose);
  const kinds = [];
  channel.onMessage(msg => kinds.push(msg.kind));
  const { progressWord } = buildSimInitParts({ sab: true, renderTableCapacity: 8, eventRingCapacity: 1024 });
  const init = { kind: 'init', progressWord, profile: 'production', clockMode: 'worker-local',
    timeScale: 0, seed: 4242, settings: defaultSettings(), scenarioContract: scenario47a,
    eventRing: createSimEventRingBuffer() };
  await request(init, 'ready');
  const before = Atomics.load(progressWord, 0);
  await assert.rejects(request(init, 'ready'), /already initialized/);
  const work = await request({ kind: 'tick', steps: 0, commands: [
    { t: 'rpc', seq: 1, p: { id: 'boot', op: 'newGameBoot', payload: { opts: { seed: 4242 } } } },
  ] }, 'tickDone');
  assert.equal(work.rpcAcks[0].result.ok, true, 'the duplicate did not dispose the first world');
  const booted = Atomics.load(progressWord, 0);
  assert.ok(booted > before, 'a completed RPC advances the shared word');
  await request({ kind: 'tick', steps: 3, commands: [{ t: 'mode', seq: 2, p: { mode: 'flight' } }] }, 'tickDone');
  assert.equal(Atomics.load(progressWord, 0), booted + 3, 'each step advances the same sequence');
  assert.equal(kinds.includes('laneProgress'), false, 'shared lanes do not post progress messages');
  await request({ kind: 'shutdown' }, 'bye');
});

test('failed init consumes the realm and termination rejects outstanding work', { timeout: 120_000 }, async t => {
  const broken = createSimTestChannel();
  t.after(broken.dispose);
  const init = { kind: 'init', profile: 'production', clockMode: 'worker-local', seed: 42 };
  // Invalid transport after the systems have initialized.
  await assert.rejects(broken.request({ ...init, eventRing: new ArrayBuffer(4) }, 'ready'), /lean transport init failed/);
  await assert.rejects(broken.request(init, 'ready'), /already initialized/);
  await broken.dispose();

  const partial = createSimTestChannel();
  t.after(partial.dispose);
  await partial.request({ kind: 'prepare' }, 'prepared');
  const pending = assert.rejects(partial.request(init, 'ready'), /terminated/);
  await partial.dispose();
  await pending;
  assert.equal(partial.channel.pending.size, 0);
});

test('a retired RPC cannot settle the same request in a fresh worker', { timeout: 120_000 }, async t => {
  const init = { kind: 'init', profile: 'production', seed: 21 };
  const rpc = { kind: 'tick', steps: 0, commands: [
    { t: 'rpc', seq: 1, p: { id: 'same', op: 'physicsPrep', payload: {} } },
  ] };
  const first = createSimTestChannel();
  t.after(first.dispose);
  await first.request(init, 'ready');
  const old = await first.request(rpc, 'tickDone');
  assert.equal(old.rpcAcks[0].ok, true);
  await first.dispose();
  const next = createSimTestChannel();
  t.after(next.dispose);
  await next.request(init, 'ready');
  const fresh = next.request(rpc, 'tickDone');
  next.channel.receive(old);
  assert.equal(next.channel.pending.size, 1);
  const reply = await fresh;
  assert.equal(reply.seq, old.seq);
  assert.equal(reply.rpcAcks[0].id, old.rpcAcks[0].id);
  assert.equal(reply.rpcAcks[0].ok, true);
  assert.equal(reply.rpcAcks[0].nativeReceipt.incarnation, next.channel.incarnation);
});

test('save bytes restore into a fresh worker that accepts flight input', { timeout: 180_000 }, async t => {
  const host = createSimTransitionHost();
  t.after(() => host.dispose());
  await host.newGame({ seed: 4242 });
  await host.step(3);
  const before = await host.digest();
  const bytes = await host.save();
  assert.ok(bytes instanceof Uint8Array);
  await host.load(bytes);
  const after = await host.digest();
  assert.notEqual(after.threadId, before.threadId);
  assert.equal(after.seed, before.seed);
  assert.equal(after.tick, 3);
  assert.equal(after.physicsReady, true);
  assert.equal(after.mode, 'flight');
  const d = flightKeyDownDescriptor({}, { code: 'KeyW', timeStamp: 1 });
  const input = await host.step(1, { kind: 'domEvent', d });
  assert.ok(input.completedTick.inputCommandSeq > 0);
  assert.ok(input.inputPublishes[0].input.moveZ > 0);
  assert.equal((await host.digest()).tick, 4);
});

function laneOptions(bus = createBus()) {
  return {
    state: { entities: new Map(), entityList: [], settings: {}, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 1, ui: { screenStack: [] } },
    registry: {}, bus, flags: { lane: 'worker', warnings: [], sab: false },
  };
}

test('page and worker forward once per request, suppress replay echoes and retire old listeners', async t => {
  const { createSimHost } = await import('../src/runtime/laneSimulationService.js');
  const rig = fakeWorkerRig(t);
  const bus = createBus();
  const { emit, queue } = bus; // a control retained since the title
  const options = { ...laneOptions(bus), host: rig.host };
  const channel = rig.start();
  const lane = createSimLaneRuntime(options);
  assert.equal(createSimLaneRuntime(options), lane);
  assert.equal(bus.emit, emit);
  assert.equal(bus.queue, queue);
  const page = [];
  bus.on('settings:changed', change => {
    page.push(change.source);
    if (change.source === 'photo') queue('sim:pause', {});
    if (change.source === 'save-load') {
      queue('settings:changed', { section: 'video', key: 'exposure', source: 'photo-exit' });
      emit('sim:pause', {});
    }
  });
  emit('settings:changed', { section: 'video', key: 'exposure', source: 'photo' });
  bus.flush();
  const worker = channel.raw;
  worker.emit({ kind: 'boot' });
  const init = worker.delivered.find(m => m.kind === 'init');
  assert.equal(init.incarnation, lane.incarnation);
  const service = createSimHost();
  t.after(() => service.shutdown());
  await service.init({ ...init, scenarioContract: structuredClone(scenario47a) });
  const sim = service.host.bus;
  const publisher = createLeanWorkerHarness({ init, host: service.host });
  worker.emit({ kind: 'ready', seq: init.seq, leanTransport: publisher.ready });
  await lane.readyPromise;
  const commands = () => worker.delivered.flatMap(m => m.commands ?? [])
    .filter(c => c.t === 'bus').map(c => c.p.emit);
  assert.deepEqual(commands(), ['settings:changed', 'sim:pause']);
  const received = [];
  sim.on('settings:changed', p => received.push(p.source));
  sim.on('sim:pause', () => {
    received.push('pause');
    sim.emit('save:restoreCommitted', { slot: 'quick', restoredMotion: {
      pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, tick: 0, simTime: 0,
    } });
  });
  sim.on('save:restoreCommitted', () => {
    sim.queue('settings:changed', { section: 'audio', key: null, persist: false, source: 'save-load' });
  });
  const command = worker.delivered.find(m => m.kind === 'clockCommand');
  const reply = await service.tick({ ...command, tick: 1 });
  assert.deepEqual(received, ['photo', 'pause']);
  sim.flush();
  assert.deepEqual(received, ['photo', 'pause', 'save-load']);
  const relevant = new Set(['settings:changed', 'sim:pause', 'save:restoreCommitted']);
  assert.deepEqual(reply.events.filter(e => relevant.has(e.t)).map(e => e.t),
    ['settings:changed', 'save:restoreCommitted'], 'nested queue captured before the settled restore');
  publisher.publish({ ...reply, commandSequence: command.commandSequence }, { deliver: m => worker.emit(m) });
  bus.flush();
  assert.deepEqual(page, ['photo', 'save-load', 'photo-exit']);
  assert.deepEqual(commands(), ['settings:changed', 'sim:pause', 'sim:pause']);
  assert.equal(lane.getDiagnostics().suppressedEchoes >= 2, true);

  bus.setEmitSliceBudget('save:loaded', 1);
  let late = 0;
  for (let i = 0; i < 8; i++) bus.on('save:loaded', () => { late++; });
  emit('save:loaded', { slot: 'quick' });
  assert.ok(bus.pendingEmitSliceCount() > 0);
  const beforeClose = late;
  lane.close();
  const next = rig.start();
  createSimLaneRuntime(options);
  bus.flushSlicedEmits();
  assert.equal(late, beforeClose);
  queue('sim:pause', {});
  bus.flush();
  next.raw.emit({ kind: 'boot' });
  const replacement = next.raw.delivered.find(m => m.kind === 'init');
  assert.notEqual(init.incarnation, replacement.incarnation);
  next.raw.emit({ kind: 'ready', seq: replacement.seq,
    leanTransport: createLeanWorkerHarness({ init: replacement, host: null }).ready });
  await lane.readyPromise;
  assert.deepEqual(next.raw.delivered.flatMap(m => m.commands ?? []).filter(c => c.t === 'bus')
    .map(c => c.p.emit), ['sim:pause']);
});

test('the lane adopts the title worker, then Retry replaces a buffered failure behind the same facade', async t => {
  const rig = fakeWorkerRig(t);
  const census = { bytes: new SharedArrayBuffer(8), digest: 'a'.repeat(64) };
  rig.start({ initFields: {}, censusPromise: Promise.resolve(census) });
  const [first] = rig.workers;
  assert.ok(first, 'the title spawned a worker before lane construction');
  first.emit({ kind: 'boot' });
  const lateMessage = first.onmessage, lateError = first.onerror;
  first.fail('failed under title');
  const bus = createBus(), presses = [], failures = [];
  const options = { ...laneOptions(bus), host: rig.host, census };
  installGameStartRecovery(bus, { retryStartingWorker() {
    rig.start();
    return !!createSimLaneRuntime(options);
  } });
  bus.on('game:new', payload => presses.push(payload));
  bus.on('game:startFailed', payload => failures.push(payload));
  const lane = createSimLaneRuntime(options);
  t.after(() => lane.close());
  const { runner, journal, incarnation, getDiagnostics } = lane;
  const { heartbeat, isClosed } = runner;
  const send = laneCommandSink();
  const emit = bus.emit;
  runner.setLifecycleGeneration(2); // blur and focus during startup
  runner.setClockActive(true);
  bus.emit('game:new', { seed: 47, starter: 'wasp' });
  assert.equal(rig.workers.length, 1);
  await assert.rejects(lane.readyPromise, /failed under title/);
  assert.equal(failures.length, 1);
  assert.equal(first.terminations, 1);
  assert.equal(first.onmessage, null);
  assert.equal(journal.isClosed(), true);
  bus.emit('game:retryStart');
  bus.emit('game:retryStart');
  assert.deepEqual(presses, [{ seed: 47, starter: 'wasp' }, { seed: 47, starter: 'wasp' }]);
  assert.equal(rig.workers.length, 2);
  assert.ok(lane.incarnation > incarnation);
  assert.equal(runner, lane.runner);
  assert.equal(journal, lane.journal);
  assert.equal(journal.isClosed(), false);
  assert.equal(send, laneCommandSink());
  assert.equal(isClosed(), false);
  runner.setLifecycleGeneration(0); // the stopped presentation loop was recreated
  const second = rig.workers[1];
  second.emit({ kind: 'boot' });
  const init = second.delivered.find(m => m.kind === 'init');
  assert.equal(init.generation, 0);
  assert.equal(init.modelTruthCensusBytes, census.bytes);
  assert.equal(init.modelTruthCensusDigest, census.digest);
  const publisher = createLeanWorkerHarness({ init, host: null });
  const ready = { kind: 'ready', seq: init.seq, modelTruthCensusDigest: init.modelTruthCensusDigest,
    stateTick: 0, spawnInfos: [], domainUpdates: [],
    leanTransport: publisher.ready };
  lateMessage({ data: ready });
  lateMessage({ data: { kind: 'error', seq: init.seq, message: 'old init' } });
  lateError({ message: 'late error' });
  lateMessage({ data: { kind: 'bye', seq: init.seq } });
  await Promise.resolve();
  assert.equal(getDiagnostics().laneReady, false);
  assert.equal(isClosed(), false);
  second.emit(ready);
  await lane.readyPromise;
  const launch = second.delivered.find(m => m.kind === 'clockCommand');
  assert.equal(launch.lifecycleGeneration, init.generation);
  assert.equal(second.delivered.find(m => m.kind === 'clockControl').active, true);
  assert.equal(launch.commands.filter(c => c.p?.emit === 'game:new').length, 1);
  publisher.publish({ stateTick: 0, commandSequence: launch.commandSequence },
    { deliver: msg => second.emit(msg) });
  heartbeat();
  assert.equal(second.delivered.at(-1).kind, 'laneHeartbeat');
  const result = send({ kind: 'rpc', id: 'same-id', op: 'physicsPrep', args: {} });
  const command = second.delivered.find(m => m.commands?.some(c => c.p?.id === 'same-id'));
  assert.ok(command);
  const oldReply = createLeanWorkerHarness({ init: { eventRing: createSimEventRingBuffer() }, host: null })
    .publish({ stateTick: 0, commandSequence: command.commandSequence,
      rpcAcks: [{ id: 'same-id', ok: true, result: 'old' }] });
  lateMessage({ data: oldReply });
  assert.equal(getDiagnostics().pendingRpcs, 1);
  publisher.publish({ stateTick: 0, commandSequence: command.commandSequence,
    rpcAcks: [{ id: 'same-id', ok: true, result: 'current' }] }, { deliver: msg => second.emit(msg) });
  assert.equal((await result).result, 'current');
  emit('settings:changed', { section: 'controls', key: 'touch', value: { deck: 'hud' } });
  assert.equal(second.delivered.at(-1).commands[0].p.emit, 'settings:changed');
  assert.equal(failures.length, 1);
  lane.close();
  const shutdown = second.delivered.at(-1);
  assert.equal(shutdown.kind, 'shutdown');
  lateMessage({ data: { kind: 'bye', seq: shutdown.seq } });
  assert.equal(second.terminations, 0);
  second.emit({ kind: 'bye', seq: shutdown.seq });
  assert.equal(first.terminations, 1);
  assert.equal(second.terminations, 1);
});

test('repeated title, flight and Retry leave only the current pilot connected', async t => {
  const rig = fakeWorkerRig(t), bus = createBus();
  const options = { ...laneOptions(bus), host: rig.host };
  let facade, send, stale;
  for (let turn = 0; turn < 6; turn++) {
    const channel = rig.start(), worker = channel.raw;
    const lane = createSimLaneRuntime(options);
    facade ??= lane;
    send ??= laneCommandSink();
    assert.equal(facade === lane && send === laneCommandSink(), true);
    assert.equal(rig.workers.filter(w => !w.terminated).length, 1);
    const port = channel.simInitParts.poseChannel.port1;
    worker.emit({ kind: 'boot' });
    const init = worker.delivered.find(m => m.kind === 'init');
    const ready = { kind: 'ready', seq: init.seq,
      leanTransport: createLeanWorkerHarness({ init, host: null }).ready };
    stale?.(ready);
    assert.equal(facade.getDiagnostics().laneReady, false);
    facade.runner.setClockActive(true);
    bus.emit('game:new', { seed: 100 + turn });
    send({ kind: 'domEvent', d: flightKeyDownDescriptor({}, { code: 'KeyW', timeStamp: turn + 1 }) });
    worker.emit(ready);
    await facade.readyPromise;
    const commands = worker.delivered.flatMap(m => m.commands ?? []);
    assert.equal(commands.filter(c => c.p?.emit === 'game:new').length, 1);
    assert.equal(commands.filter(c => c.p?.d?.code === 'KeyW').length, 1);
    const late = worker.onmessage, error = worker.onerror;
    stale = nextReady => {
      late({ data: nextReady });
      error({ message: 'late failure from last flight' });
      assert.equal(worker.delivered.length, 0);
    };
    const pending = assert.rejects(send({ kind: 'rpc', id: 'repeat', op: 'physicsPrep' }));
    if (turn % 2 === 0) worker.fail('Retry this flight');
    else {
      bus.emit('game:exitToMenu', {});
      facade.close();
      worker.emit({ kind: 'bye', seq: worker.delivered.at(-1).seq });
      rig.host.dispose();
    }
    await pending;
    assert.equal(facade.runner.isClosed() && facade.journal.isClosed(), true);
    assert.equal(rig.workers.filter(w => !w.terminated).length, 0);
    assert.equal(worker.terminations, 1);
    for (const group of [channel.pending, channel.pendingRpcs, channel.postedRpcs,
      channel.timers, channel.messages, channel.errors, bus._listeners]) assert.equal(group.size, 0);
    assert.equal(channel.cleanup.length + channel.preBoot.length, 0);
    for (const binding of [laneCommandSink(), rig.host.current, rig.host.pendingAttempt,
      worker.onmessage, worker.onerror, worker.onmessageerror, port.onmessage, channel.detachBridge,
      channel.enqueue, channel.simInitParts, channel.byeTimer]) assert.ok(binding == null);
    worker.delivered.length = 0; // release the fake transport's copy of the transferred buffers
  }
});

test('save writer reconnects do not accumulate retired campaign port owners', async t => {
  const links = [];
  const rig = fakeWorkerRig(t, {
    async drain() {},
    connect(_, fail) {
      const link = { connected: true, port: {}, close() { link.connected = false; },
        crash() { link.close(); fail(); } };
      links.push(link);
      return link;
    },
  });
  const channel = rig.start(), worker = channel.raw;
  worker.emit({ kind: 'boot' });
  channel.post({ kind: 'init', seq: 1 });
  const owners = channel.cleanup.length;
  for (let i = 1; i <= 5; i++) {
    const retired = links.at(-1);
    retired.crash();
    await new Promise(setImmediate);
    retired.crash(); // late failure callback cannot evict the replacement
    assert.equal(links.filter(link => link.connected).length, 1);
    assert.equal(worker.delivered.filter(m => m.kind === 'saveWriterFailed').length, i);
    assert.equal(worker.delivered.filter(m => m.kind === 'savePort').length, i);
    assert.equal(channel.cleanup.length, owners, 'release only needs to retain the live writer');
  }
  rig.host.dispose();
  assert.ok(links.every(link => !link.connected));
});

test('Continue Retry reserves a fresh restore before replacement ready and routes its failure', async t => {
  const rig = fakeWorkerRig(t);
  const bus = createBus(), guard = createRunTransitionGuard();
  const options = { ...laneOptions(bus), host: rig.host };
  const { state } = options;
  state.render = {};
  const workerContinue = installWorkerContinueTransition(bus, {
    isCurrent: guard.isCurrent, workerActive: () => !!laneCommandSink(),
  });
  options.helpers = {
    reserveWorkerContinueTransition() {
      const token = guard.begin('load');
      workerContinue.track(token);
      return state.render.admissionRunGeneration = token.generation;
    },
  };
  const failures = [];
  installGameStartRecovery(bus, {
    guard, workerContinue, currentGeneration: () => state.render.admissionRunGeneration,
    failRestore: (payload, token) => failures.push(token.generation),
    retryStartingWorker() {
      rig.start();
      return !!createSimLaneRuntime(options);
    },
  });
  const first = rig.start();
  const lane = createSimLaneRuntime(options);
  bus.emit('game:load', { slot: 'quick' });
  const previous = state.render.admissionRunGeneration;
  first.raw.fail('failed to start');
  await assert.rejects(lane.readyPromise);
  bus.emit('game:retryStart');
  const second = rig.workers[1];
  second.emit({ kind: 'boot' });
  const init = second.delivered.find(m => m.kind === 'init');
  const publisher = createLeanWorkerHarness({ init, host: null });
  second.emit({ kind: 'ready', seq: init.seq, leanTransport: publisher.ready });
  await lane.readyPromise;
  const command = second.delivered.find(m => m.kind === 'clockCommand');
  const { slot, continueAdmission, incarnation, attemptId } = command.commands.find(c => c.p.emit === 'game:load').p.payload;
  assert.equal(slot, 'quick');
  assert.ok(continueAdmission > previous);
  assert.equal(continueAdmission, state.render.continueAdmission.admission);
  publisher.publish({ stateTick: 0, commandSequence: command.commandSequence,
    events: [{ t: 'save:error', p: { slot, continueAdmission, incarnation, attemptId, reason: 'load_failed' } }] },
  { deliver: msg => second.emit(msg) });
  assert.deepEqual(failures, [continueAdmission]);
});

test('replacement cancels queued ready, pending RPCs and a late bye', async t => {
  const rig = fakeWorkerRig(t);
  const options = { ...laneOptions(), host: rig.host };
  const early = rig.start({ initFields: {} });
  const first = early.raw;
  first.emit({ kind: 'boot' });
  await new Promise(setImmediate);
  const init = first.delivered[1];
  first.emit({ kind: 'ready', seq: init.seq, leanTransport: createLeanWorkerHarness({ init, host: null }).ready });
  const lane = createSimLaneRuntime(options);
  const port = early.simInitParts.poseChannel.port1;
  const oldHandler = first.onmessage;
  const oldReady = assert.rejects(lane.readyPromise, /closed/);
  const rpc = assert.rejects(laneCommandSink()({ kind: 'rpc', id: 'queued', op: 'physicsPrep' }), /closed/);
  lane.close();
  const seq = first.delivered.at(-1).seq;
  const replacement = rig.start();
  assert.equal(createSimLaneRuntime(options), lane);
  await Promise.all([oldReady, rpc]);
  assert.equal(port.onmessage, null);
  assert.equal(first.terminations, 1);
  assert.equal(lane.getDiagnostics().laneReady, false);
  oldHandler({ data: { kind: 'bye', seq } });
  assert.equal(replacement.raw.terminations, 0);
  replacement.raw.emit({ kind: 'boot' });
  const closing = assert.rejects(lane.readyPromise, /closed/);
  lane.close();
  replacement.raw.emit({ kind: 'bye', seq: replacement.raw.delivered.at(-1).seq });
  await closing;
  assert.equal(replacement.raw.terminations, 1);
});

test('failed init post retires an early channel even before a lane subscribes', async t => {
  const rig = fakeWorkerRig(t);
  const channel = rig.start({ initFields: {} });
  channel.raw.emit({ kind: 'boot' });
  channel.raw.postMessage = () => { throw new Error('could not transfer init'); };
  await new Promise(setImmediate);
  const lane = createSimLaneRuntime({ ...laneOptions(), host: rig.host });
  await assert.rejects(lane.readyPromise, /could not transfer init/);
  rig.host.dispose();
  assert.equal(channel.raw.terminations, 1);
  assert.equal(channel.raw.onerror, null);
  assert.equal(channel.raw.onmessageerror, null);
  assert.equal(laneCommandSink(), null);
});

test('shutdown before boot terminates at once and a late handshake posts no init', async (t) => {
  const counts = { writers: 0, players: 0 };
  const saveHost = {
    connect() { counts.writers++; return { port: {}, connected: true, close() {} }; },
    connectAttempt() {
      counts.players++;
      return { port: {}, rows: {}, commit: () => true, cancel: () => true };
    },
    playerReady: Promise.resolve(),
    async drain() {},
  };
  const rig = fakeWorkerRig(t, saveHost);
  const { promise: contractPromise, resolve: resolveContract } = Promise.withResolvers();
  const channel = rig.start({ contractPromise, initFields: {} });
  const worker = rig.workers[0];
  const options = { ...laneOptions(), host: rig.host };
  const lane = createSimLaneRuntime(options);
  t.after(() => lane.close());
  const retiredReady = assert.rejects(lane.readyPromise, /closed/);
  const posePort = channel.simInitParts.poseChannel.port1;
  const oldHandler = worker.onmessage;
  assert.equal(channel.booted, false, 'the boot handshake has not arrived');
  assert.ok(channel.preBoot.length >= 1, 'prepare is still queued behind the handshake');
  assert.deepEqual(worker.delivered, []);

  channel.shutdown('retire-before-boot');

  assert.equal(channel.simInitParts, null, 'the retired channel releases the shared tables');
  assert.equal(channel.saveHost, null);
  assert.equal(worker.terminations, 1, 'a never-booted worker is terminated at once, not queued behind init');
  assert.equal(worker.terminated, true);
  assert.equal(worker.onmessage, null);
  assert.equal(channel.byeTimer, undefined, 'no bye grace is armed for a worker that never received init');
  assert.equal(channel.closed, true);
  assert.equal(channel.terminated, true);
  assert.equal(channel.booted, false);
  assert.equal(channel.preBoot.length, 0, 'queued startup work is discarded');
  assert.equal(channel.pendingBoot, null);
  assert.equal(posePort.onmessage, null, 'pose ports retire with the channel');
  assert.equal(channel.pending.size, 0, 'startup waiters retire');
  assert.equal(channel.playerAttempt, null);
  await retiredReady;
  assert.throws(() => channel.post({ kind: 'tick' }), /terminated/,
    'ordinary traffic cannot cross a retired channel');

  // The late handshake arrives twice over — through the handler captured
  // before retirement and through the worker surface — and the delayed
  // title-init prerequisite settles. None of it may post init.
  oldHandler({ data: { kind: 'boot', workerDataPresent: false } });
  resolveContract({ document: { scenario: 'late-contract' }, path: 'late.json', sha256: 'late' });
  await new Promise(setImmediate);
  await new Promise(setImmediate);
  worker.emit({ kind: 'boot', workerDataPresent: false });
  oldHandler({ data: { kind: 'boot', workerDataPresent: false } });
  assert.deepEqual(worker.delivered, [], 'no prepare, init or shutdown reaches the retired worker');
  assert.equal(channel.booted, false, 'a late boot cannot complete the handshake after retirement');
  assert.deepEqual(counts, { writers: 0, players: 0 },
    'no save-writer or profile binding is allocated for the retired attempt');
  assert.equal(channel.playerAttempt, null);

  // Only the replacement publishes ready; the retired worker stays silent.
  const replacementChannel = rig.start();
  assert.equal(createSimLaneRuntime(options), lane);
  const replacement = rig.workers[1];
  assert.ok(replacement, 'the replacement spawns a fresh worker');
  replacement.emit({ kind: 'boot', workerDataPresent: false });
  const init = replacement.delivered.find(m => m.kind === 'init');
  assert.ok(init, 'the replacement receives its init');
  replacement.emit({ kind: 'ready', seq: init.seq,
    leanTransport: createLeanWorkerHarness({ init, host: null }).ready });
  await lane.readyPromise;
  assert.deepEqual(worker.delivered, [], 'the retired worker never publishes');
  assert.deepEqual(counts, { writers: 1, players: 1 },
    'writer and profile bindings belong to the replacement alone');

  // The booted healthy lane keeps its normal shutdown and matching bye.
  lane.close();
  const shutdown = replacement.delivered.at(-1);
  assert.equal(shutdown.kind, 'shutdown');
  assert.equal(replacement.terminations, 0, 'a booted lane waits for its bye');
  assert.throws(() => replacementChannel.post({ kind: 'tick' }), /closed/,
    'a released booted channel refuses ordinary traffic during the bye grace');
  replacement.emit({ kind: 'bye', seq: shutdown.seq });
  assert.equal(replacement.terminations, 1, 'the matching bye terminates the booted worker');
});

test('Title holds module-ready through startup silence and accepts late edits exactly once', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const rig = fakeWorkerRig(t);
  const channel = rig.start({ door: 'flight' });
  const worker = rig.workers[0];
  worker.emit({ kind: 'boot' });
  const settings = defaultSettings();
  const lane = createSimLaneRuntime({ host: rig.host, deferInit: true,
    state: { entities: new Map(), entityList: [], settings, meta: { seed: 1 },
      tick: 0, simTime: 0, accumulator: 0, timeScale: 0, ui: { screenStack: [] } },
    registry: {}, bus: createBus(), flags: { lane: 'worker', warnings: [], sab: false } });
  worker.emit({ kind: 'prepared' });
  const save = createLaneSystemFacade({ simLaneRuntime: lane,
    helpers: { titleFiles: {}, listTitleSlots: () => ({ 'campaign:quick': { savedAt: '2026-12-20' } }) },
  })('save');
  assert.equal((await save.listSlots())['campaign:quick'].savedAt, '2026-12-20');
  t.mock.timers.tick(200_000);
  assert.equal(channel.moduleReady, true);
  assert.equal(lane.getDiagnostics().supervisor.phase, 'module-ready');
  assert.deepEqual(worker.delivered, [{ kind: 'prepare', door: 'flight' }]);
  rig.host.send({ kind: 'settings', key: 'settings.locale', value: 'fr' });
  const intent = resolveWorkerIntent({ settings }, { crucibleSetup: { seed: 8273 } }, 'swarm',
    () => assert.fail('chosen seed must not sample entropy'));
  lane.runner.acceptIntent(intent);
  settings.locale = 'es';
  lane.runner.acceptIntent({ seed: 1, door: 'flight', settings });
  assert.equal(lane.getDiagnostics().supervisor.phase, 'starting');
  assert.equal(worker.delivered.length, 2);
  const init = worker.delivered[1];
  assert.equal(init.settings.locale, 'fr');
  assert.equal(init.seed, 8273);
  assert.equal(init.door, 'swarm');
  lane.close();
});
