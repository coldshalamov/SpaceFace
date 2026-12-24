// X01 — step scheduling. The live route is: host init builds the update
// partitions once (partitionUpdateSystems), the authoritative stepper picks
// one pre-built queue of live dispatch rows per tick (updateQueueForThisStep),
// and liveFlightStep commits
// exactly one step per wake. These tests pin, with counts derived from the
// scheduling contract (not from the implementation):
//   - registration resolves each system's schedule facts once, and queue
//     selection over many ticks constructs nothing (stable array identity);
//   - a replaced queue array (new membership/order epoch) is honoured on the
//     very next tick — a stale-partition or order-flip reuse fails here;
//   - ordinary tick phase order (publish, drain, queue), pause/resume, and
//     multi-step catch-up counts (table every tick, near primary-only,
//     calendar owners on their authored cohort ticks, backlog shed at cap);
//   - a wake cancelled before it fires (abort) or blocked at the live step
//     runs no step, and repeated wake signals never double-run a task.
import assert from 'node:assert/strict';
import test from 'node:test';
import { partitionUpdateSystems, updateQueueForThisStep } from '../src/core/catchupPolicy.js';
import { createAuthoritativeStepper } from '../src/core/authoritativeSimStep.js';
import { masslineThrow } from '../src/systems/masslineThrow.js';
import { createGameState } from '../src/core/gameState.js';
import { createSimulation, SIM_DT } from '../src/core/sim.js';
import { advanceFixedTimestep, LOOP_FIXED_DT } from '../src/core/loop.js';
import { createLiveFlightStep } from '../src/runtime/liveFlightStep.js';
import {
  afterPresent, createAfterPresentDispatcher, createFrameTaskScheduler, endPacedFrame,
} from '../src/core/pacedSlice.js';
import {
  ALL_SIM_MODES, PRODUCTION_UPDATE_ORDER, SIM_MODE, getSystemClock, getSystemModeScope, systemRunsInMode,
} from '../src/sim/schedule.js';

function flushWakes() {
  // A 0 ms wake fires within a turn; the wait also covers the 48 ms
  // starvation bound behind the background-post path on a loaded machine.
  return new Promise(r => setTimeout(r, 60)).then(() => new Promise(r => setTimeout(r, 10)));
}

test('registration resolves each system once and 600 queue selections construct nothing', () => {
  let reads = 0;
  const systems = PRODUCTION_UPDATE_ORDER.map(name => ({
    get name() { reads++; return name; },
    update() {},
  }));
  const partitions = partitionUpdateSystems(systems);
  // One name read per registered system: the single registration resolution
  // every list distributes from. (Before X01 this measured ~150 reads per
  // system — one per list per mode per queue filter pass.)
  assert.equal(reads, systems.length, 'partition construction reads each system name once');

  const state = { mode: 'flight', runtime: { profileId: 'production' }, tick: 0, simCatchupIndex: 0 };
  reads = 0;
  let mod0At30 = null;
  let mod1At31 = null;
  for (let tick = 1; tick <= 600; tick++) {
    state.tick = tick;
    const queue = updateQueueForThisStep(partitions, state);
    if (tick === 1) assert.equal(queue, partitions.modePartitions.flight.all, 'boot tick runs the whole flight queue');
    if (tick === 30) mod0At30 = queue;
    if (tick === 31) mod1At31 = queue;
    if (tick === 60) assert.equal(queue, mod0At30, 'same tick%30 phase reuses the same pre-built queue');
    if (tick === 61) assert.equal(queue, mod1At31, 'phase-1 queue is stable across periods');
  }
  assert.notEqual(mod0At30, mod1At31, 'different phases are different pre-built queues');
  assert.equal(reads, 0, 'queue selection resolves no system again across 600 ticks');
  // Modes stay distinct partitions (no cross-mode aliasing), even where the
  // declared scopes make flight and yard membership identical today.
  assert.notEqual(partitions.modePartitions.flight.all, partitions.modePartitions.shipbreakingYard.all);
  assert.deepEqual(
    partitions.modePartitions.flight.all.map(s => s.name),
    partitions.modePartitions.shipbreakingYard.all.map(s => s.name),
  );
  assert.equal(partitions.modePartitions.flight.all.length > 0, true);
});

