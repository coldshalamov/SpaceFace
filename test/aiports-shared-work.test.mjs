import test from 'node:test';
import assert from 'node:assert/strict';
import { createSimulation } from '../src/core/sim.js';
import { aiPorts } from '../src/systems/aiPorts.js';
import { combat } from '../src/systems/combat.js';
import { createFlightProfileReader, resolveFlightProfile } from '../src/core/flightDynamics.js';

test('maneuver numbers track durable profiles across cruise, refits and different hulls', () => {
  const read = createFlightProfileReader();
  const state = { playerId: 1, player: { cruise: { phase: 'cruising' } }, settings: { controls: { flightMode: 'drift' } } };
  const saved = { mainAccel: 7, maxSpeed: 52, flightClass: 'miner', gear: ['winch'] };
  const pilot = { id: 1, thrust: 14, data: { derived: { flightModel: saved } } };
  const retained = resolveFlightProfile(pilot, state);
  assert.equal(retained.mainAccel, 17.5);
  assert.deepEqual(retained.model.gear, ['winch']);
  const scratch = read(pilot, state);
  function check(hull) {
    const { model, ...expected } = resolveFlightProfile(hull, state);
    assert.equal(read(hull, state), scratch);
    assert.deepEqual(scratch, expected);
  }
  check({ id: 2, role: 'interceptor', thrust: 32, mass: 5, turnRate: 2 });
  saved.mainAccel = 0;
  state.settings.controls.flightMode = 'newtonian';
  check(pilot);
  check({ id: 3, flightModel: { mainAccel: NaN, inertia: 83, strafeAccel: 0 } });
  delete saved.mainAccel;
  check(pilot);
  assert.equal(retained.model.mainAccel, 7);
});

test('the maneuver reader takes every saved model number the public profile takes', () => {
  const read = createFlightProfileReader();
  const numbers = Object.keys(resolveFlightProfile({ flightModel: {} }).model)
    .filter((key) => key !== 'flightClass' && key !== 'authoredFlightModel');
  const hull = { id: 4, thrust: 31, turnRate: 2.5, mass: 9, drag: 1.4, maxSpeed: 90, bankFactor: 0.4 };
  const check = (flightModel) => {
    const { model, ...expected } = resolveFlightProfile({ ...hull, flightModel });
    assert.deepEqual(read({ ...hull, flightModel }), expected);
  };
  for (const key of numbers) {
    for (const value of [0, -0, -3, 0.125, 2.75, NaN, undefined, null]) check({ [key]: value });
    check(Object.defineProperty({}, key, { value: 5, enumerable: true }));
  }
  check(Object.fromEntries(numbers.map((key, i) => [key, 1 + i / 7])));
});

test('recent hits reuse projections while changed damage and disabled systems replace them', t => {
  const sim = createSimulation({ seed: 421, systems: [combat, aiPorts] });
  t.after(() => sim.dispose());
  const ship = sim.spawn({ type: 'ship', team: 2, pos: { x: 0, z: 0 } });
  const hit = { seq: 1, tick: 0, kind: 'damage.routed', targetId: ship.id, applied: 6, actorId: 17 };
  const disabled = { seq: 2, tick: 0, kind: 'subsystem.disabled', targetId: ship.id, subsystemId: 'drive' };
  sim.state.combat.trace.events = [hit, disabled];
  const read = () => sim.helpers.aiSensors.liveFrameFor(ship.id, sim.state.tick++).events;
  const first = read();
  assert.deepEqual(first.map(e => e.type), ['damage_received', 'subsystem_disabled']);
  assert.equal(read()[0], first[0]);
  hit.applied = 12;
  disabled.subsystemId = 'sensor';
  const next = read();
  assert.equal(first[0].magnitude, 6);
  assert.equal(next[0].magnitude, 12);
  assert.deepEqual(next[1].tags, ['sensor']);
  sim.state.tick = 10000;
  assert.equal(read().length, 0);
});

test('a wing shares stable capability lists across ticks but a damaged sensor only changes its own pilot', (t) => {
  const sim = createSimulation({ seed: 421, systems: [combat, aiPorts] });
  t.after(() => sim.dispose());
  const { state, helpers } = sim;
  state.mode = 'flight';
  const pilots = [0, 40].map(x => sim.spawn({
    type: 'ship', pos: { x, z: 0 }, radius: 4, collides: true, team: 2, hull: 50, hullMax: 50,
    data: { ai: { capabilities: ['ranged', 'disable'] } },
  }));
  sim.registry.get('combat').kernel.prePhysics(1 / 60);
  const read = () => pilots.map(pilot => helpers.aiSensors.liveFrameFor(pilot.id, state.tick).self.capabilities);
  const original = read();
  assert.ok(original[0].includes('ranged') && original[0].includes('disable'));
  state.tick++;
  const steady = read();
  assert.equal(steady[0], original[0]);
  assert.equal(steady[1], original[1]);

  const runtime = state.combat.entities[pilots[0].id];
  runtime.capabilities.sensor = false;
  state.tick++;
  const damaged = read();
  assert.ok(!damaged[0].includes('ranged') && !damaged[0].includes('disable'));
  assert.equal(damaged[1], original[1]);
  assert.ok(original[0].includes('ranged'), 'a retained frame still describes the old flight');
  runtime.capabilities.sensor = true;
  state.tick++;
  assert.ok(read()[0].includes('ranged'));
});
