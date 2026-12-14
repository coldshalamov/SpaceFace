import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { syncFocusLossHold } from '../src/core/focusLossHold.js';
import { createLoadSession } from '../src/core/loadSession.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { laneDomEvent, laneRpc } from '../src/core/simLaneCommands.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { COMBAT_DRAW_PACKET_SCHEMA } from '../src/runtime/combatDrawPacket.js';
import { presentWorkerRestartFailure } from '../src/ui/bootStartupFailure.js';
import { createRuntimeFailurePresenter } from '../src/ui/runtimeFailurePresenter.js';
import { createLeanWorkerHarness } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { fakeDom } from './helpers/fake-dom.mjs';

function fixture(t, mode = 'flight') {
  const posts = [], bus = createBus();
  const guard = createRunTransitionGuard();
  let receive;
  const state = { mode, render: {}, entities: new Map(), entityList: [], settings: { controls: { mouse: {} } },
    meta: { seed: 4242 }, input: {}, ui: { screenStack: [] }, tick: 0, simTime: 0,
    accumulator: 0, timeScale: mode === 'paused' ? 0 : 1 };
  const lane = createSimLaneRuntime({ state, bus, registry: {},
    helpers: {
      reserveWorkerContinueTransition() {
        const token = guard.begin('load');
        state.render.admissionRunGeneration = token.generation;
        return token.generation;
      },
    },
    flags: { lane: 'worker', warnings: [], sab: false }, clockMode: 'worker-local',
    channelFactory: () => ({ post: message => posts.push(structuredClone(message)),
      onMessage: handler => { receive = handler; }, terminate() {} }),
  });
  t.after(() => lane.close());
  const worker = createLeanWorkerHarness({ init: posts[0], host: null });
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: worker.ready, combatDrawPackets: COMBAT_DRAW_PACKET_SCHEMA });
  lane.runner.setClockActive(true);
  const commands = () => posts.filter(p => p.kind === 'clockCommand');
  return { state, bus, lane, posts, commands,
    reply(fields = {}) {
      worker.publish({ commandSequence: commands().at(-1)?.commandSequence, stateTick: 0, ...fields }, { deliver: receive });
    },
  };
}

function timedFixture(t) {
  let clock = 0;
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => clock } });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'performance', descriptor);
    else delete globalThis.performance;
  });
  const f = fixture(t);
  return { ...f,
    heartbeatFor(ms) {
      for (const end = clock + ms; clock < end;) {
        clock += 100;
        t.mock.timers.tick(100);
        f.lane.runner.heartbeat(clock);
      }
    },
    dispatch(ms = 100) { clock += ms; t.mock.timers.tick(ms); },
    unavailable(ms) { clock += ms; },
    runDue(ms = 100) { t.mock.timers.tick(ms); },
  };
}

function watchRecovery(f) {
  const document = fakeDom();
  document.body = document.head.appendChild(document.createElement('body'));
  const presenter = createRuntimeFailurePresenter({ document });
  const failures = [];
  f.bus.on('sim:laneFailed', failure => {
    failures.push(failure);
    presentWorkerRestartFailure({ presenter, session: { restart: () => true }, failure });
  });
  return { failures, plate: () => document.getElementById('runtime-reconnecting')?.textContent };
}

test('F9 can restore for six seconds in flight, then a real three-second stall reconnects', t => {
  const f = timedFixture(t);
  const recovery = watchRecovery(f);
  f.lane.runner.heartbeat(0);
  f.heartbeatFor(2700);
  f.bus.emit('game:load', { slot: 'quick' });
  const load = f.commands().at(-1).commands.find(c => c.p.emit === 'game:load').p.payload;
  assert.equal(load.slot, 'quick');
  assert.ok(Number.isSafeInteger(load.continueAdmission));
  f.reply(); // The command is applied. The deferred restore has not committed.
  f.heartbeatFor(2000);
  f.reply({ events: [
    { t: 'save:loaded', p: { slot: 'quick', visualGatePending: true } },
    { t: 'save:error', p: { slot: 'quick', reason: 'write_failed', ok: false, autosave: false } },
    { t: 'save:restoreCommitted', p: { slot: 'quick', continueAdmission: load.continueAdmission - 1 } },
  ] });
  f.heartbeatFor(4000);
  assert.deepEqual(recovery.failures, []);
  assert.equal(recovery.plate(), undefined);
  assert.equal(f.lane.runner.isClosed(), false);

  f.reply({ events: [{ t: 'save:restoreCommitted', p: { slot: 'quick', continueAdmission: load.continueAdmission,
    restoredMotion: { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, tick: 0, simTime: 0 } } }] });
  f.lane.runner.heartbeat();
  f.heartbeatFor(2900);
  assert.equal(f.lane.runner.isClosed(), false);
  f.heartbeatFor(100);
  assert.deepEqual(recovery.failures, [{ error: 'sim worker stopped at step 0 for 3000ms', site: 'heartbeat' }]);
  assert.equal(recovery.plate(), 'Reconnecting the ship');
});

