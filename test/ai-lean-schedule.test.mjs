import assert from 'node:assert/strict';
import test from 'node:test';

import { combatAI, frame, idleActionPort, longestGap, observeCadence, ship } from './helpers/aiCadence.mjs';
import { createEnemyMindPort } from '../src/ai/enemyMind/port.js';
import { AICoreBrain } from '../src/ai/core/brain.js';
import { createTacticalAISystem } from '../src/systems/tacticalAI.js';

// SIM-SWITCHES-1 (2026-12-07): the lean schedule is the only schedule. The tactical stack decides
// at 10 Hz per hull (slot id % 6), far hulls decide on alternate 12-tick windows, and steering
// still lands every step through the plan's steering goal and the maneuver port's steering motor.

test('the production system decides every 6 ticks; explicit intervals and injected fixtures win', () => {
  assert.equal(createTacticalAISystem().decisionIntervalTicks, 6);
  assert.equal(createTacticalAISystem({ config: { runtime: { decisionIntervalTicks: 3 } } }).decisionIntervalTicks, 3,
    'an explicit runtime interval still wins');
  assert.equal(createTacticalAISystem({ sensors: { frameFor() { return null; } } }).decisionIntervalTicks, 1,
    'injected-port fixtures keep their every-tick cadence');
});

test('the stack refresh period and batch spread follow the think interval, with a three-tick floor', () => {
  const ports = fixturePorts([]);
  const build = (interval, spread = 3) => new AICoreBrain({
    seed: 1, ports,
    config: { trace: { enabled: false }, runtime: { decisionIntervalTicks: interval, memberBatchSize: 3, memberBatchSpreadTicks: spread } },
  });
  let stack = build(6);
  assert.equal(stack.thinkPeriodTicks, 6);
  assert.equal(stack.refreshPeriodTicks, 6);
  assert.equal(stack.memberBatchSpreadTicks, 6);
  stack = build(1, 1);
  assert.equal(stack.refreshPeriodTicks, 3, 'a stack pinned below the floor keeps 3');
  assert.equal(stack.memberBatchSpreadTicks, 1, 'an unspread batch stays unspread');
  stack = build(3);
  assert.equal(stack.refreshPeriodTicks, 3);
  assert.equal(stack.memberBatchSpreadTicks, 3);
});

function runSchedule({ interval, ticks = 72, farX = null }) {
  const { period, refreshTicks, requestTicks, hulls } = observeCadence({
    squadId: 'lean_fixture', interval, ticks, farX, count: 7, authorityRadius: 50000,
  });
  assert.equal(period, interval, 'the system interval and the stack period agree');
  return { refreshTicks, requests: requestTicks.length, hulls };
}

test('every near doctrine hull thinks on its own id % 6 slot, steering every tick', () => {
  const ticks = 72;
  const { refreshTicks, requests, hulls } = runSchedule({ interval: 6, ticks });
  const perTick = new Map();
  for (const [id, list] of refreshTicks) {
    // Tick 0 seeds every hull (no cached picture yet); from then on only its own slot.
    for (const tick of list.slice(1)) {
      assert.equal(tick % 6, id % 6, `hull ${id} refreshed off its 6-tick slot at ${tick}`);
      perTick.set(tick, (perTick.get(tick) || 0) + 1);
    }
    assert.ok(list.length >= 12 && list.length <= 13, `hull ${id} refreshed ${list.length} times in ${ticks} ticks`);
    assert.ok(longestGap(list, ticks - 1) <= 6, `hull ${id} went ${longestGap(list, ticks - 1)} ticks without a picture`);
  }
  // Ids 30..36 bucket 0..5,0: at most two hulls on any one step.
  assert.ok(Math.max(...perTick.values()) <= 2);
  assert.ok(requests >= hulls * ticks, `steering requests ${requests} < ${hulls * ticks}`);
});

