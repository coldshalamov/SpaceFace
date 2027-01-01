import assert from 'node:assert/strict';
import { test } from 'node:test';
import { notePilotLaunch, pilotBowReady, pilotLaunching, spendPilotLaunch } from '../src/combat/pilotStrike.js';
import { launchShare, lineLaunchDv } from '../src/combat/masslineReleaseGeometry.js';
import { startPush, stepPush } from '../src/core/flight/shapedPush.js';

test('the same half turn sends the pilot farther off rock than off a light pot', () => {
  const pilot = { mass: 35 };
  const launch = mass => lineLaunchDv(90, 0, 0, 150, 0, -150, launchShare(Math.PI, pilot, { mass }));
  const full = lineLaunchDv(90, 0, 0, 150, 0, -150);
  assert.equal(launch(10), full / 4);
  assert.ok(launch(10) < launch(27) && launch(27) < launch(35) && launch(35) < launch(70));
  assert.equal(launch(70), full);
  assert.equal(launch(1458), full);
  assert.equal(launchShare(Math.PI, pilot, { physicsBody: { dynamic: false, mass: 5 } }), 1);
  assert.equal(launchShare(0, pilot, { mass: 10 }), 0.25);
  assert.equal(lineLaunchDv(90, 0, 200, 0, 190, 0, launchShare(0, pilot, { mass: 10 }), 1), 16);
});

function cut(speed = 78, span = 70) {
  const state = { playerId: 7, simTime: 1, tick: 60 };
  const ship = { id: 7, occupantGeneration: 1, vel: { x: speed, z: 0 } };
  const dv = lineLaunchDv(0, span, speed, 0, 0, 0);
  const steps = 8;
  startPush(ship, 'launch', { dv, steps, x: 1, z: 0 });
  notePilotLaunch(state, ship, dv, steps);
  const step = () => {
    state.tick++;
    state.simTime += 1 / 60;
    ship.vel.x += stepPush(ship, 'launch')?.dv ?? 0;
    return pilotBowReady(state, ship);
  };
  return { state, ship, step };
}

test('cut just below ram speed earns the bow on the step that crosses the line', () => {
  const { state, ship, step } = cut();
  assert.equal(pilotBowReady(state, ship), false);
  assert.equal(pilotLaunching(state, ship), false);
  assert.equal(step(), false);
  assert.ok(ship.vel.x < 90);
  assert.equal(pilotLaunching(state, ship), false, 'no early ram credit');
  assert.equal(step(), true);
  assert.ok(ship.vel.x >= 90);
  assert.equal(pilotLaunching(state, ship), true);
  ship.vel.x = 89;
  assert.equal(pilotBowReady(state, ship), false);
  assert.equal(step(), false, 'the rest of the kick cannot revive a braked strike');
});

test('a weak cut or a missed push cannot store a future ram', () => {
  for (const [speed, span, wait] of [[60, 70, 1], [100, 1000, 1], [78, 70, 10]]) {
    const { state, ship } = cut(speed, span);
    state.tick += wait;
    state.simTime += wait / 60;
    ship.vel.x = 105;
    assert.equal(pilotBowReady(state, ship), false);
  }
});

test('a hard turn, a wall, a dock, a replacement pilot or the end of the window spends the launch', () => {
  for (const stop of [
    (s, p) => { p.vel = { x: 0, z: 120 }; },
    (s, p) => spendPilotLaunch(p),
    (s, p) => { p.flags = { docked: true }; },
    (s, p) => { p.occupantGeneration++; },
    s => { s.simTime += 0.66; },
  ]) {
    const { state, ship } = cut(105);
    assert.equal(pilotBowReady(state, ship), true);
    stop(state, ship);
    assert.equal(pilotBowReady(state, ship), false);
    ship.vel = { x: 110, z: 0 };
    ship.flags = {};
    assert.equal(pilotBowReady(state, ship), false);
  }
});
