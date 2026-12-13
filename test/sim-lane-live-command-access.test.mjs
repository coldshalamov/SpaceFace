import test from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { syncFocusLossHold } from '../src/core/focusLossHold.js';
import { createSimLaneRuntime } from '../src/core/simLaneMain.js';
import { laneDomEvent } from '../src/core/simLaneCommands.js';
import { createTimeEffects } from '../src/core/timeEffects.js';

function fixture(t, mode = 'flight') {
  const posts = [], bus = createBus();
  let receive;
  const state = { mode, entities: new Map(), entityList: [], settings: { controls: { mouse: {} } },
    meta: { seed: 4242 }, input: {}, ui: { screenStack: [] }, tick: 0, simTime: 0,
    accumulator: 0, timeScale: mode === 'paused' ? 0 : 1 };
  const lane = createSimLaneRuntime({ state, bus, registry: {},
    flags: { lane: 'worker', warnings: [], sab: false }, clockMode: 'worker-local',
    channelFactory: () => ({ post: message => posts.push(structuredClone(message)),
      onMessage: handler => { receive = handler; }, terminate() {} }),
  });
  t.after(() => lane.close());
  receive({ kind: 'ready', seq: posts[0].seq, leanTransport: { enabled: true, ringMode: 'spill', renderTable: false } });
  lane.runner.setClockActive(true);
  return { state, bus, lane, posts, commands: () => posts.filter(p => p.kind === 'clockCommand') };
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
  return { ...fixture(t),
    dispatch(ms = 100) { clock += ms; t.mock.timers.tick(ms); },
    unavailable(ms) { clock += ms; },
    runDue(ms = 100) { t.mock.timers.tick(ms); },
  };
}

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
