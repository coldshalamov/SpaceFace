import assert from 'node:assert/strict';
import test from 'node:test';

import { launchVelocity, solveLeadAngle, weapons } from '../src/systems/weapons.js';
import { solveMountLead } from '../src/combat/aimAssist.js';
import { solveTetherLeadSolution } from '../src/combat/tetherFireControl.js';

// Straight round vs constant-velocity target: exact closest approach of the relative motion.
function closestApproach(origin, angle, projSpeed, shooterVel, target) {
  const u = launchVelocity(angle, projSpeed, shooterVel);
  const rx = origin.x - target.pos.x, rz = origin.z - target.pos.z;
  const vx = u.x - target.vel.x, vz = u.z - target.vel.z;
  const v2 = vx * vx + vz * vz;
  const t = v2 > 1e-12 ? Math.max(0, -(rx * vx + rz * vz) / v2) : 0;
  return Math.hypot(rx + vx * t, rz + vz * t);
}

test('launch refinement is a no-op where the relative lead is already exact', () => {
  const origin = { x: 3, z: -2 };
  const shooterVel = { x: 60, z: 40 };           // lateral speed well under projSpeed
  const target = { pos: { x: 180, z: 70 }, vel: { x: -30, z: 55 } };
  const plain = solveLeadAngle({ pos: origin, vel: shooterVel }, target, 320);
  const refined = solveMountLead(origin, shooterVel, target, 320);
  assert.ok(Math.abs(plain - refined) < 1e-6, `refinement moved an exact solve: ${plain} -> ${refined}`);
  assert.ok(closestApproach(origin, refined, 320, shooterVel, target) < 1e-3);
});

test('a hull sliding faster than its own rounds still lands the solve (boost, dash)', () => {
  const origin = { x: 0, z: 0 };
  const shooterVel = { x: 0, z: 400 };           // lateral to the shot, above projSpeed 320
  const target = { pos: { x: 200, z: 20 }, vel: { x: 10, z: -40 } };
  const plain = solveLeadAngle({ pos: origin, vel: shooterVel }, target, 320);
  const refined = solveMountLead(origin, shooterVel, target, 320);
  const plainMiss = closestApproach(origin, plain, 320, shooterVel, target);
  const refinedMiss = closestApproach(origin, refined, 320, shooterVel, target);
  assert.ok(plainMiss > 5, `the relative-frame solve should miss once compensation saturates, got ${plainMiss}`);
  assert.ok(refinedMiss < 1e-3, `the launch-model solve must meet the target, got ${refinedMiss}`);
});

test('the mount solve leads from the real muzzle, not the hull centre', () => {
  const sys = Object.create(weapons);
  const muzzleOffset = { x: 0, z: 9 };            // an off-axis wing mount
  sys._muzzle = (e) => ({ x: e.pos.x + muzzleOffset.x, z: e.pos.z + muzzleOffset.z, y: 0 });
  const shooter = { pos: { x: 0, z: 0 }, vel: { x: 120, z: 0 }, rot: 0 };
  const target = { pos: { x: 160, z: 0 }, vel: { x: 0, z: 70 } };
  const angle = sys._arcadeMountAngle(shooter, {}, target, 320);
  const centreAngle = solveLeadAngle(shooter, target, 320);
  const origin = sys._muzzle(shooter);
  const muzzleMiss = closestApproach(origin, angle, 320, shooter.vel, target);
  const centreMiss = closestApproach(origin, centreAngle, 320, shooter.vel, target);
  assert.ok(muzzleMiss < 1e-3, `muzzle solve should meet the target, got ${muzzleMiss}`);
  assert.ok(centreMiss > 5, `hull-centre lead from an off-axis mount misses by the offset, got ${centreMiss}`);
});

test('target-bound fixed shots use the mount solution for players and NPCs', () => {
  for (const isPlayer of [true, false]) {
    const system = Object.create(weapons), expected = 0.37;
    let fired = null, calls = 0;
    system._releaseMomentumSinkIfReady = () => false;
    system._arcadeMountAngle = () => { calls++; return expected; };
    system._hardpointDir = (_entity, _weapon, angle) => angle;
    system._attackSpecFor = () => null;
    system._emitProjectileVolley = (_entity, _weapon, _def, direction) => { fired = direction; };
    system._muzzle = () => ({ x: 0, z: 0 });
    system.bus = { emit() {} };
    const entity = { id: isPlayer ? 1 : 2, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0, data: {} };
    const target = { id: 3, pos: { x: 100, z: 20 }, vel: { x: 0, z: 0 } };
    const state = { playerId: 1, input: {}, settings: { gameplay: { controlScheme: 'pilot' } } };
    system._serviceProjectileWeapon(entity, {}, { tracking: 'fixed', projSpeed: 320 }, isPlayer, 10, 0.016, state, 0, target);
    assert.equal(calls, 1);
    assert.equal(fired, expected);
  }
});

