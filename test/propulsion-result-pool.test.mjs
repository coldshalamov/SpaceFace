import test from 'node:test';
import assert from 'node:assert/strict';
import { stepPropulsion, createPropulsionRuntime } from '../src/core/flight/propulsionKernel.js';
import { PROPULSION_PROFILES } from '../src/core/flight/propulsionCatalog.js';

test('craft result is reused and remains isolated while alternating flight steps', () => {
  const profile = PROPULSION_PROFILES.drive_reaction_m;
  const body = { pos: { x: 0, z: 0 }, vel: { x: 36, z: 12 }, rot: 0.3, mass: 20, inertia: 40 };
  const slots = [{}, {}];
  const runtimes = slots.map(() => createPropulsionRuntime(profile));
  const identities = [null, null];
  for (let tick = 0; tick < 600; tick++) {
    const i = tick % 2;
    const args = { dt: 1 / 60, body, profile, runtime: runtimes[i], input: { throttle: i ? 1 : 0, turn: i ? 0.5 : 0, boost: tick % 10 < 5 } };
    const expected = stepPropulsion(args);
    const otherBefore = structuredClone(slots[1 - i]);
    const actual = stepPropulsion({ ...args, out: slots[i] });
    assert.equal(actual, slots[i]);
    if (identities[i]) {
      assert.equal(actual.force, identities[i].force);
      assert.equal(actual.torque, identities[i].torque);
      assert.equal(actual.resourceDelta, identities[i].resourceDelta);
      assert.equal(actual.telemetry, identities[i].telemetry);
      assert.equal(actual.events, identities[i].events);
    } else identities[i] = { force: actual.force, torque: actual.torque, resourceDelta: actual.resourceDelta,
      telemetry: actual.telemetry, events: actual.events };
    assert.deepEqual(actual, expected);
    assert.deepEqual(slots[1 - i], otherBefore);
    runtimes[i] = { ...actual.runtime };
  }
});