test('a missing restore reply uses its own deadline even with an unacknowledged input and load', t => {
  const f = timedFixture(t);
  const recovery = watchRecovery(f);
  laneDomEvent({ type: 'keydown', code: 'KeyW' });
  f.bus.emit('game:load', { slot: '2' });
  f.heartbeatFor(6000);
  assert.deepEqual(recovery.failures, []);
  f.lane.runner.setClockActive(false);
  f.dispatch(23999);
  assert.equal(f.lane.runner.isClosed(), false);
  f.dispatch(1);
  assert.equal(recovery.failures.length, 1);
  assert.match(recovery.failures[0].error, /restore.*30000ms/);
  assert.equal(recovery.plate(), 'Reconnecting the ship');
});

test('a rejected load, deferred restore exception or exit to menu retires its timeout', t => {
  const f = timedFixture(t);
  f.bus.emit('game:load', { slot: '1' });
  const { continueAdmission } = f.commands().at(-1).commands[0].p.payload;
  f.reply({ events: [{ t: 'save:error', p: { slot: '1', reason: 'read_failed', continueAdmission } }] });
  f.dispatch(31000);
  assert.equal(f.lane.runner.isClosed(), false);
  f.bus.emit('game:load', { slot: 'quick' });
  f.reply({ events: [{ t: 'save:error', p: { slot: 'latest', reason: 'load_failed', error: 'restore threw' } }] });
  f.dispatch(31000);
  assert.equal(f.lane.runner.isClosed(), false);
  f.bus.emit('game:load', { slot: 'auto' });
  f.bus.emit('game:exitToMenu');
  f.reply();
  f.dispatch(31000);
  assert.equal(f.lane.runner.isClosed(), false);
});

test('a queued RPC gets its own reply deadline when it ships', async t => {
  const f = timedFixture(t);
  f.lane.runner.setClockActive(false);
  const first = laneRpc('saveLoad', { slot: 'quick' });
  const second = laneRpc('physicsPrep', {});
  assert.equal(f.commands().length, 1);
  f.dispatch(20000);
  f.reply({ rpcAcks: [{ id: f.commands()[0].commands[0].p.id, ok: true, result: { ok: true, result: true } }] });
  await first;
  assert.equal(f.commands().length, 2);
  f.dispatch(10000);
  assert.equal(f.lane.runner.isClosed(), false);
  f.reply(); // A command watermark cannot substitute for the missing RPC result.
  f.dispatch(20000);
  await assert.rejects(second, /RPC physicsPrep.*30000ms/);
});

test('an input posted during restore keeps its own five-second ACK budget after the load replies', t => {
  const f = timedFixture(t);
  f.bus.emit('game:load', { slot: 'quick' });
  const load = f.commands()[0];
  const { continueAdmission } = load.commands[0].p.payload;
  laneDomEvent({ type: 'keydown', code: 'KeyW' });
  f.heartbeatFor(6000);
  f.reply({ commandSequence: load.commandSequence,
    events: [{ t: 'save:error', p: { slot: 'quick', reason: 'read_failed', continueAdmission } }] });
  for (let i = 0; i < 49; i++) f.dispatch();
  assert.equal(f.lane.runner.isClosed(), false);
  f.dispatch();
  f.runDue(0);
  assert.match(f.lane.getDiagnostics().error, /clock command stalled >5000ms.*commandSequence 2/);
});

