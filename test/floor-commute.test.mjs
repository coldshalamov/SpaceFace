import assert from 'node:assert/strict';
import test from 'node:test';
import { swarmBench } from './helpers/swarm-bench.mjs';

const gear = ['wpn_pulse_laser_s', 'wpn_autocannon_s'];

test('a Hitch inherits the first gun and its pilot, and the free return restores both actual guns', t => {
  const { bus, offers, pick, state, yard } = swarmBench(t, { gear });
  bus.emit('run:pilotCardRequested', { index: 0 });
  const earned = [...state.run.pilot.nodes];
  assert.equal(earned.length, 1);
  const before = state.run.credits;
  const hornet = yard.ownedShip();
  const original = structuredClone(hornet.fittedInstances);
  const hitch = offers().find(row => row.id === 'hull_ship_kestrel');
  assert.ok(hitch.available);
  assert.match(hitch.slotLabel, /1 move free.*Autocannon/i);
  pick(hitch.id);
  assert.equal(yard.ownedShip().defId, 'ship_kestrel');
  assert.deepEqual(yard.ownedShip().fittedInstances[0], original[0]);
  assert.equal(hornet.fittings[0], null);
  assert.deepEqual(hornet.fittedInstances[1], original[1]);
  pick('hull_ship_hornet');
  assert.equal(yard.ownedShip(), hornet);
  assert.deepEqual(hornet.fittedInstances, original);
  assert.equal(state.player.moduleInventory.length, 0);
  assert.deepEqual(state.run.pilot.nodes, earned);
  assert.equal(state.run.credits, before - hitch.price);
});

test('gear left on the first hull can move to a third hull during this same stop', t => {
  const { pick, state, yard } = swarmBench(t, { gear });
  const original = structuredClone(yard.ownedShip().fittedInstances);
  pick('hull_ship_kestrel');
  pick('hull_ship_ranger');
  assert.equal(yard.ownedShip().defId, 'ship_ranger');
  assert.deepEqual(yard.ownedShip().fittedInstances, original);
  assert.equal(state.player.moduleInventory.length, 0);
});
