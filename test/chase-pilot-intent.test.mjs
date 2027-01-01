// A pilot who dives for the Counterweight has to be able to climb back out.
// The Dione scale pit puts its ceiling exactly on the Line.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBus } from '../src/core/eventBus.js';
import { stepChaseFlight } from '../src/core/flight/chaseFlight.js';
import { createGameState } from '../src/core/gameState.js';
import { TARE } from '../src/data/tare.js';
import { flightV3 } from '../src/systems/flightV3.js';
import { input } from '../src/systems/input.js';
import { resolveSteeringView } from '../src/systems/racingSteer.js';
import { toggleSteeringView } from '../src/ui/racingControls.js';

const PIT = TARE.counterweight.box;

function rig(y = TARE.counterweight.raisedY) {
  const state = createGameState(173);
  const ship = { id: 1, type: 'ship', isPlayer: true, alive: true, flags: {}, mass: 24, radius: 6,
    hull: 100, pos: { x: PIT.at.x, y, z: PIT.at.z }, vel: { x: 0, y: 0, z: 0 }, rot: 0, angVel: 0,
    boost: { max: 100, energy: 100 },
    data: { defId: 'ship_kestrel' }, physicsBody: { schemaVersion: 1, radius: 6, mass: 24,
      inertiaY: 48, dynamic: true, ccd: true, revision: 0 } };
  Object.assign(state, { mode: 'flight', playerId: 1, entities: new Map([[1, ship]]), entityList: [ship],
    player: { alive: true, tether: { active: false } }, ui: { screenStack: [] },
    run: { ...state.run, kind: 'adventure' }, depthBoxes: [PIT] });
  Object.assign(state.settings.gameplay, { steeringView: 'racing', physicsBackend: 'rapier-dynamic' });
  const bus = createBus();
  const host = Object.assign(Object.create(input), { state, bus, _keys: {}, _ndc: { x: 0, y: 0 },
    _screen: { x: 0, y: 0, active: false }, gamepad: null, touch: null,
    helpers: { raycastToPlane: () => ({ x: 125, z: 73 }) } });
  const flight = Object.create(flightV3);
  flight.init({ state, bus });
  // Real keys through the real input and flight owners. Only height is
  // integrated here, in place of Rapier.
  const fly = (...codes) => {
    host._keys = Object.fromEntries(codes.map(code => [code, true]));
    state.tick++;
    state.simTime += 1 / 60;
    host.update(1 / 60, state);
    flight._stepCraft(ship, state.input, 1 / 60, state, true);
    ship.pos.y += ship.vel.y / 60;
  };
  return { state, bus, ship, fly };
}

test('holding climb lifts the pilot out of the Dione pit and letting go settles on the Line', () => {
  const { state, ship, fly } = rig();
  fly();
  const aim = JSON.stringify(state.input.aimWorld);
  let last = ship.pos.y;
  for (let i = 0; i < 240; i++) {
    fly('KeyS');
    assert.ok(ship.pos.y >= last && ship.pos.y <= PIT.ceilingY, 'a steady climb that stops at the mouth');
    last = ship.pos.y;
  }
  assert.ok(last > -3, 'four seconds of climb reach the mouth, got ' + last);
  assert.ok(ship.pitch < 0.1, 'the nose comes level at the mouth');
  assert.equal(JSON.stringify(state.input.aimWorld), aim, 'the climb never moves the pointer');
  for (let i = 0; i < 300; i++) fly();
  assert.ok(Math.abs(ship.pos.y) < 0.1, 'released, the hull settles on the Line');
});

test('a pilot can dive, hold depth, then climb again inside the pit', () => {
  const { ship, fly } = rig(-4);
  for (let i = 0; i < 60; i++) fly('KeyW');
  const deep = ship.pos.y;
  assert.ok(deep < -15);
  for (let i = 0; i < 60; i++) fly();
  assert.ok(Math.abs(ship.vel.y) < 0.1, 'a level nose keeps the chosen depth');
  const held = ship.pos.y;
  for (let i = 0; i < 60; i++) fly('KeyS');
  assert.ok(ship.pos.y > held + 8, 'the next climb answers');
});

test('a light stick climbs at every simulation rate without crossing the mouth', () => {
  for (const hz of [30, 60, 120]) for (const pitch of [0.35, 1]) for (const speed of [0, 100]) {
    const { state, ship } = rig();
    ship.vel.x = speed;
    for (let i = 0; i < 12 * hz; i++) {
      stepChaseFlight(ship, state, { turn: 0, throttle: 0 }, pitch, 1 / hz, 1);
      ship.pos.y += ship.vel.y / hz;
      assert.ok(ship.pos.y <= PIT.ceilingY);
    }
    assert.ok(ship.pos.y > -5, [hz, pitch, speed, ship.pos.y].join(' '));
  }
});

test('climbing at the mouth itself never pushes the hull back into the pit', () => {
  const { ship, fly } = rig(0);
  for (let i = 0; i < 60; i++) fly('KeyS');
  assert.equal(ship.pos.y, 0);
  assert.equal(ship.vel.y, 0);
  assert.equal(ship.pitch, 0);
});

test('asking for overhead beneath the barge on the plate still leaves the pilot a climb', () => {
  const { state, bus, ship, fly } = rig();
  const barge = { id: 60, type: 'wreck', alive: true, collides: true, radius: 20, mass: 300,
    pos: { ...PIT.at, y: 0 }, vel: { x: 0, y: 0, z: 0 }, data: {} };
  state.entityList.push(barge);
  state.entities.set(barge.id, barge);
  assert.equal(toggleSteeringView(state, bus), true);
  assert.equal(resolveSteeringView(state), 'racing', 'the steel overhead holds the view change');
  const from = ship.pos.y;
  for (let i = 0; i < 30; i++) fly();
  assert.equal(ship.pos.y, from, 'waiting does not surface either');
  for (let i = 0; i < 60; i++) fly('KeyS');
  assert.ok(ship.pos.y > from + 8, 'the pilot can still climb');
});
