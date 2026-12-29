import test from 'node:test';
import assert from 'node:assert/strict';
import { Group } from 'three';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';

function sampleReboot(hz, motionReduce = false) {
  const tracker = createShipMicroMotionTracker();
  const root = new Group(), hull = new Group(), bell = new Group();
  root.add(hull);
  hull.add(bell);
  root.userData.hull = hull;
  hull.userData.spacefaceArticulatingNodes = [{ node: bell }];
  const ship = { id: 82, type: 'ship', pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 },
    rot: 0, data: {}, hull: 100, hullMax: 100 };
  const frame = i => tracker.updateCraftMicroMotion(ship, root, 1 + i / hz, 1 / hz,
    { playerId: 82, motionReduce });
  frame(0);
  tracker.onSubsystemEnabled({ targetId: 82 });
  const samples = [];
  for (let i = 1; i <= hz; i++) {
    frame(i);
    if (i % (hz / 30) === 0) samples.push(bell.rotation.y);
  }
  return samples;
}

test('engine self-test sweeps both ways and returns to trim at the same instant across refresh rates', () => {
  const reference = sampleReboot(30);
  assert.ok(Math.max(...reference) > .06 && Math.min(...reference) < -.06);
  for (const hz of [30, 60, 120]) {
    const sweep = sampleReboot(hz);
    assert.ok(Math.abs(sweep.at(-1)) < .0005);
    assert.ok(sweep.every((yaw, i) => Math.abs(yaw) <= .1 && Math.abs(yaw - reference[i]) < .0005));
    const reduced = sampleReboot(hz, true);
    assert.ok(reduced.every((yaw, i) => Math.abs(yaw - reference[i] * .25) < .0005));
  }
});
