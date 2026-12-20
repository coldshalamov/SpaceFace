import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import { createShipMicroMotionTracker } from '../src/render/shipMicroMotion.js';
import { createProjectileMotionTracker } from './helpers/projectileMotionHarness.mjs';
import { applySnapshotPoseToMesh } from '../src/render/snapshotFence.js';
import { displayFixture } from './helpers/displaySample.mjs';

function createMockWeaponProp(isTurret = false) {
  const barrel = {
    position: { x: 0.5, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0 },
  };
  const fins = [
    { material: { emissive: { setRGB: (r, g, b) => { fins[0].r = r; fins[0].g = g; fins[0].b = b; } }, emissiveIntensity: 0 } },
    { material: { emissive: { setRGB: (r, g, b) => { fins[1].r = r; fins[1].g = g; fins[1].b = b; } }, emissiveIntensity: 0 } },
  ];
  const wProp = {
    rotation: { y: 0 }, // front facing
    userData: {
      barrel,
      barrelBaseX: 0.5,
      barrelRecoilX: 0,
      isTurret,
      turretHead: isTurret ? barrel : null,
      coolingFins: fins,
    },
  };
  return wProp;
}

function createMockShipMesh(wProp) {
  return {
    rotation: { y: 0 },
    userData: {
      hull: {
        position: { x: 0, y: 0, z: 0 },
        rotation: { x: 0, y: 0, z: 0 },
      },
      weapons: [wProp],
    },
  };
}

test('dynamic turret tracking: articulates toward active target within arc and sweeps when idle', () => {
  const tracker = createShipMicroMotionTracker();
  const wProp = createMockWeaponProp(true);
  const mesh = createMockShipMesh(wProp);
  const entity = { id: 10, pos: { x: 0, z: 0 }, rot: 0, vel: { x: 0, z: 0 } };

  // Target at +30 degrees in front
  const targetEntity = { id: 99, pos: { x: 100, z: 57.7 } }; // angle ~ 0.52 rad
  const entitiesMap = new Map([[99, targetEntity]]);

  const options = {
    playerId: 10,
    playerTargetId: 99,
    entities: entitiesMap,
  };

  // Multiple frames: turret should slew toward ~0.52 rad
  for (let i = 0; i < 20; i++) {
    tracker.updateCraftMicroMotion(entity, mesh, 1.0 + i * 0.016, 0.016, options);
  }

  // A node's +X points at (cos y, -sin y), so a target toward +Z needs a negative rotation.
  const yaw = wProp.userData.turretHead.rotation.y;
  assert.ok(yaw < -0.3, `turret traversed toward target: ${yaw}`);
  assert.ok(Math.abs(Math.atan2(-Math.sin(yaw), Math.cos(yaw)) - Math.atan2(57.7, 100)) < 0.02,
    'the barrel points at the target');

  // With no target the head returns to its watch angle and stops there.
  options.playerTargetId = null;
  for (let i = 0; i < 60; i++) {
    tracker.updateCraftMicroMotion(entity, mesh, 2.0 + i * 0.016, 0.016, options);
  }
  const parked = wProp.userData.turretHead.rotation.y;
  wProp.userData.turretHead.rotation.y = 0.5; // another writer (the factory's draw callback)
  for (let i = 0; i < 30; i++) {
    tracker.updateCraftMicroMotion(entity, mesh, 3.0 + i * 0.016, 0.016, options);
    assert.equal(wProp.userData.turretHead.rotation.y, parked, 'a parked head does not move');
  }
});

