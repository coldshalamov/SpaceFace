import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isSystemScopeReady,
  prepareSystemScope,
  restoreSystemActivity,
  updateSystemScope,
} from '../src/core/worldActivityManager.js';

function stateAt(tick = 1) {
  return { tick, simTime: tick / 60, mode: 'flight', world: { currentSectorId: 'home' } };
}

test('a first-time targeted wake admits exactly one ordinary owner rule', () => {
  const state = stateAt();
  let calls = 0;
  const options = { sectorId: 'away', wake: true, applyCurrent() { calls++; } };
  assert.equal(updateSystemScope(state, 'fieldDepletion', options).ready, true);
  assert.equal(calls, 1);
  updateSystemScope(state, 'fieldDepletion', options);
  assert.equal(calls, 1);
});

test('prepared history saves exactly and leaves the same-tick owner rule unconsumed', () => {
  let state = stateAt();
  let value = 7;
  let calls = 0;
  const options = { sectorId: 'away',
    reconstruct({ elapsedTicks }) { value += elapsedTicks * 3; },
    applyCurrent() { calls++; value += 3; } };
  updateSystemScope(state, 'fieldDepletion', options);
  state.tick = 3601;
  state.simTime = state.tick / 60;
  const prepared = prepareSystemScope(state, 'fieldDepletion', options);
  assert.deepEqual(prepared, { ready: true, runCurrent: false, work: 0 });
  assert.equal(value, 7 + 3600 * 3);
  assert.equal(calls, 0);
  const saved = JSON.parse(JSON.stringify(state.world.systemActivity));
  state = stateAt(3601);
  restoreSystemActivity(state, saved);
  assert.deepEqual(state.world.systemActivity, saved);
  assert.equal(isSystemScopeReady(state, 'fieldDepletion', options), true);
  updateSystemScope(state, 'fieldDepletion', options);
  assert.equal(value, 7 + 3601 * 3);
  assert.equal(calls, 1);
  updateSystemScope(state, 'fieldDepletion', options);
  assert.equal(calls, 1);
});

test('prepared replay shares U with other sectors and the ordinary update', () => {
  let state = stateAt();
  const options = { medianWork: 20, replayOne() { return { done: true }; }, applyCurrent() {} };
  updateSystemScope(state, 'fieldDepletion', { ...options, sectorId: 'one' });
  updateSystemScope(state, 'fieldDepletion', { ...options, sectorId: 'two' });
  state.tick = 3;
  state.simTime = state.tick / 60;
  assert.deepEqual(prepareSystemScope(state, 'fieldDepletion', { ...options, sectorId: 'one' }),
    { ready: true, runCurrent: false, work: 2 });
  assert.deepEqual(prepareSystemScope(state, 'fieldDepletion', { ...options, sectorId: 'two' }),
    { ready: false, runCurrent: false, work: 0 });
  const saved = JSON.parse(JSON.stringify(state.world.systemActivity));
  state = stateAt(3);
  restoreSystemActivity(state, saved);
  assert.equal(updateSystemScope(state, 'fieldDepletion', { ...options, sectorId: 'two' }).work, 0);
  assert.equal(isSystemScopeReady(state, 'fieldDepletion', { sectorId: 'two' }), false);
  assert.equal(updateSystemScope(state, 'fieldDepletion', { ...options, sectorId: 'one' }).ready, true);
  assert.equal(state.world.systemActivity.budgets.fieldDepletion.spent, 2);
});

test('reconstruction faults cannot retain previously prepared readiness', () => {
  const state = stateAt();
  const options = { sectorId: 'away', reconstruct() {} };
  updateSystemScope(state, 'fieldDepletion', options);
  state.tick = 5;
  state.simTime = state.tick / 60;
  assert.equal(prepareSystemScope(state, 'fieldDepletion', options).ready, true);
  state.tick = 8;
  state.simTime = state.tick / 60;
  assert.throws(() => prepareSystemScope(state, 'fieldDepletion', {
    ...options, reconstruct() { throw new Error('owned reconstruction failed'); },
  }), /owned reconstruction failed/);
  assert.equal(isSystemScopeReady(state, 'fieldDepletion', options), false);
});

test('empty tick-zero preparation is saveable and bypasses do not apply owner rules', () => {
  const state = stateAt(0);
  assert.equal(prepareSystemScope(state, 'fieldDepletion', { sectorId: 'away' }).ready, true);
  const saved = JSON.parse(JSON.stringify(state.world.systemActivity));
  restoreSystemActivity(state, saved);
  assert.deepEqual(state.world.systemActivity, saved);
  let calls = 0;
  const options = { sectorId: 'away', applyCurrent() { calls++; } };
  assert.equal(prepareSystemScope(state, 'physics', options).ready, true);
  const swarm = stateAt();
  swarm.mode = 'swarm';
  assert.equal(prepareSystemScope(swarm, 'fieldDepletion', options).ready, true);
  assert.equal(calls, 0);
  assert.equal(swarm.world.systemActivity, undefined);
});