test('stepper honours a replaced queue array: membership drop and order flip apply next tick', () => {
  const log = [];
  const mk = name => ({ name, update() { log.push(name); } });
  const a = mk('physics'), b = mk('weapons'), c = mk('mining');
  const partitions = partitionUpdateSystems([a, b, c]);
  const state = createGameState(5);
  state.mode = 'flight';
  state.ui = { ...(state.ui || {}), screenStack: [] };
  state.runtime = { profileId: 'production' };
  state.tick = 30; // tick%30 === 0: the cohort-0 queue
  state.simTime = 0.5;
  const stepper = createAuthoritativeStepper({
    state, core: {}, postInputPartitions: partitions, getSystem: () => null, bus: null, mode: 'headless',
  });

  stepper.step(SIM_DT);
  assert.deepEqual(log, ['physics', 'weapons', 'mining'], 'ordinary tick runs the authored order');

  // New membership/order epoch: weapons dropped, mining before physics.
  // A memo keyed on the partitions object (or tick) instead of the queue
  // array would keep running the old rows here.
  partitions.modePartitions.flight.tickQueues[0] = [c, a];
  log.length = 0;
  stepper.step(SIM_DT);
  assert.deepEqual(log, ['mining', 'physics'], 'replaced queue applies immediately, nothing stale');

  log.length = 0;
  stepper.step(SIM_DT);
  assert.deepEqual(log, ['mining', 'physics'], 'reused rows keep the new order while unchanged');

  state.tick = 40; // tick%30 === 10: a different, untouched queue
  log.length = 0;
  stepper.step(SIM_DT);
  assert.deepEqual(log, ['physics', 'weapons', 'mining'], 'other phase queues are untouched by the swap');
});

test('private dispatch rows honor init hooks, warm wrappers and same-tick activation', () => {
  const log = [];
  let awake = false;
  const actor = {
    name: 'docket',
    hasWork() { return awake; },
    init() {
      this.update = function (dt, state, work, admitted) {
        assert.equal(this, sim.registry.get('docket'));
        assert.equal(admitted, true);
        log.push('actor');
      };
    },
    update() { assert.fail('stale update method'); },
  };
  const sim = createSimulation({
    systems: [{ name: 'physics', update() { awake = !awake; } }, actor],
    runtimeConfig: { profileId: 'production' },
  });
  try {
    sim.state.mode = 'flight';
    sim.runTicks(2);
    const owner = sim.registry.get('docket');
    const live = owner.update;
    owner.update = function (...args) { log.push('wrapped'); return live.apply(this, args); };
    sim.runTicks(2);
    owner.update = live;
    sim.runTicks(1);
    assert.deepEqual(log, ['actor', 'wrapped', 'actor', 'actor']);
  } finally {
    sim.dispose();
  }
});

test('a massline cut wakes the later release slot through validation, then it sleeps', () => {
  const cut = { name: 'physics', update(dt, state) {
    if (state.tick === 2) sim.bus.emit('tether:cut', { targetId: 12 });
  } };
  const sim = createSimulation({ systems: [cut, masslineThrow], runtimeConfig: { profileId: 'production' } });
  try {
    const { state, registry, bus } = sim;
    state.mode = 'flight';
    state.playerId = 11;
    for (const id of [11, 12]) state.entities.set(id, { id, alive: true, pos: { x: id, z: 0 }, vel: { x: 0, z: 0 } });
    const turns = [], validated = [];
    bus.on('massline:releaseValidated', r => validated.push([r.entityId, r.releaseTick, r.validatedTick]));
    const owner = registry.get('masslineThrow');
    const update = owner.update;
    owner.update = function (...args) { turns.push(state.tick); return update.apply(this, args); };
    sim.runTicks(5);
    assert.deepEqual(turns, [2, 3]);
    assert.deepEqual(validated, [[12, 2, 3]]);
  } finally {
    sim.dispose();
  }
});

test('ordinary tick order, calendar due tick, and pause/resume through the live sim', () => {
  const log = [];
  const mk = (name, extra = {}) => ({ name, update() { log.push(name); }, ...extra });
  const systems = [
    mk('physics', { drainTick() { log.push('drain'); } }),
    mk('barkDirector'), // calendar, cohort-0 anchor: boot tick and tick%30 === 0
    mk('weapons'),
  ];
  const sim = createSimulation({ systems, seed: 3, runtimeConfig: { profileId: 'production' } });
  try {
    sim.state.mode = 'flight';
    const boundary = {
      beforeInputSample() { log.push('sample'); },
      publishInputCommand() { log.push('publish'); },
    };
    // Boot tick (1): publish, per-tick drain, then the full queue in order.
    // (Headless hosts have no input system; the sample hook stays silent.)
    assert.equal(sim.stepWithResult(SIM_DT, boundary), 'gameplay');
    assert.deepEqual(log, ['publish', 'drain', 'physics', 'barkDirector', 'weapons']);

    log.length = 0;
    sim.stepWithResult(SIM_DT, boundary); // tick 2: calendar not due
    assert.deepEqual(log, ['publish', 'drain', 'physics', 'weapons']);

    sim.runTicks(27); // ticks 3..29
    log.length = 0;
    sim.stepWithResult(SIM_DT, boundary); // tick 30: cohort-0 calendar due
    assert.equal(sim.state.tick, 30);
    assert.deepEqual(log, ['publish', 'drain', 'physics', 'barkDirector', 'weapons']);

    // Pause: a frozen tick runs keepalive only — no drain, no updates, and
    // the headless tick counter does not advance.
    const tickBeforePause = sim.state.tick;
    sim.state.ui = { ...(sim.state.ui || {}), screenStack: ['pause'] };
    log.length = 0;
    assert.equal(sim.stepWithResult(SIM_DT, boundary), 'keepalive');
    assert.deepEqual(log, []);
    assert.equal(sim.state.tick, tickBeforePause, 'paused tick does not advance the sim clock');

    // Resume: the next ordinary tick is tick 31 (mod 1, calendar not due).
    sim.state.ui.screenStack = [];
    log.length = 0;
    assert.equal(sim.stepWithResult(SIM_DT, boundary), 'gameplay');
    assert.equal(sim.state.tick, 31);
    assert.deepEqual(log, ['publish', 'drain', 'physics', 'weapons']);
  } finally {
    sim.dispose();
  }
});

