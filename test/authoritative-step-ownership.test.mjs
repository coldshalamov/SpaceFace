import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { localFaults, resetFaults } from '../src/core/faultLog.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { voiceArbiter } from '../src/ui/voiceArbiter.js';

test('worker runtime reports gameplay and keepalive while publishing input at its authored boundary', () => {
  const order = [];
  const bus = createBus();
  for (const name of ['beginSpawnedBatchWindow', 'endSpawnedBatchWindow', 'beginStep']) {
    const original = bus[name];
    bus[name] = (...args) => {
      order.push(name);
      return original(...args);
    };
  }
  const activity = { wallMs: 18 };
  const runtime = createAuthoritativeRuntime({
    stepMode: 'worker',
    bus,
    systems: [
      {
        name: 'input',
        update(dt, state) {
          assert.equal(dt, SIM_DT);
          assert.equal(state.tick, 1);
          order.push('input');
        },
        inputActivityStamp: () => activity,
      },
      {
        name: 'testOwner',
        drainTick() { order.push('drain'); },
        update() { order.push('owner'); },
      },
    ],
  });
  const { state } = runtime;
  const boundary = {
    publishInputCommand(input, tick, stamp) {
      assert.equal(input, state.input);
      assert.equal(stamp, activity);
      order.push(`input:${tick}`);
    },
  };
  assert.deepEqual(runtime.debugSystemNames(), ['testOwner']);
  assert.equal(runtime.step(SIM_DT, boundary), 'gameplay');
  assert.deepEqual(order.splice(0), [
    'beginSpawnedBatchWindow', 'input', 'input:1', 'drain', 'owner', 'endSpawnedBatchWindow',
  ]);

  state.ui.screenStack = ['pause'];
  const elapsed = state.simTime;
  assert.equal(runtime.step(SIM_DT, boundary), 'keepalive');
  assert.equal(state.tick, 2);
  assert.equal(state.simTime, elapsed);
  assert.deepEqual(order, ['beginSpawnedBatchWindow', 'input', 'input:2', 'endSpawnedBatchWindow']);
  runtime.dispose();
});

test('a system that only records or announces cannot end the run; a gameplay system still does', () => {
  resetFaults();
  let broken = true;
  const ran = { killcamRecorder: 0, testOwner: 0, later: 0 };
  const run = (name) => createAuthoritativeRuntime({
    stepMode: 'worker',
    bus: createBus(),
    systems: [
      { name: 'input', update() {} },
      { name, update() { ran[name]++; if (broken) throw new Error('no such ship'); } },
      { name: 'laterOwner', update() { ran.later++; } },
    ],
  });
  const optional = run('killcamRecorder');
  const muted = console.error;
  console.error = () => {};
  try {
    for (let i = 0; i < 3; i++) assert.equal(optional.step(SIM_DT), 'gameplay');
  } finally { console.error = muted; }
  assert.equal(ran.later, 3, 'the systems behind it still take their turns');
  assert.equal(optional.state.tick, 3);
  const [fault] = localFaults();
  assert.equal(fault.count, 3);
  assert.match(fault.site, /killcamRecorder/);
  assert.match(fault.message, /no such ship/);
  broken = false;
  optional.step(SIM_DT);
  assert.equal(ran.killcamRecorder, 4, 'a passing fault heals itself');
  assert.equal(localFaults()[0].count, 3);
  optional.dispose();

  broken = true;
  const vital = run('testOwner');
  assert.throws(() => vital.step(SIM_DT), /no such ship/);
  assert.equal(ran.later, 4, 'nothing runs behind a failed gameplay update');
  vital.dispose();
  resetFaults();
});

test('a voice arbiter that keeps failing lets go of the line on screen and does not hoard new ones', () => {
  const bus = createBus();
  const heard = [];
  for (const name of ['voice:surface', 'voice:clear']) bus.on(name, (p) => heard.push(`${name} ${p.id}`));
  const runtime = createAuthoritativeRuntime({
    stepMode: 'worker', bus, systems: [{ name: 'input', update() {} }, voiceArbiter],
  });
  const { voice } = runtime.getHelpers();
  const arbiter = runtime.getSystem('voiceArbiter');
  const muted = console.error;
  console.error = () => {};
  try {
    voice.say('info', 'Dock is open', { id: 'dock' });
    runtime.step(SIM_DT);
    assert.deepEqual(heard, ['voice:surface dock']);
    arbiter._policy = () => { throw new Error('no such ship'); };
    for (let i = 0; i < 5; i++) {
      voice.say('info', `Line ${i}`, { id: `line-${i}` });
      runtime.step(SIM_DT);
    }
    assert.deepEqual(heard, ['voice:surface dock', 'voice:clear dock']);
    assert.equal(arbiter.queue.size, 0);
    delete arbiter._policy;
    voice.say('info', 'Back again', { id: 'back' });
    runtime.step(SIM_DT);
    assert.equal(heard.at(-1), 'voice:surface back');
  } finally {
    console.error = muted;
    runtime.dispose();
    resetFaults();
  }
});

test('focused headless simulation retains its public state return and holds its clock during a freeze', () => {
  const sim = createSimulation();
  const { state } = sim;
  state.ui.screenStack = ['pause'];
  const tick = state.tick;
  const elapsed = state.simTime;
  assert.equal(sim.step(SIM_DT), state);
  assert.equal(state.tick, tick);
  assert.equal(state.simTime, elapsed);
  sim.dispose();
});
