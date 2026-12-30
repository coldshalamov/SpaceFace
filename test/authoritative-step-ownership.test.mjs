import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBus } from '../src/core/eventBus.js';
import { localFaults, resetFaults } from '../src/core/faultLog.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { createAuthoritativeRuntime } from '../src/runtime/createAuthoritativeRuntime.js';
import { masslineThreats } from '../src/systems/masslineThreats.js';
import { swarmJuice } from '../src/systems/swarmJuice.js';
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

for (const name of ['killcamRecorder', 'masslineThreats', 'combatOutcome', 'swarmJuice']) test(`${name} only records or announces, so it cannot end the run; a gameplay system still does`, () => {
  resetFaults();
  let broken = true;
  const ran = { [name]: 0, testOwner: 0, later: 0 };
  const run = (name) => createAuthoritativeRuntime({
    stepMode: 'worker',
    bus: createBus(),
    systems: [
      { name: 'input', update() {} },
      { name, update() { ran[name]++; if (broken) throw new Error('no such ship'); } },
      { name: 'laterOwner', update() { ran.later++; } },
    ],
  });
  const optional = run(name);
  let steps = 0; // an owner may not take a turn on every tick
  const muted = console.error;
  console.error = () => {};
  try {
    for (; ran[name] < 3 && steps < 60; steps++) assert.equal(optional.step(SIM_DT), 'gameplay');
  } finally { console.error = muted; }
  assert.equal(ran.later, steps, 'the systems behind it still take their turns');
  assert.equal(optional.state.tick, steps);
  const [fault] = localFaults();
  assert.equal(fault.count, 3);
  assert.ok(fault.site.includes(name));
  assert.match(fault.message, /no such ship/);
  broken = false;
  for (; ran[name] < 4 && steps < 60; steps++) optional.step(SIM_DT);
  assert.equal(ran[name], 4, 'a passing fault heals itself');
  assert.equal(localFaults()[0].count, 3);
  optional.dispose();

  broken = true;
  const vital = run('testOwner');
  assert.throws(() => vital.step(SIM_DT), /no such ship/);
  assert.equal(ran.later, steps, 'nothing runs behind a failed gameplay update');
  vital.dispose();
  resetFaults();
});

test('a Line warning and a kill word that fail come down, and what they had counted stays', () => {
  const runtime = createAuthoritativeRuntime({
    stepMode: 'worker', bus: createBus(), systems: [{ name: 'input', update() {} }, masslineThreats, swarmJuice],
  });
  const { state } = runtime;
  const muted = console.error;
  console.error = () => {};
  try {
    const juice = runtime.getSystem('swarmJuice');
    const threats = runtime.getSystem('masslineThreats');
    state.player.tether = { active: true, targetId: 9, strain: 0 };
    threats._latchedTargetId = 9;
    threats._warnedHostiles.add(4);
    const mirror = { active: true, threats: [{ kind: 'hostile-sweep' }], latest: { kind: 'hostile-sweep' }, sweepCommit: { x: 1, z: 2 } };
    state.player.masslineThreats = mirror;
    Object.defineProperty(state.player, 'masslineTelemetry', { configurable: true, get() { throw new Error('no such ship'); } });
    state.playerId = 1;
    state.entities.set(1, { id: 1, alive: true, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } });
    juice._waveKills = 7;
    juice._pendingWord = { tick: -1, payload: {} };
    juice._cueQueue.push({ at: 0, payload: {} });
    juice._flushKillWord = () => { throw new Error('no such word'); };
    runtime.step(SIM_DT);
    assert.deepEqual(mirror, { active: false, threats: [], latest: null, sweepCommit: null });
    assert.ok(threats._warnedHostiles.has(4), 'the same warning is not called again');
    assert.equal(juice._pendingWord, null);
    assert.equal(juice._cueQueue.length, 0);
    assert.equal(juice._waveKills, 7);
  } finally {
    console.error = muted;
    runtime.dispose();
    resetFaults();
  }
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
