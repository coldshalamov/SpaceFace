import assert from 'node:assert/strict';
import test from 'node:test';
import {
  combatCueRidesLeadClock,
  createRequiredCombatOutcomeConsumer,
  createRequiredCombatOutcomeProducer,
  reliableImpactCuePayload,
  stampCapturedImpactCue,
  isRequiredCombatOutcome,
  presentedCombatCuePayload,
  snapshotCombatImpactCue,
} from '../src/runtime/requiredCombatOutcomes.js';

import { projectBridgeEvent } from '../src/sim/runtime/simEventBridge.js';

test('worker impact owns one detached contact and preserves the hidden exit witness', () => {
  const exitPoint = { x: 13, z: 0 };
  Object.defineProperty(exitPoint, 'entryPoseExit', { value: Object.freeze({ x: 14, z: 0 }) });
  const receipt = { targetId: 40, pos: { x: 12, z: 0 }, exitPoint,
    damagePacket: { channels: { kinetic: 8 } } };
  const target = { pos: { x: 10, z: 0 }, occupantGeneration: 3 };
  const state = { entities: new Map([[40, target]]) };
  const wire = projectBridgeEvent('projectile:hit', receipt);
  assert.equal(snapshotCombatImpactCue(state, 'projectile:hit', receipt, wire.flat), wire.flat);
  receipt.damagePacket.channels.kinetic = 0;
  receipt.pos.x = 7;
  assert.equal(wire.flat.damagePacket.channels.kinetic, 8);
  assert.equal(wire.flat.pos.x, 12);
  assert.equal(wire.flat.cueOffsetX, 2);
  assert.equal(wire.flat.entryPoseExit.x, 14);
  assert.equal(receipt.cueTargetId, undefined);
  const bad = projectBridgeEvent('fixture', { hulls: [{ detail: new Map() }] });
  assert.equal(bad.hits.path, 'hulls[0].detail');
});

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

test("the player's own shot cues ride the lead clock past an earlier cue still waiting on the presented clock", () => {
  const dispatched = [];
  const consumer = createRequiredCombatOutcomeConsumer({
    dispatch: (record) => { dispatched.push(`${record.kind}@${record.tick}`); return true; },
    ridesLeadClock: (record) => combatCueRidesLeadClock(record.kind, record.payload, 21),
  });
  consumer.reset(3);
  const enemyHit = { kind: 'projectile:hit', tick: 10, payload: { targetId: 21, ownerId: 40, projectileId: 7 } };
  const fire = { kind: 'combat:fire', tick: 11, payload: { ownerId: 21, weaponId: 'w' } };
  const ownHit = { kind: 'projectile:hit', tick: 12, payload: { targetId: 40, ownerId: 21, projectileId: 8 } };
  const kill = { kind: 'entity:killed', tick: 12, payload: { id: 40, killerId: 21 } };
  consumer.accept(batch(3, [enemyHit, fire, ownHit, kill]));

  // Everyone else is drawn at tick 8; the player's ship is drawn at tick 11.
  consumer.cover({ epoch: 3, coverageTick: 14, gameplayCommit: 20, outcomeSequence: 4, presentedTick: 8, leadTick: 11 });
  assert.deepEqual(dispatched, ['combat:fire@11'], 'the muzzle cue fires with the gun that is drawn');
  assert.equal(consumer.acknowledgement(), null, 'the acknowledged prefix waits for the earlier cue');

  // The hit lands the frame the player's bolt arrives, and the kill burst with it: the dead body
  // leaves the scene on the newest commit, so its burst cannot wait for the delayed pose clock.
  consumer.cover({ epoch: 3, coverageTick: 14, gameplayCommit: 20, outcomeSequence: 4, presentedTick: 9, leadTick: 12 });
  assert.deepEqual(dispatched, ['combat:fire@11', 'projectile:hit@12', 'entity:killed@12']);

  consumer.cover({ epoch: 3, coverageTick: 14, gameplayCommit: 20, outcomeSequence: 4, presentedTick: 10, leadTick: 13 });
  assert.deepEqual(dispatched, ['combat:fire@11', 'projectile:hit@12', 'entity:killed@12', 'projectile:hit@10']);
  assert.deepEqual(consumer.acknowledgement(), { epoch: 3, sequence: 4 }, 'played cues are not replayed');
});

test('a hit the full outcome ring refused still paints from its reliable copy', () => {
  const producer = createRequiredCombatOutcomeProducer({ capacity: 2 });
  producer.reset(1);
  const reliable = [];
  for (let n = 0; n < 3; n++) {
    const event = { t: 'entity:killed', p: { id: 40 + n, killerId: 21 } };
    const captured = producer.capture({ kind: event.t, tick: 10, payload: event.p });
    assert.equal(stampCapturedImpactCue(event, captured), false, 'the reliable copy is always sent');
    reliable.push(event);
  }
  assert.equal(producer.getStats().overflow, 1);
  const painted = reliable.map(event => reliableImpactCuePayload(event, event.p).reliableGameplayFact !== true);
  assert.deepEqual(painted, [false, false, true],
    'captured cues wait for the picture lane; the refused one presents late instead of never');

  // A receipt that never had a picture copy (lane off, outside flight) is untouched.
  const plain = { t: 'combat:damage', p: { targetId: 9, applied: 2 } };
  assert.equal(reliableImpactCuePayload(plain, plain.p), plain.p);
  // Non-impact outcomes keep the old rule: a captured one leaves the reliable lane.
  assert.equal(stampCapturedImpactCue({ t: 'combat:fire', p: {} }, true), true);
  assert.equal(stampCapturedImpactCue({ t: 'combat:fire', p: {} }, false), false);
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