test('backlog bounds and multi-step catch-up counts are exact', () => {
  // Fixed-step intake: a 10.25-tick frame runs the cap of 4 whole ticks and
  // sheds the other 6 whole ticks, keeping the fractional phase. A 3-tick
  // frame runs exactly 3 and sheds nothing.
  let stepped = 0;
  const burst = advanceFixedTimestep(0, LOOP_FIXED_DT * 10.25, 1, () => { stepped++; });
  assert.equal(burst.steps, 4);
  assert.equal(stepped, 4);
  assert.equal(burst.shedSteps, 6);
  assert.equal(burst.shedBacklog, true);
  assert.ok(Math.abs(burst.accumulator - LOOP_FIXED_DT * 0.25) < 1e-12);
  stepped = 0;
  const triple = advanceFixedTimestep(0, LOOP_FIXED_DT * 3, 1, () => { stepped++; });
  assert.equal(triple.steps, 3);
  assert.equal(stepped, 3);
  assert.equal(triple.shedSteps, 0);

  // Four steps per presented frame for 120 steps: table owners run every
  // step, the near owner runs primary steps only (every 4th), and the
  // cohort-0 calendar owner fires on boot + tick%30 === 0 exactly once each.
  const runs = new Map();
  const mk = name => ({
    name,
    update(_dt, state) {
      const list = runs.get(name) ?? [];
      list.push(state.tick);
      runs.set(name, list);
    },
  });
  const sim = createSimulation({
    systems: [mk('physics'), mk('scanner'), mk('barkDirector')],
    seed: 7,
    runtimeConfig: { profileId: 'production' },
  });
  try {
    sim.state.mode = 'flight';
    for (let i = 0; i < 120; i++) {
      sim.state.simCatchupIndex = i % 4;
      sim.step();
    }
    assert.equal(runs.get('physics').length, 120, 'table runs every fixed step');
    const scannerTicks = runs.get('scanner');
    assert.equal(scannerTicks.length, 30, 'near runs primary steps only: 120 / 4');
    assert.equal(scannerTicks[0], 1);
    assert.equal(scannerTicks.at(-1), 117);
    assert.deepEqual(runs.get('barkDirector'), [1, 30, 60, 90, 120], 'calendar fires once per authored phase, catch-up included');
  } finally {
    sim.dispose();
  }
});

test('live flight step: a blocked wake steps nothing, a commit publishes once, a fault sticks', () => {
  let tick = 0;
  let stepCalls = 0;
  let boundaryCalls = 0;
  let publishCalls = 0;
  let ready = false;
  let phase = 'gameplay';
  let nativeOk = true;
  const flight = createLiveFlightStep({
    step: () => { stepCalls++; tick++; return phase; },
    currentTick: () => tick,
    canStep: () => ready,
    nativeCompleted: () => nativeOk,
    onCommit: t => t,
    onBoundary: () => { boundaryCalls++; },
    publish: () => { publishCalls++; return true; },
  });

  // Wake arrives while physics cannot step: no step runs, boundary still fires.
  assert.equal(flight.advance(SIM_DT), 'blockedPhysics');
  assert.equal(stepCalls, 0);
  assert.equal(boundaryCalls, 1);
  assert.equal(flight.diagnostics().blockedPhysics, 1);
  assert.equal(flight.diagnostics().gameplay, 0);

  // Resume: exactly one step, one commit, one publication. A second
  // publishLatest (a repeated wake signal) must not publish again.
  ready = true;
  assert.equal(flight.advance(SIM_DT), 'gameplay');
  assert.equal(stepCalls, 1);
  assert.equal(publishCalls, 1);
  assert.equal(flight.publishLatest(), false);
  assert.equal(publishCalls, 1, 'double wake does not double-publish');

  // Keepalive phase: boundary fires, nothing commits or publishes.
  phase = 'keepalive';
  const boundaryBefore = boundaryCalls;
  assert.equal(flight.advance(SIM_DT), 'keepalive');
  assert.equal(stepCalls, 2, 'keepalive still consumes its service turn through step');
  assert.equal(boundaryCalls, boundaryBefore + 1);
  assert.equal(publishCalls, 1);
  assert.equal(flight.diagnostics().gameplay, 1);

  // Incomplete native physics faults the step; the fault is sticky and the
  // failed step is never re-run by a later wake.
  phase = 'gameplay';
  nativeOk = false;
  assert.throws(() => flight.advance(SIM_DT), /Native physics did not complete/);
  const callsAtFault = stepCalls;
  assert.throws(() => flight.advance(SIM_DT), /Native physics did not complete/);
  assert.equal(stepCalls, callsAtFault, 'faulted wake never re-runs the step');
  assert.equal(publishCalls, 1);
  assert.equal(flight.diagnostics().missingPhysics, 1);
});

