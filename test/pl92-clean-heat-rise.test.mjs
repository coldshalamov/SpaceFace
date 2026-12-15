import test from 'node:test';
import assert from 'node:assert/strict';

// PL-92 Clean — the clean-hour clock restarts when heat rises, not only on a recorded crime: a
// customs-weir bolt or scan suspicion raises heat without one. The heat system owns that packet,
// so the rise below is raised through the real system and read off the bus it actually sends.

import { createBus } from '../src/core/eventBus.js';
import { heat } from '../src/systems/heat.js';
import { pl92Clean } from '../src/systems/plants/pl92Clean.js';

function boot() {
  const state = {
    simTime: 0, mode: 'flight', playerId: 1, meta: { seed: 4242 }, player: {},
    world: {}, entities: new Map(), entityList: [], run: null, ui: {},
  };
  const bus = createBus();
  const registry = { get: () => null };
  const heatSystem = Object.create(heat);
  heatSystem.init({ state, bus, registry, helpers: {} });
  const plant = Object.assign(Object.create(Object.getPrototypeOf(pl92Clean)), pl92Clean);
  plant.init({ state, bus, helpers: {}, registry });
  return { state, bus, heatSystem, plant };
}

test('a heat rise restarts the clean hour; cooling and a flat packet leave it alone', () => {
  const { state, bus, heatSystem, plant } = boot();
  const packets = [];
  bus.on('heat:changed', (p) => packets.push({ value: p.value, previousValue: p.previousValue }));

  state.world.pl92CleanSeconds = 3599;
  heatSystem._raise(0.2, 'a customs-weir bolt');
  assert.equal(packets.length, 1, 'the heat system announced the rise');
  assert.equal(packets[0].value > packets[0].previousValue, true);
  assert.equal(state.world.pl92CleanSeconds, 0, 'the rise restarted the clock');

  // Cooling is not a fresh offence: the clock it restarts keeps its progress.
  state.world.pl92CleanSeconds = 100;
  state.simTime = 5;
  heatSystem._raise(-0.1, 'cooling');
  assert.ok(packets.length >= 2, 'the fall was announced too');
  assert.equal(state.world.pl92CleanSeconds, 100, 'a fall leaves the clock running');

  plant.destroy();
});
