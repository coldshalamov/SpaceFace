// A fault the game catches and plays through must still reach the report a player copies: from the
// bus, from the worker, from an event lost between them, and from a simulation that died and
// recovered in the document before this one.
import assert from 'node:assert/strict';
import test from 'node:test';

import SCENARIO from '../src/data/scenarios/47a.scenario.json' with { type: 'json' };
import { recentRuntimeErrors } from '../src/core/errorBoundary.js';
import { createBus } from '../src/core/eventBus.js';
import { caughtFaults, localFaults, MAX_FAULT_SITES, reportFault, resetFaults } from '../src/core/faultLog.js';
import { createGameState } from '../src/core/gameState.js';
import { LEAN_DURABLE_KIND } from '../src/core/simGameplayFactChannel.js';
import { createSimEventRingBuffer } from '../src/core/simEventRing.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { dedupError, dedupWarn, tryPresentedCall } from '../src/core/warnDedup.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { buildDiagnosticsReport } from '../src/ui/diagnosticsReport.js';

test.beforeEach((t) => {
  resetFaults();
  t.mock.method(console, 'error', () => {});
  t.mock.method(console, 'warn', () => {});
});

const report = () => buildDiagnosticsReport(null, { env: {}, document: null, version: { version: '1.0', build: '' } });

async function waitFor(predicate) {
  const deadline = Date.now() + 30000;
  while (!predicate()) {
    assert.ok(Date.now() < deadline, 'timed out');
    await new Promise(resolve => setTimeout(resolve, 5));
  }
}

test('a listener that throws fifty times is one row, and never crowds out an uncaught error', () => {
  const before = recentRuntimeErrors();
  const bus = createBus();
  bus.on('mission:completed', function pay() { throw new Error('no ledger for ' + 'C:\\Users\\Jane\\pay.js'); });
  bus.on('mission:completed', function file() { throw new Error('second listener'); });
  for (let i = 0; i < 50; i++) bus.emit('mission:completed', {});

  const rows = localFaults();
  assert.equal(rows.length, 2, 'two listeners on one event are two faults');
  assert.deepEqual(rows.map(row => row.count), [50, 50]);
  assert.match(rows[0].site, /"mission:completed" listener .*pay/);
  assert.equal(rows[0].message, 'no ledger for pay.js');
  assert.deepEqual(recentRuntimeErrors(), before);
  assert.match(report(), /Caught faults \(2\)\n {2}\[page, x50\] "mission:completed" listener .*: no ledger for pay\.js\n {6}at /);
});

test('the warn dedup and the presented-stage guard report what they swallow', () => {
  for (let i = 0; i < 20; i++) dedupError('economy/dock', '[economy] dock', new Error('bad manifest'));
  dedupWarn('world/unknown-sector', '[world] unknown sector', 'nowhere');
  tryPresentedCall({ state: {} }, 'stars', () => { throw new Error('no buffer'); }, null);
  assert.deepEqual(caughtFaults().map(row => [row.site, row.count, row.message]), [
    ['economy/dock', 20, 'bad manifest'],
    ['world/unknown-sector', 1, '[world] unknown sector nowhere'],
    ['presented stars', 1, 'no buffer'],
  ]);
});

test('a full table keeps the first sites and counts the rest', () => {
  for (let i = 0; i < MAX_FAULT_SITES + 10; i++) reportFault('site ' + i, new Error('e'));
  const rows = localFaults();
  assert.equal(rows.length, MAX_FAULT_SITES + 1);
  assert.equal(rows[0].site, 'site 0');
  assert.equal(rows.at(-1).count, 10);
});

function readyLane(t, bus, state = createGameState(7)) {
  const posts = [];
  let receive;
  const lane = createSimLaneRuntime({
    state, bus, registry: {}, flags: { lane: 'worker', warnings: [], sab: false },
    channelFactory: () => ({
      post: message => posts.push(message), onMessage: (callback) => { receive = callback; },
      onError() {}, terminate() {},
    }),
  });
  t.after(() => lane.close());
  const harness = createLeanWorkerHarness({ init: posts[0], host: null });
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: harness.ready });
  const turn = reply => {
    harness.publish({ tick: 1, stateTick: 1, simTime: 0, lifecycleGeneration: 0, commandSequence: 0, ...reply },
      { deliver: message => receive(structuredClone(message)) });
    pumpLane(lane);
  };
  return { lane, receive, turn };
}

