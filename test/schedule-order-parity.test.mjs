import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { partitionUpdateSystems, updateQueueForThisStep } from '../src/core/catchupPolicy.js';
import { createPerfCounters } from '../src/core/perfCounters.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { getSimStepProfiler } from '../src/core/simStepProfiler.js';
import {
  ALL_SIM_MODES, PRODUCTION_INIT_ORDER, PRODUCTION_UPDATE_ORDER, SYSTEM_ALIASES, SYSTEM_DECLARATIONS,
  canonicalSystemId, getDeclaredSystemClock, isWorkerLaneSystemId, systemRunsInMode,
  validateSystemBindings,
} from '../src/sim/schedule.js';

test('generation rejects duplicate owners, reordered init rows and aliases without one direct target', () => {
  const ids = [...PRODUCTION_INIT_ORDER];
  assert.throws(() => validateSystemBindings([...ids, 'core'], SYSTEM_ALIASES), /Duplicate system id/);
  assert.throws(() => validateSystemBindings(ids, [...SYSTEM_ALIASES, ['input', 'core']]), /duplicate system alias/);
  assert.throws(() => validateSystemBindings(ids, [...SYSTEM_ALIASES, ['pilot', 'flight']]), /Dangling system alias/);
  assert.throws(() => validateSystemBindings(ids, SYSTEM_ALIASES.slice(1)), /Missing or misdirected/);
  const [core, next] = SYSTEM_DECLARATIONS;
  const reordered = [{ ...next, initRank: core.initRank - 1 }, core];
  assert.throws(() => validateSystemBindings([next.id, core.id], [], reordered), /core must initialize first/);
  [ids[1], ids[2]] = [ids[2], ids[1]];
  assert.throws(() => validateSystemBindings(ids, SYSTEM_ALIASES), /init order/);
});

test('registry names inherit the schedule of their owner, including init-only bindings', () => {
  for (const [name, id] of SYSTEM_ALIASES) {
    assert.equal(canonicalSystemId(name), id);
    assert.equal(getDeclaredSystemClock(name), getDeclaredSystemClock(id));
    assert.ok(!PRODUCTION_INIT_ORDER.includes(name));
    assert.ok(!PRODUCTION_UPDATE_ORDER.includes(name));
  }
  assert.equal(getDeclaredSystemClock('flight'), 'table');
  assert.equal(getDeclaredSystemClock('moralTrap'), 'calendar');
  assert.equal(getDeclaredSystemClock('contractClauses'), null);
});

// The production queues as of 3aa90bbd67 ("filter inactive combat and venue passes":
// heroBeat left the update queue, volatileExposure thinned to a 15-tick cadence). The
// queue-compiler refactors after the old pin (54686d4c31, f183f3383b) preserve these
// hashes exactly — verified by cross-running old/new schedule against old/new
// catchupPolicy. One comma-separated list per tick; init and update order differ, and
// moving a calendar owner in the list can also change its phase.
// The orbital gallery and kinetic league then left the game. The Adventure hash below is the
// old queue with those two names filtered out, tick for tick; Swarm never ran them.
const flight = '52df7075e23e0d4d2bfe81eba930155efec2b58d8efa07d638d55ef4976cd665';
const before = {
  flight, shipbreakingYard: flight,
  swarm: '237fdca9e8cc52a5f5f7e99d61fa9c809a4bd5cf0c3c320aa8f9c5dca98fed0e',
};

for (const mode of ALL_SIM_MODES) {
  test(mode + ' keeps the previous production order and phases over 600 ticks', () => {
    const state = { mode, runtime: { profileId: 'production' } };
    const partitions = partitionUpdateSystems(PRODUCTION_UPDATE_ORDER.map(name => ({ name, update() {} })));
    const hash = createHash('sha256');
    for (state.tick = 1; state.tick <= 600; ++state.tick) {
      const queue = updateQueueForThisStep(partitions, state);
      // The light swarm's system joined after this pin. Without it the queue is the old one, tick for tick.
      hash.update(queue.map(s => s.name).filter(name => name !== 'battle').join(',') + '\n');
    }
    assert.equal(hash.digest('hex'), before[mode]);
  });
}