test('barrel stroke: compresses, holds, returns home, and a second shot starts where it is', () => {
  const tracker = createShipMicroMotionTracker();
  const wProp = createMockWeaponProp(false);
  const mesh = createMockShipMesh(wProp);
  const entity = { id: 12, pos: { x: 0, z: 0 }, rot: 0, vel: { x: 40, z: 0 } };
  const dt = 1 / 240;
  let t = 1;
  const step = () => {
    tracker.updateCraftMicroMotion(entity, mesh, t += dt, dt);
    return wProp.userData.barrelRecoilX;
  };
  const fire = () => tracker.onFire({ ownerId: 12, weaponId: 'wpn_concussion_cannon_m', hardpointIdx: 0 });
  step();
  fire();
  const stroke = [];
  for (let i = 0; i < 96; i++) stroke.push(step());
  const peak = Math.min(...stroke);
  const firstPeak = stroke.indexOf(peak);
  const lastPeak = stroke.lastIndexOf(peak);
  assert.ok(lastPeak - firstPeak >= 5, 'the gun holds at the back of the stroke');
  assert.equal(stroke.at(-1), 0, 'and is fully home');
  assert.equal(wProp.userData.barrel.position.x, 0.5);
  const home = stroke.indexOf(0, lastPeak);
  assert.ok(home - lastPeak > firstPeak * 2, 'the return is slower than the kick');
  for (let i = lastPeak + 1; i < home; i++) assert.ok(stroke[i] >= stroke[i - 1], 'one clean return');

  fire();
  for (let i = 0; i < 36; i++) step();
  const before = step();
  assert.ok(before < -0.02 && before > peak, `mid-return: ${before}`);
  fire();
  const after = step();
  assert.ok(after < before && after > peak, `refire continues from ${before}, got ${after}`);
  let deepest = after;
  for (let i = 0; i < 96; i++) deepest = Math.min(deepest, step());
  assert.ok(deepest >= peak - 1e-12, 'two shots never stack past one stroke');
});

test('turret barrel strokes back along the line it fired on', () => {
  const tracker = createShipMicroMotionTracker();
  const wProp = createMockWeaponProp(true);
  const mesh = createMockShipMesh(wProp);
  const entity = { id: 13, pos: { x: 0, z: 0 }, rot: 0, vel: { x: 0, z: 0 } };
  const options = { playerId: 13, playerTargetId: 99,
    entities: new Map([[99, { id: 99, pos: { x: 100, z: 100 } }]]) };
  for (let i = 0; i < 40; i++) tracker.updateCraftMicroMotion(entity, mesh, 1 + i * 0.016, 0.016, options);
  tracker.onFire({ ownerId: 13, weaponId: 'wpn_concussion_cannon_m', hardpointIdx: 0 });
  tracker.updateCraftMicroMotion(entity, mesh, 1.64, 0.016, options);
  const barrel = wProp.userData.barrel;
  const dx = barrel.position.x - 0.5;
  const dz = barrel.position.z;
  assert.ok(dx < -0.05 && Math.abs(dx - dz) < 1e-6, `straight back from a 45 degree shot: ${dx}, ${dz}`);
});

test('cooling fins thermal blackbody: glows on weapon fire and dumps on weapons:vent', () => {
  const tracker = createShipMicroMotionTracker();
  const wProp = createMockWeaponProp(false);
  const mesh = createMockShipMesh(wProp);
  const entity = { id: 20, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };

  // Cold state: intensity is 0
  tracker.updateCraftMicroMotion(entity, mesh, 1.0, 0.016);
  assert.equal(wProp.userData.coolingFins[0].material.emissiveIntensity, 0, 'starts cold');

  // Fire several heavy shots to heat up radiators (Thump family: heavy barrel stroke and heat).
  tracker.onFire({ ownerId: 20, weaponId: 'wpn_concussion_cannon_m', hardpointIdx: 0 });
  tracker.onFire({ ownerId: 20, weaponId: 'wpn_concussion_cannon_m', hardpointIdx: 0 });

  tracker.updateCraftMicroMotion(entity, mesh, 1.016, 0.016);
  assert.ok(wProp.userData.coolingFins[0].material.emissiveIntensity > 0.5, 'fins glow with thermal blackbody');

  // Trigger forced overheat vent
  tracker.onVent({ ownerId: 20, phase: 'start' });
  tracker.updateCraftMicroMotion(entity, mesh, 1.032, 0.016);
  assert.ok(wProp.userData.coolingFins[0].material.emissiveIntensity >= 3.0, 'fins flare white-hot on vent start');
});