test('a sector RPC and the following sector admission hold suspend stepping until flight is released', async t => {
  const f = timedFixture(t);
  const request = laneRpc('worldCall', { method: 'enterSector', sectorId: 'sector_ceres_belt' });
  const { id } = f.commands().at(-1).commands[0].p;
  f.heartbeatFor(6000);
  assert.equal(f.lane.runner.isClosed(), false);
  const session = createLoadSession();
  f.state.render.loadSession = session;
  session.armSectorAdmission(f.state, 1);
  f.reply({ rpcAcks: [{ id, ok: true, result: true }] });
  await request;
  f.heartbeatFor(4000);
  assert.equal(f.lane.runner.isClosed(), false);
  session.abort();
  f.lane.runner.heartbeat();
  f.heartbeatFor(3000);
  assert.match(f.lane.getDiagnostics().error, /stopped at step 0 for 3000ms/);
});

test('advancing flight sends readiness and key release in order without inventing an ACK', t => {
  const f = fixture(t);
  laneDomEvent({ type: 'keydown', code: 'KeyW' });
  const receipt = { attemptId: 2, generation: 3, bodies: [{ id: 41, generation: 52 }] };
  f.bus.emit('counterweightCircuit:presentationReady', receipt);
  laneDomEvent({ type: 'keyup', code: 'KeyW' });
  const batches = f.commands();
  assert.equal(batches.length, 3);
  assert.deepEqual(batches.map(b => b.commandSequence), [1, 2, 3]);
  assert.deepEqual(batches[1].commands[0].p, { emit: 'counterweightCircuit:presentationReady', payload: receipt });
  assert.equal(batches[2].commands[0].p.d.type, 'keyup');
  assert.equal(f.posts.some(p => p.kind === 'clockAck'), false, 'only received worker frames may be acknowledged');

});

test('native focus loss releases the advancing worker without waiting on an older press', t => {
  const f = fixture(t);
  laneDomEvent({ type: 'keydown', code: 'KeyW', pressed: true });
  const press = f.commands()[0];
  assert.equal(press.timeScale, 1);

  // Foreground occlusion retains the worker clock and raises the focus hold before releasing
  // the input owner. The worker has not acknowledged the last presented press yet.
  syncFocusLossHold(f.state, true);
  assert.equal(f.state.timeScale, 0);
  const postedBeforeBlur = f.commands().length;
  laneDomEvent({ type: 'blur' });

  assert.equal(f.commands().length, postedBeforeBlur + 1, 'blur must ship while an older press is still outstanding');
  const blur = f.commands().at(-1);
  assert.equal(blur.timeScale, 0);
  assert.equal(blur.commands.find(command => command.t === 'dom')?.p.d.type, 'blur');
});

test('new live sends never renew a silent worker watchdog', t => {
  const f = timedFixture(t);
  laneDomEvent({ type: 'keydown', code: 'KeyW' });
  for (let i = 0; i < 49; i++) {
    f.dispatch();
    laneDomEvent({ type: 'keyup', code: 'KeyW' });
  }
  assert.equal(f.lane.runner.isClosed(), false);
  f.dispatch(); f.runDue(0);
  assert.equal(f.lane.runner.isClosed(), true);
  assert.match(f.lane.getDiagnostics().error, /clock command stalled >5000ms.*commandSequence 1/);
});

test('clock commands send the time-effects snapshot only when it changes, across hold and release', t => {
  const f = fixture(t);
  const effects = createTimeEffects(f.state);
  laneDomEvent({ type: 'keydown', code: 'KeyW' });
  laneDomEvent({ type: 'keyup', code: 'KeyW' });
  effects.set('test:hold', { scale: 0 });
  assert.equal(f.state.timeScale, 0);
  effects.clear('test:hold');
  assert.equal(f.state.timeScale, 1);
  laneDomEvent({ type: 'keydown', code: 'KeyW' });
  laneDomEvent({ type: 'keyup', code: 'KeyW' });

  const batches = f.commands();
  assert.equal(batches.length, 5);
  assert.deepEqual(batches[0].timeEffectsSnapshot?.requests, {}, 'first snapshot is never suppressed');
  assert.equal(batches[1].timeEffectsSnapshot, undefined, 'unchanged snapshot is not resent');
  assert.deepEqual(batches[2].timeEffectsSnapshot?.requests, { 'test:hold': { scale: 0 } });
  assert.equal(batches[2].commands.some(command => command.t === 'timeEffects'), true,
    'the effects command itself still posts');
  assert.deepEqual(batches[3].timeEffectsSnapshot?.requests, {}, 'release sends the cleared snapshot');
  assert.equal(batches[3].commands.some(command => command.t === 'timeEffects'), true);
  assert.equal(batches[4].timeEffectsSnapshot, undefined);
});
