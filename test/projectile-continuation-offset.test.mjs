// A bounced projectile pays the one-pad de-penetration exactly once. Projectiles are no longer Rapier
// bodies (owner decision: bullets fly in src/core/projectileFlight.js), so this holds the flight
// kernel to the same rule the Rapier owner used to enforce.
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { queueProjectileContinuation, consumeProjectileContinuation, consumePhysicsCommand } from '../src/core/physicsAuthority.js';
import { flyProjectiles } from '../src/core/projectileFlight.js';

const DT = 1 / 60;
const SUB = 6;

function makeProjectile(id, pose) {
  return {
    id, type: 'projectile', alive: true, radius: pose.radius ?? 0.7, mass: 1,
    pos: { x: pose.x, z: pose.z }, vel: { x: pose.vx || 0, z: pose.vz || 0 }, rot: pose.rot || 0,
    flags: {}, data: {},
  };
}
const padFor = (radius) => (radius || 0.7) + 0.05;
test('a vertical ricochet pads once along the full spatial normal and clears height on reuse', () => {
  const b = makeProjectile(91, { x: 2, z: 4, radius: .95 });
  b.pos.y = 8;
  queueProjectileContinuation(b, { velocity: { x: 3, y: 4, z: 0 }, yaw: 0 });
  assert.deepEqual(b.pos, { x: 2.6, y: 8.8, z: 4 });
  assert.deepEqual(consumeProjectileContinuation(b).offset, { x: .6, y: .8, z: 0 });
  queueProjectileContinuation(b, { velocity: { x: 10, z: 0 }, yaw: 0 });
  const next = consumeProjectileContinuation(b);
  assert.equal(next.velocity.y, undefined);
  assert.equal(next.offset.y, undefined);
});

function stepOnce(list, ox = 0, oz = 0) {
  flyProjectiles(list, {
    steps: 1, substeps: SUB, h: Math.fround(Math.fround(DT) / SUB), ox, oz,
    consumeCommand: consumePhysicsCommand, consumeContinuation: consumeProjectileContinuation, massOf: () => 1,
  });
}

for (const sign of [1, -1]) {
  test(`a bounce continuation seats the projectile exactly one pad along ${sign > 0 ? '+x' : '-x'}`, () => {
    const radius = 0.7, impactX = 5;
    const proj = makeProjectile(1, { x: impactX, z: 3, vx: -30 * sign, radius });
    stepOnce([proj]);
    const x0 = proj.pos.x;
    const out = { x: 40 * sign, z: 0 };
    assert.equal(queueProjectileContinuation(proj, { velocity: out, yaw: sign > 0 ? 0 : Math.PI, tick: 0 }), true);
    const pad = padFor(radius);
    assert.ok(Math.abs(proj.pos.x - (x0 + pad * sign)) < 1e-9, 'the membrane mirror already paid the pad once');
    stepOnce([proj]);
    const expected = x0 + pad * sign + out.x * DT;
    assert.ok(Math.abs(proj.pos.x - expected) < 1e-2, `expected x~${expected.toFixed(4)}, got ${proj.pos.x.toFixed(4)}`);
    assert.ok(Math.abs(proj.vel.x - out.x) < 1e-4, 'the outgoing velocity is the bounce velocity');
  });
}

test('the one-pad rule holds under a non-zero frame origin and a rebase', () => {
  const radius = 0.7, impactX = 210;
  const proj = makeProjectile(1, { x: impactX, z: -40, vx: -30, radius });
  stepOnce([proj], 200, -50);
  const x0 = proj.pos.x, z0 = proj.pos.z;
  const out = { x: 0, z: 55 };
  queueProjectileContinuation(proj, { velocity: out, yaw: Math.PI / 2, tick: 0 });
  stepOnce([proj], 200, -50);
  const pad = padFor(radius);
  assert.ok(Math.abs(proj.pos.z - (z0 + pad + out.z * DT)) < 1e-2, `got z=${proj.pos.z.toFixed(4)}`);
  assert.ok(Math.abs(proj.pos.x - x0) < 1e-2, 'no lateral drift from the frame origin');
  // a rebase moves the frame; the entity keeps its world pose and flies on
  stepOnce([proj], 400, -50);
  assert.ok(Math.abs(proj.pos.z - (z0 + pad + out.z * DT * 2)) < 1e-2, `rebase repaid or ate the pad: z=${proj.pos.z.toFixed(4)}`);
  assert.ok(Math.abs(proj.pos.x - x0) < 1e-2);
});

test('repeated distinct bounces pay one pad each and the queue consumes once', () => {
  const radius = 0.4, pad = padFor(radius);
  const proj = makeProjectile(1, { x: 5, z: 5, vx: 30, radius });
  stepOnce([proj]);
  const x0 = proj.pos.x, z0 = proj.pos.z;
  const first = { x: -20, z: 0 };
  queueProjectileContinuation(proj, { velocity: first, yaw: Math.PI, tick: 0 });
  stepOnce([proj]); stepOnce([proj]);
  assert.ok(Math.abs(proj.pos.x - (x0 - pad + first.x * DT * 2)) < 1e-2, `a consumed continuation re-applied: ${proj.pos.x.toFixed(4)}`);
  const second = { x: 0, z: -25 };
  const beforeSecond = proj.pos.x;
  queueProjectileContinuation(proj, { velocity: second, yaw: -Math.PI / 2, tick: 0 });
  stepOnce([proj]);
  assert.ok(Math.abs(proj.pos.x - beforeSecond) < 1e-2, 'the second bounce changes direction, not lateral position');
  assert.ok(Math.abs(proj.pos.z - (z0 - pad + second.z * DT)) < 1e-2, `second bounce pad: z=${proj.pos.z.toFixed(4)}`);
});

test('a replacement body receives no queued continuation offset from the old body', () => {
  const old = makeProjectile(1, { x: 5, z: 0, vx: 10, radius: 0.7 });
  stepOnce([old]);
  const before = old.pos.x;
  assert.equal(queueProjectileContinuation(old, { velocity: { x: -30, z: 0 }, yaw: Math.PI, tick: 0 }), true);
  const replacement = makeProjectile(1, { x: 200, z: 0, vx: 0, radius: 0.7 });
  stepOnce([replacement]);
  assert.ok(Math.abs(replacement.pos.x - 200) < 1e-6, 'the replacement stays at its own pose');
  assert.equal(replacement.vel.x, 0, 'the replacement receives no outgoing velocity');
  assert.ok(Math.abs(old.pos.x - (before - padFor(0.7))) < 1e-6, 'the old body still paid its own pad');
});

test('a tiny radius pad still applies exactly once', () => {
  const radius = 0.05, pad = padFor(radius), impactX = 2;
  const proj = makeProjectile(1, { x: impactX, z: 0, vx: -10, radius });
  stepOnce([proj]);
  const x0 = proj.pos.x;
  const out = { x: 15, z: 0 };
  queueProjectileContinuation(proj, { velocity: out, yaw: 0, tick: 0 });
  stepOnce([proj]);
  assert.ok(Math.abs(proj.pos.x - (x0 + pad + out.x * DT)) < 1e-2, `got ${proj.pos.x.toFixed(4)}`);
});
