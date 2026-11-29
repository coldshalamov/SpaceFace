import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createRequiredCombatOutcomeConsumer,
  isRequiredCombatOutcome,
  presentedCombatCuePayload,
  snapshotCombatImpactCue,
} from '../src/runtime/requiredCombatOutcomes.js';

const TICK_SECONDS = 1 / 60;

function damage(tick, targetId = 40, applied = 4) {
  return {
    kind: 'combat:damage',
    tick,
    payload: {
      targetId,
      attackerId: 21,
      amount: applied,
      applied,
      pos: { x: 12, z: 0 },
      targetGeneration: 9,
    },
  };
}

function batch(epoch, records) {
  return {
    epoch,
    records: records.map((record, index) => ({ ...record, sequence: index + 1, gameplayCommit: 20 })),
  };
}

function cover(epoch, coverageTick, outcomeSequence, presentedTick) {
  return {
    epoch,
    coverageTick,
    gameplayCommit: 20,
    outcomeSequence,
    presentedTimeS: presentedTick * TICK_SECONDS,
  };
}

test('a hit outcome waits for the presented clock to reach its sim tick', () => {
  const dispatched = [];
  const consumer = createRequiredCombatOutcomeConsumer({
    dispatch: (record) => { dispatched.push(record); return true; },
  });
  consumer.reset(3);
  assert.equal(consumer.accept(batch(3, [damage(10)])), true);

  assert.equal(consumer.cover(cover(3, 12, 1, 9.999)), true);
  assert.equal(dispatched.length, 0);
  assert.equal(consumer.acknowledgement(), null);

  assert.equal(consumer.cover(cover(3, 12, 1, 10)), true);
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0].tick, 10);
  assert.deepEqual(consumer.acknowledgement(), { epoch: 3, sequence: 1 });
});

test('a deep reliable-queue backlog cannot delay a hit past its presented tick', () => {
  const dispatched = [];
  const consumer = createRequiredCombatOutcomeConsumer({
    dispatch: (record) => { dispatched.push(record); return true; },
  });
  consumer.reset(3);
  consumer.accept(batch(3, [damage(10)]));

  // The packet commit is far ahead (the reliable event backlog is 30 ms or more),
  // but the cue still appears exactly when the presented clock crosses tick 10.
  assert.equal(consumer.cover(cover(3, 20, 1, 10)), true);
  assert.equal(dispatched.length, 1);
});

test('same-target damage hits released in one frame coalesce instead of stacking spawn cost', () => {
  const dispatched = [];
  const consumer = createRequiredCombatOutcomeConsumer({
    dispatch: (record) => { dispatched.push(record); return true; },
  });
  consumer.reset(3);
  consumer.accept(batch(3, [damage(10, 40, 4), damage(11, 40, 6), damage(11, 41, 8)]));

  assert.equal(consumer.cover(cover(3, 12, 3, 12)), true);
  assert.equal(dispatched.length, 2);
  assert.equal(dispatched[0].payload.targetId, 40);
  assert.equal(dispatched[0].payload.applied, 10);
  assert.equal(dispatched[0].payload.coalescedCount, 2);
  assert.equal(dispatched[1].payload.targetId, 41);
  assert.deepEqual(consumer.acknowledgement(), { epoch: 3, sequence: 3 });
});

test('ordinary hit, damage, and kill presentation receipts are required outcomes', () => {
  assert.equal(isRequiredCombatOutcome('projectile:hit', { targetId: 40, pos: { x: 1, z: 2 } }, 21), true);
  assert.equal(isRequiredCombatOutcome('combat:damage', { targetId: 40, applied: 2 }, 21), true);
  assert.equal(isRequiredCombatOutcome('entity:killed', { id: 40, pos: { x: 1, z: 2 } }, 21), true);
});

test('impact snapshots anchor their contact offset to the victim life at capture time', () => {
  const target = {
    id: 40,
    occupantGeneration: 9,
    pos: { x: 10, z: 0 },
    rot: 0,
    radius: 3,
  };
  const state = { entities: new Map([[40, target]]) };
  const snapshot = snapshotCombatImpactCue(state, 'combat:damage', {
    targetId: 40,
    applied: 4,
    pos: { x: 12, z: 0 },
  });
  assert.equal(snapshot.cueTargetId, 40);
  assert.equal(snapshot.cueTargetGeneration, 9);
  assert.equal(snapshot.cueOffsetX, 2);
  assert.equal(snapshot.cueOffsetZ, 0);
});

test('a due hit is positioned from the presented target pose, not the stale sim pose', () => {
  const payload = {
    targetId: 40,
    pos: { x: 12, z: 0 },
    cueTargetId: 40,
    cueTargetGeneration: 9,
    cueTargetRot: 0,
    cueOffsetX: 2,
    cueOffsetZ: 0,
  };
  const actors = {
    byId: new Map([[40, { occupantGeneration: 9, pos: { x: 20, z: 0 }, rot: Math.PI / 2 }]]),
    removedAt: () => null,
  };
  const presented = presentedCombatCuePayload('combat:damage', payload, actors, 10);
  assert.ok(presented);
  assert.equal(presented.pos.x, 20);
  assert.ok(Math.abs(presented.pos.z - 2) < 1e-9);
});

test('a hit older than its target despawn is not drawn, while the kill cue remains drawable', () => {
  const actors = {
    byId: new Map(),
    removedAt: (id, generation) => id === 40 && generation === 9 ? { tick: 11 } : null,
  };
  const hit = {
    targetId: 40,
    pos: { x: 12, z: 0 },
    cueTargetId: 40,
    cueTargetGeneration: 9,
  };
  assert.equal(presentedCombatCuePayload('combat:damage', hit, actors, 10), null);
  assert.ok(presentedCombatCuePayload('entity:killed', { ...hit, id: 40 }, actors, 11));
});
