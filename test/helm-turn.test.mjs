import test from 'node:test';
import assert from 'node:assert/strict';
import { makeEntity } from '../src/core/entity.js';
import { makeShipEntitySpec } from '../src/systems/ships.js';
import { resolvePropulsionProfile } from '../src/core/flight/propulsionCatalog.js';
import { stepPropulsion } from '../src/core/flight/propulsionKernel.js';
import { applyFeelEnvelope, deriveEnemyMotionScale } from '../src/data/flightFeelEnvelopes.js';

function helm(id) {
  const body = makeEntity(makeShipEntitySpec(id, { isPlayer: true }));
  const profile = applyFeelEnvelope(resolvePropulsionProfile(body, {}), id, body.flightClass);
  const dt = 1 / 60;
  body.vel.x = profile.maxSpeed ?? profile.combatSpeed;
  body.vel.z = body.rot = body.angVel = 0;
  const step = input => stepPropulsion({ body, profile, dt, input: { velocityVectoring: true, ...input } }).telemetry;
  return { body, profile, step };
}

test('the helm winds up by airframe and still bites on the first powered tick', () => {
  const rises = ['ship_wasp', 'ship_kestrel', 'ship_hornet', 'ship_mule'].map(id => {
    const { profile, step } = helm(id);
    const left = step({ throttle: 1, turn: -1 });
    const right = step({ throttle: 1, turn: 1 });
    assert.ok(left.acceleration.z < 0 && right.acceleration.z > 0, id);
    assert.ok(Math.abs(left.acceleration.z + right.acceleration.z) < 1e-8);
    assert.equal(left.angularAcceleration, -right.angularAcceleration);
    return profile.maxYawRate / right.angularAcceleration;
  });
  assert.ok(rises.every((r, i) => r > 0.05 && (!i || r > rises[i - 1])), rises.join(', '));
  assert.equal(deriveEnemyMotionScale('ship_mule').identity, true);
  assert.deepEqual(deriveEnemyMotionScale('ship_hornet'), deriveEnemyMotionScale('ship_wasp'));
});

test('a powered delta holds the trail through a corner and can break away on release', () => {
  const { body, profile, step } = helm('ship_hornet');
  for (let i = 0; i < 36; i++) {
    const { acceleration: a, angularAcceleration } = step({ throttle: 1, turn: 1 });
    assert.ok(Math.hypot(a.x, a.z) <= Math.max(profile.maxAccel, profile.maxBrakeAccel) + 1e-6);
    body.vel.x += a.x / 60;
    body.vel.z += a.z / 60;
    body.angVel += angularAcceleration / 60;
    body.rot += body.angVel / 60;
  }
  assert.ok(body.rot > 1);
  assert.ok(Math.abs(body.rot - Math.atan2(body.vel.z, body.vel.x)) < 0.26);
  assert.ok(Math.hypot(body.vel.x, body.vel.z) > 0.85 * profile.maxSpeed);
  assert.ok(step({ turn: -1, throttle: 1 }).angularAcceleration < 0);
  assert.equal(step({ throttle: 1 }).targetYawRate, 0);
  const coast = step({ turn: 1 }).acceleration;
  const brake = step({ brake: true }).acceleration;
  assert.ok(Math.hypot(coast.x, coast.z) < Math.hypot(brake.x, brake.z) * 0.4);
});

test('field-drive steering spends no earned speed in either helm setting and stays inside thrust authority', () => {
  for (const id of ['ship_hornet', 'ship_bastion', 'ship_warden']) {
    const { body, profile } = helm(id);
    const speed = profile.maxSpeed * 1.55;
    body.vel.x = speed;
    for (const turn of [-1, 1]) {
      body.rot = turn * 0.55;
      for (const dt of [1 / 30, 1 / 60, 1 / 120]) {
        for (const velocityVectoring of [true, false]) {
          const input = { turn, throttle: 1, velocityVectoring, unvectoredCruiseSteering: !velocityVectoring };
          const { acceleration: a } = stepPropulsion({ body, profile, dt, input }).telemetry;
          assert.ok(turn * a.z > 0);
          assert.ok(Math.hypot(a.x, a.z) <= profile.maxAccel + 1e-7);
          assert.ok(Math.abs(Math.hypot(speed + a.x * dt, a.z * dt) - speed) < 1e-8);
        }
      }
    }
  }
});

test('the pilot can boost on top of a sling while navigation still flies the field drive rating', () => {
  const { body, profile, step } = helm('ship_hornet');
  body.vel.x = 280;
  const burn = { boost: true, throttle: 1, boostFrom: body.vel.x };
  const allowance = profile.maxSpeed * (profile.boostSpeedMult - 1);
  assert.ok(Math.abs(step(burn).targetVelocity.x - body.vel.x - allowance) < 1e-8);
  assert.equal(step({ ...burn, velocityVectoring: false }).targetVelocity.x, profile.boostMaxSpeed);
  assert.ok(step({ throttle: -1, manualReverse: true }).acceleration.x < 0);
  assert.ok(step({ brake: true }).acceleration.x < 0);
  assert.equal(step({}).acceleration.x, 0);
});

test('no anticipatory steering while aiming independently, swinging or spending an earned impulse', () => {
  const { step } = helm('ship_hornet');
  for (const modifier of [{ velocityVectoring: false }, { anchoredOrbit: true }, { orbitYawRate: 1 },
    { aimSteered: true }, { physicsEarnedMomentum: true }, { assistMode: 'newtonian' }, { brake: true }]) {
    assert.equal(step({ throttle: 1, turn: 1, ...modifier }).acceleration.z, 0);
  }
});
