import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';

import { SIM_DT } from '../src/core/clock.js';
import { createChaseCamera } from '../src/render/camera.js';
import { beginWorldFrame, resetWorldFrame } from '../src/render/worldFrame.js';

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
    camera.follow(frame, 1, ship.pos);
    camera.obj.updateMatrixWorld(true);
    const point = new Vector3(ship.pos.x, 0, ship.pos.z).project(camera.obj);
    return { x: (point.x + 1) / 2, y: (1 - point.y) / 2 };
  }
  return { ship, state, camera, present };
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
  assert.ok(even[0].x < 0.45, 'the view still looks ahead of the ship');
});

test('lead reads the picture rate even on a frame carrying multiple steps', () => {
  const normal = flight(-120, 0).present(1);
  const slow = flight(-120, 0, 0.35).present(3);
  const sameTravel = flight(-42, 0).present(1);
  assert.ok(normal.x < slow.x && slow.x < 0.5, 'bullet time shortens the lead');
  assert.ok(Math.abs(slow.x - sameTravel.x) < 1e-6, 'equal presented velocities give equal lead');
});

test('rapid pilot zoom keeps chase lead and a resize changes only the lens', t => {
  resetWorldFrame();
  t.after(resetWorldFrame);
  const { camera, ship, state, present } = flight(-120, 0);
  for (let i = 0; i < 30; i++) present(1);
  const distance = state.camera.displayedZoom;
  const aspect = camera.obj.aspect;
  for (const delta of [100, 90, -70, 140, -100]) {
    camera.applyZoomCommand({ delta });
    const point = present(1);
    assert.ok(point.x < 0.49 && point.x > 0, 'the moving pilot keeps the forward view');
    assert.ok(state.camera.focus.x < ship.pos.x);
    assert.equal(camera.obj.aspect, aspect);
  }
  assert.ok(state.camera.displayedZoom > distance);
  const eye = camera.obj.position.clone();
  const focus = state.camera.focus.clone();
  const requested = state.camera.zoom;
  const next = { width: 1393, height: 817 };
  camera.onResize(next);
  camera.onResize({ width: 0, height: 0 });
  assert.equal(camera.viewport, next);
  assert.equal(camera.obj.aspect, next.width / next.height);
  assert.equal(state.camera.zoom, requested);
  assert.ok(eye.equals(camera.obj.position));
  assert.ok(focus.equals(state.camera.focus));
});

test('a late sector placement keeps the first moving frame aligned with the arrival frame', () => {
  const { ship, present } = flight(-569, 30);
  present(1);
  ship.pos.x += 2000;
  const arrival = present(0);
  const moving = present(3);
  assert.ok(Math.hypot(moving.x - arrival.x, moving.y - arrival.y) < 1e-6);
});

test('a retained worker pair can repeat, rebase, slow and give way to a new life with the same id', t => {
  resetWorldFrame();
  t.after(resetWorldFrame);
  const { ship, state, camera } = flight(-120, 0);
  state.world = { frameOrigin: { x: 0, z: 0 }, frameOriginSeq: 0 };
  let frame = 0, tick = 8;
  function draw(advance, rate) {
    tick += advance;
    const ticks = Array.from({ length: 6 }, (_, i) => ({
      tick: tick - i, publish: tick - i, simTime: (tick - i) * SIM_DT, rate,
    }));
    const clock = beginWorldFrame({ frame: ++frame, lifecycleGeneration: 1, wallDt: SIM_DT,
      history: { ticks, count: ticks.length }, originEpoch: state.world.frameOriginSeq });
    ship.pos.x = ship.vel.x * ticks[0].simTime;
    const drawn = { x: ship.vel.x * clock.gameT - state.world.frameOrigin.x, z: 0 };
    camera.follow(clock, clock.bracket.alpha, drawn);
    return state.camera.focus.x - drawn.x;
  }
  const offset = draw(0, 1);
  assert.ok(offset < 0);
  for (const advance of [0, 0, 3, 1, 0, 2]) {
    assert.ok(Math.abs(draw(advance, 1) - offset) < 1e-6, 'only the displayed hull carries the lead');
  }
  state.world.frameOrigin.x = -2048;
  state.world.frameOriginSeq++;
  camera.reprojectFrame(2048, 0);
  assert.ok(Math.abs(draw(1, 1) - offset) < 1e-6, 'rebasing preserves the offset');
  let slow;
  for (let i = 0; i < 90; i++) slow = draw(i % 3 === 0 ? 1 : 0, 0.35);
  assert.ok(slow > offset && slow < 0, 'the stamped rate shortens the lead even with a stale facade');

  ship.vel.x = 0;
  const held = beginWorldFrame({ frame: ++frame, lifecycleGeneration: 2, worldState: 'held' });
  const stopped = { x: ship.pos.x - state.world.frameOrigin.x, z: 0 };
  camera.follow(held, 1, stopped);
  assert.ok(Math.abs(state.camera.focus.x - stopped.x) < 1e-6, 'a held restore clears the old lead');
  camera.pushZoom(1.5, 1, { from: true });
  state.meta = {};
  const next = { ...ship, pos: { x: ship.pos.x + 65, z: 24 }, occupantGeneration: 2 };
  state.entities.set(next.id, next);
  const opening = beginWorldFrame({ frame: ++frame, lifecycleGeneration: 2, admissionGeneration: 1, worldState: 'held' });
  camera.follow(opening, 1);
  assert.ok(Math.abs(state.camera.focus.x - (next.pos.x - state.world.frameOrigin.x)) < 1e-6);
  assert.ok(Math.abs(state.camera.focus.z - next.pos.z) < 1e-6);
  assert.equal(camera.zoomDiagnostics().pushZoom, 0, 'a departing zoom cannot animate over the new pilot');
});
