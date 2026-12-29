import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { syncFocusLossHold } from '../src/core/focusLossHold.js';
import { createLoadSession } from '../src/core/loadSession.js';
import { createRunTransitionGuard } from '../src/core/runTransitionGuard.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { laneDomEvent, laneRpc, laneSetMode, uninstallSimCommandSink } from '../src/core/simLaneCommands.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { createLaneProgressPublisher } from '../src/runtime/laneSimulationService.js';
import { createSimTestHost } from '../src/testing/simTestHost.js';
import { createTimeEffects } from '../src/core/timeEffects.js';
import { COMBAT_DRAW_PACKET_SCHEMA } from '../src/runtime/combatDrawPacket.js';
import { createLeanWorkerHarness, pumpLane } from '../scripts/test-kit/leanWorkerHarness.mjs';
import { installGameStartRecovery } from '../src/core/gameStartRecovery.js';

function fixture(t, mode = 'flight', sab = false, { replacementBinds = false } = {}) {
  const posts = [], bus = createBus(), handlers = [];
  const guard = createRunTransitionGuard();
  const state = { mode, render: {}, entities: new Map(), entityList: [], settings: { controls: { mouse: {} } },
    meta: { seed: 4242 }, input: {}, ui: { screenStack: [] }, tick: 0, simTime: 0,
    accumulator: 0, timeScale: mode === 'paused' ? 0 : 1 };
  const lane = createSimLaneRuntime({ state, bus, registry: {},
    helpers: {
      resolveLoadIntent: () => ({ seed: 4242, settings: state.settings }),
      reserveWorkerContinueTransition(identity) {
        // The staged replacement lane refuses its bind here, as on a page with no write-lease word,
        // so Continue takes the in-place route on the lane under test (d6502b20d6).
        if (!replacementBinds && identity.attemptId !== posts[0].attemptId) throw new Error('candidate bind refused');
        const token = guard.begin('load');
        state.render.admissionRunGeneration = token.generation;
        return token.generation;
      },
    },
    flags: { lane: 'worker', warnings: [], sab }, clockMode: 'worker-local',
    // The replacement worker's init carries a pose port, so the copy has to honour the transfer list.
    channelFactory: () => ({ post: (message, transfer = []) => posts.push(structuredClone(message, { transfer })),
      onMessage: handler => { handlers.push(handler); }, terminate() {} }),
  });
  const receive = handlers[0];
  t.after(() => lane.close());
  const worker = createLeanWorkerHarness({ init: posts[0], host: null });
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: worker.ready, combatDrawPackets: COMBAT_DRAW_PACKET_SCHEMA });
  lane.runner.setClockActive(true);
  const commands = () => posts.filter(p => p.kind === 'clockCommand');
  return { state, bus, lane, posts, commands, receive, handlers,
    pong(progress) {
      const ping = posts.at(-1);
      assert.equal(ping.kind, 'lanePing');
      receive({ kind: 'lanePong', id: ping.id, progress });
    },
    reply(fields = {}) {
      // The worker stamps its identity on save receipts and RPC replies; the channel drops any other.
      const native = { attemptId: posts[0].attemptId, incarnation: posts[0].incarnation };
      const events = fields.events?.map(ev => ({ ...ev, p: { ...ev.p, ...native } }));
      const rpcAcks = fields.rpcAcks?.map(ack => (ack.nativeReceipt ? { ...ack, nativeReceipt: native } : ack));
      worker.publish({ commandSequence: commands().at(-1)?.commandSequence, stateTick: 0, ...fields,
        ...(events && { events }), ...(rpcAcks && { rpcAcks }) }, { deliver: receive });
      pumpLane(lane, 8); // replies and events cross in the shared ring and apply at the frame drain
    },
  };
}

function timedFixture(t, sab = false, options = {}) {
  let clock = 0;
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'performance');
  Object.defineProperty(globalThis, 'performance', { configurable: true, value: { now: () => clock } });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  t.after(() => {
    if (descriptor) Object.defineProperty(globalThis, 'performance', descriptor);
    else delete globalThis.performance;
  });
  const f = fixture(t, 'flight', sab, options);
  return { ...f,
    heartbeatFor(ms) {
      for (const end = clock + ms; clock < end;) {
        clock += 100;
        t.mock.timers.tick(100);
        f.lane.runner.heartbeat(clock);
      }
    },
    dispatch(ms = 100) { clock += ms; t.mock.timers.tick(ms); },
  };
}