test('paced wake: abort before firing runs nothing, repeated wake signals run a task once', async () => {
  // Cancelled during wake: queued, then aborted before the wake fires.
  let abortedRuns = 0;
  const controller = new AbortController();
  const aborted = afterPresent({ signal: controller.signal, run: () => { abortedRuns++; } });
  controller.abort();
  await flushWakes();
  assert.equal(await aborted, null, 'detached owner receives null');
  assert.equal(abortedRuns, 0, 'cancelled wake runs no work');

  // Already-aborted signal: never queued at all.
  let preAbortedRuns = 0;
  const preAborted = new AbortController();
  preAborted.abort();
  assert.equal(await afterPresent({ signal: preAborted.signal, run: () => { preAbortedRuns++; } }), null);
  assert.equal(preAbortedRuns, 0);

  // Double wake: two frame-close signals for one queued task run it once.
  let runs = 0;
  const done = afterPresent({ run: () => { runs++; return 'done'; } });
  endPacedFrame();
  endPacedFrame();
  await flushWakes();
  assert.equal(await done, 'done');
  assert.equal(runs, 1, 'repeated wake scheduling does not double-run');

  // Dispatcher coalesces a burst of requests into one run, then re-arms.
  let dispatchRuns = 0;
  const dispatch = createAfterPresentDispatcher(() => { dispatchRuns++; });
  assert.equal(dispatch(), true);
  assert.equal(dispatch(), false, 'second request while armed is coalesced');
  assert.equal(dispatch(), false);
  await flushWakes();
  assert.equal(dispatchRuns, 1);
  assert.equal(dispatch(), true, 'dispatcher re-arms after its run completes');
  await flushWakes();
  assert.equal(dispatchRuns, 2);
});

test('frame task supersede: replacement runs, stale handle cannot unregister it', () => {
  let now = 1000;
  const scheduler = createFrameTaskScheduler({ now: () => now });
  let oldRuns = 0;
  let newRuns = 0;
  const stale = scheduler.register('job', () => { oldRuns++; });
  scheduler.register('job', () => { newRuns++; });
  stale.unregister(); // superseded handle: must not retire the replacement
  scheduler.run();
  assert.equal(oldRuns, 0, 'superseded job never runs');
  assert.equal(newRuns, 1, 'replacement job runs on the requested frame');
  scheduler.run();
  assert.equal(newRuns, 1, 'same instant, interval not elapsed: no second run');
  now += 1000;
  scheduler.run();
  assert.equal(newRuns, 2, 'job runs again after its interval');
});

test('schedule membership lookups keep their verdicts (set-backed order membership)', () => {
  assert.equal(getSystemClock('physics'), 'table');
  assert.equal(getSystemClock('flight'), 'table', 'alias resolves to its owner clock');
  assert.equal(getSystemClock('barkDirector'), 'calendar');
  assert.equal(getSystemClock('masslineHud'), 'glass');
  assert.equal(getSystemClock('noSuchSystemX01'), 'table', 'unknown harness names keep the table fallback');
  assert.equal(getSystemModeScope('noSuchSystemX01'), ALL_SIM_MODES, 'unknown names keep the unscoped fallback');
  assert.equal(systemRunsInMode('nemesis', SIM_MODE.FLIGHT), true, 'adventure owner runs in flight');
  assert.equal(systemRunsInMode('nemesis', SIM_MODE.SWARM), false, 'adventure owner stays out of swarm');
  assert.equal(systemRunsInMode('survivalWave', SIM_MODE.SWARM), true, 'swarm owner runs in swarm');
  assert.equal(systemRunsInMode('survivalWave', SIM_MODE.FLIGHT), false);
  assert.equal(systemRunsInMode('physics', SIM_MODE.UNKNOWN), false, 'unknown mode rejects every owner here, matching the empty unknown queue');
});
