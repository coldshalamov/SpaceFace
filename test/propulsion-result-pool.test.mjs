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


test('pulse and torch profiles keep their catalog values across alternating live steps', () => {
  for (const profile of [PROPULSION_PROFILES.drive_pulse_plate_m, PROPULSION_PROFILES.drive_torch_l]) {
    const before = structuredClone(profile);
    const body = { pos: { x: 0, z: 0 }, vel: { x: 36, z: 12 }, rot: 0.3, mass: 20, inertia: 40 };
    let runtime = createPropulsionRuntime(profile);
    for (let tick = 0; tick < 30; tick++) {
      const input = { throttle: tick % 2, boost: tick % 3 === 0, assistMode: tick % 2 ? 'assisted' : 'drift' };
      const result = stepPropulsion({ dt: 1 / 60, body, profile, runtime, input, out: {} });
      assert.ok(Number.isFinite(result.force.x));
      runtime = { ...result.runtime };
    }
    assert.deepEqual(profile, before);
  }
});

test('a retained result drops telemetry from the previous drive or vectoring mode', () => {
  const out = {};
  const body = { pos: { x: 0, z: 0 }, vel: { x: 36, z: 12 }, rot: 0.3, mass: 20, inertia: 40 };
  const reaction = PROPULSION_PROFILES.drive_reaction_m;
  const torch = PROPULSION_PROFILES.drive_torch_l;
  const step = (profile, input) => stepPropulsion({ dt: 1 / 60, body, profile,
    runtime: createPropulsionRuntime(profile), input, out });
  step(reaction, { throttle: 1, velocityVectoring: true });
  assert.ok('vectoring' in out.telemetry);
  step(reaction, { throttle: 1 });
  assert.ok(!('vectoring' in out.telemetry));
  assert.ok('manualLocal' in out.telemetry);
  step(torch, { throttle: 1 });
  assert.ok(!('manualLocal' in out.telemetry));
  assert.ok('spool' in out.telemetry);
});
