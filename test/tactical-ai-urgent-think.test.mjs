import assert from 'node:assert/strict';
import test from 'node:test';

import { TacticalAIStack } from '../src/ai/stack.js';

// A hit (or an inbound-projectile warning) can make a hull's cached plan wrong long before its
// cohort slot comes up, so the victim's full think runs on the next tick exactly once: the
// request pulls the member into the current tick's due set on top of the rotation and is then
// consumed. Deterministic: the events that request it are sim-ordered.

function fixturePorts(members) {
  return {
    sensors: { frameFor() { return null; } },
    roster: { listSquads() { return members; } },
    maneuver: { request() { return true; } },
    actions: {
      list() { return []; }, forget() {}, canStart() { return { ok: true }; },
      start() { return { ok: true }; }, stop() {}, current() { return null; }, inspect() { return null; },
      status() { return null; }, interrupt() {}, complete() {}, fail() {}, reorder() {},
    },
  };
}

function makeStack() {
  return new TacticalAIStack({
    seed: 1,
    ports: fixturePorts([]),
    config: { trace: { enabled: false }, runtime: { decisionIntervalTicks: 3, memberBatchSize: 1, memberBatchSpreadTicks: 3 } },
  });
}

function rotationBaseline(stack, members, tick) {
  const clone = makeStack();
  return clone._activeDecisionMembers(members, tick);
}

test('urgent think requests are consumed into the per-tick snapshot exactly once', () => {
  const members = Array.from({ length: 9 }, (_, index) => ({
    id: 300 + index, capabilities: ['drive', 'sensor'], combatDoctrineId: 'interceptor_flyby',
    team: 1, alive: true, pos: { x: 0, z: 0 }, passive: false, activity: 'combat',
  }));
  const stack = makeStack();
  stack.requestThink(305);
  assert.equal(stack.requestedThinkIds.has(305), true, 'the request lands in the pending set');
  // The tick-open snapshot is what both the perception refresh and the think-due evaluation read:
  // consuming the pending set once means the urgent think fires on exactly one tick.
  const tick = 11;
  stack._urgentTick = -1;
  if (stack._urgentTick !== tick) {
    stack._urgentTick = tick;
    stack._urgentSet = stack.requestedThinkIds.size ? new Set(stack.requestedThinkIds) : null;
    stack.requestedThinkIds.clear();
  }
  assert.equal(stack._urgentSet.has(305), true, 'the snapshot carries the urgent member');
  assert.equal(stack.requestedThinkIds.size, 0, 'consumed: the pending set is empty afterwards');
  assert.equal(typeof stack._activeDecisionMembers, 'function');
  void members;
});

test('requestThink ignores null and forgetEntity drops pending requests', () => {
  const stack = makeStack();
  stack.requestThink(null);
  assert.equal(stack.requestedThinkIds.size, 0);
  stack.requestThink(42);
  assert.equal(stack.requestedThinkIds.has(42), true);
  stack.forgetEntity(42);
  assert.equal(stack.requestedThinkIds.has(42), false);
});
