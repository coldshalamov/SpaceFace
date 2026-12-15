import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';

import { SIM_DT } from '../src/core/clock.js';
import { createChaseCamera } from '../src/render/camera.js';
import { beginWorldFrame } from '../src/render/worldFrame.js';

const viewport = { innerWidth: 1600, innerHeight: 900 };

function flight(vx, vz, rate = 1) {
  const ship = {
    id: 1, type: 'ship', alive: true, isPlayer: true, team: 0, radius: 14, maxSpeed: 153,
    pos: { x: 0, z: 0 }, vel: { x: vx, z: vz }, flags: {}, data: {},
  };
  const state = {
    mode: 'flight', run: { kind: 'adventure' }, playerId: ship.id, player: {},
    entities: new Map([[ship.id, ship]]), camera: { zoom: 144, tilt: 60 },
    settings: { video: { fov: 50 } }, render: {}, input: {}, tick: 0, simTime: 0,
  };
  // The worker stamps the rate on its committed sample. Keep the facade stale
  // to catch camera code that infers the rate from a second clock.
  state.timeScale = 1;
  const camera = createChaseCamera(state, viewport);
  camera.snapToPlayer();
  beginWorldFrame({ presentedS: 0, jumped: true });
  function present(steps) {
    state.tick += steps;
    state.simTime = state.tick * SIM_DT;
    ship.pos.x += ship.vel.x * steps * SIM_DT;
    ship.pos.z += ship.vel.z * steps * SIM_DT;
    const history = { count: 1, ticks: [{ tick: state.tick, simTime: state.simTime, rate }] };
    const frame = beginWorldFrame({ wallDt: SIM_DT, presentedS: state.simTime, history });
    camera.follow(frame.dt, 1, ship.pos, null, frame.wallDt);
    camera.obj.updateMatrixWorld(true);
    const point = new Vector3(ship.pos.x, 0, ship.pos.z).project(camera.obj);
    return { x: (point.x + 1) / 2, y: (1 - point.y) / 2 };
  }
  return { ship, present };
}

test('a coasting ship holds the same screen position through repeated and catch-up frames', t => {
  function track(pattern) {
    // The Ceres Belt Continue save is coasting right at about 570 wu/s.
    const { present } = flight(-569, 30);
    const samples = [];
    for (let i = 0; i < 180; i++) {
      const point = present(pattern[i % pattern.length]);
      if (i >= 30) samples.push(point);
    }
    return samples;
  }
  const even = track([1]);
  const uneven = track([0, 2, 1, 0, 3]);
  const xs = [...even, ...uneven].map(p => p.x);
  const ys = [...even, ...uneven].map(p => p.y);
  const span = Math.hypot(Math.max(...xs) - Math.min(...xs),
    (Math.max(...ys) - Math.min(...ys)) * viewport.innerHeight / viewport.innerWidth);
  t.diagnostic(`combined travel: ${(span * 100).toFixed(3)}% of screen width`);
  assert.ok(span < 0.02, `combined travel was ${(span * 100).toFixed(3)}% of screen width`);
  assert.ok(even[0].x < 0.4, 'the view still looks ahead of the ship');
});

test('lead reads the picture rate even on a frame carrying multiple steps', () => {
  const normal = flight(-120, 0).present(1);
  const slow = flight(-120, 0, 0.35).present(3);
  const sameTravel = flight(-42, 0).present(1);
  assert.ok(normal.x < slow.x && slow.x < 0.5, 'bullet time shortens the lead');
  assert.ok(Math.abs(slow.x - sameTravel.x) < 1e-6, 'equal presented velocities give equal lead');
});

test('a late sector placement keeps the first moving frame aligned with the arrival frame', () => {
  const { ship, present } = flight(-569, 30);
  present(1);
  ship.pos.x += 2000;
  const arrival = present(0);
  const moving = present(3);
  assert.ok(Math.hypot(moving.x - arrival.x, moving.y - arrival.y) < 1e-6);
});
