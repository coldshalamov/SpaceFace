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
    const otherBefore = structuredClone(slots[1 - i]);
    const expected = stepPropulsion(args);
    const actual = stepPropulsion({ ...args, out: slots[i] });
    assert.equal(actual, slots[i]);
    if (identities[i]) {
      assert.equal(actual.force, identities[i].force);
      assert.equal(actual.torque, identities[i].torque);
      assert.equal(actual.resourceDelta, identities[i].resourceDelta);
      assert.equal(actual.telemetry, identities[i].telemetry);
      assert.equal(actual.runtime, identities[i].runtime);
      assert.equal(actual.events, identities[i].events);
    } else identities[i] = { force: actual.force, torque: actual.torque, resourceDelta: actual.resourceDelta,
      telemetry: actual.telemetry, runtime: actual.runtime, events: actual.events };
    assert.deepEqual(actual, expected);
    assert.deepEqual(slots[1 - i], otherBefore);
    runtimes[i] = { ...actual.runtime };
  }
});

test('a preview remains a snapshot and a live craft keeps saved input across idle and rendezvous', () => {
  const profile = PROPULSION_PROFILES.drive_reaction_m;
  const body = { pos: { x: 40, z: 5 }, vel: { x: 61, z: 8 }, rot: 0.7, mass: 60, inertia: 24 };
  const args = { profile, body, dt: 1 / 60, input: { throttle: 1, boost: true } };
  const preview = stepPropulsion(args);
  const retained = structuredClone(preview);
  const runtime = { ...createPropulsionRuntime(profile), cmdThrottle: 0.42 };
  const out = { runtime };
  const live = input => stepPropulsion({ ...args, input, out, runtime });
  live({ throttle: 0.4 });
  const sample = out.telemetry;
  live({ throttle: 0.7 });
  assert.equal(out.telemetry, sample);
  assert.equal(out.runtime, runtime);
  assert.equal(runtime.cmdThrottle, 0.42);
  live({ rendezvous: { velocity: { x: 1, z: 2 }, heading: 2 } });
  assert.equal(out.telemetry.driveState, 'rendezvous');
  assert.ok(!('manualLocal' in out.telemetry));
  stepPropulsion({ ...args, runtime, out, dt: 0 });
  assert.equal(out.telemetry.driveState, 'idle');
  assert.ok(!('targetYawRate' in out.telemetry));
  assert.equal(out.events.length, 0);
  live({ throttle: 0.4 });
  assert.equal(out.telemetry.driveState, 'thrust');
  assert.deepEqual(preview, retained);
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
