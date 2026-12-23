import assert from 'node:assert/strict';
import test from 'node:test';
import { floorRoom } from './helpers/swarm-floor.mjs';

test('the same gun and its charges trade back and forth on one paid rack through the breath', t => {
  const { pad, buy, fund, state, bus, owned, sales } = floorRoom(t);
  const rack = pad('foundry-gun-ne');
  const { price } = rack.data.swarmFloorPad;
  const original = { ...owned.fittedInstances[0] };
  fund(price);
  buy(rack);
  const bought = { ...owned.fittedInstances[0] };
  assert.notEqual(bought.defId, original.defId);
  assert.equal(rack.data.swarmFloorPad.price, 0);
  bus.emit('swarm:floorSaleRequested', { factor: 0.5 });
  buy(rack);
  assert.deepEqual(owned.fittedInstances[0], original);
  assert.deepEqual(state.player.moduleInventory, [bought]);
  buy(rack);
  assert.deepEqual(owned.fittedInstances[0], bought);
  assert.deepEqual(state.player.moduleInventory, [original]);
  assert.equal(state.run.credits, 0);
  assert.deepEqual(sales.map(sale => sale.price), [price, 0, 0]);
  bus.emit('run:waveCleared', { wave: 3 });
  assert.equal(rack.alive, true);
  bus.emit('run:transitionRequested', { expectedPhase: 'active', nextPhase: 'cleanup' });
  bus.emit('run:transitionRequested', { expectedPhase: 'cleanup', nextPhase: 'draft' });
  buy(rack);
  assert.deepEqual(owned.fittedInstances[0], original);
  buy(rack);
  bus.emit('run:ended', {});
  assert.equal(rack.alive, false);
  buy(rack);
  assert.deepEqual(owned.fittedInstances[0], bought);
});

test('a moved instance cannot be claimed again even if the same def is in inventory', t => {
  const { pad, buy, fund, state, owned, refused } = floorRoom(t);
  const rack = pad('foundry-gun-ne');
  fund(rack.data.swarmFloorPad.price);
  buy(rack);
  const current = { ...owned.fittedInstances[0] };
  state.player.moduleInventory[0].instanceId = 'unrelated';
  buy(rack);
  assert.equal(refused.at(-1).reason, 'cannot_mount');
  assert.deepEqual(owned.fittedInstances[0], current);
  assert.equal(state.player.moduleInventory[0].instanceId, 'unrelated');
  assert.equal(state.run.credits, 0);
});
