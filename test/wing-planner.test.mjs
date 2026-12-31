import test from 'node:test';
import assert from 'node:assert/strict';
import { runWingCase } from '../scripts/engine/wing-planner.mjs';

test('five wings share attack slots while every hull keeps its motor and hazard work', () => {
  const current = runWingCase();
  const shared = runWingCase({ shared: true });
  assert.equal(current.controls, 20 * 120);
  assert.equal(shared.controls, current.controls);
  assert.ok(current.hazardRows > 0);
  assert.equal(shared.hazardRows, current.hazardRows);
  assert.deepEqual(shared.starts, [0, 12, 24, 36, 48, 60, 72, 84, 96, 108]);
  assert.deepEqual(shared.promotions.map(p => [p.time, p.alarm, p.sampled]), [
    [17, 'wreck', true], [29, 'tether', true], [41, 'hit', true],
  ]);
  assert.ok(shared.fullSteers < current.fullSteers / 2);
  assert.ok(shared.sensorRows < current.sensorRows / 2);
  assert.ok(shared.doctrineUpdates > 0 && shared.doctrineUpdates < current.doctrineUpdates);
  assert.equal(shared.reserveFire, 0);
  assert.ok(shared.fireChecks > 0);
  // Deliberate difference. Keep this visible until the planner can match the pressure.
  assert.ok(shared.fireIntentTicks > 0 && shared.fireIntentTicks < current.fireIntentTicks);
  assert.deepEqual(runWingCase({ shared: true }), shared);
});

test('hold fire overrides attack reservations and emergencies', () => {
  const held = runWingCase({ shared: true, holdFire: true });
  assert.equal(held.controls, 20 * 120);
  assert.equal(held.promotions.length, 3);
  assert.equal(held.fireIntentTicks, 0);
});