test('the worker counts its own faults and the page prints them', { timeout: 60000 }, async (t) => {
  const priorSelf = globalThis.self;
  const posts = [];
  globalThis.self = { performance, postMessage: message => posts.push(message), close() {} };
  t.after(() => { if (priorSelf === undefined) delete globalThis.self; else globalThis.self = priorSelf; });
  const worker = await import('../src/core/wholeSimBrowserWorker.js?fault-log');
  const send = data => globalThis.self.onmessage({ data });
  send({ kind: 'init', seq: 'init', profile: 'production', clockMode: 'worker-local', timeScale: 0,
    seed: 7, settings: {}, scenarioContract: SCENARIO, eventRing: createSimEventRingBuffer() });
  await waitFor(() => posts.some(message => ['ready', 'error'].includes(message.kind)));
  worker.currentWorkerHost().bus.on('ui:setCourse', () => { throw new Error('course table missing'); });
  send({ kind: 'clockCommand', commandSequence: 1, lifecycleGeneration: 0, timeScale: 0, steps: 0,
    commands: [{ t: 'bus', seq: 0, p: { emit: 'ui:setCourse', payload: {} } }] });
  const detail = () => posts.findLast(message => message.kind === LEAN_DURABLE_KIND)?.clockDiagnostics?.faults;
  await waitFor(() => detail()?.some(row => row.message === 'course table missing'));
  const faults = structuredClone(detail());
  send({ kind: 'shutdown', seq: 'bye' });
  await waitFor(() => posts.some(message => message.seq === 'bye'));

  // This process holds one copy of the module for both threads; a real page starts empty.
  resetFaults();
  const { turn } = readyLane(t, createBus());
  turn({ clockDiagnostics: { faults } });
  turn({ clockDiagnostics: { faults } });
  assert.match(report(), /\[sim, x1\] "ui:setCourse" listener .*: course table missing/);
});

test('faults that led to a dead worker arrive with its last message', (t) => {
  const { lane, receive } = readyLane(t, createBus());
  receive({ kind: 'error', message: 'gone', stack: null,
    faults: [{ site: 'plants/reef', count: 3, message: 'no body', stack: '' }] });
  assert.equal(lane.runner.isClosed(), true);
  assert.match(report(), /\[sim, x3\] plants\/reef: no body/);
});

test('an event lost on either side of the worker boundary is named, and the next one still arrives', (t) => {
  const bus = createBus();
  const emit = bus.emit;
  bus.emit = function (type, payload) {
    if (type === 'comms:log') throw new Error('replay refused');
    return emit.call(this, type, payload);
  };
  const { turn, lane } = readyLane(t, bus);
  const heard = [];
  bus.on('toast', payload => heard.push(payload.text));
  const event = (type, payload) => ({ t: type, p: payload, lane: 'sim', m: 'menu', es: 0, s: 0 });
  turn({ events: [event('comms:log', {}), event('toast', { text: 'still here' })] });
  assert.deepEqual(heard, ['still here']);

  emit.call(bus, 'ui:setCourse', { get sectorId() { throw new Error('stale handle'); } });
  emit.call(bus, 'nav:engageRoute', { done() {} });
  assert.deepEqual(caughtFaults().map(row => [row.site, row.message]), [
    ['event comms:log from the simulation', 'replay refused'],
    ['event ui:setCourse to the simulation', 'stale handle'],
    ['event nav:engageRoute to the simulation', 'the payload holds a value that cannot be sent'],
  ]);
  const { boundaryErrorCount, droppedEnvelopes } = lane.getDiagnostics();
  assert.deepEqual([boundaryErrorCount, droppedEnvelopes], [1, 2]);
});

test('the document after a recovered crash says what threw, and where the game was', async (t) => {
  const storage = new Map();
  const shell = [];
  const priorWindow = globalThis.window;
  t.after(() => { if (priorWindow === undefined) delete globalThis.window; else globalThis.window = priorWindow; });
  globalThis.window = {
    sessionStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    spacefaceShell: { reportSimulationStop: stop => shell.push(stop) },
  };
  assert.doesNotMatch(report(), /Last simulation stop/);
  const crash = (message) => {
    const state = createGameState(987654);
    const bus = createBus();
    const { receive } = readyLane(t, bus, state);
    Object.assign(state, { mode: 'flight', tick: 4200 });
    state.world.currentSectorId = 'ceres';
    // The page answers a dead lane by tearing the runtime down before the record is written.
    bus.on('sim:laneFailed', () => queueMicrotask(() => {
      Object.assign(state, { mode: 'menu', tick: 0 });
      state.world.currentSectorId = null;
    }));
    receive(message);
    return Promise.resolve();
  };
  await crash({ kind: 'error', message: 'hull is undefined',
    stack: 'TypeError: hull is undefined\n    at stepHull (http://127.0.0.1:5173/src/systems/hull.js:88:4)\n    at run (http://127.0.0.1:5173/src/x.js:1:1)' });
  const text = report();
  assert.match(text, /Last simulation stop\n {2}\d{4}-\S+, lane-failure, flight, sector ceres, tick 4200\n {2}sim worker directive failed: hull is undefined\n {6}at stepHull \(hull\.js:88:4\)/);
  assert.doesNotMatch(text, /987654/, 'the seed stays out of a shared report');
  assert.match(shell[0].stack, /^at stepHull/);

  await crash({ kind: 'bye' });
  assert.match(report(), /sim worker channel is terminated$/, 'a short site is not a stack');
});
