// Dynamic Rapier is the only collision solver; absent authored mass must remain finite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSg02DynamicBodyOwner } from '../src/core/sg02DynamicBodyOwner.js';

test('dynamic Rapier keeps ships with undeclared mass finite after contact', async () => {
  const owner = await createSg02DynamicBodyOwner({ publishTelemetry: false });
  const body = (id, x, vx) => ({
    id, type: 'ship', alive: true, collides: true, collisionMask: 0xffff,
    pos: { x, z: 0 }, vel: { x: vx, z: 0 }, radius: 10, team: 0, flags: {}, data: {},
  });
  const a = body(1, 0, 40);
  const b = body(2, 15, 0);
  try {
    owner.syncFromEntities([a, b]);
    for (let i = 0; i < 3; i++) owner.step(1 / 60);
    for (const entity of [a, b]) {
      assert.ok(Number.isFinite(entity.pos.x) && Number.isFinite(entity.pos.z));
      assert.ok(Number.isFinite(entity.vel.x) && Number.isFinite(entity.vel.z));
    }
    assert.ok(a.vel.x < 40 && b.vel.x > 0, 'dynamic Rapier resolves the contact');
  } finally {
    owner.dispose();
  }
});