test('retail and profiled worker ticks publish input and drain before the same flight updates', t => {
  const profiler = getSimStepProfiler();
  t.after(() => {
    profiler.setEnabled(false);
    profiler.reset();
  });
  const names = PRODUCTION_UPDATE_ORDER.filter(isWorkerLaneSystemId);
  // The first tick admits every phase, including calendar owners.
  const updates = names.filter(name => name !== 'input' && systemRunsInMode(name, 'flight'));
  for (const enabled of [false, true]) {
    profiler.reset();
    profiler.setEnabled(enabled);
    const calls = [];
    const systems = names.map(name => ({ name, update() { calls.push(name); } }));
    systems.find(s => s.name === 'economy').drainTick = () => calls.push('drain');
    const sim = createSimulation({ systems, stepMode: 'worker', runtimeConfig: { profileId: 'production' } });
    t.after(() => sim.dispose());
    sim.state.mode = 'flight';
    sim.stepWithResult(SIM_DT, {
      beforeInputSample() { calls.push('sample'); },
      publishInputCommand(input, tick) {
        assert.equal(input, sim.state.input);
        assert.equal(tick, 1);
        calls.push('publish');
      },
    });
    assert.deepEqual(calls, ['sample', 'input', 'publish', 'drain', ...updates]);
    assert.deepEqual(profiler.lastTick().systems.map(row => row.id), enabled ? [
      'core.preStep', 'input', 'core.publishInputCommand', 'core.tickDrains', ...updates, 'core.lifetimeSweep',
    ] : []);
  }
});

test('headless invocation counts exclude idle probes and tick drains', t => {
  const tier1 = createPerfCounters();
  tier1.setEnabled(true);
  const calls = [];
  const systems = [{
    name: 'vaelLiens',
    drainTick() { calls.push('drain'); },
    hasWork(state) { calls.push('probe'); return state.tick === 2; },
    update() { calls.push('update'); },
  }];
  const sim = createSimulation({ systems, runtimeConfig: { profileId: 'production' } });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  sim.state.perfRuntime = { tier1 };
  sim.runTicks(2);
  assert.deepEqual(calls, ['drain', 'probe', 'drain', 'probe', 'update']);
  assert.deepEqual(tier1.snapshot().causes.systemInvocations, {
    'core.preStep': 2, 'core.lifetimeSweep': 2, vaelLiens: 1,
  });
});

test('idle admission is decided once per scheduled turn and travels to update, measured or ordinary', t => {
  const profiler = getSimStepProfiler();
  t.after(() => {
    profiler.setEnabled(false);
    profiler.reset();
  });
  const trace = (measured) => {
    profiler.setEnabled(measured);
    if (measured) profiler.reset();
    const calls = [];
    const systems = [{
      name: 'vaelLiens',
      hasWork(state) { calls.push(['probe', state.tick]); return state.tick % 2 === 0; },
      update(dt, state, scans, admitted) { calls.push(['update', state.tick, admitted]); },
    }];
    const sim = createSimulation({ systems, runtimeConfig: { profileId: 'production' } });
    try {
      sim.state.mode = 'flight';
      sim.runTicks(4);
    } finally { sim.dispose(); }
    return calls;
  };
  const ordinary = trace(false);
  const measured = trace(true);
  assert.deepEqual(ordinary, [
    ['probe', 1], ['probe', 2], ['update', 2, true],
    ['probe', 3], ['probe', 4], ['update', 4, true],
  ]);
  assert.deepEqual(measured, ordinary);
  assert.ok(profiler.lastTick().systems.some((row) => row.id === 'vaelLiens'),
    'measured tick still profiles the idle owner');
});

test('a frozen pause tick runs keepalive services only and makes no idle decisions', t => {
  const calls = [];
  const systems = [{
    name: 'vaelLiens',
    hasWork() { calls.push('probe'); return true; },
    update() { calls.push('update'); },
  }];
  const sim = createSimulation({ systems });
  t.after(() => sim.dispose());
  sim.state.mode = 'flight';
  sim.state.ui = { ...(sim.state.ui || {}), screenStack: ['pause'] };
  assert.equal(sim.stepWithResult(SIM_DT), 'keepalive');
  assert.deepEqual(calls, [], 'paused ticks neither probe nor update an idle owner');
  sim.state.ui.screenStack = [];
  assert.equal(sim.stepWithResult(SIM_DT), 'gameplay');
  assert.deepEqual(calls, ['probe', 'update']);
});

test('every production step queue visits each system at most once per tick', () => {
  for (const mode of ALL_SIM_MODES) {
    for (const catchup of [0, 1]) {
      const state = { mode, simCatchupIndex: catchup, runtime: { profileId: 'production' } };
      const partitions = partitionUpdateSystems(PRODUCTION_UPDATE_ORDER.map(name => ({ name, update() {} })));
      for (state.tick = 1; state.tick <= 120; ++state.tick) {
        const names = updateQueueForThisStep(partitions, state).map((s) => s.name);
        assert.equal(new Set(names).size, names.length, `${mode} catchup=${catchup} duplicate at tick ${state.tick}`);
        assert.equal(names.length, new Set(names).size, `${mode} visited a system twice at tick ${state.tick}`);
      }
    }
  }
});
