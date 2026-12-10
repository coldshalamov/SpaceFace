import test from 'node:test';
import assert from 'node:assert/strict';

import { createSimulation } from '../src/core/sim.js';
import { createBus } from '../src/core/eventBus.js';
import { consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { normalizeField, sampleFieldAcceleration } from '../src/core/fields/fieldKernel.js';
import { fieldBodyProfile } from '../src/core/fields/fieldReadModel.js';
import { createFieldStepAccelerator } from '../src/core/fields/fieldStepAccelerator.js';
import { fields as fieldOwner } from '../src/systems/fields.js';
import { FIELD_FLAGS } from '../src/data/fields.js';

function physicalBody(id, x, z = 0) {
  return {
    id,
    occupantGeneration: 1,
    type: 'wreck',
    alive: true,
    pos: { x, y: 0, z },
    vel: { x: 0, y: 0, z: 0 },
    radius: 3,
    mass: 40,
    physicsBody: {
      schemaVersion: 1,
      dynamic: true,
      mass: 40,
      radius: 3,
      inertiaY: 90,
      revision: 0,
    },
    data: {},
  };
}

function acceleratorSys(state) {
  return {
    state,
    helpers: {},
    _evidenceRows: new WeakMap(),
    _evidenceAmbiguous: { kind: 'field', tick: 0, provenance: null },
    _noteFamilyPin() {},
    _considerMassState() {},
    _noteInertFieldPass() {},
    _noteFieldComboTouches() {},
  };
}

test('accelerator keeps dense-slot admission unique when high ids grow the seen stamp table', () => {
  const low = physicalBody(1, 8);
  const high = physicalBody(5000, 12);
  const state = {
    entities: new Map([[low.id, low], [high.id, high]]),
    entityList: [low, high],
    entityIndex: {
      __spacefaceEntityIndexV1: true,
      pickups: [],
      wrecks: [low],
      payloads: [],
      mines: [],
    },
    spatialHash: {
      diagnostics: { activeBuckets: 1 },
      queryRadius(_x, _z, _r, out) {
        // Spatial order matters: the low id is stamped first, the 5000 id grows
        // the dense stamp table, then the loose lane visits the low id again.
        out.push(low, high);
        return out;
      },
    },
    world: {},
    simTime: 1,
    tick: 60,
  };
  const sys = acceleratorSys(state);
  const field = normalizeField({
    id: 'dedupe-well',
    kind: 'well',
    center: { x: 0, z: 0 },
    radius: 100,
    strength: 40,
    durationS: 10,
    createdAt: 0,
  });
  const fieldsList = [field];
  const accelerator = createFieldStepAccelerator();
  accelerator.clearAffected();
  const metaSummary = accelerator.prepareFieldMetas(sys, fieldsList, null, state.tick);
  accelerator.runMembershipPass(
    sys, state, {}, fieldsList, metaSummary, new Set(), false,
    { record() {} }, false, 0,
  );

  assert.equal(accelerator.affectedView.size, 2);
  assert.equal(accelerator.affectedView.get(low)?.length, 1);
  assert.equal(accelerator.affectedView.get(high)?.length, 1);
  assert.equal(accelerator.affectedView.get(low)?.[0], field);
});

test('wired overlapping wells batch spatial membership into one gather, one impulse, and one accepted receipt', () => {
  const priorEnabled = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = true;
  try {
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

    let spatialGathers = 0;
    state.spatialHash.diagnostics.activeBuckets = 1;
    state.spatialHash.queryRadius = (x, z, radius, out) => {
      spatialGathers++;
      const rr = radius * radius;
      for (const entity of state.entityList) {
        if (!entity || !entity.pos) continue;
        const dx = entity.pos.x - x;
        const dz = entity.pos.z - z;
        if (dx * dx + dz * dz <= rr) out.push(entity);
      }
      return out;
    };

    sim.step();

    assert.equal(spatialGathers, 1, 'two overlapping radial fields share one union gather');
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
  } finally {
    FIELD_FLAGS.enabled = priorEnabled;
  }
});

test('wired fast radial sampling matches the kernel profile for a physical mission fx body', () => {
  const priorEnabled = FIELD_FLAGS.enabled;
  FIELD_FLAGS.enabled = true;
  try {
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
  } finally {
    FIELD_FLAGS.enabled = priorEnabled;
  }
});
