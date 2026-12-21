// The Counterweight relic (relic_counterweight): with it, telekinesis throws a heavy
// non-boss hull at the same speed as a light body; bosses keep their mass coupling.
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  telekinesisBox, telekinesisDeltaV, telekinesisImpulse,
} from '../src/data/telekinesis.js';

const boxes = [telekinesisBox({ x: -80, z: -80 }, { x: 80, z: 80 })];
// Real hulls carry a type; a typeless profile reads as environmental in couplingScale.
const cruiser = { type: 'ship', mass: 3000 };
const light = { type: 'ship', mass: 1 };

test('Counterweight: a cruiser leaves at full speed, bosses keep their coupling', () => {
  const fullSpeed = telekinesisDeltaV(1, boxes, light, false);
  assert.equal(telekinesisDeltaV(1, boxes, cruiser, true), fullSpeed);
  assert.ok(telekinesisDeltaV(1, boxes, cruiser, false) < fullSpeed);

  const boss = { type: 'ship', mass: 3000, data: { boss: 'iron_maw' } };
  assert.equal(
    telekinesisDeltaV(1, boxes, boss, true),
    telekinesisDeltaV(1, boxes, boss, false),
  );

  const impulse = telekinesisImpulse(1, boxes, cruiser, { x: 1, z: 0 }, { x: 0, z: 0 }, true);
  assert.ok(Math.abs(Math.hypot(impulse.x, impulse.z) - fullSpeed * 3000) < 1e-9);
  assert.ok(Math.abs(impulse.x - fullSpeed * 3000) < 1e-9 && impulse.z === 0);
});