test('environmental hazard buffet: injects atmospheric roll/pitch jitter', () => {
  const tracker = createShipMicroMotionTracker();
  const wProp = createMockWeaponProp(false);
  const mesh = createMockShipMesh(wProp);
  const entity = { id: 30, pos: { x: 0, z: 0 }, vel: { x: 30, z: 0 } };

  tracker.updateCraftMicroMotion(entity, mesh, 1.0, 0.016);
  const baseRoll = mesh.userData.hull.rotation.x;

  // Enter ion storm hazard
  tracker.onHazardEnter({ targetId: 30, intensity: 0.9 });
  tracker.updateCraftMicroMotion(entity, mesh, 1.016, 0.016);
  tracker.updateCraftMicroMotion(entity, mesh, 1.032, 0.016);

  assert.notEqual(mesh.userData.hull.rotation.x, baseRoll, 'hazard induces roll jitter');
  assert.ok(mesh.userData.hull.position.z !== 0, 'hazard induces lateral shudder');

  // Exit hazard
  tracker.onHazardExit({ targetId: 30 });
});

test('hyperspace jump dynamics: spool-up reactor tremor and warp release snap', () => {
  const tracker = createShipMicroMotionTracker();
  const wProp = createMockWeaponProp(false);
  const mesh = createMockShipMesh(wProp);
  const entity = { id: 40, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };

  // Spool up
  tracker.onJumpChargeStart({ playerId: 40 });
  tracker.onJumpChargeTick({ playerId: 40, progress: 0.95 });

  tracker.updateCraftMicroMotion(entity, mesh, 1.0, 0.016);
  assert.ok(Math.abs(mesh.userData.hull.position.x) > 0.001 || Math.abs(mesh.userData.hull.position.z) > 0.001, 'reactor tremors under 95% spool-up');

  // Warp start snap
  tracker.onJumpStart({ playerId: 40 });
  tracker.updateCraftMicroMotion(entity, mesh, 1.016, 0.016);
  assert.ok(mesh.userData.hull.position.x < -0.05, 'jump launch produces backward recoil snap');

  // Let warp snap settle across transit duration
  for (let i = 0; i < 25; i++) {
    tracker.updateCraftMicroMotion(entity, mesh, 1.032 + i * 0.016, 0.016);
  }

  // Arrival deceleration
  tracker.onJumpArrive({ playerId: 40 });
  tracker.updateCraftMicroMotion(entity, mesh, 2.2, 0.016);
  assert.ok(mesh.userData.hull.position.x > 0, 'jump arrival produces forward deceleration compression');
});

test('docking clamp: produces mechanical contact shudder on latch', () => {
  const tracker = createShipMicroMotionTracker();
  const wProp = createMockWeaponProp(false);
  const mesh = createMockShipMesh(wProp);
  const entity = { id: 50, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 } };

  tracker.updateCraftMicroMotion(entity, mesh, 1.0, 0.016);
  tracker.onDocked({ playerId: 50 });
  tracker.updateCraftMicroMotion(entity, mesh, 1.016, 0.016);

  assert.ok(mesh.userData.hull.position.x < 0, 'dock clamp engagement knocks hull backward');
});

test('projectile motion: guided missile attitude oscillation and torpedo warhead pulse', () => {
  const tracker = createProjectileMotionTracker();

  // 1. Guided missile
  const missileEntity = { id: 77, data: { kind: 'missile' }, vel: { x: 80, z: 0 } };
  const missileMesh = { rotation: { x: 0, y: 0, z: 0 } };
  tracker.updateProjectileMotion(missileEntity, missileMesh, 1.0, 0.016);
  assert.ok(missileMesh.rotation.z !== 0 || missileMesh.rotation.x !== 0, 'missile exhibits attitude micro-oscillation');

  // 2. Torpedo warhead pulse
  const warheadMat = {
    emissive: { set: (c) => { warheadMat.col = c; } },
    emissiveIntensity: 0.5,
  };
  const torpedoMesh = {
    rotation: { x: 0, y: 0, z: 0 },
    userData: { warhead: { material: warheadMat } },
  };
  const torpedoEntity = { id: 88, data: { kind: 'missile', weaponId: 'wpn_torpedo_l' }, spawnTime: 0 };
  tracker.updateProjectileMotion(torpedoEntity, torpedoMesh, 1.5, 0.016);
  assert.ok(Number.isFinite(warheadMat.emissiveIntensity), 'torpedo warhead pulses dynamically');

  // 3. Corkscrew smoke offset
  const cork = tracker.calculateCorkscrewOffset(77, 1.2, 1, 0, 0.5);
  assert.ok(Number.isFinite(cork.z), 'corkscrew smoke offset calculated');
});

