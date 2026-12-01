import test from 'node:test';
import assert from 'node:assert/strict';
import { createSystemWorkCounters, installSystemWorkCounters } from '../src/core/systemWorkCounters.js';
import {
  completeSystemScopeTick,
  forgetSystemScope,
  isSystemScopeReady,
  migrateSystemActivity,
  requestSystemScopeWake,
  restoreSystemActivity,
  updateSystemScope,
} from '../src/core/worldActivityManager.js';

function stateAt(tick = 1) {
  return { tick, simTime: tick / 60, mode: 'flight', playerId: 1,
    entities: new Map([[1, { id: 1, pos: { x: 0, z: 0 } }]]),
    world: { currentSectorId: 'home' } };
}

function at(state, tick) { state.tick = tick; state.simTime = tick / 60; }
function nonlinear(value) { return (Math.imul(value, 1664525) + 1013904223) >>> 0; }
function reload(state) {
  const saved = JSON.parse(JSON.stringify(state.world.systemActivity));
  const result = stateAt(state.tick);
  result.world.currentSectorId = state.world.currentSectorId;
  restoreSystemActivity(result, saved);
  return result;
}

test('closed form equals 3600 original integer ticks and survives a dormant save', () => {
  for (const saveAt of [null, 1700]) {
    let state = stateAt();
    let actual = 7;
    let expected = 7;
    const options = { sectorId: 'away', reconstruct({ elapsedTicks }) { actual += elapsedTicks * 3; } };
    for (let tick = 1; tick <= 3600; tick++) {
      at(state, tick);
      expected += 3;
      assert.equal(updateSystemScope(state, 'fieldDepletion', options).runCurrent, false);
      if (tick === saveAt) state = reload(state);
    }
    assert.equal(isSystemScopeReady(state, 'fieldDepletion', options), false);
    state.world.currentSectorId = 'away';
    at(state, 3601);
    const grant = updateSystemScope(state, 'fieldDepletion', options);
    assert.equal(grant.ready, false);
    assert.equal(actual, expected);
    if (grant.runCurrent) actual += 3;
    completeSystemScopeTick(state, 'fieldDepletion', options);
    assert.equal(isSystemScopeReady(state, 'fieldDepletion', options), true);
    expected += 3;
    assert.equal(actual, expected);
    assert.equal(updateSystemScope(state, 'fieldDepletion', options).runCurrent, false);
  }
});

test('bounded real-rule replay catches a moving tick and resumes mid-catch-up saves exactly', () => {
  const results = [];
  for (const saveTick of [null, 4200]) {
    let state = stateAt();
    let actual = 123;
    let expected = 123;
    const options = { sectorId: 'away', medianWork: 20,
      replayOne() { actual = nonlinear(actual); return { done: true }; } };
    for (let tick = 1; tick <= 3600; tick++) {
      at(state, tick);
      expected = nonlinear(expected);
      updateSystemScope(state, 'fieldDepletion', options);
    }
    state.world.currentSectorId = 'away';
    let wakeTick = null;
    for (let tick = 3601; tick <= 7300; tick++) {
      at(state, tick);
      expected = nonlinear(expected);
      const grant = updateSystemScope(state, 'fieldDepletion', options);
      assert.ok(grant.work <= 2);
      if (tick === saveTick) {
        const before = structuredClone(state.world.systemActivity);
        state = reload(state);
        assert.deepEqual(state.world.systemActivity, before);
        assert.equal(updateSystemScope(state, 'fieldDepletion', options).work, 0,
          'a reload in the same tick cannot spend its budget twice');
      }
      if (grant.runCurrent) {
        actual = nonlinear(actual);
        completeSystemScopeTick(state, 'fieldDepletion', options);
        wakeTick = tick;
        break;
      }
      assert.equal(isSystemScopeReady(state, 'fieldDepletion', options), false);
    }
    assert.equal(wakeTick, 7199);
    assert.equal(actual, expected);
    results.push({ actual, wakeTick, saved: state.world.systemActivity });
  }
  assert.deepEqual(results[1], results[0]);
});

test('the budget is shared across sectors and zero or fractional budgets never round up', () => {
  const state = stateAt();
  const options = { medianWork: 30, replayOne() { return { done: true }; } };
  updateSystemScope(state, 'fieldDepletion', { ...options, sectorId: 'one' });
  updateSystemScope(state, 'fieldDepletion', { ...options, sectorId: 'two' });
  at(state, 20);
  requestSystemScopeWake(state, 'fieldDepletion', { sectorId: 'one' });
  requestSystemScopeWake(state, 'fieldDepletion', { sectorId: 'two' });
  const a = updateSystemScope(state, 'fieldDepletion', { ...options, sectorId: 'one' });
  const b = updateSystemScope(state, 'fieldDepletion', { ...options, sectorId: 'two' });
  assert.equal(a.work + b.work, 3);
  for (const medianWork of [0, 4, 9]) {
    const limited = stateAt();
    let visits = 0;
    const own = { sectorId: 'away', medianWork,
      replayOne() { visits++; return { done: true }; } };
    updateSystemScope(limited, 'fieldDepletion', own);
    at(limited, 3601);
    limited.world.currentSectorId = 'away';
    assert.equal(updateSystemScope(limited, 'fieldDepletion', own).ready, false);
    assert.equal(visits, 0);
  }
});

test('a partial tick cursor is durable and cannot publish readiness prematurely', () => {
  let state = stateAt();
  const visits = [];
  const options = { sectorId: 'away', medianWork: 10,
    replayOne({ tick, cursor }) {
      const index = cursor ?? 0;
      visits.push([tick, index]);
      return { done: index === 2, cursor: index + 1 };
    } };
  updateSystemScope(state, 'fieldDepletion', options);
  at(state, 5);
  state.world.currentSectorId = 'away';
  assert.equal(updateSystemScope(state, 'fieldDepletion', options).ready, false);
  state = reload(state);
  at(state, 6);
  assert.equal(updateSystemScope(state, 'fieldDepletion', options).ready, false);
  assert.deepEqual(visits, [[1, 0], [1, 1]]);
});