for (const sab of [false, true]) {
  test(`Launch completes after a silent 15 s native wait (${sab ? 'progress word' : 'progress messages'})`, async t => {
    const stages = [];
    const waiting = Promise.withResolvers();
    const native = Promise.withResolvers();
    const publisher = createLaneProgressPublisher(() => performance.now(), msg => {
      // The shared sample can arrive before the message declaring its budget.
      if (sab && msg.budgetMs) f.dispatch(250);
      f.receive(msg);
      if (msg.budgetMs) waiting.resolve(msg);
    });
    const host = await createSimTestHost({ boot: null, hostOptions: {
      onOperationSlice(slice) {
        if (slice?.name) stages.push(slice); // a settled RPC also reports a bare receipt
        publisher.complete(slice);
      },
    } });
    t.after(() => host.dispose());
    host.registry.get('physics')._sg02OwnerFactory = async options => {
      await native.promise;
      return createSg02DynamicBodyOwner(options);
    };
    const f = timedFixture(t, sab);
    publisher.bind(f.posts[0].progressWord);
    f.lane.runner.setClockActive(false);
    // Hold a menu command open so a short RPC and Launch ship together.
    if (sab) laneDomEvent({ type: 'keydown', code: 'KeyW' });
    const short = sab && laneRpc('noop', {});
    const launch = laneRpc('newGameBoot', { launchGeneration: 1, opts: { seed: 47 } });
    if (sab) f.reply();
    const { commands } = f.commands().at(-1);
    uninstallSimCommandSink(); // Run the worker half in this realm.
    const reply = host.lane.tick({ tick: 1, steps: 0, commands });
    const wait = await Promise.race([waiting.promise, reply]);
    assert.equal(wait.budgetMs, 20_000);
    assert.equal(wait.rpcId, commands.find(c => c.p.op === 'newGameBoot').p.id);
    assert.equal(f.lane.getDiagnostics().supervisor.operationId, wait.rpcId);
    assert.ok(stages.some(s => s.name === 'run-reset'));
    assert.ok(stages.some(s => s.name === 'scene-built'));
    f.dispatch(10_000);
    const ping = f.posts.at(-1);
    if (ping.kind === 'lanePing') f.receive(publisher.pong(ping.id));
    f.dispatch(sab ? 4_750 : 5_000);
    assert.equal(f.lane.runner.isClosed(), false);
    assert.equal(f.posts.some(p => p.kind === 'lanePing'), false);
    native.resolve();
    const { rpcAcks } = await reply;
    assert.equal(rpcAcks[0].ok, true, rpcAcks[0].reason);
    assert.ok(stages.some(s => s.name === 'roster-chunk'));
    assert.equal(stages.at(-1).name, 'physics-prepared');
    assert.ok(stages.every((s, i) => s.stage === i + 1 && s.rpcId === wait.rpcId));
    f.reply({ rpcAcks });
    if (sab) assert.equal((await short).ok, true);
    assert.equal((await launch).result.publication.launchGeneration, 1);
  });

  test(`F9 progresses for 45 seconds, then holds for picture admission (${sab ? 'progress word' : 'progress messages'})`, t => {
    const f = timedFixture(t, sab);
    f.bus.emit('game:load', { slot: 'quick' });
    const { continueAdmission } = f.commands()[0].commands[0].p.payload;
    assert.equal(f.lane.getDiagnostics().supervisor.operationId, continueAdmission);
    f.reply();
    for (let progress = 1; progress <= 9; progress++) {
      f.dispatch(5000);
      if (sab) Atomics.store(f.posts[0].progressWord, 0, progress);
      else f.receive({ kind: 'laneProgress', progress });
    }
    f.dispatch(250);
    assert.equal(f.lane.getDiagnostics().supervisor.progress, 9);
    f.reply({ events: [{ t: 'save:restoreCommitted', p: { slot: 'quick', continueAdmission,
      restoredMotion: { pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, tick: 0, simTime: 0 } } }] });
    assert.equal(f.lane.getDiagnostics().supervisor.phase, 'held');
    f.heartbeatFor(15000);
    assert.equal(f.lane.runner.isClosed(), false);
    assert.equal(f.posts.some(p => p.kind === 'lanePing'), false);
  });
}

