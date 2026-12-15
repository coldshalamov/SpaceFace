// fh2-engine-boot-save-input-06-sim-channel-frame0: simWorkerChannel owns the
// one worker spawn. Through the live producer (a fake Worker behind the real
// browser channel, and a real lane built on that channel): prepare is the
// first message, init follows it after the worker boot handshake, spawning
// twice returns the same channel, and only ready opens the Launch gate.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { installWorkerContinueTransition } from '../src/runtime/workerContinueTransition.js';
import { laneCommandSink } from '../src/core/simLaneCommands.js';
import { createBus } from '../src/core/eventBus.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import {
  buildSimInitParts,
  createBrowserChannel,
  SimWorkerHost,
} from '../src/runtime/simWorkerChannel.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { observeSimLaneReady } from '../src/core/simLaneLaunchWait.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function fakeWorkerRig(t) {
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
  const host = new SimWorkerHost();
  t.after(() => host.dispose());
  return {
    workers, host,
    WorkerImpl: FakeWorker,
    start(extra = {}) {
      return host.start({ WorkerImpl: FakeWorker, ...extra });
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
  const channel = rig.start({ contractPromise: promise, censusFetchText: async () => '{}',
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
  const scenarioContract = JSON.parse(readFileSync(new URL('../src/data/scenarios/47a.scenario.json', import.meta.url)));
  const posts = [];
  const previousSelf = globalThis.self;
  const previousPostMessage = globalThis.postMessage;
  const previousOnmessage = Object.getOwnPropertyDescriptor(globalThis, 'onmessage');
  const previousError = globalThis.onmessageerror;
  globalThis.self = globalThis;
  globalThis.postMessage = message => posts.push(message);
  t.after(() => {
    if (previousError === undefined) delete globalThis.onmessageerror;
    else globalThis.onmessageerror = previousError;
    if (previousPostMessage === undefined) delete globalThis.postMessage;
    else globalThis.postMessage = previousPostMessage;
    if (previousOnmessage) Object.defineProperty(globalThis, 'onmessage', previousOnmessage);
    else delete globalThis.onmessage;
    if (previousSelf === undefined) delete globalThis.self;
    else globalThis.self = previousSelf;
  });
  await import('../src/core/wholeSimBrowserWorker.js');
  const onmessage = globalThis.self.onmessage;
  assert.equal(typeof onmessage, 'function', 'the worker installed its directive handler');
  const send = (data) => onmessage({ data });
  const waitFor = async (predicate, label) => {
    const deadline = Date.now() + 90_000;
    while (Date.now() < deadline) {
      if (predicate()) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail(`timed out waiting for ${label}`);
  };
  const { progressWord } = buildSimInitParts({ sab: true, renderTableCapacity: 8, eventRingCapacity: 1024 });
  send({ kind: 'init', seq: 'prepare-test-init', progressWord, profile: 'production', clockMode: 'worker-local',
    timeScale: 0, seed: 4242, settings: {}, scenarioContract });
  await waitFor(() => posts.some((m) => m.kind === 'ready' || m.kind === 'error'), 'ready after init');
  const error = posts.find((m) => m.kind === 'error');
  assert.equal(error, undefined, error?.message);
  const before = Atomics.load(progressWord, 0);
  send({ kind: 'tick', seq: 'work', steps: 0, commands: [
    { t: 'rpc', seq: 1, p: { id: 'boot', op: 'newGameBoot', payload: { opts: { seed: 4242 } } } },
  ] });
  await waitFor(() => posts.some(m => m.seq === 'work'), 'boot RPC');
  assert.ok(posts.find(m => m.seq === 'work')?.rpcAcks?.[0]?.ok);
  const booted = Atomics.load(progressWord, 0);
  assert.ok(booted > before, 'a completed RPC advances the shared word');
  send({ kind: 'tick', seq: 'steps', steps: 3, commands: [{ t: 'mode', seq: 2, p: { mode: 'flight' } }] });
  await waitFor(() => posts.some(m => m.seq === 'steps'), 'steps');
  assert.equal(Atomics.load(progressWord, 0), booted + 3, 'each step advances the same sequence');
  assert.equal(posts.some(m => m.kind === 'laneProgress'), false, 'shared lanes do not post progress messages');
  send({ kind: 'shutdown', seq: 'prepare-test-bye' });
  await waitFor(() => posts.some((m) => m.seq === 'prepare-test-bye'), 'shutdown bye');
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
  await service.init({ ...init, scenarioContract: JSON.parse(read('src/data/scenarios/47a.scenario.json')) });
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

test('main adopts the title worker, then Retry replaces a buffered failure behind the same facade', async t => {
  const rig = fakeWorkerRig(t);
  // Import the actual page entry with the title handoff set. No game boot.
  await import('../scripts/test-kit/register.mjs');
  for (const [name, value] of Object.entries({
    __SF_TITLE_HANDOFF__: true, Worker: rig.WorkerImpl, crossOriginIsolated: true,
    fetch: async () => new Response('{}'),
  })) {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, name, old) : delete globalThis[name]);
  }
  const { adoptPageSimulation } = await import('../src/main.js');
  const [first] = rig.workers;
  assert.ok(first, 'the title spawned a worker before lane construction');
  first.emit({ kind: 'boot' });
  const lateMessage = first.onmessage, lateError = first.onerror;
  first.fail('failed under title');
  const bus = createBus(), presses = [], failures = [];
  installGameStartRecovery(bus, { retryStartingWorker: () => simulation.retry() });
  bus.on('game:new', payload => presses.push(payload));
  bus.on('game:startFailed', payload => failures.push(payload));
  const simulation = adoptPageSimulation(laneOptions(bus));
  const { lane } = simulation;
  t.after(() => lane.close());
  const { runner, journal, incarnation, getDiagnostics } = lane;
  const { heartbeat, isClosed } = runner;
  const send = laneCommandSink();
  const emit = bus.emit;
  runner.setLifecycleGeneration(2); // blur and focus during startup
  runner.setClockActive(true);
  bus.emit('game:new', { seed: 47, starter: 'wasp' });
  assert.equal(rig.workers.length, 1);
  assert.match((await simulation.readyPromise).error.message, /failed under title/);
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
  const publisher = createLeanWorkerHarness({ init, host: null });
  const ready = { kind: 'ready', seq: init.seq, stateTick: 0, spawnInfos: [], domainUpdates: [],
    leanTransport: publisher.ready };
  lateMessage({ data: ready });
  lateMessage({ data: { kind: 'error', seq: init.seq, message: 'old init' } });
  lateError({ message: 'late error' });
  lateMessage({ data: { kind: 'bye', seq: init.seq } });
  await Promise.resolve();
  assert.equal(getDiagnostics().laneReady, false);
  assert.equal(isClosed(), false);
  second.emit(ready);
  assert.deepEqual(await simulation.readyPromise, { ok: true });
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
  const oldReply = createLeanWorkerHarness({ init: { eventRing: { spillOnly: true } }, host: null })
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
  const { slot, continueAdmission } = command.commands.find(c => c.p.emit === 'game:load').p.payload;
  assert.equal(slot, 'quick');
  assert.ok(continueAdmission > previous);
  assert.equal(continueAdmission, state.render.continueAdmission.admission);
  publisher.publish({ stateTick: 0, commandSequence: command.commandSequence,
    events: [{ t: 'save:error', p: { slot, continueAdmission, reason: 'load_failed' } }] },
  { deliver: msg => second.emit(msg) });
  assert.deepEqual(failures, [continueAdmission]);
});

test('replacement cancels queued ready, pending RPCs and a late bye with storage writes', async t => {
  const rig = fakeWorkerRig(t);
  const options = { ...laneOptions(), host: rig.host };
  const early = rig.start({ initFields: {}, censusFetchText: async () => '{}' });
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
  const writes = [];
  const oldStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true,
    value: { setItem(key, value) { writes.push([key, value]); } } });
  t.after(() => oldStorage ? Object.defineProperty(globalThis, 'localStorage', oldStorage) : delete globalThis.localStorage);
  const replacement = rig.start();
  assert.equal(createSimLaneRuntime(options), lane);
  await Promise.all([oldReady, rpc]);
  assert.equal(port.onmessage, null);
  assert.equal(first.terminations, 1);
  assert.equal(lane.getDiagnostics().laneReady, false);
  const storageOps = [{ op: 'set', key: 'sf.save.1', value: 'final' }];
  oldHandler({ data: { kind: 'bye', seq, storageOps } });
  assert.deepEqual(writes, []);
  replacement.raw.emit({ kind: 'boot' });
  const closing = assert.rejects(lane.readyPromise, /closed/);
  lane.close();
  replacement.raw.emit({ kind: 'bye', seq: replacement.raw.delivered.at(-1).seq, storageOps });
  await closing;
  assert.deepEqual(writes, [['sf.save.1', 'final']]);
  assert.equal(replacement.raw.terminations, 1);
});

test('failed init post retires an early channel even before a lane subscribes', async t => {
  const rig = fakeWorkerRig(t);
  const channel = rig.start({ initFields: {}, censusFetchText: async () => '{}' });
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
