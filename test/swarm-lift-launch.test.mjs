// An opening prop and an F-released plate use the same Rapier bodies. No
// scripted stops, collision receipts or direct changes to flight after release.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';
import { queuePhysicsImpulse } from '../src/core/physicsAuthority.js';
import { FOUNDRY_FLOOR_LAW } from '../src/data/arenaFloorLaw.js';
import { LIFT_PANELS, LIFT_TOP_Y } from '../src/data/foundryDoor.js';
import { liftContact } from '../src/systems/foundryGateCover.js';

const dt = 1 / 60;
const law = { ...FOUNDRY_FLOOR_LAW, at: { x: -750, z: 120 }, halfX: 2600, halfZ: 2000 };
const door = { halfWidth: 72, pos: { x: -2178, z: -2200 } };
const at = (x, z, y = 0) => ({ x: door.pos.x + x, y, z: door.pos.z + z });

function load(id, x, z, { plate = false, y = 0, vx = 0, vz = 0 } = {}) {
  const radius = plate ? 10 : 18, mass = 10;
  const angle = plate ? Math.PI / 3 : 0;
  return {
    id, type: plate ? 'wreck' : 'prop', alive: true, radius, mass,
    pos: at(x, z, y), vel: { x: vx, y: 0, z: vz }, rot: 0, angVel: 0, data: {},
    quat: { x: Math.sin(angle / 2), y: 0, z: 0, w: Math.cos(angle / 2) },
    physicsBody: { schemaVersion: 1, radius, mass, inertiaY: 0.4 * mass * radius * radius,
      dynamic: true, ccd: true, revision: 0 },
  };
}

function run(owner, bodies, frames) {
  for (let i = 0; i < frames; i++) {
    owner.syncFromEntities(bodies);
    owner.step(dt);
  }
}

test('a ten-ton launch strikes the closed lift from either face without tunnelling or gaining speed', async (t) => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: dt, publishTelemetry: false });
  try {
    const lift = { door, aperture: 0 };
    owner.setFloorLaw(law, lift);
    const prop = load(1, 65, -22), reverse = load(2, -65, 24);
    const bodies = [prop, reverse];
    owner.syncFromEntities(bodies);
    owner.setFrameOrigin({ x: -2100, z: -2000 }, 1);
    for (const b of bodies) {
      assert.ok(queuePhysicsImpulse(b, { x: (b === prop ? -340 : 340) * b.mass, y: 0, z: 26 * b.mass }));
    }
    run(owner, bodies, 18);
    for (const b of bodies) {
      const side = b === prop ? 1 : -1;
      t.diagnostic(JSON.stringify({ side, pos: b.pos, vel: b.vel, spin: b.angVel }));
      assert.ok(side * (b.pos.x - door.pos.x) > 10, JSON.stringify(b.pos));
      assert.ok(side * b.vel.x > 0 && Math.abs(b.vel.x) < 340, JSON.stringify(b.vel));
      assert.ok(Math.hypot(b.vel.x, b.vel.y, b.vel.z) < 340, 'a head-on blow spends motion on steel');
    }
  } finally { owner.dispose(); }
});

test('a glancing launch slides along the steel and picks up spin', async (t) => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: dt, publishTelemetry: false });
  try {
    owner.setFloorLaw(law, { door, aperture: 0 });
    const prop = load(1, 36, -42, { vx: -130, vz: 260 });
    run(owner, [prop], 17);
    t.diagnostic(JSON.stringify({ pos: prop.pos, vel: prop.vel, spin: prop.angVel, q: prop.quat }));
    assert.ok(prop.pos.x > door.pos.x + 10);
    assert.ok(prop.pos.z > door.pos.z && prop.vel.z > 130, 'most of the slide survives');
    assert.ok(Math.hypot(prop.quat.x, prop.quat.y, prop.quat.z) > 0.01, 'a real torque arm');
  } finally { owner.dispose(); }
});

test('the sliding gap, its outside edge and the space above the lintel respect a tilted plate', async () => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: dt, publishTelemetry: false });
  try {
    const lift = { door, aperture: 0 };
    owner.setFloorLaw(law, lift);
    const plate = { plate: true, vx: -420 };
    const gap = load(1, 32, 29, plate), side = load(2, 32, -79, plate);
    const high = load(3, 32, 55, { ...plate, y: LIFT_TOP_Y + 8.5 });
    const clipped = load(4, 32, -47, plate);
    const bodies = [gap, side, high, clipped];
    owner.syncFromEntities(bodies);
    lift.aperture = 0.5;
    owner.setFloorLaw(law, lift);
    for (const b of bodies) {
      assert.ok(liftContact(lift, b.pos, at(-24, b.pos.z - door.pos.z, b.pos.y), b.radius),
        'the broad sphere alone would block all four');
    }
    run(owner, bodies, 9);
    for (const b of [gap, side, high]) {
      assert.ok(b.pos.x < door.pos.x - 20 && b.vel.x < -410, JSON.stringify([b.id, b.pos, b.vel]));
    }
    assert.ok(clipped.pos.x > door.pos.x && clipped.vel.x > 0, JSON.stringify(clipped.vel));
  } finally { owner.dispose(); }
});

test('no hidden panels on full retraction, break, restart or return to open space', async () => {
  const owner = await createSg02DynamicBodyOwner({ fixedDt: dt, publishTelemetry: false });
  try {
    const lift = { door, aperture: 0 };
    const count = () => owner.world.colliders.len();
    owner.setFloorLaw(law);
    const deck = count(), fixed = owner.world.bodies.len();
    const unobstructed = load(2, 60, 0, { vx: -340 });
    run(owner, [unobstructed], 17);
    owner.syncFromEntities([]);
    owner.setFloorLaw(law, lift);
    owner.setFloorLaw(law, lift);
    assert.equal(count(), deck + 2 * LIFT_PANELS);
    assert.equal(owner.world.bodies.len(), fixed);
    lift.aperture = 1;
    owner.setFloorLaw(law, lift);
    assert.equal(count(), deck);
    const prop = load(1, 60, 0, { vx: -340 });
    run(owner, [prop], 17);
    assert.ok(prop.pos.x < door.pos.x - 26 && prop.vel.x < -330);
    assert.deepEqual([prop.pos, prop.vel, prop.quat], [unobstructed.pos, unobstructed.vel, unobstructed.quat]);
    owner.syncFromEntities([]);
    lift.aperture = 0;
    owner.setFloorLaw(law, lift);
    assert.equal(count(), deck + 2 * LIFT_PANELS);
    owner.setFloorLaw(law, null);
    assert.equal(count(), deck);
    owner.setFloorLaw(law, { door: { ...door }, aperture: 0 });
    assert.equal(count(), deck + 2 * LIFT_PANELS);
    owner.setFloorLaw(null);
    assert.equal(count(), 0);
    assert.equal(owner.world.bodies.len(), 0);
    const free = load(3, 60, 0, { vx: -340 });
    run(owner, [free], 17);
    assert.ok(free.pos.x < door.pos.x - 26 && free.vel.y === 0, 'open space keeps the original plane');
  } finally { owner.dispose(); }
});