test('Continue gives SG-02 its 60 s timeout and a lost reply gets only one second of grace', async t => {
  const waiting = Promise.withResolvers();
  let disconnected = false;
  const publisher = createLaneProgressPublisher(() => performance.now(), msg => {
    if (!disconnected) f.receive(msg);
    if (msg.budgetMs) waiting.resolve(msg);
  });
  const host = await createSimTestHost({ boot: null, hostOptions: { onOperationSlice: publisher.complete } });
  t.after(() => host.dispose());
  const physics = host.registry.get('physics');
  physics._sg02OwnerFactory = () => new Promise(() => {});
  const f = timedFixture(t);
  f.lane.runner.setClockActive(false);
  const rejected = assert.rejects(laneRpc('physicsPrep', { backend: 'rapier-dynamic' }), /RPC physicsPrep.*60000ms/);
  const { commands } = f.commands().at(-1);
  uninstallSimCommandSink();
  const reply = host.lane.tick({ tick: 1, steps: 0, commands });
  let settled = false;
  reply.then(() => { settled = true; });
  const wait = await Promise.race([waiting.promise, reply]);
  assert.equal(wait.budgetMs, 60_000);
  f.dispatch(59_999);
  assert.equal(f.posts.some(p => p.kind === 'lanePing'), false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(settled, false);
  disconnected = true;
  f.dispatch(1);
  assert.equal(f.posts.at(-1).kind, 'lanePing');
  assert.equal((await reply).rpcAcks[0].ok, false);
  assert.equal(physics._diag.sg02InitTimedOut, true);
  f.dispatch(999);
  assert.equal(f.lane.runner.isClosed(), false);
  f.dispatch(1);
  await rejected;
});

test('unrelated receipts and command ACKs do not discharge F9 or renew progress', t => {
  const f = timedFixture(t);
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
  assert.equal(f.lane.getDiagnostics().supervisor.phase, 'operation');
  f.heartbeatFor(3900);
  assert.equal(f.posts.some(p => p.kind === 'lanePing'), false);
  f.dispatch(100);
  f.pong(0);
  assert.match(f.lane.getDiagnostics().error, /restore made no progress for 10000ms/);
});

test('a stalled restore fails after one deadline plus ping even with unacknowledged input', t => {
  const f = timedFixture(t);
  installGameStartRecovery(f.bus);
  const failures = [];
  f.bus.on('game:startFailed', event => failures.push(event));
  laneDomEvent({ type: 'keydown', code: 'KeyW' });
  f.bus.emit('game:load', { slot: '2' });
  f.heartbeatFor(6000);
  f.lane.runner.setClockActive(false);
  f.dispatch(3999);
  assert.equal(f.posts.some(p => p.kind === 'lanePing'), false);
  f.dispatch(1);
  assert.equal(f.posts.at(-1).kind, 'lanePing');
  f.dispatch(999);
  assert.equal(f.lane.runner.isClosed(), false);
  f.dispatch(1);
  assert.equal(failures.length, 1);
  assert.match(failures[0].error, /restore made no progress for 10000ms/);
});

test('a rejected load, deferred restore exception or exit to menu retires its timeout', t => {
  const f = timedFixture(t);
  f.bus.emit('game:load', { slot: '1' });
  const { continueAdmission } = f.commands().at(-1).commands[0].p.payload;
  f.reply({ events: [{ t: 'save:error', p: { slot: '1', reason: 'read_failed', continueAdmission } }] });
  f.dispatch(31000);
  assert.equal(f.lane.runner.isClosed(), false);
  f.bus.emit('game:load', { slot: 'quick' });
  const retry = f.commands().at(-1).commands[0].p.payload;
  f.reply({ events: [{ t: 'save:error', p: { slot: 'quick', continueAdmission: retry.continueAdmission,
    reason: 'load_failed', error: 'restore threw' } }] });
  assert.equal(f.lane.getDiagnostics().supervisor.phase, 'held');
  f.dispatch(31000);
  assert.equal(f.lane.runner.isClosed(), false);
  f.bus.emit('game:load', { slot: 'auto' });
  f.bus.emit('game:exitToMenu');
  f.reply();
  f.dispatch(31000);
  assert.equal(f.lane.runner.isClosed(), false);
});

// The player's ordinary Continue goes to a fresh replacement worker while the old world is frozen.
for (const { name, ready, waitMs, error } of [
  { name: 'never starts', ready: false, waitMs: 180_000, error: /took too long to start/ },
  { name: 'starts and then stalls on the restore', ready: true, waitMs: 10_000, error: /made no progress for 10000ms/ },
]) {
  test(`a Continue whose replacement worker ${name} ends in the load error, not a held screen`, t => {
    const f = timedFixture(t, false, { replacementBinds: true });
    installGameStartRecovery(f.bus);
    const failures = [];
    f.bus.on('game:startFailed', event => failures.push(event));
    const before = f.posts.length;
    f.bus.emit('game:load', { slot: 'quick' });
    const admission = f.state.render.continueAdmission;
    assert.notEqual(admission.attemptId, f.posts[0].attemptId, 'the press took the replacement worker');
    const init = f.posts.slice(before).find(p => p.attemptId === admission.attemptId && p.seq !== undefined);
    assert.ok(init, 'the replacement worker was told to start');
    if (ready) {
      const worker = createLeanWorkerHarness({ init, host: null });
      f.handlers.at(-1)({ kind: 'ready', seq: init.seq, leanTransport: worker.ready,
        combatDrawPackets: COMBAT_DRAW_PACKET_SCHEMA });
    }
    f.dispatch(waitMs - 1);
    assert.equal(failures.length, 0, 'still inside its allowance');
    f.dispatch(1);
    f.dispatch(1000);
    assert.equal(failures.length, 1);
    assert.match(failures[0].error, error);
  });
}

test('Continue waiting behind a silent menu command gets a deadline before dispatch', t => {
  const f = timedFixture(t);
  f.lane.runner.setClockActive(false);
  laneDomEvent({ type: 'keydown', code: 'KeyW' });
  f.bus.emit('game:load', { slot: 'quick' });
  assert.equal(f.commands().length, 1);
  assert.equal(f.lane.getDiagnostics().supervisor.phase, 'operation');
  f.dispatch(10000);
  f.pong(0);
  assert.match(f.lane.getDiagnostics().error, /queued restore/);
});

test('a queued RPC gets its own reply deadline when it ships', async t => {
  const f = timedFixture(t);
  f.lane.runner.setClockActive(false);
  const first = laneRpc('noop', {});
  const second = laneRpc('physicsPrep', {});
  assert.equal(f.commands().length, 1);
  f.dispatch(9000);
  f.reply({ rpcAcks: [{ id: f.commands()[0].commands[0].p.id, ok: true, result: { ok: true, result: true } }] });
  await first;
  assert.equal(f.commands().length, 2);
  f.dispatch(9999);
  assert.equal(f.lane.runner.isClosed(), false);
  f.reply(); // A command watermark cannot substitute for the missing RPC result.
  f.dispatch(1);
  f.pong(0);
  await assert.rejects(second, /RPC physicsPrep.*10000ms/);
});

test('a paused lane owes no steps, but a posted restore still owes real progress', t => {
  const f = timedFixture(t);
  f.state.mode = 'paused';
  f.lane.runner.heartbeat();
  f.dispatch(20000);
  assert.equal(f.lane.getDiagnostics().supervisor.phase, 'held');
  f.bus.emit('game:load', { slot: 'quick' });
  f.receive({ kind: 'laneProgress', progress: 7 });
  f.dispatch(9000);
  f.receive({ kind: 'laneProgress', progress: 7 });
  f.dispatch(1000);
  f.pong(7);
  assert.equal(f.lane.runner.isClosed(), true);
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
  f.heartbeatFor(14000);
  assert.equal(f.lane.runner.isClosed(), false);
  session.abort();
  f.lane.runner.heartbeat();
  f.dispatch(10000);
  f.pong(0);
  assert.match(f.lane.getDiagnostics().error, /flight made no progress/);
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
  for (let i = 0; i < 99; i++) {
    f.dispatch();
    laneDomEvent({ type: 'keyup', code: 'KeyW' });
  }
  assert.equal(f.lane.runner.isClosed(), false);
  f.dispatch();
  f.pong(0);
  assert.equal(f.lane.runner.isClosed(), true);
  assert.match(f.lane.getDiagnostics().error, /flight made no progress/);
});

test('veil warm-up skips busy frames and leaves no step debt at reveal', t => {
  const f = fixture(t);
  f.state.render.loadSession = { veil: { holdsSim: true } };
  const runner = f.lane.runner;
  runner.setClockActive(false);
  assert.equal(runner.stepOnce(), true);
  const effects = createTimeEffects(f.state);
  effects.set('test:slow', { scale: 0.5 });
  for (let frame = 0; frame < 6; frame++) assert.equal(runner.stepOnce(), false);
  f.state.render.loadSession.veil.holdsSim = false;
  runner.setClockActive(true);
  f.reply();
  assert.deepEqual(f.commands().map(m => m.steps).filter(Boolean), [1]);
  assert.ok(f.commands().some(m => m.commands.some(c => c.t === 'timeEffects')));
});

test('clock commands send the time-effects snapshot only when it changes, across hold and release', t => {
  const f = fixture(t);
  const effects = createTimeEffects(f.state);
  laneDomEvent({ type: 'keydown', code: 'KeyW' });
  laneDomEvent({ type: 'keyup', code: 'KeyW' });
  effects.set('test:hold', { scale: 0 });
  assert.equal(f.state.timeScale, 0);
  assert.equal(f.commands().length, 3, 'the hold must stop the clock despite unacknowledged keys');
  effects.clear('test:hold');
  assert.equal(f.state.timeScale, 1);
  assert.equal(f.commands().length, 4, 'resume must reach the worker before another key, frame or ACK');
  laneDomEvent({ type: 'keydown', code: 'KeyW' });
  laneDomEvent({ type: 'keyup', code: 'KeyW' });

  const batches = f.commands();
  assert.equal(batches.length, 6);
  assert.deepEqual(batches.map(batch => batch.timeScale), [1, 1, 0, 1, 1, 1]);
  assert.deepEqual(batches[0].timeEffectsSnapshot?.requests, {}, 'first snapshot is never suppressed');
  assert.equal(batches[1].timeEffectsSnapshot, undefined, 'unchanged snapshot is not resent');
  assert.deepEqual(batches[2].timeEffectsSnapshot?.requests, { 'test:hold': { scale: 0 } });
  assert.equal(batches[2].commands.some(command => command.t === 'timeEffects'), true,
    'the effects command itself still posts');
  assert.deepEqual(batches[3].timeEffectsSnapshot?.requests, {}, 'release sends the cleared snapshot');
  assert.equal(batches[3].commands.some(command => command.t === 'timeEffects'), true);
  assert.equal(batches[4].timeEffectsSnapshot, undefined);
  assert.equal(batches[5].timeEffectsSnapshot, undefined);
  assert.deepEqual(batches.slice(4).map(batch => batch.commands[0].p.d.type), ['keydown', 'keyup']);
});

test('pause and resume reach the worker before the mode mirror or clock reply catches up', t => {
  const f = fixture(t);
  const effects = createTimeEffects(f.state);
  effects.set('ui:pausing-screen', { scale: 0 });
  laneSetMode(f.state, f.bus, 'paused');
  const modes = () => f.commands().flatMap(m => m.commands.map(c => c.p?.mode).filter(Boolean));
  assert.deepEqual(modes(), ['paused']);
  f.state.mode = 'paused';
  laneDomEvent({ type: 'blur' });
  assert.equal(f.commands().at(-1).commands.at(-1).p.d?.type, 'blur');
  laneSetMode(f.state, f.bus, 'flight');
  effects.clear('ui:pausing-screen');
  assert.deepEqual(modes(), ['paused', 'flight']);
  assert.equal(f.commands().at(-1).timeScale, 1);
  assert.equal(f.state.mode, 'paused', 'only the worker changes the mirrored mode');
});

test('first picture release wakes flight immediately, but never lifts a concurrent hold', async t => {
  const { holdOpeningPresentationUntilPaint } = await import('../src/render/pipelineReadiness.js');
  const f = fixture(t);
  const effects = createTimeEffects(f.state);
  const render = f.state.render;
  render.worldSubmittedFrames = 0;
  holdOpeningPresentationUntilPaint(f.state, effects);
  assert.equal(render.releaseOpeningPresentationHold(), false, 'no submitted frame');
  render.worldSubmittedFrames++;
  assert.equal(render.releaseOpeningPresentationHold(), true);
  assert.deepEqual(f.commands().map(batch => batch.timeScale), [0, 1]);

  holdOpeningPresentationUntilPaint(f.state, effects);
  effects.set('ui:pause', { scale: 0 });
  render.worldSubmittedFrames++;
  assert.equal(render.releaseOpeningPresentationHold(), true);
  assert.equal(f.state.timeScale, 0);
  assert.equal(f.commands().length, 3, 'while held, unchanged pacing still waits on the outstanding batch');
  effects.clear('ui:pause');
  const batches = f.commands();
  assert.deepEqual(batches.map(batch => batch.timeScale), [0, 1, 0, 1]);
  assert.deepEqual(batches.at(-1).timeEffectsSnapshot.requests, {});
  assert.equal(f.posts.some(msg => msg.kind === 'clockAck'), false);
});

for (const warm of [true, false]) {
  test(`freeze recorder times ${warm ? 'a veil warm step' : 'resumed flight'} from when work is due`, t => {
    const f = timedFixture(t);
    const runner = f.lane.runner;
    runner.prepareWithoutAdvance();
    f.reply({ clockDiagnostics: { active: false, scale: 1, steps: 0 } });
    f.state.render.loadSession = { veil: { holdsSim: true } };
    runner.setClockActive(false);
    f.dispatch(1000);
    f.dispatch(115);
    if (warm) {
      assert.equal(runner.stepOnce(), true);
      assert.equal(f.commands().at(-1).steps, 1);
    } else {
      f.state.render.loadSession.veil.holdsSim = false;
      runner.setClockActive(true);
    }
    assert.equal(runner.readWorldRun().expectsProgress, true);
    f.dispatch(135);
    assert.equal(f.lane.getDiagnostics().freezeEpisodes.length, 0, 'time behind the veil is not a stalled command');
    if (!warm) laneDomEvent({ type: 'keydown', code: 'KeyW' });
    runner.heartbeat();
    f.dispatch(250);
    const episode = f.lane.getDiagnostics().freezeEpisodes.at(-1);
    assert.equal(episode?.gapAtOpenMs, 385, 'silence beyond 350 ms is still reported');
    assert.equal(episode.snapshot.clockRequested, !warm);
    if (warm) assert.equal(episode.snapshot.commandInFlightWallMs, 385);
  });
}

test('a hold cannot hide a step between two unacknowledged commands', t => {
  const f = fixture(t);
  const { runner } = f.lane;
  laneDomEvent({ type: 'keydown', code: 'KeyW' });
  const press = f.commands().at(-1);
  runner.stepOnce();
  const step = f.commands().at(-1);
  assert.equal(step.steps, 1);
  createTimeEffects(f.state).set('ui:pausing-screen', { scale: 0 });
  assert.ok(f.commands().at(-1).commandSequence > step.commandSequence);
  f.reply({ commandSequence: press.commandSequence });
  assert.equal(runner.readWorldRun().expectsProgress, true);
  f.reply({ commandSequence: step.commandSequence });
  assert.equal(runner.readWorldRun().expectsProgress, false);
  assert.equal(f.lane.getDiagnostics().workerClockCommandInFlight, true);
});

test('a worker still silent after resume reports the oldest hold and the newer release', t => {
  const f = timedFixture(t);
  const effects = createTimeEffects(f.state);
  f.lane.runner.prepareWithoutAdvance(); // send the initial UI state before the last worker reply
  f.reply({ clockDiagnostics: { active: false, scale: 0, steps: 0 } });
  effects.set('runtime:first-picture', { scale: 0 });
  effects.clear('runtime:first-picture');
  f.dispatch(513);
  const episode = f.lane.getDiagnostics().freezeEpisodes.at(-1);
  assert.ok(episode, 'a genuine gap after the hold lifts still opens a freeze episode');
  const snapshot = episode.snapshot;
  assert.deepEqual(snapshot.commandInFlightOps, ['timeEffects']);
  assert.equal(snapshot.clockRequested, true);
  assert.equal(snapshot.lastReportedActive, false);
  assert.equal(snapshot.lastReportedScale, 0);
  assert.equal(snapshot.commandInFlightScale, 0);
  assert.equal(snapshot.latestCommandScale, 1);
  assert.equal(snapshot.queuedCommands, 0);
});

test('pause, modal, docking, loading, visibility and recovery holds disarm the supervisor until resume', t => {
  const f = timedFixture(t);
  const phase = () => f.lane.getDiagnostics().supervisor.phase;
  const worldRun = () => f.lane.getDiagnostics().worldRun;
  assert.equal(phase(), 'running');
  assert.equal(worldRun().state, 'running');

  f.state.mode = 'paused';
  f.state.timeScale = 0;
  f.lane.runner.heartbeat();
  assert.equal(phase(), 'held');
  assert.equal(worldRun().state, 'paused');
  f.dispatch(15000);
  assert.equal(f.posts.some(p => p.kind === 'lanePing'), false, 'pause never pings the worker');
  assert.equal(f.lane.runner.isClosed(), false, 'pause is never a worker failure');
  f.state.mode = 'flight';
  f.state.timeScale = 1;
  f.lane.runner.heartbeat();
  assert.equal(phase(), 'running');
  assert.equal(worldRun().state, 'running');

  const holds = [
    ['modal screen', () => f.state.ui.screenStack.push('map'),
      () => f.state.ui.screenStack.pop(), 'held', 'modal'],
    ['docking', () => { f.state.ui.docked = true; },
      () => { f.state.ui.docked = false; }, 'held', 'docking'],
    ['agent feedback', () => { f.state.ui.agentFeedbackActive = true; },
      () => { f.state.ui.agentFeedbackActive = false; }, 'held', 'agent-feedback'],
    ['loading veil', () => { f.state.render.loadSession = { veil: { holdsSim: true } }; },
      () => { delete f.state.render.loadSession; }, 'held', 'loading-veil'],
    ['sector shell', () => {
      const session = createLoadSession();
      session.armSectorAdmission(f.state, 1);
      f.state.render.loadSession = session;
    }, () => { f.state.render.loadSession.abort(); delete f.state.render.loadSession; }, 'held', 'sector-shell'],
    ['recovery', () => { f.state.render.contextRecovery = { simPaused: true }; },
      () => { delete f.state.render.contextRecovery; }, 'held', 'recovery'],
    ['visibility', () => f.lane.runner.setWorldRunOwners({ hidden: true, restoring: false }),
      () => f.lane.runner.setWorldRunOwners({ hidden: false, restoring: false }), 'held', 'visibility'],
  ];
  for (const [name, hold, release, expectedState, expectedReason] of holds) {
    f.dispatch(5000);
    hold();
    f.lane.runner.heartbeat();
    assert.equal(phase(), 'held', `${name} holds the supervisor`);
    assert.equal(worldRun().state, expectedState, `${name} world-run state`);
    assert.equal(worldRun().reason, expectedReason, `${name} world-run reason`);
    f.dispatch(20000);
    assert.equal(f.posts.some(p => p.kind === 'lanePing'), false, `${name} never pings`);
    assert.equal(f.lane.runner.isClosed(), false, `${name} never fails a live worker`);
    release();
    f.lane.runner.heartbeat();
    assert.equal(phase(), 'running', `${name} resumes the supervisor`);
  }

  f.dispatch(9000);
  assert.equal(f.posts.some(p => p.kind === 'lanePing'), false);
  f.receive({ kind: 'laneProgress', progress: 1 });
  f.dispatch(9000);
  assert.equal(f.posts.some(p => p.kind === 'lanePing'), false);
  assert.equal(f.lane.runner.isClosed(), false);
});

test('stale progress replies do not renew the supervisor; a fresh reply clears the ping', t => {
  const f = timedFixture(t);
  assert.equal(f.lane.getDiagnostics().supervisor.phase, 'running');
  f.dispatch(9999);
  assert.equal(f.posts.some(p => p.kind === 'lanePing'), false);
  f.receive({ kind: 'laneProgress', progress: 0 });
  f.dispatch(1);
  assert.equal(f.posts.at(-1).kind, 'lanePing', 'a duplicate progress message does not extend the deadline');
  const ping = f.posts.at(-1);
  f.dispatch(999);
  assert.equal(f.lane.runner.isClosed(), false);
  f.receive({ kind: 'laneProgress', progress: 1 });
  assert.equal(f.lane.getDiagnostics().supervisor.progress, 1);
  assert.equal(f.lane.getDiagnostics().supervisor.ping, null);
  f.dispatch(9999);
  assert.equal(f.posts.filter(p => p.kind === 'lanePing').length, 1, 'fresh progress re-armed one deadline');
  f.dispatch(1);
  const next = f.posts.at(-1);
  assert.equal(next.kind, 'lanePing');
  assert.notEqual(next.id, ping.id);
  f.receive({ kind: 'lanePong', id: next.id, progress: 2 });
  assert.equal(f.lane.runner.isClosed(), false, 'a fresh pong confirms progress without recovery');
  assert.equal(f.lane.getDiagnostics().supervisor.progress, 2);
  f.dispatch(9999);
  assert.equal(f.lane.runner.isClosed(), false);
});
