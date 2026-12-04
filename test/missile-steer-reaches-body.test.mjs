// Tuning lab #236: a projectile's position is owned by its flight (src/core/projectileFlight.js), so the
// homing steer (weapons._steerHoming rewrites entity.vel) has to reach it or the missile flies its
// launch line.
import test from 'node:test';
import assert from 'node:assert/strict';
import { flyProjectiles } from '../src/core/projectileFlight.js';

const ctx = () => ({
  steps: 1, substeps: 6, h: Math.fround(Math.fround(1 / 60) / 6), ox: 0, oz: 0,
  consumeCommand: () => null, consumeContinuation: () => null, massOf: () => 1,
});
const proj = (kind, vx, vz) => ({ id: 1, type: 'projectile', alive: true, pos: { x: 0, z: 0 }, vel: { x: vx, z: vz }, rot: 0, data: { kind } });

test('a steered missile follows its new velocity', () => {
  const m = proj('missile', 180, 0);
  flyProjectiles([m], ctx());
  m.vel.x = 150; m.vel.z = 99; // the steer
  const x0 = m.pos.x, z0 = m.pos.z;
  flyProjectiles([m], ctx());
  assert.ok(Math.abs(m.vel.x - 150) < 1e-4 && Math.abs(m.vel.z - 99) < 1e-4);
  assert.ok(Math.abs((m.pos.x - x0) - 150 / 60) < 1e-3 && Math.abs((m.pos.z - z0) - 99 / 60) < 1e-3);
});

test('bullets keep their own velocity', () => {
  const b = proj('bullet', 300, 0);
  flyProjectiles([b], ctx());
  b.vel.x = 0; b.vel.z = 300; // nothing steers a bullet: the flight owns its velocity
  flyProjectiles([b], ctx());
  assert.ok(Math.abs(b.vel.x - 300) < 1e-3 && b.vel.z === 0);
});