test('targeted wake requests reconstruction outside the radius; entity lifetimes do not share cursors', () => {
  const state = stateAt();
  const entity = { id: 2, occupantGeneration: 4, pos: { x: 4000, z: 0 }, data: {} };
  let elapsed = 0;
  const options = { entity, reconstruct(value) { elapsed += value.elapsedTicks; }, applyCurrent() {} };
  updateSystemScope(state, 'massSignature', options);
  at(state, 3601);
  assert.equal(requestSystemScopeWake(state, 'massSignature', options), false);
  assert.equal(updateSystemScope(state, 'massSignature', options).ready, true);
  assert.equal(elapsed, 3600);
  entity.occupantGeneration++;
  entity.pos.x = 0;
  assert.equal(updateSystemScope(state, 'massSignature', options).ready, true);
  assert.equal(elapsed, 3600);
  entity.occupantGeneration--;
  forgetSystemScope(state, 'massSignature', options);
  assert.equal(Object.keys(state.world.systemActivity.systems.massSignature).length, 0);
});

test('global and Swarm execution do not allocate or change dormancy metadata', () => {
  const state = stateAt();
  assert.equal(updateSystemScope(state, 'physics', { sectorId: 'away' }).runCurrent, true);
  state.mode = 'swarm';
  assert.equal(updateSystemScope(state, 'fieldDepletion', { sectorId: 'away' }).runCurrent, true);
  assert.equal(state.world.systemActivity, undefined);
});

test('optional world bag migrates idempotently and rejects malformed cursors before adoption', () => {
  const state = stateAt();
  assert.equal(migrateSystemActivity(undefined), undefined);
  updateSystemScope(state, 'fieldDepletion', { sectorId: 'away' });
  const valid = structuredClone(state.world.systemActivity);
  assert.deepEqual(migrateSystemActivity(migrateSystemActivity(valid)), valid);
  assert.throws(() => restoreSystemActivity(state, { ...valid, schemaVersion: 2 }), /Unsupported/);
  assert.deepEqual(state.world.systemActivity, valid);
  const invalid = structuredClone(valid);
  invalid.systems.fieldDepletion['sector:away'].processedThroughTick = NaN;
  assert.throws(() => restoreSystemActivity(state, invalid), /cursor/);
  assert.deepEqual(state.world.systemActivity, valid);
  const future = structuredClone(valid);
  future.systems.fieldDepletion['sector:away'].processedThroughTick = 9000;
  future.systems.fieldDepletion['sector:away'].targetTick = 9001;
  assert.throws(() => restoreSystemActivity(state, future), /cursor/);
  const partialReady = structuredClone(valid);
  const row = partialReady.systems.fieldDepletion['sector:away'];
  row.ready = true;
  row.processedThroughTick = row.targetTick + 1;
  row.cursor = { pending: 1 };
  assert.throws(() => restoreSystemActivity(state, partialReady), /cursor/);
  restoreSystemActivity(state, undefined);
  assert.equal(state.world.systemActivity, undefined);
});

test('current-rule faults and reentrant queries never publish uncommitted readiness', () => {
  const state = stateAt();
  const options = { sectorId: 'away', reconstruct() {}, applyCurrent() {
    assert.equal(isSystemScopeReady(state, 'fieldDepletion', options), false);
    assert.equal(updateSystemScope(state, 'fieldDepletion', options).runCurrent, false);
    throw new Error('owner failed');
  } };
  updateSystemScope(state, 'fieldDepletion', options);
  at(state, 3601);
  state.world.currentSectorId = 'away';
  assert.throws(() => updateSystemScope(state, 'fieldDepletion', options), /owner failed/);
  assert.equal(isSystemScopeReady(state, 'fieldDepletion', options), false);
  assert.equal(state.world.systemActivity.systems.fieldDepletion['sector:away'].processedThroughTick, 3600);
});

test('partial replay rejects missing cursors and persisted overspending', () => {
  const state = stateAt();
  const options = { sectorId: 'away', medianWork: 20, replayOne() { return { done: false }; } };
  updateSystemScope(state, 'fieldDepletion', options);
  at(state, 100);
  state.world.currentSectorId = 'away';
  assert.throws(() => updateSystemScope(state, 'fieldDepletion', options), /resumable cursor/);
  const invalid = structuredClone(state.world.systemActivity);
  invalid.budgets.fieldDepletion.spent = 3;
  assert.throws(() => migrateSystemActivity(invalid, state.tick), /budget/);
});

test('S1 counters record actual replay work against the same per-system tick budget', () => {
  const state = stateAt();
  const options = { sectorId: 'away', medianWork: 20, replayOne() { return { done: true }; } };
  updateSystemScope(state, 'fieldDepletion', options);
  at(state, 10);
  state.world.currentSectorId = 'away';
  const counter = createSystemWorkCounters();
  installSystemWorkCounters(counter);
  counter.register(['fieldDepletion']);
  counter.beginTick(state);
  try {
    const grant = counter.invoke('fieldDepletion', () => updateSystemScope(state, 'fieldDepletion', options), null, []);
    assert.equal(grant.work, 2);
    const row = counter.snapshot().systems[0];
    assert.equal(row.invocations, 1);
    assert.equal(row.totalRecords, 2);
    assert.equal(row.maxCatchupRecordsPerTick, 2);
  } finally { counter.endTick(); installSystemWorkCounters(null); }
});
