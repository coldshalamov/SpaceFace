import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';

import {
  resolveFlightProfile,
  stepPlayerFlight,
} from '../src/core/flightDynamics.js';

const DT = 1 / 60;

function ship(overrides = {}) {
  return {
    id: 1,
    type: 'ship',
    alive: true,
    rot: 0,
    angVel: 0,
    bank: 0,
    bankVel: 0,
    turnRate: 3,
    thrust: 130,
    drag: 1.9,
    maxSpeed: 145,
    bankFactor: 1,
    mass: 22,
    vel: { x: 0, z: 0 },
    flags: {},
    data: {},
    ...overrides,
  };
}

function state(mode = 'assisted') {
  return { settings: { controls: { flightMode: mode }, gameplay: { physicsBackend: 'custom' } } };
}

function run(s, input, frames, mode = 'assisted', dt = DT) {
  const profile = resolveFlightProfile(s, state(mode));
  for (let i = 0; i < frames; i++) stepPlayerFlight(s, input, dt, profile);
  return s;
}

function turnRelease() {
  const s = ship();
  run(s, { turnIntent: 1, moveZ: 0, moveX: 0 }, 24);
  const releaseRot = s.rot;
  run(s, { turnIntent: 0, moveZ: 0, moveX: 0 }, 36);
  assert(Math.abs(s.angVel) < 0.01, 'release should brake yaw rate');
  assert(s.rot - releaseRot < 0.12, 'release should not whip around');
  assert(Math.abs(s.bank) < 0.03, 'bank should settle after release');
  return { yawAfterRelease: s.angVel, rotDrift: s.rot - releaseRot, bank: s.bank };
}

function diagonalAttractorSweep() {
  const results = [];
  for (let i = 0; i < 12; i++) {
    const rot = (-Math.PI) + (i / 11) * Math.PI * 2;
    const s = ship({ rot, bank: 0.45, vel: { x: i % 2 ? 90 : -90, z: i % 3 ? 90 : -90 } });
    run(s, { turnIntent: 0, moveZ: 0, moveX: 0 }, 120);
    const drift = Math.abs(wrapAngle(s.rot - rot));
    results.push(drift);
    assert(drift < 0.0001, 'idle diagonal drift should not steer the nose');
  }
  return { maxRotDrift: Math.max(...results) };
}

function slalom() {
  const s = ship();
  const peaks = [];
  for (let gate = 0; gate < 6; gate++) {
    const turnIntent = gate % 2 === 0 ? 0.85 : -0.85;
    run(s, { turnIntent, moveZ: 1, moveX: 0 }, 28);
    peaks.push({ rot: s.rot, yawRate: s.angVel, bank: s.bank });
  }
  run(s, { turnIntent: 0, moveZ: 1, moveX: 0 }, 45);
  assert(peaks.some((p) => p.bank > 0.08) && peaks.some((p) => p.bank < -0.08), 'slalom should bank both directions');
  assert(Math.abs(s.angVel) < 0.02, 'slalom release should converge yaw instead of leaving spin');
  assert(Math.hypot(s.vel.x, s.vel.z) <= s.maxSpeed * 1.16, 'slalom should remain within normal speed envelope');
  return { gates: peaks.length, finalYawRate: s.angVel, finalSpeed: Math.hypot(s.vel.x, s.vel.z) };
}

function dockingApproach() {
  const s = ship({ pos: { x: -260, z: 26 } });
  const profile = resolveFlightProfile(s, state('assisted'));
  let minDist = Infinity;
  for (let frame = 0; frame < 360; frame++) {
    const targetAngle = Math.atan2(-s.pos.z, -s.pos.x);
    const err = wrapAngle(targetAngle - s.rot);
    const dist = Math.hypot(s.pos.x, s.pos.z);
    minDist = Math.min(minDist, dist);
    const speed = Math.hypot(s.vel.x, s.vel.z);
    const forward = s.vel.x * Math.cos(s.rot) + s.vel.z * Math.sin(s.rot);
    const throttle = dist > 105 ? 1 : (forward > 10 || speed > 22 ? -1 : 0);
    stepPlayerFlight(s, {
      turnIntent: clampUnit(err / 0.65),
      moveZ: throttle,
      moveX: 0,
    }, DT, profile);
    s.pos.x += s.vel.x * DT;
    s.pos.z += s.vel.z * DT;
  }
  const finalDist = Math.hypot(s.pos.x, s.pos.z);
  const finalSpeed = Math.hypot(s.vel.x, s.vel.z);
  assert(minDist < 100, 'docking approach should be able to enter a normal dock envelope');
  assert(finalDist < 100, 'docking approach should settle inside dock range');
  assert(finalSpeed < 1, 'docking approach should settle to near zero speed');
  assert(Math.abs(s.angVel) < 0.01, 'docking approach should not leave residual spin');
  return { minDist, finalDist, finalSpeed, finalYawRate: s.angVel };
}

