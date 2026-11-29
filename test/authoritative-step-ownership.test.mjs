import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';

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
    seedProcessMaps: false,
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
