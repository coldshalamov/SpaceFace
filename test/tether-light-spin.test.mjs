import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ORBIT_LINE_YAW_LOCK,
  orbitSwingThrottleScale,
  stepAnchorRelativeOrbitAssist,
} from '../src/core/flight/orbitAssist.js';

test('light-target swing governor uses the actual ship arm instead of a minimum mass share', () => {
  const radius = 90;
  const ceiling = ORBIT_LINE_YAW_LOCK.absoluteYawCap;
  const trackableRate = ceiling * ORBIT_LINE_YAW_LOCK.governorMargin;
  for (const armShare of [0.001, 0.01, 0.04, 0.5, 1]) {
    const commandedSpeed = 200;
    const scale = orbitSwingThrottleScale({
      yawCeiling: ceiling, radius, armShare, tangentialSpeed: 80,
    }, commandedSpeed);
    assert.ok(commandedSpeed * scale / (radius * armShare) <= trackableRate + 1e-9,
      `ship arm ${armShare}: forward command must remain trackable by yaw`);
  }
});

test('a started swing tracks a lighter body too, by its real share of the pair', () => {
  for (const direction of [-1, 1]) {
    const step = (mass, dynamic = true) => stepAnchorRelativeOrbitAssist({
      host: { pos: { x: 90, z: 0 }, vel: { x: 0, z: direction * 30 }, rot: 0, mass: 40 },
      anchor: { pos: { x: 0, z: 0 }, vel: { x: 0, z: -direction * 420 }, mass, physicsBody: { dynamic } },
      tether: { active: true, targetId: 'anchor', phase: 'loaded' },
      swinging: true,
      input: { throttle: 1, turn: 0 },
      profile: { maxYawRate: 2.646 },
    });
    const light = step(0.5);
    assert.equal(light.active, true);
    assert.equal(light.telemetry.direction, direction);
    assert.equal(light.telemetry.armShare, 0.5 / 40.5);
    assert.equal(step(40).telemetry.armShare, 0.5);
    assert.equal(step(0.5, false).telemetry.armShare, 1);
  }
});
