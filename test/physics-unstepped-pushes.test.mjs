// A body physics is not stepping drains nothing, so the command queue itself must not add up the
// absence. A steady pull once woke a survey core, and a sling ring a barge, at thousands of WU/s.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  consumeAnchoredPhysicsImpulse, consumePhysicsCommand, queuePhysicsImpulse, queuePhysicsTorqueImpulse,
} from '../src/core/physicsAuthority.js';
import { SIM_TIER } from '../src/world/activityClassification.js';
import { refreshPhysicsPartition } from '../src/world/activityAdmission.js';

const TICKS = 1800;

function hull(tier, extra = {}) {
  const entity = {
    id: 41, type: 'ship', alive: true, mass: 20, radius: 8, occupantGeneration: 1,
    pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, activity: { simTier: tier }, ...extra,
  };
  refreshPhysicsPartition(entity);
  return entity;
}

function total(rows, axis = 'x') {
  return rows.reduce((sum, row) => sum + row[axis], 0);
}

test('a steady pull on a sleeping hull is worth one tick when it wakes, not the whole absence', () => {
  for (const evidence of [null, { kind: 'sorter_draw' }]) {
    const sleeper = hull(SIM_TIER.S3_DORMANT);
    for (let tick = 0; tick < TICKS; tick++) {
      queuePhysicsImpulse(sleeper, { x: 3, z: 0 }, evidence && { ...evidence, tick });
      queuePhysicsTorqueImpulse(sleeper, { y: 2 }, evidence && { ...evidence, tick });
    }
    const command = consumePhysicsCommand(sleeper);
    assert.equal(total(command.impulses), 3);
    assert.equal(total(command.torqueImpulses, 'y'), 2);
  }
});

test('a hull physics is stepping still adds up every push of the tick', () => {
  const awake = hull(SIM_TIER.S0_EXACT);
  queuePhysicsImpulse(awake, { x: 3, z: 0 }, { kind: 'sorter_draw' });
  queuePhysicsImpulse(awake, { x: 3, z: 0 }, { kind: 'sorter_draw' });
  queuePhysicsImpulse(awake, { x: 3, z: 0 });
  assert.equal(total(consumePhysicsCommand(awake).impulses), 9);
});

test('a one-off queued on a sleeping hull arrives whole, beside a steady push from another source', () => {
  const sleeper = hull(SIM_TIER.S3_DORMANT);
  queuePhysicsImpulse(sleeper, { x: 0, z: 900 });
  queuePhysicsImpulse(sleeper, { x: 0, z: 70 }, { tag: 'launch_kick', actorId: 7 });
  for (let tick = 0; tick < TICKS; tick++) {
    queuePhysicsImpulse(sleeper, { x: 3, z: 0 }, { tick, provenance: 'sector-fence' });
    queuePhysicsImpulse(sleeper, { x: 1, z: 0 });
  }
  const { impulses } = consumePhysicsCommand(sleeper);
  assert.equal(total(impulses, 'z'), 970, 'both kicks are still owed');
  assert.equal(total(impulses), 3, 'and one tick of the fence, the weaker unnamed push dropped');
});

test('a steer on a sleeping hull keeps its latest correction, and the next absence starts clean', () => {
  const sleeper = hull(SIM_TIER.S2_ABSTRACT);
  queuePhysicsImpulse(sleeper, { x: 500, z: 0 }, { provenance: 'helix_steer', tick: 1 });
  queuePhysicsImpulse(sleeper, { x: -40, z: 0 }, { provenance: 'helix_steer', tick: 2 });
  assert.equal(total(consumePhysicsCommand(sleeper).impulses), -40);
  queuePhysicsImpulse(sleeper, { x: 12, z: 0 }, { provenance: 'helix_steer', tick: 3 });
  assert.equal(total(consumePhysicsCommand(sleeper).impulses), 12);
});

test('a moored hull asleep does not bank recoil either', () => {
  const moored = hull(SIM_TIER.S3_DORMANT, { physicsBody: { dynamic: false, mass: 20, anchorRecoil: {
    rest: { x: 0, z: 0 }, x: 0, z: 0, vx: 0, vz: 0 } }, type: 'wreck', data: { isLandmark: true, moored: true } });
  for (let tick = 0; tick < TICKS; tick++) queuePhysicsImpulse(moored, { x: 40, z: 0 });
  assert.equal(consumeAnchoredPhysicsImpulse(moored).x, 2, 'one push of 40 on mass 20');
});
