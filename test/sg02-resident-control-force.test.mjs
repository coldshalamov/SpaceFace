import assert from 'node:assert/strict';
import test from 'node:test';

import { writePhysicsControl } from '../src/core/physicsAuthority.js';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { SIM_TIER } from '../src/world/activityClassification.js';

const DT = 1 / 60;

function controlRock(id, x, tier = SIM_TIER.S3_DORMANT) {
  return {
    id, occupantGeneration: 1, type: 'asteroid', alive: true,
    radius: 8, mass: 400,
    pos: { x, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, angVel: 0,
    flags: {}, data: {},
    activity: { simTier: tier, pinnedExact: false },
    physicsBody: {
      schemaVersion: 1, radius: 8, mass: 400, inertiaY: 12800,
      dynamic: true, ccd: false, revision: 0,
    },
  };
}

test('identical repeated control reuses the resident force exactly one tick per command', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const rock = controlRock(1, 0, SIM_TIER.S1_NEAR);
    owner.syncFromEntities([rock]);
    owner.step(DT, 0);
    const rec = owner.records.get(rock.id);
    let writes = 0;
    let resets = 0;
    const addForce = rec.body.addForce.bind(rec.body);
    const addTorque = rec.body.addTorque.bind(rec.body);
    const resetForces = rec.body.resetForces.bind(rec.body);
    const resetTorques = rec.body.resetTorques.bind(rec.body);
    rec.body.addForce = (...args) => { writes++; return addForce(...args); };
    rec.body.addTorque = (...args) => { writes++; return addTorque(...args); };
    rec.body.resetForces = wake => { resets++; return resetForces(wake); };
    rec.body.resetTorques = wake => { resets++; return resetTorques(wake); };

    for (let t = 1; t <= 6; t++) {
      writePhysicsControl(rock, { force: { x: 480, z: 0 }, maxSpeed: 100 });
      owner.step(DT, t);
    }
    assert.equal(writes, 2, 'only the first identical command crosses into Rapier');
    assert.equal(resets, 0, 'a continuously renewed identical command is not cleared and rewritten');

    owner.step(DT, 7);
    assert.equal(resets, 2, 'the resident force still ends on the first tick without a command');
  } finally { owner.dispose(); }
});

test('a sleep-eligible body keeps wake-writing a renewed low control force', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  try {
    const rock = controlRock(2, 200);
    owner.syncFromEntities([rock]);
    owner.step(DT, 0);
    const rec = owner.records.get(rock.id);
    let writes = 0;
    const addForce = rec.body.addForce.bind(rec.body);
    const addTorque = rec.body.addTorque.bind(rec.body);
    rec.body.addForce = (...args) => { writes++; return addForce(...args); };
    rec.body.addTorque = (...args) => { writes++; return addTorque(...args); };

    for (let t = 1; t <= 241; t++) {
      writePhysicsControl(rock, { force: { x: 0.001, z: 0 }, maxSpeed: 100 });
      owner.step(DT, t);
      if (t === 120 || t === 241) {
        assert.equal(rec.body.isSleeping(), false, `low-force control keeps the body awake at tick ${t}`);
      }
    }
    assert.equal(writes, 482, 'sleep-eligible repeated control preserves every native force and torque wake write');

    owner.step(DT, 242);
    assert.equal(rec.body.isSleeping(), false, 'the no-command clear does not leave the body asleep');
  } finally { owner.dispose(); }
});
