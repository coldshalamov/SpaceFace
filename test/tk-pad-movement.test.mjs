// A pad throw goes where the right stick last pointed. Flying between RT down and RT up is not a drag.
// The system throws along release minus press, so every check reads that pair the way _fire does.
import assert from 'node:assert/strict';
import test from 'node:test';

import { input } from '../src/systems/input.js';
import { createGameState } from '../src/core/gameState.js';
import { SWARM_RULESET } from '../src/data/swarmRuleset.js';
import { telekinesisDirection } from '../src/data/telekinesis.js';

const DT = 1 / 60;
const ACTIONS = ['telekinesis', 'fire', 'boost', 'brake', 'mine', 'countermeasure', 'massline', 'cargo'];

function rig() {
  const state = createGameState(7);
  state.mode = 'flight';
  state.playerId = 1;
  state.ui = { screenStack: [] };
  state.player = { id: 1, alive: true };
  const ship = { id: 1, type: 'ship', alive: true, pos: { x: 0, z: 0 }, vel: { x: 0, z: 0 }, rot: 0 };
  state.entities = new Map([[1, ship]]);
  state.run = { kind: 'survival', phase: 'active', ruleset: SWARM_RULESET, wave: 1 };
  const host = Object.create(input);
  host.init({ state, bus: { emit() {} }, helpers: {} });
  const actions = {};
  for (const name of ACTIONS) actions[name] = { held: false, pressed: false, released: false, value: 0 };
  const axes = { leftX: 0, leftY: 0, rightX: 0, rightY: 0, l2: 0, r2: 0 };
  host.gamepad = { axes, actions, isConnected() { return true; }, tick() {} };
  const fire = (held, pressed) => { actions.fire = { held, pressed, released: !held, value: held ? 1 : 0 }; };
  const step = () => { host.update(DT, state); return state.input.telekinesisEdges.map((e) => ({ ...e })); };
  step(); // a pad is trusted once it has been seen at rest
  return {
    state, ship, host, axes, step,
    aim(x, y) { axes.rightX = x; axes.rightY = y; },
    /** Pushes RT with a cast open and returns the press edge. */
    pressThrow() {
      state.player.telekinesis = { phase: 'aim' };
      fire(true, true);
      const edges = step();
      assert.deepEqual(edges.map((e) => [e.kind, e.pressed]), [['left', true]]);
      fire(true, false);
      return edges[0];
    },
    /** Lets RT go and returns the release edge. */
    releaseThrow() {
      fire(false, false);
      const edges = step();
      assert.deepEqual(edges.map((e) => [e.kind, e.pressed]), [['left', false]]);
      return edges[0];
    },
  };
}

function sameWay(actual, expected, message) {
  assert.ok(actual && expected, message);
  assert.ok(Math.hypot(actual.x - expected.x, actual.z - expected.z) < 1e-6,
    `${message}: got ${actual.x.toFixed(3)}, ${actual.z.toFixed(3)}; wanted ${expected.x.toFixed(3)}, ${expected.z.toFixed(3)}`);
}

const wayTo = (point, from) => telekinesisDirection(from, point);

function yawCamera(state, yaw) {
  const half = yaw / 2;
  state.camera = Object.assign(state.camera || {}, { quatX: 0, quatY: Math.sin(half), quatZ: 0, quatW: Math.cos(half) });
}

test('a still right stick throws where it pointed at RT down, however the ship and camera move', () => {
  const r = rig();
  try {
    r.aim(1, 0); r.step();
    r.aim(0, 0); r.step();
    const reticle = { ...r.state.input.aimWorld };
    const wanted = wayTo(reticle, r.ship.pos);
    const from = r.pressThrow();
    r.axes.leftY = -1;
    for (let i = 0; i < 7; i++) {
      r.ship.pos.x += 30; r.ship.pos.z += 40; r.ship.rot += 0.2;
      yawCamera(r.state, 0.15 * i);
      assert.deepEqual(r.step(), [], 'holding RT publishes nothing');
    }
    const to = r.releaseThrow();
    sameWay(telekinesisDirection(from, to), wanted, 'the throw');
    assert.deepEqual([r.state.input.aimWorld.x, r.state.input.aimWorld.z], [reticle.x, reticle.z],
      'the resting reticle stays put in the world');
  } finally { r.host.destroy(); }
});

test('a pad that never touched the right stick ignores a reticle carried by the camera', () => {
  const r = rig();
  try {
    let centre = { x: 200, z: 0 };
    r.host.helpers = { raycastToPlane: () => centre };
    r.step();
    const from = r.pressThrow();
    const wanted = wayTo(r.state.input.aimWorld, from);
    r.ship.pos.z = 70;
    centre = { x: 120, z: 190 };
    r.step();
    sameWay(telekinesisDirection(from, r.releaseThrow()), wanted, 'the throw');
  } finally { r.host.destroy(); }
});

test('a held right stick throws along the stick with no ship travel mixed in', () => {
  const r = rig();
  try {
    r.aim(1, 0); r.step();
    const from = r.pressThrow();
    r.ship.pos.z = 70;
    r.step();
    const to = r.releaseThrow();
    sameWay(telekinesisDirection(from, to), wayTo(r.state.input.aimWorld, r.ship.pos), 'the throw');
  } finally { r.host.destroy(); }
});

test('moving the right stick while RT is down still re-aims the throw', () => {
  for (const recentre of [false, true]) {
    const r = rig();
    try {
      r.aim(1, 0); r.step();
      const before = wayTo(r.state.input.aimWorld, r.ship.pos);
      const from = r.pressThrow();
      r.ship.pos.x = 40;
      r.aim(0, 1); r.step();
      const wanted = wayTo(r.state.input.aimWorld, r.ship.pos);
      assert.ok(Math.abs(wanted.x * before.x + wanted.z * before.z) < 1e-6, 'the stick turned a quarter');
      if (recentre) { r.aim(0, 0); r.step(); }
      r.ship.pos.x = 90; r.ship.pos.z = -50;
      r.step();
      sameWay(telekinesisDirection(from, r.releaseThrow()), wanted, recentre ? 'flicked and let go' : 'still held');
    } finally { r.host.destroy(); }
  }
});

test('each RT press takes its own aim', () => {
  const r = rig();
  try {
    r.aim(1, 0); r.step();
    r.aim(0, 0); r.step();
    r.pressThrow(); r.releaseThrow();
    r.ship.pos.x = 300; r.ship.pos.z = 300;
    const wanted = wayTo(r.state.input.aimWorld, r.ship.pos);
    const from = r.pressThrow();
    sameWay(telekinesisDirection(from, r.releaseThrow()), wanted, 'the second throw');
  } finally { r.host.destroy(); }
});