test('rounds fly straight: the bullet launch has no target input', () => {
  // Homing would need the target; the launch model takes only angle, speed and shooter velocity.
  assert.equal(launchVelocity.length, 3);
  const a = launchVelocity(0.4, 320, { x: 10, z: 0 });
  assert.ok(Math.abs(Math.atan2(a.z, a.x) - 0.4) < 1e-12, 'aim-true: the round travels along the aim line');
});

test('the launch reserve has no speed cliff on either side of boost', () => {
  for (const speed of [320, 400, 440, 480, 648]) {
    for (const [x, z] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      let prev = speed;
      for (let step = 1; step <= 2000; step++) {
        const drift = speed * step / 1000;
        const v = launchVelocity(0, speed, { x: x * drift, z: z * drift });
        assert.equal(v.z, 0);
        assert.ok(v.x >= speed / 3 - 1e-8);
        assert.ok(Math.abs(v.x - prev) < 0.004 * speed, 'no jump when crossing the muzzle speed');
        if (x > 0) assert.ok(Math.abs(v.x - drift - speed) < 1e-7, 'all forward carry stays');
        if (step <= (x < 0 ? 600 : 900)) {
          const relative = Math.hypot(v.x - x * drift, v.z - z * drift);
          assert.ok(Math.abs(relative - speed) < 1e-7, 'ordinary inheritance remains exact');
        }
        prev = v.x;
      }
    }
  }
});

test('gun, lock and straight tow agree at a crossing throughout a boost change', () => {
  const origin = { x: 4, z: -5 };
  const target = { pos: { x: 192, z: 20 }, vel: { x: 0, z: 48 } };
  for (const vel of [{ x: -245, z: 24 }, { x: -402, z: 0 }, { x: 0, z: 398 },
    { x: 0, z: 402 }, { x: 0, z: 760 }, { x: 0, z: -402 }, { x: 0, z: 0 }]) {
    const lock = solveMountLead(origin, vel, target, 400, true);
    const angle = solveMountLead(origin, vel, target, 400);
    const tow = solveTetherLeadSolution({ pos: origin, vel }, target, 400, { taut: false, stabilized: true });
    assert.ok(lock.valid);
    assert.equal(lock.angle, angle);
    assert.equal(tow.angle, angle);
    const shot = launchVelocity(angle, 400, vel);
    for (const axis of ['x', 'z']) {
      assert.ok(Math.abs(origin[axis] + shot[axis] * lock.timeS - lock.aimPoint[axis]) < 1e-3);
      assert.equal(lock.aimPoint[axis], tow.predicted[axis]);
    }
  }
});

test('boosted spatial lead still meets an elevated target, without promising an impossible chase', () => {
  const origin = { x: 3, y: 6, z: -4 };
  const velocity = { x: 0, y: 396, z: 65 };
  const target = { pos: { x: 180, y: 28, z: 12 }, vel: { x: 14, y: 35, z: -40 } };
  const lead = solveMountLead(origin, velocity, target, 400, true, true);
  assert.ok(lead.valid);
  const dx = lead.aimPoint.x - origin.x, dz = lead.aimPoint.z - origin.z;
  const pitch = Math.atan2(lead.aimPoint.y - origin.y, Math.hypot(dx, dz));
  const round = launchVelocity(lead.angle, 400, velocity, pitch);
  for (const axis of ['x', 'y', 'z']) {
    assert.ok(Math.abs(origin[axis] + round[axis] * lead.timeS - lead.aimPoint[axis]) < 1e-3);
  }
  const escaping = { pos: { x: 200, z: 0 }, vel: { x: 450, z: 0 } };
  assert.equal(solveMountLead(origin, { x: -400, z: 0 }, escaping, 400, true).valid, false);
});