test('hulls beyond FAR_DOCTRINE_WU think on alternate 12-tick windows (5 Hz)', () => {
  const ticks = 96;
  const { refreshTicks } = runSchedule({ interval: 6, ticks, farX: 2400 });
  for (const [id, list] of refreshTicks) {
    for (const tick of list.slice(1)) {
      assert.equal(tick % 6, id % 6, `far hull ${id} refreshed off its slot at ${tick}`);
      assert.equal(Math.floor(tick / 12) & 1, (id % 6) & 1, `far hull ${id} refreshed in the wrong window at ${tick}`);
    }
    // Two slots per 24 ticks: 5 Hz on average, two refreshes 6 ticks apart then an 18-tick gap.
    assert.ok(list.length >= 8 && list.length <= 9, `far hull ${id} refreshed ${list.length} times in ${ticks} ticks`);
    assert.ok(longestGap(list, ticks - 1) <= 18, `far hull ${id} went ${longestGap(list, ticks - 1)} ticks without a picture`);
  }
});

test('the lean schedule is deterministic run to run', () => {
  const first = runSchedule({ interval: 6, ticks: 48 });
  const second = runSchedule({ interval: 6, ticks: 48 });
  assert.deepEqual([...second.refreshTicks], [...first.refreshTicks]);
});

function fixturePorts(members) {
  return {
    sensors: { frameFor() { return null; } },
    roster: { listSquads() { return members; } },
    maneuver: { request() { return true; } },
    actions: idleActionPort(),
  };
}

test('startup seeds each planner once, then each gets 20 staggered turns per second', () => {
  const turns = (first, interval, steps) => {
    const player = ship(100, 0, 0), hull = ship(31, 1, 200, combatAI());
    const state = { simTime: 0, rng: () => 0.4 };
    const ports = fixturePorts([{ id: 'wing', members: [{ id: hull.id, team: hull.team,
      capabilities: ['drive', 'sensor', 'weapon', 'ranged'], combatDoctrineId: 'interceptor_flyby' }] }]);
    ports.sensors.frameFor = (_id, tick) => frame(hull, player, tick);
    ports.enemyMind = createEnemyMindPort({ stateProvider: () => state });
    const stack = new AICoreBrain({
      seed: 1, ports,
      config: { trace: { enabled: false }, runtime: { decisionIntervalTicks: interval, memberBatchSize: 3, memberBatchSpreadTicks: 3 } },
    });
    const calls = { director: [], commander: [], enemyMind: [] };
    for (const key of Object.keys(calls)) {
      const update = stack[key].update.bind(stack[key]);
      stack[key].update = (...args) => { calls[key].push(state.tick); return update(...args); };
    }
    for (let tick = first; tick < first + steps; tick++) {
      state.tick = tick;
      state.simTime = tick / 60;
      stack.update(tick, {});
    }
    return calls;
  };
  // The stack may first see the simulation at tick zero or after the first physical step.
  for (const first of [0, 1]) {
    const calls = turns(first, 6, 61);
    for (const [name, phase] of [['director', 1], ['commander', 2], ['enemyMind', 3]]) {
      assert.deepEqual(calls[name], [first, ...Array.from({ length: 20 }, (_, i) => first + phase + 3 * i)], name);
    }
  }
  assert.equal(turns(1, 1, 60).director.length, 60, 'an every-tick stack keeps an every-tick director');
});

test('the non-doctrine member batch spreads evenly over the 6-tick window', () => {
  const members = Array.from({ length: 9 }, (_, index) => ({ id: 200 + index }));
  const selections = () => {
    const stack = new AICoreBrain({
      seed: 1, ports: fixturePorts([]),
      config: { trace: { enabled: false }, runtime: { decisionIntervalTicks: 6, memberBatchSize: 3, memberBatchSpreadTicks: 3 } },
    });
    const perTick = [];
    for (let tick = 0; tick < 36; tick++) {
      stack.refreshFromTick = tick;
      perTick.push([...stack._activeDecisionMembers(members, tick)]);
    }
    return perTick;
  };
  const lean = selections();
  for (let tick = 0; tick < lean.length; tick++) {
    assert.equal(lean[tick].length, tick % 2 === 0 ? 1 : 0, `tick ${tick}: one member every second phase`);
  }
  // Three per 6-tick window, the cursor walking the roster: each member once per 18 ticks.
  const counts = new Map();
  for (const ids of lean) for (const id of ids) counts.set(id, (counts.get(id) || 0) + 1);
  assert.equal(counts.size, 9);
  for (const n of counts.values()) assert.equal(n, 2);
});