test('torpedo arming heartbeat belongs to the shot, not to the session clock', () => {
  // Ordinary renderer callsite: the sim entity never carries spawnTime, so the tracker stamps
  // its birth on the first presented frame exactly as the renderer presents it. The arming
  // heartbeat is 2 Hz off the tube, accelerating to 9 Hz by 7/3 s of flight. That cadence must
  // be the shot's own: a torpedo fired early in a session and an identical one fired later
  // must beat at the same rate at the same flight age.
  const arm = (presentedAt) => {
    const tracker = createProjectileMotionTracker();
    const warhead = {
      name: 'ProjectileMissileWarhead',
      material: { emissive: { set() {} }, emissiveIntensity: 0 },
    };
    const mesh = {
      rotation: { x: 0, y: 0, z: 0 },
      userData: { warhead },
      getObjectByName: () => warhead,
    };
    const entity = {
      id: 88, type: 'projectile', ttl: 4,
      data: { kind: 'missile', weaponId: 'wpn_torpedo_l' },
    };
    const at = (age) => {
      tracker.updateProjectileMotion(entity, mesh, presentedAt + age, 1 / 240, {});
      return warhead.material.emissiveIntensity;
    };
    return { at };
  };

  const countBeats = (shot, from, to) => {
    let beats = 0;
    let previous = shot.at(from);
    let current = shot.at(from + 1 / 240);
    for (let age = from + 2 / 240; age <= to + 1e-9; age += 1 / 240) {
      const next = shot.at(age);
      if (current > previous && current >= next && current > 2) beats++;
      previous = current; current = next;
    }
    return beats;
  };

  const beatsBySession = [];
  for (const presentedAt of [0.5, 5.2, 47.9]) {
    const shot = arm(presentedAt);
    // The first arming beat lands about 90 ms into flight. Nothing may flash before it: the
    // launch is the dim end of the ramp, not an arbitrary point of a running session phase.
    for (let i = 0; i < 20; i++) {
      assert.ok(shot.at(i / 240) < 2,
        `t=${presentedAt}: frame ${i} of the shot is already bright (${shot.at(i / 240)})`);
    }
    // Past the ramp the arming field beats at its full 9 Hz: nine pulses in one second.
    beatsBySession.push(countBeats(shot, 2, 3));
  }
  for (const beats of beatsBySession) {
    assert.ok(beats >= 8 && beats <= 10,
      `settled arming heartbeat makes ${beats} beats in one flight second: ${beatsBySession}`);
  }
  assert.equal(new Set(beatsBySession).size, 1,
    `every shot arms at the same cadence regardless of session time: ${beatsBySession}`);
});

test('missile wobble stays bounded across repeated snapshot poses and respects a new base', () => {
  const tracker = createProjectileMotionTracker();
  const fence = displayFixture().publish([{ id: 77, alive: true, pos: { x: 0, y: 0, z: 0 } }], 1);
  const mesh = new THREE.Group();
  mesh.rotation.x = 0.2; mesh.rotation.z = -0.3;
  const entity = { id: 77, data: { kind: 'missile' } };
  const apply = (reducedMotion = false) => {
    assert.equal(applySnapshotPoseToMesh(mesh, fence.latestSnapshot(), 77, { x: 0, z: 0 }), true);
    tracker.updateProjectileMotion(entity, mesh, 1, 1 / 60, { reducedMotion });
  };
  apply();
  const pitch = mesh.rotation.x, roll = mesh.rotation.z;
  for (let i = 0; i < 20; i++) apply();
  assert.equal(mesh.rotation.x, pitch);
  assert.equal(mesh.rotation.z, roll);
  apply(true);
  assert.equal(mesh.rotation.x, 0.2);
  assert.equal(mesh.rotation.z, -0.3);
  mesh.rotation.x = -0.4; mesh.rotation.z = 0.5;
  apply();
  assert.ok(Math.abs(mesh.rotation.x - (-0.4 + pitch - 0.2)) < 1e-12);
  assert.ok(Math.abs(mesh.rotation.z - (0.5 + roll + 0.3)) < 1e-12);
  apply(true);
  assert.equal(mesh.rotation.x, -0.4);
  assert.equal(mesh.rotation.z, 0.5);
});
