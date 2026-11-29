import assert from 'node:assert/strict';
import test from 'node:test';

import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { setSimCoreFlags } from '../src/core/simCoreFlags.js';
import { SIM_TIER } from '../src/world/activityClassification.js';

const DT = 1 / 60;

function dormantRock(id, x, speed = 0) {
  return {
    id, occupantGeneration: 1, type: 'asteroid', alive: true, radius: 8, mass: 400,
    pos: { x, z: 0 }, vel: { x: speed, z: 0 }, rot: 0, angVel: 0,
    flags: {}, data: {}, activity: { simTier: SIM_TIER.S3_DORMANT },
    physicsBody: { schemaVersion: 1, radius: 8, mass: 400, inertiaY: 12800,
      dynamic: true, ccd: false, revision: 0 },
  };
}

async function run(nativeActiveReadback) {
  setSimCoreFlags({ nativeActiveReadback, s0BodySleep: false });
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const striker = dormantRock(1, -42);
    const target = dormantRock(2, 0);
    const drifting = dormantRock(3, 300, 0.02);
    const ballast = Array.from({ length: 64 }, (_, i) => dormantRock(i + 4, 500 + i * 40));
    const entities = [striker, target, drifting, ...ballast];
    owner.syncFromEntities(entities);
    const eachActive = owner.world.forEachActiveRigidBody.bind(owner.world);
    const ballastBody = owner.records.get(ballast[0].id).body;
    const isSleeping = ballastBody.isSleeping.bind(ballastBody);
    let enumerations = 0;
    let ballastSleepReads = 0;
    owner.world.forEachActiveRigidBody = callback => { enumerations++; eachActive(callback); };
    ballastBody.isSleeping = () => { ballastSleepReads++; return isSleeping(); };
    const frames = [];
    for (let tick = 0; tick < 240; tick++) {
      if (tick === 180) {
        assert.equal(striker.physicsSleeping, true);
        assert.equal(target.physicsSleeping, true);
        assert.equal(drifting.physicsSleeping, true);
        assert.ok(queuePhysicsImpulse(striker, { x: 40_000, z: 0 }));
      }
      owner.step(DT, tick);
      const tail = owner.completedOrchardTail();
      const contacts = owner.publishCompletedOrchardContacts(tail, () => owner.drainContactImpacts());
      frames.push({
        contacts,
        bodies: entities.slice(0, 4).map(entity => {
          const record = owner.records.get(entity.id);
          return [entity.pos.x, entity.pos.z, entity.vel.x, entity.vel.z, entity.rot, entity.angVel,
            entity.physicsSleeping, record._postStepReadTick, record._postStepSleepSkip];
        }),
      });
    }
    return { frames, enumerations, ballastSleepReads, native: owner.exportWorldSnapshot().snapshot };
  } finally {
    owner.dispose();
  }
}

test('native active-body readback elides stable sleepers and keeps sleep transitions, wakes and impacts exact', async () => {
  try {
    const baseline = await run(false);
    const compact = await run(true);
    assert.equal(baseline.enumerations, 0);
    assert.ok(compact.enumerations > 60, 'the dormant majority enters compact readback');
    assert.ok(baseline.ballastSleepReads - compact.ballastSleepReads >= compact.enumerations,
      'each compact solve removes a sleep-vote WASM call for an untouched ballast body');
    assert.equal(compact.frames[180].bodies[0][6], false, 'queued impulse wakes the striker');
    assert.ok(compact.frames.slice(181).some(frame => frame.bodies[1][6] === false
      && frame.contacts.some(row => row.aId === 1 && row.bId === 2)), 'solver wakes the target and records the hit');
    assert.deepEqual(compact.frames, baseline.frames);
    assert.equal(compact.native, baseline.native);
  } finally {
    setSimCoreFlags(null);
  }
});