function combatTurn() {
  const s = ship({ vel: { x: 85, z: 0 } });
  const profile = resolveFlightProfile(s, state('assisted'));
  const target = Math.PI;
  let maxBank = 0;
  for (let frame = 0; frame < 180; frame++) {
    const err = wrapAngle(target - s.rot);
    stepPlayerFlight(s, {
      turnIntent: clampUnit(err / 0.55),
      moveZ: 1,
      moveX: 0,
    }, DT, profile);
    maxBank = Math.max(maxBank, Math.abs(s.bank));
  }
  const errAtRelease = Math.abs(wrapAngle(target - s.rot));
  run(s, { turnIntent: 0, moveZ: 0, moveX: 0 }, 60);
  const finalErr = Math.abs(wrapAngle(target - s.rot));
  assert(errAtRelease < 0.02, 'combat turn should converge to a 180-degree aim reversal');
  assert(finalErr < 0.02, 'combat turn release should hold the intended heading');
  assert(Math.abs(s.angVel) < 0.01, 'combat turn release should brake residual yaw');
  assert(Math.abs(s.bank) < 0.01, 'combat turn release should settle bank');
  assert(maxBank > 0.2, 'combat turn should show a readable bank animation while turning');
  return { errAtRelease, finalErr, finalYawRate: s.angVel, finalBank: s.bank, maxBank, finalSpeed: Math.hypot(s.vel.x, s.vel.z) };
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

function assistModes() {
  const lateralAfter = {};
  for (const mode of ['assisted', 'drift', 'newtonian']) {
    const s = ship({ vel: { x: 0, z: 90 } });
    run(s, { turnIntent: 0, moveZ: 0, moveX: 0 }, 60, mode);
    lateralAfter[mode] = Math.abs(s.vel.z);
  }
  assert(lateralAfter.assisted < lateralAfter.drift, 'assisted should damp more than drift');
  assert(lateralAfter.drift < lateralAfter.newtonian, 'drift should damp more than newtonian');
  assert(lateralAfter.newtonian > 60, 'newtonian should preserve most lateral inertia');
  return lateralAfter;
}

function clampUnit(v) {
  return v < -1 ? -1 : v > 1 ? 1 : v;
}

function boostCap() {
  const s = ship({ boost: { energy: 100, max: 100 } });
  run(s, { turnIntent: 0, moveZ: 1, moveX: 0, boosting: true }, 300, 'assisted');
  const speed = Math.hypot(s.vel.x, s.vel.z);
  assert(speed <= s.maxSpeed * 2.01, 'boost should respect max speed cap');
  return { speed };
}

function boostStop() {
  const s = ship({ boost: { energy: 100, max: 100 } });
  run(s, { turnIntent: 0, moveZ: 1, moveX: 0, boosting: true }, 120, 'assisted');
  const boostedSpeed = Math.hypot(s.vel.x, s.vel.z);
  run(s, { turnIntent: 0, moveZ: -1, moveX: 0 }, 100, 'assisted');
  const brakeSpeed = Math.hypot(s.vel.x, s.vel.z);
  run(s, { turnIntent: 0, moveZ: 0, moveX: 0 }, 180, 'assisted');
  const settledSpeed = Math.hypot(s.vel.x, s.vel.z);
  assert(boostedSpeed > s.maxSpeed * 0.95, 'boost-stop should start from a real boost escape speed');
  assert(brakeSpeed < boostedSpeed * 0.35, 'reverse thrust should rapidly arrest boost speed');
  assert(settledSpeed < 1, 'release after braking should settle to a near full stop');
  return { boostedSpeed, brakeSpeed, settledSpeed };
}

function lowFpsSpike() {
  const s = ship({ vel: { x: 80, z: 80 } });
  run(s, { turnIntent: 1, moveZ: 1, moveX: 0 }, 20, 'assisted', 1 / 15);
  assert(Number.isFinite(s.rot) && Number.isFinite(s.vel.x) && Number.isFinite(s.vel.z), 'low-FPS spike should stay finite');
  assert(Math.hypot(s.vel.x, s.vel.z) <= s.maxSpeed * 1.16, 'low-FPS spike should still respect safety cap');
  return { rot: s.rot, speed: Math.hypot(s.vel.x, s.vel.z) };
}

function perfBudget() {
  const ships = [];
  for (let i = 0; i < 240; i++) ships.push(ship({ id: i + 1, rot: i * 0.07, vel: { x: i % 17, z: i % 23 } }));
  const input = { turnIntent: 0.7, moveZ: 1, moveX: 0.25 };
  const profile = resolveFlightProfile(ships[0], state('assisted'));
  for (let frame = 0; frame < 30; frame++) {
    for (const s of ships) stepPlayerFlight(s, input, DT, profile);
  }
  const t0 = performance.now();
  for (let frame = 0; frame < 180; frame++) {
    for (const s of ships) stepPlayerFlight(s, input, DT, profile);
  }
  const msPerTick = (performance.now() - t0) / 180;
  assert(msPerTick < 2, 'flight update budget should stay under 2ms/tick for 240 ships');
  return { ships: ships.length, msPerTick };
}

const report = {
  turnRelease: turnRelease(),
  diagonalAttractorSweep: diagonalAttractorSweep(),
  slalom: slalom(),
  dockingApproach: dockingApproach(),
  combatTurn: combatTurn(),
  assistModes: assistModes(),
  boostCap: boostCap(),
  boostStop: boostStop(),
  lowFpsSpike: lowFpsSpike(),
  perfBudget: perfBudget(),
};

console.log(JSON.stringify({ ok: true, report }, null, 2));
