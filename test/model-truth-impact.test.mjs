// One impact scale. Three closing speeds must not get softer as they get harder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveCollisionFeel } from '../src/render/feel.js';

const SPEEDS = [20, 80, 150];

function feelAt(deltaV) {
  return resolveCollisionFeel(
    { id: 'impact' },
    { deltaV, feelDeltaV: deltaV, mode: 'flight', playerDistance: 0, momentum: deltaV * 20, kickDirX: 1, kickDirZ: 0 },
  );
}

test('the contact-size magnitude rises as the closing speed rises, and no camera field remains', () => {
  // del-feel-zombie: resolveCollisionFeel is the contact-size curve read by sparks, flash, light
  // and the physics event. The refused camera channels (hit-stop, FOV punch, kick) are deleted —
  // only the contact magnitude still rises with closing speed.
  assert.equal(typeof resolveCollisionFeel, 'function');
  const samples = SPEEDS.map(feelAt);
  assert.equal(samples.some((sample) => sample == null), false);
  for (let i = 1; i < samples.length; i += 1) {
    assert.ok(samples[i].trauma >= samples[i - 1].trauma, `contact magnitude ${SPEEDS[i]}`);
    assert.equal(samples[i].hsDur, undefined, `no hit-stop field at ${SPEEDS[i]} WU/s`);
    assert.equal(samples[i].fov, undefined, `no FOV field at ${SPEEDS[i]} WU/s`);
    assert.equal(samples[i].kickWu, undefined, `no kick field at ${SPEEDS[i]} WU/s`);
  }
});
