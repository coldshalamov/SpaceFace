import { hasStepSpatialQuery } from '../src/core/spatialQuery.js';
import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { stampOccupantGeneration } from '../src/core/entity.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { sampleFieldAcceleration } from '../src/core/fields/fieldKernel.js';
import { fieldBodyProfile } from '../src/core/fields/fieldReadModel.js';
import { fields as fieldOwner } from '../src/systems/fields.js';
import { activityClassificationCurrent, ensureActivityClassified } from '../src/world/activityRuntime.js';

test('wired overlapping wells use grid membership and deliver one impulse per body', () => {
  const sim = createSimulation({ seed: 'field-accelerator-batching', bus: createBus(), systems: [fieldOwner] });
  const state = sim.state;
  const fieldsSys = sim.registry.get('fields');
  state.mode = 'flight';
  const body = sim.spawn({
    type: 'wreck',
    pos: { x: 18, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    radius: 3,
    physicsBody: {
      schemaVersion: 1,
      dynamic: true,
      mass: 40,
      radius: 3,
      inertiaY: 90,
      revision: 0,
    },
    data: {},
  });

  fieldsSys.registerExternal({
    id: 'batch-well-a',
    kind: 'well',
    center: { x: 0, z: 0 },
    radius: 100,
    strength: 90,
    ownerId: 'owner-a',
  });
  fieldsSys.registerExternal({
    id: 'batch-well-b',
    kind: 'well',
    center: { x: 5, z: 0 },
    radius: 100,
    strength: 70,
    ownerId: 'owner-b',
  });

  sim.step();
  assert.ok(hasStepSpatialQuery(state), 'core published the step grid before field admission');

  const membership = fieldsSys._affected.get(body);
  assert.ok(membership, 'body is admitted');
  assert.equal(membership.length, 2, 'both overlapping wells remain admitted');
  assert.deepEqual(
    membership.map((field) => field.id).sort(),
    ['batch-well-a', 'batch-well-b'],
  );

  const command = consumePhysicsCommand(body);
  assert.equal(command.impulses.length, 1, 'field force is flattened into one impulse per body per tick');
  assert.ok(command.impulses[0].x < 0, 'the summed well impulse points toward the wells');

  const accepted = fieldsSys.readAcceptedFieldAcceleration(body);
  assert.ok(accepted, 'accepted acceleration receipt is readable');
  assert.equal(accepted.tick, state.tick);
  assert.ok(accepted.ax < 0, 'accepted acceleration points toward the wells');
  assert.deepEqual(
    (fieldsSys.readAcceptedFieldOwnerIds(body) || []).sort(),
    ['owner-a', 'owner-b'],
  );
});

test('overlapping pins keep the winning status separate from summed force and forget the prior occupant', t => {
  const sim = createSimulation({ seed: 42, systems: [fieldOwner] });
  t.after(() => sim.dispose());
  const { state } = sim, owner = sim.registry.get('fields');
  state.mode = 'flight';
  state.simTime = 10;
  const body = sim.spawn({ type: 'wreck', pos: { x: 20, z: 0 }, vel: { x: 0, z: 0 }, radius: 3,
    physicsBody: { schemaVersion: 1, dynamic: true, mass: 40, radius: 3, inertiaY: 90, revision: 0 } });
  const add = (id, kind, strength, createdAt, x = 0) => owner._kernel.register({
    id, kind, center: { x, z: 0 }, radius: 100, ownerId: 101, strength, createdAt, durationS: Infinity,
  });
  add('a', 'well', 20, 1);
  add('b', 'well', 30, 1);
  add('c', 'repulsor', 10, 2); // Newer polarity wins even though weaker.
  add('d', 'well', 500, 1);   // Older, still contributes to the force.
  add('e', 'well', 700, 3, 20); // At the center, so no acceleration or pin.
  sim.step();
  const pin = () => state.fields.familyRead.pin.rows.find(row => row.id === body.id && row.phase === 'held');
  assert.equal(pin().fieldId, 'c');
  assert.equal(state.combat.entities[body.id].pendingStatuses[0].actionId, 'field:c');
  const expected = sampleFieldAcceleration(body.pos, null, owner.kernelList(), state.simTime, fieldBodyProfile(body, state));
  const impulses = consumePhysicsCommand(body).impulses;
  assert.equal(impulses.length, 1);
  assert.equal(impulses[0].x, expected.ax * 40 * (1 / 60));
  for (const id of ['c', 'd', 'e']) owner._kernel.unregister(id);
  sim.step();
  assert.equal(pin().fieldId, 'b', 'stronger field of the same polarity');
  stampOccupantGeneration(state, body);
  owner._kernel.unregister('b');
  sim.step();
  assert.equal(pin().fieldId, 'a', 'no stronger pin survives slot reuse');
});

test('classified fields catch loose debris through the step grid and leave dormant terrain asleep', t => {
  const classify = { name: 'classify', update(dt, state) { ensureActivityClassified(state); } };
  // Weapons run after tactical AI classifies the world and before the field pass.
  const fire = { name: 'fire', update(dt, state) {
    if (state.tick === 2) sim.helpers.spawnGunBolt({
      pos: { x: 50, y: 0, z: 0 }, vel: { x: 800, y: 0, z: 0 }, radius: 1, ttl: 2,
      ownerId: state.playerId, data: { kind: 'bullet' },
    });
  } };
  const sim = createSimulation({ seed: 51, systems: [classify, fire, fieldOwner] });
  t.after(() => sim.dispose());
  const { state } = sim;
  state.mode = 'flight';
  const pilot = sim.spawn({ type: 'ship', pos: { x: 0, z: 0 }, radius: 10, collides: true });
  state.playerId = pilot.id;
  const spawn = (type, x, collides, data = {}) => sim.spawn({
    type, pos: { x, z: 0 }, radius: 3, collides, data,
    physicsBody: { dynamic: true, mass: 40, radius: 3, inertiaY: 90 },
  });
  const debris = spawn('debris', 10018, false);
  const chunk = spawn('asteroid', 10020, false, { majorDebris: true });
  const cargo = spawn('payload', 10022, false);
  const dormant = spawn('asteroid', 10024, true);
  const fields = sim.registry.get('fields');
  fields.registerExternal({ id: 'debris-well', kind: 'well', center: { x: 10000, z: 0 },
    radius: 64, strength: 90, ownerId: 'salvor' });
  sim.step();
  assert.ok(activityClassificationCurrent(state));
  assert.ok(hasStepSpatialQuery(state));
  assert.equal(dormant._physicsPartition, 0);
  for (const body of [debris, chunk, cargo]) {
    assert.ok(fields.readAcceptedFieldAcceleration(body)?.ax < 0, body.type);
    assert.equal(consumePhysicsCommand(body).impulses.length, 1);
  }
  assert.equal(fields.readAcceptedFieldAcceleration(dormant), null);
  sim.step();
  assert.equal(state.entityIndex.projectiles.length, 1);
  assert.equal(activityClassificationCurrent(state), false, 'the shot changed membership after classification');
  assert.equal(fields.readAcceptedFieldAcceleration(dormant), null, 'firing must not wake unrelated terrain');
  assert.equal(fields.readAcceptedFieldAcceleration(debris)?.tick, state.tick);
});

test('wired fast radial sampling matches the kernel profile for a physical mission fx body', () => {
  const sim = createSimulation({ seed: 'field-accelerator-fx-profile', bus: createBus(), systems: [fieldOwner] });
  const state = sim.state;
  const fieldsSys = sim.registry.get('fields');
  state.mode = 'flight';
  const body = sim.spawn({
    type: 'fx',
    pos: { x: 18, y: 0, z: 0 },
    vel: { x: 0, y: 0, z: 0 },
    radius: 3,
    collides: true,
    physicsBody: {
      schemaVersion: 1,
      dynamic: true,
      mass: 40,
      radius: 3,
      inertiaY: 90,
      revision: 0,
    },
    data: { mercyService: true },
  });
  fieldsSys.registerExternal({
    id: 'fx-profile-well',
    kind: 'well',
    center: { x: 0, z: 0 },
    radius: 100,
    strength: 90,
    ownerId: 'owner-a',
  });

  sim.step();

  const field = fieldsSys.kernelList().find((row) => row.id === 'fx-profile-well');
  const profile = fieldBodyProfile(body, state);
  profile.primed = false;
  const expected = { ax: 0, az: 0 };
  sampleFieldAcceleration(body.pos, null, [field], state.simTime, profile, expected);
  const accepted = fieldsSys.readAcceptedFieldAcceleration(body);
  assert.ok(accepted, 'physical mission fx accepted the field impulse');
  assert.equal(accepted.ax, expected.ax);
  assert.equal(accepted.az, expected.az);
  assert.equal(fieldsSys._wellContributions.count, 1, 'fast radial sampling still writes the well receipt');
  assert.equal(fieldsSys._wellContributions.entries[0].field, field);
  assert.equal(fieldsSys._wellContributions.entries[0].ax, expected.ax);
  assert.equal(fieldsSys._wellContributions.entries[0].az, expected.az);
});
